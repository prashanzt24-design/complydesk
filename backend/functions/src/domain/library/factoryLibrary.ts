/**
 * Starting compliance library for factories in India: statutory references and
 * compliance templates for the four Labour Codes (in force from 21 November 2025),
 * other central laws that commonly apply to factories, and state rules for
 * Gujarat (GJ) and Maharashtra (MH).
 *
 * This is master content, not legal advice. Every item names its source so a
 * Super Admin can check it against the official gazette, and every template is
 * only a recommendation: a Company Admin reviews it and the definition goes
 * through the normal approval workflow before obligations are generated.
 * Super Admins can edit, deactivate or add items from the Admin console after
 * loading; reloading never overwrites an item someone has edited.
 *
 * Content is pure data (no Firebase imports) so it can be validated in unit tests.
 */
import { DefinitionContent, DueDateRule, RuleCondition, RuleGroup } from "../types";

/** Bump when the content below changes, so the loader can report what is new. */
export const LIBRARY_VERSION = "2026.12.1";

/** "CENTRAL" or a state code from config/lookups.states. */
export type Jurisdiction = "CENTRAL" | "GJ" | "MH";

export interface LibraryReference {
  id: string;
  lawName: string;
  actName: string;
  ruleName: string;
  section: string;
  jurisdiction: Jurisdiction;
  description: string;
  sourceUrl: string;
}

export interface LibraryTemplate {
  id: string;
  jurisdiction: Jurisdiction;
  conditions: RuleGroup;
  content: DefinitionContent;
}

/** Lookup items the library uses that older installations may not have yet. */
export const LIBRARY_LOOKUP_ADDITIONS = {
  frequencies: [{ code: "HALF_YEARLY_CY", label: "Half-yearly (Jan–Jun, Jul–Dec)", periodMonths: 6, anchorMonth: 1, active: true }],
  businessActivities: [
    { code: "BOILER", label: "Operates a boiler", active: true },
    { code: "HAZARDOUS_WASTE", label: "Generates hazardous waste", active: true },
    { code: "POLLUTION_CONSENT", label: "Holds pollution control board consent", active: true },
  ],
  registrationTypes: [{ code: "OSH_REGISTRATION", label: "OSH Code registration", active: true }],
} as const;

// ---------------------------------------------------------------------------
// Statutory references
// ---------------------------------------------------------------------------

const LAW = {
  wages: "Wages",
  ss: "Social security",
  ir: "Industrial relations",
  osh: "Occupational safety, health and working conditions",
  env: "Environment",
  tax: "Professional tax",
  lwf: "Labour welfare fund",
  fire: "Fire safety",
  posh: "Prevention of sexual harassment",
  skill: "Apprenticeship",
  boiler: "Boilers",
};

const CODE = {
  wages: "Code on Wages, 2019",
  ss: "Code on Social Security, 2020",
  ir: "Industrial Relations Code, 2020",
  osh: "Occupational Safety, Health and Working Conditions Code, 2020",
};

const LABOUR_MINISTRY = "https://labour.gov.in/labour-codes";
const VERIFY = "Verify the current text, form and due date against the official gazette before relying on it.";

