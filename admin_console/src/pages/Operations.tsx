/** Applicability results, recommendations and workflow configuration for the selected company. */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { orderBy } from "firebase/firestore";
import type { DefinitionContent } from "@domain/types";
import { call } from "../lib/api";
import { formatDate, formatTimestamp } from "../lib/format";
import { useCollection, useDocument } from "../lib/hooks";
import { useLookups } from "../lib/lookups";
import { useSession } from "../lib/session";
import { DataTable } from "../components/DataTable";
import { DefinitionForm, emptyContent, useContentErrors } from "../components/DefinitionForm";
import { NeedsCompany, PageHeader } from "../components/Layout";
import { Banner, Button, Chip, ConfirmDialog, Dialog, PageState, Select, TextField } from "../components/ui";
import type { DefinitionDoc } from "./Definitions";
import type { Timestamp } from "firebase/firestore";

interface ApplicabilityRecord {
  definitionId: string;
  definitionVersion: number;
  establishmentId: string | null;
  establishmentName: string;
  applicable: boolean;
  matchedConditions: string[];
  unmatchedConditions: string[];
  evaluatedAt?: Timestamp;
}

export function ApplicabilityPage() {
  return (
    <NeedsCompany>
      <Applicability />
    </NeedsCompany>
  );
}

