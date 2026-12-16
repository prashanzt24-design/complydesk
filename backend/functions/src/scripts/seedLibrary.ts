/**
 * Loads the built-in factory compliance library (four Labour Codes, other
 * central laws, Gujarat and Maharashtra rules) into statutory references and
 * compliance templates. Safe to run again: existing items are kept.
 *
 *   npm run build && npm run seed:library              (create missing items)
 *   npm run build && npm run seed:library -- --update  (also refresh items nobody has edited)
 *
 * Run `npm run seed` first so config/lookups exists. Uses Application Default
 * Credentials, or the emulator when FIRESTORE_EMULATOR_HOST is set. Super Admins
 * can do the same from the Admin console (Compliance templates → Load factory library).
 */
import { SYSTEM_ACTOR } from "../services/audit";
import { loadComplianceLibrary } from "../services/library";

loadComplianceLibrary(SYSTEM_ACTOR, { update: process.argv.includes("--update") }).then(
  (r) => {
    console.log(JSON.stringify(r, null, 2));
    process.exit(0);
  },
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
