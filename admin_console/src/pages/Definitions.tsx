/**
 * Compliance Definitions: list, create, edit (as a pending version), details
 * with version history, approval, activation, duplication.
 */
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { orderBy, where } from "firebase/firestore";
import type { DefinitionContent } from "@domain/types";
import { call } from "../lib/api";
import { download, formatDate, formatTimestamp, toCsv } from "../lib/format";
import { useCollection, useDocument, WithId } from "../lib/hooks";
import { useLookups } from "../lib/lookups";
import { useSession } from "../lib/session";
import { DataTable } from "../components/DataTable";
import { DefinitionForm, emptyContent, useContentErrors } from "../components/DefinitionForm";
import { NeedsCompany, PageHeader } from "../components/Layout";
import { describeRule } from "../components/RuleBuilder";
import { Banner, Button, Chip, ConfirmDialog, Dialog, ErrorBox, Loading, PageState, Select, TextField } from "../components/ui";
import type { Timestamp } from "firebase/firestore";

export interface DefinitionDoc {
  code: string;
  title: string;
  status: string;
  complianceType: string;
  frequency: string;
  criticality: string;
  scope: string;
  department: string | null;
  currentVersion: number | null;
  pendingVersion: number | null;
  latestVersion: number;
  current: DefinitionContent | null;
  pending: DefinitionContent | null;
  lastProposed?: DefinitionContent | null;
  createdByName?: string;
  approvedByName?: string;
  approvedAt?: Timestamp;
  updatedAt?: Timestamp;
}

interface VersionDoc {
  version: number;
  content: DefinitionContent;
  status: string;
  changedFields: string[];
  proposedBy: string;
  proposedByName?: string;
  proposedAt?: Timestamp;
  decidedByName?: string;
  decidedAt?: Timestamp;
  remarks: string | null;
}

export const DEFINITION_EXPORT_COLUMNS: Array<{ key: keyof DefinitionContent | "status" | "version"; label: string }> = [
  { key: "code", label: "code" },
  { key: "title", label: "title" },
  { key: "description", label: "description" },
  { key: "complianceType", label: "complianceType" },
  { key: "lawName", label: "lawName" },
  { key: "actName", label: "actName" },
  { key: "ruleName", label: "ruleName" },
  { key: "section", label: "section" },
  { key: "scope", label: "scope" },
  { key: "frequency", label: "frequency" },
  { key: "criticality", label: "criticality" },
  { key: "department", label: "department" },
  { key: "evidenceRequired", label: "evidenceRequired" },
  { key: "evidenceTypes", label: "evidenceTypes" },
  { key: "makerRequired", label: "makerRequired" },
  { key: "checkerRequired", label: "checkerRequired" },
  { key: "approverRequired", label: "approverRequired" },
  { key: "eventBased", label: "eventBased" },
  { key: "effectiveFrom", label: "effectiveFrom" },
  { key: "effectiveTo", label: "effectiveTo" },
  { key: "dueDateRule", label: "dueDateRule" },
  { key: "reminderRule", label: "reminderRule" },
  { key: "applicability", label: "applicability" },
  { key: "status", label: "status" },
  { key: "version", label: "version" },
];

export function exportDefinitions(rows: WithId<DefinitionDoc>[], fileName: string) {
  const data = rows.map((d) => {
    const c = d.current ?? d.pending ?? d.lastProposed;
    return { ...(c ?? {}), status: d.status, version: d.currentVersion ?? d.pendingVersion } as Record<string, unknown>;
  });
  download(fileName, toCsv(data, DEFINITION_EXPORT_COLUMNS.map((c) => ({ key: c.key, label: c.label }))));
}

function StatusChip({ status }: { status: string }) {
  const { label, color } = useLookups();
  return <Chip label={label("definitionStatuses", status)} color={color("definitionStatuses", status)} />;
}

export function DefinitionsPage() {
  return (
    <NeedsCompany>
      <DefinitionsList />
    </NeedsCompany>
  );
}

