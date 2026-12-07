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
| 1 | Project setup and repo structure | Done (backend, console). Android module not created |
| 2 | Data model and Firestore schema | Done |
| 3 | Authentication and roles (custom claims, company membership) | Done on backend and console |
| 4 | Company, establishment and user management | Done on backend and console |
| 5 | Configurable lookups (states, acts, categories, etc.) | Done |
| 6 | Compliance definition library with versioned approval | Done |
| 7 | Rule engine and applicability evaluation | Done |
| 8 | Recommendations from templates | Done |
| 9 | Obligation generation (periodic and event-based) | Done |
| 10 | Workflow (assign, draft, submit, approve, reject, reopen) | Done |
| 11 | Evidence upload and verification | Done |
| 12 | Notifications and reminders, daily maintenance | Done on backend. Android push and local reminders pending |
| 13 | Audit log | Done |
| 14 | Admin console (14 modules) | Done |
| 15 | Android client app | Not started |
| 16 | Offline support and sync (Room, WorkManager) | Not started |
| 17 | Testing, hardening and release | Backend and rules tests done. Android tests and release steps pending |

## Known gaps and next steps

1. Build the Android app in `android/` (AGP 8.13.x, Kotlin 2.2.x, Gradle 8.14). This needs an environment where the Android SDK can be downloaded from `dl.google.com`.
2. Automate the console smoke test with Playwright.
3. Create the real Firebase project and work through `RELEASE_CHECKLIST.md`.
4. The `complydesk/` Flutter starter from the initial commit is unused and can be removed.
