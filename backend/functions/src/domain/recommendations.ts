/**
 * Deterministic, rule-based compliance recommendations.
 *
 * Each admin-maintained template carries applicability conditions. A template
 * is recommended to a company when its conditions match the company profile or
 * at least one establishment. The result explains which conditions matched.
 * This is configured rule matching, not legal interpretation: administrators
 * remain responsible for reviewing every recommendation.
 */
import { normalizeCode, normalizeLegalReference, normalizeTitle } from "./definitions";
import { evaluateRules, ConditionOutcome } from "./ruleEngine";
import { ComplianceTemplate, DefinitionContent, Facts } from "./types";

export type DuplicateStatus = "NONE" | "DUPLICATE_CODE" | "DUPLICATE_TITLE" | "DUPLICATE_REFERENCE";

export interface ExistingDefinition {
  id: string;
  code: string;
  title: string;
  actName: string;
  ruleName: string;
  section: string;
}

export interface Target {
  /** null = company level. */
  establishmentId: string | null;
  name: string;
  facts: Facts;
}

export interface Recommendation {
  templateId: string;
  templateVersion: number;
  code: string;
  title: string;
  reason: string;
  matchedConditions: string[];
  matchedTargets: Array<{ establishmentId: string | null; name: string }>;
  legalReference: string;
  frequency: string;
  criticality: string;
  duplicateStatus: DuplicateStatus;
  duplicateDefinitionId: string | null;
}

export function detectDuplicate(
  content: Pick<DefinitionContent, "code" | "title" | "actName" | "ruleName" | "section">,
  existing: ExistingDefinition[],
  ignoreId?: string,
): { status: DuplicateStatus; definitionId: string | null } {
  const code = normalizeCode(content.code);
  const title = normalizeTitle(content.title);
  const ref = normalizeLegalReference(content);
  const others = existing.filter((d) => d.id !== ignoreId);
  const byCode = others.find((d) => normalizeCode(d.code) === code);
  if (byCode) return { status: "DUPLICATE_CODE", definitionId: byCode.id };
  const byTitle = others.find((d) => normalizeTitle(d.title) === title);
  if (byTitle) return { status: "DUPLICATE_TITLE", definitionId: byTitle.id };
  // A legal reference only counts as a duplicate when it names a specific section.
  if (content.section && ref) {
    const byRef = others.find((d) => d.section && normalizeLegalReference(d) === ref);
    if (byRef) return { status: "DUPLICATE_REFERENCE", definitionId: byRef.id };
  }
  return { status: "NONE", definitionId: null };
}

export function legalReference(c: Pick<DefinitionContent, "actName" | "lawName" | "ruleName" | "section">): string {
  return [c.actName || c.lawName, c.ruleName, c.section].filter((p) => p && p.trim()).join(", ");
}

export function recommend(
  templates: ComplianceTemplate[],
  targets: Target[],
  existing: ExistingDefinition[],
): Recommendation[] {
  const results: Recommendation[] = [];
  for (const t of templates) {
    if (!t.active) continue;
    const matchedTargets: Array<{ establishmentId: string | null; name: string }> = [];
    const matchedConditions = new Map<string, ConditionOutcome>();
    for (const target of targets) {
      const r = evaluateRules(t.conditions, target.facts);
      if (r.matched) {
        matchedTargets.push({ establishmentId: target.establishmentId, name: target.name });
        for (const m of r.matchedConditions) {
          matchedConditions.set(`${target.name}: ${m.description}`, m);
        }
      }
    }
    if (matchedTargets.length === 0) continue;
    const dup = detectDuplicate(t.content, existing);
    const conditionText = Array.from(matchedConditions.keys());
    const where = matchedTargets.map((m) => m.name).join(", ");
    results.push({
      templateId: t.id,
      templateVersion: t.version,
      code: t.content.code,
      title: t.content.title,
      reason:
        conditionText.length > 0
          ? `Template conditions matched for ${where}.`
          : `Template has no restricting conditions and applies to ${where}.`,
      matchedConditions: conditionText.slice(0, 50),
      matchedTargets,
      legalReference: legalReference(t.content),
      frequency: t.content.frequency,
      criticality: t.content.criticality,
      duplicateStatus: dup.status,
      duplicateDefinitionId: dup.definitionId,
    });
  }
  return results.sort((a, b) => a.code.localeCompare(b.code));
}
