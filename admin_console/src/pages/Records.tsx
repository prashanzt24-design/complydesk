/** Import and export of definitions, and the audit log viewer. */
import { ChangeEvent, useMemo, useState } from "react";
import { collection, getDocs, limit, orderBy, query, QueryConstraint, startAfter, where, DocumentSnapshot } from "firebase/firestore";
import { call } from "../lib/api";
import { db } from "../lib/firebase";
import { download, formatTimestamp, parseCsv, toCsv } from "../lib/format";
import { useCollection } from "../lib/hooks";
import { useSession } from "../lib/session";
import { NeedsCompany, PageHeader } from "../components/Layout";
import { Banner, Button, Dialog, Empty, ErrorBox, Loading, Select, TextField } from "../components/ui";
import { DEFINITION_EXPORT_COLUMNS, DefinitionDoc, exportDefinitions } from "./Definitions";
import type { Timestamp } from "firebase/firestore";

const JSON_FIELDS = new Set(["dueDateRule", "reminderRule", "applicability"]);
const BOOL_FIELDS = new Set(["evidenceRequired", "makerRequired", "checkerRequired", "approverRequired", "eventBased"]);
const LIST_FIELDS = new Set(["evidenceTypes"]);

/** Converts CSV rows (header = export column names) into definition content objects. */
export function rowsToDefinitions(table: string[][]): { rows: Record<string, unknown>[]; errors: string[] } {
  const [header, ...body] = table;
  const errors: string[] = [];
  if (!header) return { rows: [], errors: ["The file is empty"] };
  const known = new Set(DEFINITION_EXPORT_COLUMNS.map((c) => c.label));
  const unknown = header.filter((h) => h && !known.has(h.trim()));
  if (unknown.length) errors.push(`Unknown columns ignored: ${unknown.join(", ")}`);
  const rows = body.map((cells, i) => {
    const obj: Record<string, unknown> = {};
    header.forEach((h, j) => {
      const key = h.trim();
      if (!known.has(key) || key === "status" || key === "version") return;
      let v: unknown = (cells[j] ?? "").trim();
      if (typeof v === "string" && v.startsWith("'")) v = v.slice(1);
      if (JSON_FIELDS.has(key)) {
        if (!v) v = null;
        else {
          try {
            v = JSON.parse(String(v));
          } catch {
            errors.push(`Row ${i + 2}: ${key} is not valid JSON`);
            v = null;
          }
        }
      } else if (BOOL_FIELDS.has(key)) v = String(v).toLowerCase() === "true" || v === "1" || String(v).toLowerCase() === "yes";
      else if (LIST_FIELDS.has(key)) v = String(v).split(/[;,]/).map((x) => x.trim()).filter(Boolean);
      else if (v === "") v = key === "effectiveTo" || key === "department" ? null : "";
      obj[key] = v;
    });
    if (!obj.reminderRule) obj.reminderRule = { offsetsDays: [], escalationDays: [] };
    return obj;
  });
  return { rows, errors };
}

export function ImportExportPage() {
  return (
    <NeedsCompany>
      <ImportExport />
    </NeedsCompany>
  );
}

