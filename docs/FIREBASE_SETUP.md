# Firebase setup and deployment

No credentials are stored in this repository. You need a Firebase project you own.

## 1. Create the project

1. In the [Firebase console](https://console.firebase.google.com/) create a project (for example `complydesk-prod`). Google Analytics is not needed.
2. **Upgrade to the Blaze (pay-as-you-go) plan.** Cloud Functions and Cloud Scheduler require it. Usage for a small organisation normally stays inside the free allowances, but set a budget alert in Google Cloud Billing.
3. **Authentication** → Sign-in method → enable **Email/Password**. Under Settings → Authorised domains add the domain that will host the Admin console.
4. **Firestore** → Create database → production mode → location **asia-south1 (Mumbai)**.
5. **Storage** → Get started → production mode → same location.

## 2. Configure the CLI

```bash
npm i -g firebase-tools
firebase login
cd <repo root>
cp .firebaserc.example .firebaserc     # put your project id in it
```

## 3. Deploy the backend

```bash
cd backend/functions
npm ci
npm test
cd ../..
firebase deploy --only firestore:rules,firestore:indexes,storage,functions
```

Index creation can take several minutes; screens that need an index show "needs a database index" until it is ready.

The scheduled function `dailyMaintenance` runs at 06:00 Asia/Kolkata and needs Cloud Scheduler, which the deploy enables automatically.

## 4. Seed configuration and the first Super Admin

Use Application Default Credentials with an account that has the *Firebase Admin* role on the project:

```bash
gcloud auth application-default login
export GCLOUD_PROJECT=<your-project-id>
cd backend/functions
npm run build
npm run seed                                  # creates config/lookups, config/system, config/notifications if missing
```

Create the Super Admin login (email and password) in one step. The password comes from the environment so it does not stay in shell history; use at least 12 characters:

```bash
SUPER_ADMIN_PASSWORD='choose-a-strong-password' npm run create-super-admin -- admin@yourcompany.in "Your Name"
```

If the account already exists (for example created in Firebase console → Authentication → Add user), the same command, or `npm run grant-super-admin -- admin@yourcompany.in`, only grants the Super Admin flag. Further Super Admins are granted from the Admin console.

Sign in to the Admin console with that email and password. The Super Admin sees the **Platform** menu: compliance templates (the compliance master), statutory references, frequency/criticality and other lists, due-date and system settings, and notification settings.

The seed contains only editable lists (states, frequencies, criticality, file types…). To start the compliance master from the built-in factory library (four Labour Codes, other central laws, Gujarat and Maharashtra rules), either click **Load factory library** on Admin console → Compliance templates, or run:

```bash
npm run seed:library              # adds missing items; never changes items you have edited
npm run seed:library -- --update  # also refreshes library items nobody has edited
```

See [COMPLIANCE_LIBRARY.md](COMPLIANCE_LIBRARY.md) for what it contains and how to check it.

## 5. Deploy the Admin console

1. Firebase console → Project settings → Your apps → add a **Web app**. Copy its config.
2. Create `admin_console/.env.local`:

```
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=<project>.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=<project>
VITE_FIREBASE_STORAGE_BUCKET=<project>.firebasestorage.app
VITE_FIREBASE_APP_ID=...
VITE_FUNCTIONS_REGION=asia-south1
VITE_USE_EMULATORS=false
```

3. Build and deploy:

```bash
cd admin_console
npm ci
npm run build
cd ..
firebase deploy --only hosting
```

The web API key identifies the project; it is not a secret. Access is controlled by Authentication, security rules and the functions.

## 6. Android app

Register an Android app in the Firebase console with package name `com.complydesk.app`. The app does not use `google-services.json`: copy `android/local.properties.example` to `android/local.properties` and fill in the project id, the Android app's API key and app id, and the storage bucket. See `android/README.md`.

Push notifications: set `complydesk.firebase.senderId` to the project number (Project settings → Cloud Messaging → Sender ID). Cloud Messaging is free and needs no server key: the functions send with their own service identity. Leave the value empty to build without push; notifications then appear when the app is open and from its 4-hourly background check. Push is always off with the emulators, as there is no Cloud Messaging emulator.

## 7. First-time configuration in the console

1. Review **Frequency, criticality and lists** (for example add your industries or holidays).
2. Add **Statutory references** and **Compliance templates** if you want recommendations.
3. Create a **company**, its **establishments** and **users**. For each new user choose how they get their login: an emailed link, a link to copy and send yourself, or (Super Admin only) a password you set now. Later, a Super Admin can use **Login and password…** on Users and roles to send a new login link or set a new password.
   Copied links open the console's own **Set your password** page (`/set-password`). To make emailed links open it too, go to Authentication → Templates → Password reset → Customise action URL and enter `https://<console-domain>/set-password`.
4. Create or import **compliance definitions**, have a second Company Admin approve them, then **Generate obligations** from the Applicability page.

## Local development

```bash
firebase emulators:start --project demo-complydesk --only auth,firestore,functions,storage
```

Set `VITE_USE_EMULATORS=true` and `VITE_FIREBASE_PROJECT_ID=demo-complydesk` in `admin_console/.env.local`. The `demo-` prefix keeps the emulators from contacting any real project.

## Free-plan note

On the free Spark plan Cloud Functions cannot be deployed. Use the emulators for development; production needs Blaze. Client-side writes were deliberately not added as a fallback because they would weaken workflow and audit guarantees.
