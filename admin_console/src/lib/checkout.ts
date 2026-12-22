/** Opens Razorpay Checkout and confirms the payment with the server. */
import type { BillingCycle, PaidPlanId } from "@domain/billing";
import { call } from "./api";

export interface CheckoutStart {
  checkoutId: string;
  kind: "ORDER" | "SUBSCRIPTION";
  keyId: string;
  practice: boolean;
  amount: number;
  description: string;
  sellerName: string;
  prefill: { name: string; email: string; contact: string };
}

interface RazorpayResult {
  razorpay_payment_id: string;
  razorpay_signature: string;
}
type RazorpayWindow = Window & { Razorpay?: new (options: object) => { open: () => void } };

function loadScript(): Promise<void> {
  if ((window as RazorpayWindow).Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve();
    s.onerror = () => {
      s.remove();
      reject(new Error("The payment window could not be loaded. Check your connection and try again."));
    };
    document.head.appendChild(s);
  });
}

export const startCheckout = (plan: PaidPlanId, cycle: BillingCycle) => call<CheckoutStart>("startCheckout", { plan, cycle });

const confirm = (checkoutId: string, paymentId: string, signature: string) => call<{ status: "PAID" | "PENDING" }>("confirmPayment", { checkoutId, paymentId, signature });

export async function payPractice(c: CheckoutStart) {
  const r = await call<{ paymentId: string; signature: string }>("payPracticeCheckout", { checkoutId: c.checkoutId });
  return confirm(c.checkoutId, r.paymentId, r.signature);
}

/** Resolves to CLOSED when the customer closes the window without paying. */
export async function payWithRazorpay(c: CheckoutStart): Promise<"PAID" | "PENDING" | "CLOSED"> {
  await loadScript();
  const Razorpay = (window as RazorpayWindow).Razorpay!;
  return new Promise((resolve, reject) => {
    new Razorpay({
      key: c.keyId,
      ...(c.kind === "ORDER" ? { order_id: c.checkoutId, amount: c.amount, currency: "INR" } : { subscription_id: c.checkoutId }),
      name: c.sellerName,
      description: c.description,
      prefill: c.prefill,
      theme: { color: "#1f5fa8" },
      handler: (r: RazorpayResult) => confirm(c.checkoutId, r.razorpay_payment_id, r.razorpay_signature).then((x) => resolve(x.status), reject),
      modal: { ondismiss: () => resolve("CLOSED") },
    }).open();
  });
}
