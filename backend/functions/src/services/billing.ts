/**
 * Customer accounts. An account (accounts/{ownerUid}) is one paying customer:
 * it holds the plan and its end date, and owns one or more companies. Each
 * company carries a small `billing` copy so that security rules and callables
 * can stop access the moment the plan ends, without waiting for a job.
 * Companies created by a Super Admin have no account and no limits.
 */
import { DocumentReference, DocumentSnapshot, FieldValue, Query, QuerySnapshot, Timestamp, Transaction } from "firebase-admin/firestore";
import { logger } from "firebase-functions/v2";
import { accessEndsAt, BillingCycle, BillingSettings, coveredStates, gstSplit, invoiceNumber, financialYear, limitText, mergeBilling, overLimits, PaidPlanId, periodAfterPayment, PlanId, PlanLimits, Price, Usage } from "../domain/billing";
import { todayInIndia } from "../domain/dates";
import { Caller } from "./access";
import { writeAudit } from "./audit";
import { db, fail } from "./common";
import { cancelSubscription } from "./razorpay";

export interface AccountDoc {
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  organisation: string;
  phone: string;
  address: string;
  /** State code; decides CGST/SGST or IGST. */
  state: string;
  gstin: string;
  plan: PlanId;
  cycle: BillingCycle | null;
  periodStart: string;
  periodEnd: string;
  accessUntil: Timestamp;
  suspended: boolean;
  autoRenew: { subscriptionId: string; status: "ACTIVE" | "PAYMENT_FAILED" } | null;
  /** Replaced subscriptions that Razorpay has not confirmed as cancelled yet. */
  subscriptionsToCancel: string[];
  companyIds: string[];
  /** Total received, in paise. */
  totalPaid: number;
  lastPaymentAt: Timestamp | null;
}

export const accountRef = (id: string) => db.doc(`accounts/${id}`);

export async function loadBilling(): Promise<BillingSettings> {
  return mergeBilling((await db.doc("platform/billing").get()).data() as Partial<BillingSettings> | undefined);
}

type Getter = { doc: (r: DocumentReference) => Promise<DocumentSnapshot>; query: (q: Query) => Promise<QuerySnapshot> };
export const plainGet: Getter = { doc: (r) => r.get(), query: (q) => q.get() };
export const txGet = (tx: Transaction): Getter => ({ doc: (r) => tx.get(r), query: (q) => tx.get(q) });

export interface AccountUsage extends Usage {
  userIds: Set<string>;
}

/** Counts what the account's active companies use. The same person in two companies counts once. */
export async function accountUsage(companyIds: string[], get: Getter = plainGet): Promise<AccountUsage> {
  const parts = await Promise.all(
    companyIds.map(async (id) => {
      const [company, establishments, members] = await Promise.all([
        get.doc(db.doc(`companies/${id}`)),
        get.query(db.collection(`companies/${id}/establishments`).where("status", "==", "ACTIVE")),
        get.query(db.collection(`companies/${id}/members`).where("active", "==", true)),
      ]);
      if (!company.exists || company.get("status") === "INACTIVE") return null;
      return { users: members.docs.map((d) => d.id), establishments: establishments.docs.map((d) => String(d.get("state") ?? "")) };
    }),
  );
  const open = parts.filter((p) => p !== null);
  const userIds = new Set(open.flatMap((p) => p.users));
  return {
    companies: open.length,
    establishments: open.reduce((n, p) => n + p.establishments.length, 0),
    users: userIds.size,
    states: new Set(open.flatMap((p) => p.establishments).filter(Boolean)).size,
    userIds,
  };
}

/** The account a company belongs to, or null for companies a Super Admin created. */
export async function companyAccount(companyId: string, get: Getter = plainGet): Promise<{ id: string; data: AccountDoc } | null> {
  const id = (await get.doc(db.doc(`companies/${companyId}`))).get("billing.accountId") as string | undefined;
  if (!id) return null;
  const snap = await get.doc(accountRef(id));
  return snap.exists ? { id, data: snap.data() as AccountDoc } : null;
}

