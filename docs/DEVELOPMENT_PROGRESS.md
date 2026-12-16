# Development progress

Last updated: 2026-12-15. Branch: `claude/affectionate-brown-csmyax`.

## Summary

| Area | Status |
|---|---|
| Domain engine (rules, dates, workflow, recommendations, definitions) | Done, unit tested |
| Cloud Functions (30 callables and scheduled jobs) | Done, emulator tested |
| Firestore and Storage security rules, indexes | Done, emulator tested |
| Seed and super-admin scripts | Done |
| Admin web console (React) | Done, built, with an automated Playwright smoke test against the emulators |
| Documentation | Done (this set) |
| Android app (Kotlin, Compose, Room, WorkManager) | Built: all screens, offline queue and sync, reminders. Unit and Compose UI tested (40 JVM tests, plus an opt-in emulator flow), lint clean, data layer tested end to end against the emulators. Screens not yet run on a device |
| Deployment to a real Firebase project | Not done (see RELEASE_CHECKLIST.md) |

## Phases

| # | Phase | Status |
|---|---|---|
| 1 | Project foundation and architecture | Done |
| 2 | Authentication and role-based access | Done (backend, rules, console, Android sign-in and role-aware screens) |
| 3 | Company and establishment master | Done on backend and console |
| 4 | Compliance Definitions (versioned, approved) | Done |
| 5 | Admin configuration and rule builder | Done |
| 6 | Rule-based compliance recommendations | Done |
| 7 | Applicability engine | Done |
| 8 | Obligation generation | Done |
| 9 | Maker–Checker–Approver workflow | Done, including Android detail screen with role-aware actions |
| 10 | Evidence management | Done, including Android upload (offline-queued), replace, withdraw and private viewing |
| 11 | Compliance calendar | Done (Android month calendar with filters) |
| 12 | Dashboard | Done (console and Android) |
| 13 | Reports | Done (console; Android summaries with CSV export) |
| 14 | Notifications | Done: in-app notifications, FCM push to Android (data-only, per-user device tokens, dead-token pruning; off until a sender ID is configured), local reminders via WorkManager. Push delivery to a real device not yet tried |
| 15 | Offline synchronization (Room, WorkManager) | Done (Room cache, ordered operation queue, idempotent retries) |
| 16 | Audit trail and security hardening | Audit trail and rules done. App Check pending |
| 17 | Testing and release preparation | Backend, rules, Android unit and Compose UI tests done. Android instrumented tests and release steps pending |

## Compliance master and Super Admin login (Dec 2026)

- Built-in factory compliance library: 47 templates and 39 statutory references covering the four Labour Codes, other central laws, and Gujarat and Maharashtra rules ([COMPLIANCE_LIBRARY.md](COMPLIANCE_LIBRARY.md)). Loaded from the console (**Load factory library**) or `npm run seed:library`; reloading never overwrites edited items.
- Templates carry a jurisdiction (Central or a state), and the templates and references pages list them state-wise.
- `npm run create-super-admin` creates the Super Admin's email/password login and grants the role in one step.

## Known gaps and next steps

1. Run the Android app on a device or Android emulator against the Firebase emulators (`npm run seed:demo` gives users for every role) and walk through the screens for each role.
2. Instrumented tests on a device or emulator, including the workflow confirmation dialogs (Robolectric cannot render a text field inside a dialog).
3. Try FCM push on a real device with the real project (`complydesk.firebase.senderId`); there is no FCM emulator, so delivery is tested only with a fake sender.
4. App Check (Play Integrity, reCAPTCHA Enterprise) once both clients send tokens.
5. Create the real Firebase project and work through `RELEASE_CHECKLIST.md`.
6. The `complydesk/` Flutter starter from the initial commit is unused and can be removed.
