/**
 * Editor for compliance definition content. Used for company definitions and
 * for platform templates. Field validation mirrors the backend by calling the
 * same domain validator; the backend validates again on save.
 */
import { DefinitionContent, DueDateRule } from "@domain/types";
import { validateDefinitionContent } from "@domain/definitions";
import { useLookups } from "../lib/lookups";
import { useCollection } from "../lib/hooks";
import { orderBy } from "firebase/firestore";
import { RuleBuilder } from "./RuleBuilder";
import { useEffect, useState } from "react";
import { CheckboxGroup, Select, TextArea, TextField, Toggle } from "./ui";

export function emptyContent(): DefinitionContent {
  return {
    code: "",
    title: "",
    description: "",
    complianceType: "",
    lawName: "",
    actName: "",
    ruleName: "",
    section: "",
    statutoryReferenceId: null,
    scope: "ESTABLISHMENT",
    frequency: "",
    criticality: "",
    applicability: { kind: "group", combinator: "AND", children: [] },
    dueDateRule: { type: "DAY_OF_MONTH_AFTER_PERIOD_END", day: 15, monthOffset: 1, holidayAdjustment: "NONE" },
    evidenceRequired: true,
    evidenceTypes: [],
    makerRequired: true,
    checkerRequired: true,
    approverRequired: true,
    eventBased: false,
    reminderRule: { offsetsDays: [], escalationDays: [] },
    effectiveFrom: new Date().toISOString().slice(0, 10),
    effectiveTo: null,
    department: null,
  };
}

/** Client-side check with the backend's own rules. */
export function useContentErrors(c: DefinitionContent): Record<string, string> {
  const { options } = useLookups();
  const codes = (k: Parameters<typeof options>[0]) => options(k).map((i) => i.code);
  return validateDefinitionContent(c, {
    complianceTypes: codes("complianceTypes"),
    scopes: codes("scopes"),
    frequencies: codes("frequencies"),
    criticalities: codes("criticalities"),
    evidenceTypes: codes("evidenceTypes"),
  });
}

const parseDays = (s: string) =>
  Array.from(new Set(s.split(/[,\s]+/).filter(Boolean).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 365))).sort((a, b) => b - a);

