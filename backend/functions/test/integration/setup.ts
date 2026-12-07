/** Shared helpers for emulator tests. Run with `npm run test:integration` (see TESTING.md). */
import type { CallableRequest } from "firebase-functions/v2/https";

export const PROJECT_ID = "demo-complydesk";

export function assertEmulators(): void {
  for (const v of ["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST", "FIREBASE_STORAGE_EMULATOR_HOST"]) {
    if (!process.env[v]) throw new Error(`${v} is not set. Run these tests through "firebase emulators:exec" (npm run test:integration).`);
  }
  process.env.GCLOUD_PROJECT ??= PROJECT_ID;
  process.env.FIREBASE_CONFIG ??= JSON.stringify({ projectId: PROJECT_ID, storageBucket: `${PROJECT_ID}.appspot.com` });
}

export function req<T = unknown>(uid: string | null, data: T): CallableRequest<T> {
  return {
    data,
    auth: uid ? ({ uid, token: { email: `${uid}@test.local` } } as unknown as CallableRequest["auth"]) : undefined,
    rawRequest: {} as CallableRequest["rawRequest"],
    acceptsStreaming: false,
  } as CallableRequest<T>;
}

export async function clearFirestore(): Promise<void> {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: "DELETE" });
}

export async function clearAuth(): Promise<void> {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT_ID}/accounts`, { method: "DELETE" });
}
