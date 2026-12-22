/**
 * Selling ComplyDesk: public plan list, free demo sign-up, checkout and
 * renewals through Razorpay, and the owner's (Super Admin's) customer controls.
 */
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { logger } from "firebase-functions/v2";
import { onCall, onRequest } from "firebase-functions/v2/https";
import { accessEndsAt, BILLING_CYCLES, BillingCycle, BillingSettings, GSTIN_PATTERN, mergeBilling, PAID_PLAN_IDS, PaidPlanId, PLAN_IDS, Price, priceOf, splitTotal, validateBilling } from "../domain/billing";
import { addDays, diffDays, todayInIndia } from "../domain/dates";
import { CompanyRole } from "../domain/types";
import { Caller, requireCaller, requireSuperAdmin } from "../services/access";
import { SYSTEM_ACTOR, writeAudit } from "../services/audit";
import { AccountDoc, accountRef, accountUsage, applyPayment, cancelReplacedSubscriptions, companyBilling, loadBilling, requireFits, writeAccess } from "../services/billing";
import { db, fail, Input, REGION } from "../services/common";
import { loadLookups } from "../services/config";
import { NotificationInput, sendNotificationsOnce } from "../services/notify";
import { checkoutSignatureValid, createMonthlyPlan, createOrder, createSubscription, fetchPayment, paymentsStatus, practiceMode, practicePayment, publicKey, RAZORPAY_SECRETS, WEBHOOK_SECRET, webhookSignatureValid } from "../services/razorpay";

const opts = { region: REGION };
const paymentOpts = { region: REGION, secrets: RAZORPAY_SECRETS };

/** Roles the person who signs up gets, so one or two people can run the whole app. */
export const OWNER_ROLES: CompanyRole[] = ["COMPANY_ADMIN", "COMPLIANCE_MANAGER", "MAKER", "CHECKER", "APPROVER"];

let publicCache: { at: number; value: object } | null = null;

/** Anyone: plans, prices and the seller's contact details for the website, and the lists the sign-up form needs. */
export const getPublicPlans = onCall({ ...opts, maxInstances: 10 }, async () => {
  if (publicCache && Date.now() - publicCache.at < 30_000) return publicCache.value;
  const [s, lookups] = await Promise.all([loadBilling(), loadLookups()]);
  const list = (items: Array<{ code: string; label?: string; active?: boolean }>) => items.filter((i) => i.active !== false).map((i) => ({ code: i.code, label: i.label ?? i.code }));
  const value = {
    settings: s,
    lists: { states: list(lookups.states), industries: list(lookups.industries), companyTypes: list(lookups.companyTypes), establishmentTypes: list(lookups.establishmentTypes) },
  };
  publicCache = { at: Date.now(), value };
  return value;
});

function readPhone(input: Input): string {
  const phone = input.string("phone", { max: 20 });
  if (!/^\+?[0-9][0-9 -]{8,17}$/.test(phone)) throw fail.invalid("Enter a valid phone number");
  return phone;
}

function readGstin(input: Input): string {
  const gstin = (input.optString("gstin", 15) ?? "").toUpperCase();
  if (gstin && !GSTIN_PATTERN.test(gstin)) throw fail.invalid("The GSTIN is not valid. Leave it empty if you do not have one.");
  return gstin;
}

/**
 * A newly signed-up user with a confirmed email address: start the free demo.
 * Creates the customer account, its first company and first factory.
 */
