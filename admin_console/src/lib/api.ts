/**
 * Typed wrappers for the backend's callable functions. Every change made in
 * the console goes through these; the console never writes Firestore directly.
 */
import { httpsCallable } from "firebase/functions";
import { functions } from "./firebase";

export class ApiError extends Error {
  constructor(message: string, readonly code: string, readonly fieldErrors: Record<string, string> = {}) {
    super(message);
  }
}

const FRIENDLY: Record<string, string> = {
  unauthenticated: "Your session has ended. Please sign in again.",
  unavailable: "The server could not be reached. Check your connection and try again.",
  "deadline-exceeded": "The server took too long to respond. Try again.",
  internal: "Something went wrong on the server. Try again, and contact support if it continues.",
};

export async function call<T = unknown>(name: string, data: object): Promise<T> {
  try {
    const result = await httpsCallable(functions, name)(data);
    return result.data as T;
  } catch (e) {
    const err = e as { code?: string; message?: string; details?: { fieldErrors?: Record<string, string> } };
    const code = (err.code ?? "internal").replace(/^functions\//, "");
    const useFriendly = code === "internal" || code === "unavailable" || code === "deadline-exceeded" || !err.message;
    const message = useFriendly ? (FRIENDLY[code] ?? FRIENDLY.internal) : err.message!;
    throw new ApiError(message, code, err.details?.fieldErrors ?? {});
  }
}

/** Unique id for workflow requests so retries are never applied twice. */
export function requestId(): string {
  return crypto.randomUUID().replace(/-/g, "");
}
