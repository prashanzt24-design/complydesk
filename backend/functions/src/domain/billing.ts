/**
 * Plans, prices, periods and limits for selling ComplyDesk as a service.
 * Pure code shared by the backend and the console. Money is in paise (integers)
 * except the plan prices a Super Admin types, which are whole rupees before GST.
 */
import { addDays, addMonths, daysInMonth, diffDays, ymd } from "./dates";

export const PLAN_IDS = ["DEMO", "STANDARD", "FULL"] as const;
export type PlanId = (typeof PLAN_IDS)[number];
export const PAID_PLAN_IDS = ["STANDARD", "FULL"] as const;
export type PaidPlanId = (typeof PAID_PLAN_IDS)[number];
export const BILLING_CYCLES = ["MONTHLY", "YEARLY"] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];

/** null = unlimited. */
export interface PlanLimits {
  companies: number | null;
  establishments: number | null;
  users: number | null;
  states: number | null;
}

export interface PlanConfig extends PlanLimits {
  name: string;
  /** Rupees before GST. 0 for the demo. */
  monthlyPrice: number;
  yearlyPrice: number;
}

export interface SellerDetails {
  name: string;
  address: string;
  /** State code from config/lookups.states. */
  state: string;
  gstin: string;
  email: string;
  phone: string;
}

export interface BillingSettings {
  trialDays: number;
  /** Days a paid plan keeps working after its last paid day. */
  graceDays: number;
  gstEnabled: boolean;
  gstPercent: number;
  /** Service accounting code printed on invoices. */
  sacCode: string;
  invoicePrefix: string;
  seller: SellerDetails;
  plans: Record<PlanId, PlanConfig>;
}

export const DEFAULT_BILLING: BillingSettings = {
  trialDays: 14,
  graceDays: 3,
  gstEnabled: false,
  gstPercent: 18,
  sacCode: "",
  invoicePrefix: "CD",
  seller: { name: "", address: "", state: "", gstin: "", email: "", phone: "" },
  plans: {
    DEMO: { name: "Free demo", monthlyPrice: 0, yearlyPrice: 0, companies: 1, establishments: 1, users: 2, states: 1 },
    STANDARD: { name: "Standard", monthlyPrice: 2000, yearlyPrice: 20000, companies: 1, establishments: 1, users: 5, states: 1 },
    FULL: { name: "Full", monthlyPrice: 3500, yearlyPrice: 35000, companies: null, establishments: null, users: null, states: null },
  },
};

/** Stored settings over the defaults, so new fields work on older installations. */
export function mergeBilling(stored: Partial<BillingSettings> | undefined): BillingSettings {
  const s = stored ?? {};
  const plans = Object.fromEntries(PLAN_IDS.map((id) => [id, { ...DEFAULT_BILLING.plans[id], ...(s.plans?.[id] ?? {}) }])) as Record<PlanId, PlanConfig>;
  return { ...DEFAULT_BILLING, ...s, seller: { ...DEFAULT_BILLING.seller, ...(s.seller ?? {}) }, plans };
}

/** Structure: 2-digit state code, 10-character PAN, entity number, Z, check character. */
export const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/;

export function validateBilling(s: BillingSettings): string[] {
  const errors: string[] = [];
  const whole = (v: unknown, min: number, max: number, label: string) => {
    if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) errors.push(`${label} must be a whole number between ${min} and ${max}`);
  };
  whole(s.trialDays, 1, 90, "Free demo days");
  whole(s.graceDays, 0, 30, "Extra days after a plan ends");
  if (typeof s.gstEnabled !== "boolean") errors.push("Charge GST must be on or off");
  if (typeof s.gstPercent !== "number" || !(s.gstPercent >= 0 && s.gstPercent <= 50)) errors.push("GST rate must be between 0 and 50");
  if (!/^[A-Z0-9]{1,4}$/.test(s.invoicePrefix)) errors.push("Invoice prefix must be 1 to 4 capital letters or numbers");
  if (s.sacCode && !/^\d{4,8}$/.test(s.sacCode)) errors.push("SAC code must be 4 to 8 digits");
  if (s.seller.gstin && !GSTIN_PATTERN.test(s.seller.gstin)) errors.push("Your GSTIN is not valid");
  if (s.gstEnabled && (!s.seller.gstin || !s.seller.name || !s.seller.address || !s.seller.state)) {
    errors.push("To charge GST, fill in your business name, address, state and GSTIN");
  }
  for (const id of PLAN_IDS) {
    const p = s.plans[id];
    if (!p.name.trim() || p.name.length > 40) errors.push("Each plan needs a name of up to 40 characters");
    if (id !== "DEMO") {
      whole(p.monthlyPrice, 1, 1_000_000, `${p.name} monthly price`);
      whole(p.yearlyPrice, 1, 10_000_000, `${p.name} yearly price`);
    }
    for (const k of ["companies", "establishments", "users", "states"] as const) {
      if (p[k] !== null) whole(p[k], 1, 100_000, `${p.name} limit for ${k}`);
    }
  }
  return errors;
}

export interface Price {
  /** Before GST, paise. */
  base: number;
  gst: number;
  total: number;
}

export function priceOf(s: BillingSettings, plan: PaidPlanId, cycle: BillingCycle): Price {
  const p = s.plans[plan];
  const base = (cycle === "MONTHLY" ? p.monthlyPrice : p.yearlyPrice) * 100;
  const gst = s.gstEnabled ? Math.round((base * s.gstPercent) / 100) : 0;
  return { base, gst, total: base + gst };
}