export const startTrial = onCall({ ...opts, maxInstances: 10 }, async (request) => {
  if (!request.auth) throw fail.unauthenticated();
  if (request.auth.token.email_verified !== true || !request.auth.token.email) throw fail.denied("Confirm your email address first");
  const uid = request.auth.uid;
  const email = request.auth.token.email.toLowerCase();
  const input = Input.of(request.data);
  const [settings, lookups] = await Promise.all([loadBilling(), loadLookups()]);
  const pick = (key: "states" | "industries" | "companyTypes" | "establishmentTypes", field: string, label: string) => {
    const code = input.string(field, { max: 60 });
    if (!lookups[key].some((i) => i.code === code && i.active !== false)) throw fail.invalid(`Choose a ${label} from the list`);
    return code;
  };
  const ownerName = input.string("ownerName", { max: 120 });
  const organisation = input.string("organisation", { max: 200 });
  const phone = readPhone(input);
  const state = pick("states", "state", "state");
  const industry = pick("industries", "industry", "type of industry");
  const companyType = pick("companyTypes", "companyType", "company type");
  const establishmentType = pick("establishmentTypes", "establishmentType", "type of site");
  const siteName = input.string("siteName", { max: 200 });
  const city = input.optString("city", 100) ?? "";
  const employeeCount = input.int("employeeCount", 0, 10_000_000);
  const contractWorkerCount = input.int("contractWorkerCount", 0, 10_000_000);

  const today = todayInIndia();
  const period = { plan: "DEMO" as const, cycle: null, periodStart: today, periodEnd: addDays(today, settings.trialDays - 1) };
  const accessUntil = Timestamp.fromDate(accessEndsAt(period, settings.graceDays));
  const companyRef = db.collection("companies").doc();
  const siteRef = companyRef.collection("establishments").doc();
  const userRef = db.doc(`users/${uid}`);
  const actor = { uid, email };
  await db.runTransaction(async (tx) => {
    const [account, user] = await Promise.all([tx.get(accountRef(uid)), tx.get(userRef)]);
    if (account.exists) throw fail.exists("You have already used the free demo. Sign in to continue.");
    if (user.get("active") === false) throw fail.denied("Your account has been deactivated");
    const doc: AccountDoc = {
      ownerUid: uid, ownerEmail: email, ownerName, organisation, phone, address: "", state, gstin: "",
      ...period, accessUntil, suspended: false, autoRenew: null, subscriptionsToCancel: [], companyIds: [companyRef.id], totalPaid: 0, lastPaymentAt: null,
    };
    tx.create(accountRef(uid), { ...doc, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    const base = { employeeCount, contractWorkerCount, registrations: [], businessActivities: [] };
    tx.create(companyRef, {
      name: organisation, legalName: "", companyType, industry, state, address: "", cin: "", pan: "", gstin: "", ...base,
      status: "ACTIVE", settings: { dueWindowDays: null, allowDefinitionSelfApproval: false }, billing: companyBilling(uid, doc),
      createdAt: FieldValue.serverTimestamp(), createdBy: uid, updatedAt: FieldValue.serverTimestamp(),
    });
    tx.create(siteRef, {
      name: siteName, code: "SITE-1", establishmentType, industry: null, state, city, address: "", ...base, departments: [], status: "ACTIVE",
      createdAt: FieldValue.serverTimestamp(), createdBy: uid, updatedAt: FieldValue.serverTimestamp(),
    });
    addOwner(tx, companyRef, { uid, email, displayName: ownerName }, organisation, user.exists);
    writeAudit(tx, actor, { action: "TRIAL_STARTED", recordType: "account", recordId: uid, companyId: companyRef.id, next: { organisation, state, periodEnd: period.periodEnd } });
  });
  return { companyId: companyRef.id, periodEnd: period.periodEnd };
});

/** Makes the account owner a member of their company with every working role. */
export function addOwner(tx: FirebaseFirestore.Transaction, companyRef: FirebaseFirestore.DocumentReference, owner: { uid: string; email: string; displayName: string }, companyName: string, userExists: boolean): void {
  tx.create(companyRef.collection("members").doc(owner.uid), {
    ...owner, roles: OWNER_ROLES, establishmentIds: [], active: true, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
  });
  const membership = { companyName, roles: OWNER_ROLES, active: true };
  const userRef = db.doc(`users/${owner.uid}`);
  if (userExists) tx.update(userRef, { [`memberships.${companyRef.id}`]: membership, updatedAt: FieldValue.serverTimestamp() });
  else tx.set(userRef, { email: owner.email, displayName: owner.displayName, superAdmin: false, active: true, memberships: { [companyRef.id]: membership }, createdAt: FieldValue.serverTimestamp() });
}

async function loadAccount(id: string): Promise<AccountDoc> {
  const snap = await accountRef(id).get();
  if (!snap.exists) throw fail.notFound("Customer account");
  return snap.data() as AccountDoc;
}

/** Account owner: the details printed on invoices. */
export const updateBillingDetails = onCall(opts, async (request) => {
  const caller = await requireCaller(request);
  await loadAccount(caller.uid);
  const input = Input.of(request.data);
  const state = input.string("state", { max: 60 });
  if (!(await loadLookups()).states.some((s) => s.code === state)) throw fail.invalid("Choose a state from the list");
  const next = { organisation: input.string("organisation", { max: 200 }), phone: readPhone(input), address: input.optString("address", 1000) ?? "", state, gstin: readGstin(input) };
  const batch = db.batch();
  batch.update(accountRef(caller.uid), { ...next, updatedAt: FieldValue.serverTimestamp() });
  writeAudit(batch, caller, { action: "BILLING_DETAILS_UPDATED", recordType: "account", recordId: caller.uid, companyId: null, next });
  await batch.commit();
  return { ok: true };
});

interface Checkout {
  accountId: string;
  kind: "ORDER" | "SUBSCRIPTION";
  plan: PaidPlanId;
  cycle: BillingCycle;
  price: Price;
  status: "OPEN" | "PAID";
}

/** One Razorpay plan per key, plan and amount, created the first time it is needed. */
async function monthlyPlanId(settings: BillingSettings, plan: PaidPlanId, total: number): Promise<string> {
  const ref = db.doc("platform/razorpayPlans");
  const key = `${publicKey()}_${plan}_${total}`.replace(/[^A-Za-z0-9_]/g, "_");
  const known = (await ref.get()).get(key) as string | undefined;
  if (known) return known;
  const id = await createMonthlyPlan(`ComplyDesk ${settings.plans[plan].name} (monthly)`, total);
  await ref.set({ [key]: id }, { merge: true });
  return id;
}

/**
 * Account owner: begin a purchase. Monthly plans become a subscription that
 * renews by itself; yearly plans are a single payment, because RBI rules need
 * the customer's approval for each automatic payment above ₹15,000.
 */
export const startCheckout = onCall(paymentOpts, async (request) => {
  const caller = await requireCaller(request);
  const input = Input.of(request.data);
  const plan = input.oneOf("plan", PAID_PLAN_IDS);
  const cycle = input.oneOf("cycle", BILLING_CYCLES);
  const [account, settings] = await Promise.all([loadAccount(caller.uid), loadBilling()]);
  if (account.suspended) throw fail.conflict("This account is paused. Please contact us.");
  if (cycle === "MONTHLY" && account.plan === plan && account.cycle === "MONTHLY" && account.autoRenew?.status === "ACTIVE") throw fail.conflict("This plan already renews automatically every month.");
  await requireFits(account, plan, settings);
  const price = priceOf(settings, plan, cycle);
  const notes = { accountId: caller.uid, plan, cycle };
  const kind = cycle === "MONTHLY" ? "SUBSCRIPTION" : "ORDER";
  const id = kind === "SUBSCRIPTION" ? await createSubscription(await monthlyPlanId(settings, plan, price.total), notes) : await createOrder(price.total, `CD-${Date.now()}`, notes);
  const checkout: Checkout = { accountId: caller.uid, kind, plan, cycle, price, status: "OPEN" };
  await db.doc(`checkouts/${id}`).set({ ...checkout, createdAt: FieldValue.serverTimestamp() });
  return {
    checkoutId: id,
    kind,
    keyId: publicKey(),
    practice: practiceMode(),
    amount: price.total,
    description: `${settings.plans[plan].name} plan, ${cycle === "MONTHLY" ? "monthly" : "yearly"}`,
    sellerName: settings.seller.name || "ComplyDesk",
    prefill: { name: account.ownerName, email: account.ownerEmail, contact: account.phone },
  };
});

/** Practice server only: pays a checkout without Razorpay. */
export const payPracticeCheckout = onCall(opts, async (request) => {
  if (!practiceMode()) throw fail.notFound("Practice payment");
  const caller = await requireCaller(request);
  const checkoutId = Input.of(request.data).id("checkoutId");
  const snap = await db.doc(`checkouts/${checkoutId}`).get();
  if (snap.get("accountId") !== caller.uid) throw fail.notFound("Checkout");
  return practicePayment(snap.get("kind"), checkoutId);
});

async function applyCheckout(checkoutId: string, checkout: Checkout, paymentId: string, method: string, actor: Caller | typeof SYSTEM_ACTOR) {
  return applyPayment({
    accountId: checkout.accountId,
    paymentId,
    source: "RAZORPAY",
    plan: checkout.plan,
    cycle: checkout.cycle,
    price: checkout.price,
    method,
    reference: paymentId,
    actor,
    checkoutId,
    subscriptionId: checkout.kind === "SUBSCRIPTION" ? checkoutId : null,
  });
}

/**
 * Account owner: confirm a payment right after checkout so the plan switches on
 * at once. Razorpay's webhook does the same if the browser was closed early.
 */
export const confirmPayment = onCall(paymentOpts, async (request) => {
  const caller = await requireCaller(request);
  const input = Input.of(request.data);
  const checkoutId = input.id("checkoutId");
  const paymentId = input.id("paymentId");
  const signature = input.string("signature", { max: 200 });
  const snap = await db.doc(`checkouts/${checkoutId}`).get();
  const checkout = snap.data() as Checkout | undefined;
  if (!checkout || checkout.accountId !== caller.uid) throw fail.notFound("Checkout");
  if (!checkoutSignatureValid(checkout.kind, checkoutId, paymentId, signature)) throw fail.denied("The payment could not be verified");
  let method = "practice";
  if (!practiceMode()) {
    const payment = await fetchPayment(paymentId, checkout.kind === "ORDER");
    if (payment.status !== "captured" || payment.amount !== checkout.price.total || payment.currency !== "INR") return { status: "PENDING" as const };
    method = payment.method;
  }
  await applyCheckout(checkoutId, checkout, paymentId, method, caller);
  return { status: "PAID" as const };
});

/** Account owner: stop automatic monthly renewal. The plan stays on until its paid days end. */
export const cancelAutoRenew = onCall(paymentOpts, async (request) => {
  const caller = await requireCaller(request);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(accountRef(caller.uid));
    const id = snap.get("autoRenew.subscriptionId") as string | undefined;
    if (!id) throw fail.conflict("Automatic renewal is already off");
    tx.update(snap.ref, { autoRenew: null, subscriptionsToCancel: FieldValue.arrayUnion(id), updatedAt: FieldValue.serverTimestamp() });
    writeAudit(tx, caller, { action: "AUTO_RENEW_STOPPED", recordType: "account", recordId: caller.uid, companyId: null, previous: { subscriptionId: id } });
  });
  await cancelReplacedSubscriptions(caller.uid);
  return { ok: true };
});

