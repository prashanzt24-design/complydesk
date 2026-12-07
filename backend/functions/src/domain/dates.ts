/**
 * Calendar-date helpers, periods and due-date calculation.
 *
 * All dates are ISO "YYYY-MM-DD" strings. Arithmetic is done in UTC on the
 * calendar date only, so results never shift with the server's time zone.
 */
import { DueDateRule, FrequencyConfig, Period } from "./types";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function parse(date: string): Date {
  if (!isIsoDate(date)) throw new Error(`Invalid date: ${date}`);
  return new Date(`${date}T00:00:00Z`);
}

function format(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = parse(date);
  d.setUTCDate(d.getUTCDate() + days);
  return format(d);
}

export function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** Adds months to the first day of a month: (2026, 11) + 3 → (2027, 2). */
export function addMonths(year: number, month1: number, months: number): { year: number; month: number } {
  const index = year * 12 + (month1 - 1) + months;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function ymd(year: number, month1: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function diffDays(from: string, to: string): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000);
}

/** Today's date in India (IST, UTC+05:30). */
export function todayInIndia(now: Date = new Date()): string {
  return format(new Date(now.getTime() + 330 * 60_000));
}

/**
 * Periods for a recurring frequency that overlap [rangeStart, rangeEnd].
 * Periods are aligned to the frequency's anchor month (e.g. quarters of the
 * Indian financial year start in April, July, October and January).
 */
export function periodsBetween(freq: FrequencyConfig, rangeStart: string, rangeEnd: string): Period[] {
  if (freq.periodMonths <= 0) throw new Error(`Frequency ${freq.code} is not recurring`);
  if (freq.periodMonths > 120) throw new Error(`Frequency ${freq.code} period is too long`);
  const start = parse(rangeStart);
  const anchor = Math.min(12, Math.max(1, freq.anchorMonth || 1));
  // Find the aligned period that contains rangeStart.
  const startIndex = start.getUTCFullYear() * 12 + start.getUTCMonth();
  const anchorOffset = (((startIndex - (anchor - 1)) % freq.periodMonths) + freq.periodMonths) % freq.periodMonths;
  let index = startIndex - anchorOffset;
  const periods: Period[] = [];
  for (let guard = 0; guard < 1000; guard++) {
    const y = Math.floor(index / 12);
    const m = (index % 12) + 1;
    const periodStart = ymd(y, m, 1);
    if (periodStart > rangeEnd) break;
    const endMonth = addMonths(y, m, freq.periodMonths - 1);
    const periodEnd = ymd(endMonth.year, endMonth.month, daysInMonth(endMonth.year, endMonth.month));
    periods.push({ key: `${periodStart.slice(0, 7)}/P${freq.periodMonths}`, start: periodStart, end: periodEnd });
    index += freq.periodMonths;
  }
  return periods;
}

function isNonWorkingDay(date: string, holidays: ReadonlySet<string>): boolean {
  return parse(date).getUTCDay() === 0 || holidays.has(date);
}

function adjustForHolidays(date: string, rule: DueDateRule, holidays: ReadonlySet<string>): string {
  const mode = rule.holidayAdjustment ?? "NONE";
  if (mode === "NONE") return date;
  const step = mode === "NEXT_WORKING_DAY" ? 1 : -1;
  let current = date;
  for (let i = 0; i < 31 && isNonWorkingDay(current, holidays); i++) current = addDays(current, step);
  return current;
}

/** Due date for a periodic obligation. */
export function dueDateForPeriod(rule: DueDateRule, period: Period, holidays: ReadonlySet<string> = new Set()): string {
  let due: string;
  switch (rule.type) {
    case "DAYS_AFTER_PERIOD_END":
      due = addDays(period.end, rule.days ?? 0);
      break;
    case "DAY_OF_MONTH_AFTER_PERIOD_END": {
      const end = parse(period.end);
      const target = addMonths(end.getUTCFullYear(), end.getUTCMonth() + 1, rule.monthOffset ?? 1);
      const day = Math.min(Math.max(1, rule.day ?? 1), daysInMonth(target.year, target.month));
      due = ymd(target.year, target.month, day);
      break;
    }
    case "DAYS_AFTER_EVENT":
      // A periodic obligation configured with an event rule is due at period end + days.
      due = addDays(period.end, rule.days ?? 0);
      break;
    default:
      throw new Error(`Unsupported due date rule: ${String((rule as DueDateRule).type)}`);
  }
  return adjustForHolidays(due, rule, holidays);
}

/** Due date for an event-based or one-time obligation. */
export function dueDateForEvent(rule: DueDateRule, eventDate: string, holidays: ReadonlySet<string> = new Set()): string {
  return adjustForHolidays(addDays(eventDate, rule.days ?? 0), rule, holidays);
}

/** Validates a due date rule. Returns error messages. */
export function validateDueDateRule(rule: unknown): string[] {
  if (typeof rule !== "object" || rule === null) return ["Due date rule is required"];
  const r = rule as Record<string, unknown>;
  const errors: string[] = [];
  const intIn = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
  switch (r.type) {
    case "DAYS_AFTER_PERIOD_END":
    case "DAYS_AFTER_EVENT":
      if (!intIn(r.days, -366, 366)) errors.push("Days must be a whole number between -366 and 366");
      break;
    case "DAY_OF_MONTH_AFTER_PERIOD_END":
      if (!intIn(r.day, 1, 31)) errors.push("Day of month must be between 1 and 31");
      if (!intIn(r.monthOffset, 0, 24)) errors.push("Month offset must be between 0 and 24");
      break;
    default:
      errors.push("Due date rule type is invalid");
  }
  if (r.holidayAdjustment !== undefined && !["NONE", "PREVIOUS_WORKING_DAY", "NEXT_WORKING_DAY"].includes(String(r.holidayAdjustment))) {
    errors.push("Holiday adjustment is invalid");
  }
  return errors;
}
