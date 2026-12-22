/** Company Management: companies (Super Admin), company profile and establishments. */
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { orderBy } from "firebase/firestore";
import { call } from "../lib/api";
import { useCollection, useDocument, WithId } from "../lib/hooks";
import { useLookups } from "../lib/lookups";
import { useSession } from "../lib/session";
import { DataTable } from "../components/DataTable";
import { PageHeader } from "../components/Layout";
import { Banner, Button, CheckboxGroup, Chip, ConfirmDialog, Dialog, ErrorBox, Loading, PageState, Select, TextField } from "../components/ui";

interface Company {
  name: string;
  legalName?: string;
  companyType: string;
  industry: string;
  state: string;
  address?: string;
  cin?: string;
  pan?: string;
  gstin?: string;
  employeeCount: number;
  contractWorkerCount: number;
  registrations: string[];
  businessActivities: string[];
  status: string;
  settings?: { dueWindowDays?: number | null; allowDefinitionSelfApproval?: boolean };
}

interface Establishment {
  name: string;
  code: string;
  establishmentType: string;
  industry: string | null;
  state: string;
  city: string;
  address: string;
  employeeCount: number;
  contractWorkerCount: number;
  registrations: string[];
  businessActivities: string[];
  departments: string[];
  status: string;
}

const toOptions = (items: Array<{ code: string; label: string }>) => items.map((i) => ({ value: i.code, label: i.label }));
const int = (v: string) => (v === "" ? 0 : Math.max(0, Math.floor(Number(v)) || 0));

export function CompaniesPage() {
  const { isSuperAdmin, companyId, setCompanyId, account } = useSession();
  const navigate = useNavigate();
  const companies = useCollection<Company>(isSuperAdmin ? "companies" : null, [orderBy("name")], "companies");
  const { label } = useLookups();
  const [creating, setCreating] = useState(false);

  if (!isSuperAdmin) {
    return (
      <>
        {/* Owners on a plan with several companies can add their own. */}
        {account && (account.plan === "FULL" || account.companyIds.length > 1) && <div className="form-actions"><Button onClick={() => setCreating(true)}>Add another company</Button></div>}
        {companyId ? <CompanyDetail id={companyId} /> : <div className="state empty">Select a company in the sidebar.</div>}
        {creating && <CompanyForm onClose={() => setCreating(false)} onSaved={(id) => { setCreating(false); setCompanyId(id); }} />}
      </>
    );
  }
  return (
    <>
      <PageHeader title="Company management" subtitle="Companies on the platform. Select a row to manage its profile and establishments." actions={<Button variant="primary" onClick={() => setCreating(true)}>New company</Button>} />
      <PageState state={companies}>
        {(rows) => (
          <DataTable
            rows={rows}
            emptyTitle="No companies yet. Create the first one."
            onRowClick={(r) => {
              setCompanyId(r.id);
              navigate(`/companies/${r.id}`);
            }}
            columns={[
              { key: "name", label: "Name", value: (r) => r.name },
              { key: "type", label: "Type", value: (r) => label("companyTypes", r.companyType) },
              { key: "industry", label: "Industry", value: (r) => label("industries", r.industry) },
              { key: "state", label: "State", value: (r) => label("states", r.state) },
              { key: "employees", label: "Employees", value: (r) => r.employeeCount },
              { key: "status", label: "Status", value: (r) => r.status, render: (r) => <Chip label={r.status === "ACTIVE" ? "Active" : "Inactive"} color={r.status === "ACTIVE" ? "#2E7D32" : "#455A64"} /> },
            ]}
          />
        )}
      </PageState>
      {creating && (
        <CompanyForm
          onClose={() => setCreating(false)}
          onSaved={(id) => {
            setCreating(false);
            setCompanyId(id);
            navigate(`/companies/${id}`);
          }}
        />
      )}
    </>
  );
}

export function CompanyRoute() {
  const { id } = useParams();
  return id ? <CompanyDetail id={id} /> : null;
}

