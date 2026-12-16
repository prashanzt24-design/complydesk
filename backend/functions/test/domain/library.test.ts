import { describe, expect, it } from "vitest";
import { dueDateForPeriod, periodsBetween } from "../../src/domain/dates";
import { CODE_PATTERN, validateDefinitionContent } from "../../src/domain/definitions";
import { APPLICABILITY_FIELD_NAMES, establishmentFacts } from "../../src/domain/facts";
import { LIBRARY_LOOKUP_ADDITIONS, LIBRARY_REFERENCES, LIBRARY_TEMPLATES } from "../../src/domain/library/factoryLibrary";
import { evaluateRules, validateRuleGroup } from "../../src/domain/ruleEngine";
import { FrequencyConfig } from "../../src/domain/types";
import { DEFAULT_LOOKUPS } from "../../src/scripts/defaultLookups";

const codes = (items: ReadonlyArray<{ code: string }>) => items.map((i) => i.code);
const lookupCodes = {
  complianceTypes: codes(DEFAULT_LOOKUPS.complianceTypes),
  scopes: codes(DEFAULT_LOOKUPS.scopes),
  frequencies: codes(DEFAULT_LOOKUPS.frequencies),
  criticalities: codes(DEFAULT_LOOKUPS.criticalities),
  evidenceTypes: codes(DEFAULT_LOOKUPS.evidenceTypes),
};
const states = codes(DEFAULT_LOOKUPS.states);
const byCode = (code: string) => LIBRARY_TEMPLATES.find((t) => t.content.code === code)!;
const freq = (code: string) => DEFAULT_LOOKUPS.frequencies.find((f) => f.code === code) as unknown as FrequencyConfig;

function dues(code: string, from: string, to: string): string[] {
  const t = byCode(code);
  return periodsBetween(freq(t.content.frequency), from, to).map((p) => dueDateForPeriod(t.content.dueDateRule, p));
}

const company = { name: "Acme", companyType: "PVT_LTD", industry: "MANUFACTURING", state: "GJ", employeeCount: 300, contractWorkerCount: 60, registrations: [], businessActivities: [] };
const factory = (state: string, employeeCount: number, businessActivities: string[] = []) => ({
  id: "e1", name: "Plant", establishmentType: "FACTORY", industry: null, state, city: "", employeeCount, contractWorkerCount: 60, registrations: [], businessActivities,
});
const matching = (state: string, employees: number, activities: string[] = []) =>
  LIBRARY_TEMPLATES.filter((t) => evaluateRules(t.conditions, establishmentFacts(company, factory(state, employees, activities))).matched).map((t) => t.content.code);

