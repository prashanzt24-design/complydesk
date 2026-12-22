/** The public website: home with prices, and the pages customers and Razorpay need to see. */
import { ReactNode, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BillingCycle, PLAN_IDS, priceOf, rupees } from "@domain/billing";
import { planFeatures, usePublicPlans } from "../lib/plans";

function PublicLayout({ children, title }: { children: ReactNode; title?: string }) {
  useEffect(() => {
    document.title = title ? `${title} · ComplyDesk` : "ComplyDesk: labour law compliance for Indian factories";
    window.scrollTo(0, 0);
  }, [title]);
  return (
    <div className="site">
      <header className="site-head">
        <Link to="/" className="site-brand">ComplyDesk</Link>
        <nav aria-label="Website">
          <a href="/#pricing">Pricing</a>
          <Link to="/contact">Contact</Link>
          <Link to="/login">Sign in</Link>
          <Link to="/signup" className="btn primary">Start free demo</Link>
        </nav>
      </header>
      {children}
      <footer className="site-foot">
        <span>ComplyDesk</span>
        <Link to="/about">About us</Link>
        <Link to="/contact">Contact us</Link>
        <Link to="/terms">Terms and conditions</Link>
        <Link to="/privacy">Privacy policy</Link>
        <Link to="/refunds">Cancellation and refunds</Link>
      </footer>
    </div>
  );
}

/** Statutory dates every factory with PF and ESI has in each month. */
const DUE: Record<number, string> = { 7: "Wages paid", 15: "PF and ESI" };

function MonthPicture() {
  return (
    <figure className="month" aria-label="A month in ComplyDesk: wages are due by the 7th, PF and ESI by the 15th">
      <figcaption>
        <strong>February</strong>
        <span>3 things due</span>
      </figcaption>
      <div className="month-grid" aria-hidden>
        {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
          <div key={d} className={DUE[d] ? "due" : undefined}>
            {d}
            {DUE[d] && <small>{DUE[d]}</small>}
          </div>
        ))}
      </div>
    </figure>
  );
}

const STEPS = [
  ["Tell us about your factory", "Enter your state, industry and number of workers. ComplyDesk lists the central and state labour laws that match."],
  ["Every due date is set for you", "Approve the list once. Returns, registers and renewals then appear with their dates, and the right person is reminded."],
  ["Keep proof of every filing", "One person uploads the challan or return, another checks it. Each step is recorded, ready for an inspection."],
];

export function HomePage() {
  const plans = usePublicPlans();
  const [cycle, setCycle] = useState<BillingCycle>("YEARLY");
  const s = plans.data?.settings;
  useEffect(() => {
    if (s && window.location.hash === "#pricing") document.getElementById("pricing")?.scrollIntoView();
  }, [s]);
  return (
    <PublicLayout>
      <section className="hero">
        <div>
          <h1>Never miss a labour law due date at your factory</h1>
          <p>ComplyDesk works out which labour laws apply to you, reminds your team before each due date, and keeps the proof in one place.</p>
          <div className="hero-actions">
            <Link to="/signup" className="btn light">Start free demo</Link>
            <a href="#pricing">See prices</a>
          </div>
        </div>
        <MonthPicture />
      </section>
      <section className="site-band">
        <h2>How it works</h2>
        <ol className="steps">
          {STEPS.map(([t, d]) => (
            <li key={t}>
              <h3>{t}</h3>
              <p>{d}</p>
            </li>
          ))}
        </ol>
        <p className="muted">State law lists today: Gujarat and Maharashtra. The four Labour Codes and other central laws are included for every state.</p>
      </section>
      <section className="site-band tint" id="pricing">
        <h2>Pricing</h2>
        {plans.error && <p role="alert">Prices could not be loaded. Please refresh the page.</p>}
        {s && (
          <>
            <CycleSwitch value={cycle} onChange={setCycle} />
            <div className="plans">
              {PLAN_IDS.map((id) => {
                const p = s.plans[id];
                const price = id === "DEMO" ? 0 : priceOf(s, id, cycle).base;
                return (
                  <article key={id} className="plan">
                    <h3>{p.name}</h3>
                    <div className="plan-price">
                      <strong>{rupees(price)}</strong>
                      <span>{id === "DEMO" ? `for ${s.trialDays} days` : `per ${cycle === "MONTHLY" ? "month" : "year"}${s.gstEnabled ? ` + ${s.gstPercent}% GST` : ""}`}</span>
                    </div>
                    <ul>{planFeatures(p).map((f) => <li key={f}>{f}</li>)}</ul>
                    <Link to="/signup" className={`btn ${id === "DEMO" ? "" : "primary"}`}>{id === "DEMO" ? "Start free demo" : `Try free, then choose ${p.name}`}</Link>
                  </article>
                );
              })}
            </div>
            <p className="muted">No card is needed for the demo. Your records are kept if you decide to continue later.</p>
          </>
        )}
      </section>
    </PublicLayout>
  );
}

export function CycleSwitch({ value, onChange }: { value: BillingCycle; onChange: (c: BillingCycle) => void }) {
  return (
    <div className="switch" role="group" aria-label="Billing period">
      {(["MONTHLY", "YEARLY"] as const).map((c) => (
        <button key={c} type="button" aria-pressed={value === c} onClick={() => onChange(c)}>{c === "MONTHLY" ? "Monthly" : "Yearly"}</button>
      ))}
    </div>
  );
}

/** "Prashant Compliance" once the business details are saved; the product name until then. */
function useSeller() {
  const plans = usePublicPlans();
  const s = plans.data?.settings;
  return { name: s?.seller.name || "ComplyDesk", seller: s?.seller, settings: s, state: plans.data?.lists.states.find((x) => x.code === s?.seller.state)?.label };
}

