/**
 * Starting configuration loaded by `npm run seed`. These are editable lookup
 * lists (labels, codes, colours), not compliance content. The factory
 * compliance library is loaded separately (`npm run seed:library` or the
 * Admin console). Administrators maintain all of this from the console.
 */
const item = (code: string, label: string, extra: Record<string, unknown> = {}) => ({ code, label, active: true, ...extra });

const STATES: Array<[string, string]> = [
  ["AN", "Andaman and Nicobar Islands"], ["AP", "Andhra Pradesh"], ["AR", "Arunachal Pradesh"], ["AS", "Assam"], ["BR", "Bihar"],
  ["CH", "Chandigarh"], ["CT", "Chhattisgarh"], ["DH", "Dadra and Nagar Haveli and Daman and Diu"], ["DL", "Delhi"], ["GA", "Goa"],
  ["GJ", "Gujarat"], ["HR", "Haryana"], ["HP", "Himachal Pradesh"], ["JK", "Jammu and Kashmir"], ["JH", "Jharkhand"],
  ["KA", "Karnataka"], ["KL", "Kerala"], ["LA", "Ladakh"], ["LD", "Lakshadweep"], ["MP", "Madhya Pradesh"],
  ["MH", "Maharashtra"], ["MN", "Manipur"], ["ML", "Meghalaya"], ["MZ", "Mizoram"], ["NL", "Nagaland"],
  ["OR", "Odisha"], ["PY", "Puducherry"], ["PB", "Punjab"], ["RJ", "Rajasthan"], ["SK", "Sikkim"],
  ["TN", "Tamil Nadu"], ["TG", "Telangana"], ["TR", "Tripura"], ["UP", "Uttar Pradesh"], ["UT", "Uttarakhand"], ["WB", "West Bengal"],
];

