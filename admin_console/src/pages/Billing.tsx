/** Customer's own plan and billing page, and printable invoices. */
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { orderBy, where } from "firebase/firestore";
import type { Timestamp } from "firebase/firestore";
import { AccountState, accountState, BillingCycle, PAID_PLAN_IDS, PaidPlanId, PlanConfig, PlanId, priceOf, rupees, SellerDetails, Usage } from "@domain/billing";
import { diffDays, todayInIndia } from "@domain/dates";
import { call } from "../lib/api";
import { CheckoutStart, payPractice, payWithRazorpay, startCheckout } from "../lib/checkout";
import { formatDate } from "../lib/format";
import { useCollection, useDocument, WithId } from "../lib/hooks";
import { planFeatures, PublicPlans, usePublicPlans } from "../lib/plans";
import { useSession } from "../lib/session";
import { DataTable } from "../components/DataTable";
import { PageHeader } from "../components/Layout";
import { Banner, Button, Chip, ConfirmDialog, Dialog, ErrorBox, Loading, PageState, Select, TextField } from "../components/ui";
import { CycleSwitch } from "./Public";

export interface Account {
  ownerEmail: string;
  ownerName: string;
  organisation: string;
  phone: string;
  address: string;
  state: string;
  gstin: string;
  plan: PlanId;
  cycle: BillingCycle | null;
  periodStart: string;
  periodEnd: string;
  suspended: boolean;
  autoRenew: { subscriptionId: string; status: "ACTIVE" | "PAYMENT_FAILED" } | null;
  subscriptionsToCancel: string[];
  companyIds: string[];
  totalPaid: number;
  createdAt?: Timestamp;
}

export interface Payment {
  accountId: string;
  organisation?: string;
  plan: PaidPlanId;
  planName?: string;
  cycle: BillingCycle;
  base: number;
  gst: number;
  total: number;
  method: string;
  source: string;
  reference: string;
  date: string;
  status: "PAID" | "REFUNDED" | "NEEDS_REVIEW" | "REVIEWED";
  note?: string;
  invoiceNo?: string;
  periodStart?: string;
  periodEnd?: string;
  invoice?: { gst: boolean; gstPercent: number; sacCode: string; cgst: number; sgst: number; igst: number; seller: SellerDetails; buyer: { name: string; address: string; state: string; gstin: string; email: string } };
}

export const STATE_TEXT: Record<AccountState, { label: string; color: string }> = {
  TRIAL: { label: "Free demo", color: "#1f5fa8" },
  TRIAL_ENDED: { label: "Demo ended", color: "#5d6168" },
  ACTIVE: { label: "Active", color: "#1e6b34" },
  GRACE: { label: "Payment due", color: "#8a5a00" },
  ENDED: { label: "Plan ended", color: "#b3261e" },
  PAUSED: { label: "Paused", color: "#b3261e" },
};
export const PAYMENT_STATUS: Record<Payment["status"], { label: string; color?: string }> = {
  PAID: { label: "Paid", color: "#1e6b34" },
  REFUNDED: { label: "Refunded" },
  NEEDS_REVIEW: { label: "Needs a check", color: "#b3261e" },
  REVIEWED: { label: "Checked" },
};
export const cycleText = (c: BillingCycle | null) => (c === "MONTHLY" ? "Monthly" : c === "YEARLY" ? "Yearly" : "—");
const METHOD_TEXT: Record<string, string> = { upi: "UPI", UPI: "UPI", card: "Card", netbanking: "Net banking", BANK: "Bank transfer", CHEQUE: "Cheque", CASH: "Cash", practice: "Practice", emandate: "Bank mandate", wallet: "Wallet" };
export const methodText = (m: string) => METHOD_TEXT[m] ?? m;

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

