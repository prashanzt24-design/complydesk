/**
 * Company, establishment and membership management.
 */
import { FieldValue } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/v2/https";
import { logger } from "firebase-functions/v2";
import { passwordProblems } from "../domain/passwords";
import { COMPANY_ROLES, CompanyRole } from "../domain/types";
import { Caller, requireCaller, requireCompanyCaller, requireSuperAdmin } from "../services/access";
import { writeAudit } from "../services/audit";
import { auth, db, fail, Input, REGION } from "../services/common";
import { loadLookups, Lookups } from "../services/config";
import { AccountDoc, accountRef, accountUsage, companyAccount, companyBilling, loadBilling, plainGet, requireRoom, txGet } from "../services/billing";
import { addOwner } from "./billing";
import { removeAllDevices } from "./devices";

const opts = { region: REGION };

function requireLookup(lookups: Lookups, list: keyof Lookups, code: string, field: string): void {
  const items = lookups[list] as Array<{ code: string; active?: boolean }>;
  if (!items.some((i) => i.code === code && i.active !== false)) throw fail.invalid(`${field} "${code}" is not a configured value`);
}

function requireLookupList(lookups: Lookups, list: keyof Lookups, codes: string[], field: string): void {
  codes.forEach((c) => requireLookup(lookups, list, c, field));
}

function parseCompanyProfile(input: Input, lookups: Lookups) {
  const profile = {
    name: input.string("name", { max: 200 }),
    legalName: input.optString("legalName", 200) ?? "",
    companyType: input.string("companyType", { max: 60 }),
    industry: input.string("industry", { max: 60 }),
    state: input.string("state", { max: 60 }),
    address: input.optString("address", 1000) ?? "",
    cin: input.optString("cin", 40) ?? "",
    pan: input.optString("pan", 20) ?? "",
    gstin: input.optString("gstin", 20) ?? "",
    employeeCount: input.int("employeeCount", 0, 10_000_000),
    contractWorkerCount: input.int("contractWorkerCount", 0, 10_000_000),
    registrations: input.stringList("registrations"),
    businessActivities: input.stringList("businessActivities"),
  };
  requireLookup(lookups, "companyTypes", profile.companyType, "Company type");
  requireLookup(lookups, "industries", profile.industry, "Industry");
  requireLookup(lookups, "states", profile.state, "State");
  requireLookupList(lookups, "registrationTypes", profile.registrations, "Registration");
  requireLookupList(lookups, "businessActivities", profile.businessActivities, "Business activity");
  return profile;
}

/**
 * Super Admin: create a company with no plan or limits. The owner of a customer
 * account may also create companies, within their plan.
 */
export const createCompany = onCall(opts, async (request) => {
  const caller = await requireCaller(request);
  const input = Input.of(request.data);
  if (!caller.superAdmin) return createOwnCompany(caller, input);
  const lookups = await loadLookups();
  const profile = parseCompanyProfile(input, lookups);
  const ref = db.collection("companies").doc();
  const batch = db.batch();
  const doc = {
    ...profile,
    status: "ACTIVE",
    settings: { dueWindowDays: null, allowDefinitionSelfApproval: false },
    createdAt: FieldValue.serverTimestamp(),
    createdBy: caller.uid,
    updatedAt: FieldValue.serverTimestamp(),
  };
  batch.set(ref, doc);
  writeAudit(batch, caller, { action: "COMPANY_CREATED", recordType: "company", recordId: ref.id, companyId: ref.id, next: profile });
  await batch.commit();
  return { companyId: ref.id };
});