interface WebhookBody {
  event?: string;
  payload?: {
    payment?: { entity?: { id: string; amount: number; currency: string; status: string; method: string; order_id?: string | null } };
    subscription?: { entity?: { id: string } };
    refund?: { entity?: { id: string; payment_id: string; amount: number } };
  };
}

/** Applies one verified Razorpay event. Unknown events and references are ignored. */
export async function handleWebhook(body: WebhookBody): Promise<string> {
  const payment = body.payload?.payment?.entity;
  const subscriptionId = body.payload?.subscription?.entity?.id;
  switch (body.event) {
    case "payment.captured":
    case "subscription.charged": {
      // Subscription payments also raise payment.captured; only subscription.charged names the subscription.
      const id = body.event === "subscription.charged" ? subscriptionId : payment?.order_id;
      if (!id || !payment) return "ignored";
      const checkout = (await db.doc(`checkouts/${id}`).get()).data() as Checkout | undefined;
      if (!checkout) return "ignored";
      if (payment.amount !== checkout.price.total || payment.currency !== "INR") {
        const flagged = { accountId: checkout.accountId, plan: checkout.plan, cycle: checkout.cycle, base: payment.amount, gst: 0, total: payment.amount, source: "RAZORPAY", method: payment.method, reference: payment.id, date: todayInIndia(), status: "NEEDS_REVIEW", note: "The amount received does not match the price of the plan." };
        await db.doc(`payments/${payment.id}`).create({ ...flagged, createdAt: FieldValue.serverTimestamp() }).catch((e: { code?: number }) => {
          if (e.code !== 6) throw e; // 6 = already exists (repeated delivery)
        });
        return "needs review";
      }
      return applyCheckout(id, checkout, payment.id, payment.method, SYSTEM_ACTOR);
    }
    case "subscription.pending":
    case "subscription.halted":
    case "subscription.cancelled":
    case "subscription.completed": {
      if (!subscriptionId) return "ignored";
      const accountId = (await db.doc(`checkouts/${subscriptionId}`).get()).get("accountId") as string | undefined;
      if (!accountId) return "ignored";
      const ended = body.event === "subscription.cancelled" || body.event === "subscription.completed";
      const changed = await db.runTransaction(async (tx) => {
        const snap = await tx.get(accountRef(accountId));
        if (snap.get("autoRenew.subscriptionId") !== subscriptionId) return false;
        tx.update(snap.ref, { autoRenew: ended ? null : { subscriptionId, status: "PAYMENT_FAILED" }, updatedAt: FieldValue.serverTimestamp() });
        writeAudit(tx, SYSTEM_ACTOR, { action: ended ? "AUTO_RENEW_ENDED" : "AUTO_RENEW_PAYMENT_FAILED", recordType: "account", recordId: accountId, companyId: null, next: { event: body.event } });
        return true;
      });
      if (changed) {
        const text = ended ? "Automatic renewal has ended. Renew on the Plan and billing page to keep using ComplyDesk." : "The automatic payment for your plan failed. Please renew on the Plan and billing page.";
        await sendNotificationsOnce([{ uid: accountId, n: { type: "SYSTEM", title: "Your ComplyDesk plan", body: text, companyId: null, dedupeKey: `renew_${subscriptionId}_${body.event}_${todayInIndia()}` } }]);
      }
      return changed ? "updated" : "ignored";
    }
    case "refund.processed": {
      const refund = body.payload?.refund?.entity;
      if (!refund) return "ignored";
      const ref = db.doc(`payments/${refund.payment_id}`);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const seen = (snap.get("refunds") ?? {}) as Record<string, number>;
        if (!snap.exists || seen[refund.id] !== undefined) return "ignored";
        const refunded = Object.values(seen).reduce((a, b) => a + b, 0) + refund.amount;
        tx.update(ref, { refunds: { ...seen, [refund.id]: refund.amount }, refunded, ...(refunded >= (snap.get("total") as number) ? { status: "REFUNDED" } : {}) });
        writeAudit(tx, SYSTEM_ACTOR, { action: "PAYMENT_REFUNDED", recordType: "payment", recordId: refund.payment_id, companyId: null, next: { refundId: refund.id, amount: refund.amount } });
        return "refunded";
      });
    }
    default:
      return "ignored";
  }
}

