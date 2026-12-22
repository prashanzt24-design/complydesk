/** The owner's view of the ComplyDesk business: customers, payments, renewals, prices. Super Admin only. */
import { ReactNode, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { limit, orderBy, where } from "firebase/firestore";
import { AccountState, accountState, BILLING_CYCLES, BillingCycle, BillingSettings, mergeBilling, PAID_PLAN_IDS, PaidPlanId, PLAN_IDS, PlanId, PlanLimits, priceOf, rupees, Usage, validateBilling } from "@domain/billing";
import { addDays, diffDays, todayInIndia } from "@domain/dates";
import { call, requestId } from "../lib/api";
import { download, formatDate, toCsv } from "../lib/format";
import { useCollection, useDocument, WithId } from "../lib/hooks";
import { useLookups } from "../lib/lookups";
import { useSession } from "../lib/session";
import { DataTable } from "../components/DataTable";
import { PageHeader } from "../components/Layout";
import { Banner, Button, Chip, ConfirmDialog, Dialog, ErrorBox, Loading, PageState, Select, TextField, Toggle } from "../components/ui";
import { Account, cycleText, methodText, Payment, PAYMENT_STATUS, STATE_TEXT } from "./Billing";

const PAYMENT_LIMIT = 2000;

function useBusiness() {
  const accounts = useCollection<Account>("accounts", [], "all");
  const payments = useCollection<Payment>("payments", [orderBy("createdAt", "desc"), limit(PAYMENT_LIMIT)], "all");
  const settings = useDocument<BillingSettings>("platform/billing");
  const merged = useMemo(() => mergeBilling(settings.data ?? undefined), [settings.data]);
  return {
    accounts: accounts.data,
    payments: payments.data,
    settings: merged,
    loading: accounts.loading || payments.loading || settings.loading,
    error: accounts.error ?? payments.error ?? settings.error,
  };
}

/** What a customer is worth per month before GST: yearly plans count one twelfth. */
const monthlyValue = (s: BillingSettings, a: Account) => (a.plan === "DEMO" || !a.cycle ? 0 : priceOf(s, a.plan, a.cycle).base / (a.cycle === "YEARLY" ? 12 : 1));

interface SetupState {
  payments: "NOT_SET" | "TEST" | "LIVE" | "PRACTICE";
  webhook: boolean;
}

export function BusinessPage() {
  const b = useBusiness();
  const navigate = useNavigate();
  const [setup, setSetup] = useState<SetupState | null>(null);
  useEffect(() => {
    call<SetupState>("getPaymentSetup", {}).then(setSetup).catch(() => setSetup(null));
  }, []);
  if (b.loading) return <Loading />;
  if (b.error) return <ErrorBox message={b.error} />;

  const today = todayInIndia();
  const month = today.slice(0, 7);
  const rows = b.accounts.map((a) => ({ ...a, now: accountState(a, today, b.settings.graceDays), left: diffDays(today, a.periodEnd) }));
  const paying = rows.filter((r) => r.now === "ACTIVE" || r.now === "GRACE");
  const received = b.payments.filter((p) => p.date.startsWith(month) && p.status !== "REFUNDED");
  const review = b.payments.filter((p) => p.status === "NEEDS_REVIEW");
  const tiles: Array<[string, string, string]> = [
    ["Paying customers", String(paying.length), "/business/customers"],
    ["On free demo", String(rows.filter((r) => r.now === "TRIAL").length), "/business/customers"],
    ["Monthly income", rupees(Math.round(paying.reduce((n, r) => n + monthlyValue(b.settings, r), 0) / 100) * 100), "/business/customers"],
    ["Received this month", rupees(received.reduce((n, p) => n + p.total, 0)), "/business/payments"],
  ];
  const due = rows
    .filter((r) => r.now === "GRACE" || r.now === "ENDED" || (r.now === "ACTIVE" && r.left <= 30 && r.autoRenew?.status !== "ACTIVE"))
    .sort((x, y) => x.periodEnd.localeCompare(y.periodEnd));
  const demos = rows.filter((r) => (r.now === "TRIAL" && r.left <= 7) || (r.now === "TRIAL_ENDED" && r.left >= -30)).sort((x, y) => x.periodEnd.localeCompare(y.periodEnd));
  const list = (items: typeof rows, empty: string) =>
    items.length === 0 ? <p className="muted">{empty}</p> : (
      <ul className="people">
        {items.slice(0, 10).map((r) => (
          <li key={r.id}>
            <Link to={`/business/customers/${r.id}`}>{r.organisation}</Link>
            <span>{r.phone}</span>
            <span>{r.left >= 0 ? `ends ${formatDate(r.periodEnd)}` : `ended ${formatDate(r.periodEnd)}`}</span>
            <Chip {...STATE_TEXT[r.now]} />
          </li>
        ))}
      </ul>
    );

  return (
    <>
      <PageHeader title="My business" subtitle="Customers, renewals and money received." />
      {setup?.payments === "NOT_SET" && <Banner kind="warning">Online payments are not connected yet. Customers can use the free demo, and you can record payments they make to you directly.</Banner>}
      {setup?.payments === "TEST" && <Banner kind="warning">Razorpay is in test mode, so no real money is collected.</Banner>}
      {setup && setup.payments !== "NOT_SET" && !setup.webhook && <Banner kind="warning">Razorpay's webhook secret is missing, so monthly renewals will not be recorded.</Banner>}
      {!b.settings.seller.name && <Banner kind="info">Add your business name and contact details in <Link to="/business/settings">Prices and settings</Link>. They appear on the website and invoices.</Banner>}
      {review.length > 0 && <Banner kind="error">{review.length === 1 ? "1 payment needs" : `${review.length} payments need`} your check. <Link to="/business/payments">Open payments</Link></Banner>}
      <div className="tiles">
        {tiles.map(([label, value, to]) => (
          <button key={label} className="tile" onClick={() => navigate(to)}>
            <span className="tile-value">{value}</span>
            <span className="tile-label">{label}</span>
          </button>
        ))}
      </div>
      <section className="card">
        <h2>Renewals to follow up</h2>
        {list(due, "No plan needs a renewal call in the next 30 days.")}
      </section>
      <section className="card">
        <h2>Demos to follow up</h2>
        {list(demos, "No demo is about to end.")}
      </section>
    </>
  );
}

export function CustomersPage() {
  const b = useBusiness();
  const navigate = useNavigate();
  const { label } = useLookups();
  const [show, setShow] = useState("");
  const today = todayInIndia();
  const rows = b.accounts.map((a) => ({ ...a, now: accountState(a, today, b.settings.graceDays) })).filter((r) => !show || r.now === show);
  return (
    <>
      <PageHeader
        title="Customers"
        subtitle="Everyone who has signed up. Select one to see its plan, payments and actions."
        actions={
          <Button
            disabled={!rows.length}
            onClick={() => download("customers.csv", toCsv(rows.map((r) => ({ ...r, status: STATE_TEXT[r.now].label, planName: b.settings.plans[r.plan].name, paid: r.totalPaid / 100 })), [
              { key: "organisation", label: "Organisation" }, { key: "ownerName", label: "Contact" }, { key: "ownerEmail", label: "Email" }, { key: "phone", label: "Phone" }, { key: "state", label: "State" }, { key: "gstin", label: "GSTIN" },
              { key: "planName", label: "Plan" }, { key: "cycle", label: "Billing" }, { key: "status", label: "Status" }, { key: "periodEnd", label: "Ends on" }, { key: "paid", label: "Total paid (₹)" },
            ]))}
          >
            Download list
          </Button>
        }
      />
      <div className="filters">
        <Select label="Status" value={show} onChange={setShow} placeholder="All" options={(Object.keys(STATE_TEXT) as AccountState[]).map((k) => ({ value: k, label: STATE_TEXT[k].label }))} />
      </div>
      <PageState state={{ data: rows, loading: b.loading, error: b.error }}>
        {() => (
          <DataTable
            rows={rows}
            emptyTitle="No customers here yet."
            initialSort={{ key: "end", dir: "asc" }}
            onRowClick={(r) => navigate(`/business/customers/${r.id}`)}
            columns={[
              { key: "org", label: "Organisation", value: (r) => r.organisation },
              { key: "contact", label: "Contact", value: (r) => `${r.ownerName} ${r.ownerEmail} ${r.phone}`, render: (r) => <>{r.ownerName}<br /><small className="muted">{r.phone}</small></> },
              { key: "state", label: "State", value: (r) => label("states", r.state) },
              { key: "plan", label: "Plan", value: (r) => `${b.settings.plans[r.plan].name}${r.cycle ? `, ${cycleText(r.cycle).toLowerCase()}` : ""}` },
              { key: "end", label: "Ends on", value: (r) => r.periodEnd, render: (r) => formatDate(r.periodEnd) },
              { key: "renew", label: "Auto-renew", value: (r) => (r.autoRenew?.status === "ACTIVE" ? "On" : r.autoRenew ? "Payment failed" : "Off") },
              { key: "paid", label: "Total paid", value: (r) => r.totalPaid, render: (r) => rupees(r.totalPaid) },
              { key: "status", label: "Status", value: (r) => STATE_TEXT[r.now].label, render: (r) => <Chip {...STATE_TEXT[r.now]} /> },
            ]}
          />
        )}
      </PageState>
    </>
  );
}

export function CustomerPage() {
  const { id } = useParams();
  const account = useDocument<Account>(`accounts/${id}`);
  const settingsDoc = useDocument<BillingSettings>("platform/billing");
  const payments = useCollection<Payment>("payments", [where("accountId", "==", id), orderBy("createdAt", "desc")], id);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [dialog, setDialog] = useState<"payment" | "days" | "pause" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { setCompanyId } = useSession();
  const { label } = useLookups();
  const navigate = useNavigate();
  useEffect(() => {
    call<Usage>("getAccountUsage", { accountId: id }).then(setUsage).catch(() => setUsage(null));
  }, [id]);
  if (account.loading || settingsDoc.loading) return <Loading />;
  const a = account.data;
  if (!a) return <ErrorBox message={account.error ?? "This customer was not found."} />;
  const s = mergeBilling(settingsDoc.data ?? undefined);
  const plan = s.plans[a.plan];
  const now = accountState(a, todayInIndia(), s.graceDays);
  const of = (used: number, max: number | null) => (max === null ? `${used} (unlimited)` : `${used} of ${max}`);
  return (
    <>
      <PageHeader
        title={a.organisation}
        subtitle={`${plan.name}${a.cycle ? `, ${cycleText(a.cycle).toLowerCase()}` : ""}`}
        actions={
          <>
            <Button variant="primary" onClick={() => setDialog("payment")}>Record a payment</Button>
            <Button onClick={() => setDialog("days")}>Give extra days</Button>
            <Button variant={a.suspended ? "default" : "danger"} onClick={() => setDialog("pause")}>{a.suspended ? "Let them back in" : "Pause access"}</Button>
          </>
        }
      />
      {notice && <Banner kind="success" onClose={() => setNotice(null)}>{notice}</Banner>}
      {a.subscriptionsToCancel.length > 0 && <Banner kind="warning">An old automatic renewal is still being stopped at Razorpay ({a.subscriptionsToCancel.join(", ")}). It is retried every morning. You can also cancel it in your Razorpay dashboard.</Banner>}
      <section className="card">
        <dl className="facts">
          <dt>Status</dt><dd><Chip {...STATE_TEXT[now]} /></dd>
          <dt>{a.plan === "DEMO" ? "Demo ends" : "Paid until"}</dt><dd>{formatDate(a.periodEnd)}</dd>
          <dt>Automatic renewal</dt><dd>{a.autoRenew?.status === "ACTIVE" ? "On" : a.autoRenew ? "Last payment failed" : "Off"}</dd>
          <dt>Total paid</dt><dd>{rupees(a.totalPaid)}</dd>
          <dt>Contact</dt><dd>{a.ownerName}, <a href={`mailto:${a.ownerEmail}`}>{a.ownerEmail}</a>, <a href={`tel:${a.phone.replace(/[^+\d]/g, "")}`}>{a.phone}</a></dd>
          <dt>State and GSTIN</dt><dd>{label("states", a.state)}{a.gstin ? `, ${a.gstin}` : ""}</dd>
          {usage && <><dt>In use</dt><dd>Companies {of(usage.companies, plan.companies)}, factories or sites {of(usage.establishments, plan.establishments)}, users {of(usage.users, plan.users)}</dd></>}
        </dl>
        <div className="actions">
          {a.companyIds.map((c, i) => (
            <Button key={c} variant="text" onClick={() => { setCompanyId(c); navigate(`/companies/${c}`); }}>Open {a.companyIds.length > 1 ? `company ${i + 1}` : "their company"}</Button>
          ))}
        </div>
      </section>
      <PageHeader title="Payments" />
      <PageState state={payments}>{(rows) => <PaymentsTable rows={rows} />}</PageState>
      {dialog === "payment" && <PaymentDialog account={a} settings={s} onClose={() => setDialog(null)} onDone={(t) => { setDialog(null); setNotice(t); }} />}
      {dialog === "days" && <DaysDialog account={a} onClose={() => setDialog(null)} onDone={(t) => { setDialog(null); setNotice(t); }} />}
      {dialog === "pause" && (
        <ConfirmDialog
          title={a.suspended ? "Let them back in" : "Pause access"}
          message={a.suspended ? "The customer can use ComplyDesk again until their plan ends." : "Everyone at this customer loses access straight away. Their records are kept. This does not stop an automatic Razorpay renewal."}
          confirmLabel={a.suspended ? "Allow access" : "Pause"}
          danger={!a.suspended}
          reasonLabel="Reason"
          onConfirm={async (reason) => {
            await call("setAccountPaused", { accountId: a.id, paused: !a.suspended, reason });
            setNotice(a.suspended ? "Access is open again." : "Access is paused.");
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}

function FormDialog({ title, confirm, ready, onSave, onClose, children }: { title: string; confirm: string; ready: boolean; onSave: () => Promise<void>; onClose: () => void; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      title={title}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button variant="text" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!ready}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onSave();
              } catch (e) {
                setError(e instanceof Error ? e.message : "Could not save");
                setBusy(false);
              }
            }}
          >
            {confirm}
          </Button>
        </>
      }
    >
      {children}
      {error && <Banner kind="error">{error}</Banner>}
    </Dialog>
  );
}

function PaymentDialog({ account, settings, onClose, onDone }: { account: WithId<Account>; settings: BillingSettings; onClose: () => void; onDone: (t: string) => void }) {
  const [plan, setPlan] = useState<PaidPlanId>(account.plan === "DEMO" ? "STANDARD" : account.plan);
  const [cycle, setCycle] = useState<BillingCycle>(account.cycle ?? "YEARLY");
  const [method, setMethod] = useState("BANK");
  const [reference, setReference] = useState("");
  const [typed, setTyped] = useState<string | null>(null);
  const [clientRequestId] = useState(requestId);
  const amount = typed ?? String(Math.round(priceOf(settings, plan, cycle).total / 100));
  const valid = /^\d+$/.test(amount) && Number(amount) > 0;
  return (
    <FormDialog
      title="Record a payment"
      confirm="Record payment"
      ready={valid}
      onClose={onClose}
      onSave={async () => {
        await call("recordManualPayment", { accountId: account.id, plan, cycle, totalRupees: Number(amount), method, reference, clientRequestId });
        onDone("Payment recorded. The plan is on and an invoice was created.");
      }}
    >
      <p>Use this when a customer pays you directly. Check that the money has reached you first.</p>
      <div className="grid2">
        <Select label="Plan" value={plan} onChange={(v) => v && setPlan(v as PaidPlanId)} options={PAID_PLAN_IDS.map((id) => ({ value: id, label: settings.plans[id].name }))} required />
        <Select label="For" value={cycle} onChange={(v) => v && setCycle(v as BillingCycle)} options={BILLING_CYCLES.map((c) => ({ value: c, label: c === "MONTHLY" ? "One month" : "One year" }))} required />
        <TextField label={`Amount received, ₹${settings.gstEnabled ? " (with GST)" : ""}`} type="number" value={amount} onChange={setTyped} required />
        <Select label="Paid by" value={method} onChange={(v) => v && setMethod(v)} options={["BANK", "UPI", "CHEQUE", "CASH"].map((m) => ({ value: m, label: methodText(m) }))} required />
        <TextField label="Reference (UTR, cheque number)" value={reference} onChange={setReference} />
      </div>
    </FormDialog>
  );
}

function DaysDialog({ account, onClose, onDone }: { account: WithId<Account>; onClose: () => void; onDone: (t: string) => void }) {
  const [days, setDays] = useState("7");
  const [reason, setReason] = useState("");
  const n = Number(days);
  const valid = Number.isInteger(n) && n >= 1 && n <= 366;
  const today = todayInIndia();
  const until = valid ? addDays(account.periodEnd < today ? addDays(today, -1) : account.periodEnd, n) : null;
  return (
    <FormDialog
      title="Give extra days"
      confirm="Give days"
      ready={valid && !!reason.trim()}
      onClose={onClose}
      onSave={async () => {
        await call("extendAccount", { accountId: account.id, days: n, reason });
        onDone(`${n} free day${n === 1 ? "" : "s"} added.`);
      }}
    >
      <TextField label="Free days" type="number" value={days} onChange={setDays} required hint={until ? `Access until ${formatDate(until)}` : "1 to 366"} />
      <TextField label="Reason" value={reason} onChange={setReason} required />
    </FormDialog>
  );
}

function PaymentsTable({ rows, showCustomer }: { rows: WithId<Payment>[]; showCustomer?: boolean }) {
  const [checking, setChecking] = useState<WithId<Payment> | null>(null);
  return (
    <>
      <DataTable
        rows={rows}
        emptyTitle="No payments yet."
        initialSort={{ key: "date", dir: "desc" }}
        columns={[
          { key: "date", label: "Date", value: (r) => r.date, render: (r) => formatDate(r.date) },
          ...(showCustomer ? [{ key: "org", label: "Customer", value: (r: WithId<Payment>) => r.organisation ?? r.accountId, render: (r: WithId<Payment>) => <Link to={`/business/customers/${r.accountId}`}>{r.organisation ?? "Open customer"}</Link> }] : []),
          { key: "invoice", label: "Invoice", value: (r) => r.invoiceNo ?? "", render: (r) => (r.invoiceNo ? <Link to={`/invoice/${r.id}`}>{r.invoiceNo}</Link> : "—") },
          { key: "plan", label: "Plan", value: (r) => `${r.planName ?? r.plan}, ${cycleText(r.cycle).toLowerCase()}` },
          { key: "method", label: "Paid by", value: (r) => `${methodText(r.method)}${r.source === "MANUAL" ? " (recorded by you)" : ""}` },
          { key: "gst", label: "GST", value: (r) => r.gst, render: (r) => (r.gst ? rupees(r.gst) : "—") },
          { key: "total", label: "Amount", value: (r) => r.total, render: (r) => rupees(r.total) },
          {
            key: "status", label: "Status", value: (r) => PAYMENT_STATUS[r.status].label,
            render: (r) => <><Chip {...PAYMENT_STATUS[r.status]} />{r.status === "NEEDS_REVIEW" && <Button variant="text" onClick={() => setChecking(r)}>Check…</Button>}</>,
          },
        ]}
      />
      {checking && (
        <ConfirmDialog
          title="Check this payment"
          message={<><p>{checking.note}</p><p>{rupees(checking.total)}, Razorpay reference {checking.reference}. Look it up in your Razorpay dashboard and refund it there if needed.</p></>}
          confirmLabel="Mark as checked"
          reasonLabel="What you did"
          onConfirm={async (reason) => {
            await call("resolvePayment", { paymentId: checking.id, reason });
          }}
          onClose={() => setChecking(null)}
        />
      )}
    </>
  );
}

export function PaymentsPage() {
  const b = useBusiness();
  const thisMonth = todayInIndia().slice(0, 7);
  const [month, setMonth] = useState("");
  const months = Array.from(new Set([thisMonth, ...b.payments.map((p) => p.date.slice(0, 7))])).sort().reverse();
  const rows = b.payments.filter((p) => !month || p.date.startsWith(month));
  const good = rows.filter((p) => p.status === "PAID");
  const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  const money = (n: number | undefined) => (n ?? 0) / 100;
  return (
    <>
      <PageHeader
        title="Payments"
        subtitle={`${rupees(good.reduce((n, p) => n + p.total, 0))} received${good.some((p) => p.gst) ? `, of which ${rupees(good.reduce((n, p) => n + p.gst, 0))} is GST` : ""}${month ? ` in ${monthName(month)}` : ""}.`}
        actions={
          <Button
            disabled={!rows.length}
            onClick={() => download(`payments${month ? `-${month}` : ""}.csv`, toCsv(rows.map((p) => ({
              ...p, method: methodText(p.method), status: PAYMENT_STATUS[p.status].label, base: money(p.base), gst: money(p.gst), total: money(p.total),
              cgst: money(p.invoice?.cgst), sgst: money(p.invoice?.sgst), igst: money(p.invoice?.igst), buyerGstin: p.invoice?.buyer.gstin, buyerState: p.invoice?.buyer.state,
            })), [
              { key: "date", label: "Date" }, { key: "invoiceNo", label: "Invoice" }, { key: "organisation", label: "Customer" }, { key: "buyerGstin", label: "Customer GSTIN" }, { key: "buyerState", label: "State" }, { key: "plan", label: "Plan" }, { key: "cycle", label: "Billing" },
              { key: "base", label: "Before GST (₹)" }, { key: "cgst", label: "CGST (₹)" }, { key: "sgst", label: "SGST (₹)" }, { key: "igst", label: "IGST (₹)" }, { key: "total", label: "Total (₹)" }, { key: "method", label: "Paid by" }, { key: "reference", label: "Reference" }, { key: "status", label: "Status" },
            ]))}
          >
            Download for accounts
          </Button>
        }
      />
      {b.payments.length === PAYMENT_LIMIT && <Banner kind="info">Showing the latest {PAYMENT_LIMIT} payments.</Banner>}
      <div className="filters">
        <Select label="Month" value={month} onChange={setMonth} placeholder="All" options={months.map((m) => ({ value: m, label: monthName(m) }))} />
      </div>
      <PageState state={{ data: rows, loading: b.loading, error: b.error }}>{() => <PaymentsTable rows={rows} showCustomer />}</PageState>
    </>
  );
}

const LIMIT_FIELDS: Array<[keyof PlanLimits, string]> = [["companies", "Companies"], ["establishments", "Factories or sites"], ["users", "Users"], ["states", "State law lists"]];

export function BusinessSettingsPage() {
  const stored = useDocument<BillingSettings>("platform/billing");
  if (stored.loading) return <Loading />;
  if (stored.error) return <ErrorBox message={stored.error} />;
  return <SettingsForm initial={mergeBilling(stored.data ?? undefined)} />;
}

function SettingsForm({ initial }: { initial: BillingSettings }) {
  const { options } = useLookups();
  const [s, setS] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const num = (v: string) => (v === "" ? NaN : Number(v));
  const shown = (n: number) => (Number.isNaN(n) ? "" : n);
  const seller = (k: keyof BillingSettings["seller"]) => (v: string) => setS((x) => ({ ...x, seller: { ...x.seller, [k]: v } }));
  const plan = (id: PlanId, change: Partial<BillingSettings["plans"][PlanId]>) => setS((x) => ({ ...x, plans: { ...x.plans, [id]: { ...x.plans[id], ...change } } }));
  const save = async () => {
    const errors = validateBilling({ ...s, seller: { ...s.seller, gstin: s.seller.gstin.trim().toUpperCase() }, invoicePrefix: s.invoicePrefix.trim().toUpperCase() });
    if (errors.length) return setMessage({ kind: "error", text: errors.join(". ") });
    setBusy(true);
    setMessage(null);
    try {
      await call("saveBillingSettings", { settings: s });
      setMessage({ kind: "success", text: "Saved. The website shows the new details within a minute." });
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "Could not save" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader title="Prices and settings" subtitle="What customers pay, what each plan includes, and your details on the website and invoices." />
      <section className="card">
        <h2>Your business</h2>
        <div className="grid2">
          <TextField label="Business name" value={s.seller.name} onChange={seller("name")} />
          <TextField label="Address" value={s.seller.address} onChange={seller("address")} />
          <Select label="State" value={s.seller.state} onChange={seller("state")} options={options("states").map((o) => ({ value: o.code, label: o.label }))} />
          <TextField label="GSTIN" value={s.seller.gstin} onChange={seller("gstin")} />
          <TextField label="Support email" type="email" value={s.seller.email} onChange={seller("email")} />
          <TextField label="Support phone" type="tel" value={s.seller.phone} onChange={seller("phone")} />
        </div>
      </section>
      <section className="card">
        <h2>Plans</h2>
        <div className="table-scroll">
          <table className="settings-table">
            <thead><tr><th></th>{PLAN_IDS.map((id) => <th key={id}>{s.plans[id].name}</th>)}</tr></thead>
            <tbody>
              <tr><th>Name</th>{PLAN_IDS.map((id) => <td key={id}><input aria-label={`${id} name`} value={s.plans[id].name} onChange={(e) => plan(id, { name: e.target.value })} /></td>)}</tr>
              {(["monthlyPrice", "yearlyPrice"] as const).map((k) => (
                <tr key={k}>
                  <th>{k === "monthlyPrice" ? "Price per month, ₹" : "Price per year, ₹"}</th>
                  {PLAN_IDS.map((id) => <td key={id}>{id === "DEMO" ? "Free" : <input type="number" aria-label={`${id} ${k}`} value={shown(s.plans[id][k])} onChange={(e) => plan(id, { [k]: num(e.target.value) })} />}</td>)}
                </tr>
              ))}
              {LIMIT_FIELDS.map(([k, label]) => (
                <tr key={k}>
                  <th>{label}</th>
                  {PLAN_IDS.map((id) => <td key={id}><input type="number" aria-label={`${id} ${k}`} placeholder="Unlimited" value={s.plans[id][k] ?? ""} onChange={(e) => plan(id, { [k]: e.target.value === "" ? null : Number(e.target.value) })} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">Leave a limit empty for unlimited. Prices are before GST. New limits apply to everyone at once. Customers on automatic monthly renewal keep the price they started with.</p>
        <div className="grid2">
          <TextField label="Free demo length, days" type="number" value={shown(s.trialDays)} onChange={(v) => setS({ ...s, trialDays: num(v) })} />
          <TextField label="Extra days after a paid plan ends" type="number" value={shown(s.graceDays)} onChange={(v) => setS({ ...s, graceDays: num(v) })} />
        </div>
      </section>
      <section className="card">
        <h2>GST and invoices</h2>
        <Toggle label="Charge GST" checked={s.gstEnabled} onChange={(v) => setS({ ...s, gstEnabled: v })} hint="Turn on only after you have a GST registration" />
        <div className="grid2">
          <TextField label="GST rate, %" type="number" value={shown(s.gstPercent)} onChange={(v) => setS({ ...s, gstPercent: num(v) })} />
          <TextField label="SAC code (ask your CA)" value={s.sacCode} onChange={(v) => setS({ ...s, sacCode: v })} />
          <TextField label="Invoice number starts with" value={s.invoicePrefix} onChange={(v) => setS({ ...s, invoicePrefix: v })} />
        </div>
      </section>
      {message && <Banner kind={message.kind}>{message.text}</Banner>}
      <div className="form-actions"><Button variant="primary" busy={busy} onClick={save}>Save settings</Button></div>
    </>
  );
}
