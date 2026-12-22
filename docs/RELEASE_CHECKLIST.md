# Release checklist

## Firebase project

- [ ] Create the production project (and a separate staging project).
- [ ] Upgrade to the Blaze plan (needed for Cloud Functions and scheduled jobs).
- [ ] Set budget alerts in Google Cloud Billing (for example 50%, 90% and 100% of the monthly budget).
- [ ] Set Firestore, Storage and Functions region to `asia-south1`.
- [ ] Enable Email/Password sign-in in Authentication. Keep client sign-up enabled: customers create their own logins (see GO_LIVE.md).
- [ ] Copy `.firebaserc.example` to `.firebaserc` with the real project IDs. Do not commit credentials.

## Security

- [ ] Enable App Check (Play Integrity for Android, reCAPTCHA Enterprise for the console) and enforce it on Firestore, Storage and callables once clients send tokens.
- [ ] Deploy rules: `firebase deploy --only firestore:rules,storage`.
- [ ] Re-run `npm run test:integration` against the final rules before deploying.
- [ ] Grant the first super admin with `npm run grant-super-admin` using a service account kept outside the repo.
- [ ] Review the authorized domains list in Authentication (console hosting domain only).
- [ ] Confirm no secrets are committed (`git grep -i "apiKey\|private_key"` should only show the public web config if any).

## Data

- [ ] Deploy indexes: `firebase deploy --only firestore:indexes`, and wait until all show "Enabled".
- [ ] Run `npm run seed` once to load default lookups and system settings.
- [ ] Load and approve the initial compliance definitions and templates.
- [ ] Turn on Firestore point-in-time recovery and scheduled backups.

## Backend

- [ ] `npm run build && npm test` in `backend/functions`.
- [ ] `firebase deploy --only functions`.
- [ ] Check the `dailyMaintenance` schedule (06:00 Asia/Kolkata) ran once and logged no errors.
- [ ] Set up log-based alerts for function errors.

## Selling

- [ ] Follow GO_LIVE.md: Razorpay secrets, webhook, prices and business details, test purchases.

## Admin console

- [ ] Fill `admin_console/.env.production` with the web app config. Leave `VITE_USE_EMULATORS` unset.
- [ ] `npm run build`, then `firebase deploy --only hosting`.
- [ ] Smoke test sign-in, company creation, definition approval and obligation generation in production.

## Android app

- [ ] Put the production Firebase values in `local.properties` or CI properties (not committed); `complydesk.useEmulators=false`, and `complydesk.firebase.senderId` set to the project number for push.
- [ ] Release signing key in a secure store, Play App Signing enabled.
- [ ] R8 minification on, with rules checked.
- [ ] Unit and UI tests pass. Test offline mode and sync on a real device.
- [ ] Push: sign in on a device, have another user submit an item to them, and check that the notification arrives with the app closed; sign out and check that pushes stop.
- [ ] Play Console: privacy policy, data safety form, internal testing track first.
