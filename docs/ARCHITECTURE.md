# Architecture

```
 Android app (Kotlin/Compose)        Admin console (React/Vite)
   │  reads: Firestore SDK (+Room cache)   │  reads: Firestore SDK
   │  writes: callable functions           │  writes: callable functions
   │  files: Storage SDK                   │  files: Storage SDK (download)
   └──────────────┬────────────────────────┘
                  ▼
        Firebase Authentication (email + password)
                  ▼
   Cloud Functions (asia-south1, TypeScript)  ──►  Firestore  ◄── security rules (read-only for clients)
     src/api      callable endpoints                Storage    ◄── storage rules
     src/services auth, audit, config, generation
     src/domain   pure business rules (no Firebase)
                  ▲
        Cloud Scheduler: dailyMaintenance 06:00 IST
```

## Principles

1. **Server-authoritative.** Clients only read Firestore. Every write goes through a callable function that authenticates the caller, checks company membership, role and establishment access, validates input, applies business rules inside a transaction and writes an audit entry in the same transaction. The only client write allowed by the rules is marking one's own notification as read.
2. **Pure domain layer.** `backend/functions/src/domain` contains the rule engine, date and period maths, obligation planner, workflow engine, recommendation matcher and definition lifecycle with no Firebase imports, so they are unit-tested in isolation and reused by the admin console (`@domain` alias) for client-side validation. Business rules exist once.
3. **Configuration, not code.** Lists, frequencies, criticality, due-date rules, applicability rules, workflow requirements, reminder schedules and status labels are data in Firestore, edited in the console. Status *codes* are fixed because the workflow engine depends on their meaning; labels and colours are configurable.
4. **Idempotency.** Obligation ids are deterministic (`{definitionId}__{establishmentId|COMPANY}__{periodKey}`) and only created if absent, so generation can run any number of times. Workflow requests carry a client-generated `clientRequestId`; a repeat returns the recorded result instead of acting twice (important for offline sync). Notifications from the daily job use deterministic ids.
5. **History is never rewritten.** Definition versions, obligation history entries, submission snapshots, superseded evidence and audit logs are append-only; only status fields of older records change (for example a version becoming `SUPERSEDED`).

## Backend modules

| Module | Responsibility |
| --- | --- |
| `domain/ruleEngine.ts` | Evaluate nested AND/OR rule groups (9 operators) against facts; explain matched and unmatched conditions; validate rule trees |
| `domain/dates.ts` | ISO date maths in IST, period generation aligned to an anchor month (financial-year quarters etc.), due-date rules with Sunday/holiday adjustment |
| `domain/obligations.ts` | Plan recurring, one-time and event obligations within a horizon; deterministic ids; due window |
| `domain/workflow.ts` | `decideTransition`: every status change with segregation of duties, required stages, locking, reopen, optimistic concurrency |
| `domain/definitions.ts` | Coerce and validate definition content; version lifecycle (propose, approve/reject, activate/deactivate) |
| `domain/recommendations.ts` | Match templates to company and establishment facts; duplicate detection by code, normalised title, legal reference |
| `services/access.ts` | Resolve caller, Super Admin, company roles and establishment access |
| `services/audit.ts` | Append-only audit entries written in the caller's transaction |
| `services/generation.ts` | Store applicability results; generate obligations idempotently |
| `api/*.ts` | Callable endpoints: companies, config, definitions, recommendations, obligations, workflow, evidence, maintenance |

## Key flows

**Definition change.** `saveDefinition` → version *n* `PENDING_APPROVAL` (at most one pending version, edited in place) → another Company Admin calls `decideDefinition` → on approval the definition's `current` content and `currentVersion` change and the previous version becomes `SUPERSEDED`. Obligations remember the version they came from.

**Generation.** `generateObligations` (or the daily job) loads active definitions, evaluates applicability per scope (company, or each active establishment), stores the results, plans periods whose due dates fall in the window (default: 31 days back to the end of the horizon month) and creates missing obligations with a `GENERATED` history entry.

**Workflow.** `transitionObligation(action, remarks, expectedStatus, clientRequestId, draft)` → `decideTransition` → update obligation, write history, on submit snapshot the draft and active evidence ids into `submissions/{n}` and lock that evidence against withdrawal, update the submission's review outcome, write audit, notify the next actor.

**Evidence.** `beginEvidenceUpload` (permission, type, size; creates a `PENDING_UPLOAD` record and exact path) → client uploads to Storage (rules accept only that user, size and content type) → `completeEvidenceUpload` verifies the stored object's metadata and activates the record (replacing earlier evidence creates a new version).

**Daily maintenance (06:00 IST).** For each active company: generate, move untouched obligations between Pending / Due / Overdue, maintain the `overdue` flag, send reminders, overdue notices and escalations once each.

## Admin console

React 19 + Vite + react-router, plain CSS. `lib/session.tsx` tracks the signed-in user and the selected company; `lib/hooks.ts` gives live Firestore reads with loading and error states; `lib/api.ts` wraps callables and turns errors into readable messages. Pages live in `src/pages`, shared UI (tables with search/sort/paging, dialogs with required reasons, rule builder, definition form) in `src/components`.

## Android app

Kotlin, Jetpack Compose, Material 3, Navigation Compose, MVVM, Coroutines and Flow, Room, WorkManager, manual dependency injection (`AppContainer`). Details in `android/README.md`.

- **Room is the source of truth for screens.** `LiveSync` copies server-confirmed Firestore snapshots (obligations the user may see, establishments, members, lookups, system settings, notifications) into Room; screens observe Room, so the app works offline.
- **Writes are queued.** Workflow actions and evidence uploads/withdrawals go into `pending_operations` and `SyncWorker` sends them in order through the callables, using the operation id as `clientRequestId` and the predicted status as `expectedStatus`. Refusals are shown with the server's reason and can be retried or discarded.
- **Business rules are mirrored, not trusted.** `domain/WorkflowRules.kt` mirrors `decideTransition` only to choose which actions to offer and to explain refusals; the server decides.
- **Reminders.** A 4-hourly `BackgroundWorker` refreshes data, shows new server notifications and posts local due-date reminders once each.
- **Push.** When a sender ID is configured, the app registers its FCM token after sign-in (`RegisterDeviceWorker`) and deletes it on sign-out. The backend sends a data-only push after each notification batch commits; `PushService` shows it at once and stores it in Room. It never replaces Firestore: a lost push only delays the notification until the listener or the background check sees it.

## Decisions

- **Cloud Functions instead of client writes**: required for transactional workflow rules, segregation of duties and audit integrity. Callable functions need the Blaze plan in production; the emulators cover development at no cost.
- **Region `asia-south1` (Mumbai)** for latency and data residency.
- **AGP 8.13 / Kotlin 2.2 / Gradle 8.14** chosen for the Android build (AGP 9 avoided for now to limit migration risk).
- **The Flutter starter in `complydesk/`** contained only a login screen with hard-coded credentials, so nothing was reused; the specification requires a native Kotlin app.
