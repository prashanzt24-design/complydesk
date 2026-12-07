# Development progress

Last updated: 2026-12-07. Branch: `claude/affectionate-brown-csmyax`.

## Summary

| Area | Status |
|---|---|
| Domain engine (rules, dates, workflow, recommendations, definitions) | Done, unit tested |
| Cloud Functions (30 callables and scheduled jobs) | Done, emulator tested |
| Firestore and Storage security rules, indexes | Done, emulator tested |
| Seed and super-admin scripts | Done |
| Admin web console (React) | Done, built and smoke-tested against emulators |
| Documentation | Done (this set) |
| Android app (Kotlin, Compose, Room, WorkManager) | **Not started** |
| Deployment to a real Firebase project | Not done (see RELEASE_CHECKLIST.md) |

## Phases

| # | Phase | Status |
|---|---|---|
| 1 | Project foundation and architecture | Done for backend and console. Android module not created |
| 2 | Authentication and role-based access | Done on backend, rules and console. Android pending |
| 3 | Company and establishment master | Done on backend and console |
| 4 | Compliance Definitions (versioned, approved) | Done |
| 5 | Admin configuration and rule builder | Done |
| 6 | Rule-based compliance recommendations | Done |
| 7 | Applicability engine | Done |
| 8 | Obligation generation | Done |
| 9 | Maker–Checker–Approver workflow | Done on backend and console. Android screens pending |
| 10 | Evidence management | Done on backend. Android upload pending |
| 11 | Compliance calendar | Due dates and holiday shifting done. Calendar UI (Android) pending |
| 12 | Dashboard | Console dashboard done. Android dashboard pending |
| 13 | Reports | Console tables with CSV export done. Android reports pending |
| 14 | Notifications | Backend notifications and daily reminders done. Android push and local reminders pending |
| 15 | Offline synchronization (Room, WorkManager) | Not started |
| 16 | Audit trail and security hardening | Audit trail and rules done. App Check pending |
| 17 | Testing and release preparation | Backend and rules tests done. Android tests and release steps pending |

## Known gaps and next steps

1. Build the Android app in `android/` (AGP 8.13.x, Kotlin 2.2.x, Gradle 8.14). This needs an environment where the Android SDK can be downloaded from `dl.google.com`.
2. Automate the console smoke test with Playwright.
3. Create the real Firebase project and work through `RELEASE_CHECKLIST.md`.
4. The `complydesk/` Flutter starter from the initial commit is unused and can be removed.
