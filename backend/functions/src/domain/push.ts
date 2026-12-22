/**
 * Push message composition (pure). Notifications are first saved in
 * Firestore, which stays the source of truth; a push only alerts the device
 * sooner. Messages are data-only, so the app decides how to show them
 * (channel, deep link) and never shows them after the user has signed out.
 */

export interface DeviceRecord {
  /** Document id under users/{uid}/devices. */
  id: string;
  uid: string;
  token: string;
  platform: string;
}

export interface PushNotification {
  uid: string;
  /** Firestore notification id; the app uses it to avoid showing it twice. */
  id: string;
  type: string;
  title: string;
  body: string;
  companyId: string | null;
  obligationId: string | null;
}

export interface PushMessage {
  token: string;
  uid: string;
  deviceId: string;
  data: Record<string, string>;
  android: { priority: "high"; ttl: number };
}

/** A user keeps at most this many registered devices; the oldest are dropped. */
export const MAX_DEVICES_PER_USER = 10;

/** Reminders older than this are not worth delivering (FCM drops them). */
const TTL_MS = 24 * 60 * 60 * 1000;

/** FCM errors meaning the token will never work again, so the device record is deleted. */
export const DEAD_TOKEN_ERRORS: readonly string[] = [
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
];

export function buildPushMessages(notifications: PushNotification[], devicesByUid: Map<string, DeviceRecord[]>): PushMessage[] {
  const messages: PushMessage[] = [];
  for (const n of notifications) {
    for (const d of devicesByUid.get(n.uid) ?? []) {
      messages.push({
        token: d.token,
        uid: n.uid,
        deviceId: d.id,
        // FCM data values must be strings; empty string stands for "none".
        data: {
          // The app drops a push addressed to anyone but the signed-in user.
          uid: n.uid,
          notificationId: n.id,
          type: n.type,
          title: n.title.slice(0, 200),
          body: n.body.slice(0, 1000),
          companyId: n.companyId ?? "",
          obligationId: n.obligationId ?? "",
        },
        android: { priority: "high", ttl: TTL_MS },
      });
    }
  }
  return messages;
}
