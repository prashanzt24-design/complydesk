import { describe, expect, it } from "vitest";
import { buildPushMessages, DeviceRecord, PushNotification } from "../../src/domain/push";

const note = (over: Partial<PushNotification> = {}): PushNotification => ({
  uid: "u1", id: "n1", type: "WORKFLOW", title: "Submitted for checking", body: "PF ECR for Nov 2026 is waiting for you",
  companyId: "c1", obligationId: "o1", ...over,
});
const device = (uid: string, id: string): DeviceRecord => ({ id, uid, token: `token-${id}`, platform: "ANDROID" });

describe("push messages", () => {
  it("sends one data-only message per notification and device of its user", () => {
    const devices = new Map([["u1", [device("u1", "a"), device("u1", "b")]], ["u2", [device("u2", "c")]]]);
    const m = buildPushMessages([note(), note({ uid: "u2", id: "n2" }), note({ uid: "u3", id: "n3" })], devices);
    expect(m.map((x) => [x.uid, x.deviceId, x.data.notificationId])).toEqual([["u1", "a", "n1"], ["u1", "b", "n1"], ["u2", "c", "n2"]]);
    expect(m[0]).toMatchObject({ token: "token-a", android: { priority: "high" } });
    // Data-only: the app chooses the channel and deep link, and drops it if signed out.
    expect(m[0]).not.toHaveProperty("notification");
  });

  it("uses strings for every data value and truncates long text", () => {
    const [m] = buildPushMessages([note({ companyId: null, obligationId: null, body: "x".repeat(5000) })], new Map([["u1", [device("u1", "a")]]]));
    expect(Object.values(m.data).every((v) => typeof v === "string")).toBe(true);
    expect(m.data.companyId).toBe("");
    expect(m.data.obligationId).toBe("");
    expect(m.data.body).toHaveLength(1000);
  });
});
