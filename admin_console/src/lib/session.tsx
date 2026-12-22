/**
 * Signed-in user, their platform profile (users/{uid}) and the company being
 * administered. Access decisions here only shape the UI; the backend and
 * security rules enforce them.
 */
import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, User } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import type { CompanyRole } from "@domain/types";
import { auth, db } from "./firebase";
import { useDocument, WithId } from "./hooks";
import type { Account } from "../pages/Billing";

export interface Membership {
  companyName: string;
  roles: CompanyRole[];
  active: boolean;
}

export interface Profile {
  email: string;
  displayName: string;
  superAdmin: boolean;
  active: boolean;
  memberships: Record<string, Membership>;
}

interface SessionState {
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  error: string | null;
  companyId: string | null;
  setCompanyId: (id: string | null) => void;
  /** Roles in the selected company (Super Admins act as Company Admin). */
  roles: CompanyRole[];
  isSuperAdmin: boolean;
  isCompanyAdmin: boolean;
  hasRole: (...roles: CompanyRole[]) => boolean;
  /** The customer account this user owns, if any. */
  account: WithId<Account> | null;
}

const SessionContext = createContext<SessionState | null>(null);
const COMPANY_KEY = "complydesk.companyId";

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [companyId, setCompanyIdState] = useState<string | null>(() => localStorage.getItem(COMPANY_KEY));

  useEffect(
    () =>
      onAuthStateChanged(auth, (u) => {
        setUser(u);
        setAuthReady(true);
      }),
    [],
  );

  useEffect(() => {
    if (!user) {
      setProfile(null);
      return;
    }
    setProfileLoading(true);
    setError(null);
    return onSnapshot(
      doc(db, `users/${user.uid}`),
      (snap) => {
        setProfile(snap.exists() ? (snap.data() as Profile) : null);
        setProfileLoading(false);
      },
      () => {
        setError("Could not load your profile. Check your connection and try again.");
        setProfileLoading(false);
      },
    );
  }, [user]);

  const account = useDocument<Account>(user && profile && profile.active !== false ? `accounts/${user.uid}` : null).data;

  // With only one company there is nothing to choose.
  useEffect(() => {
    if (!profile || profile.superAdmin) return;
    const mine = Object.entries(profile.memberships ?? {}).filter(([, m]) => m.active !== false && m.roles?.includes("COMPANY_ADMIN"));
    if (mine.length === 1 && companyId !== mine[0][0]) setCompanyId(mine[0][0]);
  }, [profile, companyId]);

  const setCompanyId = (id: string | null) => {
    setCompanyIdState(id);
    if (id) localStorage.setItem(COMPANY_KEY, id);
    else localStorage.removeItem(COMPANY_KEY);
  };

  const value = useMemo<SessionState>(() => {
    const isSuperAdmin = profile?.superAdmin === true && profile.active !== false;
    const membership = companyId ? profile?.memberships?.[companyId] : undefined;
    let roles: CompanyRole[] = membership && membership.active !== false ? membership.roles ?? [] : [];
    if (isSuperAdmin && companyId && !roles.includes("COMPANY_ADMIN")) roles = [...roles, "COMPANY_ADMIN"];
    return {
      user,
      profile,
      loading: !authReady || profileLoading,
      error,
      companyId,
      setCompanyId,
      roles,
      isSuperAdmin,
      isCompanyAdmin: roles.includes("COMPANY_ADMIN"),
      hasRole: (...r: CompanyRole[]) => r.some((x) => roles.includes(x)),
      account,
    };
  }, [user, profile, authReady, profileLoading, error, companyId, account]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession must be used inside SessionProvider");
  return s;
}
