/** Firestore and Storage security rules, tested against the emulators. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { assertFails, assertSucceeds, initializeTestEnvironment, RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, getDocs, collection, query, where, setDoc, updateDoc, serverTimestamp, deleteDoc } from "firebase/firestore";
import { ref, uploadBytes, getBytes } from "firebase/storage";
import { afterAll, beforeAll, describe, it } from "vitest";
import { assertEmulators, PROJECT_ID } from "./setup";

assertEmulators();

let env: RulesTestEnvironment;
const C = "acme";
const E1 = "plant1";
const E2 = "plant2";

const hostPort = (v: string) => {
  const [host, port] = String(process.env[v]).split(":");
  return { host, port: Number(port) };
};

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(resolve(__dirname, "../../../firestore.rules"), "utf8"), ...hostPort("FIRESTORE_EMULATOR_HOST") },
    storage: { rules: readFileSync(resolve(__dirname, "../../../storage.rules"), "utf8"), ...hostPort("FIREBASE_STORAGE_EMULATOR_HOST") },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const user = (uid: string, extra: object = {}) => setDoc(doc(db, `users/${uid}`), { email: `${uid}@x`, active: true, superAdmin: false, ...extra });
    await user("super", { superAdmin: true });
    await user("admin");
    await user("maker");
    await user("plant2maker");
    await user("outsider");
    await user("gone", { active: false });
    await setDoc(doc(db, `companies/${C}`), { name: "Acme", status: "ACTIVE" });
    const member = (uid: string, roles: string[], establishmentIds: string[] = [], active = true) =>
      setDoc(doc(db, `companies/${C}/members/${uid}`), { uid, roles, establishmentIds, active });
    await member("admin", ["COMPANY_ADMIN"]);
    await member("maker", ["MAKER"], [E1]);
    await member("plant2maker", ["MAKER"], [E2]);
    await member("gone", ["MAKER"]);
    await setDoc(doc(db, "config/lookups"), { states: [] });
    // Two customers: one with a running plan, one whose plan has ended.
    for (const [id, until] of [["paid", Date.now() + 3_600_000], ["ended", Date.now() - 1000]] as const) {
      await user(`${id}Owner`);
      await setDoc(doc(db, `companies/${id}`), { name: id, status: "ACTIVE", billing: { accountId: `${id}Owner`, plan: "STANDARD", accessUntil: new Date(until) } });
      await setDoc(doc(db, `companies/${id}/members/${id}Owner`), { uid: `${id}Owner`, roles: ["COMPANY_ADMIN"], establishmentIds: [], active: true });
      await setDoc(doc(db, `companies/${id}/definitions/d1`), { code: "X", status: "ACTIVE" });
      await setDoc(doc(db, `accounts/${id}Owner`), { plan: "STANDARD" });
      await setDoc(doc(db, `payments/${id}Pay`), { accountId: `${id}Owner`, total: 1 });
    }
    await setDoc(doc(db, "platform/billing"), { trialDays: 14 });
    await setDoc(doc(db, "checkouts/c1"), { accountId: "paidOwner" });
    await setDoc(doc(db, "complianceTemplates/t1"), { active: true });
    await setDoc(doc(db, `companies/${C}/definitions/d1`), { code: "X", status: "ACTIVE" });
    await setDoc(doc(db, `companies/${C}/obligations/o1`), { establishmentId: E1, status: "DUE" });
    await setDoc(doc(db, `companies/${C}/obligations/o1/history/h1`), { action: "GENERATED" });
    await setDoc(doc(db, `companies/${C}/obligations/o1/evidence/ev1`), {
      uploaderId: "maker", status: "PENDING_UPLOAD", storagePath: `evidence/${C}/o1/ev1/a.pdf`, sizeBytes: 4, contentType: "application/pdf", establishmentId: E1,
    });
    await setDoc(doc(db, `companies/${C}/obligations/o1/requests/r1`), { action: "SUBMIT" });
    await setDoc(doc(db, "auditLogs/a1"), { companyId: C, action: "X" });
    await setDoc(doc(db, "users/maker/notifications/n1"), { read: false, title: "t" });
  });
});

afterAll(async () => {
  await env?.cleanup();
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();

describe("firestore rules", () => {
  it("lets members read their company and denies outsiders", async () => {
    await assertSucceeds(getDoc(doc(as("maker"), `companies/${C}`)));
    await assertSucceeds(getDoc(doc(as("maker"), `companies/${C}/definitions/d1`)));
    await assertFails(getDoc(doc(as("outsider"), `companies/${C}`)));
    await assertFails(getDoc(doc(as("gone"), `companies/${C}`)));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), `companies/${C}`)));
    await assertSucceeds(getDoc(doc(as("super"), `companies/${C}`)));
  });

  it("closes a customer's records when the plan ends, but keeps billing open", async () => {
    await assertSucceeds(getDoc(doc(as("paidOwner"), "companies/paid/definitions/d1")));
    await assertFails(getDoc(doc(as("endedOwner"), "companies/ended/definitions/d1")));
    await assertSucceeds(getDoc(doc(as("super"), "companies/ended/definitions/d1")));
    await assertSucceeds(getDoc(doc(as("endedOwner"), "companies/ended")));
    await assertSucceeds(getDoc(doc(as("endedOwner"), "accounts/endedOwner")));
    await assertSucceeds(getDocs(query(collection(as("endedOwner"), "payments"), where("accountId", "==", "endedOwner"))));
  });

  it("keeps each customer's billing private and read-only", async () => {
    await assertFails(getDoc(doc(as("paidOwner"), "accounts/endedOwner")));
    await assertFails(getDoc(doc(as("paidOwner"), "payments/endedPay")));
    await assertFails(getDocs(collection(as("paidOwner"), "payments")));
    await assertFails(getDocs(collection(as("paidOwner"), "accounts")));
    await assertFails(updateDoc(doc(as("endedOwner"), "accounts/endedOwner"), { plan: "FULL" }));
    await assertFails(updateDoc(doc(as("super"), "accounts/endedOwner"), { plan: "FULL" }));
    await assertFails(getDoc(doc(as("paidOwner"), "platform/billing")));
    await assertFails(getDoc(doc(as("paidOwner"), "checkouts/c1")));
    await assertSucceeds(getDocs(collection(as("super"), "accounts")));
  });

  it("does not let customers copy the whole law library", async () => {
    await assertSucceeds(getDoc(doc(as("paidOwner"), "complianceTemplates/t1")));
    await assertFails(getDocs(query(collection(as("paidOwner"), "complianceTemplates"), where("active", "==", true))));
  });

  it("restricts obligations to the member's establishments", async () => {
    await assertSucceeds(getDoc(doc(as("maker"), `companies/${C}/obligations/o1`)));
    await assertSucceeds(getDoc(doc(as("maker"), `companies/${C}/obligations/o1/history/h1`)));
    await assertFails(getDoc(doc(as("plant2maker"), `companies/${C}/obligations/o1`)));
    await assertFails(getDoc(doc(as("plant2maker"), `companies/${C}/obligations/o1/history/h1`)));
    await assertSucceeds(getDocs(query(collection(as("maker"), `companies/${C}/obligations`), where("establishmentId", "in", [E1]))));
    await assertFails(getDocs(collection(as("plant2maker"), `companies/${C}/obligations`)));
    await assertFails(getDoc(doc(as("admin"), `companies/${C}/obligations/o1/requests/r1`)));
  });

  it("denies every client write except marking notifications read", async () => {
    await assertFails(updateDoc(doc(as("admin"), `companies/${C}/obligations/o1`), { status: "APPROVED" }));
    await assertFails(setDoc(doc(as("super"), `companies/${C}/definitions/d2`), { code: "Y" }));
    await assertFails(setDoc(doc(as("super"), "config/lookups"), { states: [] }));
    await assertFails(setDoc(doc(as("admin"), "auditLogs/a2"), { companyId: C }));
    await assertFails(deleteDoc(doc(as("super"), "auditLogs/a1")));
    await assertFails(updateDoc(doc(as("maker"), `users/maker`), { superAdmin: true }));
    await assertSucceeds(updateDoc(doc(as("maker"), "users/maker/notifications/n1"), { read: true, readAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as("maker"), "users/maker/notifications/n1"), { title: "changed" }));
    await assertFails(updateDoc(doc(as("admin"), "users/maker/notifications/n1"), { read: true, readAt: serverTimestamp() }));
    // Push tokens are backend-only, even for their owner.
    await assertFails(setDoc(doc(as("maker"), "users/maker/devices/d1"), { token: "t", platform: "ANDROID" }));
    await assertFails(getDoc(doc(as("maker"), "users/maker/devices/d1")));
    await assertFails(getDocs(collection(as("super"), "users/maker/devices")));
  });

  it("limits audit log reads", async () => {
    await assertSucceeds(getDocs(query(collection(as("admin"), "auditLogs"), where("companyId", "==", C))));
    await assertFails(getDocs(query(collection(as("maker"), "auditLogs"), where("companyId", "==", C))));
    await assertSucceeds(getDoc(doc(as("super"), "auditLogs/a1")));
  });
});

describe("storage rules", () => {
  const path = `evidence/${C}/o1/ev1/a.pdf`;
  const pdf = new Uint8Array([1, 2, 3, 4]);

  it("accepts only the declared upload from the uploader", async () => {
    const other = env.authenticatedContext("plant2maker").storage();
    await assertFails(uploadBytes(ref(other, path), pdf, { contentType: "application/pdf" }));
    const maker = env.authenticatedContext("maker").storage();
    await assertFails(uploadBytes(ref(maker, path), new Uint8Array([1, 2, 3]), { contentType: "application/pdf" }));
    await assertFails(uploadBytes(ref(maker, path), pdf, { contentType: "image/png" }));
    await assertFails(uploadBytes(ref(maker, `evidence/${C}/o1/ev1/other.pdf`), pdf, { contentType: "application/pdf" }));
    await assertSucceeds(uploadBytes(ref(maker, path), pdf, { contentType: "application/pdf" }));
  });

  it("allows downloads only with establishment access", async () => {
    await assertSucceeds(getBytes(ref(env.authenticatedContext("maker").storage(), path)));
    await assertSucceeds(getBytes(ref(env.authenticatedContext("admin").storage(), path)));
    await assertFails(getBytes(ref(env.authenticatedContext("plant2maker").storage(), path)));
    await assertFails(getBytes(ref(env.authenticatedContext("outsider").storage(), path)));
  });
});
