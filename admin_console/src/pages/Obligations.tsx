/** Obligations: filter, assign, record events, view history and evidence, cancel or reopen. */
import { useMemo, useState } from "react";
import { orderBy, where } from "firebase/firestore";
import { getBlob, ref } from "firebase/storage";
import type { ObligationStatus } from "@domain/types";
import { call, requestId } from "../lib/api";
import { download, formatDate, formatTimestamp, toCsv } from "../lib/format";
import { storage } from "../lib/firebase";
import { useCollection, WithId } from "../lib/hooks";
import { useLookups } from "../lib/lookups";
import { useSession } from "../lib/session";
import { DataTable } from "../components/DataTable";
import { NeedsCompany, PageHeader } from "../components/Layout";
import { Banner, Button, Chip, ConfirmDialog, Dialog, PageState, Select, TextArea, TextField } from "../components/ui";
import type { DefinitionDoc } from "./Definitions";
import type { Member } from "./Users";
import type { Timestamp } from "firebase/firestore";

export interface Obligation {
  code: string;
  title: string;
  definitionId: string;
  definitionVersion: number;
  complianceType: string;
  criticality: string;
  department: string | null;
  establishmentId: string | null;
  establishmentName: string | null;
  periodKey: string;
  period: { start: string; end: string };
  dueDate: string;
  status: ObligationStatus;
  overdue: boolean;
  makerId: string | null;
  checkerId: string | null;
  approverId: string | null;
  makerName: string | null;
  checkerName: string | null;
  approverName: string | null;
  evidenceCount: number;
  locked: boolean;
  lastRemarks: string | null;
  legalReference: string;
  eventReference?: string;
  draft: { completedOn: string | null; referenceNumber: string; details: string } | null;
}

const FINAL: ObligationStatus[] = ["APPROVED", "COMPLETED", "REJECTED", "CANCELLED"];

export function ObligationStatusChip({ status, overdue }: { status: string; overdue?: boolean }) {
  const { label, color } = useLookups();
  return (
    <span className="chips">
      <Chip label={label("obligationStatuses", status)} color={color("obligationStatuses", status)} />
      {overdue && status !== "OVERDUE" && <Chip label="Late" color="#B3261E" />}
    </span>
  );
}

export function ObligationsPage() {
  return (
    <NeedsCompany>
      <Obligations />
    </NeedsCompany>
  );
}

