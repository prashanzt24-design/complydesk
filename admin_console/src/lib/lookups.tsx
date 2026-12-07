/** Admin-configured lookups (config/lookups), loaded once and kept live. */
import { createContext, ReactNode, useContext } from "react";
import { useDocument } from "./hooks";

export interface LookupItem {
  code: string;
  label: string;
  active?: boolean;
  color?: string;
  rank?: number;
  periodMonths?: number;
  anchorMonth?: number;
  extensions?: string[];
  mimeTypes?: string[];
}

export const LOOKUP_LISTS = [
  { key: "complianceTypes", label: "Compliance types" },
  { key: "scopes", label: "Scopes" },
  { key: "frequencies", label: "Frequencies" },
  { key: "criticalities", label: "Criticality levels" },
  { key: "industries", label: "Industries" },
  { key: "establishmentTypes", label: "Establishment types" },
  { key: "companyTypes", label: "Company types" },
  { key: "states", label: "States and union territories" },
  { key: "registrationTypes", label: "Registration types" },
  { key: "businessActivities", label: "Business activities" },
  { key: "departments", label: "Departments" },
  { key: "evidenceTypes", label: "Evidence file types" },
  { key: "obligationStatuses", label: "Obligation status labels" },
  { key: "definitionStatuses", label: "Definition status labels" },
] as const;

export type LookupKey = (typeof LOOKUP_LISTS)[number]["key"];
export type Lookups = Record<LookupKey, LookupItem[]>;

interface LookupState {
  lookups: Lookups | null;
  loading: boolean;
  error: string | null;
  /** Active items of a list. */
  options: (key: LookupKey) => LookupItem[];
  label: (key: LookupKey, code: string | null | undefined) => string;
  color: (key: LookupKey, code: string | null | undefined) => string | undefined;
}

const Ctx = createContext<LookupState | null>(null);

export function LookupsProvider({ children }: { children: ReactNode }) {
  const { data, loading, error } = useDocument<Lookups>("config/lookups");
  const lookups = data ? (Object.fromEntries(LOOKUP_LISTS.map((l) => [l.key, Array.isArray(data[l.key]) ? data[l.key] : []])) as Lookups) : null;
  const value: LookupState = {
    lookups,
    loading,
    error,
    options: (key) => (lookups?.[key] ?? []).filter((i) => i.active !== false),
    label: (key, code) => (code ? lookups?.[key]?.find((i) => i.code === code)?.label ?? code : "—"),
    color: (key, code) => (code ? lookups?.[key]?.find((i) => i.code === code)?.color : undefined),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLookups(): LookupState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useLookups must be used inside LookupsProvider");
  return v;
}
