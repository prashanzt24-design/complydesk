/** Selling ComplyDesk against the emulators: demo, limits, payments, renewals and the end of a plan. */
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assertEmulators, clearAuth, clearFirestore, req } from "./setup";

assertEmulators();
process.env.RAZORPAY_KEY_ID = "rzp_test_abc";
process.env.RAZORPAY_KEY_SECRET = "test-key-secret";
process.env.RAZORPAY_WEBHOOK_SECRET = "test-webhook-secret";

const { db, auth } = await import("../../src/services/common");
const { DEFAULT_LOOKUPS } = await import("../../src/scripts/defaultLookups");
const { DEFAULT_SYSTEM, DEFAULT_NOTIFICATIONS } = await import("../../src/services/config");
const { DEFAULT_BILLING } = await import("../../src/domain/billing");
const { SYSTEM_ACTOR } = await import("../../src/services/audit");
const { loadComplianceLibrary } = await import("../../src/services/library");
const { handleWebhook, maintainAccounts } = await import("../../src/api/billing");
const { todayInIndia, addDays } = await import("../../src/domain/dates");
const api = await import("../../src/index");

const SUPER = "bill-super";
const today = todayInIndia();
/** A signed-in user whose email is confirmed. */
const as = <T>(uid: string, data: T, verified = true) => {
  const r = req(uid, data);
  (r.auth!.token as Record<string, unknown>).email_verified = verified;
  return r;
};
const signUp = (over: object = {}) => ({
  ownerName: "Ravi Shah", organisation: "Shah Castings", phone: "+91 98250 12345", state: "GJ", industry: "MANUFACTURING", companyType: "PVT_LTD",
  establishmentType: "FACTORY", siteName: "Rajkot plant", city: "Rajkot", employeeCount: 150, contractWorkerCount: 20, ...over,
});
const account = async (uid: string) => (await db.doc(`accounts/${uid}`).get()).data()!;
const sign = (text: string) => createHmac("sha256", "test-key-secret").update(text).digest("hex");

/** Stands in for api.razorpay.com. */
const calls: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
let n = 0;
const payments = new Map<string, object>();
vi.stubGlobal("fetch", ((real) => async (url: string | URL, init?: RequestInit) => {
  const u = String(url);
  if (!u.startsWith("https://api.razorpay.com/v1")) return real(url, init);
  const path = u.slice("https://api.razorpay.com/v1".length);
  calls.push({ method: init?.method ?? "GET", path, body: init?.body ? JSON.parse(String(init.body)) : {} });
  const ok = (o: object) => new Response(JSON.stringify(o), { status: 200 });
  if (path === "/orders") return ok({ id: `order_${++n}` });
  if (path === "/plans") return ok({ id: `plan_${++n}` });
  if (path === "/subscriptions") return ok({ id: `sub_${++n}` });
  if (path.startsWith("/payments/")) return ok(payments.get(path.split("/")[2])!);
  if (path.endsWith("/cancel")) return ok({ status: "cancelled" });
  return ok({ status: "active" });
})(globalThis.fetch));

const paid = (id: string, amount: number, status = "captured") => payments.set(id, { id, amount, currency: "INR", status, method: "upi" });
const charged = (sub: string, id: string, amount: number) => ({ event: "subscription.charged", payload: { subscription: { entity: { id: sub } }, payment: { entity: { id, amount, currency: "INR", status: "captured", method: "upi" } } } });

let companyId = "";
let monthlySub = "";

beforeAll(async () => {
  await clearFirestore();
  await clearAuth();
  await db.doc("config/lookups").set(DEFAULT_LOOKUPS);
  await db.doc("config/system").set(DEFAULT_SYSTEM);
  await db.doc("config/notifications").set(DEFAULT_NOTIFICATIONS);
  await loadComplianceLibrary(SYSTEM_ACTOR, { update: false });
  await db.doc(`users/${SUPER}`).set({ email: "super@test.local", displayName: "Super", superAdmin: true, active: true, memberships: {} });
});
afterAll(() => vi.unstubAllGlobals());

