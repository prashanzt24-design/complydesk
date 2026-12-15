/**
 * Push device registration and delivery against the emulators. Cloud
 * Messaging has no emulator, so a recording sender stands in for FCM.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { assertEmulators, req } from "./setup";

assertEmulators();

const { db, auth } = await import("../../src/services/common");
const api = await import("../../src/index");
const { pushNotifications, setPushSenderForTests, deviceIdForToken } = await import("../../src/services/push");
const { sendNotifications } = await import("../../src/services/notify");
type PushMessage = import("../../src/domain/push").PushMessage;

const USER = "push-user";
const ADMIN = "push-super";
const devices = () => db.collection(`users/${USER}/devices`).get();

beforeAll(async () => {
  await db.doc(`users/${USER}`).set({ email: "push-user@test.local", displayName: "Pat", superAdmin: false, active: true, memberships: {} });
  await db.doc(`users/${ADMIN}`).set({ email: "push-super@test.local", displayName: "Sam", superAdmin: true, active: true, memberships: {} });
  await auth.createUser({ uid: USER, email: "push-user@test.local" }).catch(() => undefined);
});

afterEach(() => setPushSenderForTests(null));

describe("device registration", () => {
  it("registers a token once per device and validates input", async () => {
    await api.registerDevice.run(req(USER, { token: "tok:one", platform: "ANDROID", appVersion: "1.0" }));
    await api.registerDevice.run(req(USER, { token: "tok:one", platform: "ANDROID", appVersion: "1.1" }));
    const snap = await devices();
    expect(snap.size).toBe(1);
    expect(snap.docs[0].id).toBe(deviceIdForToken("tok:one"));
    expect(snap.docs[0].get("appVersion")).toBe("1.1");
    await expect(api.registerDevice.run(req(USER, { token: "tok one", platform: "ANDROID" }))).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(api.registerDevice.run(req(USER, { token: "tok:x", platform: "IOS" }))).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(api.registerDevice.run(req(null, { token: "tok:x", platform: "ANDROID" }))).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("keeps only the ten most recent devices", async () => {
    for (let i = 0; i < 12; i++) await api.registerDevice.run(req(USER, { token: `tok:many-${i}`, platform: "ANDROID" }));
    const tokens = (await devices()).docs.map((d) => d.get("token") as string);
    expect(tokens).toHaveLength(10);
    expect(tokens).toContain("tok:many-11");
    expect(tokens).not.toContain("tok:one");
  });

  it("moves a token to the user who registered it last (a shared device)", async () => {
    const OTHER = "push-other";
    await db.doc(`users/${OTHER}`).set({ email: "push-other@test.local", displayName: "Ola", superAdmin: false, active: true, memberships: {} });
    await api.registerDevice.run(req(OTHER, { token: "tok:many-11", platform: "ANDROID" }));
    expect((await devices()).docs.map((d) => d.get("token"))).not.toContain("tok:many-11");
    const others = await db.collection(`users/${OTHER}/devices`).get();
    expect(others.docs.map((d) => d.get("token"))).toEqual(["tok:many-11"]);
  });
});

describe("delivery", () => {
  it("pushes saved notifications to the user's devices and deletes dead tokens", async () => {
    const sent: PushMessage[] = [];
    setPushSenderForTests(async (messages) => {
      sent.push(...messages);
      return messages.map((m) => (m.token === "tok:many-2" ? { ok: false, errorCode: "messaging/registration-token-not-registered" } : { ok: true }));
    });
    const before = (await devices()).size;

    await sendNotifications([{ uid: USER, n: { type: "ASSIGNMENT", title: "Compliance assigned to you", body: "1 compliance was assigned to you.", companyId: "c1", obligationId: "o1" } }]);

    expect(sent).toHaveLength(before);
    const saved = await db.collection(`users/${USER}/notifications`).get();
    expect(saved.size).toBe(1);
    // The push carries the saved notification's id (so the app can avoid showing it twice) and its recipient.
    expect(new Set(sent.map((m) => m.data.notificationId))).toEqual(new Set([saved.docs[0].id]));
    expect(new Set(sent.map((m) => m.data.uid))).toEqual(new Set([USER]));
    const remaining = (await devices()).docs.map((d) => d.get("token"));
    expect(remaining).toHaveLength(before - 1);
    expect(remaining).not.toContain("tok:many-2");
  });

  it("never fails the caller when delivery fails", async () => {
    setPushSenderForTests(async () => {
      throw new Error("FCM unavailable");
    });
    await expect(pushNotifications([{ uid: USER, id: "n9", type: "REMINDER", title: "t", body: "b", companyId: null, obligationId: null }])).resolves.toBeUndefined();
  });

  it("skips sending in the emulators unless a test sender is installed", async () => {
    // No sender installed: resolves without contacting FCM.
    await expect(pushNotifications([{ uid: USER, id: "n10", type: "REMINDER", title: "t", body: "b", companyId: null, obligationId: null }])).resolves.toBeUndefined();
  });
});

describe("access revocation", () => {
  it("deactivating a user removes their devices", async () => {
    expect((await devices()).size).toBeGreaterThan(0);
    await api.setUserActive.run(req(ADMIN, { uid: USER, active: false, reason: "Left the company" }));
    expect((await devices()).size).toBe(0);
  });
});