function Obligations() {
  const { companyId } = useSession();
  const { label, options } = useLookups();
  const [from, setFrom] = useState(() => new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date(Date.now() + 120 * 86_400_000).toISOString().slice(0, 10));
  const obligations = useCollection<Obligation>(`companies/${companyId}/obligations`, [where("dueDate", ">=", from), where("dueDate", "<=", to), orderBy("dueDate")], `${companyId}-${from}-${to}`);
  const establishments = useCollection<{ name: string }>(`companies/${companyId}/establishments`, [orderBy("name")], companyId!);
  const members = useCollection<Member>(`companies/${companyId}/members`, [where("active", "==", true)], companyId!);
  const [status, setStatus] = useState("");
  const [est, setEst] = useState("");
  const [criticality, setCriticality] = useState("");
  const [unassigned, setUnassigned] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [assigning, setAssigning] = useState(false);
  const [eventDialog, setEventDialog] = useState(false);
  const [open, setOpen] = useState<WithId<Obligation> | null>(null);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const rows = useMemo(
    () =>
      obligations.data.filter(
        (o) =>
          (!status || o.status === status || (status === "LATE" && o.overdue)) &&
          (!est || (est === "COMPANY" ? o.establishmentId === null : o.establishmentId === est)) &&
          (!criticality || o.criticality === criticality) &&
          (!unassigned || !o.makerId),
      ),
    [obligations.data, status, est, criticality, unassigned],
  );
  const toggle = (id: string) => setSelectedIds((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const exportCsv = () =>
    download(
      "obligations.csv",
      toCsv(
        rows.map((o) => ({ ...o, establishment: o.establishmentName ?? "Company", criticalityLabel: label("criticalities", o.criticality), statusLabel: label("obligationStatuses", o.status) })),
        [
          { key: "code", label: "Code" },
          { key: "title", label: "Title" },
          { key: "establishment", label: "Establishment" },
          { key: "periodKey", label: "Period" },
          { key: "dueDate", label: "Due date" },
          { key: "statusLabel", label: "Status" },
          { key: "overdue", label: "Late" },
          { key: "criticalityLabel", label: "Criticality" },
          { key: "makerName", label: "Maker" },
          { key: "checkerName", label: "Checker" },
          { key: "approverName", label: "Approver" },
          { key: "evidenceCount", label: "Evidence files" },
          { key: "legalReference", label: "Legal reference" },
        ],
      ),
    );

  return (
    <>
      <PageHeader
        title="Obligations"
        subtitle="Compliance instances generated from approved definitions. Status changes happen through the workflow in the app."
        actions={
          <>
            <Button onClick={exportCsv} disabled={rows.length === 0}>Export CSV</Button>
            <Button onClick={() => setEventDialog(true)}>Record event</Button>
            <Button variant="primary" disabled={selectedIds.length === 0} onClick={() => setAssigning(true)}>Assign {selectedIds.length ? `(${selectedIds.length})` : ""}</Button>
          </>
        }
      />
      {message && <Banner kind={message.kind} onClose={() => setMessage(null)}>{message.text}</Banner>}
      <div className="filters">
        <TextField label="Due from" type="date" value={from} onChange={setFrom} />
        <TextField label="Due to" type="date" value={to} onChange={setTo} />
        <Select label="Status" value={status} onChange={setStatus} placeholder="All" options={[...options("obligationStatuses").map((s) => ({ value: s.code, label: s.label })), { value: "LATE", label: "Late (past due, not closed)" }]} />
        <Select label="Establishment" value={est} onChange={setEst} placeholder="All" options={[{ value: "COMPANY", label: "Company level" }, ...establishments.data.map((e) => ({ value: e.id, label: e.name }))]} />
        <Select label="Criticality" value={criticality} onChange={setCriticality} placeholder="All" options={options("criticalities").map((c) => ({ value: c.code, label: c.label }))} />
        <Select label="Assignment" value={unassigned} onChange={setUnassigned} placeholder="All" options={[{ value: "1", label: "No Maker assigned" }]} />
      </div>
      <PageState state={obligations}>
        {() => (
          <DataTable
            rows={rows}
            emptyTitle="No obligations due in this range. Generate obligations from the Applicability page."
            onRowClick={(r) => setOpen(r)}
            initialSort={{ key: "due", dir: "asc" }}
            columns={[
              {
                key: "select",
                label: "",
                sortable: false,
                value: () => "",
                render: (r) => <input type="checkbox" aria-label={`Select ${r.code} ${r.periodKey}`} checked={selectedIds.includes(r.id)} disabled={FINAL.includes(r.status)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(r.id)} />,
              },
              { key: "code", label: "Code", value: (r) => r.code },
              { key: "title", label: "Title", value: (r) => r.title },
              { key: "est", label: "Establishment", value: (r) => r.establishmentName ?? "Company" },
              { key: "period", label: "Period", value: (r) => r.period?.start, render: (r) => (r.eventReference ? `Event ${r.eventReference}` : `${formatDate(r.period.start)} – ${formatDate(r.period.end)}`) },
              { key: "due", label: "Due", value: (r) => r.dueDate, render: (r) => formatDate(r.dueDate) },
              { key: "criticality", label: "Criticality", value: (r) => label("criticalities", r.criticality) },
              { key: "maker", label: "Maker", value: (r) => r.makerName ?? "Unassigned" },
              { key: "status", label: "Status", value: (r) => r.status, render: (r) => <ObligationStatusChip status={r.status} overdue={r.overdue} /> },
            ]}
          />
        )}
      </PageState>
      {assigning && (
        <AssignDialog
          companyId={companyId!}
          ids={selectedIds}
          members={members.data}
          onClose={() => setAssigning(false)}
          onDone={(text, ok) => {
            setAssigning(false);
            setMessage({ kind: ok ? "success" : "error", text });
            if (ok) setSelectedIds([]);
          }}
        />
      )}
      {eventDialog && <EventDialog companyId={companyId!} establishments={establishments.data} onClose={() => setEventDialog(false)} onDone={(t) => { setEventDialog(false); setMessage({ kind: "success", text: t }); }} />}
      {open && <ObligationDialog companyId={companyId!} obligation={obligations.data.find((o) => o.id === open.id) ?? open} onClose={() => setOpen(null)} onMessage={setMessage} />}
    </>
  );
}

function AssignDialog({ companyId, ids, members, onClose, onDone }: { companyId: string; ids: string[]; members: WithId<Member>[]; onClose: () => void; onDone: (text: string, ok: boolean) => void }) {
  const [makerId, setMakerId] = useState("");
  const [checkerId, setCheckerId] = useState("");
  const [approverId, setApproverId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opt = (role: string) => members.filter((m) => m.roles.includes(role as never)).map((m) => ({ value: m.uid, label: m.displayName || m.email }));
  const clash = (makerId && (makerId === checkerId || makerId === approverId)) || (checkerId && checkerId === approverId);
  return (
    <Dialog
      title={`Assign ${ids.length} obligation${ids.length === 1 ? "" : "s"}`}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button variant="text" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!!clash}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const r = await call<{ assigned: number; failed: number; results: Array<{ ok: boolean; error?: string }> }>("assignObligation", {
                  companyId,
                  obligationIds: ids,
                  makerId: makerId || null,
                  checkerId: checkerId || null,
                  approverId: approverId || null,
                });
                const firstError = r.results.find((x) => !x.ok)?.error;
                onDone(r.failed ? `${r.assigned} assigned, ${r.failed} not assigned: ${firstError}` : `${r.assigned} obligation(s) assigned.`, r.failed === 0);
              } catch (e) {
                setError(e instanceof Error ? e.message : "Could not assign");
                setBusy(false);
              }
            }}
          >
            Assign
          </Button>
        </>
      }
    >
      <p className="muted small">Only people with the role and access to each obligation's establishment can be chosen. Leave a stage empty if it is not required.</p>
      <Select label="Maker" value={makerId} onChange={setMakerId} options={opt("MAKER")} placeholder="Not assigned" />
      <Select label="Checker" value={checkerId} onChange={setCheckerId} options={opt("CHECKER")} placeholder="Not assigned" />
      <Select label="Approver" value={approverId} onChange={setApproverId} options={opt("APPROVER")} placeholder="Not assigned" />
      {clash && <Banner kind="error">Maker, Checker and Approver must be different people.</Banner>}
      {error && <Banner kind="error">{error}</Banner>}
    </Dialog>
  );
}

