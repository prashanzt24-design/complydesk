# ComplyDesk Android app

Native app for Makers, Checkers, Approvers, Compliance Managers, Company Admins and Auditors.
Kotlin, Jetpack Compose with Material 3, Navigation Compose, MVVM, Coroutines and Flow, Room,
WorkManager and Firebase (Auth, Firestore, Functions, Storage). Manual dependency injection
(`AppContainer`).

## Build

Requirements: JDK 17 or newer, Android SDK with platform 36 and build-tools 35.

```bash
cd android
cp local.properties.example local.properties   # then fill in sdk.dir and the Firebase values
./gradlew :app:assembleDebug                     # APK in app/build/outputs/apk/debug/
./gradlew :app:testDebugUnitTest :app:lintDebug
```

Toolchain: AGP 8.13.2, Kotlin 2.2.21 (KSP 2.2.21-2.0.5), Gradle 8.14.3, compileSdk/targetSdk 36,
minSdk 26. Library versions are pinned to releases that support this toolchain; moving to AGP 9
is a separate upgrade.

### Firebase settings

The app does not use `google-services.json`. It reads these keys from `local.properties`, a
`-P` Gradle property or an environment variable (`COMPLYDESK_FIREBASE_PROJECTID` and so on):

| Key | Where to find it |
| --- | --- |
| `complydesk.firebase.projectId` | Firebase console, Project settings |
| `complydesk.firebase.apiKey` | Android app's API key (Project settings, Your apps) |
| `complydesk.firebase.appId` | Android app id, `1:…:android:…` |
| `complydesk.firebase.storageBucket` | Storage bucket name |
| `complydesk.functions.region` | `asia-south1` (default) |
| `complydesk.useEmulators` | `true` to use the local emulators |
| `complydesk.emulatorHost` | `10.0.2.2` from the Android emulator, or your machine's LAN IP from a phone |

Without these the app opens on a "Firebase is not configured" screen.

### Against the local emulators

1. From the repo root: `firebase emulators:start`, then seed users as described in `docs/TESTING.md`.
2. Set `complydesk.useEmulators=true` and build. Cleartext traffic is allowed only to
   `10.0.2.2`, `localhost` and `127.0.0.1` (`res/xml/network_security_config.xml`).

## Structure

```
app/src/main/java/com/complydesk/app/
  domain/      Pure Kotlin: models, WorkflowRules (mirror of backend decideTransition),
               Analytics (dashboard, filters, sorting, calendar grid, CSV export, reminder planning), Dates (IST)
  data/local/  Room: entities, DAOs, AppDatabase (schema exported to app/schemas)
  data/remote/ FirestoreMappers (documents -> entities), FunctionsApi (typed callables)
  data/repo/   SessionRepository (auth, profile, company choice), LiveSync (Firestore -> Room),
               ObligationRepository (reads, drafts, offline queue, evidence), NotificationRepository
  sync/        SyncProcessor (sends the queue), SyncWorker / BackgroundWorker, Notifier
  ui/          Root, HomeNavigation, WorkspaceViewModel, screens/, components/, theme/
```

## How it works

- **Reads**: while the app is open, `LiveSync` listens to the selected company's establishments,
  members, event-based definitions, `config/lookups`, `config/system`, the user's notifications
  and the obligations they may see (one query for all-access users, `establishmentId in […]`
  chunks for restricted users, which is what the security rules require). Only server-confirmed
  snapshots are written to Room, so an offline start never wipes the device copy. Screens read
  Room only, so everything works offline. Obligations due in the last 400 days and the future are
  kept.
- **Writes**: clients cannot write Firestore (except marking a notification read). Workflow
  actions, evidence uploads and withdrawals are written to the `pending_operations` table and
  sent in order by `SyncWorker` when there is a connection:
  - each workflow action carries its operation id as `clientRequestId`, so a retry after a lost
    response is answered from the server's record instead of acting twice;
  - each action carries `expectedStatus` (the status predicted from earlier queued actions), so a
    stale offline action is refused as a conflict and approved work is never overwritten;
  - evidence is copied into app storage when picked, then sent in the three server steps
    (`beginEvidenceUpload`, Storage upload with the declared type, `completeEvidenceUpload`),
    resuming from the last finished step;
  - a refused operation is marked "Not sent" with the server's reason, blocks later operations on
    the same compliance, and can be retried or discarded from the Sync screen or the compliance.
- **Drafts**: completion details are saved to Room as the Maker types and sent with
  Save draft / Submit.
- **Assignment** and **recording an event** are manager actions that need a connection.
- **Notifications**: server notifications (reminders, escalations, workflow events) become system
  notifications while the app runs and from `BackgroundWorker` every 4 hours. The worker also
  posts local due-date reminders (definition reminder offsets, default 7/3/1/0 days, and a daily
  overdue notice) for items waiting on the user, each at most once.
- **Evidence viewing**: files are downloaded with the Storage SDK into the private cache and
  opened through a `FileProvider`; there are no public URLs.
- **Privacy**: `allowBackup=false` and data-extraction rules exclude all app data from cloud
  backup and device transfer. Reports are exported as CSV through the share sheet (cells starting
  with `=`, `+`, `-`, `@` are prefixed to prevent spreadsheet formula injection).

## Screens

Sign in (with password reset), company picker, dashboard (compliance %, waiting for me, due
today / 7 days, overdue and critical overdue, by status, establishment performance),
compliance list (search, quick filters, filter sheet, record event), calendar (month grid,
day list), reports (filters, summaries, overdue register, CSV export), compliance detail
(details, completion form, evidence, role-aware actions with remarks, submissions, history,
assignment), notifications, sync queue, profile.

## Tests

`./gradlew :app:testDebugUnitTest` runs JVM tests for the workflow mirror (segregation of duties,
stage skipping, evidence rule, locking, cancel/reopen), dashboard figures, filters, sorting,
calendar grid, CSV escaping, reminder planning and IST dates. Instrumented Room and Compose UI
tests on an emulator are a follow-up.

## Not yet done

- Firebase Cloud Messaging push: the backend does not store device tokens yet, so notifications
  arrive through the Firestore listener and the 4-hourly background worker.
- App Check (Play Integrity).
- Instrumented tests and a manual run against the emulators on a device.
