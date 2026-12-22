import { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { orderBy } from "firebase/firestore";
import type { Timestamp } from "firebase/firestore";
import { accountState } from "@domain/billing";
import { diffDays, todayInIndia } from "@domain/dates";
import { signOut } from "firebase/auth";
import { auth } from "../lib/firebase";
import { useCollection, useDocument } from "../lib/hooks";
import { useSession } from "../lib/session";

interface NavItem {
  to: string;
  label: string;
  superOnly?: boolean;
  ownerOnly?: boolean;
  needsCompany?: boolean;
}

const NAV: Array<{ section: string; items: NavItem[] }> = [
  {
    section: "Business",
    items: [
      { to: "/business", label: "My business", superOnly: true },
      { to: "/business/customers", label: "Customers", superOnly: true },
      { to: "/business/payments", label: "Payments", superOnly: true },
      { to: "/business/settings", label: "Prices and settings", superOnly: true },
    ],
  },
  { section: "Overview", items: [{ to: "/", label: "Dashboard", needsCompany: true }] },
  {
    section: "Organisation",
    items: [
      { to: "/companies", label: "Company management" },
      { to: "/users", label: "Users and roles", needsCompany: true },
      { to: "/billing", label: "Plan and billing", ownerOnly: true },
    ],
  },
  {
    section: "Compliance",
    items: [
      { to: "/definitions", label: "Compliance definitions", needsCompany: true },
      { to: "/approvals", label: "Definition approvals", needsCompany: true },
      { to: "/rules", label: "Applicability", needsCompany: true },
      { to: "/recommendations", label: "Recommendations", needsCompany: true },
      { to: "/obligations", label: "Obligations", needsCompany: true },
      { to: "/workflow", label: "Workflow configuration", needsCompany: true },
    ],
  },
  {
    section: "Platform",
    items: [
      { to: "/templates", label: "Compliance templates", superOnly: true },
      { to: "/references", label: "Statutory references", superOnly: true },
      { to: "/config/lookups", label: "Frequency, criticality and lists", superOnly: true },
      { to: "/config/system", label: "Due dates and system settings", superOnly: true },
      { to: "/config/notifications", label: "Notification settings", superOnly: true },
    ],
  },
  {
    section: "Records",
    items: [
      { to: "/import-export", label: "Import and export", needsCompany: true },
      { to: "/audit", label: "Audit log" },
    ],
  },
];

function CompanySwitcher() {
  const { profile, isSuperAdmin, companyId, setCompanyId } = useSession();
  const all = useCollection<{ name: string; status: string }>(isSuperAdmin ? "companies" : null, [orderBy("name")], "all");
  const mine = Object.entries(profile?.memberships ?? {})
    .filter(([, m]) => m.active !== false && m.roles?.includes("COMPANY_ADMIN"))
    .map(([id, m]) => ({ id, name: m.companyName }));
  const options = isSuperAdmin ? all.data.map((c) => ({ id: c.id, name: `${c.name}${c.status === "INACTIVE" ? " (inactive)" : ""}` })) : mine;
  return (
    <div className="company-switch">
      <label htmlFor="company">Company</label>
      <select id="company" value={companyId ?? ""} onChange={(e) => setCompanyId(e.target.value || null)}>
        <option value="">{options.length ? "Select a company…" : "No companies"}</option>
        {options.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { profile, user, isSuperAdmin, companyId, account } = useSession();
  const { pathname } = useLocation();
  const company = useDocument<{ billing?: { accountId: string; accessUntil: Timestamp } }>(companyId && !isSuperAdmin ? `companies/${companyId}` : null);
  const until = company.data?.billing?.accessUntil;
  const closed = !!until && until.toMillis() <= Date.now();
  const billingPage = pathname === "/billing" || pathname.startsWith("/invoice/");
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">ComplyDesk</div>
        <CompanySwitcher />
        <nav aria-label="Main">
          {NAV.map((s) => {
            const items = s.items.filter((i) => (!i.superOnly || isSuperAdmin) && (!i.ownerOnly || account) && (!i.needsCompany || (companyId && !closed)));
            if (items.length === 0) return null;
            return (
              <div key={s.section} className="nav-section">
                <div className="nav-title">{s.section}</div>
                {items.map((i) => (
                  <NavLink key={i.to} to={i.to} end={i.to === "/" || i.to === "/business"}>
                    {i.label}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="who">
          <div>{profile?.displayName || user?.email}</div>
          <small className="muted">{isSuperAdmin ? "Super Admin" : account ? "Account owner" : "Company Admin"}</small>
          <button className="btn text" onClick={() => signOut(auth)}>
            Sign out
          </button>
        </div>
      </aside>
      <main className="content">
        {!billingPage && !closed && <PlanReminder />}
        {closed && !billingPage ? <PlanEnded owner={company.data?.billing?.accountId === user?.uid} /> : children}
      </main>
    </div>
  );
}

/** Tells the account owner when the demo or plan is about to end. */
function PlanReminder() {
  const { account } = useSession();
  if (!account || account.autoRenew?.status === "ACTIVE") return null;
  const today = todayInIndia();
  const left = diffDays(today, account.periodEnd);
  const demo = account.plan === "DEMO";
  if (accountState(account, today, 0) === "PAUSED" || left > (demo ? 14 : 15)) return null;
  const when = left < 0 ? "has ended" : left === 0 ? "ends today" : `ends in ${left} day${left === 1 ? "" : "s"}`;
  return (
    <div className={`banner ${left <= 3 ? "warning" : "info"}`} role="status">
      <div>Your {demo ? "free demo" : "plan"} {when}. <Link to="/billing">{demo ? "Choose a plan" : "Renew now"}</Link></div>
    </div>
  );
}

function PlanEnded({ owner }: { owner: boolean }) {
  return (
    <div className="state empty">
      <strong>This company's ComplyDesk access has ended</strong>
      <div>All records are safe and open again as soon as the plan is renewed.</div>
      {owner ? <Link className="btn primary" to="/billing">See plans and pay</Link> : <div>Ask the person who set up ComplyDesk for your company to renew it.</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      <div className="actions">{actions}</div>
    </header>
  );
}

export function NeedsCompany({ children }: { children: ReactNode }) {
  const { companyId } = useSession();
  if (!companyId) return <div className="state empty">Select a company in the sidebar to continue.</div>;
  return <>{children}</>;
}
