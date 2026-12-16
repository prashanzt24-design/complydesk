/**
 * Creates a Super Admin login in one step: the Firebase Authentication user
 * (email + password) and the Super Admin flag on users/{uid}. If the email
 * already has an account, its password is left unchanged and only the flag is
 * granted.
 *
 *   npm run build
 *   SUPER_ADMIN_PASSWORD='a strong password' npm run create-super-admin -- admin@example.com "Display Name"
 *
 * The password is read from the environment so it does not end up in shell
 * history as an argument. It must be at least 12 characters. Sign in to the
 * Admin console with this email and password; the Platform menu (templates,
 * statutory references, lookups, system and notification settings) is shown
 * only to Super Admins.
 */
import { FieldValue } from "firebase-admin/firestore";
import { SYSTEM_ACTOR, writeAudit } from "../services/audit";
import { auth, db } from "../services/common";

async function main() {
  const email = (process.argv[2] ?? "").trim().toLowerCase();
  const displayName = (process.argv[3] ?? "").trim() || "Super Admin";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Usage: SUPER_ADMIN_PASSWORD=... npm run create-super-admin -- <email> ["Display Name"]');
  const existing = await auth.getUserByEmail(email).catch((e: { code?: string }) => {
    if (e.code === "auth/user-not-found") return null;
    throw e;
  });
  let user = existing;
  if (!user) {
    const password = process.env.SUPER_ADMIN_PASSWORD ?? "";
    if (password.length < 12) throw new Error("Set SUPER_ADMIN_PASSWORD (at least 12 characters) to create a new login.");
    user = await auth.createUser({ email, password, displayName, emailVerified: true });
    console.log(`Created login ${email}.`);
  } else {
    console.log(`${email} already has a login; its password was not changed.`);
  }
  if (user.disabled) await auth.updateUser(user.uid, { disabled: false });
  const userRef = db.doc(`users/${user.uid}`);
  const hasProfile = (await userRef.get()).exists;
  const batch = db.batch();
  batch.set(
    userRef,
    { email, displayName: user.displayName ?? displayName, superAdmin: true, active: true, ...(hasProfile ? {} : { memberships: {} }), updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
  writeAudit(batch, SYSTEM_ACTOR, { action: "SUPER_ADMIN_GRANTED", recordType: "user", recordId: user.uid, companyId: null, next: { email, superAdmin: true }, reason: "create-super-admin script" });
  await batch.commit();
  console.log(`${email} (${user.uid}) is a Super Admin.`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