async function createOwnCompany(caller: Caller, input: Input): Promise<{ companyId: string }> {
  if (!(await accountRef(caller.uid).get()).exists) throw fail.denied("Only a Super Admin can perform this action");
  const [lookups, settings] = await Promise.all([loadLookups(), loadBilling()]);
  const profile = parseCompanyProfile(input, lookups);
  const ref = db.collection("companies").doc();
  await db.runTransaction(async (tx) => {
    const account = (await tx.get(accountRef(caller.uid))).data() as AccountDoc;
    if (account.accessUntil.toMillis() <= Date.now()) throw fail.denied("Your plan has ended. Renew it to add a company.");
    requireRoom(settings, account.plan, "companies", (await accountUsage(account.companyIds, txGet(tx))).companies);
    tx.create(ref, {
      ...profile,
      status: "ACTIVE",
      settings: { dueWindowDays: null, allowDefinitionSelfApproval: false },
      billing: companyBilling(caller.uid, account),
      createdAt: FieldValue.serverTimestamp(),
      createdBy: caller.uid,
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.update(accountRef(caller.uid), { companyIds: FieldValue.arrayUnion(ref.id), updatedAt: FieldValue.serverTimestamp() });
    addOwner(tx, ref, { uid: caller.uid, email: caller.email, displayName: caller.displayName }, profile.name, true);
    writeAudit(tx, caller, { action: "COMPANY_CREATED", recordType: "company", recordId: ref.id, companyId: ref.id, next: profile });
  });
  return { companyId: ref.id };
}

/** Super Admin or Company Admin: update a company profile and settings. */
export const updateCompany = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["COMPANY_ADMIN"]);
  const lookups = await loadLookups();
  const profile = parseCompanyProfile(input, lookups);
  const settingsIn = input.raw("settings") as Record<string, unknown> | undefined;
  const settings: Record<string, unknown> = {};
  if (settingsIn && typeof settingsIn === "object") {
    if (settingsIn.dueWindowDays !== undefined && settingsIn.dueWindowDays !== null) {
      const d = settingsIn.dueWindowDays;
      if (!Number.isInteger(d) || (d as number) < 0 || (d as number) > 90) throw fail.invalid("Due window must be 0–90 days");
      settings.dueWindowDays = d;
    } else settings.dueWindowDays = null;
    settings.allowDefinitionSelfApproval = settingsIn.allowDefinitionSelfApproval === true;
  }
  const ref = db.doc(`companies/${companyId}`);
  await db.runTransaction(async (tx) => {
    const before = (await tx.get(ref)).data() ?? {};
    const update: Record<string, unknown> = { ...profile, updatedAt: FieldValue.serverTimestamp() };
    if (settingsIn) update.settings = settings;
    tx.update(ref, update);
    writeAudit(tx, caller, {
      action: "COMPANY_UPDATED",
      recordType: "company",
      recordId: companyId,
      companyId,
      previous: { ...pick(before, Object.keys(profile)), settings: before.settings },
      next: { ...profile, settings: settingsIn ? settings : before.settings },
    });
  });
  await refreshMembershipNames(companyId, profile.name);
  return { ok: true };
});

