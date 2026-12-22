/**
 * Shared backend infrastructure: Firebase Admin initialisation, error helpers
 * and strict parsing of untrusted callable input.
 */
import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { HttpsError } from "firebase-functions/v2/https";
import { isIsoDate } from "../domain/dates";

if (getApps().length === 0) initializeApp();

export const db = getFirestore();
// Optional fields are omitted rather than rejected when undefined.
try {
  db.settings({ ignoreUndefinedProperties: true });
} catch {
  // settings() throws if Firestore was already used; the setting is then already applied.
}
export const auth = getAuth();
export const storage = () => getStorage();

/** Region all callable functions are deployed to (Mumbai). */
export const REGION = "asia-south1";

export const fail = {
  invalid: (message: string, details?: unknown) => new HttpsError("invalid-argument", message, details),
  denied: (message = "You do not have permission to perform this action") => new HttpsError("permission-denied", message),
  notFound: (what: string) => new HttpsError("not-found", `${what} was not found`),
  conflict: (message: string) => new HttpsError("failed-precondition", message),
  exists: (message: string) => new HttpsError("already-exists", message),
  unauthenticated: () => new HttpsError("unauthenticated", "Please sign in to continue"),
};

/** Wraps an untrusted callable payload with typed, validating accessors. */
export class Input {
  constructor(private readonly data: Record<string, unknown>) {}

  static of(raw: unknown): Input {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw fail.invalid("Request body must be an object");
    return new Input(raw as Record<string, unknown>);
  }

  raw(key: string): unknown {
    return this.data[key];
  }

  string(key: string, opts: { max?: number; min?: number } = {}): string {
    const v = this.data[key];
    if (typeof v !== "string" || v.trim().length < (opts.min ?? 1)) throw fail.invalid(`${key} is required`);
    const t = v.trim();
    if (t.length > (opts.max ?? 500)) throw fail.invalid(`${key} is too long (max ${opts.max ?? 500} characters)`);
    return t;
  }

  optString(key: string, max = 500): string | null {
    const v = this.data[key];
    if (v === undefined || v === null || v === "") return null;
    if (typeof v !== "string") throw fail.invalid(`${key} must be text`);
    const t = v.trim();
    if (t.length > max) throw fail.invalid(`${key} is too long (max ${max} characters)`);
    return t || null;
  }

  id(key: string): string {
    const v = this.string(key, { max: 200 });
    if (!/^[A-Za-z0-9_\-.]+$/.test(v) || v === "." || v === "..") throw fail.invalid(`${key} is not a valid identifier`);
    return v;
  }

  optId(key: string): string | null {
    const v = this.data[key];
    if (v === undefined || v === null || v === "") return null;
    return this.id(key);
  }

  int(key: string, min: number, max: number): number {
    const v = this.data[key];
    if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw fail.invalid(`${key} must be a whole number between ${min} and ${max}`);
    return v as number;
  }

  bool(key: string): boolean {
    const v = this.data[key];
    if (typeof v !== "boolean") throw fail.invalid(`${key} must be true or false`);
    return v;
  }

  optBool(key: string, fallback: boolean): boolean {
    const v = this.data[key];
    return typeof v === "boolean" ? v : fallback;
  }

  date(key: string): string {
    const v = this.data[key];
    if (!isIsoDate(v)) throw fail.invalid(`${key} must be a date in YYYY-MM-DD format`);
    return v;
  }

  optDate(key: string): string | null {
    const v = this.data[key];
    if (v === undefined || v === null || v === "") return null;
    return this.date(key);
  }

  oneOf<T extends string>(key: string, values: readonly T[]): T {
    const v = this.data[key];
    if (typeof v !== "string" || !values.includes(v as T)) throw fail.invalid(`${key} must be one of: ${values.join(", ")}`);
    return v as T;
  }

  stringList(key: string, maxItems = 100, maxLen = 100): string[] {
    const v = this.data[key];
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v) || v.length > maxItems) throw fail.invalid(`${key} must be a list of at most ${maxItems} items`);
    return Array.from(
      new Set(
        v.map((x) => {
          if (typeof x !== "string" || x.trim() === "" || x.length > maxLen) throw fail.invalid(`${key} contains an invalid value`);
          return x.trim();
        }),
      ),
    );
  }

  object(key: string): Record<string, unknown> {
    const v = this.data[key];
    if (typeof v !== "object" || v === null || Array.isArray(v)) throw fail.invalid(`${key} must be an object`);
    return v as Record<string, unknown>;
  }
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
