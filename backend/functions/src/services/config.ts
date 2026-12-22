/**
 * Loading of admin-managed configuration (config/lookups, config/system,
 * config/notifications). Nothing configurable is hardcoded in the clients; they
 * read the same documents.
 */
import { LookupCodes } from "../domain/definitions";
import { FrequencyConfig, ReminderRule } from "../domain/types";
import { db, fail } from "./common";

export interface LookupItem {
  code: string;
  label: string;
  active?: boolean;
  [extra: string]: unknown;
}

export interface EvidenceTypeConfig extends LookupItem {
  extensions: string[];
  mimeTypes: string[];
}

export interface Lookups {
  complianceTypes: LookupItem[];
  scopes: LookupItem[];
  frequencies: FrequencyConfig[];
  criticalities: Array<LookupItem & { rank: number; color: string }>;
  industries: LookupItem[];
  establishmentTypes: LookupItem[];
  companyTypes: LookupItem[];
  states: LookupItem[];
  registrationTypes: LookupItem[];
  businessActivities: LookupItem[];
  departments: LookupItem[];
  evidenceTypes: EvidenceTypeConfig[];
  obligationStatuses: Array<LookupItem & { color: string }>;
  definitionStatuses: Array<LookupItem & { color: string }>;
}

export const LOOKUP_KEYS: Array<keyof Lookups> = [
  "complianceTypes",
  "scopes",
  "frequencies",
  "criticalities",
  "industries",
  "establishmentTypes",
  "companyTypes",
  "states",
  "registrationTypes",
  "businessActivities",
  "departments",
  "evidenceTypes",
  "obligationStatuses",
  "definitionStatuses",
];

export interface SystemSettings {
  /** Default number of days before the due date at which an obligation becomes DUE. */
  defaultDueWindowDays: number;
  /** How many months ahead obligations are generated. */
  generationHorizonMonths: number;
  maxEvidenceSizeMb: number;
  /** Dates (YYYY-MM-DD) treated as non-working days for due-date adjustment. */
  holidays: string[];
  /** Whether the proposer of a definition change may also approve it. */
  allowDefinitionSelfApproval: boolean;
}

export interface NotificationSettings {
  enabled: boolean;
  defaultReminderRule: ReminderRule;
  notifyOnWorkflowEvents: boolean;
  /** Roles notified when an obligation becomes overdue. */
  overdueNotifyRoles: string[];
}

export const DEFAULT_SYSTEM: SystemSettings = {
  defaultDueWindowDays: 7,
  generationHorizonMonths: 3,
  maxEvidenceSizeMb: 20,
  holidays: [],
  allowDefinitionSelfApproval: false,
};

export const DEFAULT_NOTIFICATIONS: NotificationSettings = {
  enabled: true,
  defaultReminderRule: { offsetsDays: [7, 3, 1, 0], escalationDays: [1, 7] },
  notifyOnWorkflowEvents: true,
  overdueNotifyRoles: ["COMPLIANCE_MANAGER", "COMPANY_ADMIN"],
};

export async function loadLookups(): Promise<Lookups> {
  const snap = await db.doc("config/lookups").get();
  if (!snap.exists) {
    throw fail.conflict("Platform configuration has not been set up. A Super Admin must configure lookups first (see FIREBASE_SETUP.md).");
  }
  const data = snap.data() ?? {};
  const out = {} as Record<string, unknown>;
  for (const key of LOOKUP_KEYS) out[key] = Array.isArray(data[key]) ? data[key] : [];
  return out as unknown as Lookups;
}

const activeCodes = (items: LookupItem[]) => items.filter((i) => i.active !== false).map((i) => i.code);

export function lookupCodes(l: Lookups): LookupCodes {
  return {
    complianceTypes: activeCodes(l.complianceTypes),
    scopes: activeCodes(l.scopes),
    frequencies: l.frequencies.filter((f) => f.active !== false).map((f) => f.code),
    criticalities: activeCodes(l.criticalities),
    evidenceTypes: activeCodes(l.evidenceTypes),
  };
}

export async function loadSystemSettings(): Promise<SystemSettings> {
  const snap = await db.doc("config/system").get();
  return { ...DEFAULT_SYSTEM, ...(snap.data() ?? {}) } as SystemSettings;
}

export async function loadNotificationSettings(): Promise<NotificationSettings> {
  const snap = await db.doc("config/notifications").get();
  return { ...DEFAULT_NOTIFICATIONS, ...(snap.data() ?? {}) } as NotificationSettings;
}

export function findFrequency(l: Lookups, code: string): FrequencyConfig {
  const f = l.frequencies.find((x) => x.code === code);
  if (!f) throw fail.conflict(`Frequency "${code}" is not configured`);
  return f;
}

/** Validates the structure of a lookups document supplied by an administrator. */
export function validateLookups(input: Record<string, unknown>): string[] {
  const errors: string[] = [];
  for (const key of LOOKUP_KEYS) {
    const list = input[key];
    if (!Array.isArray(list)) {
      errors.push(`${key} must be a list`);
      continue;
    }
    if (list.length > 500) errors.push(`${key} has too many entries`);
    const seen = new Set<string>();
    list.forEach((item, i) => {
      if (typeof item !== "object" || item === null) {
        errors.push(`${key}[${i}] must be an object`);
        return;
      }
      const it = item as Record<string, unknown>;
      if (typeof it.code !== "string" || !/^[A-Z0-9_]{1,60}$/.test(it.code)) errors.push(`${key}[${i}].code must use A–Z, 0–9 and _`);
      if (typeof it.label !== "string" || !it.label.trim()) errors.push(`${key}[${i}].label is required`);
      if (seen.has(String(it.code))) errors.push(`${key}: duplicate code ${String(it.code)}`);
      seen.add(String(it.code));
      if (key === "frequencies") {
        if (!Number.isInteger(it.periodMonths) || (it.periodMonths as number) < -1 || (it.periodMonths as number) > 120) {
          errors.push(`frequencies[${i}].periodMonths must be -1 (event), 0 (one time) or 1–120`);
        }
        if (!Number.isInteger(it.anchorMonth) || (it.anchorMonth as number) < 1 || (it.anchorMonth as number) > 12) {
          errors.push(`frequencies[${i}].anchorMonth must be 1–12`);
        }
      }
      if (key === "criticalities" && !Number.isInteger(it.rank)) errors.push(`criticalities[${i}].rank must be a whole number`);
      if (key === "evidenceTypes" && (!Array.isArray(it.extensions) || !Array.isArray(it.mimeTypes))) {
        errors.push(`evidenceTypes[${i}] needs extensions and mimeTypes lists`);
      }
    });
  }
  return errors;
}