function EventDialog({ companyId, establishments, onClose, onDone }: { companyId: string; establishments: Array<WithId<{ name: string }>>; onClose: () => void; onDone: (t: string) => void }) {
  const defs = useCollection<DefinitionDoc>(`companies/${companyId}/definitions`, [where("eventBased", "==", true)], `${companyId}-events`);
  const [definitionId, setDefinitionId] = useState("");
  const [establishmentId, setEstablishmentId] = useState("");
  const [eventDate, setEventDate] = useState(new Date().toISOString().slice(0, 10));
  const [eventReference, setEventReference] = useState("");
  const [eventDescription, setEventDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const def = defs.data.find((d) => d.id === definitionId);
  const companyScope = def?.scope === "COMPANY";
  return (
    <Dialog
      title="Record an event"
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button variant="text" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!definitionId || !eventDate || !eventReference.trim() || (!companyScope && !establishmentId)}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const r = await call<{ dueDate: string }>("createEventObligation", { companyId, definitionId, establishmentId: companyScope ? null : establishmentId, eventDate, eventReference, eventDescription });
                onDone(`Obligation created, due ${formatDate(r.dueDate)}.`);
              } catch (e) {
                setError(e instanceof Error ? e.message : "Could not record the event");
                setBusy(false);
              }
            }}
          >
            Create obligation
          </Button>
        </>
      }
    >
      <Select label="Event-based compliance" value={definitionId} onChange={setDefinitionId} required options={defs.data.filter((d) => d.status === "ACTIVE").map((d) => ({ value: d.id, label: `${d.code} — ${d.title}` }))} placeholder={defs.loading ? "Loading…" : defs.data.length ? "Select…" : "No active event-based definitions"} />
      {!companyScope && <Select label="Establishment" value={establishmentId} onChange={setEstablishmentId} required options={establishments.map((e) => ({ value: e.id, label: e.name }))} />}
      <div className="grid2">
        <TextField label="Event date" type="date" value={eventDate} onChange={setEventDate} required />
        <TextField label="Event reference" value={eventReference} onChange={setEventReference} required hint="e.g. incident or notice number" />
      </div>
      <TextArea label="Description" value={eventDescription} onChange={setEventDescription} />
      {error && <Banner kind="error">{error}</Banner>}
    </Dialog>
  );
}

interface HistoryEntry {
  action: string;
  fromStatus: string | null;
  toStatus: string;
  remarks: string | null;
  actorName: string;
  at?: Timestamp;
}

interface Evidence {
  fileName: string;
  storagePath: string;
  status: string;
  version: number;
  sizeBytes: number;
  uploaderName: string;
  uploadedAt?: Timestamp;
  description: string;
  submissionVersion: number | null;
}

