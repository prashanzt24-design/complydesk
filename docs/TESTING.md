# Testing

## Backend unit tests (domain layer)

```bash
cd backend/functions
npm ci
npm test
```

Runs `vitest` over `test/domain` (43 tests). These cover the pure domain code with no Firebase dependency:

| File | Covers |
|---|---|
| `ruleEngine.test.ts` | Applicability rule evaluation (all/any groups, operators, missing facts) |
| `dates.test.ts` | Period keys, due-date calculation, holiday and weekend shifting |
| `workflow.test.ts` | Obligation state machine: allowed transitions per role, required fields |
| `recommendations.test.ts` | Template matching and recommendation scoring |
| `definitions.test.ts` | Definition validation, versioning decisions, status changes, search tokens |
| `push.test.ts` | Push message building: one data-only message per registered device, field limits |

## Backend integration tests (emulators)

Needs Java 17+ and the Firebase CLI installed globally (`npm i -g firebase-tools`).

```bash
cd backend/functions
npm run build
npm run test:integration
```

This starts the Firestore, Auth and Storage emulators under the demo project `demo-complydesk` and runs `test/integration` (26 tests):

- `flow.test.ts` drives the callables end to end: company and establishment setup, definition proposal and approval by a second admin, obligation generation (idempotent), assignment, the workflow through submission and approval, `clientRequestId` replay, the three-step evidence upload, and daily maintenance (overdue marking, reminders).
- `rules.test.ts` checks `firestore.rules` and `storage.rules`: clients can read only their own company's data, cannot write anything except a notification's `read` flag, and cannot read other tenants. Device tokens (`users/{uid}/devices`) are closed to every client, the owner included.
- `push.test.ts` covers push: device registration and validation, keeping only the 10 newest devices per user, a token moving to the last user who registered it, delivery to every device of the recipient with dead tokens deleted, a failing sender never failing the workflow change, no sends from the emulator unless a test sender is installed, and deactivation removing a user's devices. A fake sender replaces Cloud Messaging; nothing is sent to Google.

The tests must run with `--no-file-parallelism` (already in the script) because the rules test clears and rewrites shared config documents.

`npm run test:all` runs both suites.

## Admin console

```bash
cd admin_console
npm ci
npm run typecheck
npm run build
```

### End-to-end smoke test (Playwright, emulators)

```bash
cd admin_console
npx playwright install chromium   # once, if Playwright has no browser yet
npm run e2e:emulators
```

This builds the backend, starts the Auth, Firestore, Functions and Storage emulators, seeds demo data (`npm run seed:demo`), serves the console with `.env.e2e` (demo project, emulators on) and runs `e2e/smoke.e2e.ts` in Chromium (7 steps, about 15 seconds):

1. A Maker is refused access to the console.
2. A Company Admin sees the dashboard but is refused Super Admin pages.
3. A Company Admin proposes a compliance definition through the form; it waits for approval.
4. The proposer cannot approve their own definition, and the server's reason is shown.
5. A second Company Admin approves it.
6. Generating obligations creates new ones, and running it again creates none.
7. The audit log, filtered to this definition, shows its creation and approval.

The steps share one seeded database and run in order. With emulators already running and seeded, `npm run e2e` runs the tests alone.

## Android app

```bash
cd android
./gradlew :app:testDebugUnitTest :app:lintDebug
```

JVM tests (41, one of them the opt-in emulator flow described below and skipped by default) with Robolectric, no device needed. Lint runs clean.

| File | Covers |
|---|---|
| `domain/WorkflowRulesTest.kt` | Client mirror of the workflow rules (which actions each role is offered) |
| `domain/AnalyticsTest.kt` | Dashboard figures, filters, sorting, calendar grid, CSV export, reminder planning |
| `domain/LookupsTest.kt` | Admin-configured labels, with built-in fallbacks before lookups sync |
| `push/PushPayloadTest.kt` | Reading the backend's push payload; pushes for another user or with no one signed in are dropped |
| `ui/ScreensUiTest.kt` | Compose UI tests of the real obligation detail and dashboard screens on seeded Room data: role-aware actions (Maker, Checker, Approver, segregation of duties), the lock on approved work, "Waiting to sync" and "Not sent" with Retry and Discard, dashboard tiles, the empty state |
| `ui/DetailViewModelTest.kt` | What a workflow dialog's Confirm button does: refusals show a message and queue nothing; allowed actions queue one operation carrying the status the user saw |

The UI tests use the real `AppContainer`, with Firebase pointed at `127.0.0.2`, where nothing listens, so the screens behave as they do offline and no test reaches a server. The test screen is 4000dp tall so lazy lists compose every row, which keeps "button is absent" assertions honest.

Limitation: Robolectric never settles once a text field sits inside a dialog window, so the confirmation dialogs themselves are not rendered in tests. `DetailViewModelTest` covers the call behind their Confirm buttons instead. Rendering the dialogs needs instrumented tests on a device or emulator.

If Maven Central answers `429 Too Many Requests` (seen from some cloud networks for Robolectric's large runtime jars), point Gradle and Robolectric at Google's mirror of Maven Central from a local init script in `~/.gradle/init.d/` rather than changing the project: replace the `MavenRepo` repository with `https://storage.googleapis.com/maven-central/maven2/`, and set the test system property `robolectric.dependency.repo.url` to the same URL.

`android/scripts/run-e2e.sh` runs the app's data layer end to end against the Firebase emulators with demo data from `npm run seed:demo`: sign-in, sync into Room, an offline conflict, offline start + evidence upload + submit, request replay, checker verification, approver download and approval, and event recording. See `android/README.md`. Planned: instrumented tests and a manual walk-through on a device.

## Plans and payments

- `test/domain/billing.test.ts`: prices, GST split, periods, upgrades, limits, invoice numbers.
- `test/integration/billing.test.ts`: demo sign-up, limits, checkout signatures, webhook renewals and refunds (Razorpay's API is simulated), pausing and reminders.
- `admin_console/e2e/saas.e2e.ts`: the customer and owner journey in a browser, with practice payments.

firebase-tools 16 needs Java 25 or newer for the emulators.