function DefinitionsList() {
  const { companyId } = useSession();
  const navigate = useNavigate();
  const { label, options } = useLookups();
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [criticality, setCriticality] = useState("");
  const defs = useCollection<DefinitionDoc>(`companies/${companyId}/definitions`, [orderBy("code")], companyId!);
  const rows = useMemo(
    () => defs.data.filter((d) => (!status || d.status === status) && (!type || d.complianceType === type) && (!criticality || d.criticality === criticality)),
    [defs.data, status, type, criticality],
  );
  const opt = (k: Parameters<typeof options>[0]) => options(k).map((i) => ({ value: i.code, label: i.label }));

  return (
    <>
      <PageHeader
        title="Compliance definitions"
        subtitle="Company compliance master. Every change becomes a new version that another Company Admin approves."
        actions={
          <>
            <Button onClick={() => exportDefinitions(rows, "compliance-definitions.csv")} disabled={rows.length === 0}>Export CSV</Button>
            <Button variant="primary" onClick={() => navigate("/definitions/new")}>New definition</Button>
          </>
        }
      />
      <div className="filters">
        <Select label="Status" value={status} onChange={setStatus} options={opt("definitionStatuses")} placeholder="All statuses" />
        <Select label="Compliance type" value={type} onChange={setType} options={opt("complianceTypes")} placeholder="All types" />
        <Select label="Criticality" value={criticality} onChange={setCriticality} options={opt("criticalities")} placeholder="All levels" />
      </div>
      <PageState state={defs}>
        {() => (
          <DataTable
            rows={rows}
            emptyTitle="No compliance definitions yet. Create one, import a file, or accept recommendations."
            onRowClick={(r) => navigate(`/definitions/${r.id}`)}
            searchPlaceholder="Search code, title or act"
            columns={[
              { key: "code", label: "Code", value: (r) => r.code },
              { key: "title", label: "Title", value: (r) => r.title },
              { key: "type", label: "Type", value: (r) => label("complianceTypes", r.complianceType) },
              { key: "frequency", label: "Frequency", value: (r) => label("frequencies", r.frequency) },
              { key: "criticality", label: "Criticality", value: (r) => label("criticalities", r.criticality) },
              { key: "act", label: "Act", value: (r) => (r.current ?? r.pending ?? r.lastProposed)?.actName ?? "" },
              { key: "version", label: "Version", value: (r) => r.currentVersion ?? 0, render: (r) => <>{r.currentVersion ? `v${r.currentVersion}` : "—"}{r.pendingVersion ? ` (v${r.pendingVersion} pending)` : ""}</> },
              { key: "status", label: "Status", value: (r) => r.status, render: (r) => <StatusChip status={r.status} /> },
            ]}
          />
        )}
      </PageState>
    </>
  );
}

export function ApprovalsPage() {
  return (
    <NeedsCompany>
      <Approvals />
    </NeedsCompany>
  );
}

function Approvals() {
  const { companyId } = useSession();
  const navigate = useNavigate();
  const defs = useCollection<DefinitionDoc>(`companies/${companyId}/definitions`, [where("pendingVersion", "!=", null)], `${companyId}-pending`);
  return (
    <>
      <PageHeader title="Definition approvals" subtitle="Versions waiting for a decision. You cannot approve a version you proposed yourself unless self-approval is enabled." />
      <PageState state={defs}>
        {(rows) => (
          <DataTable
            rows={rows}
            emptyTitle="Nothing is waiting for approval."
            onRowClick={(r) => navigate(`/definitions/${r.id}`)}
            columns={[
              { key: "code", label: "Code", value: (r) => r.code },
              { key: "title", label: "Title", value: (r) => r.pending?.title ?? r.title },
              { key: "version", label: "Pending version", value: (r) => r.pendingVersion ?? 0, render: (r) => `v${r.pendingVersion}` },
              { key: "kind", label: "Change", value: (r) => (r.currentVersion ? "Change to approved definition" : "New definition") },
            ]}
          />
        )}
      </PageState>
    </>
  );
}

export function DefinitionEditorPage() {
  const { id } = useParams();
  return (
    <NeedsCompany>
      <DefinitionEditor id={id ?? null} />
    </NeedsCompany>
  );
}