export const DEFAULT_LOOKUPS = {
  complianceTypes: [
    item("RETURN", "Return / Filing"), item("PAYMENT", "Payment / Remittance"), item("REGISTER", "Register / Record maintenance"),
    item("LICENSE", "Licence / Registration renewal"), item("DISPLAY", "Display / Notice"), item("INSPECTION", "Inspection / Audit"),
    item("REPORT", "Report / Intimation"), item("OTHER", "Other"),
  ],
  scopes: [item("COMPANY", "Company"), item("ESTABLISHMENT", "Establishment")],
  frequencies: [
    item("MONTHLY", "Monthly", { periodMonths: 1, anchorMonth: 4 }),
    item("QUARTERLY", "Quarterly", { periodMonths: 3, anchorMonth: 4 }),
    item("HALF_YEARLY", "Half-yearly", { periodMonths: 6, anchorMonth: 4 }),
    item("HALF_YEARLY_CY", "Half-yearly (Jan–Jun, Jul–Dec)", { periodMonths: 6, anchorMonth: 1 }),
    item("ANNUAL_FY", "Annual (financial year)", { periodMonths: 12, anchorMonth: 4 }),
    item("ANNUAL_CY", "Annual (calendar year)", { periodMonths: 12, anchorMonth: 1 }),
    item("ONE_TIME", "One time", { periodMonths: 0, anchorMonth: 4 }),
    item("EVENT", "Event based", { periodMonths: -1, anchorMonth: 4 }),
  ],
  criticalities: [
    item("CRITICAL", "Critical", { rank: 1, color: "#B3261E" }), item("HIGH", "High", { rank: 2, color: "#E8710A" }),
    item("MEDIUM", "Medium", { rank: 3, color: "#B58B00" }), item("LOW", "Low", { rank: 4, color: "#2E7D32" }),
  ],
  industries: [
    item("MANUFACTURING", "Manufacturing"), item("IT_ITES", "IT / ITES"), item("CONSTRUCTION", "Construction"), item("RETAIL", "Retail and trade"),
    item("HOSPITALITY", "Hospitality"), item("HEALTHCARE", "Healthcare"), item("LOGISTICS", "Logistics"), item("SERVICES", "Services"), item("OTHER", "Other"),
  ],
  establishmentTypes: [
    item("FACTORY", "Factory"), item("SHOP_ESTABLISHMENT", "Shop / commercial establishment"), item("OFFICE", "Office"),
    item("WAREHOUSE", "Warehouse"), item("CONSTRUCTION_SITE", "Construction site"), item("BRANCH", "Branch"),
  ],
  companyTypes: [
    item("PVT_LTD", "Private limited company"), item("PUBLIC_LTD", "Public limited company"), item("LLP", "Limited liability partnership"),
    item("PARTNERSHIP", "Partnership firm"), item("PROPRIETORSHIP", "Proprietorship"), item("TRUST_SOCIETY", "Trust / Society"), item("GOVERNMENT", "Government / PSU"),
  ],
  states: STATES.map(([code, label]) => item(code, label)),
  registrationTypes: [
    item("EPF", "EPF registration"), item("ESIC", "ESIC registration"), item("PT", "Professional Tax registration"), item("LWF", "Labour Welfare Fund"),
    item("FACTORY_LICENSE", "Factory licence"), item("SHOP_ACT", "Shops and Establishments registration"), item("CLRA_PE", "Contract Labour principal employer registration"),
    item("CLRA_LICENSE", "Contract Labour contractor licence"), item("GST", "GST registration"), item("OSH_REGISTRATION", "OSH Code registration"),
  ],
  businessActivities: [
    item("HAZARDOUS_PROCESS", "Hazardous process"), item("NIGHT_SHIFT_WOMEN", "Women employed in night shifts"), item("CANTEEN", "Canteen"),
    item("CRECHE", "Creche"), item("CONTRACT_LABOUR", "Engages contract labour"), item("INTERSTATE_MIGRANT", "Inter-state migrant workers"),
    item("BOILER", "Operates a boiler"), item("HAZARDOUS_WASTE", "Generates hazardous waste"), item("POLLUTION_CONSENT", "Holds pollution control board consent"),
  ],
  departments: [item("HR", "Human Resources"), item("FINANCE", "Finance"), item("ADMIN", "Administration"), item("EHS", "Environment, Health and Safety"), item("LEGAL", "Legal")],
  evidenceTypes: [
    item("PDF", "PDF", { extensions: ["pdf"], mimeTypes: ["application/pdf"] }),
    item("JPG", "JPEG image", { extensions: ["jpg", "jpeg"], mimeTypes: ["image/jpeg"] }),
    item("PNG", "PNG image", { extensions: ["png"], mimeTypes: ["image/png"] }),
    item("XLS", "Excel 97-2003", { extensions: ["xls"], mimeTypes: ["application/vnd.ms-excel"] }),
    item("XLSX", "Excel", { extensions: ["xlsx"], mimeTypes: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"] }),
    item("DOC", "Word 97-2003", { extensions: ["doc"], mimeTypes: ["application/msword"] }),
    item("DOCX", "Word", { extensions: ["docx"], mimeTypes: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"] }),
  ],
  obligationStatuses: [
    item("PENDING", "Pending", { color: "#607D8B" }), item("DUE", "Due", { color: "#B58B00" }), item("IN_PROGRESS", "In progress", { color: "#1565C0" }),
    item("SUBMITTED", "Submitted", { color: "#6A1B9A" }), item("UNDER_REVIEW", "Under review", { color: "#4527A0" }), item("RETURNED", "Returned", { color: "#E8710A" }),
    item("APPROVED", "Approved", { color: "#2E7D32" }), item("OVERDUE", "Overdue", { color: "#B3261E" }), item("COMPLETED", "Completed", { color: "#1B5E20" }),
    item("REJECTED", "Rejected", { color: "#8E0000" }), item("CANCELLED", "Cancelled", { color: "#455A64" }),
  ],
  definitionStatuses: [
    item("DRAFT", "Draft", { color: "#607D8B" }), item("PENDING_APPROVAL", "Pending approval", { color: "#B58B00" }), item("ACTIVE", "Active", { color: "#2E7D32" }),
    item("INACTIVE", "Inactive", { color: "#455A64" }), item("REJECTED", "Rejected", { color: "#B3261E" }),
  ],
};