export const LIBRARY_REFERENCES: LibraryReference[] = [
  // Central: the four Labour Codes
  { id: "LIB-REF-COW", lawName: LAW.wages, actName: CODE.wages, ruleName: "", section: "Code, generally", jurisdiction: "CENTRAL", description: "Minimum wages, payment of wages, bonus and equal remuneration. Brought into force from 21 Nov 2025.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-COW-S17", lawName: LAW.wages, actName: CODE.wages, ruleName: "", section: "Section 17 (time limit for payment of wages)", jurisdiction: "CENTRAL", description: "Monthly wages by the 7th of the following month; on removal, dismissal, retrenchment or resignation, within two working days.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-COW-BONUS", lawName: LAW.wages, actName: CODE.wages, ruleName: "", section: "Chapter IV, sections 26 and 40 (bonus)", jurisdiction: "CENTRAL", description: "Statutory bonus for establishments with 20 or more employees, paid within eight months of the close of the accounting year.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-SS", lawName: LAW.ss, actName: CODE.ss, ruleName: "", section: "Code, generally", jurisdiction: "CENTRAL", description: "EPF, ESI, gratuity, maternity benefit, employees' compensation and employment information. Brought into force from 21 Nov 2025.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-SS-EPF", lawName: LAW.ss, actName: CODE.ss, ruleName: "Employees' Provident Fund Scheme", section: "Chapter III (EPF)", jurisdiction: "CENTRAL", description: "Provident fund for establishments with 20 or more employees; monthly contributions and ECR by the 15th of the following month.", sourceUrl: "https://www.epfindia.gov.in" },
  { id: "LIB-REF-SS-ESI", lawName: LAW.ss, actName: CODE.ss, ruleName: "ESI (Central) Regulations", section: "Chapter IV (ESI)", jurisdiction: "CENTRAL", description: "ESI for establishments with 10 or more employees in notified areas; monthly contributions by the 15th of the following month.", sourceUrl: "https://www.esic.gov.in" },
  { id: "LIB-REF-SS-GRAT", lawName: LAW.ss, actName: CODE.ss, ruleName: "", section: "Chapter V, section 53 (gratuity)", jurisdiction: "CENTRAL", description: "Gratuity for establishments with 10 or more employees; payable within 30 days of becoming due. Fixed-term employees qualify after one year.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-SS-CRECHE", lawName: LAW.ss, actName: CODE.ss, ruleName: "", section: "Section 67 (creche)", jurisdiction: "CENTRAL", description: "Creche facility for establishments with 50 or more employees.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-IR", lawName: LAW.ir, actName: CODE.ir, ruleName: "", section: "Code, generally", jurisdiction: "CENTRAL", description: "Works committee, grievance redressal, standing orders, notice of change, lay-off, retrenchment and closure. Brought into force from 21 Nov 2025.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-IR-S3", lawName: LAW.ir, actName: CODE.ir, ruleName: "", section: "Section 3 (works committee)", jurisdiction: "CENTRAL", description: "Works committee in industrial establishments with 100 or more workers.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-IR-S4", lawName: LAW.ir, actName: CODE.ir, ruleName: "", section: "Section 4 (grievance redressal committee)", jurisdiction: "CENTRAL", description: "Grievance redressal committee in industrial establishments with 20 or more workers.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-IR-S28", lawName: LAW.ir, actName: CODE.ir, ruleName: "", section: "Sections 28–30 (standing orders)", jurisdiction: "CENTRAL", description: "Standing orders for industrial establishments with 300 or more workers.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-IR-S40", lawName: LAW.ir, actName: CODE.ir, ruleName: "", section: "Section 40 (notice of change)", jurisdiction: "CENTRAL", description: "21 days' notice before changing conditions of service listed in the Third Schedule.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-IR-S83", lawName: LAW.ir, actName: CODE.ir, ruleName: "", section: "Section 83 (worker reskilling fund)", jurisdiction: "CENTRAL", description: "On retrenchment, 15 days' last-drawn wages to the reskilling fund.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-OSH", lawName: LAW.osh, actName: CODE.osh, ruleName: "", section: "Code, generally", jurisdiction: "CENTRAL", description: "Registration, factory licence, duties of employers, welfare facilities, working hours, contract labour. Brought into force from 21 Nov 2025.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-OSH-S3", lawName: LAW.osh, actName: CODE.osh, ruleName: "", section: "Section 3 (registration)", jurisdiction: "CENTRAL", description: "Registration of establishments with 10 or more workers within 60 days of the Code applying; notice on cessation.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-OSH-S6", lawName: LAW.osh, actName: CODE.osh, ruleName: "", section: "Section 6 (duties of employer)", jurisdiction: "CENTRAL", description: "Appointment letters to every employee, annual health examination, workplace free from hazards.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-OSH-S22", lawName: LAW.osh, actName: CODE.osh, ruleName: "", section: "Sections 22–23 (safety committee, safety officers)", jurisdiction: "CENTRAL", description: "Safety committee where required by the appropriate Government; safety officers in factories with 500 or more workers, or 250 or more in hazardous processes.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-OSH-S24", lawName: LAW.osh, actName: CODE.osh, ruleName: "", section: "Section 24 (welfare facilities)", jurisdiction: "CENTRAL", description: "Canteen (100 or more workers), welfare officer (250 or more workers), first aid and other welfare facilities as prescribed.", sourceUrl: LABOUR_MINISTRY },
  { id: "LIB-REF-OSH-CL", lawName: LAW.osh, actName: CODE.osh, ruleName: "", section: "Chapter XI (contract labour)", jurisdiction: "CENTRAL", description: "Contractor licence for 50 or more contract workers; principal employer liable for unpaid wages of contract labour.", sourceUrl: LABOUR_MINISTRY },
  // Central: other laws
  { id: "LIB-REF-POSH", lawName: LAW.posh, actName: "Sexual Harassment of Women at Workplace (Prevention, Prohibition and Redressal) Act, 2013", ruleName: "", section: "Sections 4, 21 and 22", jurisdiction: "CENTRAL", description: "Internal Committee for workplaces with 10 or more employees; annual report to the District Officer.", sourceUrl: "https://wcd.gov.in" },
  { id: "LIB-REF-APPR", lawName: LAW.skill, actName: "Apprentices Act, 1961", ruleName: "Apprenticeship Rules, 1992", section: "Section 8; rule 7", jurisdiction: "CENTRAL", description: "Establishments with 30 or more workers engage apprentices between 2.5% and 15% of their workforce.", sourceUrl: "https://www.apprenticeshipindia.gov.in" },
  { id: "LIB-REF-WATER-AIR", lawName: LAW.env, actName: "Water (Prevention and Control of Pollution) Act, 1974; Air (Prevention and Control of Pollution) Act, 1981", ruleName: "", section: "Water Act s.25; Air Act s.21", jurisdiction: "CENTRAL", description: "Consent to operate from the State Pollution Control Board; renew before expiry.", sourceUrl: "https://cpcb.nic.in" },
  { id: "LIB-REF-EPA-ES", lawName: LAW.env, actName: "Environment (Protection) Act, 1986", ruleName: "Environment (Protection) Rules, 1986", section: "Rule 14 (Form V environmental statement)", jurisdiction: "CENTRAL", description: "Environmental statement for the financial year by 30 September, for units that need consent under the Water or Air Act.", sourceUrl: "https://cpcb.nic.in" },
  { id: "LIB-REF-HW", lawName: LAW.env, actName: "Environment (Protection) Act, 1986", ruleName: "Hazardous and Other Wastes (Management and Transboundary Movement) Rules, 2016", section: "Rule 20 (Form 4 annual return)", jurisdiction: "CENTRAL", description: "Annual return of hazardous waste by 30 June for the previous financial year.", sourceUrl: "https://cpcb.nic.in" },
  { id: "LIB-REF-BOILER", lawName: LAW.boiler, actName: "Boilers Act, 2025", ruleName: "", section: "Registration and certificate for use", jurisdiction: "CENTRAL", description: "A boiler may be used only with a valid certificate; apply for inspection and renewal before the certificate expires.", sourceUrl: "https://dpiit.gov.in" },
  // Gujarat
  { id: "LIB-REF-GJ-OSH", lawName: LAW.osh, actName: CODE.osh, ruleName: "Gujarat Occupational Safety, Health and Working Conditions Rules, 2025", section: "Rules 3–8, 9, 11, 37, 70–79", jurisdiction: "GJ", description: `Gujarat Gazette Extra No. 87, 12 Jun 2025. Registration, notice of commencement/cessation, annual health check-up (Form 5), accident notice (Form 6), annual return (rule 37), factory licence (rules 70–79). ${VERIFY}`, sourceUrl: "https://employmentlaw.lkslaw.com/gujarat-osh-rules" },
  { id: "LIB-REF-GJ-COW", lawName: LAW.wages, actName: CODE.wages, ruleName: "Code on Wages (Gujarat) Rules, 2021", section: "Rules 15, 16, 38, 42, 43", jurisdiction: "GJ", description: `Wage register (Form I), employee register (Form IV), wage slip (Form V) within five working days of payment, fines and deductions intimation. ${VERIFY}`, sourceUrl: "https://employmentlaw.lkslaw.com/gujarat-wages-rules" },
  { id: "LIB-REF-GJ-SS", lawName: LAW.ss, actName: CODE.ss, ruleName: "Code on Social Security (Gujarat) Rules", section: "Forms IV, XXXIII, XXXVI", jurisdiction: "GJ", description: `Gratuity nomination (Form IV), annual return (Form XXXIII) by 1 February, employment information return (Form XXXVI) by 31 May. ${VERIFY}`, sourceUrl: "https://employmentlaw.lkslaw.com/gujarat-ss-rules" },
  { id: "LIB-REF-GJ-PT", lawName: LAW.tax, actName: "Gujarat State Tax on Professions, Trades, Callings and Employments Act, 1976", ruleName: "Gujarat Professional Tax Rules, 1976", section: "Section 4 (employer's liability to deduct)", jurisdiction: "GJ", description: `Employer deducts professional tax from salary and pays it monthly. ${VERIFY}`, sourceUrl: "https://commercialtax.gujarat.gov.in" },
  { id: "LIB-REF-GJ-LWF", lawName: LAW.lwf, actName: "Gujarat Labour Welfare Fund Act, 1953", ruleName: "Gujarat Labour Welfare Fund Rules, 1962", section: "Section 7A (contributions)", jurisdiction: "GJ", description: `Employee and employer contributions for June and December, paid by 31 July and 31 January. ${VERIFY}`, sourceUrl: "https://glwb.gujarat.gov.in" },
  { id: "LIB-REF-GJ-FIRE", lawName: LAW.fire, actName: "Gujarat Fire Prevention and Life Safety Measures Act, 2013", ruleName: "", section: "Fire NOC and renewal", jurisdiction: "GJ", description: `Fire safety certificate for the building; renew before it expires. ${VERIFY}`, sourceUrl: "https://gujfiresafetycop.in" },
  // Maharashtra
  { id: "LIB-REF-MH-COW", lawName: LAW.wages, actName: CODE.wages, ruleName: "Code on Wages (Maharashtra) Rules, 2026", section: "Registers (Forms I, IV, IX); wage slip (Form V)", jurisdiction: "MH", description: `Notified 5 Nov 2026. Consolidated registers: employees (Form I), wages, overtime, fines and deductions (Form IV), attendance-cum-muster roll (Form IX); wage slip (Form V) on or before the wage date. ${VERIFY}`, sourceUrl: "https://elplaw.in/wp-content/uploads/2026/12/Maharashtra-Notifies-Labour-Code-Rules-2026-Key-Compliance-Updates-for-Employers.pdf" },
  { id: "LIB-REF-MH-SS", lawName: LAW.ss, actName: CODE.ss, ruleName: "Social Security (Maharashtra) Rules, 2026", section: "Form XI (gratuity nomination); unified annual return", jurisdiction: "MH", description: `Notified 1 Dec 2026. Gratuity nomination within 90 days; unified annual return uploaded on the state labour portal by the end of February. ${VERIFY}`, sourceUrl: "https://www.scconline.com/blog/post/2026/12/03/social-security-maharashtra-rules-2026-notified/" },
  { id: "LIB-REF-MH-IR", lawName: LAW.ir, actName: CODE.ir, ruleName: "Industrial Relations (Maharashtra) Rules, 2026", section: "Grievance committee; change notice; reskilling fund", jurisdiction: "MH", description: `Notified 1 Dec 2026. Grievance redressal committee (20 or more workers) resolves grievances within 30 days; reskilling fund deposit within 10 days of retrenchment. ${VERIFY}`, sourceUrl: "https://elplaw.in/wp-content/uploads/2026/12/Maharashtra-Notifies-Labour-Code-Rules-2026-Key-Compliance-Updates-for-Employers.pdf" },
  { id: "LIB-REF-MH-FACT", lawName: LAW.osh, actName: CODE.osh, ruleName: "Maharashtra Factories Rules, 1963 (continued under OSH Code s.143 until the Maharashtra OSH rules are final)", section: "Annual return (Form 27), half-yearly return (Form 28), licence, accident notice", jurisdiction: "MH", description: `The Maharashtra OSH rules for factories were still in draft in 2026; the 1963 rules continue to apply until they are replaced. Switch these templates to the new rules once notified. ${VERIFY}`, sourceUrl: "https://simpliance.in/India/LEI/govt_notification/Maharashtra/draft-notification-of-the-maharashtra-occupational-safety-health-and-working-conditions-factories-and-other-ports-rules-2026-9344" },
  { id: "LIB-REF-MH-PT", lawName: LAW.tax, actName: "Maharashtra State Tax on Professions, Trades, Callings and Employments Act, 1975", ruleName: "", section: "Sections 4–6 (employer registration, deduction, returns)", jurisdiction: "MH", description: `Employer (PTRC) deducts and pays professional tax; monthly when the previous year's liability exceeded Rs 1 lakh, otherwise annually by 31 March. ${VERIFY}`, sourceUrl: "https://mahagst.gov.in" },
  { id: "LIB-REF-MH-LWF", lawName: LAW.lwf, actName: "Maharashtra Labour Welfare Fund Act, 1953", ruleName: "", section: "Section 6BB (contributions)", jurisdiction: "MH", description: `Employee and employer contributions for June and December, paid by 15 July and 15 January. ${VERIFY}`, sourceUrl: "https://public.mahakamgar.maharashtra.gov.in" },
  { id: "LIB-REF-MH-FIRE", lawName: LAW.fire, actName: "Maharashtra Fire Prevention and Life Safety Measures Act, 2006", ruleName: "", section: "Section 3(3) (Form B certificate)", jurisdiction: "MH", description: `Fire safety maintenance certificate (Form B) from a licensed agency, submitted twice a year in January and July. ${VERIFY}`, sourceUrl: "https://mahafireservice.gov.in" },
];