function DefinitionEditor({ id }: { id: string | null }) {
  const { companyId } = useSession();
  const navigate = useNavigate();
  const existing = useDocument<DefinitionDoc>(id ? `companies/${companyId}/definitions/${id}` : null);
  if (id && existing.loading) return <Loading />;
  if (id && existing.error) return <ErrorBox message={existing.error} />;
  if (id && !existing.data) return <ErrorBox message="This definition was not found." />;
  const d = existing.data;
  const start = d ? d.pending ?? d.current ?? d.lastProposed ?? emptyContent() : emptyContent();
  return <EditorForm key={id ?? "new"} companyId={companyId!} id={id} initial={start} latestVersion={d?.latestVersion} onDone={(defId) => navigate(`/definitions/${defId}`)} />;
}

function EditorForm({ companyId, id, initial, latestVersion, onDone }: { companyId: string; id: string | null; initial: DefinitionContent; latestVersion?: number; onDone: (id: string) => void }) {
  const [content, setContent] = useState<DefinitionContent>(initial);
  const [remarks, setRemarks] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const clientErrors = useContentErrors(content);
  const errors = { ...clientErrors, ...serverErrors };
  const navigate = useNavigate();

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
      const r = await call<{ definitionId: string; version: number; warnings: string[] }>("saveDefinition", { companyId, definitionId: id ?? undefined, content, remarks: remarks || undefined, expectedVersion: latestVersion });
      if (r.warnings.length) rememberWarnings(r.warnings);
      onDone(r.definitionId);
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
        title={id ? `Edit ${initial.code}` : "New compliance definition"}
        subtitle="Saving creates a version that must be approved by another Company Admin before it takes effect."
        actions={
          <>
            <Button variant="text" onClick={() => navigate(id ? `/definitions/${id}` : "/definitions")} disabled={busy}>Cancel</Button>
            <Button variant="primary" busy={busy} onClick={save}>Save for approval</Button>
          </>
        }
      />
      {error && <Banner kind="error">{error}</Banner>}
      <DefinitionForm value={content} onChange={setContent} errors={errors} showErrors={showErrors} codeLocked={!!id} />
      {id && <TextField label="Change remarks (recorded with the version)" value={remarks} onChange={setRemarks} />}
      <div className="form-actions">
        <Button variant="primary" busy={busy} onClick={save}>Save for approval</Button>
      </div>
    </>
  );
}

/** Duplicate-lookalike warnings are informational; the definition is saved. */
function rememberWarnings(warnings: string[]) {
  sessionStorage.setItem("complydesk.notice", `Saved. Please check: ${warnings.join(" ")}`);
}

export function DefinitionDetailPage() {
  const { id } = useParams();
  return <NeedsCompany>{id && <DefinitionDetail id={id} />}</NeedsCompany>;
}

function ContentView({ c }: { c: DefinitionContent }) {
  const { label } = useLookups();
  const due = c.dueDateRule;
  const dueText =
    due.type === "DAY_OF_MONTH_AFTER_PERIOD_END"
      ? `Day ${due.day} of the month ${due.monthOffset === 0 ? "in which the period ends" : `${due.monthOffset} month(s) after the period ends`}`
      : due.type === "DAYS_AFTER_EVENT"
        ? `${due.days} day(s) after the event`
        : `${due.days} day(s) after the period ends`;
  const wf = [c.makerRequired && "Maker", c.checkerRequired && "Checker", c.approverRequired && "Approver"].filter(Boolean).join(" → ") || "No review stages";
  return (
    <dl className="facts">
      <dt>Title</dt><dd>{c.title}</dd>
      <dt>Description</dt><dd>{c.description || "—"}</dd>
      <dt>Type</dt><dd>{label("complianceTypes", c.complianceType)}</dd>
      <dt>Legal reference</dt><dd>{[c.lawName, c.actName, c.ruleName, c.section].filter(Boolean).join(" · ") || "—"}</dd>
      <dt>Scope</dt><dd>{label("scopes", c.scope)}</dd>
      <dt>Frequency</dt><dd>{label("frequencies", c.frequency)}{c.eventBased ? " (event based)" : ""}</dd>
      <dt>Criticality</dt><dd>{label("criticalities", c.criticality)}</dd>
      <dt>Department</dt><dd>{label("departments", c.department)}</dd>
      <dt>Due date</dt><dd>{dueText}{due.holidayAdjustment && due.holidayAdjustment !== "NONE" ? `, ${due.holidayAdjustment === "NEXT_WORKING_DAY" ? "moved to the next" : "moved to the previous"} working day on Sundays and holidays` : ""}</dd>
      <dt>Applicability</dt><dd>{describeRule(c.applicability)}</dd>
      <dt>Workflow</dt><dd>{wf}</dd>
      <dt>Evidence</dt><dd>{c.evidenceRequired ? `Required (${c.evidenceTypes.join(", ")})` : c.evidenceTypes.length ? `Optional (${c.evidenceTypes.join(", ")})` : "Not required"}</dd>
      <dt>Reminders</dt><dd>{c.reminderRule.offsetsDays.length ? `${c.reminderRule.offsetsDays.join(", ")} day(s) before` : "Platform default"}{c.reminderRule.escalationDays.length ? `; escalate ${c.reminderRule.escalationDays.join(", ")} day(s) after` : ""}</dd>
      <dt>Effective</dt><dd>{formatDate(c.effectiveFrom)} to {c.effectiveTo ? formatDate(c.effectiveTo) : "open-ended"}</dd>
    </dl>
  );
}

