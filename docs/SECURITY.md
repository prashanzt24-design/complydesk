# Security

## Authentication

Firebase Authentication with email and password. New users are created by an administrator and receive a password set-up link; there is no self-registration into a company. Only a Super Admin can set another user's password (`upsertMember` with `password` for a new account, `setUserPassword` for an existing one; it revokes refresh tokens) or issue a login link (`issueLoginLink`). Passwords must have 8+ characters with upper and lower case letters and a number; they are never stored or written to the audit log, which records only that the action happened. Deactivating a user (`setUserActive`) disables the Auth account, revokes refresh tokens and deletes the user's push device registrations; existing ID tokens expire within an hour, and every callable and Firestore rule additionally checks `users/{uid}.active`.

## Authorisation

- **Server-authoritative.** Every change is a callable Cloud Function. Each one calls `requireCaller` / `requireSuperAdmin` / `requireCompanyCaller`, which load the user and membership from Firestore (never from client claims), check the user and company are active, and check roles and establishment access. Hidden buttons in the clients are a convenience only.
- **Firestore rules** (`backend/firestore.rules`) deny every client write except setting `read`/`readAt` on one's own notifications. Reads require an active user and an active membership of an active company; obligations and their history, submissions and evidence metadata also require access to the obligation's establishment. Definition codes, recommendations and applicability results are limited to administrators (and managers/auditors where useful). Idempotency records are not readable.
- **Storage rules** (`backend/storage.rules`) accept an upload only for an evidence record the backend created for that same user with status `PENDING_UPLOAD`, at the exact path, with the declared size and content type. Reads require an active membership with access to the establishment. Clients can never overwrite or delete files. No download URLs are generated, so files are never public.
- **Company data isolation.** All company data lives under `companies/{cid}`; every function takes the company id and verifies membership; rules check membership on every read.
- **Establishment-level permissions.** `members.establishmentIds` (empty = all). Company-level obligations are only visible to members with access to every establishment.

## Workflow integrity

Implemented in `domain/workflow.ts` and enforced only on the server: required stages cannot be skipped; a Maker cannot check or approve their own submission; the Checker cannot approve the same submission; only assigned people act when assigned; approval and completion lock the submission; reopening needs a Company Admin (or Super Admin) and a reason; cancellations need a reason; stale screens are rejected through `expectedStatus`; replays are detected through `clientRequestId`. Super Admins are never treated as Maker, Checker or Approver.

Definition changes need approval by a different Company Admin unless both the platform and the company allow self-approval. Only a Super Admin can grant or remove the Company Admin role or Super Admin access, and nobody can change their own membership.

## Push notifications

Pushes are data-only and carry no more than the in-app notification already shows (title, body, company and obligation ids); Firestore remains the record. Device tokens are stored under `users/{uid}/devices`, which no client can read or write; only the `registerDevice` callable writes them, for the signed-in user. A token registered by a second user is moved to that user, so one device never receives two people's notifications. On sign-out the app deletes its token; if that fails (for example offline), the app still drops any push whose `uid` is not the signed-in user. Tokens FCM reports as dead are deleted on the next send, and each user keeps at most 10 devices.

## Input validation and file handling

`services/common.ts` (`Input`) validates every callable field (type, length, format, ranges, allowed values); lookups are checked against configured codes; rule trees are validated for structure, depth, fields and operators. File names are sanitised; file types are matched on both extension and MIME type against the configured evidence types; size limits come from system settings; the stored object's real size and type are re-checked before the evidence becomes active.

## Audit

`services/audit.ts` writes `auditLogs` entries inside the same transaction or batch as the change, so a change without its audit record cannot exist. Entries hold actor, action, record type and id, company and establishment, previous and new values (size-capped) and reason. Rules deny all client writes to `auditLogs`; readers see only their company's entries (Company Admin, Compliance Manager, Auditor) or all (Super Admin).

## Secrets

No service account keys or credentials are stored in the repository or apps. Scripts use Application Default Credentials. `.firebaserc`, `.env.local`, `service-account*.json` and `google-services.json` are git-ignored.

## Known limitations

- Storage reads check membership and establishment access but not the user document's `active` flag (Storage rules allow two Firestore lookups). Deactivation disables the Auth account, so access ends when the current ID token expires (at most one hour).
- Firebase App Check is not yet enabled; enabling it for the web app and Android app is recommended before production (see `RELEASE_CHECKLIST.md`).