function CompanyForm({ initial, id, onClose, onSaved }: { initial?: WithId<Company>; id?: string; onClose: () => void; onSaved: (id: string) => void }) {
  const { options } = useLookups();
  const { isSuperAdmin } = useSession();
  const [f, setF] = useState({
    name: initial?.name ?? "",
    legalName: initial?.legalName ?? "",
    companyType: initial?.companyType ?? "",
    industry: initial?.industry ?? "",
    state: initial?.state ?? "",
    address: initial?.address ?? "",
    cin: initial?.cin ?? "",
    pan: initial?.pan ?? "",
    gstin: initial?.gstin ?? "",
    employeeCount: String(initial?.employeeCount ?? 0),
    contractWorkerCount: String(initial?.contractWorkerCount ?? 0),
    registrations: initial?.registrations ?? [],
    businessActivities: initial?.businessActivities ?? [],
    dueWindowDays: initial?.settings?.dueWindowDays == null ? "" : String(initial.settings.dueWindowDays),
    allowDefinitionSelfApproval: initial?.settings?.allowDefinitionSelfApproval === true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: unknown) => setF((s) => ({ ...s, [k]: v }));
  const missing = !f.name.trim() || !f.companyType || !f.industry || !f.state;

  const save = async () => {
    setBusy(true);
    setError(null);
    const profile = {
      name: f.name,
      legalName: f.legalName,
      companyType: f.companyType,
      industry: f.industry,
      state: f.state,
      address: f.address,
      cin: f.cin,
      pan: f.pan,
      gstin: f.gstin,
      employeeCount: int(f.employeeCount),
      contractWorkerCount: int(f.contractWorkerCount),
      registrations: f.registrations,
      businessActivities: f.businessActivities,
    };
    try {
      if (id) {
        await call("updateCompany", {
          companyId: id,
          ...profile,
          settings: { dueWindowDays: f.dueWindowDays === "" ? null : int(f.dueWindowDays), allowDefinitionSelfApproval: f.allowDefinitionSelfApproval },
        });
        onSaved(id);
      } else {
        const r = await call<{ companyId: string }>("createCompany", profile);
        onSaved(r.companyId);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={id ? "Edit company" : "New company"}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button variant="text" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" busy={busy} disabled={missing} onClick={save}>Save</Button>
        </>
      }
    >
      <div className="grid2">
        <TextField label="Name" value={f.name} onChange={set("name")} required />
        <TextField label="Legal name" value={f.legalName} onChange={set("legalName")} />
        <Select label="Company type" value={f.companyType} onChange={set("companyType")} options={toOptions(options("companyTypes"))} required />
        <Select label="Industry" value={f.industry} onChange={set("industry")} options={toOptions(options("industries"))} required />
        <Select label="State (registered office)" value={f.state} onChange={set("state")} options={toOptions(options("states"))} required />
        <TextField label="Address" value={f.address} onChange={set("address")} />
        <TextField label="CIN" value={f.cin} onChange={set("cin")} />
        <TextField label="PAN" value={f.pan} onChange={set("pan")} />
        <TextField label="GSTIN" value={f.gstin} onChange={set("gstin")} />
        <TextField label="Employees (whole company)" type="number" value={f.employeeCount} onChange={set("employeeCount")} required />
        <TextField label="Contract workers (whole company)" type="number" value={f.contractWorkerCount} onChange={set("contractWorkerCount")} required />
      </div>
      <CheckboxGroup label="Registrations held" value={f.registrations} onChange={set("registrations")} options={toOptions(options("registrationTypes"))} />
      <CheckboxGroup label="Business activities" value={f.businessActivities} onChange={set("businessActivities")} options={toOptions(options("businessActivities"))} />
      {id && (
        <div className="grid2">
          <TextField label="Due window (days before due date)" type="number" value={f.dueWindowDays} onChange={set("dueWindowDays")} hint="Leave empty to use the platform default." />
          <label className="check toggle">
            <input type="checkbox" checked={f.allowDefinitionSelfApproval} onChange={(e) => set("allowDefinitionSelfApproval")(e.target.checked)} />
            <span>
              Allow the proposer to approve their own definition changes
              <small className="hint"> — only takes effect if the platform setting also allows it{isSuperAdmin ? "" : " (Super Admin setting)"}.</small>
            </span>
          </label>
        </div>
      )}
      {error && <Banner kind="error">{error}</Banner>}
    </Dialog>
  );
}

function CompanyDetail({ id }: { id: string }) {
  const { isSuperAdmin } = useSession();
  const company = useDocument<Company>(`companies/${id}`);
  const establishments = useCollection<Establishment>(`companies/${id}/establishments`, [orderBy("name")], id);
  const { label } = useLookups();
  const [editing, setEditing] = useState(false);
  const [estForm, setEstForm] = useState<WithId<Establishment> | "new" | null>(null);
  const [statusDialog, setStatusDialog] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  if (company.loading) return <Loading />;
  if (company.error) return <ErrorBox message={company.error} />;
  const c = company.data;
  if (!c) return <ErrorBox message="This company was not found." />;
  const active = c.status === "ACTIVE";

  return (
    <>
      <PageHeader
        title={c.name}
        subtitle={`${label("companyTypes", c.companyType)} · ${label("industries", c.industry)} · ${label("states", c.state)}`}
        actions={
          <>
            <Button onClick={() => setEditing(true)}>Edit profile</Button>
            {isSuperAdmin && (
              <Button variant={active ? "danger" : "primary"} onClick={() => setStatusDialog(true)}>
                {active ? "Deactivate company" : "Activate company"}
              </Button>
            )}
          </>
        }
      />
      {notice && <Banner kind="success" onClose={() => setNotice(null)}>{notice}</Banner>}
      {!active && <Banner kind="warning">This company is inactive. Its members cannot use ComplyDesk until it is activated.</Banner>}
      <section className="card">
        <dl className="facts">
          <dt>Employees</dt><dd>{c.employeeCount}</dd>
          <dt>Contract workers</dt><dd>{c.contractWorkerCount}</dd>
          <dt>Registrations</dt><dd>{c.registrations?.map((r) => label("registrationTypes", r)).join(", ") || "—"}</dd>
          <dt>Business activities</dt><dd>{c.businessActivities?.map((r) => label("businessActivities", r)).join(", ") || "—"}</dd>
          <dt>CIN / PAN / GSTIN</dt><dd>{[c.cin, c.pan, c.gstin].map((x) => x || "—").join(" / ")}</dd>
          <dt>Due window</dt><dd>{c.settings?.dueWindowDays == null ? "Platform default" : `${c.settings.dueWindowDays} days`}</dd>
        </dl>
      </section>

      <PageHeader title="Establishments" subtitle="Factories, offices, sites and branches. Applicability is evaluated per establishment." actions={<Button variant="primary" onClick={() => setEstForm("new")}>New establishment</Button>} />
      <PageState state={establishments}>
        {(rows) => (
          <DataTable
            rows={rows}
            emptyTitle="No establishments yet."
            onRowClick={(r) => setEstForm(r)}
            columns={[
              { key: "code", label: "Code", value: (r) => r.code },
              { key: "name", label: "Name", value: (r) => r.name },
              { key: "type", label: "Type", value: (r) => label("establishmentTypes", r.establishmentType) },
              { key: "state", label: "State", value: (r) => label("states", r.state) },
              { key: "city", label: "City", value: (r) => r.city },
              { key: "employees", label: "Employees", value: (r) => r.employeeCount },
              { key: "status", label: "Status", value: (r) => r.status, render: (r) => <Chip label={r.status === "ACTIVE" ? "Active" : "Inactive"} color={r.status === "ACTIVE" ? "#2E7D32" : "#455A64"} /> },
            ]}
          />
        )}
      </PageState>

      {editing && <CompanyForm id={id} initial={c} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); setNotice("Company profile saved."); }} />}
      {estForm && <EstablishmentForm companyId={id} initial={estForm === "new" ? undefined : estForm} onClose={() => setEstForm(null)} onSaved={() => { setEstForm(null); setNotice("Establishment saved."); }} />}
      {statusDialog && (
        <ConfirmDialog
          title={active ? "Deactivate company" : "Activate company"}
          message={active ? "All members of this company will immediately lose access. Records are kept." : "Members will regain access to this company."}
          confirmLabel={active ? "Deactivate" : "Activate"}
          danger={active}
          reasonLabel="Reason"
          onConfirm={async (reason) => {
            await call("setCompanyStatus", { companyId: id, status: active ? "INACTIVE" : "ACTIVE", reason });
            setNotice(active ? "Company deactivated." : "Company activated.");
          }}
          onClose={() => setStatusDialog(false)}
        />
      )}
    </>
  );
}