function Doc({ title, children }: { title: string; children: ReactNode }) {
  return (
    <PublicLayout title={title}>
      <main className="site-doc">
        <h1>{title}</h1>
        {children}
      </main>
    </PublicLayout>
  );
}

export function AboutPage() {
  const { name } = useSeller();
  return (
    <Doc title="About us">
      <p>ComplyDesk is labour law compliance software for Indian factories{name === "ComplyDesk" ? "" : `, provided by ${name}`}.</p>
      <p>It covers the four Labour Codes, other central laws that apply to factories, and state rules for Gujarat and Maharashtra. It shows what applies to each factory, sets the due dates, reminds the people responsible and keeps the evidence of each filing.</p>
      <p>ComplyDesk is a tool to organise compliance work. It does not give legal advice.</p>
    </Doc>
  );
}

export function ContactPage() {
  const { name, seller, state } = useSeller();
  return (
    <Doc title="Contact us">
      <p>For help with the app, billing or your account, contact {name}:</p>
      <dl className="facts">
        {seller?.email && <><dt>Email</dt><dd><a href={`mailto:${seller.email}`}>{seller.email}</a></dd></>}
        {seller?.phone && <><dt>Phone</dt><dd><a href={`tel:${seller.phone.replace(/[^+\d]/g, "")}`}>{seller.phone}</a></dd></>}
        {seller?.address && <><dt>Address</dt><dd>{seller.address}{state ? `, ${state}` : ""}</dd></>}
        {seller?.gstin && <><dt>GSTIN</dt><dd>{seller.gstin}</dd></>}
      </dl>
    </Doc>
  );
}

export function TermsPage() {
  const { name, settings } = useSeller();
  return (
    <Doc title="Terms and conditions">
      <p>These terms apply when you use ComplyDesk, provided by {name} (“we”). By creating an account you accept them for your organisation.</p>
      <h2>Your account</h2>
      <p>Give correct details, keep passwords private and add only people you want to have access. You are responsible for what your users do in ComplyDesk.</p>
      <h2>Free demo and plans</h2>
      <p>The free demo lasts {settings?.trialDays ?? 14} days and can be used once per person. Paid plans run for a month or a year from the date of payment. Prices and limits are shown on the pricing section of this website. If we change a price, the new price applies from your next purchase.</p>
      <h2>Renewal</h2>
      <p>Monthly plans renew automatically until you stop them on the Plan and billing page. Yearly plans do not renew by themselves; we remind you before they end.</p>
      <h2>When a plan ends</h2>
      <p>Access pauses {settings?.graceDays ? `${settings.graceDays} days after the last paid day` : "after the last paid day"}. Your records are kept and open again when you renew. You can ask us in writing to delete them.</p>
      <h2>Not legal advice</h2>
      <p>The law lists, due dates and reminders help you organise your work. Laws change and differ by case, so check each requirement against the official gazette or with a professional. You remain responsible for your organisation's compliance.</p>
      <h2>Fair use</h2>
      <p>Do not misuse ComplyDesk, try to reach other customers' data, or copy the law library to sell or publish. We may pause an account that does.</p>
      <h2>Our responsibility</h2>
      <p>We take reasonable care to keep ComplyDesk running and your data safe, but cannot promise it will never be interrupted. To the extent the law allows, our total liability is limited to what you paid us in the previous 12 months.</p>
      <h2>Law</h2>
      <p>These terms are governed by the laws of India.</p>
    </Doc>
  );
}

export function PrivacyPage() {
  const { name } = useSeller();
  return (
    <Doc title="Privacy policy">
      <p>This policy explains what {name} (“we”) does with information in ComplyDesk.</p>
      <h2>What we hold</h2>
      <p>Your name, email, phone number and organisation details; the users, factories and compliance records you add; files you upload as evidence; and a log of actions taken in your account. Card and bank details are entered with Razorpay, our payment provider, and are never stored by us.</p>
      <h2>Why we use it</h2>
      <p>To run ComplyDesk for you, send reminders and login emails, take payments, issue invoices, give support and keep the service secure. We do not sell your information or use it for advertising.</p>
      <h2>Where it is kept</h2>
      <p>Records and files are stored on Google Cloud in Mumbai, India. Sign-in details are handled by Google Firebase Authentication. Payments are handled by Razorpay.</p>
      <h2>Who can see it</h2>
      <p>Only the users you add to your company, and our administrators when needed to support you or keep the service running.</p>
      <h2>Your choices</h2>
      <p>You can ask us to show, correct or delete your personal information, or raise a complaint, through the <Link to="/contact">contact page</Link>. We may keep invoices and payment records for as long as tax law requires.</p>
    </Doc>
  );
}

export function RefundsPage() {
  const { settings } = useSeller();
  return (
    <Doc title="Cancellation and refunds">
      <h2>Cancelling</h2>
      <p>You can stop a monthly plan's automatic renewal at any time on the Plan and billing page. You keep access until the end of the days you have paid for. Yearly plans do not renew by themselves, so there is nothing to cancel.</p>
      <h2>Refunds</h2>
      <p>Please use the free {settings?.trialDays ?? 14}-day demo to decide before you pay. Payments for a period that has started are not refunded, except when you were charged twice, charged the wrong amount, or charged after stopping automatic renewal. In those cases we refund the full extra amount.</p>
      <h2>How to ask</h2>
      <p>Write to us through the <Link to="/contact">contact page</Link> with your invoice number. Approved refunds go back to the original payment method, usually within 5 to 7 working days.</p>
    </Doc>
  );
}
