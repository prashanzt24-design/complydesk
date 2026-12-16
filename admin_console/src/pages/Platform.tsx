/** Super Admin: statutory references and compliance templates (inputs to recommendations). */
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { orderBy } from "firebase/firestore";
import type { DefinitionContent, RuleGroup } from "@domain/types";
import { call } from "../lib/api";
import { useCollection, useDocument, WithId } from "../lib/hooks";
import { useLookups } from "../lib/lookups";
import { DataTable } from "../components/DataTable";
import { DefinitionForm, emptyContent, useContentErrors } from "../components/DefinitionForm";
import { PageHeader } from "../components/Layout";
import { describeRule, emptyGroup, RuleBuilder } from "../components/RuleBuilder";
import { Banner, Button, Chip, ConfirmDialog, Dialog, ErrorBox, Loading, PageState, Select, TextArea, TextField, Toggle } from "../components/ui";

/** "CENTRAL" or a state code; templates and references carry one. */
const CENTRAL = "CENTRAL";

/** Options for picking a jurisdiction: Central plus every configured state. */
function useJurisdictionOptions() {
  const { options } = useLookups();
  return [{ value: CENTRAL, label: "Central (all states)" }, ...options("states").map((s) => ({ value: s.code, label: s.label }))];
}

function useJurisdictionLabel() {
  const { label } = useLookups();
  return (code: string | null | undefined) => (!code || code === CENTRAL ? "Central" : label("states", code));
}

/**
 * State filter shared by templates and references. Picking a state shows what
 * applies there: the central items plus that state's own items.
 */
function StateFilter({ value, onChange, states }: { value: string; onChange: (v: string) => void; states: string[] }) {
  const jurisdictionLabel = useJurisdictionLabel();
  return (
    <Select
      label="State"
      value={value}
      onChange={onChange}
      placeholder="All states and central"
      options={[{ value: CENTRAL, label: "Central only" }, ...states.map((s) => ({ value: s, label: `${jurisdictionLabel(s)} (with central)` }))]}
    />
  );
}

const matchesState = (jurisdiction: string | undefined, filter: string) =>
  !filter || (jurisdiction ?? CENTRAL) === filter || (filter !== CENTRAL && (jurisdiction ?? CENTRAL) === CENTRAL);

const statesIn = (rows: Array<{ jurisdiction?: string }>) =>
  Array.from(new Set(rows.map((r) => r.jurisdiction ?? CENTRAL).filter((j) => j !== CENTRAL))).sort();

interface LibraryResult {
  libraryVersion: string;
  lookupsAdded: string[];
  references: { created: number; updated: number; unchanged: number };
  templates: { created: number; updated: number; unchanged: number };
  skipped: Array<{ id: string; reason: string }>;
}

interface Reference {
  lawName: string;
  actName: string;
  ruleName: string;
  section: string;
  jurisdiction: string;
  description: string;
  sourceUrl: string;
  active: boolean;
}

export function ReferencesPage() {
  const refs = useCollection<Reference>("statutoryReferences", [orderBy("actName")], "refs");
  const [editing, setEditing] = useState<WithId<Reference> | "new" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [state, setState] = useState("");
  const jurisdictionLabel = useJurisdictionLabel();
  return (
    <>
      <PageHeader title="Statutory references" subtitle="Acts, rules and sections that definitions and templates cite, central and state-wise." actions={<Button variant="primary" onClick={() => setEditing("new")}>New reference</Button>} />
      {notice && <Banner kind="success" onClose={() => setNotice(null)}>{notice}</Banner>}
      <div className="filters">
        <StateFilter value={state} onChange={setState} states={statesIn(refs.data ?? [])} />
      </div>
      <PageState state={refs}>
        {(rows) => (
          <DataTable
            rows={rows.filter((r) => matchesState(r.jurisdiction, state))}
            emptyTitle="No statutory references yet."
            onRowClick={(r) => setEditing(r)}
            columns={[
              { key: "law", label: "Law", value: (r) => r.lawName },
              { key: "act", label: "Act", value: (r) => r.actName },
              { key: "rule", label: "Rule", value: (r) => r.ruleName },
              { key: "section", label: "Section", value: (r) => r.section },
              { key: "jurisdiction", label: "Jurisdiction", value: (r) => jurisdictionLabel(r.jurisdiction) },
              { key: "status", label: "Status", value: (r) => (r.active ? "Active" : "Inactive"), render: (r) => <Chip label={r.active ? "Active" : "Inactive"} color={r.active ? "#2E7D32" : "#455A64"} /> },
            ]}
          />
        )}
      </PageState>
      {editing && <ReferenceForm initial={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setNotice("Reference saved."); }} />}
    </>
  );
}

