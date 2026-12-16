# Database schema (Cloud Firestore and Storage)

All business dates are ISO strings `YYYY-MM-DD` in Indian Standard Time; audit and history times are server timestamps. Clients have read-only access as described in `SECURITY.md`.

## Platform

| Path | Fields |
| --- | --- |
| `users/{uid}` | `email`, `displayName`, `superAdmin`, `active`, `memberships.{companyId}: { companyName, roles[], active }` (denormalised for the apps), `createdAt`, `updatedAt` |
| `users/{uid}/notifications/{id}` | `type` (REMINDER, ESCALATION, OVERDUE, WORKFLOW, ASSIGNMENT, DEFINITION, SYSTEM), `title`, `body`, `companyId`, `obligationId`, `definitionId`, `read`, `readAt`, `createdAt` |
| `users/{uid}/devices/{deviceId}` | Push registrations (server only; no client access). Id = first 40 hex characters of SHA-256 of the token. `token`, `platform` (ANDROID, WEB), `appVersion`, `updatedAt` (last registration). At most 10 per user |
| `config/lookups` | Lists of `{ code, label, active, … }`: `complianceTypes`, `scopes`, `frequencies` (+`periodMonths`: 1–120, 0 one-time, −1 event; `anchorMonth` 1–12), `criticalities` (+`rank`, `color`), `industries`, `establishmentTypes`, `companyTypes`, `states`, `registrationTypes`, `businessActivities`, `departments`, `evidenceTypes` (+`extensions[]`, `mimeTypes[]`), `obligationStatuses` (+`color`), `definitionStatuses` (+`color`) |
| `config/system` | `defaultDueWindowDays`, `generationHorizonMonths`, `maxEvidenceSizeMb`, `holidays[]`, `allowDefinitionSelfApproval` |
| `config/notifications` | `enabled`, `notifyOnWorkflowEvents`, `defaultReminderRule: { offsetsDays[], escalationDays[] }`, `overdueNotifyRoles[]` |
| `statutoryReferences/{id}` | `lawName`, `actName`, `ruleName`, `section`, `jurisdiction` (`CENTRAL` or a state code), `description`, `sourceUrl`, `active`, `library` (`{version, loadedAt}` when loaded from the built-in library), `customized` (true once saved from the console; a library reload then leaves it alone) |
| `complianceTemplates/{id}` | `content` (DefinitionContent), `conditions` (RuleGroup), `jurisdiction` (`CENTRAL` or a state code, for the state-wise list), `active`, `version`, `library`, `customized` (as for statutory references). Library templates use their code as the document id |
| `auditLogs/{id}` | `actorId`, `actorEmail`, `action`, `recordType`, `recordId`, `companyId`, `establishmentId`, `previous`, `next`, `reason`, `at` |

## Company

| Path | Fields |
| --- | --- |
| `companies/{cid}` | `name`, `legalName`, `companyType`, `industry`, `state`, `address`, `cin`, `pan`, `gstin`, `employeeCount`, `contractWorkerCount`, `registrations[]`, `businessActivities[]`, `status` (ACTIVE/INACTIVE), `settings: { dueWindowDays, allowDefinitionSelfApproval }` |
| `companies/{cid}/members/{uid}` | `uid`, `email`, `displayName`, `roles[]`, `establishmentIds[]` (empty = all), `active` |
| `companies/{cid}/establishments/{eid}` | `name`, `code` (unique), `establishmentType`, `industry`, `state`, `city`, `address`, `employeeCount`, `contractWorkerCount`, `registrations[]`, `businessActivities[]`, `departments[]`, `status` |
| `companies/{cid}/definitions/{did}` | `code`, `status` (DRAFT, PENDING_APPROVAL, ACTIVE, INACTIVE, REJECTED), `currentVersion`, `pendingVersion`, `latestVersion`, `current` / `pending` / `lastProposed` (DefinitionContent), listing fields (`title`, `titleNormalized`, `searchTokens[]`, `complianceType`, `frequency`, `criticality`, `scope`, `department`, `eventBased`), `createdBy`, `approvedBy`, `approvedAt`, `sourceTemplateId`, `duplicatedFrom` |
| `companies/{cid}/definitions/{did}/versions/{n}` | `version`, `content`, `status` (PENDING_APPROVAL, APPROVED, REJECTED, SUPERSEDED), `changedFields[]`, `proposedBy`, `proposedAt`, `decidedBy`, `decidedAt`, `remarks` |
| `companies/{cid}/definitionCodes/{CODE}` | `definitionId` — enforces unique codes |
| `companies/{cid}/applicability/{did}__{eid or COMPANY}` | `definitionId`, `definitionVersion`, `ruleVersion`, `establishmentId`, `establishmentName`, `applicable`, `matchedConditions[]`, `unmatchedConditions[]`, `evaluatedAt`, `evaluatedBy` |
| `companies/{cid}/recommendations/{templateId}` | Recommendation fields (`code`, `title`, `reason`, `matchedConditions[]`, `matchedTargets[]`, `legalReference`, `frequency`, `criticality`, `duplicateStatus`, `duplicateDefinitionId`), `status` (PENDING, ACCEPTED, REJECTED, DEFERRED, NO_LONGER_MATCHES), `deferredUntil`, `definitionId`, `decidedBy`, `remarks` |
| `companies/{cid}/obligations/{oid}` | `obligationId` (= `{did}__{eid or COMPANY}__{periodKey}`), `definitionId`, `definitionVersion`, `code`, `title`, `complianceType`, `criticality`, `frequency`, `department`, `legalReference`, `establishmentId`, `establishmentName`, `period {key,start,end}`, `periodKey`, `eventDate`, `eventReference`, `dueDate`, `dueWindowStart`, `requirements {makerRequired, checkerRequired, approverRequired, evidenceRequired}`, `evidenceTypes[]`, `reminderRule`, `status`, `overdue`, `makerId/checkerId/approverId` (+names), `submittedBy`, `verifiedBy`, `approvedBy`, `submissionVersion`, `evidenceCount`, `locked`, `draft {completedOn, referenceNumber, details}`, `lastRemarks`, `completedAt`, `createdAt`, `updatedAt` |
| `…/obligations/{oid}/history/{id}` | `action`, `fromStatus`, `toStatus`, `remarks`, `actorId`, `actorEmail`, `actorName`, `roleUsed`, `submissionVersion`, `at` |
| `…/obligations/{oid}/submissions/{n}` | `version`, `draft`, `evidenceIds[]`, `submittedBy`, `submittedAt`, `outcome`, `reviews.{verify,return,approve,reject}` |
| `…/obligations/{oid}/evidence/{evid}` | `fileName`, `contentType`, `sizeBytes`, `evidenceType`, `description`, `storagePath`, `status` (PENDING_UPLOAD, ACTIVE, SUPERSEDED, WITHDRAWN, FAILED), `version`, `replacesEvidenceId`, `supersededBy`, `submissionVersion`, `uploaderId`, `uploaderName`, `uploadedAt`, `establishmentId` |
| `…/obligations/{oid}/requests/{clientRequestId}` | Idempotency record (internal) |

## Storage

`evidence/{companyId}/{obligationId}/{evidenceId}/{fileName}` — private objects; see `backend/storage.rules`.

## Indexes

Composite indexes are in `backend/firestore.indexes.json` (obligations by establishment / status / assignee / criticality with due date; definitions by status and search tokens; audit logs by company, record type, record id and actor with time; notifications by read flag and time). A single-field override on the `devices` collection group's `token` lets a re-registered token be found under any user.
