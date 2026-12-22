/** Company dashboard computed from live records (no stored or hardcoded figures). */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { where } from "firebase/firestore";
import { todayInIndia } from "@domain/dates";
import { useCollection } from "../lib/hooks";
import { useLookups } from "../lib/lookups";
import { useSession } from "../lib/session";
import { NeedsCompany, PageHeader } from "../components/Layout";
import { PageState, Select } from "../components/ui";
import type { DefinitionDoc } from "./Definitions";
import type { Obligation } from "./Obligations";

const CLOSED = ["APPROVED", "COMPLETED"];

function financialYearStart(today: string): string {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  return `${m >= 4 ? y : y - 1}-04-01`;
}

export function DashboardPage() {
  return (
    <NeedsCompany>
      <Dashboard />
    </NeedsCompany>
  );
}

function Dashboard() {
  const { companyId } = useSession();
  const { label, options } = useLookups();
  const navigate = useNavigate();
  const today = todayInIndia();
  const [from, setFrom] = useState(financialYearStart(today));
  const defs = useCollection<DefinitionDoc>(`companies/${companyId}/definitions`, [where("status", "==", "ACTIVE")], `${companyId}-active`);
  const applicability = useCollection<{ definitionId: string; applicable: boolean }>(`companies/${companyId}/applicability`, [where("applicable", "==", true)], `${companyId}-app`);
  const obligations = useCollection<Obligation>(`companies/${companyId}/obligations`, [where("dueDate", ">=", from)], `${companyId}-${from}`);

  const stats = useMemo(() => {
    const list = obligations.data.filter((o) => o.status !== "CANCELLED");
    const by = (s: string) => list.filter((o) => o.status === s).length;
    const late = list.filter((o) => o.overdue && !CLOSED.includes(o.status) && o.status !== "REJECTED");
    const dueSoFar = list.filter((o) => o.dueDate <= today);
    const closedOnTime = dueSoFar.filter((o) => CLOSED.includes(o.status)).length;
    const topRank = Math.min(...options("criticalities").map((c) => c.rank ?? 99));
    const critical = new Set(options("criticalities").filter((c) => (c.rank ?? 99) === topRank).map((c) => c.code));
    const establishments = new Map<string, { name: string; total: number; closed: number; late: number }>();
    for (const o of dueSoFar) {
      const key = o.establishmentId ?? "COMPANY";
      const e = establishments.get(key) ?? { name: o.establishmentName ?? "Company level", total: 0, closed: 0, late: 0 };
      e.total++;
      if (CLOSED.includes(o.status)) e.closed++;
      if (o.overdue && !CLOSED.includes(o.status)) e.late++;
      establishments.set(key, e);
    }
    return {
      total: list.length,
      pending: by("PENDING"),
      dueToday: list.filter((o) => o.dueDate === today && !CLOSED.includes(o.status)).length,
      overdue: late.length,
      inProgress: by("IN_PROGRESS") + by("RETURNED"),
      submitted: by("SUBMITTED"),
      underReview: by("UNDER_REVIEW"),
      approved: by("APPROVED"),
      completed: by("COMPLETED"),
      percent: dueSoFar.length ? Math.round((closedOnTime / dueSoFar.length) * 100) : null,
      dueSoFar: dueSoFar.length,
      criticalOverdue: late.filter((o) => critical.has(o.criticality)).length,
      establishments: [...establishments.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
  }, [obligations.data, options, today]);

  const applicableDefs = new Set(applicability.data.map((a) => a.definitionId));
  const tile = (title: string, value: string | number, hint?: string, onClick?: () => void) => (
    <button className="tile" onClick={onClick} disabled={!onClick}>
      <span className="tile-value">{value}</span>
      <span className="tile-label">{title}</span>
      {hint && <small className="muted">{hint}</small>}
    </button>
  );

  return (
    <>
      <PageHeader title="Dashboard" subtitle={`Figures are calculated from live records. Today is ${today} (IST).`} />
      <div className="filters">
        <Select
          label="Obligations due from"
          value={from}
          onChange={(v) => setFrom(v || financialYearStart(today))}
          placeholder="This financial year"
          options={[
            { value: financialYearStart(today), label: "This financial year" },
            { value: `${Number(financialYearStart(today).slice(0, 4)) - 1}-04-01`, label: "Last and this financial year" },
          ]}
        />
      </div>
      <PageState state={obligations}>
        {() => (
          <>
            <div className="tiles">
              {tile("Active definitions", defs.data.length, `${defs.data.filter((d) => applicableDefs.has(d.id)).length} applicable`, () => navigate("/definitions"))}
              {tile("Total obligations", stats.total, undefined, () => navigate("/obligations"))}
              {tile("Compliance", stats.percent === null ? "—" : `${stats.percent}%`, `${stats.dueSoFar} due so far`)}
              {tile("Due today", stats.dueToday)}
              {tile("Overdue", stats.overdue)}
              {tile("Critical overdue", stats.criticalOverdue, label("criticalities", options("criticalities").sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0]?.code))}
              {tile("Pending", stats.pending)}
              {tile("In progress", stats.inProgress, "Including returned")}
              {tile("Submitted", stats.submitted)}
              {tile("Under review", stats.underReview)}
              {tile("Approved", stats.approved)}
              {tile("Completed", stats.completed)}
            </div>
            <section className="card">
              <h2>Establishment-wise performance</h2>
              {stats.establishments.length === 0 ? (
                <p className="muted">No obligations due yet in this period.</p>
              ) : (
                <table>
                  <thead><tr><th>Establishment</th><th>Due so far</th><th>Closed</th><th>Late</th><th>Compliance</th></tr></thead>
                  <tbody>
                    {stats.establishments.map((e) => (
                      <tr key={e.name}>
                        <td>{e.name}</td>
                        <td>{e.total}</td>
                        <td>{e.closed}</td>
                        <td>{e.late}</td>
                        <td>
                          <div className="bar" role="img" aria-label={`${Math.round((e.closed / e.total) * 100)}%`}>
                            <span style={{ width: `${Math.round((e.closed / e.total) * 100)}%` }} />
                          </div>
                          {Math.round((e.closed / e.total) * 100)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        )}
      </PageState>
    </>
  );
}