function ReferenceForm({ initial, onClose, onSaved }: { initial?: WithId<Reference>; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Reference>(initial ? { ...initial, jurisdiction: initial.jurisdiction || CENTRAL } : { lawName: "", actName: "", ruleName: "", section: "", jurisdiction: "CENTRAL", description: "", sourceUrl: "", active: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof Reference) => (v: unknown) => setF({ ...f, [k]: v });
  const jurisdictions = useJurisdictionOptions();
  return (
    <Dialog
      title={initial ? "Edit statutory reference" : "New statutory reference"}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button variant="text" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!f.lawName.trim() || !f.actName.trim() || !f.jurisdiction.trim()}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await call("saveStatutoryReference", { referenceId: initial?.id, ...f });
                onSaved();
              } catch (e) {
                setError(e instanceof Error ? e.message : "Could not save");
                setBusy(false);
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid2">
        <TextField label="Law" value={f.lawName} onChange={set("lawName")} required hint="e.g. Social security" />
        <TextField label="Act" value={f.actName} onChange={set("actName")} required />
        <TextField label="Rule" value={f.ruleName} onChange={set("ruleName")} />
        <TextField label="Section / rule" value={f.section} onChange={set("section")} />
        <Select label="Jurisdiction" value={f.jurisdiction} onChange={set("jurisdiction")} options={jurisdictions} required />
        <TextField label="Official source URL" value={f.sourceUrl} onChange={set("sourceUrl")} hint="https:// only" />
      </div>
      <TextArea label="Description" value={f.description} onChange={set("description")} />
      <Toggle label="Active" checked={f.active} onChange={set("active")} />
      {error && <Banner kind="error">{error}</Banner>}
    </Dialog>
  );
}

interface Template {
  content: DefinitionContent;
  conditions: RuleGroup;
  active: boolean;
  version: number;
  jurisdiction?: string;
  library?: { version: string } | null;
  customized?: boolean;
}

export function TemplatesPage() {
  const templates = useCollection<Template>("complianceTemplates", [orderBy("content.code")], "templates");
  const navigate = useNavigate();
  const { label } = useLookups();
  const jurisdictionLabel = useJurisdictionLabel();
  const [state, setState] = useState("");
  const [law, setLaw] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState<LibraryResult | null>(null);
  const laws = useMemo(() => Array.from(new Set((templates.data ?? []).map((t) => t.content.lawName).filter(Boolean))).sort(), [templates.data]);
  // Refreshes items nobody has edited; edited items are always kept. Errors show in the dialog.
  const loadLibrary = async () => {
    setResult(null);
    setResult(await call<LibraryResult>("loadFactoryLibrary", { update: true }));
  };
  return (
    <>
      <PageHeader
        title="Compliance templates"
        subtitle="The compliance master. Templates are matched against company and establishment details (state, establishment type, employees, activities) to recommend compliances. Recommendations are always reviewed by a Company Admin; the rules do not interpret law on their own."
        actions={
          <>
            <Button onClick={() => setConfirm(true)}>Load factory library</Button>
            <Button variant="primary" onClick={() => navigate("/templates/new")}>New template</Button>
          </>
        }
      />
      {result && (
        <Banner kind={result.skipped.length ? "warning" : "success"} onClose={() => setResult(null)}>
          Library {result.libraryVersion}: {result.templates.created} templates and {result.references.created} references added, {result.templates.updated + result.references.updated} refreshed,{" "}
          {result.templates.unchanged + result.references.unchanged} kept as they were.
          {result.skipped.length > 0 && ` Skipped: ${result.skipped.map((s) => `${s.id} (${s.reason})`).join("; ")}.`}
        </Banner>
      )}
      <div className="filters">
        <StateFilter value={state} onChange={setState} states={statesIn(templates.data ?? [])} />
        <Select label="Law" value={law} onChange={setLaw} placeholder="All laws" options={laws.map((l) => ({ value: l, label: l }))} />
      </div>
      <PageState state={templates}>
        {(rows) => (
          <DataTable
            rows={rows.filter((r) => matchesState(r.jurisdiction, state) && (!law || r.content.lawName === law))}
            emptyTitle="No templates yet. Use Load factory library to start from the built-in list for factories."
            onRowClick={(r) => navigate(`/templates/${r.id}`)}
            columns={[
              { key: "code", label: "Code", value: (r) => r.content.code },
              { key: "title", label: "Title", value: (r) => r.content.title },
              { key: "jurisdiction", label: "Jurisdiction", value: (r) => jurisdictionLabel(r.jurisdiction) },
              { key: "law", label: "Law", value: (r) => r.content.lawName },
              { key: "frequency", label: "Frequency", value: (r) => label("frequencies", r.content.frequency) },
              { key: "criticality", label: "Criticality", value: (r) => label("criticalities", r.content.criticality) },
              { key: "conditions", label: "Recommended when", value: (r) => describeRule(r.conditions) },
              { key: "version", label: "Version", value: (r) => r.version },
              { key: "status", label: "Status", value: (r) => (r.active ? "Active" : "Inactive"), render: (r) => <Chip label={r.active ? "Active" : "Inactive"} color={r.active ? "#2E7D32" : "#455A64"} /> },
            ]}
          />
        )}
      </PageState>
      {confirm && (
        <ConfirmDialog
          title="Load the factory compliance library?"
          message="Adds the built-in templates and statutory references for factories: the four Labour Codes, other central laws, and Gujarat and Maharashtra rules. Items you have edited are never changed; items nobody has edited are refreshed to the latest library. Check each item against the official gazette before relying on it."
          confirmLabel="Load library"
          onConfirm={loadLibrary}
          onClose={() => setConfirm(false)}
        />
      )}
    </>
  );
}

export function TemplateEditorPage() {
  const { id } = useParams();
  const isNew = !id || id === "new";
  const existing = useDocument<Template>(isNew ? null : `complianceTemplates/${id}`);
  if (!isNew && existing.loading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox message={existing.error} />;
  if (!isNew && !existing.data) return <ErrorBox message="Template not found." />;
  return <TemplateEditor key={id ?? "new"} id={isNew ? null : id!} initial={existing.data ?? undefined} />;
}

function TemplateEditor({ id, initial }: { id: string | null; initial?: Template }) {
  const navigate = useNavigate();
  const [content, setContent] = useState<DefinitionContent>(initial?.content ?? emptyContent());
  const [conditions, setConditions] = useState<RuleGroup>(initial?.conditions ?? emptyGroup());
  const [active, setActive] = useState(initial?.active ?? true);
  const [jurisdiction, setJurisdiction] = useState(initial?.jurisdiction ?? CENTRAL);
  const jurisdictions = useJurisdictionOptions();
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const clientErrors = useContentErrors(content);

  const save = async () => {
    setShowErrors(true);
    setServerErrors({});
    if (Object.keys(clientErrors).length) {
      setError("Please correct the highlighted fields.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await call("saveTemplate", { templateId: id ?? undefined, content, conditions, active, jurisdiction });
      navigate("/templates");
    } catch (e) {
      const err = e as { message?: string; fieldErrors?: Record<string, string> };
      setServerErrors(err.fieldErrors ?? {});
      setError(err.message ?? "Could not save");
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title={id ? `Template ${initial?.content.code} (v${initial?.version})` : "New compliance template"}
        actions={
          <>
            <Button variant="text" onClick={() => navigate("/templates")} disabled={busy}>Cancel</Button>
            <Button variant="primary" busy={busy} onClick={save}>Save template</Button>
          </>
        }
      />
      {error && <Banner kind="error">{error}</Banner>}
      {initial?.library && (
        <Banner kind="info">
          From the built-in factory library ({initial.library.version}){initial.customized ? ", edited here since" : ""}. Saving keeps your changes when the library is loaded again.
        </Banner>
      )}
      <section className="card">
        <h2>Jurisdiction</h2>
        <p className="muted small">Where this compliance comes from. Used to list the compliance master state-wise. To recommend a state item only in that state, also add a condition "State equals …" below.</p>
        <Select label="Jurisdiction" value={jurisdiction} onChange={setJurisdiction} options={jurisdictions} required error={showErrors ? serverErrors.jurisdiction : undefined} />
      </section>
      <section className="card">
        <h2>When to recommend</h2>
        <p className="muted small">Conditions are checked against the company and each establishment (industry, establishment type, state, company type, employee and contract worker thresholds, registrations, business activities).</p>
        <RuleBuilder value={conditions} onChange={setConditions} error={showErrors ? serverErrors.conditions : undefined} />
        <Toggle label="Active (used for recommendations)" checked={active} onChange={setActive} />
      </section>
      <h2>Default definition</h2>
      <DefinitionForm value={content} onChange={setContent} errors={{ ...clientErrors, ...serverErrors }} showErrors={showErrors} />
      <div className="form-actions">
        <Button variant="primary" busy={busy} onClick={save}>Save template</Button>
      </div>
    </>
  );
}
