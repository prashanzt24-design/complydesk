/**
 * Factory compliance library against the emulators: Super Admin only, safe to
 * reload, never overwrites edited items, and recommends state items by state.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { assertEmulators, clearAuth, clearFirestore, req } from "./setup";

assertEmulators();

const { db } = await import("../../src/services/common");
const { DEFAULT_LOOKUPS } = await import("../../src/scripts/defaultLookups");
const { DEFAULT_SYSTEM, DEFAULT_NOTIFICATIONS } = await import("../../src/services/config");
const { LIBRARY_REFERENCES, LIBRARY_TEMPLATES } = await import("../../src/domain/library/factoryLibrary");
const api = await import("../../src/index");

const SUPER = "lib-super";
const ADMIN = "lib-admin";

beforeAll(async () => {
  await clearFirestore();
  await clearAuth();
  // An older installation: lookups without the library's additions.
  const old = JSON.parse(JSON.stringify(DEFAULT_LOOKUPS));
  old.frequencies = old.frequencies.filter((f: { code: string }) => f.code !== "HALF_YEARLY_CY");
  old.businessActivities = old.businessActivities.filter((a: { code: string }) => a.code !== "BOILER");
  await db.doc("config/lookups").set(old);
  await db.doc("config/system").set(DEFAULT_SYSTEM);
  await db.doc("config/notifications").set(DEFAULT_NOTIFICATIONS);
  await db.doc(`users/${SUPER}`).set({ email: "super@test.local", displayName: "Super", superAdmin: true, active: true, memberships: {} });
  await db.doc(`users/${ADMIN}`).set({ email: "admin@test.local", displayName: "Admin", superAdmin: false, active: true, memberships: {} });
});

describe("factory compliance library", () => {
  it("is loaded only by a Super Admin", async () => {
    await expect(api.loadFactoryLibrary.run(req(ADMIN, {}))).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("loads references, templates and missing lookups", async () => {
    const r = await api.loadFactoryLibrary.run(req(SUPER, {}));
    expect(r.skipped).toEqual([]);
    expect(r.references.created).toBe(LIBRARY_REFERENCES.length);
    expect(r.templates.created).toBe(LIBRARY_TEMPLATES.length);
    expect(r.lookupsAdded).toEqual(expect.arrayContaining(["frequencies.HALF_YEARLY_CY", "businessActivities.BOILER"]));
    const gj = await db.collection("complianceTemplates").where("jurisdiction", "==", "GJ").get();
    expect(gj.size).toBe(LIBRARY_TEMPLATES.filter((t) => t.jurisdiction === "GJ").length);
    const audit = await db.collection("auditLogs").where("recordId", "==", "MH-FIRE-FORM-B").get();
    expect(audit.size).toBe(1);
  });

  it("keeps edited items when reloaded with update", async () => {
    const t = LIBRARY_TEMPLATES.find((x) => x.id === "GJ-PT-MONTHLY")!;
    await api.saveTemplate.run(req(SUPER, { templateId: t.id, content: { ...t.content, title: "PT payment (our wording)" }, conditions: t.conditions, active: true, jurisdiction: "GJ" }));
    await db.doc("complianceTemplates/MH-PT-MONTHLY").update({ "content.title": "stale" });
    const r = await api.loadFactoryLibrary.run(req(SUPER, { update: true }));
    expect(r.templates.created).toBe(0);
    expect(r.templates.unchanged).toBe(1);
    expect(r.templates.updated).toBe(LIBRARY_TEMPLATES.length - 1);
    expect((await db.doc("complianceTemplates/GJ-PT-MONTHLY").get()).get("content.title")).toBe("PT payment (our wording)");
    expect((await db.doc("complianceTemplates/MH-PT-MONTHLY").get()).get("content.title")).toBe(LIBRARY_TEMPLATES.find((x) => x.id === "MH-PT-MONTHLY")!.content.title);
    const again = await api.loadFactoryLibrary.run(req(SUPER, {}));
    expect(again.templates).toEqual({ created: 0, updated: 0, unchanged: LIBRARY_TEMPLATES.length });
  });

  it("validates the template jurisdiction", async () => {
    const t = LIBRARY_TEMPLATES[0];
    await expect(api.saveTemplate.run(req(SUPER, { templateId: t.id, content: t.content, conditions: t.conditions, jurisdiction: "XX" }))).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(api.saveStatutoryReference.run(req(SUPER, { lawName: "L", actName: "A", jurisdiction: "XX" }))).rejects.toMatchObject({ code: "invalid-argument" });
  });

  it("recommends Gujarat items to a Gujarat factory and Maharashtra items to a Maharashtra factory", async () => {
    const { companyId } = await api.createCompany.run(
      req(SUPER, { name: "Two State Mfg", companyType: "PVT_LTD", industry: "MANUFACTURING", state: "GJ", employeeCount: 400, contractWorkerCount: 60, registrations: [], businessActivities: [] }),
    );
    for (const [code, state] of [["SURAT", "GJ"], ["PUNE", "MH"]]) {
      await api.upsertEstablishment.run(
        req(SUPER, { companyId, name: `${code} plant`, code, establishmentType: "FACTORY", state, city: code, employeeCount: 200, contractWorkerCount: 30, registrations: [], departments: [], status: "ACTIVE" }),
      );
    }
    await api.generateRecommendations.run(req(SUPER, { companyId }));
    const recs = await db.collection(`companies/${companyId}/recommendations`).get();
    const ids = recs.docs.map((d) => d.id);
    expect(ids).toEqual(expect.arrayContaining(["GJ-FACTORY-LICENCE", "MH-FACTORY-LICENCE", "COW-WAGE-PAYMENT", "SS-EPF-MONTHLY"]));
    expect(ids).not.toContain("BOILER-CERT-RENEWAL");
  });
});
