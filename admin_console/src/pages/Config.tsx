/**
 * Platform configuration (Super Admin): lookup lists including frequency and
 * criticality, due-date and system settings, notification settings.
 */
import { useEffect, useState } from "react";
import { DEFINITION_STATUSES, OBLIGATION_STATUSES } from "@domain/types";
import { COMPANY_ROLES } from "@domain/types";
import { call } from "../lib/api";
import { useDocument } from "../lib/hooks";
import { LookupItem, LookupKey, LOOKUP_LISTS, Lookups, useLookups } from "../lib/lookups";
import { PageHeader } from "../components/Layout";
import { DaysField } from "../components/DefinitionForm";
import { Banner, Button, CheckboxGroup, ErrorBox, Loading, TextArea, TextField, Toggle } from "../components/ui";
import { ROLE_LABELS } from "./Users";

/** Lists whose codes the system depends on: labels and colours can change, codes cannot. */
const FIXED_CODES: Partial<Record<LookupKey, readonly string[]>> = {
  obligationStatuses: OBLIGATION_STATUSES,
  definitionStatuses: DEFINITION_STATUSES,
  scopes: ["COMPANY", "ESTABLISHMENT"],
};

const EXTRA_FIELDS: Partial<Record<LookupKey, Array<{ key: keyof LookupItem; label: string; type: "number" | "text" | "list" | "color" }>>> = {
  frequencies: [
    { key: "periodMonths", label: "Months per period (0 = one time, -1 = event)", type: "number" },
    { key: "anchorMonth", label: "Cycle starts in month (1–12)", type: "number" },
  ],
  criticalities: [
    { key: "rank", label: "Rank (1 = most critical)", type: "number" },
    { key: "color", label: "Colour", type: "color" },
  ],
  evidenceTypes: [
    { key: "extensions", label: "File extensions", type: "list" },
    { key: "mimeTypes", label: "MIME types", type: "list" },
  ],
  obligationStatuses: [{ key: "color", label: "Colour", type: "color" }],
  definitionStatuses: [{ key: "color", label: "Colour", type: "color" }],
};

function newItem(key: LookupKey): LookupItem {
  const base: LookupItem = { code: "", label: "", active: true };
  if (key === "frequencies") return { ...base, periodMonths: 1, anchorMonth: 4 };
  if (key === "criticalities") return { ...base, rank: 5, color: "#607D8B" };
  if (key === "evidenceTypes") return { ...base, extensions: [], mimeTypes: [] };
  return base;
}