/** One line that tells the customer where they stand. */
export function planMessage(a: Account, plan: PlanConfig, graceDays: number): string {
  const today = todayInIndia();
  const left = diffDays(today, a.periodEnd);
  switch (accountState(a, today, graceDays)) {
    case "PAUSED":
      return "Your account is paused. Please contact us.";
    case "TRIAL":
      return left === 0 ? "Your free demo ends today." : `Your free demo ends in ${days(left)}, on ${formatDate(a.periodEnd)}.`;
    case "TRIAL_ENDED":
      return "Your free demo has ended. Your records are safe. Choose a plan to continue.";
    case "ACTIVE":
      return a.autoRenew?.status === "ACTIVE" ? `Your ${plan.name} plan renews automatically after ${formatDate(a.periodEnd)}.` : `Your ${plan.name} plan is paid until ${formatDate(a.periodEnd)}${left <= 30 ? ` (${days(left)} left)` : ""}.`;
    case "GRACE":
      return `Your ${plan.name} plan ended on ${formatDate(a.periodEnd)}. Renew now to avoid losing access.`;
    case "ENDED":
      return `Your ${plan.name} plan ended on ${formatDate(a.periodEnd)}. Your records are safe. Renew to continue.`;
  }
}

export function BillingPage() {
  const { account } = useSession();
  const plans = usePublicPlans();
  if (!account) return <ErrorBox message="Only the person who created the ComplyDesk account can open billing." />;
  if (plans.loading) return <Loading />;
  if (!plans.data) return <ErrorBox message={plans.error ?? "Could not load the plans."} onRetry={() => window.location.reload()} />;
  return <Billing account={account} plans={plans.data} />;
}

