/**
 * Push device registration. A signed-in user registers the FCM token of the
 * device they use; tokens live at users/{uid}/devices, which no client can
 * read or write directly.
 *
 * There is no "unregister" call: on sign-out the app deletes its FCM token,
 * so FCM rejects further pushes to it and the backend prunes the record. A
 * token always belongs to the user who registered it last (a shared device),
 * and the app also drops any push addressed to someone else.
 */
import { FieldValue } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/v2/https";
import { MAX_DEVICES_PER_USER } from "../domain/push";
import { requireCaller } from "../services/access";
import { db, Input, REGION, fail } from "../services/common";
import { deviceIdForToken } from "../services/push";

const opts = { region: REGION };

function token(input: Input): string {
  const t = input.string("token", { max: 4096 });
  if (/\s/.test(t)) throw fail.invalid("token is not a valid push token");
  return t;
}

export const registerDevice = onCall(opts, async (request) => {
  const caller = await requireCaller(request);
  const input = Input.of(request.data);
  const t = token(input);
  const platform = input.oneOf("platform", ["ANDROID", "WEB"] as const);
  const appVersion = input.optString("appVersion", 40);
  const devices = db.collection(`users/${caller.uid}/devices`);
  const deviceId = deviceIdForToken(t);
  // The token now belongs to this user only.
  const elsewhere = await db.collectionGroup("devices").where("token", "==", t).get();
  const batch = db.batch();
  elsewhere.docs.filter((d) => d.ref.parent.parent?.id !== caller.uid).forEach((d) => batch.delete(d.ref));
  batch.set(devices.doc(deviceId), { token: t, platform, appVersion, updatedAt: FieldValue.serverTimestamp() });
  await batch.commit();

  // Keep only the most recently used devices.
  const all = await devices.orderBy("updatedAt", "desc").get();
  const stale = all.docs.slice(MAX_DEVICES_PER_USER);
  if (stale.length) {
    const prune = db.batch();
    stale.forEach((d) => prune.delete(d.ref));
    await prune.commit();
  }
  return { ok: true };
});

/** Removes every registered device of a user (access revocation). */
export async function removeAllDevices(uid: string): Promise<number> {
  const snap = await db.collection(`users/${uid}/devices`).get();
  if (snap.empty) return 0;
  const batch = db.batch();
  snap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
  return snap.size;
}