function Applicability() {
  const { companyId } = useSession();
  const records = useCollection<ApplicabilityRecord>(`companies/${companyId}/applicability`, [], companyId!);
  const defs = useCollection<DefinitionDoc>(`companies/${companyId}/definitions`, [orderBy("code")], companyId!);
  const [busy, setBusy] = useState<"evaluate" | "generate" | null>(null);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [filter, setFilter] = useState("");
  const code = (id: string) => defs.data.find((d) => d.id === id)?.code ?? id;
  const rows = useMemo(() => records.data.filter((r) => !filter || String(r.applicable) === filter), [records.data, filter]);

  const run = async (kind: "evaluate" | "generate") => {
    setBusy(kind);
    setMessage(null);
    try {
      if (kind === "evaluate") {
        const r = await call<{ records: unknown[] }>("evaluateApplicability", { companyId });
        setMessage({ kind: "success", text: `Evaluated ${r.records.length} definition and establishment combinations.` });
      } else {
        const r = await call<{ created: number; planned: number; fromDate: string; toDate: string }>("generateObligations", { companyId });
        setMessage({ kind: "success", text: `Generation finished: ${r.created} new obligation(s) created (${r.planned} due between ${formatDate(r.fromDate)} and ${formatDate(r.toDate)}; existing ones were left unchanged).` });
      }
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "The run failed" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader
        title="Applicability"
        subtitle="Results of evaluating each active definition's rules against the company and its establishments, with the conditions that decided it."
        actions={
          <>
            <Button busy={busy === "evaluate"} disabled={!!busy} onClick={() => run("evaluate")}>Evaluate now</Button>
            <Button variant="primary" busy={busy === "generate"} disabled={!!busy} onClick={() => run("generate")}>Generate obligations</Button>
          </>
        }
      />
      {message && <Banner kind={message.kind} onClose={() => setMessage(null)}>{message.text}</Banner>}
      <div className="filters">
        <Select label="Result" value={filter} onChange={setFilter} placeholder="All results" options={[{ value: "true", label: "Applicable" }, { value: "false", label: "Not applicable" }]} />
      </div>
      <PageState state={records}>
        {() => (
          <DataTable
            rows={rows}
            emptyTitle="No evaluations yet. Approve and activate definitions, then select Evaluate now."
            columns={[
              { key: "code", label: "Definition", value: (r) => code(r.definitionId) },
              { key: "version", label: "Rule version", value: (r) => r.definitionVersion, render: (r) => `v${r.definitionVersion}` },
              { key: "target", label: "Company / establishment", value: (r) => r.establishmentName },
              { key: "result", label: "Result", value: (r) => (r.applicable ? "Applicable" : "Not applicable"), render: (r) => <Chip label={r.applicable ? "Applicable" : "Not applicable"} color={r.applicable ? "#2E7D32" : "#455A64"} /> },
              { key: "why", label: "Matched / unmatched conditions", sortable: false, value: (r) => [...r.matchedConditions, ...r.unmatchedConditions].join(" "), render: (r) => (
                <div className="small">
                  {r.matchedConditions.map((m) => <div key={m}>✓ {m}</div>)}
                  {r.unmatchedConditions.map((m) => <div key={m} className="muted">✗ {m}</div>)}
                  {r.matchedConditions.length + r.unmatchedConditions.length === 0 && <span className="muted">No conditions (applies to all)</span>}
                </div>
              ) },
              { key: "at", label: "Evaluated", value: (r) => r.evaluatedAt?.toMillis() ?? 0, render: (r) => formatTimestamp(r.evaluatedAt) },
            ]}
          />
        )}
      </PageState>
    </>
  );
}

interface Recommendation {
  templateId: string;
  code: string;
  title: string;
  reason: string;
  matchedConditions: string[];
  matchedTargets: Array<{ establishmentId: string | null; name: string }>;
  legalReference: string;
  frequency: string;
  criticality: string;
  duplicateStatus: "NONE" | "DUPLICATE_CODE" | "DUPLICATE_TITLE" | "DUPLICATE_REFERENCE";
  duplicateDefinitionId: string | null;
  status: string;
  deferredUntil: string | null;
  definitionId: string | null;
  remarks: string | null;
}

const DUPLICATE_TEXT: Record<Recommendation["duplicateStatus"], string> = {
  NONE: "None",
  DUPLICATE_CODE: "Same code exists",
  DUPLICATE_TITLE: "Same title exists",
  DUPLICATE_REFERENCE: "Same legal reference exists",
};

export function RecommendationsPage() {
  return (
    <NeedsCompany>
      <Recommendations />
    </NeedsCompany>
  );
}

function Recommendations() {
  const { companyId } = useSession();
  const navigate = useNavigate();
  const { label } = useLookups();
  const recs = useCollection<Recommendation>(`companies/${companyId}/recommendations`, [orderBy("code")], companyId!);
  const [status, setStatus] = useState("PENDING");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [selected, setSelected] = useState<(Recommendation & { id: string }) | null>(null);
  const rows = useMemo(() => recs.data.filter((r) => !status || r.status === status), [recs.data, status]);

  const generate = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await call<{ matched: number; new: number }>("generateRecommendations", { companyId });
      setMessage({ kind: "success", text: `${r.matched} template(s) match this company; ${r.new} new recommendation(s).` });
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "Could not generate recommendations" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Recommendations"
        subtitle="Compliances suggested by matching admin-maintained templates with this company's details. Nothing is activated without your review and approval."
        actions={<Button variant="primary" busy={busy} onClick={generate}>Find recommendations</Button>}
      />
      {message && <Banner kind={message.kind} onClose={() => setMessage(null)}>{message.text}</Banner>}
      <div className="filters">
        <Select
          label="Status"
          value={status}
          onChange={setStatus}
          placeholder="All"
          options={[
            { value: "PENDING", label: "To review" },
            { value: "DEFERRED", label: "Deferred" },
            { value: "ACCEPTED", label: "Accepted" },
            { value: "REJECTED", label: "Rejected" },
            { value: "NO_LONGER_MATCHES", label: "No longer matches" },
          ]}
        />
      </div>
      <PageState state={recs}>
        {() => (
          <DataTable
            rows={rows}
            emptyTitle="No recommendations in this view."
            onRowClick={(r) => setSelected(r)}
            columns={[
              { key: "code", label: "Code", value: (r) => r.code },
              { key: "title", label: "Title", value: (r) => r.title },
              { key: "ref", label: "Legal reference", value: (r) => r.legalReference },
              { key: "frequency", label: "Frequency", value: (r) => label("frequencies", r.frequency) },
              { key: "criticality", label: "Criticality", value: (r) => label("criticalities", r.criticality) },
              { key: "where", label: "Matched for", value: (r) => r.matchedTargets.map((t) => t.name).join(", ") },
              { key: "dup", label: "Existing duplicate", value: (r) => DUPLICATE_TEXT[r.duplicateStatus], render: (r) => (r.duplicateStatus === "NONE" ? "None" : <Chip label={DUPLICATE_TEXT[r.duplicateStatus]} color="#E8710A" />) },
              { key: "status", label: "Status", value: (r) => r.status },
            ]}
          />
        )}
      </PageState>
      {selected && <RecommendationDialog rec={selected} companyId={companyId!} onClose={() => setSelected(null)} onDone={(text, definitionId) => { setSelected(null); setMessage({ kind: "success", text }); if (definitionId) navigate(`/definitions/${definitionId}`); }} />}
    </>
  );
}

