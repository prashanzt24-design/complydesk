# Testing

## Backend unit tests (domain layer)

```bash
cd backend/functions
npm ci
npm test
```

Runs `vitest` over `test/domain` (41 tests). These cover the pure domain code with no Firebase dependency:

| File | Covers |
|---|---|
| `ruleEngine.test.ts` | Applicability rule evaluation (all/any groups, operators, missing facts) |
| `dates.test.ts` | Period keys, due-date calculation, holiday and weekend shifting |
| `workflow.test.ts` | Obligation state machine: allowed transitions per role, required fields |
| `recommendations.test.ts` | Template matching and recommendation scoring |
| `definitions.test.ts` | Definition validation, versioning decisions, status changes, search tokens |

## Backend integration tests (emulators)

Needs Java 17+ and the Firebase CLI installed globally (`npm i -g firebase-tools`).

```bash
cd backend/functions
npm run build
npm run test:integration
```

This starts the Firestore, Auth and Storage emulators under the demo project `demo-complydesk` and runs `test/integration` (19 tests):

- `flow.test.ts` drives the callables end to end: company and establishment setup, definition proposal and approval by a second admin, obligation generation (idempotent), assignment, the workflow through submission and approval, `clientRequestId` replay, the three-step evidence upload, and daily maintenance (overdue marking, reminders).
- `rules.test.ts` checks `firestore.rules` and `storage.rules`: clients can read only their own company's data, cannot write anything except a notification's `read` flag, and cannot read other tenants.

The tests must run with `--no-file-parallelism` (already in the script) because the rules test clears and rewrites shared config documents.

`npm run test:all` runs both suites.

## Admin console

```bash
cd admin_console
npm ci
npm run typecheck
npm run build
```

There are no automated console tests yet. The console was smoke-tested manually in a browser against the emulators:

1. `firebase emulators:start` from the repo root, then `npm run seed` and `npm run grant-super-admin -- <email>` in `backend/functions` (with `FIRESTORE_EMULATOR_HOST` and `FIREBASE_AUTH_EMULATOR_HOST` set).
2. `cp .env.example .env.local`, set `VITE_USE_EMULATORS=true`, then `npm run dev`.
3. Walk through: sign in, create a company, establishment and users; create a definition through the form and approve it as a second admin; generate and assign obligations; dashboard; template → recommendation → accept; lookups; audit log; check that a non-admin is refused.

Adding a Playwright version of this walk-through to CI is a planned follow-up.

## Android app

```bash
cd android
./gradlew :app:testDebugUnitTest :app:lintDebug
```

JVM unit tests (20) cover the client mirror of the workflow rules, dashboard figures, filters, sorting, the calendar grid, CSV export and reminder planning. Lint runs clean.

`android/scripts/run-e2e.sh` runs the app's data layer end to end against the Firebase emulators with demo data from `npm run seed:demo`: sign-in, sync into Room, an offline conflict, offline start + evidence upload + submit, request replay, checker verification, approver download and approval, and event recording. See `android/README.md`. Planned: Compose UI tests and a manual walk-through on a device.
