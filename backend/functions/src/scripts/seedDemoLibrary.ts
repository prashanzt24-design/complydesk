/**
 * Applies the factory compliance library to the demo company made by
 * `npm run seed:demo`, so the app shows the state-wise law list: adds a Gujarat
 * plant beside the Maharashtra one, accepts and approves every matching
 * recommendation, generates obligations and assigns them to the demo users.
 * Local emulators only; safe to run again.
 *
 *   npm run build && npm run seed:demo-library
 */
import type { CallableRequest } from "firebase-functions/v2/https";

for (const v of ["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST"]) {
  if (!process.env[v]) {
    console.error(`${v} is not set. seed:demo-library only runs against the emulators.`);
    process.exit(1);
  }
}
process.env.GCLOUD_PROJECT ??= "demo-complydesk";

const req = <T>(uid: string, data: T) =>
  ({ data, auth: { uid, token: { email: `${uid}@demo.local` } }, rawRequest: {}, acceptsStreaming: false }) as unknown as CallableRequest<T>;

/** The demo already has its own PF definition (PF-ECR). */
const SKIP_CODES = new Set(["SS-EPF-MONTHLY"]);

async function main() {
  const { db, auth } = await import("../services/common");
  const { loadComplianceLibrary } = await import("../services/library");
  const { SYSTEM_ACTOR } = await import("../services/audit");
  const api = await import("../index");

  const library = await loadComplianceLibrary(SYSTEM_ACTOR, { update: true });
  const companies = await db.collection("companies").where("name", "==", "Acme Industries").get();
  if (companies.size !== 1) throw new Error(`Expected one demo company, found ${companies.size}. Run seed:demo first.`);
  const company = companies.docs[0].ref;
  const companyId = company.id;
  const uid = async (k: string) => (await auth.getUserByEmail(`${k}@demo.local`)).uid;
  const [superUid, admin1, admin2, makerId, checkerId, approverId] = await Promise.all(["super", "admin1", "admin2", "maker", "checker", "approver"].map(uid));

  if ((await company.collection("establishments").where("code", "==", "AHMD").get()).empty) {
    await api.upsertEstablishment.run(req(superUid, {
      companyId, name: "Ahmedabad Plant", code: "AHMD", establishmentType: "FACTORY", state: "GJ", city: "Ahmedabad",
      employeeCount: 60, contractWorkerCount: 10, registrations: ["FACTORY_LICENSE"], departments: ["HR"], status: "ACTIVE",
    }));
  }

  await api.generateRecommendations.run(req(admin1, { companyId }));
  const recs = await company.collection("recommendations").where("status", "==", "PENDING").get();
  const accepted: string[] = [];
  const failed: string[] = [];
  for (const r of recs.docs) {
    const template = await db.doc(`complianceTemplates/${r.id}`).get();
    const code = String(template.get("content.code"));
    if (SKIP_CODES.has(code)) continue;
    try {
      const res = (await api.decideRecommendation.run(req(admin1, { companyId, templateId: r.id, decision: "ACCEPT" }))) as { definitionId: string };
      await api.decideDefinition.run(req(admin2, { companyId, definitionId: res.definitionId, version: 1, decision: "APPROVE" }));
      accepted.push(code);
    } catch (e) {
      failed.push(`${code}: ${e instanceof Error ? e.message : e}`);
    }
  }
  const generated = await api.generateObligations.run(req(admin1, { companyId }));
  const unassigned = (await company.collection("obligations").where("makerId", "==", null).get()).docs.map((d) => d.id);
  for (let i = 0; i < unassigned.length; i += 50) {
    await api.assignObligation.run(req(admin1, { companyId, obligationIds: unassigned.slice(i, i + 50), makerId, checkerId, approverId }));
  }
  console.log(JSON.stringify({ library, accepted, failed, generated, assigned: unassigned.length }, null, 2));
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