/** Super Admin: activate / deactivate a company (revokes access for all members). */
export const setCompanyStatus = onCall(opts, async (request) => {
  const caller = await requireSuperAdmin(request);
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const status = input.oneOf("status", ["ACTIVE", "INACTIVE"] as const);
  const reason = input.string("reason", { max: 1000 });
  const ref = db.doc(`companies/${companyId}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw fail.notFound("Company");
    tx.update(ref, { status, updatedAt: FieldValue.serverTimestamp() });
    writeAudit(tx, caller, { action: "COMPANY_STATUS_CHANGED", recordType: "company", recordId: companyId, companyId, previous: { status: snap.get("status") }, next: { status }, reason });
  });
  return { ok: true };
});

/** Company Admin: create or update an establishment. */
export const upsertEstablishment = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["COMPANY_ADMIN"]);
  const lookups = await loadLookups();
  const establishmentId = input.optId("establishmentId");
  const data = {
    name: input.string("name", { max: 200 }),
    code: input.string("code", { max: 40 }).toUpperCase(),
    establishmentType: input.string("establishmentType", { max: 60 }),
    industry: input.optString("industry", 60),
    state: input.string("state", { max: 60 }),
    city: input.optString("city", 100) ?? "",
    address: input.optString("address", 1000) ?? "",
    employeeCount: input.int("employeeCount", 0, 10_000_000),
    contractWorkerCount: input.int("contractWorkerCount", 0, 10_000_000),
    registrations: input.stringList("registrations"),
    businessActivities: input.stringList("businessActivities"),
    departments: input.stringList("departments"),
    status: input.oneOf("status", ["ACTIVE", "INACTIVE"] as const),
  };
  requireLookup(lookups, "establishmentTypes", data.establishmentType, "Establishment type");
  if (data.industry) requireLookup(lookups, "industries", data.industry, "Industry");
  requireLookup(lookups, "states", data.state, "State");
  requireLookupList(lookups, "registrationTypes", data.registrations, "Registration");
  requireLookupList(lookups, "businessActivities", data.businessActivities, "Business activity");
  requireLookupList(lookups, "departments", data.departments, "Department");

  const settings = await loadBilling();
  const col = db.collection(`companies/${companyId}/establishments`);
  const ref = establishmentId ? col.doc(establishmentId) : col.doc();
  await db.runTransaction(async (tx) => {
    const dupe = await tx.get(col.where("code", "==", data.code).limit(2));
    if (dupe.docs.some((d) => d.id !== ref.id)) throw fail.exists(`An establishment with code ${data.code} already exists`);
    const before = establishmentId ? await tx.get(ref) : null;
    if (establishmentId && !before?.exists) throw fail.notFound("Establishment");
    if (data.status === "ACTIVE" && before?.get("status") !== "ACTIVE") {
      const account = await companyAccount(companyId, txGet(tx));
      if (account) requireRoom(settings, account.data.plan, "establishments", (await accountUsage(account.data.companyIds, txGet(tx))).establishments);
    }
    tx.set(ref, { ...data, updatedAt: FieldValue.serverTimestamp(), ...(before ? {} : { createdAt: FieldValue.serverTimestamp(), createdBy: caller.uid }) }, { merge: true });
    writeAudit(tx, caller, {
      action: before ? "ESTABLISHMENT_UPDATED" : "ESTABLISHMENT_CREATED",
      recordType: "establishment",
      recordId: ref.id,
      companyId,
      establishmentId: ref.id,
      previous: before?.data() ?? null,
      next: data,
    });
  });
  return { establishmentId: ref.id };
});

/**
 * Company Admin (or Super Admin): add or update a member. Only a Super Admin
 * or the customer who owns the account may grant or remove the COMPANY_ADMIN
 * role. Users cannot change their own membership, except that an account owner
 * may change their own working roles. New users receive a password set-up link, unless a Super Admin
 * sets their first password (optional `password`, new users only).
 */
export const upsertMember = onCall(opts, async (request) => {
  const input = Input.of(request.data);
  const companyId = input.id("companyId");
  const caller = await requireCompanyCaller(request, companyId, ["COMPANY_ADMIN"]);
  const email = input.string("email", { max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail.invalid("Enter a valid email address");
  const displayName = input.string("displayName", { max: 120 });
  const roles = input.stringList("roles", 10) as CompanyRole[];
  if (roles.length === 0) throw fail.invalid("Select at least one role");
  const badRole = roles.find((r) => !COMPANY_ROLES.includes(r));
  if (badRole) throw fail.invalid(`Unknown role ${badRole}`);
  const establishmentIds = input.stringList("establishmentIds", 200, 200);
  const active = input.optBool("active", true);
  const password = readPassword(input, "password", false);
  if (password !== null && !caller.superAdmin) throw fail.denied("Only a Super Admin can set a user's password");

  // Validate establishments exist.
  if (establishmentIds.length) {
    const snaps = await db.getAll(...establishmentIds.map((id) => db.doc(`companies/${companyId}/establishments/${id}`)));
    const missing = snaps.filter((s) => !s.exists).map((s) => s.id);
    if (missing.length) throw fail.invalid(`Unknown establishments: ${missing.join(", ")}`);
  }

  // Check the plan's user limit before any login is created; the transaction below checks it again.
  const settings = await loadBilling();
  const checkUserLimit = async (uid: string | null, get = plainGet) => {
    if (!active) return;
    const account = await companyAccount(companyId, get);
    if (!account) return;
    const usage = await accountUsage(account.data.companyIds, get);
    if (uid === null || !usage.userIds.has(uid)) requireRoom(settings, account.data.plan, "users", usage.users);
  };

  let user;
  let passwordSetupLink: string | null = null;
  let created = false;
  try {
    user = await auth.getUserByEmail(email);
    // Sign-up is public, so an unconfirmed login nobody has used yet may belong to
    // someone else who typed this address. Replace it rather than trust it.
    if (!user.emailVerified && !(await db.doc(`users/${user.uid}`).get()).exists) {
      await checkUserLimit(null);
      await auth.deleteUser(user.uid);
      user = await auth.getUserByEmail(email); // throws user-not-found, so a fresh login is created below
    }
  } catch (e: unknown) {
    if ((e as { code?: string }).code !== "auth/user-not-found") throw e;
    await checkUserLimit(null);
    user = await auth.createUser({ email, displayName, emailVerified: false, disabled: false, ...(password !== null ? { password } : {}) });
    created = true;
    if (password === null) {
      try {
        passwordSetupLink = await auth.generatePasswordResetLink(email);
      } catch (linkError) {
        logger.warn("Could not generate password set-up link", { email, error: String(linkError) });
      }
    }
  }
  if (password !== null && !created) throw fail.conflict("This user already has an account. Use Login and password on the Users page to change their password.");
  if (user.uid === caller.uid && !(caller.accountOwner && active && roles.includes("COMPANY_ADMIN") && establishmentIds.length === 0)) {
    throw fail.denied(caller.accountOwner ? "As the account owner you must stay an active Company Admin with access to every establishment." : "You cannot change your own membership. Ask another administrator.");
  }

  const companyRef = db.doc(`companies/${companyId}`);
  const memberRef = db.doc(`companies/${companyId}/members/${user.uid}`);
  const userRef = db.doc(`users/${user.uid}`);
  await db.runTransaction(async (tx) => {
    const [company, before, userDoc] = await Promise.all([tx.get(companyRef), tx.get(memberRef), tx.get(userRef)]);
    const prevRoles: string[] = before.get("roles") ?? [];
    const adminChanged = prevRoles.includes("COMPANY_ADMIN") !== roles.includes("COMPANY_ADMIN");
    const mayManageAdmins = caller.superAdmin || caller.accountOwner;
    if (!mayManageAdmins && user.uid === company.get("billing.accountId")) throw fail.denied("Only the account owner can change their own membership");
    if (adminChanged && !mayManageAdmins) throw fail.denied(company.get("billing.accountId") ? "Only the account owner can grant or remove the Company Admin role" : "Only a Super Admin can grant or remove the Company Admin role");
    await checkUserLimit(user.uid, txGet(tx));
    if (!mayManageAdmins && prevRoles.includes("COMPANY_ADMIN") && !active) throw fail.denied("Only a Super Admin can deactivate a Company Admin");
    const member = { uid: user.uid, email, displayName, roles, establishmentIds, active, updatedAt: FieldValue.serverTimestamp() };
    tx.set(memberRef, before.exists ? member : { ...member, createdAt: FieldValue.serverTimestamp() }, { merge: true });
    const membership = { companyName: company.get("name") ?? "", roles, active };
    if (userDoc.exists) {
      tx.update(userRef, { [`memberships.${companyId}`]: membership, updatedAt: FieldValue.serverTimestamp() });
    } else {
      tx.set(userRef, { email, displayName, superAdmin: false, active: true, memberships: { [companyId]: membership }, createdAt: FieldValue.serverTimestamp() });
    }
    writeAudit(tx, caller, {
      action: before.exists ? "MEMBER_UPDATED" : "MEMBER_ADDED",
      recordType: "member",
      recordId: user.uid,
      companyId,
      previous: before.exists ? pick(before.data() ?? {}, ["roles", "establishmentIds", "active", "displayName"]) : null,
      next: { email, roles, establishmentIds, active, displayName, ...(password !== null ? { passwordSetBy: "SUPER_ADMIN" } : {}) },
    });
  });
  return { uid: user.uid, passwordSetupLink };
});

/** Reads a password exactly as typed (never trimmed) and checks the password rules. */
function readPassword(input: Input, key: string, required: true): string;
function readPassword(input: Input, key: string, required: false): string | null;
function readPassword(input: Input, key: string, required: boolean): string | null {
  const v = input.raw(key);
  if (v === undefined || v === null || v === "") {
    if (required) throw fail.invalid("Enter a password");
    return null;
  }
  if (typeof v !== "string") throw fail.invalid("The password must be text");
  const problems = passwordProblems(v);
  if (problems.length) throw fail.invalid(`The password is not strong enough: ${problems.join("; ")}`);
  return v;
}

async function getUserOrFail(uid: string) {
  return auth.getUser(uid).catch((e: unknown) => {
    if ((e as { code?: string }).code === "auth/user-not-found") throw fail.notFound("User");
    throw e;
  });
}

/**
 * Super Admin: issue a login link for a user. The link opens a page where the
 * user chooses a new password; it expires, and a newer link replaces it.
 * delivery "COPY" returns the link to share by hand. "EMAIL" checks access and
 * records the request; the console then asks Firebase Authentication to email
 * the same kind of link to the user's address.
 */
export const issueLoginLink = onCall(opts, async (request) => {
  const caller = await requireSuperAdmin(request);
  const input = Input.of(request.data);
  const uid = input.id("uid");
  const delivery = input.oneOf("delivery", ["EMAIL", "COPY"] as const);
  const continueUrl = input.optString("continueUrl", 500);
  if (continueUrl && !/^https?:\/\/\S+$/.test(continueUrl)) throw fail.invalid("continueUrl must be a web address");
  const user = await getUserOrFail(uid);
  if (!user.email) throw fail.invalid("This user has no email address");
  if (user.disabled) throw fail.conflict("This account is deactivated. Reactivate it before sending a login link.");
  const link = delivery === "COPY" ? await auth.generatePasswordResetLink(user.email, continueUrl ? { url: continueUrl } : undefined) : null;
  const batch = db.batch();
  writeAudit(batch, caller, { action: delivery === "EMAIL" ? "LOGIN_LINK_EMAILED" : "LOGIN_LINK_ISSUED", recordType: "user", recordId: uid, companyId: null, next: { email: user.email } });
  await batch.commit();
  return { email: user.email, link };
});

/**
 * Super Admin: set a new password for another user. The user is signed out on
 * every device and signs in again with the new password. ComplyDesk never
 * stores or logs the password.
 */
export const setUserPassword = onCall(opts, async (request) => {
  const caller = await requireSuperAdmin(request);
  const input = Input.of(request.data);
  const uid = input.id("uid");
  if (uid === caller.uid) throw fail.denied("Change your own password with Forgot password on the sign-in page");
  const password = readPassword(input, "password", true);
  const user = await getUserOrFail(uid);
  await auth.updateUser(uid, { password });
  await auth.revokeRefreshTokens(uid);
  const batch = db.batch();
  writeAudit(batch, caller, { action: "PASSWORD_SET_BY_SUPER_ADMIN", recordType: "user", recordId: uid, companyId: null, next: { email: user.email ?? null } });
  await batch.commit();
  return { ok: true };
});


/** Super Admin: activate / deactivate a platform user everywhere (immediate access revocation). */
export const setUserActive = onCall(opts, async (request) => {
  const caller = await requireSuperAdmin(request);
  const input = Input.of(request.data);
  const uid = input.id("uid");
  const active = input.bool("active");
  const reason = input.string("reason", { max: 1000 });
  if (uid === caller.uid) throw fail.denied("You cannot deactivate your own account");
  await auth.updateUser(uid, { disabled: !active });
  if (!active) {
    await auth.revokeRefreshTokens(uid);
    // Stop pushes to the deactivated user's devices straight away.
    await removeAllDevices(uid);
  }
  const batch = db.batch();
  batch.set(db.doc(`users/${uid}`), { active, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  writeAudit(batch, caller, { action: active ? "USER_ACTIVATED" : "USER_DEACTIVATED", recordType: "user", recordId: uid, companyId: null, next: { active }, reason });
  await batch.commit();
  return { ok: true };
});

/** Super Admin: grant or revoke Super Admin. */
export const setSuperAdmin = onCall(opts, async (request) => {
  const caller = await requireSuperAdmin(request);
  const input = Input.of(request.data);
  const email = input.string("email", { max: 254 }).toLowerCase();
  const superAdmin = input.bool("superAdmin");
  const user = await auth.getUserByEmail(email).catch(() => {
    throw fail.notFound("User");
  });
  if (user.uid === caller.uid && !superAdmin) throw fail.denied("You cannot remove your own Super Admin access");
  // Sign-up is public: never promote a login whose owner has not confirmed the address or been added by an administrator.
  if (superAdmin && !user.emailVerified && !(await db.doc(`users/${user.uid}`).get()).exists) throw fail.conflict("This person has not confirmed their email address yet");
  const batch = db.batch();
  batch.set(db.doc(`users/${user.uid}`), { email, displayName: user.displayName ?? email, superAdmin, active: true, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  writeAudit(batch, caller, { action: superAdmin ? "SUPER_ADMIN_GRANTED" : "SUPER_ADMIN_REVOKED", recordType: "user", recordId: user.uid, companyId: null, next: { superAdmin } });
  await batch.commit();
  return { uid: user.uid };
});

/** Any signed-in user: update their own display name. */
export const updateMyProfile = onCall(opts, async (request) => {
  const caller = await requireCaller(request);
  const displayName = Input.of(request.data).string("displayName", { max: 120 });
  await auth.updateUser(caller.uid, { displayName });
  const batch = db.batch();
  batch.update(db.doc(`users/${caller.uid}`), { displayName, updatedAt: FieldValue.serverTimestamp() });
  writeAudit(batch, caller, { action: "PROFILE_UPDATED", recordType: "user", recordId: caller.uid, companyId: null, previous: { displayName: caller.displayName }, next: { displayName } });
  await batch.commit();
  return { ok: true };
});

function pick(obj: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((k) => [k, obj[k] ?? null]));
}

async function refreshMembershipNames(companyId: string, companyName: string): Promise<void> {
  const members = await db.collection(`companies/${companyId}/members`).get();
  for (let i = 0; i < members.docs.length; i += 400) {
    const batch = db.batch();
    for (const m of members.docs.slice(i, i + 400)) {
      batch.set(db.doc(`users/${m.id}`), { memberships: { [companyId]: { companyName } } }, { merge: true });
    }
    await batch.commit();
  }
}
