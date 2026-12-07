/**
 * Deterministic applicability rule engine.
 *
 * Evaluates admin-configured rule groups (AND / OR, nested) against a set of
 * facts. The engine does not interpret law: it only compares facts against the
 * conditions an administrator configured, and reports exactly which conditions
 * matched so every decision is explainable.
 */
import { Facts, FactValue, RULE_OPERATORS, RuleCondition, RuleGroup, RuleNode } from "./types";

export interface ConditionOutcome {
  field: string;
  operator: string;
  expected: string | number | boolean | null;
  actual: FactValue;
  matched: boolean;
  /** Human-readable description, e.g. "employeeCount (25) >= 20". */
  description: string;
}

export interface EvaluationResult {
  matched: boolean;
  matchedConditions: ConditionOutcome[];
  unmatchedConditions: ConditionOutcome[];
}

const OPERATOR_SYMBOL: Record<string, string> = {
  EQUALS: "=",
  NOT_EQUALS: "≠",
  GREATER_THAN: ">",
  GREATER_THAN_OR_EQUAL: "≥",
  LESS_THAN: "<",
  LESS_THAN_OR_EQUAL: "≤",
  CONTAINS: "contains",
  IS_PRESENT: "is present",
  IS_ABSENT: "is absent",
};

function normalize(value: unknown): string {
  return String(value).trim().toLowerCase();
}

function isPresent(value: FactValue): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function equalsValue(actual: FactValue, expected: unknown): boolean {
  if (Array.isArray(actual)) return actual.some((a) => normalize(a) === normalize(expected));
  if (actual === null || actual === undefined) return false;
  const an = toNumber(actual);
  const en = toNumber(expected);
  if (an !== null && en !== null) return an === en;
  if (typeof actual === "boolean" || typeof expected === "boolean") return normalize(actual) === normalize(expected);
  return normalize(actual) === normalize(expected);
}

function compareNumbers(actual: FactValue, expected: unknown, cmp: (a: number, b: number) => boolean): boolean {
  const a = toNumber(actual as unknown);
  const b = toNumber(expected);
  if (a === null || b === null) return false;
  return cmp(a, b);
}

export function evaluateCondition(condition: RuleCondition, facts: Facts): ConditionOutcome {
  const actual = facts[condition.field];
  const expected = condition.value ?? null;
  let matched: boolean;
  switch (condition.operator) {
    case "EQUALS":
      matched = equalsValue(actual, expected);
      break;
    case "NOT_EQUALS":
      // A missing fact is "not equal" to any configured value.
      matched = !equalsValue(actual, expected);
      break;
    case "GREATER_THAN":
      matched = compareNumbers(actual, expected, (a, b) => a > b);
      break;
    case "GREATER_THAN_OR_EQUAL":
      matched = compareNumbers(actual, expected, (a, b) => a >= b);
      break;
    case "LESS_THAN":
      matched = compareNumbers(actual, expected, (a, b) => a < b);
      break;
    case "LESS_THAN_OR_EQUAL":
      matched = compareNumbers(actual, expected, (a, b) => a <= b);
      break;
    case "CONTAINS":
      if (Array.isArray(actual)) matched = actual.some((a) => normalize(a) === normalize(expected));
      else if (typeof actual === "string") matched = normalize(actual).includes(normalize(expected));
      else matched = false;
      break;
    case "IS_PRESENT":
      matched = isPresent(actual);
      break;
    case "IS_ABSENT":
      matched = !isPresent(actual);
      break;
    default:
      throw new Error(`Unsupported operator: ${String((condition as RuleCondition).operator)}`);
  }
  const shownActual = Array.isArray(actual) ? `[${actual.join(", ")}]` : String(actual ?? "—");
  const description =
    condition.operator === "IS_PRESENT" || condition.operator === "IS_ABSENT"
      ? `${condition.field} ${OPERATOR_SYMBOL[condition.operator]} (value: ${shownActual})`
      : `${condition.field} (${shownActual}) ${OPERATOR_SYMBOL[condition.operator]} ${String(expected)}`;
  return { field: condition.field, operator: condition.operator, expected, actual: actual ?? null, matched, description };
}

/**
 * Evaluates a rule tree. An empty group matches (no restrictions configured);
 * a null rule means "applies to everyone".
 */
export function evaluateRules(rule: RuleGroup | null, facts: Facts): EvaluationResult {
  if (!rule) return { matched: true, matchedConditions: [], unmatchedConditions: [] };
  const matchedConditions: ConditionOutcome[] = [];
  const unmatchedConditions: ConditionOutcome[] = [];
  const matched = evalNode(rule, facts, matchedConditions, unmatchedConditions);
  return { matched, matchedConditions, unmatchedConditions };
}

function evalNode(node: RuleNode, facts: Facts, ok: ConditionOutcome[], ko: ConditionOutcome[]): boolean {
  if (node.kind === "condition") {
    const outcome = evaluateCondition(node, facts);
    (outcome.matched ? ok : ko).push(outcome);
    return outcome.matched;
  }
  if (node.children.length === 0) return true;
  // Every child is evaluated (no short-circuit) so the explanation is complete.
  const results = node.children.map((child) => evalNode(child, facts, ok, ko));
  return node.combinator === "AND" ? results.every(Boolean) : results.some(Boolean);
}

/** Structural validation of an admin-supplied rule tree. Returns error messages. */
export function validateRuleGroup(rule: unknown, allowedFields?: string[], path = "rule", depth = 0): string[] {
  const errors: string[] = [];
  if (depth > 5) return [`${path}: rules may be nested at most 5 levels deep`];
  if (typeof rule !== "object" || rule === null) return [`${path}: must be an object`];
  const r = rule as Record<string, unknown>;
  if (r.kind === "group") {
    if (r.combinator !== "AND" && r.combinator !== "OR") errors.push(`${path}: combinator must be AND or OR`);
    if (!Array.isArray(r.children)) {
      errors.push(`${path}: children must be a list`);
    } else {
      if (r.children.length > 50) errors.push(`${path}: at most 50 conditions per group`);
      r.children.forEach((c, i) => errors.push(...validateRuleGroup(c, allowedFields, `${path}.children[${i}]`, depth + 1)));
    }
  } else if (r.kind === "condition") {
    if (typeof r.field !== "string" || r.field.trim() === "") errors.push(`${path}: field is required`);
    else if (allowedFields && !allowedFields.includes(r.field)) errors.push(`${path}: unknown field "${r.field}"`);
    if (!RULE_OPERATORS.includes(r.operator as never)) errors.push(`${path}: unsupported operator "${String(r.operator)}"`);
    const needsValue = r.operator !== "IS_PRESENT" && r.operator !== "IS_ABSENT";
    if (needsValue && (r.value === undefined || r.value === null || r.value === "")) errors.push(`${path}: value is required`);
    if (
      ["GREATER_THAN", "GREATER_THAN_OR_EQUAL", "LESS_THAN", "LESS_THAN_OR_EQUAL"].includes(String(r.operator)) &&
      toNumber(r.value) === null
    ) {
      errors.push(`${path}: numeric comparison requires a numeric value`);
    }
  } else {
    errors.push(`${path}: kind must be "group" or "condition"`);
  }
  return errors;
}
