import { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { orderBy } from "firebase/firestore";
import { signOut } from "firebase/auth";
import { auth } from "../lib/firebase";
import { useCollection } from "../lib/hooks";
import { useSession } from "../lib/session";

interface NavItem {
  to: string;
  label: string;
  superOnly?: boolean;
  needsCompany?: boolean;
}

const NAV: Array<{ section: string; items: NavItem[] }> = [
  { section: "Overview", items: [{ to: "/", label: "Dashboard", needsCompany: true }] },
  {
    section: "Organisation",
    items: [
      { to: "/companies", label: "Company management" },
      { to: "/users", label: "Users and roles", needsCompany: true },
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
  const { profile, user, isSuperAdmin, companyId } = useSession();
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">ComplyDesk</div>
        <CompanySwitcher />
        <nav aria-label="Main">
          {NAV.map((s) => {
            const items = s.items.filter((i) => (!i.superOnly || isSuperAdmin) && (!i.needsCompany || companyId));
            if (items.length === 0) return null;
            return (
              <div key={s.section} className="nav-section">
                <div className="nav-title">{s.section}</div>
                {items.map((i) => (
                  <NavLink key={i.to} to={i.to} end={i.to === "/"}>
                    {i.label}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="who">
          <div>{profile?.displayName || user?.email}</div>
          <small className="muted">{isSuperAdmin ? "Super Admin" : "Company Admin"}</small>
          <button className="btn text" onClick={() => signOut(auth)}>
            Sign out
          </button>
        </div>
      </aside>
      <main className="content">{children}</main>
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