describe("free demo", () => {
  it("shows plans to anyone, without private data", async () => {
    const r = (await api.getPublicPlans.run(req(null, {}))) as { settings: { plans: { FULL: { yearlyPrice: number } } } };
    expect(r.settings.plans.FULL.yearlyPrice).toBe(35000);
    expect(JSON.stringify(r)).not.toMatch(/secret|rzp_/);
  });

  it("needs a confirmed email address", async () => {
    await expect(api.startTrial.run(req(null, signUp()))).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(api.startTrial.run(as("ravi", signUp(), false))).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("creates the account, company and factory for 14 days, once", async () => {
    const r = await api.startTrial.run(as("ravi", signUp()));
    companyId = r.companyId;
    expect(r.periodEnd).toBe(addDays(today, 13));
    expect(await account("ravi")).toMatchObject({ plan: "DEMO", companyIds: [companyId], organisation: "Shah Castings" });
    expect((await db.doc("users/ravi").get()).get(`memberships.${companyId}.roles`)).toContain("COMPANY_ADMIN");
    expect((await db.doc("users/ravi").get()).get("superAdmin")).toBe(false);
    await expect(api.startTrial.run(as("ravi", signUp()))).rejects.toMatchObject({ code: "already-exists" });
  });

  it("enforces the demo limits", async () => {
    await api.upsertMember.run(as("ravi", { companyId, email: "second@shah.in", displayName: "Second", roles: ["CHECKER"] }));
    await expect(api.upsertMember.run(as("ravi", { companyId, email: "third@shah.in", displayName: "Third", roles: ["MAKER"] }))).rejects.toThrow(/includes 2 users/);
    await expect(auth.getUserByEmail("third@shah.in")).rejects.toThrow();
    const site = { companyId, name: "Pune", code: "PUNE", establishmentType: "FACTORY", state: "MH", employeeCount: 5, contractWorkerCount: 0, status: "ACTIVE" };
    await expect(api.upsertEstablishment.run(as("ravi", site))).rejects.toThrow(/1 factory or site/);
    await expect(api.createCompany.run(as("ravi", { name: "B", companyType: "PVT_LTD", industry: "MANUFACTURING", state: "GJ", employeeCount: 1, contractWorkerCount: 0 }))).rejects.toThrow(/1 company/);
  });

  it("recommends central and Gujarat laws only, and lets a sole admin approve", async () => {
    await db.doc(`companies/${companyId}`).update({ state: "MH" }); // head office elsewhere
    await api.generateRecommendations.run(as("ravi", { companyId }));
    const ids = (await db.collection(`companies/${companyId}/recommendations`).get()).docs.map((d) => d.id);
    expect(ids).toContain("GJ-FACTORY-LICENCE");
    expect(ids.filter((i) => i.startsWith("MH-"))).toEqual([]);
    const { definitionId } = await api.decideRecommendation.run(as("ravi", { companyId, templateId: "GJ-FACTORY-LICENCE", decision: "ACCEPT" }));
    expect((await api.decideDefinition.run(as("ravi", { companyId, definitionId, version: 1, decision: "APPROVE" }))).status).toBe("ACTIVE");
  });

  it("lets the owner, but no other admin, manage administrators", async () => {
    const second = (await auth.getUserByEmail("second@shah.in")).uid;
    await api.upsertMember.run(as("ravi", { companyId, email: "second@shah.in", displayName: "Second", roles: ["COMPANY_ADMIN", "CHECKER"] }));
    await expect(api.upsertMember.run(as(second, { companyId, email: "ravi@test.local", displayName: "x", roles: ["MAKER"] }))).rejects.toMatchObject({ code: expect.stringMatching(/permission-denied|failed-precondition/) });
    await expect(api.upsertMember.run(as("ravi", { companyId, email: "second@shah.in", displayName: "Second", roles: ["CHECKER"], password: "Passw0rdX" }))).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("does not trust an unconfirmed login someone else created", async () => {
    await api.recordManualPayment.run(req(SUPER, { accountId: "ravi", plan: "STANDARD", cycle: "MONTHLY", totalRupees: 2000, method: "BANK", clientRequestId: "seed" }));
    const planted = await auth.createUser({ email: "boss@shah.in", password: "attacker-knows" });
    const r = await api.upsertMember.run(as("ravi", { companyId, email: "boss@shah.in", displayName: "Boss", roles: ["AUDITOR"] }));
    expect(r.uid).not.toBe(planted.uid);
    expect(r.passwordSetupLink).toBeTruthy();
    const other = await auth.createUser({ email: "fake-super@shah.in", password: "attacker-knows" });
    await expect(api.setSuperAdmin.run(req(SUPER, { email: "fake-super@shah.in", superAdmin: true }))).rejects.toThrow(/not confirmed/);
    expect((await db.doc(`users/${other.uid}`).get()).exists).toBe(false);
  });
});

describe("buying a plan", () => {
  it("switches on a monthly plan only for a genuine payment", async () => {
    await api.startTrial.run(as("meena", signUp({ organisation: "Meena Textiles", state: "MH" })));
    const c = await api.startCheckout.run(as("meena", { plan: "STANDARD", cycle: "MONTHLY" }));
    monthlySub = c.checkoutId;
    expect(c).toMatchObject({ kind: "SUBSCRIPTION", amount: 200000, keyId: "rzp_test_abc", practice: false });
    paid("pay_1", 200000);
    await expect(api.confirmPayment.run(as("meena", { checkoutId: c.checkoutId, paymentId: "pay_1", signature: "0".repeat(64) }))).rejects.toMatchObject({ code: "permission-denied" });
    await expect(api.confirmPayment.run(as("ravi", { checkoutId: c.checkoutId, paymentId: "pay_1", signature: sign(`pay_1|${c.checkoutId}`) }))).rejects.toMatchObject({ code: "not-found" });
    expect((await account("meena")).plan).toBe("DEMO");
    const good = { checkoutId: c.checkoutId, paymentId: "pay_1", signature: sign(`pay_1|${c.checkoutId}`) };
    expect(await api.confirmPayment.run(as("meena", good))).toEqual({ status: "PAID" });
    const a = await account("meena");
    expect(a).toMatchObject({ plan: "STANDARD", cycle: "MONTHLY", totalPaid: 200000, autoRenew: { subscriptionId: monthlySub, status: "ACTIVE" } });
    // The webhook for the same payment changes nothing.
    expect(await handleWebhook(charged(monthlySub, "pay_1", 200000))).toBe("ALREADY_APPLIED");
    expect((await account("meena")).periodEnd).toBe(a.periodEnd);
    expect((await db.doc(`companies/${a.companyIds[0]}`).get()).get("billing.plan")).toBe("STANDARD");
  });

  it("waits for the webhook when the payment is not captured yet", async () => {
    await api.startTrial.run(as("late", signUp()));
    const c = await api.startCheckout.run(as("late", { plan: "FULL", cycle: "MONTHLY" }));
    paid("pay_late", 350000, "authorized");
    expect(await api.confirmPayment.run(as("late", { checkoutId: c.checkoutId, paymentId: "pay_late", signature: sign(`pay_late|${c.checkoutId}`) }))).toEqual({ status: "PENDING" });
    expect(await handleWebhook(charged(c.checkoutId, "pay_late", 350000))).toBe("APPLIED");
    expect((await account("late")).plan).toBe("FULL");
  });

  it("renews every month from the webhook", async () => {
    const before = (await account("meena")).periodEnd;
    expect(await handleWebhook(charged(monthlySub, "pay_2", 200000))).toBe("APPLIED");
    expect((await account("meena")).periodEnd > before).toBe(true);
    expect(await handleWebhook({ event: "subscription.halted", payload: { subscription: { entity: { id: monthlySub } } } })).toBe("updated");
    expect((await account("meena")).autoRenew.status).toBe("PAYMENT_FAILED");
  });

  it("flags a wrong amount instead of applying it", async () => {
    expect(await handleWebhook(charged(monthlySub, "pay_odd", 100))).toBe("needs review");
    expect(await handleWebhook(charged(monthlySub, "pay_odd", 100))).toBe("needs review");
    expect((await db.doc("payments/pay_odd").get()).get("status")).toBe("NEEDS_REVIEW");
    await api.resolvePayment.run(req(SUPER, { paymentId: "pay_odd", reason: "Refunded" }));
    expect((await db.doc("payments/pay_odd").get()).get("status")).toBe("REVIEWED");
  });

  it("upgrades to Full yearly, stops the old renewal and lifts the limits", async () => {
    const c = await api.startCheckout.run(as("meena", { plan: "FULL", cycle: "YEARLY" }));
    expect(c).toMatchObject({ kind: "ORDER", amount: 3500000 });
    paid("pay_3", 3500000);
    await api.confirmPayment.run(as("meena", { checkoutId: c.checkoutId, paymentId: "pay_3", signature: sign(`${c.checkoutId}|pay_3`) }));
    const a = await account("meena");
    expect(a).toMatchObject({ plan: "FULL", cycle: "YEARLY", autoRenew: null, subscriptionsToCancel: [] });
    expect(calls.some((x) => x.path === `/subscriptions/${monthlySub}/cancel`)).toBe(true);
    // A late charge from the stopped subscription must not downgrade the customer.
    expect(await handleWebhook(charged(monthlySub, "pay_stray", 200000))).toBe("NEEDS_REVIEW");
    expect((await account("meena")).plan).toBe("FULL");
    const { companyId: secondCompany } = await api.createCompany.run(as("meena", { name: "Meena Exports", companyType: "PVT_LTD", industry: "MANUFACTURING", state: "GJ", employeeCount: 1, contractWorkerCount: 0 }));
    expect((await account("meena")).companyIds).toHaveLength(2);
    expect((await db.doc(`companies/${secondCompany}`).get()).get("billing.accountId")).toBe("meena");
    await expect(api.startCheckout.run(as("meena", { plan: "STANDARD", cycle: "YEARLY" }))).rejects.toThrow(/too small/);
  });

  it("numbers invoices in one unbroken series, with GST split by state", async () => {
    await expect(api.saveBillingSettings.run(as("meena", { settings: DEFAULT_BILLING }))).rejects.toMatchObject({ code: "permission-denied" });
    await api.saveBillingSettings.run(req(SUPER, { settings: { ...DEFAULT_BILLING, gstEnabled: true, seller: { name: "Prashant Compliance", address: "Rajkot", state: "GJ", gstin: "24ABCDE1234F1Z5", email: "", phone: "" } } }));
    await api.recordManualPayment.run(req(SUPER, { accountId: "ravi", plan: "FULL", cycle: "MONTHLY", totalRupees: 4130, method: "UPI", clientRequestId: "gst1" }));
    await api.recordManualPayment.run(req(SUPER, { accountId: "ravi", plan: "FULL", cycle: "MONTHLY", totalRupees: 4130, method: "UPI", clientRequestId: "gst1" }));
    const p = (await db.doc("payments/manual_gst1").get()).data()!;
    expect(p).toMatchObject({ base: 350000, gst: 63000, total: 413000, invoice: { cgst: 31500, sgst: 31500, igst: 0 } });
    const numbers = (await db.collection("payments").get()).docs.map((d) => d.get("invoiceNo")).filter(Boolean).map((x: string) => Number(x.split("/")[2])).sort((a, b) => a - b);
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
  });

  it("records refunds once", async () => {
    const refund = { event: "refund.processed", payload: { refund: { entity: { id: "rfnd_1", payment_id: "pay_3", amount: 3500000 } } } };
    expect(await handleWebhook(refund)).toBe("refunded");
    expect(await handleWebhook(refund)).toBe("ignored");
    expect((await db.doc("payments/pay_3").get()).get("status")).toBe("REFUNDED");
  });

  it("rejects unsigned webhook calls", async () => {
    const send = async (signature: string, body: object) => {
      const raw = Buffer.from(JSON.stringify(body));
      let status = 0;
      const res = { status: (s: number) => ((status = s), res), send: () => res, on: () => res, setHeader: () => res, getHeader: () => undefined };
      await (api.razorpayWebhook as unknown as (q: object, r: object) => Promise<void>)({ method: "POST", rawBody: raw, body, get: () => signature, headers: {} }, res);
      return status;
    };
    const body = { event: "unknown" };
    expect(await send("bad", body)).toBe(400);
    expect(await send(createHmac("sha256", "test-webhook-secret").update(JSON.stringify(body)).digest("hex"), body)).toBe(200);
  });
});

describe("when a plan ends", () => {
  it("reminds the owner once, then blocks use while keeping the data", async () => {
    const start = await api.startTrial.run(as("ending", signUp({ organisation: "Ending Ltd" })));
    await api.extendAccount.run(req(SUPER, { accountId: "ending", days: 1, reason: "test" }));
    expect((await account("ending")).periodEnd).toBe(addDays(today, 14));
    await db.doc("accounts/ending").update({ periodEnd: addDays(today, 3) });
    expect((await maintainAccounts()).reminded).toBeGreaterThan(0);
    expect((await maintainAccounts()).reminded).toBe(0);
    await api.setAccountPaused.run(req(SUPER, { accountId: "ending", paused: true, reason: "not paid" }));
    await expect(api.generateRecommendations.run(as("ending", { companyId: start.companyId }))).rejects.toThrow(/plan has ended/);
    expect((await db.doc(`companies/${start.companyId}`).get()).exists).toBe(true);
    await api.setAccountPaused.run(req(SUPER, { accountId: "ending", paused: false, reason: "paid" }));
    await api.generateRecommendations.run(as("ending", { companyId: start.companyId }));
  });

  it("keeps owner controls to the Super Admin", async () => {
    for (const f of [api.extendAccount, api.setAccountPaused, api.recordManualPayment, api.getPaymentSetup, api.resolvePayment]) {
      await expect(f.run(as("ravi", {}) as never)).rejects.toMatchObject({ code: "permission-denied" });
    }
    await expect(api.getAccountUsage.run(as("ravi", { accountId: "meena" }))).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("cannot pay by the practice route outside the practice server", async () => {
    await expect(api.payPracticeCheckout.run(as("ravi", { checkoutId: "x" }))).rejects.toMatchObject({ code: "not-found" });
  });
});
