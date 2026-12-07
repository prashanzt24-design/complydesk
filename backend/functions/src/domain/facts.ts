/**
 * Builds the fact sets that applicability rules and templates are evaluated
 * against. The available fact names are listed in APPLICABILITY_FIELDS and are
 * shown to administrators in the rule builder.
 */
import { Facts } from "./types";

export interface CompanyProfile {
  name: string;
  companyType: string;
  industry: string;
  state: string;
  employeeCount: number;
  contractWorkerCount: number;
  registrations: string[];
  businessActivities: string[];
}

export interface EstablishmentProfile {
  id: string;
  name: string;
  establishmentType: string;
  industry: string | null;
  state: string;
  city: string;
  employeeCount: number;
  contractWorkerCount: number;
  registrations: string[];
  businessActivities: string[];
}

export interface FieldDescriptor {
  field: string;
  label: string;
  type: "string" | "number" | "list";
  /** Lookup list (in config/lookups) offering values for this field, if any. */
  lookup?: string;
}

export const APPLICABILITY_FIELDS: FieldDescriptor[] = [
  { field: "companyType", label: "Company type", type: "string", lookup: "companyTypes" },
  { field: "industry", label: "Industry", type: "string", lookup: "industries" },
  { field: "state", label: "State", type: "string", lookup: "states" },
  { field: "establishmentType", label: "Establishment type", type: "string", lookup: "establishmentTypes" },
  { field: "employeeCount", label: "Employees (this scope)", type: "number" },
  { field: "contractWorkerCount", label: "Contract workers (this scope)", type: "number" },
  { field: "companyEmployeeCount", label: "Employees (whole company)", type: "number" },
  { field: "companyContractWorkerCount", label: "Contract workers (whole company)", type: "number" },
  { field: "registrations", label: "Registrations held", type: "list", lookup: "registrationTypes" },
  { field: "businessActivities", label: "Business activities", type: "list", lookup: "businessActivities" },
];

export const APPLICABILITY_FIELD_NAMES = APPLICABILITY_FIELDS.map((f) => f.field);

const union = (a: string[] = [], b: string[] = []) => Array.from(new Set([...a, ...b]));

export function companyFacts(c: CompanyProfile): Facts {
  return {
    companyType: c.companyType,
    industry: c.industry,
    state: c.state,
    establishmentType: null,
    employeeCount: c.employeeCount,
    contractWorkerCount: c.contractWorkerCount,
    companyEmployeeCount: c.employeeCount,
    companyContractWorkerCount: c.contractWorkerCount,
    registrations: c.registrations ?? [],
    businessActivities: c.businessActivities ?? [],
  };
}

export function establishmentFacts(c: CompanyProfile, e: EstablishmentProfile): Facts {
  return {
    companyType: c.companyType,
    industry: e.industry || c.industry,
    state: e.state || c.state,
    establishmentType: e.establishmentType,
    employeeCount: e.employeeCount,
    contractWorkerCount: e.contractWorkerCount,
    companyEmployeeCount: c.employeeCount,
    companyContractWorkerCount: c.contractWorkerCount,
    registrations: union(c.registrations, e.registrations),
    businessActivities: union(c.businessActivities, e.businessActivities),
  };
}
