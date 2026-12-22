/** Super Admin: statutory references and compliance templates (inputs to recommendations). */
import { useState } from "react";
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
import { Banner, Button, Chip, Dialog, ErrorBox, Loading, PageState, TextArea, TextField, Toggle } from "../components/ui";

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
  return (
    <>
      <PageHeader title="Statutory references" subtitle="Acts, rules and sections that definitions and templates cite." actions={<Button variant="primary" onClick={() => setEditing("new")}>New reference</Button>} />
      {notice && <Banner kind="success" onClose={() => setNotice(null)}>{notice}</Banner>}
      <PageState state={refs}>
        {(rows) => (
          <DataTable
            rows={rows}
            emptyTitle="No statutory references yet."
            onRowClick={(r) => setEditing(r)}
            columns={[
              { key: "act", label: "Act", value: (r) => r.actName },
              { key: "rule", label: "Rule", value: (r) => r.ruleName },
              { key: "section", label: "Section", value: (r) => r.section },
              { key: "jurisdiction", label: "Jurisdiction", value: (r) => r.jurisdiction },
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
  const [f, setF] = useState<Reference>(initial ?? { lawName: "", actName: "", ruleName: "", section: "", jurisdiction: "CENTRAL", description: "", sourceUrl: "", active: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof Reference) => (v: unknown) => setF({ ...f, [k]: v });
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
        <TextField label="Jurisdiction" value={f.jurisdiction} onChange={set("jurisdiction")} required hint="CENTRAL or a state code" />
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
}

export function TemplatesPage() {
  const templates = useCollection<Template>("complianceTemplates", [orderBy("content.code")], "templates");
  const navigate = useNavigate();
  const { label } = useLookups();
  return (
    <>
      <PageHeader
        title="Compliance templates"
        subtitle="Templates are matched against company and establishment details to recommend compliances. Recommendations are always reviewed by a Company Admin; the rules do not interpret law on their own."
        actions={<Button variant="primary" onClick={() => navigate("/templates/new")}>New template</Button>}
      />
      <PageState state={templates}>
        {(rows) => (
          <DataTable
            rows={rows}
            emptyTitle="No templates yet."
            onRowClick={(r) => navigate(`/templates/${r.id}`)}
            columns={[
              { key: "code", label: "Code", value: (r) => r.content.code },
              { key: "title", label: "Title", value: (r) => r.content.title },
              { key: "frequency", label: "Frequency", value: (r) => label("frequencies", r.content.frequency) },
              { key: "criticality", label: "Criticality", value: (r) => label("criticalities", r.content.criticality) },
              { key: "conditions", label: "Recommended when", value: (r) => describeRule(r.conditions) },
              { key: "version", label: "Version", value: (r) => r.version },
              { key: "status", label: "Status", value: (r) => (r.active ? "Active" : "Inactive"), render: (r) => <Chip label={r.active ? "Active" : "Inactive"} color={r.active ? "#2E7D32" : "#455A64"} /> },
            ]}
          />
        )}
      </PageState>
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
      await call("saveTemplate", { templateId: id ?? undefined, content, conditions, active });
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
