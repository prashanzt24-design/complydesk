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

JVM tests (36) with Robolectric, no device needed. Lint runs clean.

| File | Covers |
|---|---|
| `domain/WorkflowRulesTest.kt` | Client mirror of the workflow rules (which actions each role is offered) |
| `domain/AnalyticsTest.kt` | Dashboard figures, filters, sorting, calendar grid, CSV export, reminder planning |
| `domain/LookupsTest.kt` | Admin-configured labels, with built-in fallbacks before lookups sync |
| `ui/ScreensUiTest.kt` | Compose UI tests of the real obligation detail and dashboard screens on seeded Room data: role-aware actions (Maker, Checker, Approver, segregation of duties), the lock on approved work, "Waiting to sync" and "Not sent" with Retry and Discard, dashboard tiles, the empty state |
| `ui/DetailViewModelTest.kt` | What a workflow dialog's Confirm button does: refusals show a message and queue nothing; allowed actions queue one operation carrying the status the user saw |

The UI tests use the real `AppContainer`, with Firebase pointed at `127.0.0.2`, where nothing listens, so the screens behave as they do offline and no test reaches a server. The test screen is 4000dp tall so lazy lists compose every row, which keeps "button is absent" assertions honest.

Limitation: Robolectric never settles once a text field sits inside a dialog window, so the confirmation dialogs themselves are not rendered in tests. `DetailViewModelTest` covers the call behind their Confirm buttons instead. Rendering the dialogs needs instrumented tests on a device or emulator.

If Maven Central answers `429 Too Many Requests` (seen from some cloud networks for Robolectric's large runtime jars), point Gradle and Robolectric at Google's mirror of Maven Central from a local init script in `~/.gradle/init.d/` rather than changing the project: replace the `MavenRepo` repository with `https://storage.googleapis.com/maven-central/maven2/`, and set the test system property `robolectric.dependency.repo.url` to the same URL.

`android/scripts/run-e2e.sh` runs the app's data layer end to end against the Firebase emulators with demo data from `npm run seed:demo`: sign-in, sync into Room, an offline conflict, offline start + evidence upload + submit, request replay, checker verification, approver download and approval, and event recording. See `android/README.md`. Planned: instrumented tests and a manual walk-through on a device.