function Billing({ account, plans }: { account: WithId<Account>; plans: PublicPlans }) {
  const s = plans.settings;
  const today = todayInIndia();
  const state = accountState(account, today, s.graceDays);
  const [cycle, setCycle] = useState<BillingCycle>(account.cycle ?? "YEARLY");
  const [busy, setBusy] = useState<PaidPlanId | null>(null);
  const [practice, setPractice] = useState<CheckoutStart | null>(null);
  const [stopping, setStopping] = useState(false);
  const [message, setMessage] = useState<{ kind: "success" | "error" | "info"; text: string } | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const payments = useCollection<Payment>("payments", [where("accountId", "==", account.id), orderBy("createdAt", "desc")], account.id);
  useEffect(() => {
    call<Usage>("getAccountUsage", { accountId: account.id }).then(setUsage).catch(() => setUsage(null));
  }, [account.id, account.plan]);

  const finish = (status: "PAID" | "PENDING" | "CLOSED") =>
    setMessage(
      status === "PAID" ? { kind: "success", text: "Payment received. Your plan is on. The invoice is below." }
      : status === "PENDING" ? { kind: "info", text: "Your payment is being confirmed by the bank. Your plan switches on by itself, usually within a few minutes. Please do not pay again." }
      : { kind: "info", text: "The payment window was closed. If you already paid, your plan switches on by itself in a few minutes." },
    );
  const buy = async (plan: PaidPlanId) => {
    setBusy(plan);
    setMessage(null);
    try {
      const c = await startCheckout(plan, cycle);
      if (c.practice) setPractice(c);
      else finish(await payWithRazorpay(c));
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "The payment could not be started" });
    } finally {
      setBusy(null);
    }
  };

  const plan = s.plans[account.plan];
  const limit = (n: number | null) => (n === null ? "unlimited" : n);
  return (
    <>
      <PageHeader title="Plan and billing" subtitle={account.organisation} />
      {message && <Banner kind={message.kind} onClose={() => setMessage(null)}>{message.text}</Banner>}
      <section className="card">
        <div className="card-head">
          <h2>{plan.name}{account.cycle ? `, ${cycleText(account.cycle).toLowerCase()}` : ""}</h2>
          <Chip {...STATE_TEXT[state]} />
        </div>
        <p>{planMessage(account, plan, s.graceDays)}</p>
        {account.autoRenew?.status === "PAYMENT_FAILED" && <Banner kind="warning">The last automatic payment failed. Choose your plan again below to pay.</Banner>}
        {usage && <p className="muted">In use: {usage.companies} of {limit(plan.companies)} companies, {usage.establishments} of {limit(plan.establishments)} factories or sites, {usage.users} of {limit(plan.users)} users.</p>}
        {account.autoRenew && <Button onClick={() => setStopping(true)}>Stop automatic renewal</Button>}
      </section>

      {state !== "PAUSED" && (
        <>
          <PageHeader title="Choose a plan" actions={<CycleSwitch value={cycle} onChange={setCycle} />} />
          <div className="plans two">
            {PAID_PLAN_IDS.map((id) => {
              const price = priceOf(s, id, cycle);
              const renewing = account.plan === id && account.cycle === "MONTHLY" && cycle === "MONTHLY" && account.autoRenew?.status === "ACTIVE";
              return (
                <article key={id} className="plan">
                  <h3>{s.plans[id].name}</h3>
                  <div className="plan-price">
                    <strong>{rupees(price.base)}</strong>
                    <span>per {cycle === "MONTHLY" ? "month" : "year"}{price.gst ? ` + ${rupees(price.gst)} GST` : ""}</span>
                  </div>
                  <ul>{planFeatures(s.plans[id]).map((f) => <li key={f}>{f}</li>)}</ul>
                  <Button variant="primary" busy={busy === id} disabled={!!busy || renewing} onClick={() => void buy(id)}>
                    {renewing ? "Renews automatically" : account.plan === id ? `Renew for ${rupees(price.total)}` : `Pay ${rupees(price.total)}`}
                  </Button>
                </article>
              );
            })}
          </div>
          <p className="muted">
            {cycle === "MONTHLY" ? "Monthly plans renew automatically until you stop them." : "Yearly plans are a single payment and do not renew by themselves. We remind you before the plan ends."} Renewing early adds to your paid days. If you change plan, the value of unused days is added to the new one.
          </p>
        </>
      )}

      <PageHeader title="Payments and invoices" />
      <PageState state={payments}>
        {(rows) => (
          <DataTable
            rows={rows}
            emptyTitle="No payments yet."
            initialSort={{ key: "date", dir: "desc" }}
            columns={[
              { key: "date", label: "Date", value: (r) => r.date, render: (r) => formatDate(r.date) },
              { key: "invoice", label: "Invoice", value: (r) => r.invoiceNo ?? "", render: (r) => (r.invoiceNo ? <Link to={`/invoice/${r.id}`}>{r.invoiceNo}</Link> : "—") },
              { key: "plan", label: "Plan", value: (r) => `${r.planName ?? r.plan}, ${cycleText(r.cycle).toLowerCase()}` },
              { key: "until", label: "Paid until", value: (r) => r.periodEnd, render: (r) => formatDate(r.periodEnd) },
              { key: "total", label: "Amount", value: (r) => r.total, render: (r) => rupees(r.total) },
              { key: "status", label: "Status", value: (r) => PAYMENT_STATUS[r.status].label, render: (r) => <Chip {...PAYMENT_STATUS[r.status]} /> },
            ]}
          />
        )}
      </PageState>
      <BillingDetails account={account} states={plans.lists.states} />

      {practice && (
        <Dialog
          title="Practice payment"
          onClose={() => setPractice(null)}
          footer={
            <>
              <Button variant="text" onClick={() => setPractice(null)}>Cancel</Button>
              <PracticePay checkout={practice} onDone={(status) => { setPractice(null); finish(status); }} onError={(text) => { setPractice(null); setMessage({ kind: "error", text }); }} />
            </>
          }
        >
          <p>This is the practice server, so no real money moves. On the live website the Razorpay payment window opens here.</p>
          <p><strong>{practice.description}: {rupees(practice.amount)}</strong></p>
        </Dialog>
      )}
      {stopping && (
        <ConfirmDialog
          title="Stop automatic renewal"
          message={`You will not be charged again. Your plan stays on until ${formatDate(account.periodEnd)}.`}
          confirmLabel="Stop renewal"
          onConfirm={async () => {
            await call("cancelAutoRenew", {});
            setMessage({ kind: "success", text: "Automatic renewal is off." });
          }}
          onClose={() => setStopping(false)}
        />
      )}
    </>
  );
}

function PracticePay({ checkout, onDone, onError }: { checkout: CheckoutStart; onDone: (s: "PAID" | "PENDING") => void; onError: (t: string) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button variant="primary" busy={busy} onClick={() => { setBusy(true); payPractice(checkout).then((r) => onDone(r.status), (e: Error) => onError(e.message)); }}>
      Pay {rupees(checkout.amount)} (practice)
    </Button>
  );
}