/** Refuses when adding one more would go over the plan. */
export function requireRoom(settings: BillingSettings, plan: PlanId, key: keyof PlanLimits, inUse: number): void {
  const p = settings.plans[plan];
  const max = p[key];
  if (max !== null && inUse >= max) throw fail.conflict(`Your ${p.name} plan includes ${limitText(key, max)}. Upgrade on the Plan and billing page to add more.`);
}

/** State codes whose law lists this company may use; null = no restriction. */
export async function statesCoveredForCompany(companyId: string): Promise<string[] | null> {
  const [account, settings] = await Promise.all([companyAccount(companyId), loadBilling()]);
  if (!account) return null;
  const max = settings.plans[account.data.plan].states;
  if (max === null) return null;
  const [company, establishments] = await Promise.all([
    db.doc(`companies/${companyId}`).get(),
    db.collection(`companies/${companyId}/establishments`).where("status", "==", "ACTIVE").get(),
  ]);
  const ordered = establishments.docs.sort((a, b) => a.createTime.toMillis() - b.createTime.toMillis());
  return coveredStates(ordered.map((d) => String(d.get("state") ?? "")), String(company.get("state") ?? ""), max);
}

export const companyBilling = (accountId: string, a: Pick<AccountDoc, "plan" | "accessUntil">) => ({ accountId, plan: a.plan, accessUntil: a.accessUntil });

/** Saves account changes and copies plan and access date to its companies. */
export function writeAccess(tx: Transaction, accountId: string, account: AccountDoc, changes: Partial<AccountDoc>, graceDays: number): void {
  const next = { ...account, ...changes };
  const accessUntil = next.suspended ? Timestamp.fromMillis(0) : Timestamp.fromDate(accessEndsAt(next, graceDays));
  tx.update(accountRef(accountId), { ...changes, accessUntil, updatedAt: FieldValue.serverTimestamp() });
  for (const id of next.companyIds) tx.update(db.doc(`companies/${id}`), { billing: companyBilling(accountId, { plan: next.plan, accessUntil }) });
}

export interface PaymentInput {
  accountId: string;
  /** Document id; the same payment is never applied twice. */
  paymentId: string;
  source: "RAZORPAY" | "MANUAL";
  plan: PaidPlanId;
  cycle: BillingCycle;
  price: Price;
  method: string;
  reference: string;
  actor: Caller | { uid: string; email: string };
  /** The order or subscription this payment belongs to. */
  checkoutId?: string;
  subscriptionId?: string | null;
}

export type PaymentOutcome = "APPLIED" | "ALREADY_APPLIED" | "NEEDS_REVIEW";

/**
 * Records a received payment, issues its invoice number and extends the plan,
 * all in one transaction. A payment that no longer matches the customer's plan
 * (for example from a subscription that was already replaced) is kept for the
 * owner to review and changes nothing else.
 */
