/** Live Firestore reads with explicit loading and error states. */
import { useEffect, useState } from "react";
import { collection, doc, DocumentData, onSnapshot, Query, query as fsQuery, QueryConstraint } from "firebase/firestore";
import { db } from "./firebase";

export interface Loadable<T> {
  data: T;
  loading: boolean;
  error: string | null;
}

const message = (e: unknown) => {
  const code = (e as { code?: string }).code;
  if (code === "permission-denied") return "You do not have permission to view this information.";
  if (code === "failed-precondition") return "This view needs a database index that has not been deployed yet (see FIREBASE_SETUP.md).";
  return "Could not load data. Check your connection and try again.";
};

export type WithId<T = DocumentData> = T & { id: string };

export function useDocument<T = DocumentData>(path: string | null): Loadable<WithId<T> | null> {
  const [state, setState] = useState<Loadable<WithId<T> | null>>({ data: null, loading: !!path, error: null });
  useEffect(() => {
    if (!path) {
      setState({ data: null, loading: false, error: null });
      return;
    }
    setState((s) => ({ ...s, loading: true, error: null }));
    return onSnapshot(
      doc(db, path),
      (snap) => setState({ data: snap.exists() ? ({ id: snap.id, ...(snap.data() as T) } as WithId<T>) : null, loading: false, error: null }),
      (e) => setState({ data: null, loading: false, error: message(e) }),
    );
  }, [path]);
  return state;
}

/** `key` must change whenever the constraints change. */
export function useCollection<T = DocumentData>(path: string | null, constraints: QueryConstraint[] = [], key = ""): Loadable<WithId<T>[]> {
  const [state, setState] = useState<Loadable<WithId<T>[]>>({ data: [], loading: !!path, error: null });
  useEffect(() => {
    if (!path) {
      setState({ data: [], loading: false, error: null });
      return;
    }
    setState((s) => ({ ...s, loading: true, error: null }));
    const q: Query = fsQuery(collection(db, path), ...constraints);
    return onSnapshot(
      q,
      (snap) => setState({ data: snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) }) as WithId<T>), loading: false, error: null }),
      (e) => setState({ data: [], loading: false, error: message(e) }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, key]);
  return state;
}