function ImportExport() {
  const { companyId } = useSession();
  const defs = useCollection<DefinitionDoc>(`companies/${companyId}/definitions`, [orderBy("code")], companyId!);
  const [parsed, setParsed] = useState<{ rows: Record<string, unknown>[]; errors: string[]; fileName: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ imported: number; failed: number; results: Array<{ row: number; code: string; ok: boolean; errors?: Record<string, string> }> } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    setResult(null);
    setError(null);
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setError("The file is larger than 2 MB. Split it into smaller files.");
      return;
    }
    const text = await file.text();
    try {
      const data = file.name.toLowerCase().endsWith(".json") ? { rows: JSON.parse(text) as Record<string, unknown>[], errors: [] } : rowsToDefinitions(parseCsv(text));
      if (!Array.isArray(data.rows)) throw new Error("JSON must be a list of definitions");
      setParsed({ ...data, fileName: file.name });
    } catch (err) {
      setError(err instanceof Error ? `Could not read the file: ${err.message}` : "Could not read the file");
    }
  };

  const runImport = async () => {
    if (!parsed) return;
    setBusy(true);
    setError(null);
    try {
      const r = await call<NonNullable<typeof result>>("importDefinitions", { companyId, rows: parsed.rows });
      setResult(r);
      setParsed(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed");
    } finally {
      setBusy(false);
    }
  };

  const template = () =>
    download("definitions-import-template.csv", toCsv([], DEFINITION_EXPORT_COLUMNS.filter((c) => c.key !== "status" && c.key !== "version").map((c) => ({ key: c.key, label: c.label }))));

  return (
    <>
      <PageHeader title="Import and export" subtitle="Bulk-load compliance definitions or export them for review. Imported definitions wait for approval like any other change." />
      <section className="card">
        <h2>Export</h2>
        <p className="muted">All definitions of this company with their current (or pending) content. CSV opens in Excel.</p>
        <Button disabled={defs.loading || defs.data.length === 0} onClick={() => exportDefinitions(defs.data, "compliance-definitions.csv")}>Export definitions (CSV)</Button>{" "}
        <Button
          disabled={defs.loading || defs.data.length === 0}
          onClick={() => download("compliance-definitions.json", JSON.stringify(defs.data.map((d) => d.current ?? d.pending ?? d.lastProposed), null, 2), "application/json")}
        >
          Export definitions (JSON)
        </Button>
      </section>
      <section className="card">
        <h2>Import</h2>
        <p className="muted">Use the same columns as the export (download the template). JSON-valued columns (dueDateRule, reminderRule, applicability) take JSON text. At most 200 rows per file.</p>
        <div className="actions">
          <Button onClick={template}>Download CSV template</Button>
          <label className="btn primary file-btn">
            Choose CSV or JSON file
            <input type="file" accept=".csv,.json,text/csv,application/json" onChange={onFile} hidden />
          </label>
        </div>
        {error && <Banner kind="error">{error}</Banner>}
        {result && (
          <Banner kind={result.failed ? "warning" : "success"} onClose={() => setResult(null)}>
            {result.imported} imported, {result.failed} not imported.
            {result.failed > 0 && (
              <ul className="small">
                {result.results.filter((r) => !r.ok).slice(0, 50).map((r) => (
                  <li key={r.row}>Row {r.row + 1} ({r.code || "no code"}): {Object.values(r.errors ?? {}).join("; ")}</li>
                ))}
              </ul>
            )}
          </Banner>
        )}
      </section>
      {parsed && (
        <Dialog
          title={`Import ${parsed.fileName}`}
          onClose={() => !busy && setParsed(null)}
          footer={
            <>
              <Button variant="text" onClick={() => setParsed(null)} disabled={busy}>Cancel</Button>
              <Button variant="primary" busy={busy} disabled={parsed.rows.length === 0 || parsed.rows.length > 200} onClick={runImport}>Import {parsed.rows.length} row(s)</Button>
            </>
          }
        >
          <p>{parsed.rows.length} row(s) found. Each row is validated by the server; rows with problems are skipped and listed afterwards.</p>
          {parsed.rows.length > 200 && <Banner kind="error">At most 200 rows can be imported at once.</Banner>}
          {parsed.errors.length > 0 && <Banner kind="warning"><ul className="small">{parsed.errors.slice(0, 20).map((e) => <li key={e}>{e}</li>)}</ul></Banner>}
          <ul className="small">
            {parsed.rows.slice(0, 10).map((r, i) => <li key={i}>{String(r.code ?? "—")} — {String(r.title ?? "")}</li>)}
            {parsed.rows.length > 10 && <li>…</li>}
          </ul>
        </Dialog>
      )}
    </>
  );
}

interface AuditEntry {
  actorEmail: string;
  action: string;
  recordType: string;
  recordId: string;
  companyId: string | null;
  establishmentId: string | null;
  previous: unknown;
  next: unknown;
  reason: string | null;
  at?: Timestamp;
}

const PAGE = 50;
const RECORD_TYPES = ["company", "establishment", "member", "user", "definition", "recommendation", "obligation", "evidence", "config", "statutoryReference", "complianceTemplate", "system"];