function BillingDetails({ account, states }: { account: Account; states: Array<{ code: string; label: string }> }) {
  const [f, setF] = useState({ organisation: account.organisation, phone: account.phone, address: account.address, state: account.state, gstin: account.gstin });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await call("updateBillingDetails", f);
      setMessage({ kind: "success", text: "Saved. New invoices will use these details." });
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "Could not save" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card">
      <h2>Details on your invoices</h2>
      <div className="grid2">
        <TextField label="Organisation name" value={f.organisation} onChange={set("organisation")} required />
        <TextField label="GSTIN (if you have one)" value={f.gstin} onChange={set("gstin")} />
        <TextField label="Address" value={f.address} onChange={set("address")} />
        <Select label="State" value={f.state} onChange={set("state")} options={states.map((x) => ({ value: x.code, label: x.label }))} required />
        <TextField label="Phone" value={f.phone} onChange={set("phone")} required />
      </div>
      {message && <Banner kind={message.kind}>{message.text}</Banner>}
      <Button onClick={save} busy={busy}>Save details</Button>
    </section>
  );
}

/** Printable invoice, for the customer and the owner. */
export function InvoicePage() {
  const { id } = useParams();
  const { isSuperAdmin } = useSession();
  const payment = useDocument<Payment>(`payments/${id}`);
  const plans = usePublicPlans();
  if (payment.loading) return <Loading />;
  const p = payment.data;
  if (!p?.invoice || !p.invoiceNo) return <ErrorBox message={payment.error ?? "This invoice was not found."} />;
  const i = p.invoice;
  const state = (code: string) => plans.data?.lists.states.find((x) => x.code === code)?.label ?? code;
  const half = i.gstPercent / 2;
  const row = (label: string, amount: number) => <tr><td colSpan={2}>{label}</td><td className="num">{rupees(amount)}</td></tr>;
  return (
    <div className="invoice">
      <div className="actions no-print">
        <Link to={isSuperAdmin ? "/business/payments" : "/billing"}>Back</Link>
        <Button variant="primary" onClick={() => window.print()}>Print or save as PDF</Button>
      </div>
      <header>
        <div>
          <h1>{i.gst ? "Tax invoice" : "Invoice"}</h1>
          <p>Number {p.invoiceNo}<br />Date {formatDate(p.date)}</p>
        </div>
        <address>
          <strong>{i.seller.name || "ComplyDesk"}</strong><br />
          {i.seller.address && <>{i.seller.address}<br /></>}
          {i.seller.state && <>{state(i.seller.state)}<br /></>}
          {i.seller.gstin && <>GSTIN {i.seller.gstin}<br /></>}
          {[i.seller.email, i.seller.phone].filter(Boolean).join(" · ")}
        </address>
      </header>
      <p>
        <span className="muted">Billed to</span><br />
        <strong>{i.buyer.name}</strong><br />
        {i.buyer.address && <>{i.buyer.address}<br /></>}
        {state(i.buyer.state)}{i.gst ? " (place of supply)" : ""}<br />
        {i.buyer.gstin && <>GSTIN {i.buyer.gstin}<br /></>}
        {i.buyer.email}
      </p>
      <table>
        <thead><tr><th>Description</th><th>Period</th><th className="num">Amount</th></tr></thead>
        <tbody>
          <tr>
            <td>ComplyDesk {p.planName} plan, {cycleText(p.cycle).toLowerCase()}{i.sacCode && <><br /><small className="muted">SAC {i.sacCode}</small></>}</td>
            <td>{formatDate(p.periodStart)} to {formatDate(p.periodEnd)}</td>
            <td className="num">{rupees(p.base)}</td>
          </tr>
          {i.cgst > 0 && row(`CGST ${half}%`, i.cgst)}
          {i.sgst > 0 && row(`SGST ${half}%`, i.sgst)}
          {i.igst > 0 && row(`IGST ${i.gstPercent}%`, i.igst)}
        </tbody>
        <tfoot><tr><th colSpan={2}>Total paid</th><th className="num">{rupees(p.total)}</th></tr></tfoot>
      </table>
      <p className="muted">Paid by {methodText(p.method)}{p.reference ? `, reference ${p.reference}` : ""}. {p.status === "REFUNDED" ? "This payment was refunded." : ""} This is a computer-generated invoice and needs no signature.</p>
    </div>
  );
}
