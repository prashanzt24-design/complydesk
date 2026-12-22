/**
 * Server-side authorisation. Every callable resolves the caller through these
 * helpers; hidden buttons in the clients are never relied on for security.
 */
import type { Timestamp } from "firebase-admin/firestore";
import { CallableRequest } from "firebase-functions/v2/https";
import { COMPANY_ROLES, CompanyRole } from "../domain/types";
import { db, fail } from "./common";

export interface Caller {
  uid: string;
  email: string;
  displayName: string;
  superAdmin: boolean;
}

export interface CompanyCaller extends Caller {
  companyId: string;
  roles: CompanyRole[];
  /** Empty list = access to every establishment. */
  establishmentIds: string[];
  /** True for the customer who signed up and pays for this company. */
  accountOwner: boolean;
}

export interface MemberDoc {
  uid: string;
  email: string;
  displayName: string;
  roles: CompanyRole[];
  establishmentIds: string[];
  active: boolean;
}

/** Resolves an authenticated, active platform user. */
export async function requireCaller(request: CallableRequest<unknown>): Promise<Caller> {
  if (!request.auth) throw fail.unauthenticated();
  const uid = request.auth.uid;
  const snap = await db.doc(`users/${uid}`).get();
  const user = snap.data();
  if (!snap.exists || !user) throw fail.denied("Your account has not been set up. Contact your administrator.");
  if (user.active === false) throw fail.denied("Your account has been deactivated");
  return {
    uid,
    email: String(user.email ?? request.auth.token.email ?? ""),
    displayName: String(user.displayName ?? ""),
    superAdmin: user.superAdmin === true,
  };
}

export async function requireSuperAdmin(request: CallableRequest<unknown>): Promise<Caller> {
  const caller = await requireCaller(request);
  if (!caller.superAdmin) throw fail.denied("Only a Super Admin can perform this action");
  return caller;
}

/**
 * Resolves the caller's membership of a company. Super Admins are treated as
 * having COMPANY_ADMIN authority but never workflow roles (they cannot make,
 * check or approve).
 */
export async function requireCompanyCaller(
  request: CallableRequest<unknown>,
  companyId: string,
  allowedRoles?: readonly CompanyRole[],
): Promise<CompanyCaller> {
  const caller = await requireCaller(request);
  const company = await db.doc(`companies/${companyId}`).get();
  if (!company.exists) throw fail.notFound("Company");
  if (company.get("status") === "INACTIVE" && !caller.superAdmin) throw fail.denied("This company has been deactivated");
  const accessUntil = company.get("billing.accessUntil") as Timestamp | undefined;
  if (accessUntil && accessUntil.toMillis() <= Date.now() && !caller.superAdmin) throw fail.denied("This company's ComplyDesk plan has ended. Its records are safe; renew the plan to continue.");
  const memberSnap = await db.doc(`companies/${companyId}/members/${caller.uid}`).get();
  const member = memberSnap.data() as MemberDoc | undefined;
  let roles: CompanyRole[] = [];
  let establishmentIds: string[] = [];
  if (member && member.active !== false) {
    roles = (member.roles ?? []).filter((r) => COMPANY_ROLES.includes(r));
    establishmentIds = member.establishmentIds ?? [];
  }
  if (caller.superAdmin && !roles.includes("COMPANY_ADMIN")) roles = [...roles, "COMPANY_ADMIN"];
  if (roles.length === 0) throw fail.denied("You are not a member of this company");
  if (allowedRoles && !roles.some((r) => allowedRoles.includes(r))) {
    throw fail.denied(`This action requires one of these roles: ${allowedRoles.join(", ")}`);
  }
  return { ...caller, companyId, roles, establishmentIds, accountOwner: company.get("billing.accountId") === caller.uid };
}

export function canAccessEstablishment(caller: Pick<CompanyCaller, "establishmentIds" | "superAdmin">, establishmentId: string | null): boolean {
  if (caller.superAdmin || caller.establishmentIds.length === 0) return true;
  // Company-level records are only visible to users with access to every establishment.
  return establishmentId !== null && caller.establishmentIds.includes(establishmentId);
}

export function requireEstablishmentAccess(caller: CompanyCaller, establishmentId: string | null): void {
  if (!canAccessEstablishment(caller, establishmentId)) throw fail.denied("You do not have access to this establishment");
}

/** Loads active members of a company, optionally filtered by role and establishment access. */
export async function loadMembers(companyId: string): Promise<MemberDoc[]> {
  const snap = await db.collection(`companies/${companyId}/members`).where("active", "==", true).get();
  return snap.docs.map((d) => ({ ...(d.data() as MemberDoc), uid: d.id }));
}

export function membersWithRole(members: MemberDoc[], role: CompanyRole, establishmentId: string | null): MemberDoc[] {
  return members.filter((m) => m.roles.includes(role) && canAccessEstablishment({ establishmentIds: m.establishmentIds ?? [], superAdmin: false }, establishmentId));
}