function RecommendationDialog({ rec, companyId, onClose, onDone }: { rec: Recommendation & { id: string }; companyId: string; onClose: () => void; onDone: (text: string, definitionId?: string) => void }) {
  const [mode, setMode] = useState<"view" | "edit" | "reject" | "defer">("view");
  const template = useDocument<{ content: DefinitionContent }>(`complianceTemplates/${rec.templateId}`).data;
  const [content, setContent] = useState<DefinitionContent | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deferredUntil, setDeferredUntil] = useState("");
  const clientErrors = useContentErrors(content ?? emptyContent());
  const decided = rec.status === "ACCEPTED";

  const accept = async (edited: DefinitionContent | null) => {
    setBusy(true);
    setError(null);
    try {
      const r = await call<{ definitionId: string }>("decideRecommendation", { companyId, templateId: rec.id, decision: "ACCEPT", content: edited ?? undefined });
      onDone("Accepted. A definition was created and is waiting for approval.", r.definitionId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not accept");
      setBusy(false);
    }
  };

  if (mode === "reject" || mode === "defer") {
    return mode === "reject" ? (
      <ConfirmDialog
        title={`Reject ${rec.code}`}
        message="The recommendation is hidden from the review list. The decision and remarks are recorded."
        confirmLabel="Reject"
        danger
        reasonLabel="Remarks"
        onConfirm={async (remarks) => {
          await call("decideRecommendation", { companyId, templateId: rec.id, decision: "REJECT", remarks });
          onDone(`${rec.code} rejected.`);
        }}
        onClose={() => setMode("view")}
      />
    ) : (
      <Dialog
        title={`Defer ${rec.code}`}
        onClose={() => setMode("view")}
        footer={
          <>
            <Button variant="text" onClick={() => setMode("view")} disabled={busy}>Back</Button>
            <Button
              variant="primary"
              busy={busy}
              disabled={!deferredUntil}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  await call("decideRecommendation", { companyId, templateId: rec.id, decision: "DEFER", deferredUntil });
                  onDone(`${rec.code} deferred until ${formatDate(deferredUntil)}.`);
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Could not defer");
                  setBusy(false);
                }
              }}
            >
              Defer
            </Button>
          </>
        }
      >
        <TextField label="Review again on" type="date" value={deferredUntil} onChange={setDeferredUntil} required />
        {error && <Banner kind="error">{error}</Banner>}
      </Dialog>
    );
  }

  return (
    <Dialog
      title={`${rec.code} — ${rec.title}`}
      onClose={() => !busy && onClose()}
      footer={
        decided ? (
          <Button onClick={onClose}>Close</Button>
        ) : mode === "edit" ? (
          <>
            <Button variant="text" onClick={() => setMode("view")} disabled={busy}>Back</Button>
            <Button variant="primary" busy={busy} disabled={Object.keys(clientErrors).length > 0} onClick={() => accept(content)}>Accept edited version</Button>
          </>
        ) : (
          <>
            <Button variant="text" onClick={onClose}>Close</Button>
            <Button onClick={() => setMode("defer")}>Defer</Button>
            <Button variant="danger" onClick={() => setMode("reject")}>Reject</Button>
            <Button onClick={() => { setContent(template?.content ?? null); setMode("edit"); }} disabled={!template}>Edit and accept</Button>
            <Button variant="primary" busy={busy} onClick={() => accept(null)}>Accept</Button>
          </>
        )
      }
    >
      {mode === "edit" && content ? (
        <DefinitionForm value={content} onChange={setContent} errors={clientErrors} showErrors />
      ) : (
        <>
          <p>{rec.reason}</p>
          <dl className="facts">
            <dt>Legal reference</dt><dd>{rec.legalReference || "—"}</dd>
            <dt>Matched for</dt><dd>{rec.matchedTargets.map((t) => t.name).join(", ")}</dd>
            <dt>Matched conditions</dt><dd>{rec.matchedConditions.length ? <ul>{rec.matchedConditions.map((c) => <li key={c}>{c}</li>)}</ul> : "No restricting conditions"}</dd>
            <dt>Existing duplicate</dt><dd>{DUPLICATE_TEXT[rec.duplicateStatus]}</dd>
            <dt>Status</dt><dd>{rec.status}{rec.deferredUntil ? ` until ${formatDate(rec.deferredUntil)}` : ""}{rec.remarks ? ` — ${rec.remarks}` : ""}</dd>
          </dl>
          {rec.duplicateStatus !== "NONE" && !decided && <Banner kind="warning">A similar definition already exists. Accepting with the same code will be refused; edit the code or reject this recommendation.</Banner>}
          <p className="muted small">This suggestion comes from configured rules matching your company details. Confirm that it applies before accepting.</p>
        </>
      )}
      {error && <Banner kind="error">{error}</Banner>}
    </Dialog>
  );
}