function ObligationDialog({ companyId, obligation: o, onClose, onMessage }: { companyId: string; obligation: WithId<Obligation>; onClose: () => void; onMessage: (m: { kind: "success" | "error"; text: string }) => void }) {
  const { isCompanyAdmin, hasRole } = useSession();
  const base = `companies/${companyId}/obligations/${o.id}`;
  const history = useCollection<HistoryEntry>(`${base}/history`, [orderBy("at", "desc")], o.id);
  const evidence = useCollection<Evidence>(`${base}/evidence`, [orderBy("createdAt", "desc")], o.id);
  const [action, setAction] = useState<"CANCEL" | "REOPEN" | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const canCancel = !FINAL.includes(o.status) && (isCompanyAdmin || hasRole("COMPLIANCE_MANAGER"));
  const canReopen = FINAL.includes(o.status) && isCompanyAdmin;

  const fetchFile = async (e: WithId<Evidence>) => {
    setDownloading(e.id);
    try {
      const blob = await getBlob(ref(storage, e.storagePath));
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = e.fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      onMessage({ kind: "error", text: "The file could not be downloaded. You may not have access to this establishment." });
    } finally {
      setDownloading(null);
    }
  };

  return (
    <Dialog
      title={`${o.code} — ${o.title}`}
      onClose={onClose}
      footer={
        <>
          {canCancel && <Button variant="danger" onClick={() => setAction("CANCEL")}>Cancel obligation</Button>}
          {canReopen && <Button onClick={() => setAction("REOPEN")}>Reopen</Button>}
          <Button onClick={onClose}>Close</Button>
        </>
      }
    >
      <dl className="facts">
        <dt>Status</dt><dd><ObligationStatusChip status={o.status} overdue={o.overdue} />{o.locked ? " (locked)" : ""}</dd>
        <dt>Establishment</dt><dd>{o.establishmentName ?? "Company level"}</dd>
        <dt>Period</dt><dd>{o.eventReference ? `Event ${o.eventReference}` : `${formatDate(o.period.start)} – ${formatDate(o.period.end)}`}</dd>
        <dt>Due</dt><dd>{formatDate(o.dueDate)}</dd>
        <dt>Definition</dt><dd>v{o.definitionVersion} · {o.legalReference || "—"}</dd>
        <dt>Maker / Checker / Approver</dt><dd>{[o.makerName, o.checkerName, o.approverName].map((x) => x ?? "—").join(" / ")}</dd>
        <dt>Completion</dt><dd>{o.draft ? `${o.draft.completedOn ? formatDate(o.draft.completedOn) : "—"} · ${o.draft.referenceNumber || "—"} · ${o.draft.details || "—"}` : "Not started"}</dd>
        <dt>Last remarks</dt><dd>{o.lastRemarks ?? "—"}</dd>
      </dl>
      <h3>Evidence</h3>
      <PageState state={evidence} empty={{ when: (d) => d.filter((e) => e.status !== "PENDING_UPLOAD" && e.status !== "FAILED").length === 0, title: "No evidence uploaded" }}>
        {(rows) => (
          <table>
            <thead><tr><th>File</th><th>Version</th><th>Status</th><th>Uploaded</th><th /></tr></thead>
            <tbody>
              {rows.filter((e) => e.status !== "PENDING_UPLOAD" && e.status !== "FAILED").map((e) => (
                <tr key={e.id}>
                  <td>{e.fileName} <small className="muted">({Math.ceil(e.sizeBytes / 1024)} KB)</small></td>
                  <td>v{e.version}</td>
                  <td>{e.status.toLowerCase()}{e.submissionVersion ? ` · submission ${e.submissionVersion}` : ""}</td>
                  <td>{e.uploaderName} · {formatTimestamp(e.uploadedAt)}</td>
                  <td><Button variant="text" busy={downloading === e.id} onClick={() => fetchFile(e)}>Download</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </PageState>
      <h3>Workflow history</h3>
      <PageState state={history} empty={{ when: (d) => d.length === 0, title: "No history" }}>
        {(rows) => (
          <ol className="timeline">
            {rows.map((h) => (
              <li key={h.id}>
                <strong>{h.action.replace(/_/g, " ").toLowerCase()}</strong> {h.fromStatus && h.fromStatus !== h.toStatus ? `(${h.fromStatus} → ${h.toStatus})` : ""} — {h.actorName} · {formatTimestamp(h.at)}
                {h.remarks && <div className="muted small">{h.remarks}</div>}
              </li>
            ))}
          </ol>
        )}
      </PageState>
      {action && (
        <ConfirmDialog
          title={action === "CANCEL" ? "Cancel obligation" : "Reopen obligation"}
          message={action === "CANCEL" ? "The obligation is closed without completion. It can be reopened later by a Company Admin." : "The approved or closed version is unlocked and returned to the Maker. Its earlier submissions stay in the history."}
          confirmLabel={action === "CANCEL" ? "Cancel obligation" : "Reopen"}
          danger={action === "CANCEL"}
          reasonLabel="Reason"
          onConfirm={async (remarks) => {
            await call("transitionObligation", { companyId, obligationId: o.id, action, remarks, expectedStatus: o.status, clientRequestId: requestId() });
            onMessage({ kind: "success", text: action === "CANCEL" ? "Obligation cancelled." : "Obligation reopened." });
          }}
          onClose={() => setAction(null)}
        />
      )}
    </Dialog>
  );
}