/** Razorpay calls this address after every payment event. */
export const razorpayWebhook = onRequest({ region: REGION, secrets: [...RAZORPAY_SECRETS, WEBHOOK_SECRET], maxInstances: 10 }, async (req, res) => {
  if (req.method !== "POST" || !webhookSignatureValid(req.rawBody ?? Buffer.alloc(0), String(req.get("x-razorpay-signature") ?? ""))) {
    res.status(400).send("Invalid signature");
    return;
  }
  try {
    const result = await handleWebhook(req.body as WebhookBody);
    logger.info("Razorpay event handled", { event: (req.body as WebhookBody).event, result });
    res.status(200).send("ok");
  } catch (e) {
    // A failure status makes Razorpay deliver the event again.
    logger.error("Razorpay event failed", { event: (req.body as WebhookBody).event, error: String(e) });
    res.status(500).send("error");
  }
});

// ------------------------------------------------------------------- owner

/** Super Admin: prices, limits, demo length, GST and business details. */
export const saveBillingSettings = onCall(opts, async (request) => {
  const caller = await requireSuperAdmin(request);
  const input = Input.of(request.data);
  const raw = input.object("settings");
  const text = (o: Record<string, unknown>, k: string, max: number) => {
    const v = o[k] ?? "";
    if (typeof v !== "string" || v.trim().length > max) throw fail.invalid(`${k} is not valid`);
    return v.trim();
  };
  const obj = (v: unknown) => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {});
  const seller = obj(raw.seller);
  const plans = obj(raw.plans);
  const next = {
    trialDays: raw.trialDays, graceDays: raw.graceDays, gstEnabled: raw.gstEnabled, gstPercent: raw.gstPercent,
    sacCode: text(raw, "sacCode", 8), invoicePrefix: text(raw, "invoicePrefix", 4).toUpperCase(),
    seller: { name: text(seller, "name", 200), address: text(seller, "address", 1000), state: text(seller, "state", 60), gstin: text(seller, "gstin", 15).toUpperCase(), email: text(seller, "email", 254), phone: text(seller, "phone", 20) },
    plans: Object.fromEntries(PLAN_IDS.map((id) => {
      const p = obj(plans[id]);
      const limit = (k: string) => (p[k] === undefined ? null : p[k]);
      return [id, { name: text(p, "name", 40), monthlyPrice: id === "DEMO" ? 0 : p.monthlyPrice, yearlyPrice: id === "DEMO" ? 0 : p.yearlyPrice, companies: limit("companies"), establishments: limit("establishments"), users: limit("users"), states: limit("states") }];
    })),
  } as unknown as BillingSettings;
  const errors = validateBilling(next);
  if (errors.length) throw fail.invalid(errors.join(". "));
  const ref = db.doc("platform/billing");
  await db.runTransaction(async (tx) => {
    const before = await tx.get(ref);
    tx.set(ref, { ...next, updatedAt: FieldValue.serverTimestamp(), updatedBy: caller.uid });
    writeAudit(tx, caller, { action: "BILLING_SETTINGS_UPDATED", recordType: "config", recordId: "billing", companyId: null, previous: before.data() ?? null, next });
  });
  publicCache = null;
  return { ok: true };
});