export function WorkflowPage() {
  return (
    <NeedsCompany>
      <Workflow />
    </NeedsCompany>
  );
}

function Workflow() {
  const { companyId } = useSession();
  const navigate = useNavigate();
  const defs = useCollection<DefinitionDoc>(`companies/${companyId}/definitions`, [orderBy("code")], companyId!);
  const yes = (b: boolean | undefined) => (b ? "Required" : "—");
  return (
    <>
      <PageHeader
        title="Workflow configuration"
        subtitle="Which stages each compliance goes through. Change a definition to change its workflow; the change takes effect after approval, for newly generated obligations."
      />
      <section className="card small">
        <strong>Rules enforced for every obligation:</strong> a Maker cannot check or approve their own submission; the Checker of a submission cannot approve it; required stages cannot be skipped;
        approval locks the submitted version; reopening needs a Company Admin and a reason; every action is recorded in the history and audit trail.
      </section>
      <PageState state={defs}>
        {(rows) => (
          <DataTable
            rows={rows}
            emptyTitle="No definitions yet."
            onRowClick={(r) => navigate(`/definitions/${r.id}`)}
            columns={[
              { key: "code", label: "Code", value: (r) => r.code },
              { key: "title", label: "Title", value: (r) => r.title },
              { key: "maker", label: "Maker", value: (r) => yes((r.current ?? r.pending)?.makerRequired) },
              { key: "checker", label: "Checker", value: (r) => yes((r.current ?? r.pending)?.checkerRequired) },
              { key: "approver", label: "Approver", value: (r) => yes((r.current ?? r.pending)?.approverRequired) },
              { key: "evidence", label: "Evidence", value: (r) => yes((r.current ?? r.pending)?.evidenceRequired) },
              { key: "status", label: "Status", value: (r) => r.status },
            ]}
          />
        )}
      </PageState>
    </>
  );
}