export function AuditPage() {
  const { companyId, isSuperAdmin } = useSession();
  const [scope, setScope] = useState<"company" | "platform">(companyId ? "company" : "platform");
  const [recordType, setRecordType] = useState("");
  const [recordId, setRecordId] = useState("");
  const [entries, setEntries] = useState<Array<AuditEntry & { id: string }>>([]);
  const [cursor, setCursor] = useState<DocumentSnapshot | null>(null);
  const [state, setState] = useState<{ loading: boolean; error: string | null; done: boolean; loaded: boolean }>({ loading: false, error: null, done: false, loaded: false });
  const [selected, setSelected] = useState<(AuditEntry & { id: string }) | null>(null);

  const constraints = useMemo(() => {
    const c: QueryConstraint[] = [];
    if (scope === "company" && companyId) c.push(where("companyId", "==", companyId));
    if (recordType) c.push(where("recordType", "==", recordType));
    if (recordId.trim()) c.push(where("recordId", "==", recordId.trim()));
    c.push(orderBy("at", "desc"));
    return c;
  }, [scope, companyId, recordType, recordId]);

  const load = async (more: boolean) => {
    if (scope === "platform" && !isSuperAdmin) return;
    if (scope === "company" && !companyId) return;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const q = query(collection(db, "auditLogs"), ...constraints, ...(more && cursor ? [startAfter(cursor)] : []), limit(PAGE));
      const snap = await getDocs(q);
      const page = snap.docs.map((d) => ({ id: d.id, ...(d.data() as AuditEntry) }));
      setEntries((prev) => (more ? [...prev, ...page] : page));
      setCursor(snap.docs[snap.docs.length - 1] ?? null);
      setState({ loading: false, error: null, done: snap.docs.length < PAGE, loaded: true });
    } catch (e) {
      const code = (e as { code?: string }).code;
      setState({
        loading: false,
        error: code === "failed-precondition" ? "This filter needs a database index that has not been deployed (see FIREBASE_SETUP.md)." : code === "permission-denied" ? "You do not have permission to view this audit log." : "Could not load the audit log.",
        done: true,
        loaded: true,
      });
    }
  };

  const exportCsv = () =>
    download(
      "audit-log.csv",
      toCsv(
        entries.map((e) => ({ ...e, when: e.at?.toDate().toISOString() ?? "", previous: e.previous, next: e.next })),
        [
          { key: "when", label: "Timestamp" },
          { key: "actorEmail", label: "User" },
          { key: "action", label: "Action" },
          { key: "recordType", label: "Record type" },
          { key: "recordId", label: "Record ID" },
          { key: "companyId", label: "Company ID" },
          { key: "establishmentId", label: "Establishment ID" },
          { key: "previous", label: "Previous value" },
          { key: "next", label: "New value" },
          { key: "reason", label: "Reason" },
        ],
      ),
    );

  return (
    <>
      <PageHeader title="Audit log" subtitle="Append-only record of every administrative change and workflow action. Entries cannot be edited or deleted." actions={<Button disabled={entries.length === 0} onClick={exportCsv}>Export loaded entries (CSV)</Button>} />
      <div className="filters">
        {isSuperAdmin && (
          <Select label="Scope" value={scope} onChange={(v) => setScope((v || "company") as "company" | "platform")} placeholder="Selected company" options={[{ value: "company", label: "Selected company" }, { value: "platform", label: "Whole platform" }]} />
        )}
        <Select label="Record type" value={recordType} onChange={setRecordType} placeholder="All" options={RECORD_TYPES.map((t) => ({ value: t, label: t }))} />
        <TextField label="Record ID" value={recordId} onChange={setRecordId} />
        <div className="field"><label>&nbsp;</label><Button variant="primary" busy={state.loading} onClick={() => load(false)}>Search</Button></div>
      </div>
      {scope === "company" && !companyId && <Empty title="Select a company in the sidebar, or switch to the whole platform." />}
      {state.error && <ErrorBox message={state.error} onRetry={() => load(false)} />}
      {!state.loaded && !state.loading && <Empty title="Choose filters and select Search." />}
      {state.loading && entries.length === 0 && <Loading />}
      {state.loaded && !state.error && entries.length === 0 && <Empty title="No audit entries match." />}
      {entries.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>When</th><th>User</th><th>Action</th><th>Record</th><th>Reason</th></tr></thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="clickable" tabIndex={0} onClick={() => setSelected(e)} onKeyDown={(k) => k.key === "Enter" && setSelected(e)}>
                  <td>{formatTimestamp(e.at)}</td>
                  <td>{e.actorEmail}</td>
                  <td>{e.action}</td>
                  <td className="small">{e.recordType} · {e.recordId}</td>
                  <td className="small">{e.reason ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!state.done && <div className="pager"><Button busy={state.loading} onClick={() => load(true)}>Load more</Button></div>}
        </div>
      )}
      {selected && (
        <Dialog title={selected.action} onClose={() => setSelected(null)} footer={<Button onClick={() => setSelected(null)}>Close</Button>}>
          <dl className="facts">
            <dt>When</dt><dd>{formatTimestamp(selected.at)}</dd>
            <dt>User</dt><dd>{selected.actorEmail}</dd>
            <dt>Record</dt><dd>{selected.recordType} · {selected.recordId}</dd>
            <dt>Company / establishment</dt><dd>{selected.companyId ?? "—"} / {selected.establishmentId ?? "—"}</dd>
            <dt>Reason</dt><dd>{selected.reason ?? "—"}</dd>
          </dl>
          <div className="grid2">
            <div><h3>Previous value</h3><pre className="json">{JSON.stringify(selected.previous, null, 2)}</pre></div>
            <div><h3>New value</h3><pre className="json">{JSON.stringify(selected.next, null, 2)}</pre></div>
          </div>
        </Dialog>
      )}
    </>
  );
}
