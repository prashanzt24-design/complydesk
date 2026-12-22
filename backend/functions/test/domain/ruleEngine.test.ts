import { describe, expect, it } from "vitest";
import { evaluateRules, validateRuleGroup } from "../../src/domain/ruleEngine";
import { RuleGroup } from "../../src/domain/types";

const facts = {
  employeeCount: 25,
  state: "Maharashtra",
  industry: "Manufacturing",
  registrations: ["FACTORY_LICENCE", "EPF"],
  gstin: "",
  establishmentType: "FACTORY",
};

const g = (combinator: "AND" | "OR", ...children: RuleGroup["children"]): RuleGroup => ({ kind: "group", combinator, children });
const c = (field: string, operator: any, value?: any) => ({ kind: "condition" as const, field, operator, value });

describe("rule engine", () => {
  it("supports every operator", () => {
    const cases: Array<[any, boolean]> = [
      [c("state", "EQUALS", "maharashtra"), true],
      [c("state", "NOT_EQUALS", "Karnataka"), true],
      [c("employeeCount", "GREATER_THAN", 25), false],
      [c("employeeCount", "GREATER_THAN_OR_EQUAL", 25), true],
      [c("employeeCount", "LESS_THAN", 26), true],
      [c("employeeCount", "LESS_THAN_OR_EQUAL", 24), false],
      [c("registrations", "CONTAINS", "epf"), true],
      [c("industry", "CONTAINS", "manufact"), true],
      [c("registrations", "IS_PRESENT"), true],
      [c("gstin", "IS_PRESENT"), false],
      [c("gstin", "IS_ABSENT"), true],
      [c("missing", "IS_ABSENT"), true],
      [c("missing", "EQUALS", "x"), false],
      [c("missing", "GREATER_THAN", 1), false],
    ];
    for (const [cond, expected] of cases) {
      expect(evaluateRules(g("AND", cond), facts).matched, JSON.stringify(cond)).toBe(expected);
    }
  });

  it("evaluates nested AND / OR groups and explains matches", () => {
    const rule = g("AND", c("establishmentType", "EQUALS", "FACTORY"), g("OR", c("employeeCount", "GREATER_THAN_OR_EQUAL", 20), c("registrations", "CONTAINS", "ESI")));
    const r = evaluateRules(rule, facts);
    expect(r.matched).toBe(true);
    expect(r.matchedConditions.map((m) => m.field)).toEqual(["establishmentType", "employeeCount"]);
    expect(r.unmatchedConditions.map((m) => m.field)).toEqual(["registrations"]);
    expect(evaluateRules(g("AND", c("employeeCount", "GREATER_THAN", 100), rule), facts).matched).toBe(false);
  });

  it("treats null rule and empty groups as applicable", () => {
    expect(evaluateRules(null, facts).matched).toBe(true);
    expect(evaluateRules(g("AND"), facts).matched).toBe(true);
  });

  it("validates rule structure", () => {
    expect(validateRuleGroup(g("AND", c("employeeCount", "GREATER_THAN", 10)), ["employeeCount"])).toEqual([]);
    expect(validateRuleGroup(g("AND", c("employeeCount", "GREATER_THAN", "ten")))).toHaveLength(1);
    expect(validateRuleGroup(g("AND", c("foo", "EQUALS", "x")), ["employeeCount"])[0]).toContain("unknown field");
    expect(validateRuleGroup(g("AND", c("state", "BOGUS", "x")))[0]).toContain("unsupported operator");
    expect(validateRuleGroup(g("AND", c("state", "EQUALS")))[0]).toContain("value is required");
    expect(validateRuleGroup({ kind: "group", combinator: "XOR", children: [] })[0]).toContain("combinator");
  });
});
