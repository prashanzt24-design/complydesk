import { describe, expect, it } from "vitest";
import { accessEndsAt, accountState, coveredStates, DEFAULT_BILLING, financialYear, gstSplit, invoiceNumber, mergeBilling, overLimits, periodAfterPayment, periodEndFrom, priceOf, splitTotal, validateBilling } from "../../src/domain/billing";

const gst = mergeBilling({ gstEnabled: true });

describe("prices", () => {
  it("uses the agreed prices and adds GST only when switched on", () => {
    expect(priceOf(DEFAULT_BILLING, "STANDARD", "MONTHLY")).toEqual({ base: 200000, gst: 0, total: 200000 });
    expect(priceOf(DEFAULT_BILLING, "FULL", "YEARLY").total).toBe(3500000);
    expect(priceOf(gst, "STANDARD", "YEARLY")).toEqual({ base: 2000000, gst: 360000, total: 2360000 });
  });
  it("splits a GST-inclusive amount without losing a paisa", () => {
    for (const total of [236000, 100, 99900, 4130001]) {
      const p = splitTotal(gst, total);
      expect(p.base + p.gst).toBe(total);
    }
    expect(splitTotal(gst, 236000).base).toBe(200000);
  });
  it("splits GST by state", () => {
    expect(gstSplit(36001, "GJ", "GJ")).toEqual({ cgst: 18001, sgst: 18000, igst: 0 });
    expect(gstSplit(36000, "GJ", "MH")).toEqual({ cgst: 0, sgst: 0, igst: 36000 });
  });
});

describe("periods", () => {
  it("ends the day before the same date, and handles short months", () => {
    expect(periodEndFrom("2026-01-05", "MONTHLY")).toBe("2026-02-04");
    expect(periodEndFrom("2026-01-31", "MONTHLY")).toBe("2026-02-28");
    expect(periodEndFrom("2026-02-01", "MONTHLY")).toBe("2026-02-28");
    expect(periodEndFrom("2026-12-22", "YEARLY")).toBe("2027-12-21");
    expect(periodEndFrom("2028-02-29", "YEARLY")).toBe("2029-02-28");
  });
  const today = "2026-12-22";
  it("starts a first purchase today", () => {
    expect(periodAfterPayment({ plan: "DEMO", cycle: null, periodEnd: "2026-12-30" }, { plan: "STANDARD", cycle: "MONTHLY" }, today, gst)).toEqual({ start: today, end: "2027-01-21", creditDays: 0 });
  });
  it("continues from the paid day when renewing early or within the extra days", () => {
    expect(periodAfterPayment({ plan: "FULL", cycle: "YEARLY", periodEnd: "2026-12-31" }, { plan: "FULL", cycle: "YEARLY" }, today, gst)).toMatchObject({ start: "2027-01-01", end: "2027-12-31" });
    expect(periodAfterPayment({ plan: "FULL", cycle: "MONTHLY", periodEnd: "2026-12-20" }, { plan: "FULL", cycle: "MONTHLY" }, today, gst).start).toBe("2026-12-21");
    expect(periodAfterPayment({ plan: "FULL", cycle: "MONTHLY", periodEnd: "2026-11-20" }, { plan: "FULL", cycle: "MONTHLY" }, today, gst).start).toBe(today);
  });
  it("converts unused days by value when upgrading", () => {
    // 28 days of ₹2,000/month are worth 16 days of ₹3,500/month.
    expect(periodAfterPayment({ plan: "STANDARD", cycle: "MONTHLY", periodEnd: "2027-01-19" }, { plan: "FULL", cycle: "MONTHLY" }, today, gst)).toEqual({ start: today, end: "2027-02-06", creditDays: 16 });
  });
  it("closes access at midnight in India, with extra days only for paid plans", () => {
    expect(accessEndsAt({ plan: "DEMO", cycle: null, periodEnd: "2026-12-31" }, 3).toISOString()).toBe("2026-12-31T18:30:00.000Z");
    expect(accessEndsAt({ plan: "FULL", cycle: "MONTHLY", periodEnd: "2026-12-31" }, 3).toISOString()).toBe("2027-01-03T18:30:00.000Z");
  });
  it("names the account state", () => {
    const s = (plan: "DEMO" | "FULL", periodEnd: string, suspended = false) => accountState({ plan, cycle: null, periodEnd, suspended }, today, 3);
    expect([s("DEMO", today), s("DEMO", "2026-12-21"), s("FULL", today), s("FULL", "2026-12-19"), s("FULL", "2026-12-18"), s("FULL", today, true)]).toEqual(["TRIAL", "TRIAL_ENDED", "ACTIVE", "GRACE", "ENDED", "PAUSED"]);
  });
});

describe("limits and settings", () => {
  it("reports what does not fit", () => {
    expect(overLimits({ companies: 1, establishments: 1, users: 5, states: 1 }, DEFAULT_BILLING.plans.STANDARD)).toEqual([]);
    expect(overLimits({ companies: 2, establishments: 1, users: 6, states: 1 }, DEFAULT_BILLING.plans.STANDARD)).toEqual(["1 company allowed, 2 in use", "5 users allowed, 6 in use"]);
    expect(overLimits({ companies: 90, establishments: 90, users: 900, states: 9 }, DEFAULT_BILLING.plans.FULL)).toEqual([]);
  });
  it("covers the factory's state before the head office's", () => {
    expect(coveredStates(["GJ"], "MH", 1)).toEqual(["GJ"]);
    expect(coveredStates([], "MH", 1)).toEqual(["MH"]);
    expect(coveredStates(["GJ", "MH", "GJ"], "KA", null)).toEqual(["GJ", "MH", "KA"]);
  });
  it("numbers invoices by financial year within 16 characters", () => {
    expect(financialYear("2027-03-31")).toBe("26-27");
    expect(financialYear("2027-04-01")).toBe("27-28");
    expect(invoiceNumber("CD", "2026-12-22", 7)).toBe("CD/26-27/0007");
    expect(invoiceNumber("ABCD", "2026-12-22", 99999).length).toBeLessThanOrEqual(16);
  });
  it("validates settings", () => {
    expect(validateBilling(DEFAULT_BILLING)).toEqual([]);
    expect(validateBilling(gst).join()).toMatch(/fill in your business name/);
    expect(validateBilling(mergeBilling({ trialDays: 0 }))).toHaveLength(1);
  });
});