export function LookupsPage() {
  const { lookups, loading, error } = useLookups();
  const [selected, setSelected] = useState<LookupKey>("frequencies");
  const [draft, setDraft] = useState<Lookups | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (lookups && !draft) setDraft(structuredClone(lookups));
  }, [lookups, draft]);

  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} />;
  if (!lookups || !draft) {
    return <ErrorBox message="Platform lists have not been set up. Run the seed script described in FIREBASE_SETUP.md." />;
  }

  const items = draft[selected];
  const fixed = FIXED_CODES[selected];
  const setItems = (next: LookupItem[]) => setDraft({ ...draft, [selected]: next });
  const setItem = (i: number, patch: Partial<LookupItem>) => setItems(items.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const dirty = JSON.stringify(draft) !== JSON.stringify(lookups);

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await call("saveLookups", { lookups: draft });
      setMessage({ kind: "success", text: "Lists saved. Apps pick up the change automatically." });
      setDraft(null);
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "Could not save" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Frequency, criticality and lists"
        subtitle="Values offered throughout ComplyDesk. Deactivate an entry instead of deleting it when records already use it."
        actions={
          <>
            <Button variant="text" disabled={!dirty || busy} onClick={() => setDraft(structuredClone(lookups))}>Discard changes</Button>
            <Button variant="primary" busy={busy} disabled={!dirty} onClick={save}>Save all lists</Button>
          </>
        }
      />
      {message && <Banner kind={message.kind} onClose={() => setMessage(null)}>{message.text}</Banner>}
      <div className="split">
        <nav className="list-nav" aria-label="Lists">
          {LOOKUP_LISTS.map((l) => (
            <button key={l.key} className={l.key === selected ? "active" : ""} onClick={() => setSelected(l.key)}>
              {l.label} <small className="muted">({draft[l.key].length})</small>
            </button>
          ))}
        </nav>
        <section className="card grow">
          <h2>{LOOKUP_LISTS.find((l) => l.key === selected)?.label}</h2>
          {fixed && <p className="muted small">The codes in this list are used by the workflow engine. You can change labels and colours.</p>}
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Label</th>
                {(EXTRA_FIELDS[selected] ?? []).map((f) => <th key={String(f.key)}>{f.label}</th>)}
                <th>Active</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((it, i) => (
                <tr key={i}>
                  <td>
                    <input aria-label="Code" value={it.code} disabled={!!fixed} onChange={(e) => setItem(i, { code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_") })} />
                  </td>
                  <td><input aria-label="Label" value={it.label} onChange={(e) => setItem(i, { label: e.target.value })} /></td>
                  {(EXTRA_FIELDS[selected] ?? []).map((f) => (
                    <td key={String(f.key)}>
                      {f.type === "number" && <input aria-label={f.label} type="number" value={Number(it[f.key] ?? 0)} onChange={(e) => setItem(i, { [f.key]: Math.trunc(Number(e.target.value)) })} />}
                      {f.type === "color" && <input aria-label={f.label} type="color" value={String(it[f.key] ?? "#607D8B")} onChange={(e) => setItem(i, { [f.key]: e.target.value })} />}
                      {f.type === "text" && <input aria-label={f.label} value={String(it[f.key] ?? "")} onChange={(e) => setItem(i, { [f.key]: e.target.value })} />}
                      {f.type === "list" && <ListCell label={f.label} value={(it[f.key] as string[]) ?? []} onChange={(v) => setItem(i, { [f.key]: v })} />}
                    </td>
                  ))}
                  <td><input aria-label="Active" type="checkbox" checked={it.active !== false} disabled={!!fixed} onChange={(e) => setItem(i, { active: e.target.checked })} /></td>
                  <td>
                    {!fixed && !it.code && (
                      <button className="icon-btn" aria-label="Remove unsaved entry" onClick={() => setItems(items.filter((_, j) => j !== i))}>×</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!fixed && <Button onClick={() => setItems([...items, newItem(selected)])}>Add entry</Button>}
        </section>
      </div>
    </>
  );
}

function ListCell({ label, value, onChange }: { label: string; value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(", "));
  return <input aria-label={label} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => onChange(text.split(/[,\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))} />;
}

interface SystemSettings {
  defaultDueWindowDays: number;
  generationHorizonMonths: number;
  maxEvidenceSizeMb: number;
  holidays: string[];
  allowDefinitionSelfApproval: boolean;
}

const SYSTEM_DEFAULTS: SystemSettings = { defaultDueWindowDays: 7, generationHorizonMonths: 3, maxEvidenceSizeMb: 20, holidays: [], allowDefinitionSelfApproval: false };

export function SystemSettingsPage() {
  const doc = useDocument<SystemSettings>("config/system");
  if (doc.loading) return <Loading />;
  if (doc.error) return <ErrorBox message={doc.error} />;
  return <SystemForm initial={{ ...SYSTEM_DEFAULTS, ...(doc.data ?? {}) }} />;
}

function SystemForm({ initial }: { initial: SystemSettings }) {
  const [s, setS] = useState({ ...initial, holidaysText: initial.holidays.join("\n") });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const holidays = s.holidaysText.split(/[\s,]+/).map((h) => h.trim()).filter(Boolean);
      await call("saveSystemSettings", {
        defaultDueWindowDays: Math.trunc(Number(s.defaultDueWindowDays)),
        generationHorizonMonths: Math.trunc(Number(s.generationHorizonMonths)),
        maxEvidenceSizeMb: Math.trunc(Number(s.maxEvidenceSizeMb)),
        holidays,
        allowDefinitionSelfApproval: s.allowDefinitionSelfApproval,
      });
      setMessage({ kind: "success", text: "Settings saved." });
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "Could not save" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader title="Due dates and system settings" subtitle="Platform-wide defaults. Individual definitions set their own due-date rules." actions={<Button variant="primary" busy={busy} onClick={save}>Save</Button>} />
      {message && <Banner kind={message.kind} onClose={() => setMessage(null)}>{message.text}</Banner>}
      <section className="card">
        <div className="grid3">
          <TextField label="Due window (days before the due date an obligation becomes Due)" type="number" value={s.defaultDueWindowDays} onChange={(v) => setS({ ...s, defaultDueWindowDays: Number(v) })} />
          <TextField label="Generate obligations this many months ahead" type="number" value={s.generationHorizonMonths} onChange={(v) => setS({ ...s, generationHorizonMonths: Number(v) })} />
          <TextField label="Maximum evidence file size (MB)" type="number" value={s.maxEvidenceSizeMb} onChange={(v) => setS({ ...s, maxEvidenceSizeMb: Number(v) })} />
        </div>
        <TextArea label="Holidays (YYYY-MM-DD, one per line)" value={s.holidaysText} onChange={(v) => setS({ ...s, holidaysText: v })} rows={8} hint="Used when a due-date rule moves dates off holidays. Sundays are always non-working." />
        <Toggle label="Allow definition self-approval" checked={s.allowDefinitionSelfApproval} onChange={(v) => setS({ ...s, allowDefinitionSelfApproval: v })} hint="Only applies to companies that also enable it" />
      </section>
    </>
  );
}

interface NotificationSettings {
  enabled: boolean;
  notifyOnWorkflowEvents: boolean;
  defaultReminderRule: { offsetsDays: number[]; escalationDays: number[] };
  overdueNotifyRoles: string[];
}

export function NotificationSettingsPage() {
  const doc = useDocument<NotificationSettings>("config/notifications");
  if (doc.loading) return <Loading />;
  if (doc.error) return <ErrorBox message={doc.error} />;
  const initial: NotificationSettings = {
    enabled: true,
    notifyOnWorkflowEvents: true,
    defaultReminderRule: { offsetsDays: [7, 3, 1, 0], escalationDays: [1, 7] },
    overdueNotifyRoles: ["COMPLIANCE_MANAGER", "COMPANY_ADMIN"],
    ...(doc.data ?? {}),
  };
  return <NotificationForm initial={initial} />;
}

function NotificationForm({ initial }: { initial: NotificationSettings }) {
  const [s, setS] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await call("saveNotificationSettings", s);
      setMessage({ kind: "success", text: "Notification settings saved." });
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "Could not save" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader title="Notification settings" subtitle="In-app notifications for reminders, overdue items, escalations and workflow events." actions={<Button variant="primary" busy={busy} onClick={save}>Save</Button>} />
      {message && <Banner kind={message.kind} onClose={() => setMessage(null)}>{message.text}</Banner>}
      <section className="card">
        <Toggle label="Notifications enabled" checked={s.enabled} onChange={(v) => setS({ ...s, enabled: v })} />
        <Toggle label="Notify on workflow events (submitted, returned, approved…)" checked={s.notifyOnWorkflowEvents} onChange={(v) => setS({ ...s, notifyOnWorkflowEvents: v })} />
        <div className="grid2">
          <DaysField label="Default reminder days before due date" days={s.defaultReminderRule.offsetsDays} onCommit={(d) => setS({ ...s, defaultReminderRule: { ...s.defaultReminderRule, offsetsDays: d } })} />
          <DaysField label="Default escalation days after due date" days={s.defaultReminderRule.escalationDays} onCommit={(d) => setS({ ...s, defaultReminderRule: { ...s.defaultReminderRule, escalationDays: d } })} />
        </div>
        <CheckboxGroup label="Roles told about overdue items and escalations" value={s.overdueNotifyRoles} onChange={(v) => setS({ ...s, overdueNotifyRoles: v })} options={COMPANY_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))} />
      </section>
    </>
  );
}
