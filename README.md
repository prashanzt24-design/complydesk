# ComplyDesk

ComplyDesk is an admin-controlled statutory and labour-law compliance management platform for Indian companies, factories, HR teams, compliance officers, consultants, contractors and auditors.

It manages admin-configured compliance definitions, rule-based applicability and recommendations, scheduled and event-based obligations, a Maker → Checker → Approver workflow with evidence, dashboards, reports, notifications and an append-only audit trail, across multiple companies and establishments.

**No AI is used at runtime.** Every suggestion comes from deterministic rules and templates that administrators maintain. The rules match configured conditions; they do not interpret law.

## Repository layout

| Path | What it is | Status |
| --- | --- | --- |
| `backend/functions/` | Cloud Functions for Firebase (TypeScript). The server-authoritative business logic: domain engine (`src/domain`), services and callable APIs. | Implemented and tested |
| `backend/firestore.rules`, `backend/storage.rules`, `backend/firestore.indexes.json` | Security rules and indexes | Implemented and tested |
| `admin_console/` | Admin web console (React + Vite), hosted on Firebase Hosting | Implemented, browser-tested against emulators |
| `android/` | Native Android app (Kotlin, Jetpack Compose, Room, WorkManager). See `android/README.md` | Built; unit tested; not yet run against a live backend |
| `docs/` | Product, architecture, schema, setup, security, testing and release documents | Current |
| `complydesk/` | Earlier Flutter starter (login screen with hard-coded credentials). Not used; kept until the Android app replaces it. | Superseded |
| `firebase.json` | Firebase project configuration (functions, rules, hosting, emulators) | |

## Quick start (local, with emulators)

Requirements: Node.js 22, Java 17+ (for the emulators) and the Firebase CLI (`npm i -g firebase-tools`).

```bash
# Backend
cd backend/functions
npm ci
npm run build
npm test                      # 51 unit tests of the business rules and the compliance library
npm run test:integration      # emulator tests (rules, full workflow, push, compliance library)

# Run everything locally
cd ../..
firebase emulators:start --project demo-complydesk --only auth,firestore,functions,storage

# In another terminal: seed lists and create the first Super Admin
cd backend/functions
export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 GCLOUD_PROJECT=demo-complydesk
npm run seed
SUPER_ADMIN_PASSWORD='choose-a-strong-password' npm run create-super-admin -- you@example.com "Your Name"
npm run seed:library          # factory compliance library: Labour Codes, central laws, Gujarat, Maharashtra

# Admin console
cd ../../admin_console
cp .env.example .env.local     # set VITE_USE_EMULATORS=true and VITE_FIREBASE_PROJECT_ID=demo-complydesk
npm ci
npm run dev                    # http://127.0.0.1:5173
```

For a ready-made demo company on the emulators instead (users for every role, password `Demo@12345`), run `npm run seed:demo` in `backend/functions` after the build. The Android app's setup and its end-to-end test against the emulators are described in `android/README.md`.

To deploy to a real Firebase project, follow [`docs/FIREBASE_SETUP.md`](docs/FIREBASE_SETUP.md).

## Documentation

- [PRD](docs/PRD.md) — what the product does and for whom
- [Architecture](docs/ARCHITECTURE.md) — components, data flow, design decisions
- [Database schema](docs/DATABASE_SCHEMA.md) — Firestore collections and Storage paths
- [Going live and selling](docs/GO_LIVE.md) — plans, payments and the steps to launch
- [Firebase setup](docs/FIREBASE_SETUP.md) — project creation, configuration and deployment
- [Security](docs/SECURITY.md) — authentication, authorisation, isolation, audit
- [Testing](docs/TESTING.md) — what is tested and how to run it
- [Development progress](docs/DEVELOPMENT_PROGRESS.md) — phase status
- [Release checklist](docs/RELEASE_CHECKLIST.md)