function DefinitionDetail({ id }: { id: string }) {
  const { companyId } = useSession();
  const navigate = useNavigate();
  const def = useDocument<DefinitionDoc>(`companies/${companyId}/definitions/${id}`);
  const versions = useCollection<VersionDoc>(`companies/${companyId}/definitions/${id}/versions`, [orderBy("version", "desc")], `${companyId}-${id}`);
  const [dialog, setDialog] = useState<"approve" | "reject" | "status" | "duplicate" | null>(null);
  const [notice, setNotice] = useState<string | null>(() => {
    const n = sessionStorage.getItem("complydesk.notice");
    sessionStorage.removeItem("complydesk.notice");
    return n;
  });
  const [viewVersion, setViewVersion] = useState<WithId<VersionDoc> | null>(null);

  if (def.loading) return <Loading />;
  if (def.error) return <ErrorBox message={def.error} />;
  const d = def.data;
  if (!d) return <ErrorBox message="This definition was not found." />;
  const active = d.status === "ACTIVE";

  return (
    <>
      <PageHeader
        title={`${d.code} — ${d.title}`}
        subtitle={d.currentVersion ? `Approved version v${d.currentVersion}${d.approvedByName ? ` by ${d.approvedByName}` : ""} on ${formatTimestamp(d.approvedAt)}` : "Not yet approved"}
        actions={
          <>
            <StatusChip status={d.status} />
            <Button onClick={() => navigate(`/definitions/${id}/edit`)}>{d.pendingVersion ? "Edit pending version" : "Propose change"}</Button>
            <Button onClick={() => setDialog("duplicate")}>Duplicate</Button>
            {d.currentVersion && <Button variant={active ? "danger" : "primary"} onClick={() => setDialog("status")}>{active ? "Deactivate" : "Activate"}</Button>}
          </>
        }
      />
      {notice && <Banner kind="info" onClose={() => setNotice(null)}>{notice}</Banner>}
      {d.pendingVersion && d.pending && (
        <section className="card highlight">
          <div className="card-head">
            <h2>Pending version v{d.pendingVersion}</h2>
            <div className="actions">
              <Button variant="danger" onClick={() => setDialog("reject")}>Reject</Button>
              <Button variant="primary" onClick={() => setDialog("approve")}>Approve</Button>
            </div>
          </div>
          {d.current && <p className="muted small">Changed: {versions.data.find((v) => v.version === d.pendingVersion)?.changedFields.join(", ") || "—"}</p>}
          <ContentView c={d.pending} />
        </section>
      )}
      {d.current && (
        <section className="card">
          <h2>In force (v{d.currentVersion})</h2>
          <ContentView c={d.current} />
        </section>
      )}
      {!d.current && !d.pending && d.lastProposed && (
        <section className="card">
          <h2>Last proposal (rejected)</h2>
          <ContentView c={d.lastProposed} />
        </section>
      )}
      <section className="card">
        <h2>Version history</h2>
        <PageState state={versions}>
          {(rows) => (
            <table>
              <thead>
                <tr><th>Version</th><th>Status</th><th>Proposed</th><th>Decided</th><th>Changed fields</th><th>Remarks</th><th /></tr>
              </thead>
              <tbody>
                {rows.map((v) => (
                  <tr key={v.id}>
                    <td>v{v.version}</td>
                    <td>{v.status.replace("_", " ").toLowerCase()}</td>
                    <td>{v.proposedByName ?? v.proposedBy} · {formatTimestamp(v.proposedAt)}</td>
                    <td>{v.decidedByName ? `${v.decidedByName} · ${formatTimestamp(v.decidedAt)}` : "—"}</td>
                    <td className="small">{v.changedFields.join(", ")}</td>
                    <td className="small">{v.remarks ?? "—"}</td>
                    <td><Button variant="text" onClick={() => setViewVersion(v)}>View</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </PageState>
      </section>

      {viewVersion && (
        <Dialog title={`${d.code} v${viewVersion.version}`} onClose={() => setViewVersion(null)} footer={<Button onClick={() => setViewVersion(null)}>Close</Button>}>
          <ContentView c={viewVersion.content} />
        </Dialog>
      )}
      {(dialog === "approve" || dialog === "reject") && (
        <ConfirmDialog
          title={dialog === "approve" ? `Approve v${d.pendingVersion}` : `Reject v${d.pendingVersion}`}
          message={dialog === "approve" ? (d.currentVersion ? "This version replaces the one in force. Existing obligations keep the version they were created from." : "The definition becomes active and can generate obligations.") : "The pending version is rejected and kept in the history."}
          confirmLabel={dialog === "approve" ? "Approve" : "Reject"}
          danger={dialog === "reject"}
          reasonLabel="Remarks"
          reasonOptional={dialog === "approve"}
          onConfirm={async (remarks) => {
            await call("decideDefinition", { companyId, definitionId: id, version: d.pendingVersion, decision: dialog === "approve" ? "APPROVE" : "REJECT", remarks: remarks || undefined });
            setNotice(dialog === "approve" ? "Version approved." : "Version rejected.");
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "status" && (
        <ConfirmDialog
          title={active ? "Deactivate definition" : "Activate definition"}
          message={active ? "No new obligations will be generated. Existing obligations are not changed." : "Obligations will be generated again from the next run."}
          confirmLabel={active ? "Deactivate" : "Activate"}
          danger={active}
          reasonLabel="Reason"
          onConfirm={async (reason) => {
            await call("setDefinitionStatus", { companyId, definitionId: id, status: active ? "INACTIVE" : "ACTIVE", reason });
            setNotice(active ? "Definition deactivated." : "Definition activated.");
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "duplicate" && <DuplicateDialog companyId={companyId!} id={id} title={d.title} onClose={() => setDialog(null)} onDone={(newId) => navigate(`/definitions/${newId}`)} />}
    </>
  );
}

function DuplicateDialog({ companyId, id, title, onClose, onDone }: { companyId: string; id: string; title: string; onClose: () => void; onDone: (id: string) => void }) {
  const [code, setCode] = useState("");
  const [newTitle, setNewTitle] = useState(`${title} (copy)`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      title="Duplicate definition"
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button variant="text" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!code.trim()}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const r = await call<{ definitionId: string }>("duplicateDefinition", { companyId, definitionId: id, code, title: newTitle });
                onDone(r.definitionId);
              } catch (e) {
                setError(e instanceof Error ? e.message : "Could not duplicate");
                setBusy(false);
              }
            }}
          >
            Duplicate
          </Button>
        </>
      }
    >
      <p>The copy is created as a new definition pending approval.</p>
      <TextField label="New code" value={code} onChange={(v) => setCode(v.toUpperCase())} required />
      <TextField label="Title" value={newTitle} onChange={setNewTitle} required />
      {error && <Banner kind="error">{error}</Banner>}
    </Dialog>
  );
}