// ---------------------------------------------------------------------------
// Template builders
// ---------------------------------------------------------------------------

const cond = (field: string, operator: RuleCondition["operator"], value?: RuleCondition["value"]): RuleCondition =>
  value === undefined ? { kind: "condition", field, operator } : { kind: "condition", field, operator, value };
const all = (...children: Array<RuleCondition | RuleGroup>): RuleGroup => ({ kind: "group", combinator: "AND", children });
const any = (...children: Array<RuleCondition | RuleGroup>): RuleGroup => ({ kind: "group", combinator: "OR", children });

const isFactory = cond("establishmentType", "EQUALS", "FACTORY");
const inState = (s: Exclude<Jurisdiction, "CENTRAL">) => cond("state", "EQUALS", s);
const atLeast = (n: number, field = "employeeCount") => cond(field, "GREATER_THAN_OR_EQUAL", n);
const has = (field: "registrations" | "businessActivities", code: string) => cond(field, "CONTAINS", code);

const monthDay = (day: number, monthOffset: number, holidayAdjustment: DueDateRule["holidayAdjustment"] = "PREVIOUS_WORKING_DAY"): DueDateRule => ({
  type: "DAY_OF_MONTH_AFTER_PERIOD_END",
  day,
  monthOffset,
  holidayAdjustment,
});
/** For calendar-year items due inside the year: 245 days before 31 Dec is 30 Apr, 153 is 31 Jul (leap years too). */
const beforeYearEnd = (days: number): DueDateRule => ({ type: "DAYS_AFTER_PERIOD_END", days: -days, holidayAdjustment: "PREVIOUS_WORKING_DAY" });
const afterEvent = (days: number): DueDateRule => ({ type: "DAYS_AFTER_EVENT", days, holidayAdjustment: "PREVIOUS_WORKING_DAY" });

