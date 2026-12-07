/**
 * Obligation planning: which obligation instances should exist for a set of
 * approved, active definitions and applicable targets within a date horizon.
 *
 * The planner is pure. The service layer creates the planned obligations using
 * deterministic document ids, so running generation twice never duplicates.
 */
import { addDays, dueDateForEvent, dueDateForPeriod, periodsBetween } from "./dates";
import { DefinitionContent, FrequencyConfig, Period } from "./types";

export interface PlannableDefinition {
  id: string;
  version: number;
  content: DefinitionContent;
}

export interface ApplicableTarget {
  establishmentId: string | null;
  establishmentName: string | null;
}

export interface PlannedObligation {
  id: string;
  definitionId: string;
  definitionVersion: number;
  establishmentId: string | null;
  establishmentName: string | null;
  period: Period;
  dueDate: string;
  eventDate: string | null;
}

/** Deterministic obligation id: one per definition + target + period. */
export function obligationId(definitionId: string, establishmentId: string | null, periodKey: string): string {
  const safe = periodKey.replace(/[^A-Za-z0-9-]/g, "_");
  return `${definitionId}__${establishmentId ?? "COMPANY"}__${safe}`;
}

export interface PlanOptions {
  /** Inclusive horizon for due dates. */
  fromDate: string;
  toDate: string;
  holidays?: ReadonlySet<string>;
}

/**
 * Plans recurring and one-time obligations. Event-based definitions are never
 * auto-generated; see planEventObligation.
 */
export function planObligations(
  def: PlannableDefinition,
  targets: ApplicableTarget[],
  frequency: FrequencyConfig,
  opts: PlanOptions,
): PlannedObligation[] {
  const c = def.content;
  if (c.eventBased || frequency.periodMonths < 0) return [];
  const holidays = opts.holidays ?? new Set<string>();
  const planned: PlannedObligation[] = [];
  let periods: Array<{ period: Period; due: string }>;
  if (frequency.periodMonths === 0) {
    const period: Period = { key: "ONCE", start: c.effectiveFrom, end: c.effectiveFrom };
    periods = [{ period, due: dueDateForEvent(c.dueDateRule, c.effectiveFrom, holidays) }];
  } else {
    // Periods ending up to a year before the horizon may still be due inside it.
    const searchStart = addDays(opts.fromDate, -400);
    periods = periodsBetween(frequency, searchStart > c.effectiveFrom ? searchStart : c.effectiveFrom, opts.toDate).map(
      (period) => ({ period, due: dueDateForPeriod(c.dueDateRule, period, holidays) }),
    );
  }
  for (const { period, due } of periods) {
    if (due < opts.fromDate || due > opts.toDate) continue;
    // A period must lie within the definition's effective window.
    if (period.end < c.effectiveFrom) continue;
    if (c.effectiveTo && period.start > c.effectiveTo) continue;
    for (const t of targets) {
      planned.push({
        id: obligationId(def.id, t.establishmentId, period.key),
        definitionId: def.id,
        definitionVersion: def.version,
        establishmentId: t.establishmentId,
        establishmentName: t.establishmentName,
        period,
        dueDate: due,
        eventDate: null,
      });
    }
  }
  return planned;
}

/** Plans a single event-based obligation (e.g. an accident report). */
export function planEventObligation(
  def: PlannableDefinition,
  target: ApplicableTarget,
  eventDate: string,
  eventReference: string,
  holidays: ReadonlySet<string> = new Set(),
): PlannedObligation {
  const ref = eventReference.replace(/[^A-Za-z0-9-]/g, "").slice(0, 30) || "EVENT";
  const key = `EVT-${eventDate}-${ref}`;
  return {
    id: obligationId(def.id, target.establishmentId, key),
    definitionId: def.id,
    definitionVersion: def.version,
    establishmentId: target.establishmentId,
    establishmentName: target.establishmentName,
    period: { key, start: eventDate, end: eventDate },
    dueDate: dueDateForEvent(def.content.dueDateRule, eventDate, holidays),
    eventDate,
  };
}

/** First reminder date: the start of the "Due" window. */
export function dueWindowStart(dueDate: string, offsetsDays: number[], defaultWindowDays: number): string {
  const window = offsetsDays.length > 0 ? Math.max(...offsetsDays) : defaultWindowDays;
  return addDays(dueDate, -window);
}
