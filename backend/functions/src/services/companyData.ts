/**
 * Loads a company with its establishments and builds the fact sets that
 * applicability rules and recommendation templates are evaluated against.
 */
import { companyFacts, CompanyProfile, EstablishmentProfile, establishmentFacts } from "../domain/facts";
import { Facts } from "../domain/types";
import { db, fail } from "./common";

export interface CompanyContext {
  companyId: string;
  company: CompanyProfile & { status: string; settings?: { dueWindowDays?: number | null; allowDefinitionSelfApproval?: boolean } };
  /** Active establishments only. */
  establishments: EstablishmentProfile[];
}

export interface EvaluationTarget {
  /** null = the company itself. */
  establishmentId: string | null;
  name: string;
  facts: Facts;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export async function loadCompanyContext(companyId: string): Promise<CompanyContext> {
  const [companySnap, estSnap] = await Promise.all([
    db.doc(`companies/${companyId}`).get(),
    db.collection(`companies/${companyId}/establishments`).where("status", "==", "ACTIVE").get(),
  ]);
  if (!companySnap.exists) throw fail.notFound("Company");
  const c = companySnap.data()!;
  const company = {
    name: String(c.name ?? ""),
    companyType: String(c.companyType ?? ""),
    industry: String(c.industry ?? ""),
    state: String(c.state ?? ""),
    employeeCount: num(c.employeeCount),
    contractWorkerCount: num(c.contractWorkerCount),
    registrations: list(c.registrations),
    businessActivities: list(c.businessActivities),
    status: String(c.status ?? "ACTIVE"),
    settings: c.settings ?? {},
  };
  const establishments: EstablishmentProfile[] = estSnap.docs
    .map((d) => {
      const e = d.data();
      return {
        id: d.id,
        name: String(e.name ?? d.id),
        establishmentType: String(e.establishmentType ?? ""),
        industry: (e.industry as string | null) ?? null,
        state: String(e.state ?? ""),
        city: String(e.city ?? ""),
        employeeCount: num(e.employeeCount),
        contractWorkerCount: num(e.contractWorkerCount),
        registrations: list(e.registrations),
        businessActivities: list(e.businessActivities),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return { companyId, company, establishments };
}

/** Company target plus one target per active establishment (used by recommendations). */
export function allTargets(ctx: CompanyContext): EvaluationTarget[] {
  return [
    { establishmentId: null, name: ctx.company.name || "Company", facts: companyFacts(ctx.company) },
    ...ctx.establishments.map((e) => ({ establishmentId: e.id, name: e.name, facts: establishmentFacts(ctx.company, e) })),
  ];
}

/** Targets a definition with the given scope is evaluated against. */
export function targetsForScope(ctx: CompanyContext, scope: "COMPANY" | "ESTABLISHMENT"): EvaluationTarget[] {
  const targets = allTargets(ctx);
  return scope === "COMPANY" ? targets.slice(0, 1) : targets.slice(1);
}