export function DefinitionForm({
  value,
  onChange,
  errors,
  showErrors,
  codeLocked,
}: {
  value: DefinitionContent;
  onChange: (c: DefinitionContent) => void;
  errors: Record<string, string>;
  showErrors: boolean;
  codeLocked?: boolean;
}) {
  const { options } = useLookups();
  const refs = useCollection<{ actName: string; section: string; ruleName: string; lawName: string; active: boolean }>("statutoryReferences", [orderBy("actName")], "refs");
  const set = <K extends keyof DefinitionContent>(k: K) => (v: DefinitionContent[K]) => onChange({ ...value, [k]: v });
  const err = (k: string) => (showErrors ? errors[k] : undefined);
  const opt = (k: Parameters<typeof options>[0]) => options(k).map((i) => ({ value: i.code, label: i.label }));
  const rule = value.dueDateRule ?? ({ type: "DAYS_AFTER_PERIOD_END", days: 0 } as DueDateRule);
  const setRule = (r: Partial<DueDateRule>) => set("dueDateRule")({ ...rule, ...r });
  const selectedFrequency = options("frequencies").find((f) => f.code === value.frequency);

  const applyReference = (id: string) => {
    const r = refs.data.find((x) => x.id === id);
    if (!r) return set("statutoryReferenceId")(null);
    onChange({ ...value, statutoryReferenceId: id, lawName: r.lawName, actName: r.actName, ruleName: r.ruleName, section: r.section });
  };

  return (
    <div className="form">
      <fieldset>
        <legend>Identification</legend>
        <div className="grid2">
          <TextField label="Compliance code" value={value.code} onChange={(v) => set("code")(v.toUpperCase())} required disabled={codeLocked} error={err("code")} hint={codeLocked ? "Codes cannot change. Duplicate the definition to use a new code." : "2–40 characters: A–Z, 0–9, _ - . /"} />
          <TextField label="Title" value={value.title} onChange={set("title")} required error={err("title")} />
          <Select label="Compliance type" value={value.complianceType} onChange={set("complianceType")} options={opt("complianceTypes")} required error={err("complianceType")} />
          <Select label="Department" value={value.department ?? ""} onChange={(v) => set("department")(v || null)} options={opt("departments")} placeholder="None" />
        </div>
        <TextArea label="Description" value={value.description} onChange={set("description")} rows={3} />
      </fieldset>

      <fieldset>
        <legend>Legal reference</legend>
        <Select
          label="Statutory reference"
          value={value.statutoryReferenceId ?? ""}
          onChange={applyReference}
          placeholder="None (enter manually)"
          options={refs.data.filter((r) => r.active !== false).map((r) => ({ value: r.id, label: [r.actName, r.ruleName, r.section].filter(Boolean).join(", ") }))}
          error={err("statutoryReferenceId")}
        />
        <div className="grid2">
          <TextField label="Law" value={value.lawName} onChange={set("lawName")} />
          <TextField label="Act" value={value.actName} onChange={set("actName")} error={err("actName")} />
          <TextField label="Rule" value={value.ruleName} onChange={set("ruleName")} />
          <TextField label="Section / rule reference" value={value.section} onChange={set("section")} />
        </div>
      </fieldset>

      <fieldset>
        <legend>Scope, frequency and criticality</legend>
        <div className="grid2">
          <Select label="Scope" value={value.scope} onChange={(v) => set("scope")((v || "ESTABLISHMENT") as DefinitionContent["scope"])} options={opt("scopes")} required error={err("scope")} />
          <Select label="Frequency" value={value.frequency} onChange={(v) => {
            const f = options("frequencies").find((x) => x.code === v);
            const eventBased = f?.periodMonths === -1;
            onChange({ ...value, frequency: v, eventBased, dueDateRule: eventBased ? { type: "DAYS_AFTER_EVENT", days: 7, holidayAdjustment: rule.holidayAdjustment ?? "NONE" } : rule.type === "DAYS_AFTER_EVENT" ? { type: "DAYS_AFTER_PERIOD_END", days: 15, holidayAdjustment: rule.holidayAdjustment ?? "NONE" } : rule });
          }} options={opt("frequencies")} required error={err("frequency")} />
          <Select label="Criticality" value={value.criticality} onChange={set("criticality")} options={opt("criticalities")} required error={err("criticality")} />
        </div>
        {selectedFrequency?.periodMonths === 0 && <small className="hint">One-time: a single obligation is generated from the effective-from date.</small>}
        {value.eventBased && <small className="hint">Event based: obligations are created when an event is recorded, not on a schedule.</small>}
      </fieldset>

      <fieldset>
        <legend>Due date rule</legend>
        <div className="grid3">
          <Select
            label="Rule type"
            value={rule.type}
            onChange={(v) => setRule({ type: (v || "DAYS_AFTER_PERIOD_END") as DueDateRule["type"] })}
            options={
              value.eventBased
                ? [{ value: "DAYS_AFTER_EVENT", label: "Days after the event" }]
                : [
                    { value: "DAY_OF_MONTH_AFTER_PERIOD_END", label: "Day of a month after the period ends" },
                    { value: "DAYS_AFTER_PERIOD_END", label: "Days after the period ends" },
                  ]
            }
            required
            error={err("dueDateRule")}
          />
          {rule.type === "DAY_OF_MONTH_AFTER_PERIOD_END" ? (
            <>
              <TextField label="Day of month" type="number" value={rule.day ?? ""} onChange={(v) => setRule({ day: Number(v) })} hint="Clamped to the month's last day" />
              <TextField label="Months after period end" type="number" value={rule.monthOffset ?? ""} onChange={(v) => setRule({ monthOffset: Number(v) })} hint="1 = the month after the period" />
            </>
          ) : (
            <TextField label="Days" type="number" value={rule.days ?? ""} onChange={(v) => setRule({ days: Number(v) })} hint="Negative = before" />
          )}
          <Select
            label="If due on a Sunday or holiday"
            value={rule.holidayAdjustment ?? "NONE"}
            onChange={(v) => setRule({ holidayAdjustment: (v || "NONE") as DueDateRule["holidayAdjustment"] })}
            options={[
              { value: "NONE", label: "Keep the date" },
              { value: "PREVIOUS_WORKING_DAY", label: "Move to the previous working day" },
              { value: "NEXT_WORKING_DAY", label: "Move to the next working day" },
            ]}
          />
        </div>
      </fieldset>

      <fieldset>
        <legend>Applicability</legend>
        <RuleBuilder value={value.applicability} onChange={set("applicability")} error={err("applicability")} />
      </fieldset>

      <fieldset>
        <legend>Workflow and evidence</legend>
        <div className="grid2">
          <Toggle label="Maker required" checked={value.makerRequired} onChange={set("makerRequired")} hint="A Maker must be assigned before work starts" />
          <Toggle label="Checker required" checked={value.checkerRequired} onChange={set("checkerRequired")} />
          <Toggle label="Approver required" checked={value.approverRequired} onChange={set("approverRequired")} />
          <Toggle label="Evidence required" checked={value.evidenceRequired} onChange={set("evidenceRequired")} hint="At least one file before submission" />
        </div>
        <CheckboxGroup label="Accepted evidence file types" value={value.evidenceTypes} onChange={set("evidenceTypes")} options={opt("evidenceTypes")} error={err("evidenceTypes")} />
      </fieldset>

      <fieldset>
        <legend>Reminders and validity</legend>
        <div className="grid2">
          <DaysField label="Reminder days before due date" days={value.reminderRule.offsetsDays} onCommit={(d) => set("reminderRule")({ ...value.reminderRule, offsetsDays: d })} hint="e.g. 7, 3, 1, 0 — empty uses the platform default" />
          <DaysField label="Escalation days after due date" days={value.reminderRule.escalationDays} onCommit={(d) => set("reminderRule")({ ...value.reminderRule, escalationDays: d })} hint="e.g. 1, 7" />
          <TextField label="Effective from" type="date" value={value.effectiveFrom} onChange={set("effectiveFrom")} required error={err("effectiveFrom")} />
          <TextField label="Effective to" type="date" value={value.effectiveTo ?? ""} onChange={(v) => set("effectiveTo")(v || null)} error={err("effectiveTo")} />
        </div>
      </fieldset>
    </div>
  );
}

/** Comma-separated list of day numbers, parsed when the field loses focus. */
export function DaysField({ label, days, onCommit, hint }: { label: string; days: number[]; onCommit: (d: number[]) => void; hint?: string }) {
  const [text, setText] = useState(days.join(", "));
  useEffect(() => setText(days.join(", ")), [days]);
  return (
    <div onBlur={() => onCommit(parseDays(text))}>
      <TextField label={label} value={text} onChange={setText} hint={hint} />
    </div>
  );
}
