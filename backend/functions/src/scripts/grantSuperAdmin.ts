/**
 * Bootstraps the first Super Admin (all later grants use the setSuperAdmin
 * function from the Admin console).
 *
 *   npm run build && npm run grant-super-admin -- admin@example.com
 *
 * The user must already exist in Firebase Authentication (sign up once in the
 * app or create the user in the Firebase console).
 */
import { FieldValue } from "firebase-admin/firestore";
import { SYSTEM_ACTOR, writeAudit } from "../services/audit";
import { auth, db } from "../services/common";

async function main() {
  const email = (process.argv[2] ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Usage: npm run grant-super-admin -- <email>");
  const user = await auth.getUserByEmail(email);
  const batch = db.batch();
  batch.set(
    db.doc(`users/${user.uid}`),
    { email, displayName: user.displayName ?? email, superAdmin: true, active: true, memberships: {}, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
  writeAudit(batch, SYSTEM_ACTOR, { action: "SUPER_ADMIN_GRANTED", recordType: "user", recordId: user.uid, companyId: null, next: { email, superAdmin: true }, reason: "Bootstrap script" });
  await batch.commit();
  console.log(`${email} (${user.uid}) is now a Super Admin.`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