export async function applyPayment(p: PaymentInput): Promise<PaymentOutcome> {
  const today = todayInIndia();
  const payRef = db.doc(`payments/${p.paymentId}`);
  const counterRef = db.doc(`platform/invoices_${financialYear(today)}`);
  const outcome = await db.runTransaction(async (tx): Promise<PaymentOutcome> => {
    const checkoutRef = p.checkoutId ? db.doc(`checkouts/${p.checkoutId}`) : null;
    const [existing, accountSnap, counter, settingsSnap, checkout] = await Promise.all([
      tx.get(payRef),
      tx.get(accountRef(p.accountId)),
      tx.get(counterRef),
      tx.get(db.doc("platform/billing")),
      checkoutRef ? tx.get(checkoutRef) : null,
    ]);
    if (existing.exists) return "ALREADY_APPLIED";
    if (!accountSnap.exists) throw fail.notFound("Customer account");
    const account = accountSnap.data() as AccountDoc;
    const settings = mergeBilling(settingsSnap.data() as Partial<BillingSettings> | undefined);
    const common = {
      accountId: p.accountId,
      organisation: account.organisation,
      ownerEmail: account.ownerEmail,
      plan: p.plan,
      planName: settings.plans[p.plan].name,
      cycle: p.cycle,
      ...p.price,
      source: p.source,
      method: p.method,
      reference: p.reference,
      date: today,
      createdAt: FieldValue.serverTimestamp(),
    };
    const replaced = !!p.subscriptionId && checkout?.get("status") === "PAID" && account.autoRenew?.subscriptionId !== p.subscriptionId;
    if (replaced) {
      tx.set(payRef, { ...common, status: "NEEDS_REVIEW", note: "Charged by an automatic renewal that had already been stopped or replaced. Check whether to refund it in Razorpay." });
      writeAudit(tx, p.actor, { action: "PAYMENT_NEEDS_REVIEW", recordType: "payment", recordId: p.paymentId, companyId: null, next: { accountId: p.accountId, total: p.price.total } });
      return "NEEDS_REVIEW";
    }

    const period = periodAfterPayment(account, { plan: p.plan, cycle: p.cycle }, today, settings);
    const serial = ((counter.get("last") as number | undefined) ?? 0) + 1;
    const invoiceNo = invoiceNumber(settings.invoicePrefix, today, serial);
    const { seller } = settings;
    tx.set(counterRef, { last: serial });
    tx.set(payRef, {
      ...common,
      status: "PAID",
      invoiceNo,
      periodStart: period.start,
      periodEnd: period.end,
      invoice: {
        gst: p.price.gst > 0,
        gstPercent: p.price.gst > 0 ? settings.gstPercent : 0,
        sacCode: settings.sacCode,
        ...gstSplit(p.price.gst, seller.state, account.state),
        seller,
        buyer: { name: account.organisation, address: account.address, state: account.state, gstin: account.gstin, email: account.ownerEmail },
      },
    });
    const old = account.autoRenew?.subscriptionId;
    const toCancel = old && old !== p.subscriptionId ? [old] : [];
    writeAccess(tx, p.accountId, account, {
      plan: p.plan,
      cycle: p.cycle,
      periodStart: period.start,
      periodEnd: period.end,
      autoRenew: p.subscriptionId ? { subscriptionId: p.subscriptionId, status: "ACTIVE" } : null,
      subscriptionsToCancel: Array.from(new Set([...account.subscriptionsToCancel, ...toCancel])),
      totalPaid: account.totalPaid + p.price.total,
      lastPaymentAt: Timestamp.now(),
    }, settings.graceDays);
    if (checkoutRef) tx.set(checkoutRef, { status: "PAID", paidAt: FieldValue.serverTimestamp() }, { merge: true });
    writeAudit(tx, p.actor, {
      action: "PAYMENT_RECEIVED",
      recordType: "payment",
      recordId: p.paymentId,
      companyId: null,
      previous: { plan: account.plan, cycle: account.cycle, periodEnd: account.periodEnd },
      next: { accountId: p.accountId, plan: p.plan, cycle: p.cycle, periodEnd: period.end, creditDays: period.creditDays, total: p.price.total, invoiceNo, source: p.source },
    });
    return "APPLIED";
  });
  if (outcome === "APPLIED") await cancelReplacedSubscriptions(p.accountId);
  return outcome;
}

/** Stops replaced subscriptions at Razorpay. Failures stay on the account and are retried daily. */
export async function cancelReplacedSubscriptions(accountId: string): Promise<void> {
  const ids = ((await accountRef(accountId).get()).get("subscriptionsToCancel") as string[] | undefined) ?? [];
  for (const id of ids) {
    try {
      await cancelSubscription(id);
      await accountRef(accountId).update({ subscriptionsToCancel: FieldValue.arrayRemove(id) });
    } catch (e) {
      logger.error("Could not cancel a replaced subscription; it will be retried", { accountId, subscriptionId: id, error: String(e) });
    }
  }
}

/** Refuses a plan that is too small for what the customer already uses. */
export async function requireFits(account: AccountDoc, plan: PaidPlanId, settings: BillingSettings): Promise<void> {
  const problems = overLimits(await accountUsage(account.companyIds), settings.plans[plan]);
  if (problems.length) throw fail.conflict(`The ${settings.plans[plan].name} plan is too small for this account: ${problems.join("; ")}.`);
}