describe("factory compliance library", () => {
  it("has unique, valid codes and ids", () => {
    const all = LIBRARY_TEMPLATES.map((t) => t.content.code);
    expect(new Set(all).size).toBe(all.length);
    expect(all.every((c) => CODE_PATTERN.test(c))).toBe(true);
    const refIds = LIBRARY_REFERENCES.map((r) => r.id);
    expect(new Set(refIds).size).toBe(refIds.length);
    expect(LIBRARY_TEMPLATES.length).toBeGreaterThanOrEqual(40);
  });

  it("validates every template against the default lookups", () => {
    for (const t of LIBRARY_TEMPLATES) {
      expect(validateDefinitionContent(t.content, lookupCodes), t.content.code).toEqual({});
      expect(validateRuleGroup(t.conditions, APPLICABILITY_FIELD_NAMES), t.content.code).toEqual([]);
      expect(LIBRARY_REFERENCES.some((r) => r.id === t.content.statutoryReferenceId), t.content.code).toBe(true);
    }
  });

  it("uses only lookup codes present in the default lookups", () => {
    for (const [key, items] of Object.entries(LIBRARY_LOOKUP_ADDITIONS)) {
      const have = codes((DEFAULT_LOOKUPS as unknown as Record<string, Array<{ code: string }>>)[key]);
      for (const i of items) expect(have, `${key}.${i.code}`).toContain(i.code);
    }
    for (const r of [...LIBRARY_REFERENCES, ...LIBRARY_TEMPLATES]) {
      if (r.jurisdiction !== "CENTRAL") expect(states).toContain(r.jurisdiction);
    }
  });

  it("references https sources only", () => {
    expect(LIBRARY_REFERENCES.every((r) => r.sourceUrl.startsWith("https://"))).toBe(true);
  });

  it("recommends state items only in their own state", () => {
    const gj = matching("GJ", 300);
    const mh = matching("MH", 300);
    expect(gj).toContain("GJ-FACTORY-LICENCE");
    expect(gj.some((c) => c.startsWith("MH-"))).toBe(false);
    expect(mh).toContain("MH-FIRE-FORM-B");
    expect(mh.some((c) => c.startsWith("GJ-"))).toBe(false);
    for (const list of [gj, mh]) expect(list).toEqual(expect.arrayContaining(["COW-WAGE-PAYMENT", "SS-EPF-MONTHLY", "IR-STANDING-ORDERS", "OSH-REGISTRATION"]));
  });

  it("applies employee thresholds and business activities", () => {
    const small = matching("GJ", 15);
    expect(small).toContain("SS-ESI-MONTHLY");
    expect(small).not.toContain("SS-EPF-MONTHLY");
    expect(small).not.toContain("OSH-CANTEEN");
    expect(small).not.toContain("BOILER-CERT-RENEWAL");
    expect(matching("GJ", 15, ["BOILER"])).toContain("BOILER-CERT-RENEWAL");
    expect(matching("MH", 260)).toContain("OSH-SAFETY-COMMITTEE");
    expect(matching("MH", 260)).not.toContain("OSH-SAFETY-OFFICER");
    expect(matching("MH", 260, ["HAZARDOUS_PROCESS"])).toContain("OSH-SAFETY-OFFICER");
  });

  it("does not recommend factory items for other establishment types", () => {
    const shop = { ...factory("GJ", 300), establishmentType: "OFFICE" };
    expect(LIBRARY_TEMPLATES.filter((t) => evaluateRules(t.conditions, establishmentFacts(company, shop)).matched)).toEqual([]);
  });

  it("computes the expected statutory due dates", () => {
    expect(dues("MH-LWF-HALF-YEARLY", "2027-01-01", "2027-12-31")).toEqual(["2027-07-15", "2028-01-15"]);
    expect(dues("GJ-LWF-HALF-YEARLY", "2027-01-01", "2027-12-31")).toEqual(["2027-07-31", "2028-01-31"]);
    // 30 Apr 2028 is a Sunday, so it moves to the previous working day.
    expect(dues("GJ-HEALTH-CHECKUP", "2027-01-01", "2028-12-31")).toEqual(["2027-04-30", "2028-04-29"]);
    expect(dues("MH-FACTORY-HALF-YEARLY", "2027-01-01", "2028-12-31")).toEqual(["2027-07-31", "2028-07-31"]);
    expect(dues("MH-SS-ANNUAL-RETURN", "2027-01-01", "2028-12-31")).toEqual(["2028-02-29", "2029-02-28"]);
    expect(dues("GJ-SS-ANNUAL-RETURN", "2027-01-01", "2027-12-31")).toEqual(["2028-02-01"]);
    expect(dues("GJ-OSH-ANNUAL-RETURN", "2027-01-01", "2027-12-31")).toEqual(["2028-02-01"]);
    expect(dues("POSH-ANNUAL-REPORT", "2027-01-01", "2027-12-31")).toEqual(["2028-01-31"]);
    expect(dues("GJ-EMPLOYMENT-RETURN", "2027-01-01", "2027-12-31")).toEqual(["2028-05-31"]);
    expect(dues("COW-BONUS", "2026-04-01", "2027-03-31")).toEqual(["2027-11-30"]);
    expect(dues("ENV-STATEMENT", "2026-04-01", "2027-03-31")).toEqual(["2027-09-30"]);
    expect(dues("ENV-HW-ANNUAL-RETURN", "2026-04-01", "2027-03-31")).toEqual(["2027-06-30"]);
    expect(dues("COW-WAGE-PAYMENT", "2027-03-01", "2027-03-31")).toEqual(["2027-04-07"]);
    // 7 Feb 2027 is a Sunday, so wages fall due on Saturday the 6th.
    expect(dues("COW-WAGE-PAYMENT", "2027-01-01", "2027-01-31")).toEqual(["2027-02-06"]);
  });
});
