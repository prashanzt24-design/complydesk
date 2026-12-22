/**
 * Minimal Razorpay client: orders (yearly plans), subscriptions (monthly plans
 * that renew by themselves), signature checks. Keys come from Secret Manager.
 *
 * Practice mode replaces Razorpay when the code runs in the local Firebase
 * emulators under a "demo-" project, so the whole purchase can be tried
 * without an account or real money. It can never switch on when deployed.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { logger } from "firebase-functions/v2";
import { defineSecret } from "firebase-functions/params";
import { fail } from "./common";

export const KEY_ID = defineSecret("RAZORPAY_KEY_ID");
export const KEY_SECRET = defineSecret("RAZORPAY_KEY_SECRET");
export const WEBHOOK_SECRET = defineSecret("RAZORPAY_WEBHOOK_SECRET");
export const RAZORPAY_SECRETS = [KEY_ID, KEY_SECRET];

const API = "https://api.razorpay.com/v1";
const PRACTICE_SECRET = "practice-only-secret";

export const practiceMode = () => process.env.FUNCTIONS_EMULATOR === "true" && String(process.env.GCLOUD_PROJECT ?? "").startsWith("demo-");

export type PaymentsStatus = "NOT_SET" | "TEST" | "LIVE" | "PRACTICE";

export function paymentsStatus(): PaymentsStatus {
  if (practiceMode()) return "PRACTICE";
  const id = KEY_ID.value();
  if (/^rzp_live_/.test(id)) return "LIVE";
  return /^rzp_test_/.test(id) ? "TEST" : "NOT_SET";
}

export const publicKey = () => (practiceMode() ? "practice" : KEY_ID.value());
const secret = () => (practiceMode() ? PRACTICE_SECRET : KEY_SECRET.value());

async function api<T>(method: "GET" | "POST", path: string, body?: object): Promise<T> {
  if (paymentsStatus() === "NOT_SET") throw fail.conflict("Online payment is not switched on yet. Please contact us to pay another way.");
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Basic ${Buffer.from(`${KEY_ID.value()}:${KEY_SECRET.value()}`).toString("base64")}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    logger.error("Razorpay could not be reached", { path, error: String(e) });
    throw fail.conflict("The payment service could not be reached. Try again in a minute.");
  }
  const json = (await res.json().catch(() => ({}))) as T & { error?: { code?: string; description?: string } };
  if (!res.ok) {
    logger.error("Razorpay refused a request", { path, status: res.status, code: json.error?.code, description: json.error?.description });
    throw fail.conflict("The payment service refused the request. Try again, or contact us if it continues.");
  }
  return json;
}

const practiceId = (prefix: string) => `${prefix}_practice${randomBytes(8).toString("hex")}`;

export async function createOrder(amount: number, receipt: string, notes: Record<string, string>): Promise<string> {
  if (practiceMode()) return practiceId("order");
  return (await api<{ id: string }>("POST", "/orders", { amount, currency: "INR", receipt, notes })).id;
}

export async function createMonthlyPlan(name: string, amount: number): Promise<string> {
  if (practiceMode()) return practiceId("plan");
  return (await api<{ id: string }>("POST", "/plans", { period: "monthly", interval: 1, item: { name, amount, currency: "INR" } })).id;
}

/** Charged every month for five years unless cancelled. */
export async function createSubscription(planId: string, notes: Record<string, string>): Promise<string> {
  if (practiceMode()) return practiceId("sub");
  return (await api<{ id: string }>("POST", "/subscriptions", { plan_id: planId, total_count: 60, quantity: 1, customer_notify: true, notes })).id;
}

/** Stops future charges. Succeeds when the subscription has already ended. */
export async function cancelSubscription(id: string): Promise<void> {
  if (practiceMode()) return;
  const sub = await api<{ status: string }>("GET", `/subscriptions/${encodeURIComponent(id)}`);
  if (["cancelled", "completed", "expired"].includes(sub.status)) return;
  await api("POST", `/subscriptions/${encodeURIComponent(id)}/cancel`, {});
}

export interface RazorpayPayment {
  id: string;
  amount: number;
  currency: string;
  status: string;
  method: string;
  order_id: string | null;
}

/** Reads the payment, capturing an order payment that is only authorised. */
export async function fetchPayment(id: string, capture: boolean): Promise<RazorpayPayment> {
  const p = await api<RazorpayPayment>("GET", `/payments/${encodeURIComponent(id)}`);
  if (capture && p.status === "authorized") return api<RazorpayPayment>("POST", `/payments/${encodeURIComponent(id)}/capture`, { amount: p.amount, currency: p.currency });
  return p;
}

const sign = (text: string | Buffer, key: string) => createHmac("sha256", key).update(text).digest("hex");

function matches(expected: string, given: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Orders sign "order|payment"; subscriptions sign "payment|subscription". */
const checkoutText = (kind: "ORDER" | "SUBSCRIPTION", referenceId: string, paymentId: string) => (kind === "ORDER" ? `${referenceId}|${paymentId}` : `${paymentId}|${referenceId}`);

export function checkoutSignatureValid(kind: "ORDER" | "SUBSCRIPTION", referenceId: string, paymentId: string, signature: string): boolean {
  const key = secret();
  return key.length > 0 && matches(sign(checkoutText(kind, referenceId, paymentId), key), signature);
}

export function webhookSignatureValid(rawBody: Buffer, signature: string): boolean {
  const key = WEBHOOK_SECRET.value();
  return key.length >= 8 && matches(sign(rawBody, key), signature);
}

/** Practice mode only: what Razorpay Checkout would hand back after a successful payment. */
export function practicePayment(kind: "ORDER" | "SUBSCRIPTION", referenceId: string): { paymentId: string; signature: string } {
  if (!practiceMode()) throw fail.notFound("Practice payment");
  const paymentId = practiceId("pay");
  return { paymentId, signature: sign(checkoutText(kind, referenceId, paymentId), PRACTICE_SECRET) };
}
