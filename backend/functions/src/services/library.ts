/**
 * Loads the built-in factory compliance library (domain/library) into the
 * platform masters: config/lookups additions, statutoryReferences and
 * complianceTemplates. Used by the Super Admin callable and the seed script.
 *
 * Items are stored under their library ids, so loading again is safe:
 *   - a missing item is created;
 *   - with `update`, an item that is still exactly as the library loaded it
 *     (never saved from the Admin console, so `customized` is not set) is
 *     refreshed to the current library content;
 *   - anything a Super Admin has edited is left alone.
 */
import { FieldValue } from "firebase-admin/firestore";
import { normalizeCode, validateDefinitionContent } from "../domain/definitions";
import { APPLICABILITY_FIELD_NAMES } from "../domain/facts";
import { LIBRARY_LOOKUP_ADDITIONS, LIBRARY_REFERENCES, LIBRARY_TEMPLATES, LIBRARY_VERSION } from "../domain/library/factoryLibrary";
import { validateRuleGroup } from "../domain/ruleEngine";
import { Caller } from "./access";
import { writeAudit } from "./audit";
import { db, fail } from "./common";
import { loadLookups, lookupCodes, Lookups } from "./config";

type Actor = Caller | { uid: string; email: string };

export interface LibraryLoadResult {
  libraryVersion: string;
  lookupsAdded: string[];
  references: { created: number; updated: number; unchanged: number };
  templates: { created: number; updated: number; unchanged: number };
  skipped: Array<{ id: string; reason: string }>;
}

/** Adds the lookup items the library needs, keeping every existing item as it is. */
async function addMissingLookups(actor: Actor): Promise<string[]> {
  const ref = db.doc("config/lookups");
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw fail.conflict("Platform configuration has not been set up. Run the seed or save the lookups first.");
    const data = snap.data() ?? {};
    const added: string[] = [];
    const patch: Record<string, unknown> = {};
    for (const [key, items] of Object.entries(LIBRARY_LOOKUP_ADDITIONS)) {
      const current = (Array.isArray(data[key]) ? data[key] : []) as Array<{ code: string }>;
      const missing = items.filter((i) => !current.some((c) => c.code === i.code));
      if (!missing.length) continue;
      patch[key] = [...current, ...missing];
      added.push(...missing.map((m) => `${key}.${m.code}`));
    }
    if (added.length) {
      tx.set(ref, { ...patch, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid }, { merge: true });
      writeAudit(tx, actor, { action: "LOOKUPS_UPDATED", recordType: "config", recordId: "lookups", companyId: null, next: { added }, reason: `Compliance library ${LIBRARY_VERSION}` });
    }
    return added;
  });
}

const stateCodes = (l: Lookups) => l.states.map((s) => s.code);

export async function loadComplianceLibrary(actor: Actor, opts: { update: boolean }): Promise<LibraryLoadResult> {
  const result: LibraryLoadResult = {
    libraryVersion: LIBRARY_VERSION,
    lookupsAdded: await addMissingLookups(actor),
    references: { created: 0, updated: 0, unchanged: 0 },
    templates: { created: 0, updated: 0, unchanged: 0 },
    skipped: [],
  };
  const lookups = await loadLookups();
  const codes = lookupCodes(lookups);
  const states = stateCodes(lookups);
  const library = { version: LIBRARY_VERSION, loadedAt: FieldValue.serverTimestamp() };

  for (const r of LIBRARY_REFERENCES) {
    if (r.jurisdiction !== "CENTRAL" && !states.includes(r.jurisdiction)) {
      result.skipped.push({ id: r.id, reason: `State ${r.jurisdiction} is not in the states list` });
      continue;
    }
    const { id, ...data } = r;
    const ref = db.doc(`statutoryReferences/${id}`);
    const outcome = await db.runTransaction(async (tx): Promise<"created" | "updated" | "unchanged"> => {
      const before = await tx.get(ref);
      if (before.exists && (!opts.update || before.get("customized") === true)) return "unchanged";
      tx.set(ref, { ...data, active: before.exists ? before.get("active") !== false : true, library, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid });
      writeAudit(tx, actor, { action: before.exists ? "STATUTORY_REFERENCE_UPDATED" : "STATUTORY_REFERENCE_CREATED", recordType: "statutoryReference", recordId: id, companyId: null, previous: before.data() ?? null, next: data, reason: `Compliance library ${LIBRARY_VERSION}` });
      return before.exists ? "updated" : "created";
    });
    result.references[outcome]++;
  }

  const col = db.collection("complianceTemplates");
  for (const t of LIBRARY_TEMPLATES) {
    const errors = Object.values(validateDefinitionContent(t.content, codes));
    errors.push(...validateRuleGroup(t.conditions, APPLICABILITY_FIELD_NAMES));
    if (t.jurisdiction !== "CENTRAL" && !states.includes(t.jurisdiction)) errors.push(`State ${t.jurisdiction} is not in the states list`);
    if (errors.length) {
      result.skipped.push({ id: t.id, reason: errors.slice(0, 3).join("; ") });
      continue;
    }
    const ref = col.doc(t.id);
    const outcome = await db.runTransaction(async (tx): Promise<"created" | "updated" | "unchanged" | "duplicate"> => {
      const [before, dupe] = await Promise.all([tx.get(ref), tx.get(col.where("content.code", "==", normalizeCode(t.content.code)).limit(2))]);
      if (dupe.docs.some((d) => d.id !== ref.id)) return "duplicate";
      if (before.exists && (!opts.update || before.get("customized") === true)) return "unchanged";
      const version = ((before.get("version") as number | undefined) ?? 0) + 1;
      const active = before.exists ? before.get("active") !== false : true;
      const doc = { content: t.content, conditions: t.conditions, jurisdiction: t.jurisdiction, active, version, library };
      tx.set(ref, { ...doc, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid });
      writeAudit(tx, actor, { action: before.exists ? "TEMPLATE_UPDATED" : "TEMPLATE_CREATED", recordType: "complianceTemplate", recordId: t.id, companyId: null, previous: before.data() ?? null, next: { ...doc, library: LIBRARY_VERSION }, reason: `Compliance library ${LIBRARY_VERSION}` });
      return before.exists ? "updated" : "created";
    });
    if (outcome === "duplicate") result.skipped.push({ id: t.id, reason: `Another template already uses code ${t.content.code}` });
    else result.templates[outcome]++;
  }
  return result;
}