/** Splits an amount that already includes GST. */
export function splitTotal(s: BillingSettings, total: number): Price {
  const base = s.gstEnabled ? Math.round((total * 100) / (100 + s.gstPercent)) : total;
  return { base, gst: total - base, total };
}

/** Last day of a period that starts on `start`: 5 Jan → 4 Feb, 31 Jan → 28 Feb. */
export function periodEndFrom(start: string, cycle: BillingCycle): string {
  const [y, m, d] = start.split("-").map(Number);
  const next = addMonths(y, m, cycle === "MONTHLY" ? 1 : 12);
  const last = daysInMonth(next.year, next.month);
  return d > last ? ymd(next.year, next.month, last) : addDays(ymd(next.year, next.month, d), -1);
}

export interface PlanPeriod {
  plan: PlanId;
  cycle: BillingCycle | null;
  /** Last paid (or free) day, inclusive, in India time. */
  periodEnd: string;
}

/**
 * The period a payment buys. Renewing the same plan continues from the last
 * paid day, so paying early loses nothing. Changing between paid plans starts
 * today, and the unused days are converted by value into days of the new plan.
 */
export function periodAfterPayment(current: PlanPeriod, bought: { plan: PaidPlanId; cycle: BillingCycle }, today: string, s: BillingSettings): { start: string; end: string; creditDays: number } {
  const left = diffDays(today, current.periodEnd);
  const wasPaid = current.plan !== "DEMO" && current.cycle !== null;
  if (wasPaid && current.plan === bought.plan && left >= -s.graceDays) {
    const start = addDays(current.periodEnd, 1);
    return { start, end: periodEndFrom(start, bought.cycle), creditDays: 0 };
  }
  let creditDays = 0;
  if (wasPaid && left > 0) {
    const daily = (plan: PaidPlanId, cycle: BillingCycle) => priceOf(s, plan, cycle).base / (cycle === "MONTHLY" ? 30 : 365);
    creditDays = Math.floor((left * daily(current.plan as PaidPlanId, current.cycle!)) / daily(bought.plan, bought.cycle));
  }
  return { start: today, end: addDays(periodEndFrom(today, bought.cycle), creditDays), creditDays };
}

/** Midnight in India at the end of the last usable day (periodEnd plus grace for paid plans). */
export function accessEndsAt(p: PlanPeriod, graceDays: number): Date {
  const firstBlockedDay = addDays(p.periodEnd, 1 + (p.plan === "DEMO" ? 0 : graceDays));
  return new Date(`${firstBlockedDay}T00:00:00+05:30`);
}

export type AccountState = "TRIAL" | "TRIAL_ENDED" | "ACTIVE" | "GRACE" | "ENDED" | "PAUSED";

export function accountState(a: PlanPeriod & { suspended?: boolean }, today: string, graceDays: number): AccountState {
  if (a.suspended) return "PAUSED";
  const left = diffDays(today, a.periodEnd);
  if (a.plan === "DEMO") return left >= 0 ? "TRIAL" : "TRIAL_ENDED";
  if (left >= 0) return "ACTIVE";
  return left >= -graceDays ? "GRACE" : "ENDED";
}

export interface Usage {
  companies: number;
  establishments: number;
  users: number;
  states: number;
}

const LIMIT_WORDS: Record<keyof PlanLimits, [string, string]> = {
  companies: ["company", "companies"],
  establishments: ["factory or site", "factories or sites"],
  users: ["user", "users"],
  states: ["state", "states"],
};

export const limitText = (k: keyof PlanLimits, n: number | null) => (n === null ? `Unlimited ${LIMIT_WORDS[k][1]}` : `${n} ${LIMIT_WORDS[k][n === 1 ? 0 : 1]}`);

/** What stops this usage from fitting the plan; empty when it fits. */
export function overLimits(usage: Usage, plan: PlanConfig): string[] {
  return (Object.keys(LIMIT_WORDS) as Array<keyof PlanLimits>)
    .filter((k) => plan[k] !== null && usage[k] > plan[k]!)
    .map((k) => `${limitText(k, plan[k])} allowed, ${usage[k]} in use`);
}

/** States whose law lists the plan covers: factory states first, then the company's own. */
export function coveredStates(establishmentStates: string[], companyState: string, max: number | null): string[] {
  const all = Array.from(new Set([...establishmentStates, companyState].filter(Boolean)));
  return max === null ? all : all.slice(0, max);
}

/** Indian financial year label for invoice numbers: 2026-12-22 → "26-27". */
export function financialYear(date: string): string {
  const y = Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0);
  return `${String(y % 100).padStart(2, "0")}-${String((y + 1) % 100).padStart(2, "0")}`;
}

/** At most 16 characters, as GST invoice numbers must be. */
export const invoiceNumber = (prefix: string, date: string, serial: number) => `${prefix}/${financialYear(date)}/${String(serial).padStart(4, "0")}`;

/** Same-state sales split GST into CGST and SGST; other states pay IGST. */
export function gstSplit(gst: number, sellerState: string, buyerState: string): { cgst: number; sgst: number; igst: number } {
  if (gst === 0) return { cgst: 0, sgst: 0, igst: 0 };
  if (sellerState !== buyerState) return { cgst: 0, sgst: 0, igst: gst };
  const half = Math.floor(gst / 2);
  return { cgst: gst - half, sgst: half, igst: 0 };
}

export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