/** Super Admin: whether online payments are connected (never returns the keys). */
export const getPaymentSetup = onCall({ region: REGION, secrets: [...RAZORPAY_SECRETS, WEBHOOK_SECRET] }, async (request) => {
  await requireSuperAdmin(request);
  return { payments: paymentsStatus(), webhook: practiceMode() || WEBHOOK_SECRET.value().length >= 8 };
});

/** Super Admin: a customer's current usage against their plan. */
export const getAccountUsage = onCall(opts, async (request) => {
  const caller = await requireCaller(request);
  const accountId = Input.of(request.data).id("accountId");
  if (!caller.superAdmin && accountId !== caller.uid) throw fail.denied();
  const { companies, establishments, users, states } = await accountUsage((await loadAccount(accountId)).companyIds);
  return { companies, establishments, users, states };
});

/** Super Admin: record money received outside Razorpay (bank transfer, UPI, cheque, cash). */
export const recordManualPayment = onCall(paymentOpts, async (request) => {
  const caller = await requireSuperAdmin(request);
  const input = Input.of(request.data);
  const accountId = input.id("accountId");
  const plan = input.oneOf("plan", PAID_PLAN_IDS);
  const cycle = input.oneOf("cycle", BILLING_CYCLES);
  const total = input.int("totalRupees", 1, 100_000_000) * 100;
  const method = input.oneOf("method", ["BANK", "UPI", "CHEQUE", "CASH"] as const);
  const reference = input.optString("reference", 100) ?? "";
  const requestId = input.id("clientRequestId");
  const [account, settings] = await Promise.all([loadAccount(accountId), loadBilling()]);
  await requireFits(account, plan, settings);
  await applyPayment({ accountId, paymentId: `manual_${requestId}`, source: "MANUAL", plan, cycle, price: splitTotal(settings, total), method, reference, actor: caller });
  return { ok: true };
});

