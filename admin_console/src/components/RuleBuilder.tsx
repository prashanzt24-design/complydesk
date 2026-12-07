/**
 * Visual editor for applicability rules: nested AND / OR groups of
 * conditions over the fields the backend evaluates (APPLICABILITY_FIELDS).
 */
import { APPLICABILITY_FIELDS } from "@domain/facts";
import { RULE_OPERATORS, RuleCondition, RuleGroup, RuleNode, RuleOperator } from "@domain/types";
import { useLookups, LookupKey } from "../lib/lookups";

const OPERATOR_LABELS: Record<RuleOperator, string> = {
  EQUALS: "equals",
  NOT_EQUALS: "does not equal",
  GREATER_THAN: "is greater than",
  GREATER_THAN_OR_EQUAL: "is at least",
  LESS_THAN: "is less than",
  LESS_THAN_OR_EQUAL: "is at most",
  CONTAINS: "contains",
  IS_PRESENT: "is present",
  IS_ABSENT: "is absent",
};

const NUMERIC: RuleOperator[] = ["GREATER_THAN", "GREATER_THAN_OR_EQUAL", "LESS_THAN", "LESS_THAN_OR_EQUAL"];

export const emptyGroup = (): RuleGroup => ({ kind: "group", combinator: "AND", children: [] });

function operatorsFor(type: string): RuleOperator[] {
  if (type === "number") return ["EQUALS", "NOT_EQUALS", ...NUMERIC, "IS_PRESENT", "IS_ABSENT"];
  if (type === "list") return ["CONTAINS", "IS_PRESENT", "IS_ABSENT"];
  return ["EQUALS", "NOT_EQUALS", "CONTAINS", "IS_PRESENT", "IS_ABSENT"];
}

function ConditionRow({ node, onChange, onRemove }: { node: RuleCondition; onChange: (n: RuleCondition) => void; onRemove: () => void }) {
  const { options } = useLookups();
  const field = APPLICABILITY_FIELDS.find((f) => f.field === node.field) ?? APPLICABILITY_FIELDS[0];
  const ops = operatorsFor(field.type);
  const needsValue = node.operator !== "IS_PRESENT" && node.operator !== "IS_ABSENT";
  const lookupOptions = field.lookup ? options(field.lookup as LookupKey) : [];
  return (
    <div className="rule-row">
      <select aria-label="Field" value={node.field} onChange={(e) => {
        const f = APPLICABILITY_FIELDS.find((x) => x.field === e.target.value)!;
        onChange({ kind: "condition", field: f.field, operator: operatorsFor(f.type)[0], value: f.type === "number" ? 0 : "" });
      }}>
        {APPLICABILITY_FIELDS.map((f) => (
          <option key={f.field} value={f.field}>{f.label}</option>
        ))}
      </select>
      <select aria-label="Operator" value={node.operator} onChange={(e) => onChange({ ...node, operator: e.target.value as RuleOperator })}>
        {ops.map((o) => (
          <option key={o} value={o}>{OPERATOR_LABELS[o]}</option>
        ))}
      </select>
      {needsValue &&
        (lookupOptions.length > 0 ? (
          <select aria-label="Value" value={String(node.value ?? "")} onChange={(e) => onChange({ ...node, value: e.target.value })}>
            <option value="">Select…</option>
            {lookupOptions.map((o) => (
              <option key={o.code} value={o.code}>{o.label}</option>
            ))}
          </select>
        ) : (
          <input
            aria-label="Value"
            type={field.type === "number" ? "number" : "text"}
            value={String(node.value ?? "")}
            onChange={(e) => onChange({ ...node, value: field.type === "number" ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value })}
          />
        ))}
      <button type="button" className="icon-btn" aria-label="Remove condition" onClick={onRemove}>×</button>
    </div>
  );
}

function GroupEditor({ group, onChange, onRemove, depth }: { group: RuleGroup; onChange: (g: RuleGroup) => void; onRemove?: () => void; depth: number }) {
  const setChild = (i: number, n: RuleNode) => onChange({ ...group, children: group.children.map((c, j) => (j === i ? n : c)) });
  const removeChild = (i: number) => onChange({ ...group, children: group.children.filter((_, j) => j !== i) });
  return (
    <div className={`rule-group depth-${depth}`}>
      <div className="rule-group-head">
        <span>Match</span>
        <select aria-label="Combine conditions with" value={group.combinator} onChange={(e) => onChange({ ...group, combinator: e.target.value as "AND" | "OR" })}>
          <option value="AND">all of (AND)</option>
          <option value="OR">any of (OR)</option>
        </select>
        <div className="spacer" />
        <button type="button" className="btn text" onClick={() => onChange({ ...group, children: [...group.children, { kind: "condition", field: "employeeCount", operator: "GREATER_THAN_OR_EQUAL", value: 0 }] })}>
          + Condition
        </button>
        {depth < 4 && (
          <button type="button" className="btn text" onClick={() => onChange({ ...group, children: [...group.children, emptyGroup()] })}>
            + Group
          </button>
        )}
        {onRemove && (
          <button type="button" className="icon-btn" aria-label="Remove group" onClick={onRemove}>×</button>
        )}
      </div>
      {group.children.length === 0 && <p className="muted small">No conditions: applies to every {depth === 0 ? "company or establishment in scope" : "case"}.</p>}
      {group.children.map((c, i) =>
        c.kind === "group" ? (
          <GroupEditor key={i} group={c} depth={depth + 1} onChange={(g) => setChild(i, g)} onRemove={() => removeChild(i)} />
        ) : (
          <ConditionRow key={i} node={c} onChange={(n) => setChild(i, n)} onRemove={() => removeChild(i)} />
        ),
      )}
    </div>
  );
}

export function RuleBuilder({ value, onChange, error }: { value: RuleGroup | null; onChange: (g: RuleGroup) => void; error?: string }) {
  return (
    <div className="field">
      <label>Applicability rules</label>
      <GroupEditor group={value ?? emptyGroup()} onChange={onChange} depth={0} />
      {error && <small className="field-error">{error}</small>}
    </div>
  );
}

/** One-line, human-readable summary of a rule tree. */
export function describeRule(rule: RuleGroup | null | undefined): string {
  if (!rule || rule.children.length === 0) return "Applies to all";
  const part = (n: RuleNode): string => {
    if (n.kind === "group") return `(${n.children.map(part).join(n.combinator === "AND" ? " AND " : " OR ")})`;
    const label = APPLICABILITY_FIELDS.find((f) => f.field === n.field)?.label ?? n.field;
    return n.operator === "IS_PRESENT" || n.operator === "IS_ABSENT" ? `${label} ${OPERATOR_LABELS[n.operator]}` : `${label} ${OPERATOR_LABELS[n.operator]} ${String(n.value)}`;
  };
  return rule.children.map(part).join(rule.combinator === "AND" ? " AND " : " OR ");
}

export { RULE_OPERATORS };
