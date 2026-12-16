/**
 * Demo data for the local emulators only: a company with one establishment,
 * people in every role (password "Demo@12345"), an approved PF definition,
 * generated obligations assigned to the demo Maker / Checker / Approver.
 *
 *   firebase emulators:start --project demo-complydesk     (from the repo root)
 *   npm run build && npm run seed:demo                       (in backend/functions)
 *
 * Refuses to run unless the Firestore and Auth emulator variables are set.
 * Prints the ids it created as JSON.
 */
import type { CallableRequest } from "firebase-functions/v2/https";

for (const v of ["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST"]) {
  if (!process.env[v]) {
    console.error(`${v} is not set. seed:demo only runs against the emulators.`);
    process.exit(1);
  }
}
process.env.GCLOUD_PROJECT ??= "demo-complydesk";

export const DEMO_PASSWORD = "Demo@12345";

function req<T>(uid: string, data: T): CallableRequest<T> {
  return {
    data,
    auth: { uid, token: { email: `${uid}@demo.local` } },
    rawRequest: {},
    acceptsStreaming: false,
  } as unknown as CallableRequest<T>;
}

async function main() {
  const { db, auth } = await import("../services/common");
  const { DEFAULT_LOOKUPS } = await import("./defaultLookups");
  const { DEFAULT_SYSTEM, DEFAULT_NOTIFICATIONS } = await import("../services/config");
  const { todayInIndia, addDays } = await import("../domain/dates");
  const api = await import("../index");

  await db.doc("config/lookups").set(DEFAULT_LOOKUPS);
  await db.doc("config/system").set(DEFAULT_SYSTEM);
  await db.doc("config/notifications").set(DEFAULT_NOTIFICATIONS);
  const { loadComplianceLibrary } = await import("../services/library");
  const { SYSTEM_ACTOR } = await import("../services/audit");
  await loadComplianceLibrary(SYSTEM_ACTOR, { update: true });

  const superUser = await auth.createUser({ email: "super@demo.local", password: DEMO_PASSWORD, displayName: "Super Admin" }).catch(() => auth.getUserByEmail("super@demo.local"));
  await db.doc(`users/${superUser.uid}`).set({ email: "super@demo.local", displayName: "Super Admin", superAdmin: true, active: true, memberships: {} }, { merge: true });
  const SUPER = superUser.uid;

  const { companyId } = await api.createCompany.run(
    req(SUPER, {
      name: "Acme Industries",
      companyType: "PVT_LTD",
      industry: "MANUFACTURING",
      state: "MH",
      employeeCount: 120,
      contractWorkerCount: 30,
      registrations: ["EPF", "ESIC"],
      businessActivities: [],
    }),
  );
  const { establishmentId } = await api.upsertEstablishment.run(
    req(SUPER, {
      companyId,
      name: "Pune Plant",
      code: "PUNE",
      establishmentType: "FACTORY",
      state: "MH",
      city: "Pune",
      employeeCount: 80,
      contractWorkerCount: 20,
      registrations: ["FACTORY_LICENSE"],
      departments: ["HR"],
      status: "ACTIVE",
    }),
  );
  const people: Array<[string, string, string[]]> = [
    ["admin1", "Asha Admin", ["COMPANY_ADMIN"]],
    ["admin2", "Arun Admin", ["COMPANY_ADMIN"]],
    ["manager", "Meera Manager", ["COMPLIANCE_MANAGER"]],
    ["maker", "Mohan Maker", ["MAKER"]],
    ["checker", "Chitra Checker", ["CHECKER"]],
    ["approver", "Anil Approver", ["APPROVER"]],
    ["auditor", "Uma Auditor", ["AUDITOR"]],
  ];
  const uids: Record<string, string> = {};
  for (const [key, displayName, roles] of people) {
    const email = `${key}@demo.local`;
    const r = await api.upsertMember.run(req(SUPER, { companyId, email, displayName, roles, establishmentIds: [] }));
    uids[key] = r.uid;
    await auth.updateUser(r.uid, { password: DEMO_PASSWORD });
  }

  const content = (over: Record<string, unknown>): Record<string, unknown> => ({
    description: "",
    complianceType: "RETURN",
    lawName: "Social security",
    actName: "Employees' Provident Funds and Miscellaneous Provisions Act, 1952",
    ruleName: "EPF Scheme, 1952",
    section: "Para 38",
    scope: "ESTABLISHMENT",
    frequency: "MONTHLY",
    criticality: "HIGH",
    applicability: { kind: "group", combinator: "AND", children: [{ kind: "condition", field: "employeeCount", operator: "GREATER_THAN_OR_EQUAL", value: 20 }] },
    dueDateRule: { type: "DAY_OF_MONTH_AFTER_PERIOD_END", day: 15, monthOffset: 1, holidayAdjustment: "NONE" },
    evidenceRequired: true,
    evidenceTypes: ["PDF"],
    makerRequired: true,
    checkerRequired: true,
    approverRequired: true,
    eventBased: false,
    reminderRule: { offsetsDays: [7, 3, 1, 0], escalationDays: [3] },
    effectiveFrom: addDays(todayInIndia(), -120),
    effectiveTo: null,
    department: "HR",
    ...over,
  });
  const definitions: Record<string, string> = {};
  for (const c of [
    content({ code: "PF-ECR", title: "Monthly PF ECR filing" }),
    content({
      code: "ACC-REPORT", title: "Accident report (Form 18)", complianceType: "REPORT", eventBased: true, frequency: "EVENT",
      criticality: "CRITICAL", applicability: null, dueDateRule: { type: "DAYS_AFTER_EVENT", days: 2, holidayAdjustment: "NONE" },
      checkerRequired: false, evidenceRequired: false, actName: "Factories Act, 1948", section: "Section 88",
    }),
  ]) {
    const saved = await api.saveDefinition.run(req(uids.admin1, { companyId, content: c }));
    await api.decideDefinition.run(req(uids.admin2, { companyId, definitionId: saved.definitionId, version: saved.version, decision: "APPROVE" }));
    definitions[String((c as Record<string, unknown>).code)] = saved.definitionId;
  }

  const generated = await api.generateObligations.run(req(uids.admin1, { companyId }));
  const all = await db.collection(`companies/${companyId}/obligations`).orderBy("dueDate").get();
  await api.assignObligation.run(
    req(uids.admin1, { companyId, obligationIds: all.docs.map((d) => d.id), makerId: uids.maker, checkerId: uids.checker, approverId: uids.approver }),
  );

  console.log(JSON.stringify({ companyId, establishmentId, definitions, uids, superAdmin: SUPER, password: DEMO_PASSWORD, obligations: all.docs.map((d) => ({ id: d.id, dueDate: d.get("dueDate"), status: d.get("status") })), generated }, null, 2));
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
