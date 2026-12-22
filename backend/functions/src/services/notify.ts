/**
 * In-app notifications, stored at users/{uid}/notifications. Clients may only
 * mark their own notifications as read (enforced by Firestore rules). After a
 * batch commits, the same notifications are pushed to the users' devices.
 */
import { FieldValue, WriteBatch } from "firebase-admin/firestore";
import { PushNotification } from "../domain/push";
import { chunk, db } from "./common";
import { pushNotifications } from "./push";

export interface NotificationInput {
  type: "REMINDER" | "ESCALATION" | "OVERDUE" | "WORKFLOW" | "ASSIGNMENT" | "DEFINITION" | "SYSTEM";
  title: string;
  body: string;
  companyId: string | null;
  obligationId?: string | null;
  definitionId?: string | null;
  /** When set, the notification id is deterministic so repeated runs do not duplicate it. */
  dedupeKey?: string;
}

/** Adds a notification to the batch and returns it, for commitAndPush. */
export function queueNotification(batch: WriteBatch, uid: string, n: NotificationInput): PushNotification {
  const col = db.collection(`users/${uid}/notifications`);
  const ref = n.dedupeKey ? col.doc(n.dedupeKey.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 400)) : col.doc();
  batch.set(
    ref,
    {
      type: n.type,
      title: n.title,
      body: n.body,
      companyId: n.companyId,
      obligationId: n.obligationId ?? null,
      definitionId: n.definitionId ?? null,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    },
    // A deduplicated notification is never re-sent once it exists.
    { merge: false },
  );
  return { uid, id: ref.id, type: n.type, title: n.title, body: n.body, companyId: n.companyId, obligationId: n.obligationId ?? null };
}

/** Commits the batch, then pushes the notifications it contained. */
export async function commitAndPush(batch: WriteBatch, queued: PushNotification[]): Promise<void> {
  await batch.commit();
  await pushNotifications(queued);
}

/** Sends notifications in batches of up to 400 writes. */
export async function sendNotifications(items: Array<{ uid: string; n: NotificationInput }>): Promise<void> {
  for (let i = 0; i < items.length; i += 400) {
    const batch = db.batch();
    const queued = items.slice(i, i + 400).map(({ uid, n }) => queueNotification(batch, uid, n));
    await commitAndPush(batch, queued);
  }
}

/** Like sendNotifications, but skips deduplicated notifications that already exist. */
export async function sendNotificationsOnce(items: Array<{ uid: string; n: NotificationInput & { dedupeKey: string } }>): Promise<number> {
  const fresh: typeof items = [];
  for (const group of chunk(items, 100)) {
    const refs = group.map(({ uid, n }) => db.doc(`users/${uid}/notifications/${n.dedupeKey.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 400)}`));
    const snaps = refs.length ? await db.getAll(...refs) : [];
    snaps.forEach((s, i) => {
      if (!s.exists) fresh.push(group[i]);
    });
  }
  await sendNotifications(fresh);
  return fresh.length;
}

