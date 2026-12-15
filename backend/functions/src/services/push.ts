/**
 * Best-effort push delivery through Firebase Cloud Messaging.
 *
 * Called after notifications are committed to Firestore. A push failure never
 * fails the action that caused it: the notification is already saved and the
 * app shows it at its next sync. Failures are logged, and tokens FCM reports
 * as permanently invalid are deleted.
 */
import { createHash } from "node:crypto";
import { getMessaging } from "firebase-admin/messaging";
import { logger } from "firebase-functions/v2";
import { buildPushMessages, DEAD_TOKEN_ERRORS, DeviceRecord, PushMessage, PushNotification } from "../domain/push";
import { chunk, db } from "./common";

export interface SendResult {
  ok: boolean;
  /** FCM error code when ok is false, e.g. messaging/registration-token-not-registered. */
  errorCode?: string;
}

export type PushSender = (messages: PushMessage[]) => Promise<SendResult[]>;

const fcmSender: PushSender = async (messages) => {
  const response = await getMessaging().sendEach(
    messages.map((m) => ({ token: m.token, data: m.data, android: m.android })),
  );
  return response.responses.map((r) => ({ ok: r.success, errorCode: r.error?.code }));
};

const inEmulator = () => process.env.FUNCTIONS_EMULATOR === "true" || !!process.env.FIRESTORE_EMULATOR_HOST;

let testSender: PushSender | null = null;

/** Tests install a recording sender; null restores the default. */
export function setPushSenderForTests(sender: PushSender | null): void {
  testSender = sender;
}

/** Stable document id for a token (tokens are too long and contain ':' ). */
export function deviceIdForToken(token: string): string {
  return createHash("sha256").update(token).digest("hex").slice(0, 40);
}

async function loadDevices(uids: string[]): Promise<Map<string, DeviceRecord[]>> {
  const byUid = new Map<string, DeviceRecord[]>();
  await Promise.all(
    uids.map(async (uid) => {
      const snap = await db.collection(`users/${uid}/devices`).get();
      byUid.set(
        uid,
        snap.docs.map((d) => ({ id: d.id, uid, token: String(d.get("token") ?? ""), platform: String(d.get("platform") ?? "") })).filter((d) => d.token),
      );
    }),
  );
  return byUid;
}

export async function pushNotifications(notifications: PushNotification[]): Promise<void> {
  if (notifications.length === 0) return;
  const sender = testSender ?? (inEmulator() ? null : fcmSender);
  if (!sender) {
    logger.debug("Push skipped: Cloud Messaging is not available in the emulators", { count: notifications.length });
    return;
  }
  try {
    const devices = await loadDevices(Array.from(new Set(notifications.map((n) => n.uid))));
    const messages = buildPushMessages(notifications, devices);
    let failed = 0;
    const dead = new Map<string, string>(); // device path -> error
    for (const group of chunk(messages, 500)) {
      const results = await sender(group);
      results.forEach((r, i) => {
        if (r.ok) return;
        failed++;
        if (r.errorCode && DEAD_TOKEN_ERRORS.includes(r.errorCode)) dead.set(`users/${group[i].uid}/devices/${group[i].deviceId}`, r.errorCode);
      });
    }
    if (dead.size) {
      const batch = db.batch();
      dead.forEach((_code, path) => batch.delete(db.doc(path)));
      await batch.commit();
    }
    if (failed > 0) {
      logger.warn("Some pushes were not delivered; the notifications are saved and appear at the next sync", {
        attempted: messages.length,
        failed,
        removedDevices: dead.size,
      });
    }
  } catch (error) {
    logger.error("Push delivery failed; the notifications are saved and appear at the next sync", { error: String(error) });
  }
}
