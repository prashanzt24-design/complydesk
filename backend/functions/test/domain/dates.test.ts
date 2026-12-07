import { describe, expect, it } from "vitest";
import { addDays, dueDateForEvent, dueDateForPeriod, isIsoDate, periodsBetween, todayInIndia, validateDueDateRule } from "../../src/domain/dates";

const monthly = { code: "MONTHLY", label: "Monthly", periodMonths: 1, anchorMonth: 1, active: true };
const quarterly = { code: "QUARTERLY", label: "Quarterly", periodMonths: 3, anchorMonth: 4, active: true };
const annualFy = { code: "ANNUAL", label: "Annual", periodMonths: 12, anchorMonth: 4, active: true };
const halfYearlyCal = { code: "HALF_YEARLY", label: "Half-yearly", periodMonths: 6, anchorMonth: 1, active: true };

describe("dates", () => {
  it("validates ISO dates", () => {
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("26-02-01")).toBe(false);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("computes IST today", () => {
    expect(todayInIndia(new Date("2026-03-31T19:00:00Z"))).toBe("2026-04-01");
    expect(todayInIndia(new Date("2026-03-31T18:00:00Z"))).toBe("2026-03-31");
  });

  it("builds monthly periods", () => {
    const p = periodsBetween(monthly, "2026-01-15", "2026-03-01");
    expect(p.map((x) => x.key)).toEqual(["2026-01/P1", "2026-02/P1", "2026-03/P1"]);
    expect(p[1]).toEqual({ key: "2026-02/P1", start: "2026-02-01", end: "2026-02-28" });
  });

  it("aligns quarters and years to the Indian financial year", () => {
    const q = periodsBetween(quarterly, "2026-02-10", "2026-08-01");
    expect(q.map((x) => [x.start, x.end])).toEqual([
      ["2026-01-01", "2026-03-31"],
      ["2026-04-01", "2026-06-30"],
      ["2026-07-01", "2026-09-30"],
    ]);
    const y = periodsBetween(annualFy, "2026-02-01", "2026-05-01");
    expect(y.map((x) => [x.start, x.end])).toEqual([
      ["2025-04-01", "2026-03-31"],
      ["2026-04-01", "2027-03-31"],
    ]);
    expect(periodsBetween(halfYearlyCal, "2026-08-01", "2026-08-02")[0]).toMatchObject({ start: "2026-07-01", end: "2026-12-31" });
  });

  it("calculates due dates", () => {
    const april = { key: "2026-04/P1", start: "2026-04-01", end: "2026-04-30" };
    expect(dueDateForPeriod({ type: "DAY_OF_MONTH_AFTER_PERIOD_END", day: 15, monthOffset: 1 }, april)).toBe("2026-05-15");
    expect(dueDateForPeriod({ type: "DAY_OF_MONTH_AFTER_PERIOD_END", day: 31, monthOffset: 2 }, april)).toBe("2026-06-30");
    expect(dueDateForPeriod({ type: "DAYS_AFTER_PERIOD_END", days: 30 }, april)).toBe("2026-05-30");
    expect(dueDateForPeriod({ type: "DAYS_AFTER_PERIOD_END", days: -30 }, april)).toBe("2026-03-31");
    expect(dueDateForEvent({ type: "DAYS_AFTER_EVENT", days: 2 }, "2026-12-31")).toBe("2027-01-02");
  });

  it("adjusts due dates that fall on Sundays or holidays", () => {
    // 2026-05-17 is a Sunday.
    const p = { key: "x", start: "2026-04-01", end: "2026-04-30" };
    expect(dueDateForPeriod({ type: "DAY_OF_MONTH_AFTER_PERIOD_END", day: 17, monthOffset: 1, holidayAdjustment: "NEXT_WORKING_DAY" }, p)).toBe("2026-05-18");
    expect(dueDateForPeriod({ type: "DAY_OF_MONTH_AFTER_PERIOD_END", day: 17, monthOffset: 1, holidayAdjustment: "PREVIOUS_WORKING_DAY" }, p, new Set(["2026-05-16"]))).toBe("2026-05-15");
  });

  it("validates due date rules", () => {
    expect(validateDueDateRule({ type: "DAY_OF_MONTH_AFTER_PERIOD_END", day: 15, monthOffset: 1 })).toEqual([]);
    expect(validateDueDateRule({ type: "DAY_OF_MONTH_AFTER_PERIOD_END", day: 40, monthOffset: 1 })).toHaveLength(1);
    expect(validateDueDateRule({ type: "NOPE" })).toHaveLength(1);
    expect(validateDueDateRule(null)).toHaveLength(1);
  });
});