const CODES_IN_FORCE = "2025-11-21";
const DOCS = ["PDF", "JPG", "PNG"];
const SHEETS = ["PDF", "XLSX", "XLS"];

interface Spec {
  code: string;
  title: string;
  description: string;
  type: string;
  ref: string;
  jurisdiction: Jurisdiction;
  conditions: Array<RuleCondition | RuleGroup>;
  frequency: string;
  due: DueDateRule;
  criticality: string;
  department: string;
  evidence?: string[];
  effectiveFrom?: string;
  checker?: boolean;
  approver?: boolean;
}

function template(s: Spec): LibraryTemplate {
  const ref = LIBRARY_REFERENCES.find((r) => r.id === s.ref);
  if (!ref) throw new Error(`Unknown library reference ${s.ref}`);
  const conditions = all(isFactory, ...(s.jurisdiction === "CENTRAL" ? [] : [inState(s.jurisdiction)]), ...s.conditions);
  const eventBased = s.frequency === "EVENT";
  const evidenceTypes = s.evidence ?? DOCS;
  return {
    id: s.code,
    jurisdiction: s.jurisdiction,
    conditions,
    content: {
      code: s.code,
      title: s.title,
      description: s.description,
      complianceType: s.type,
      lawName: ref.lawName,
      actName: ref.actName,
      ruleName: ref.ruleName,
      section: ref.section,
      statutoryReferenceId: ref.id,
      scope: "ESTABLISHMENT",
      frequency: s.frequency,
      criticality: s.criticality,
      applicability: conditions,
      dueDateRule: s.due,
      evidenceRequired: evidenceTypes.length > 0,
      evidenceTypes,
      makerRequired: true,
      checkerRequired: s.checker ?? true,
      approverRequired: s.approver ?? s.criticality === "CRITICAL",
      eventBased,
      reminderRule: { offsetsDays: [7, 3, 1, 0], escalationDays: [1, 7] },
      effectiveFrom: s.effectiveFrom ?? CODES_IN_FORCE,
      effectiveTo: null,
      department: s.department,
    },
  };
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

const CENTRAL: Spec[] = [
  // Occupational safety, health and working conditions
  { code: "OSH-REGISTRATION", title: "Register the establishment under the OSH Code", description: "Apply for registration of the establishment on the Shram Suvidha / state portal within 60 days of the Code applying. Existing registrations under earlier labour laws are deemed registered; update details when they change.", type: "LICENSE", ref: "LIB-REF-OSH-S3", jurisdiction: "CENTRAL", conditions: [atLeast(10)], frequency: "ONE_TIME", due: afterEvent(60), criticality: "CRITICAL", department: "HR" },
  { code: "OSH-CESSATION-NOTICE", title: "Notify cessation of the establishment's activity", description: "Inform the registering officer when the establishment ceases its activity, within 30 days.", type: "REPORT", ref: "LIB-REF-OSH-S3", jurisdiction: "CENTRAL", conditions: [atLeast(10)], frequency: "EVENT", due: afterEvent(30), criticality: "MEDIUM", department: "HR" },
  { code: "OSH-APPOINTMENT-LETTER", title: "Issue appointment letter to a new employee", description: "Give every employee an appointment letter on joining, in the prescribed format.", type: "REGISTER", ref: "LIB-REF-OSH-S6", jurisdiction: "CENTRAL", conditions: [], frequency: "EVENT", due: afterEvent(0), criticality: "MEDIUM", department: "HR", checker: false },
  { code: "OSH-SAFETY-COMMITTEE", title: "Hold the quarterly safety committee meeting", description: "Constitute a safety committee with equal employer and worker representation and meet at least once a quarter, keeping minutes. Applies to factories with 250 or more workers or a hazardous process unless state rules set another threshold.", type: "INSPECTION", ref: "LIB-REF-OSH-S22", jurisdiction: "CENTRAL", conditions: [any(atLeast(250), has("businessActivities", "HAZARDOUS_PROCESS"))], frequency: "QUARTERLY", due: monthDay(31, 0), criticality: "HIGH", department: "EHS" },
  { code: "OSH-SAFETY-OFFICER", title: "Appoint qualified safety officers", description: "Appoint safety officers with prescribed qualifications: factories with 500 or more workers, or 250 or more workers in a hazardous process.", type: "OTHER", ref: "LIB-REF-OSH-S22", jurisdiction: "CENTRAL", conditions: [any(atLeast(500), all(atLeast(250), has("businessActivities", "HAZARDOUS_PROCESS")))], frequency: "ONE_TIME", due: afterEvent(30), criticality: "HIGH", department: "EHS" },
  { code: "OSH-WELFARE-OFFICER", title: "Appoint a welfare officer", description: "Appoint welfare officers with prescribed qualifications where 250 or more workers are employed.", type: "OTHER", ref: "LIB-REF-OSH-S24", jurisdiction: "CENTRAL", conditions: [atLeast(250)], frequency: "ONE_TIME", due: afterEvent(30), criticality: "MEDIUM", department: "HR" },
  { code: "OSH-CANTEEN", title: "Provide and maintain a canteen", description: "Provide a canteen meeting prescribed standards where 100 or more workers are employed; review annually.", type: "INSPECTION", ref: "LIB-REF-OSH-S24", jurisdiction: "CENTRAL", conditions: [atLeast(100)], frequency: "ANNUAL_FY", due: monthDay(30, 1), criticality: "MEDIUM", department: "ADMIN" },
  { code: "OSH-AMBULANCE-ROOM", title: "Maintain ambulance room and first-aid boxes", description: "Keep first-aid boxes in the prescribed number, and an ambulance room with a medical officer where 500 or more workers are employed (as prescribed in the state rules). Review annually.", type: "INSPECTION", ref: "LIB-REF-OSH-S24", jurisdiction: "CENTRAL", conditions: [], frequency: "ANNUAL_FY", due: monthDay(30, 1), criticality: "MEDIUM", department: "EHS" },
  { code: "OSH-CONTRACTOR-CHECK", title: "Verify contractors' wages, licences and remittances", description: "Each month, check that every contractor holds a valid licence (50 or more contract workers), paid wages on time and remitted PF/ESI for contract workers. The principal employer is liable for unpaid wages.", type: "INSPECTION", ref: "LIB-REF-OSH-CL", jurisdiction: "CENTRAL", conditions: [atLeast(1, "contractWorkerCount")], frequency: "MONTHLY", due: monthDay(20, 1), criticality: "HIGH", department: "HR", evidence: SHEETS },
  // Wages
  { code: "COW-WAGE-PAYMENT", title: "Pay monthly wages by the 7th", description: "Pay wages for the month by the 7th of the following month and issue wage slips.", type: "PAYMENT", ref: "LIB-REF-COW-S17", jurisdiction: "CENTRAL", conditions: [], frequency: "MONTHLY", due: monthDay(7, 1), criticality: "CRITICAL", department: "FINANCE", evidence: SHEETS },
  { code: "COW-FULL-FINAL", title: "Settle full and final dues of a leaving employee", description: "Pay all wages due within two working days of removal, dismissal, retrenchment or resignation.", type: "PAYMENT", ref: "LIB-REF-COW-S17", jurisdiction: "CENTRAL", conditions: [], frequency: "EVENT", due: afterEvent(2), criticality: "HIGH", department: "FINANCE" },
  { code: "COW-BONUS", title: "Pay statutory bonus", description: "Pay statutory bonus (minimum 8.33%) within eight months of the close of the accounting year, for establishments with 20 or more employees.", type: "PAYMENT", ref: "LIB-REF-COW-BONUS", jurisdiction: "CENTRAL", conditions: [atLeast(20)], frequency: "ANNUAL_FY", due: monthDay(30, 8), criticality: "HIGH", department: "FINANCE", evidence: SHEETS },
  // Social security
  { code: "SS-EPF-MONTHLY", title: "Pay EPF contributions and file ECR", description: "Deposit employer and employee provident fund contributions and upload the electronic challan-cum-return by the 15th of the following month.", type: "PAYMENT", ref: "LIB-REF-SS-EPF", jurisdiction: "CENTRAL", conditions: [atLeast(20)], frequency: "MONTHLY", due: monthDay(15, 1), criticality: "CRITICAL", department: "FINANCE" },
  { code: "SS-ESI-MONTHLY", title: "Pay ESI contributions", description: "Deposit ESI contributions for covered employees by the 15th of the following month (establishments with 10 or more employees in notified areas).", type: "PAYMENT", ref: "LIB-REF-SS-ESI", jurisdiction: "CENTRAL", conditions: [atLeast(10)], frequency: "MONTHLY", due: monthDay(15, 1), criticality: "CRITICAL", department: "FINANCE" },
  { code: "SS-GRATUITY-PAYMENT", title: "Pay gratuity to an eligible employee", description: "Pay gratuity within 30 days of it becoming payable (establishments with 10 or more employees).", type: "PAYMENT", ref: "LIB-REF-SS-GRAT", jurisdiction: "CENTRAL", conditions: [atLeast(10)], frequency: "EVENT", due: afterEvent(30), criticality: "HIGH", department: "FINANCE" },
  { code: "SS-CRECHE", title: "Provide a creche facility", description: "Provide a creche (own or common) for employees' children where 50 or more employees are employed; review annually.", type: "INSPECTION", ref: "LIB-REF-SS-CRECHE", jurisdiction: "CENTRAL", conditions: [atLeast(50)], frequency: "ANNUAL_FY", due: monthDay(30, 1), criticality: "MEDIUM", department: "ADMIN" },
  // Industrial relations
  { code: "IR-GRIEVANCE-COMMITTEE", title: "Constitute the grievance redressal committee", description: "Set up a grievance redressal committee of up to 10 members with equal representation (20 or more workers).", type: "OTHER", ref: "LIB-REF-IR-S4", jurisdiction: "CENTRAL", conditions: [atLeast(20)], frequency: "ONE_TIME", due: afterEvent(30), criticality: "MEDIUM", department: "HR" },
  { code: "IR-WORKS-COMMITTEE", title: "Constitute the works committee", description: "Set up a works committee of employer and worker representatives (100 or more workers).", type: "OTHER", ref: "LIB-REF-IR-S3", jurisdiction: "CENTRAL", conditions: [atLeast(100)], frequency: "ONE_TIME", due: afterEvent(60), criticality: "MEDIUM", department: "HR" },
  { code: "IR-STANDING-ORDERS", title: "Adopt standing orders", description: "Prepare draft standing orders on the matters in the First Schedule (or adopt the model standing orders) and send them for certification (300 or more workers).", type: "LICENSE", ref: "LIB-REF-IR-S28", jurisdiction: "CENTRAL", conditions: [atLeast(300)], frequency: "ONE_TIME", due: afterEvent(180), criticality: "HIGH", department: "HR" },
  { code: "IR-CHANGE-NOTICE", title: "Give notice of change in service conditions", description: "Give 21 days' notice before changing any condition of service in the Third Schedule. Record the proposed change date as the event date.", type: "REPORT", ref: "LIB-REF-IR-S40", jurisdiction: "CENTRAL", conditions: [], frequency: "EVENT", due: afterEvent(-21), criticality: "HIGH", department: "HR" },
  // Other central laws
  { code: "POSH-ANNUAL-REPORT", title: "Submit the Internal Committee annual report", description: "Constitute the Internal Committee and send its annual report for the calendar year to the employer and the District Officer.", type: "RETURN", ref: "LIB-REF-POSH", jurisdiction: "CENTRAL", conditions: [atLeast(10)], frequency: "ANNUAL_CY", due: monthDay(31, 1), criticality: "HIGH", department: "HR" },
  { code: "APPR-ENGAGEMENT", title: "Review apprentice engagement band", description: "Check that apprentices engaged are between 2.5% and 15% of the workforce and that contracts are registered on the apprenticeship portal (30 or more workers).", type: "INSPECTION", ref: "LIB-REF-APPR", jurisdiction: "CENTRAL", conditions: [atLeast(30)], frequency: "ANNUAL_FY", due: monthDay(30, 1), criticality: "LOW", department: "HR", effectiveFrom: "2025-04-01" },
  { code: "ENV-CONSENT-RENEWAL", title: "Renew consent to operate (Water and Air Acts)", description: "Apply to the State Pollution Control Board for renewal of the consent to operate before it expires. Record the consent expiry date as the event date.", type: "LICENSE", ref: "LIB-REF-WATER-AIR", jurisdiction: "CENTRAL", conditions: [has("businessActivities", "POLLUTION_CONSENT")], frequency: "EVENT", due: afterEvent(-60), criticality: "CRITICAL", department: "EHS", effectiveFrom: "2025-04-01" },
  { code: "ENV-STATEMENT", title: "File the environmental statement (Form V)", description: "Submit the environmental statement for the financial year to the State Pollution Control Board by 30 September.", type: "RETURN", ref: "LIB-REF-EPA-ES", jurisdiction: "CENTRAL", conditions: [has("businessActivities", "POLLUTION_CONSENT")], frequency: "ANNUAL_FY", due: monthDay(30, 6), criticality: "HIGH", department: "EHS", effectiveFrom: "2025-04-01" },
  { code: "ENV-HW-ANNUAL-RETURN", title: "File the hazardous waste annual return (Form 4)", description: "Submit the annual return of hazardous waste generated and disposed of for the previous financial year by 30 June.", type: "RETURN", ref: "LIB-REF-HW", jurisdiction: "CENTRAL", conditions: [has("businessActivities", "HAZARDOUS_WASTE")], frequency: "ANNUAL_FY", due: monthDay(30, 3), criticality: "HIGH", department: "EHS", effectiveFrom: "2025-04-01" },
  { code: "BOILER-CERT-RENEWAL", title: "Renew the boiler certificate", description: "Apply for inspection and renewal of the boiler certificate before it expires. Record the certificate expiry date as the event date.", type: "LICENSE", ref: "LIB-REF-BOILER", jurisdiction: "CENTRAL", conditions: [has("businessActivities", "BOILER")], frequency: "EVENT", due: afterEvent(-30), criticality: "CRITICAL", department: "EHS", effectiveFrom: "2025-04-01" },
];

const GUJARAT: Spec[] = [
  { code: "GJ-FACTORY-LICENCE", title: "Renew the factory licence (Gujarat)", description: "Apply online for renewal of the factory licence under the Gujarat OSH rules before it expires. Record the licence expiry date as the event date.", type: "LICENSE", ref: "LIB-REF-GJ-OSH", jurisdiction: "GJ", conditions: [], frequency: "EVENT", due: afterEvent(-60), criticality: "CRITICAL", department: "EHS" },
  { code: "GJ-OSH-ANNUAL-RETURN", title: "File the OSH annual return (Gujarat)", description: "File the annual return under rule 37 of the Gujarat OSH rules for the calendar year. Due date set to 1 February to match the Gujarat unified return; confirm on the state portal.", type: "RETURN", ref: "LIB-REF-GJ-OSH", jurisdiction: "GJ", conditions: [], frequency: "ANNUAL_CY", due: monthDay(1, 2), criticality: "HIGH", department: "HR" },
  { code: "GJ-HEALTH-CHECKUP", title: "Annual health check-up of workers aged 45 and above (Gujarat)", description: "Arrange a free annual medical examination by a qualified medical officer for workers aged 45 or above, within 120 days of the start of the calendar year, and keep records in Form 5.", type: "INSPECTION", ref: "LIB-REF-GJ-OSH", jurisdiction: "GJ", conditions: [], frequency: "ANNUAL_CY", due: beforeYearEnd(245), criticality: "HIGH", department: "EHS" },
  { code: "GJ-ACCIDENT-NOTICE", title: "Report an accident or dangerous occurrence (Gujarat)", description: "Inform the Inspector-cum-Facilitator immediately by phone or messenger and send written notice in Form 6 within 12 hours.", type: "REPORT", ref: "LIB-REF-GJ-OSH", jurisdiction: "GJ", conditions: [], frequency: "EVENT", due: afterEvent(0), criticality: "CRITICAL", department: "EHS", checker: false },
  { code: "GJ-WAGE-REGISTERS", title: "Maintain wage and employee registers and issue wage slips (Gujarat)", description: "Keep the wage register (Form I) and employee register (Form IV), electronically or on paper, and issue wage slips (Form V) within five working days of paying wages.", type: "REGISTER", ref: "LIB-REF-GJ-COW", jurisdiction: "GJ", conditions: [], frequency: "MONTHLY", due: monthDay(14, 1), criticality: "MEDIUM", department: "HR", evidence: SHEETS },
  { code: "GJ-SS-ANNUAL-RETURN", title: "Upload the annual return (Gujarat, Form XXXIII)", description: "Upload the annual return under the Code on Social Security (Gujarat) Rules for the calendar year by 1 February.", type: "RETURN", ref: "LIB-REF-GJ-SS", jurisdiction: "GJ", conditions: [], frequency: "ANNUAL_CY", due: monthDay(1, 2), criticality: "HIGH", department: "HR" },
  { code: "GJ-EMPLOYMENT-RETURN", title: "File the employment information return (Gujarat, Form XXXVI)", description: "File the yearly employment information return with the career centre by 31 May.", type: "RETURN", ref: "LIB-REF-GJ-SS", jurisdiction: "GJ", conditions: [], frequency: "ANNUAL_CY", due: monthDay(31, 5), criticality: "MEDIUM", department: "HR" },
  { code: "GJ-PT-MONTHLY", title: "Pay professional tax deducted from salaries (Gujarat)", description: "Pay professional tax deducted from employees' salaries for the month by the 15th of the following month and file the return as prescribed.", type: "PAYMENT", ref: "LIB-REF-GJ-PT", jurisdiction: "GJ", conditions: [], frequency: "MONTHLY", due: monthDay(15, 1), criticality: "HIGH", department: "FINANCE", effectiveFrom: "2025-04-01" },
  { code: "GJ-LWF-HALF-YEARLY", title: "Pay labour welfare fund contribution (Gujarat)", description: "Pay the employee and employer LWF contributions for June and December by 31 July and 31 January.", type: "PAYMENT", ref: "LIB-REF-GJ-LWF", jurisdiction: "GJ", conditions: [], frequency: "HALF_YEARLY_CY", due: monthDay(31, 1), criticality: "MEDIUM", department: "FINANCE", effectiveFrom: "2025-01-01" },
  { code: "GJ-FIRE-NOC-RENEWAL", title: "Renew the fire safety certificate (Gujarat)", description: "Apply for renewal of the fire NOC / fire safety certificate before it expires. Record the certificate expiry date as the event date.", type: "LICENSE", ref: "LIB-REF-GJ-FIRE", jurisdiction: "GJ", conditions: [], frequency: "EVENT", due: afterEvent(-30), criticality: "CRITICAL", department: "EHS", effectiveFrom: "2025-04-01" },
];

const MAHARASHTRA: Spec[] = [
  { code: "MH-FACTORY-LICENCE", title: "Renew the factory licence (Maharashtra)", description: "Apply online on the MAITRI / DISH portal for renewal of the factory licence before it expires. Record the licence expiry date as the event date.", type: "LICENSE", ref: "LIB-REF-MH-FACT", jurisdiction: "MH", conditions: [], frequency: "EVENT", due: afterEvent(-60), criticality: "CRITICAL", department: "EHS" },
  { code: "MH-FACTORY-ANNUAL-RETURN", title: "File the factory annual return (Maharashtra, Form 27)", description: "File the annual return for the calendar year with the Directorate of Industrial Safety and Health by 31 January.", type: "RETURN", ref: "LIB-REF-MH-FACT", jurisdiction: "MH", conditions: [], frequency: "ANNUAL_CY", due: monthDay(31, 1), criticality: "HIGH", department: "HR" },
  { code: "MH-FACTORY-HALF-YEARLY", title: "File the factory half-yearly return (Maharashtra, Form 28)", description: "File the half-yearly return for January to June by 31 July.", type: "RETURN", ref: "LIB-REF-MH-FACT", jurisdiction: "MH", conditions: [], frequency: "ANNUAL_CY", due: beforeYearEnd(153), criticality: "MEDIUM", department: "HR" },
  { code: "MH-HEALTH-CHECKUP", title: "Annual health check-up of workers (Maharashtra)", description: "Arrange the free annual medical examination for workers of the age notified by the state, by a qualified medical officer, and keep the records.", type: "INSPECTION", ref: "LIB-REF-MH-FACT", jurisdiction: "MH", conditions: [], frequency: "ANNUAL_CY", due: beforeYearEnd(245), criticality: "HIGH", department: "EHS" },
  { code: "MH-ACCIDENT-NOTICE", title: "Report an accident or dangerous occurrence (Maharashtra)", description: "Inform the Inspector immediately and send written notice in the prescribed form within the time the rules allow.", type: "REPORT", ref: "LIB-REF-MH-FACT", jurisdiction: "MH", conditions: [], frequency: "EVENT", due: afterEvent(0), criticality: "CRITICAL", department: "EHS", checker: false },
  { code: "MH-WAGE-REGISTERS", title: "Maintain consolidated registers and issue wage slips (Maharashtra)", description: "Keep the employee register (Form I), wages/overtime/fines/deductions register (Form IV) and attendance-cum-muster roll (Form IX); issue wage slips (Form V) on or before the wage date.", type: "REGISTER", ref: "LIB-REF-MH-COW", jurisdiction: "MH", conditions: [], frequency: "MONTHLY", due: monthDay(7, 1), criticality: "MEDIUM", department: "HR", evidence: SHEETS, effectiveFrom: "2026-11-05" },
  { code: "MH-SS-ANNUAL-RETURN", title: "Upload the unified annual return (Maharashtra)", description: "Upload the unified annual return under the Social Security (Maharashtra) Rules on the state labour portal by the end of February.", type: "RETURN", ref: "LIB-REF-MH-SS", jurisdiction: "MH", conditions: [], frequency: "ANNUAL_CY", due: monthDay(29, 2), criticality: "HIGH", department: "HR", effectiveFrom: "2026-12-01" },
  { code: "MH-RESKILLING-DEPOSIT", title: "Deposit reskilling fund amount on retrenchment (Maharashtra)", description: "Deposit 15 days' last-drawn wages of each retrenched worker to the reskilling fund within 10 days of retrenchment.", type: "PAYMENT", ref: "LIB-REF-MH-IR", jurisdiction: "MH", conditions: [], frequency: "EVENT", due: afterEvent(10), criticality: "HIGH", department: "FINANCE", effectiveFrom: "2026-12-01" },
  { code: "MH-PT-MONTHLY", title: "Pay professional tax and file PTRC return (Maharashtra)", description: "Pay professional tax deducted from salaries and file the PTRC return by the last day of the month (monthly filers; annual filers pay by 31 March).", type: "PAYMENT", ref: "LIB-REF-MH-PT", jurisdiction: "MH", conditions: [], frequency: "MONTHLY", due: monthDay(31, 0), criticality: "HIGH", department: "FINANCE", effectiveFrom: "2025-04-01" },
  { code: "MH-LWF-HALF-YEARLY", title: "Pay labour welfare fund contribution (Maharashtra)", description: "Pay the employee and employer LWF contributions for June and December by 15 July and 15 January.", type: "PAYMENT", ref: "LIB-REF-MH-LWF", jurisdiction: "MH", conditions: [], frequency: "HALF_YEARLY_CY", due: monthDay(15, 1), criticality: "MEDIUM", department: "FINANCE", effectiveFrom: "2025-01-01" },
  { code: "MH-FIRE-FORM-B", title: "Submit the fire safety certificate in Form B (Maharashtra)", description: "Have a licensed agency inspect fire-fighting installations and submit the Form B certificate to the fire authority in January and July.", type: "RETURN", ref: "LIB-REF-MH-FIRE", jurisdiction: "MH", conditions: [], frequency: "HALF_YEARLY_CY", due: monthDay(31, 1), criticality: "CRITICAL", department: "EHS", effectiveFrom: "2025-01-01" },
];

export const LIBRARY_TEMPLATES: LibraryTemplate[] = [...CENTRAL, ...GUJARAT, ...MAHARASHTRA].map(template);
