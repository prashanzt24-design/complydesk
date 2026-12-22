import { describe, expect, it } from "vitest";
import { coerceDefinitionContent, validateDefinitionContent } from "../../src/domain/definitions";
import { companyFacts, establishmentFacts } from "../../src/domain/facts";
import { obligationId, planEventObligation, planObligations } from "../../src/domain/obligations";
import { detectDuplicate, recommend } from "../../src/domain/recommendations";
import { ComplianceTemplate, DefinitionContent } from "../../src/domain/types";

export const content = (over: Partial<DefinitionContent> = {}): DefinitionContent => ({
  code: "EPF-ECR", title: "EPF monthly ECR filing", description: "", complianceType: "RETURN",
  lawName: "Labour", actName: "Employees' Provident Funds and Miscellaneous Provisions Act, 1952",
  ruleName: "EPF Scheme, 1952", section: "Para 38", statutoryReferenceId: null, scope: "ESTABLISHMENT",
  frequency: "MONTHLY", criticality: "HIGH", applicability: null,
  dueDateRule: { type: "DAY_OF_MONTH_AFTER_PERIOD_END", day: 15, monthOffset: 1 },
  evidenceRequired: true, evidenceTypes: ["PDF"], makerRequired: true, checkerRequired: true, approverRequired: true,
  eventBased: false, reminderRule: { offsetsDays: [7, 1], escalationDays: [1] },
  effectiveFrom: "2026-04-01", effectiveTo: null, department: null, ...over,
});

const lookups = { complianceTypes: ["RETURN"], scopes: ["COMPANY", "ESTABLISHMENT"], frequencies: ["MONTHLY", "EVENT"], criticalities: ["HIGH"], evidenceTypes: ["PDF", "JPG"] };
const company = { name: "Acme", companyType: "PRIVATE_LIMITED", industry: "Manufacturing", state: "Maharashtra", employeeCount: 60, contractWorkerCount: 25, registrations: ["EPF"], businessActivities: [] };
const est = (id: string, employeeCount: number) => ({ id, name: `Plant ${id}`, establishmentType: "FACTORY", industry: null, state: "Gujarat", city: "Surat", employeeCount, contractWorkerCount: 0, registrations: ["FACTORY_LICENCE"], businessActivities: [] });

describe("definition validation", () => {
  it("accepts a valid definition and coerces input", () => {
    const c = coerceDefinitionContent({ ...content(), code: " epf-ecr " } as any);
    expect(c.code).toBe("EPF-ECR");
    expect(validateDefinitionContent(c, lookups)).toEqual({});
  });
  it("reports field errors", () => {
    const e = validateDefinitionContent(content({ code: "x", title: "", frequency: "WEEKLY", evidenceTypes: [], effectiveTo: "2026-01-01" }), lookups);
    expect(Object.keys(e).sort()).toEqual(["code", "effectiveTo", "evidenceTypes", "frequency", "title"]);
    expect(validateDefinitionContent(content({ eventBased: true }), lookups).dueDateRule).toBeDefined();
  });
});

describe("facts", () => {
  it("merges company and establishment facts", () => {
    const f = establishmentFacts(company, est("a", 30));
    expect(f).toMatchObject({ state: "Gujarat", industry: "Manufacturing", employeeCount: 30, companyEmployeeCount: 60 });
    expect(f.registrations).toEqual(["EPF", "FACTORY_LICENCE"]);
    expect(companyFacts(company).establishmentType).toBeNull();
  });
});

describe("recommendations", () => {
  const template: ComplianceTemplate = {
    id: "T1", version: 2, active: true, content: content({ code: "CLRA-ANNUAL", title: "CLRA annual return", section: "Rule 82" }),
    conditions: { kind: "group", combinator: "AND", children: [{ kind: "condition", field: "contractWorkerCount", operator: "GREATER_THAN_OR_EQUAL", value: 20 }] },
  };
  it("recommends matching templates with reasons", () => {
    const targets = [{ establishmentId: null, name: "Acme (company)", facts: companyFacts(company) }, { establishmentId: "a", name: "Plant a", facts: establishmentFacts(company, est("a", 30)) }];
    const r = recommend([template, { ...template, id: "T2", active: false }], targets, []);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ templateId: "T1", duplicateStatus: "NONE", matchedTargets: [{ establishmentId: null, name: "Acme (company)" }] });
    expect(r[0].matchedConditions[0]).toContain("contractWorkerCount (25)");
    expect(recommend([template], [targets[1]], [])).toHaveLength(0);
  });
  it("detects duplicates by code, title and legal reference", () => {
    const base = { id: "d1", code: "OTHER", title: "Something", actName: "X", ruleName: "", section: "" };
    expect(detectDuplicate(content(), [{ ...base, code: "epf-ecr" }]).status).toBe("DUPLICATE_CODE");
    expect(detectDuplicate(content(), [{ ...base, title: "EPF  Monthly ECR filing!" }]).status).toBe("DUPLICATE_TITLE");
    expect(detectDuplicate(content(), [{ ...base, actName: content().actName, ruleName: "EPF Scheme, 1952", section: "para 38" }]).status).toBe("DUPLICATE_REFERENCE");
    expect(detectDuplicate(content(), [{ ...base, code: "EPF-ECR" }], "d1").status).toBe("NONE");
  });
});

describe("obligation planning", () => {
  const monthly = { code: "MONTHLY", label: "Monthly", periodMonths: 1, anchorMonth: 1, active: true };
  const def = { id: "def1", version: 3, content: content() };
  const targets = [{ establishmentId: "a", establishmentName: "Plant a" }, { establishmentId: "b", establishmentName: "Plant b" }];
  it("plans one obligation per target and period inside the horizon", () => {
    const p = planObligations(def, targets, monthly, { fromDate: "2026-05-01", toDate: "2026-07-31" });
    expect(p).toHaveLength(6);
    expect(p[0]).toMatchObject({ id: "def1__a__2026-04_P1", dueDate: "2026-05-15", definitionVersion: 3 });
    expect(new Set(p.map((x) => x.id)).size).toBe(6);
  });
  it("respects the effective window", () => {
    const d = { ...def, content: content({ effectiveFrom: "2026-06-01", effectiveTo: "2026-06-30" }) };
    expect(planObligations(d, targets.slice(0, 1), monthly, { fromDate: "2026-01-01", toDate: "2026-12-31" }).map((x) => x.period.key)).toEqual(["2026-06/P1"]);
  });
  it("never auto-generates event-based obligations and plans them on demand", () => {
    const e = { ...def, content: content({ eventBased: true, dueDateRule: { type: "DAYS_AFTER_EVENT", days: 2 } }) };
    expect(planObligations(e, targets, monthly, { fromDate: "2026-01-01", toDate: "2026-12-31" })).toEqual([]);
    const o = planEventObligation(e, targets[0], "2026-06-10", "ACC/12");
    expect(o).toMatchObject({ dueDate: "2026-06-12", id: obligationId("def1", "a", "EVT-2026-06-10-ACC12") });
  });
  it("plans a single one-time obligation", () => {
    const once = { code: "ONE_TIME", label: "One time", periodMonths: 0, anchorMonth: 1, active: true };
    const d = { ...def, content: content({ dueDateRule: { type: "DAYS_AFTER_PERIOD_END", days: 30 } }) };
    const p = planObligations(d, targets.slice(0, 1), once, { fromDate: "2026-01-01", toDate: "2026-12-31" });
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ dueDate: "2026-05-01", period: { key: "ONCE" } });
  });
});
