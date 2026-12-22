/**
 * End-to-end backend flow against the Firestore, Auth and Storage emulators:
 * company set-up → definition approval → obligation generation → assignment
 * → evidence → maker / checker / approver workflow → audit trail.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { assertEmulators, clearAuth, clearFirestore, req } from "./setup";

assertEmulators();

// Imported after the environment check so Firebase Admin connects to the emulators.
const { db, auth, storage } = await import("../../src/services/common");
const { DEFAULT_LOOKUPS } = await import("../../src/scripts/defaultLookups");
const { DEFAULT_SYSTEM, DEFAULT_NOTIFICATIONS } = await import("../../src/services/config");
const api = await import("../../src/index");
const { todayInIndia, addDays } = await import("../../src/domain/dates");

const SUPER = "super-admin";
let companyId = "";
let establishmentId = "";
const uids: Record<string, string> = {};
let definitionId = "";
let obligationId = "";
let evidenceId = "";

async function expectError(p: Promise<unknown>, code: string, text?: RegExp) {
  await expect(p).rejects.toMatchObject({ code });
  if (text) await expect(p).rejects.toThrow(text);
}

const definitionContent = (over: Record<string, unknown> = {}) => ({
  code: "PF-ECR",
  title: "Monthly PF ECR filing",
  description: "Electronic challan cum return for provident fund contributions",
  complianceType: "RETURN",
  lawName: "Social security",
  actName: "Employees' Provident Funds and Miscellaneous Provisions Act, 1952",
  ruleName: "EPF Scheme, 1952",
  section: "Para 38",
  scope: "ESTABLISHMENT",
  frequency: "MONTHLY",
  criticality: "HIGH",
  applicability: {
    kind: "group",
    combinator: "AND",
    children: [{ kind: "condition", field: "employeeCount", operator: "GREATER_THAN_OR_EQUAL", value: 20 }],
  },
  dueDateRule: { type: "DAY_OF_MONTH_AFTER_PERIOD_END", day: 15, monthOffset: 1, holidayAdjustment: "NONE" },
  evidenceRequired: true,
  evidenceTypes: ["PDF"],
  makerRequired: true,
  checkerRequired: true,
  approverRequired: true,
  eventBased: false,
  reminderRule: { offsetsDays: [7, 1], escalationDays: [3] },
  effectiveFrom: addDays(todayInIndia(), -120),
  effectiveTo: null,
  department: "HR",
  ...over,
});

beforeAll(async () => {
  await clearFirestore();
  await clearAuth();
  await db.doc("config/lookups").set(DEFAULT_LOOKUPS);
  await db.doc("config/system").set(DEFAULT_SYSTEM);
  await db.doc("config/notifications").set(DEFAULT_NOTIFICATIONS);
  await db.doc(`users/${SUPER}`).set({ email: "super@test.local", displayName: "Super", superAdmin: true, active: true, memberships: {} });
});

describe("company set-up", () => {
  it("rejects unauthenticated and non-admin callers", async () => {
    await expectError(api.createCompany.run(req(null, {})), "unauthenticated");
    await db.doc("users/nobody").set({ email: "nobody@test.local", active: true, superAdmin: false });
    await expectError(api.createCompany.run(req("nobody", {})), "permission-denied");
  });

  it("creates a company, an establishment and members", async () => {
    const company = await api.createCompany.run(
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
    companyId = company.companyId;
    await expectError(
      api.createCompany.run(req(SUPER, { name: "Bad", companyType: "NOPE", industry: "MANUFACTURING", state: "MH", employeeCount: 1, contractWorkerCount: 0 })),
      "invalid-argument",
      /Company type/,
    );
    const est = await api.upsertEstablishment.run(
      req(SUPER, {
        companyId,
        name: "Pune Plant",
        code: "pune",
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
    establishmentId = est.establishmentId;
    const people: Array<[string, string[]]> = [
      ["admin1", ["COMPANY_ADMIN"]],
      ["admin2", ["COMPANY_ADMIN"]],
      ["maker", ["MAKER"]],
      ["checker", ["CHECKER"]],
      ["approver", ["APPROVER"]],
      ["auditor", ["AUDITOR"]],
    ];
    for (const [name, roles] of people) {
      const r = await api.upsertMember.run(req(SUPER, { companyId, email: `${name}@test.local`, displayName: name, roles, establishmentIds: [] }));
      uids[name] = r.uid;
    }
    const user = await db.doc(`users/${uids.maker}`).get();
    expect(user.get(`memberships.${companyId}.roles`)).toEqual(["MAKER"]);
    expect((await auth.getUser(uids.maker)).email).toBe("maker@test.local");
  });

  it("does not let a Company Admin grant Company Admin", async () => {
    await expectError(
      api.upsertMember.run(req(uids.admin1, { companyId, email: "x@test.local", displayName: "X", roles: ["COMPANY_ADMIN"] })),
      "permission-denied",
    );
  });
});

/** Signs in through the Auth emulator's REST API; resolves to true when the password works. */
async function canSignIn(email: string, password: string): Promise<boolean> {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const r = await fetch(`http://${host}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  return r.ok;
}

describe("Super Admin user passwords and login links", () => {
  it("lets a Super Admin create a user with a first password", async () => {
    const r = await api.upsertMember.run(req(SUPER, { companyId, email: "newstarter@test.local", displayName: "New Starter", roles: ["AUDITOR"], password: "Starter123" }));
    expect(r.passwordSetupLink).toBeNull();
    expect(await canSignIn("newstarter@test.local", "Starter123")).toBe(true);
    const audit = await db.collection("auditLogs").where("recordId", "==", r.uid).where("action", "==", "MEMBER_ADDED").get();
    expect(audit.docs[0].get("next")).not.toHaveProperty("password");
    expect(audit.docs[0].get("next.passwordSetBy")).toBe("SUPER_ADMIN");
  });

  it("refuses a weak first password, a password from a Company Admin, and a password for an existing account", async () => {
    await expectError(api.upsertMember.run(req(SUPER, { companyId, email: "weak@test.local", displayName: "Weak", roles: ["AUDITOR"], password: "short" })), "invalid-argument", /at least 8 characters/);
    await expectError(api.upsertMember.run(req(uids.admin1, { companyId, email: "byadmin@test.local", displayName: "By Admin", roles: ["AUDITOR"], password: "Starter123" })), "permission-denied");
    await expectError(api.upsertMember.run(req(SUPER, { companyId, email: "maker@test.local", displayName: "maker", roles: ["MAKER"], password: "Another123" })), "failed-precondition");
  });

  it("lets a Super Admin set a new password, which signs the user out everywhere", async () => {
    const before = (await auth.getUser(uids.auditor)).tokensValidAfterTime;
    await new Promise((r) => setTimeout(r, 1100));
    await api.setUserPassword.run(req(SUPER, { uid: uids.auditor, password: "Changed456" }));
    expect(await canSignIn("auditor@test.local", "Changed456")).toBe(true);
    expect((await auth.getUser(uids.auditor)).tokensValidAfterTime).not.toBe(before);
    const audit = await db.collection("auditLogs").where("recordId", "==", uids.auditor).where("action", "==", "PASSWORD_SET_BY_SUPER_ADMIN").get();
    expect(audit.size).toBe(1);
    expect(JSON.stringify(audit.docs[0].data())).not.toContain("Changed456");
  });

  it("keeps password changes to Super Admins, with strong passwords, for other users", async () => {
    await expectError(api.setUserPassword.run(req(uids.admin1, { uid: uids.maker, password: "Changed456" })), "permission-denied");
    await expectError(api.setUserPassword.run(req(SUPER, { uid: uids.maker, password: "changed456" })), "invalid-argument", /capital letter/);
    await expectError(api.setUserPassword.run(req(SUPER, { uid: SUPER, password: "Changed456" })), "permission-denied");
    await expectError(api.setUserPassword.run(req(SUPER, { uid: "no-such-user", password: "Changed456" })), "not-found");
  });

  it("issues a login link to copy, or records an emailed one", async () => {
    const copy = await api.issueLoginLink.run(req(SUPER, { uid: uids.checker, delivery: "COPY", continueUrl: "http://localhost:5173/" }));
    expect(copy.email).toBe("checker@test.local");
    expect(copy.link).toMatch(/oobCode=/);
    const emailed = await api.issueLoginLink.run(req(SUPER, { uid: uids.checker, delivery: "EMAIL" }));
    expect(emailed.link).toBeNull();
    const actions = (await db.collection("auditLogs").where("recordId", "==", uids.checker).get()).docs.map((d) => d.get("action"));
    expect(actions).toEqual(expect.arrayContaining(["LOGIN_LINK_ISSUED", "LOGIN_LINK_EMAILED"]));
    await expectError(api.issueLoginLink.run(req(uids.admin1, { uid: uids.checker, delivery: "COPY" })), "permission-denied");
    await expectError(api.issueLoginLink.run(req(SUPER, { uid: uids.checker, delivery: "COPY", continueUrl: "javascript:alert(1)" })), "invalid-argument");
  });
});

describe("compliance definitions", () => {
  it("creates a definition pending approval and blocks self-approval", async () => {
    const r = await api.saveDefinition.run(req(uids.admin1, { companyId, content: definitionContent() }));
    definitionId = r.definitionId;
    expect(r.version).toBe(1);
    const def = await db.doc(`companies/${companyId}/definitions/${definitionId}`).get();
    expect(def.get("status")).toBe("PENDING_APPROVAL");
    await expectError(api.decideDefinition.run(req(uids.admin1, { companyId, definitionId, version: 1, decision: "APPROVE" })), "permission-denied");
    await expectError(api.decideDefinition.run(req(uids.maker, { companyId, definitionId, version: 1, decision: "APPROVE" })), "permission-denied");
  });

  it("validates fields and prevents duplicate codes", async () => {
    await expectError(api.saveDefinition.run(req(uids.admin1, { companyId, content: definitionContent({ code: "X2", frequency: "NOPE" }) })), "invalid-argument");
    await expectError(api.saveDefinition.run(req(uids.admin1, { companyId, content: definitionContent({ code: "pf-ecr", title: "Something else" }) })), "already-exists");
  });

  it("approves the definition and keeps versions on change", async () => {
    await api.decideDefinition.run(req(uids.admin2, { companyId, definitionId, version: 1, decision: "APPROVE" }));
    let def = await db.doc(`companies/${companyId}/definitions/${definitionId}`).get();
    expect(def.get("status")).toBe("ACTIVE");
    expect(def.get("currentVersion")).toBe(1);

    const v2 = await api.saveDefinition.run(req(uids.admin1, { companyId, definitionId, content: definitionContent({ criticality: "CRITICAL" }) }));
    expect(v2.version).toBe(2);
    await api.decideDefinition.run(req(uids.admin2, { companyId, definitionId, version: 2, decision: "REJECT", remarks: "Keep HIGH" }));
    def = await db.doc(`companies/${companyId}/definitions/${definitionId}`).get();
    expect(def.get("currentVersion")).toBe(1);
    expect(def.get("current.criticality")).toBe("HIGH");
    const versions = await db.collection(`companies/${companyId}/definitions/${definitionId}/versions`).get();
    expect(versions.docs.map((d) => d.get("status")).sort()).toEqual(["APPROVED", "REJECTED"]);
  });
});

describe("obligations and workflow", () => {
  it("generates obligations once", async () => {
    const first = await api.generateObligations.run(req(uids.admin1, { companyId }));
    expect(first.applicable).toBe(1);
    expect(first.created).toBeGreaterThan(0);
    const second = await api.generateObligations.run(req(uids.admin1, { companyId }));
    expect(second.created).toBe(0);
    const obligations = await db.collection(`companies/${companyId}/obligations`).orderBy("dueDate").get();
    expect(obligations.size).toBe(first.created);
    obligationId = obligations.docs[0].id;
    const o = obligations.docs[0].data();
    expect(o.establishmentId).toBe(establishmentId);
    expect(o.dueDate.slice(8)).toBe("15");
    const applicability = await db.doc(`companies/${companyId}/applicability/${definitionId}__${establishmentId}`).get();
    expect(applicability.get("applicable")).toBe(true);
    expect(applicability.get("matchedConditions")[0]).toContain("employeeCount (80)");
  });

  it("assigns Maker, Checker and Approver", async () => {
    await expectError(
      api.assignObligation.run(req(uids.admin1, { companyId, obligationIds: [obligationId], makerId: uids.maker, checkerId: uids.maker, approverId: uids.approver })),
      "invalid-argument",
    );
    const bad = await api.assignObligation.run(req(uids.admin1, { companyId, obligationIds: [obligationId], makerId: uids.checker, checkerId: uids.maker, approverId: uids.approver }));
    expect(bad.failed).toBe(1);
    const r = await api.assignObligation.run(req(uids.admin1, { companyId, obligationIds: [obligationId], makerId: uids.maker, checkerId: uids.checker, approverId: uids.approver }));
    expect(r.assigned).toBe(1);
  });

  it("requires evidence, then accepts a verified upload", async () => {
    const draft = { completedOn: todayInIndia(), referenceNumber: "ECR-123", details: "Filed on the EPFO portal" };
    await expectError(
      api.transitionObligation.run(req(uids.maker, { companyId, obligationId, action: "SUBMIT", clientRequestId: "r-submit-0", draft })),
      "invalid-argument",
      /Evidence is required/,
    );
    await expectError(
      api.beginEvidenceUpload.run(req(uids.maker, { companyId, obligationId, fileName: "challan.exe", contentType: "application/octet-stream", sizeBytes: 10 })),
      "invalid-argument",
    );
    const body = Buffer.from("%PDF-1.4 test evidence");
    const begin = await api.beginEvidenceUpload.run(req(uids.maker, { companyId, obligationId, fileName: "challan.pdf", contentType: "application/pdf", sizeBytes: body.length }));
    await expectError(api.completeEvidenceUpload.run(req(uids.maker, { companyId, obligationId, evidenceId: begin.evidenceId })), "failed-precondition");
    await storage().bucket().file(begin.storagePath).save(body, { contentType: "application/pdf" });
    const done = await api.completeEvidenceUpload.run(req(uids.maker, { companyId, obligationId, evidenceId: begin.evidenceId }));
    expect(done).toMatchObject({ status: "ACTIVE", version: 1 });
    evidenceId = begin.evidenceId;
    const o = await db.doc(`companies/${companyId}/obligations/${obligationId}`).get();
    expect(o.get("evidenceCount")).toBe(1);
  });

  it("runs maker → checker → approver with segregation and replay protection", async () => {
    const draft = { completedOn: todayInIndia(), referenceNumber: "ECR-123", details: "Filed on the EPFO portal" };
    const submit = { companyId, obligationId, action: "SUBMIT", clientRequestId: "r-submit-1", draft };
    const s1 = await api.transitionObligation.run(req(uids.maker, submit));
    expect(s1).toEqual({ status: "SUBMITTED", replayed: false });
    // An offline retry of the same request does not submit twice.
    expect(await api.transitionObligation.run(req(uids.maker, submit))).toEqual({ status: "SUBMITTED", replayed: true });

    await expectError(api.transitionObligation.run(req(uids.approver, { companyId, obligationId, action: "APPROVE", clientRequestId: "r-early" })), "invalid-argument");
    await expectError(
      api.transitionObligation.run(req(uids.checker, { companyId, obligationId, action: "RETURN", clientRequestId: "r-ret-0" })),
      "invalid-argument",
      /Remarks are required/,
    );
    await api.transitionObligation.run(req(uids.checker, { companyId, obligationId, action: "RETURN", remarks: "Attach the TRRN page", clientRequestId: "r-ret-1" }));
    await api.transitionObligation.run(req(uids.maker, { ...submit, clientRequestId: "r-submit-2" }));
    await expectError(
      api.transitionObligation.run(req(uids.checker, { companyId, obligationId, action: "VERIFY", expectedStatus: "RETURNED", clientRequestId: "r-stale" })),
      "failed-precondition",
    );
    await api.transitionObligation.run(req(uids.checker, { companyId, obligationId, action: "VERIFY", clientRequestId: "r-verify" }));
    const approved = await api.transitionObligation.run(req(uids.approver, { companyId, obligationId, action: "APPROVE", remarks: "OK", clientRequestId: "r-approve" }));
    expect(approved.status).toBe("APPROVED");

    const o = (await db.doc(`companies/${companyId}/obligations/${obligationId}`).get()).data()!;
    expect(o.locked).toBe(true);
    expect(o.submissionVersion).toBe(2);
    await expectError(api.transitionObligation.run(req(uids.maker, { companyId, obligationId, action: "SAVE_DRAFT", clientRequestId: "r-late" })), "invalid-argument");
    await expectError(api.withdrawEvidence.run(req(uids.maker, { companyId, obligationId, evidenceId, reason: "late" })), "failed-precondition");

    const submissions = await db.collection(`companies/${companyId}/obligations/${obligationId}/submissions`).get();
    expect(submissions.size).toBe(2);
    expect(submissions.docs.find((d) => d.id === "1")!.get("outcome")).toBe("RETURNED");
    const history = await db.collection(`companies/${companyId}/obligations/${obligationId}/history`).get();
    expect(history.docs.map((d) => d.get("action"))).toEqual(expect.arrayContaining(["GENERATED", "ASSIGNED", "EVIDENCE_ADDED", "SUBMIT", "RETURN", "VERIFY", "APPROVE"]));
    const notifications = await db.collection(`users/${uids.maker}/notifications`).get();
    expect(notifications.docs.some((d) => d.get("body") === "Approved.")).toBe(true);
  });

  it("reopens only with a Company Admin and a reason", async () => {
    await expectError(api.transitionObligation.run(req(uids.approver, { companyId, obligationId, action: "REOPEN", remarks: "x", clientRequestId: "r-reopen-0" })), "permission-denied");
    await expectError(api.transitionObligation.run(req(uids.admin1, { companyId, obligationId, action: "REOPEN", clientRequestId: "r-reopen-1" })), "invalid-argument");
    const r = await api.transitionObligation.run(req(uids.admin1, { companyId, obligationId, action: "REOPEN", remarks: "Wrong month filed", clientRequestId: "r-reopen-2" }));
    expect(r.status).toBe("RETURNED");
  });

  it("records an audit trail", async () => {
    const audit = await db.collection("auditLogs").where("companyId", "==", companyId).get();
    const actions = audit.docs.map((d) => d.get("action"));
    expect(actions).toEqual(
      expect.arrayContaining(["COMPANY_CREATED", "MEMBER_ADDED", "DEFINITION_CREATED", "DEFINITION_VERSION_APPROVED", "OBLIGATIONS_GENERATED", "OBLIGATION_ASSIGNED", "EVIDENCE_UPLOADED", "WORKFLOW_SUBMIT", "WORKFLOW_APPROVE", "WORKFLOW_REOPEN"]),
    );
  });
});

describe("maintenance", () => {
  it("runs without duplicating obligations or notifications", async () => {
    const a = await api.runMaintenance.run(req(uids.admin1, { companyId }));
    const b = await api.runMaintenance.run(req(uids.admin1, { companyId }));
    expect(a.created).toBe(0);
    expect(b.notifications).toBe(0);
  });
});