async function changeAccount(caller: Caller, accountId: string, action: string, reason: string, change: (a: AccountDoc, s: BillingSettings) => Partial<AccountDoc>): Promise<void> {
  await db.runTransaction(async (tx) => {
    const [snap, settings] = await Promise.all([tx.get(accountRef(accountId)), tx.get(db.doc("platform/billing"))]);
    if (!snap.exists) throw fail.notFound("Customer account");
    const account = snap.data() as AccountDoc;
    const s = mergeBilling(settings.data() as Partial<BillingSettings> | undefined);
    const changes = change(account, s);
    writeAccess(tx, accountId, account, changes, s.graceDays);
    writeAudit(tx, caller, { action, recordType: "account", recordId: accountId, companyId: null, previous: { periodEnd: account.periodEnd, suspended: account.suspended }, next: changes, reason });
  });
}

/** Super Admin: give a customer extra free days. */
export const extendAccount = onCall(opts, async (request) => {
  const caller = await requireSuperAdmin(request);
  const input = Input.of(request.data);
  const days = input.int("days", 1, 366);
  const today = todayInIndia();
  await changeAccount(caller, input.id("accountId"), "ACCOUNT_EXTENDED", input.string("reason", { max: 1000 }), (a) => ({ periodEnd: addDays(a.periodEnd < today ? addDays(today, -1) : a.periodEnd, days) }));
  return { ok: true };
});