function EstablishmentForm({ companyId, initial, onClose, onSaved }: { companyId: string; initial?: WithId<Establishment>; onClose: () => void; onSaved: () => void }) {
  const { options } = useLookups();
  const [f, setF] = useState({
    name: initial?.name ?? "",
    code: initial?.code ?? "",
    establishmentType: initial?.establishmentType ?? "",
    industry: initial?.industry ?? "",
    state: initial?.state ?? "",
    city: initial?.city ?? "",
    address: initial?.address ?? "",
    employeeCount: String(initial?.employeeCount ?? 0),
    contractWorkerCount: String(initial?.contractWorkerCount ?? 0),
    registrations: initial?.registrations ?? [],
    businessActivities: initial?.businessActivities ?? [],
    departments: initial?.departments ?? [],
    status: initial?.status ?? "ACTIVE",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: unknown) => setF((s) => ({ ...s, [k]: v }));
  const missing = !f.name.trim() || !f.code.trim() || !f.establishmentType || !f.state;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await call("upsertEstablishment", {
        companyId,
        establishmentId: initial?.id,
        ...f,
        industry: f.industry || null,
        employeeCount: int(f.employeeCount),
        contractWorkerCount: int(f.contractWorkerCount),
      });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={initial ? `Edit ${initial.name}` : "New establishment"}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button variant="text" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" busy={busy} disabled={missing} onClick={save}>Save</Button>
        </>
      }
    >
      <div className="grid2">
        <TextField label="Name" value={f.name} onChange={set("name")} required />
        <TextField label="Code" value={f.code} onChange={set("code")} required hint="Short unique code, e.g. PUNE-01" />
        <Select label="Establishment type" value={f.establishmentType} onChange={set("establishmentType")} options={toOptions(options("establishmentTypes"))} required />
        <Select label="Industry (if different from company)" value={f.industry} onChange={set("industry")} options={toOptions(options("industries"))} placeholder="Same as company" />
        <Select label="State" value={f.state} onChange={set("state")} options={toOptions(options("states"))} required />
        <TextField label="City" value={f.city} onChange={set("city")} />
        <TextField label="Address" value={f.address} onChange={set("address")} />
        <Select label="Status" value={f.status} onChange={set("status")} options={[{ value: "ACTIVE", label: "Active" }, { value: "INACTIVE", label: "Inactive" }]} required />
        <TextField label="Employees" type="number" value={f.employeeCount} onChange={set("employeeCount")} required />
        <TextField label="Contract workers" type="number" value={f.contractWorkerCount} onChange={set("contractWorkerCount")} required />
      </div>
      <CheckboxGroup label="Registrations held" value={f.registrations} onChange={set("registrations")} options={toOptions(options("registrationTypes"))} />
      <CheckboxGroup label="Business activities" value={f.businessActivities} onChange={set("businessActivities")} options={toOptions(options("businessActivities"))} />
      <CheckboxGroup label="Departments" value={f.departments} onChange={set("departments")} options={toOptions(options("departments"))} />
      {error && <Banner kind="error">{error}</Banner>}
    </Dialog>
  );
}