/** Super Admin: pause a customer at once, or let them back in. Records are kept. */
export const setAccountPaused = onCall(opts, async (request) => {
  const caller = await requireSuperAdmin(request);
  const input = Input.of(request.data);
  const paused = input.bool("paused");
  await changeAccount(caller, input.id("accountId"), paused ? "ACCOUNT_PAUSED" : "ACCOUNT_RESUMED", input.string("reason", { max: 1000 }), () => ({ suspended: paused }));
  return { ok: true };
});

/** Super Admin: mark a flagged payment as dealt with. */
export const resolvePayment = onCall(opts, async (request) => {
  const caller = await requireSuperAdmin(request);
  const input = Input.of(request.data);
  const paymentId = input.id("paymentId");
  const reason = input.string("reason", { max: 1000 });
  const ref = db.doc(`payments/${paymentId}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.get("status") !== "NEEDS_REVIEW") throw fail.conflict("This payment does not need a check");
    tx.update(ref, { status: "REVIEWED", reviewNote: reason });
    writeAudit(tx, caller, { action: "PAYMENT_REVIEWED", recordType: "payment", recordId: paymentId, companyId: null, reason });
  });
  return { ok: true };
});

const REMIND_DAYS = [7, 3, 1, 0];

/** Daily: tell owners when a demo or plan is about to end, and retry unfinished cancellations. */
export async function maintainAccounts(): Promise<{ reminded: number }> {
  const [accounts, settings] = [await db.collection("accounts").get(), await loadBilling()];
  const today = todayInIndia();
  const notes: Array<{ uid: string; n: NotificationInput & { dedupeKey: string } }> = [];
  for (const d of accounts.docs) {
    const a = d.data() as AccountDoc;
    if (a.subscriptionsToCancel.length) await cancelReplacedSubscriptions(d.id);
    if (a.suspended || a.autoRenew?.status === "ACTIVE") continue;
    const left = diffDays(today, a.periodEnd);
    const name = settings.plans[a.plan].name;
    const note = (body: string, key: string) => notes.push({ uid: d.id, n: { type: "SYSTEM", title: "Your ComplyDesk plan", body, companyId: a.companyIds[0] ?? null, dedupeKey: `plan_${a.periodEnd}_${key}` } });
    if (REMIND_DAYS.includes(left)) note(`Your ${name} plan ends ${left === 0 ? "today" : `in ${left} day${left === 1 ? "" : "s"}`}. Renew on the Plan and billing page to keep access.`, String(left));
    else if (left === -1) note(`Your ${name} plan has ended. Your records are safe. Choose a plan to continue.`, "ended");
  }
  return { reminded: await sendNotificationsOnce(notes) };
}
