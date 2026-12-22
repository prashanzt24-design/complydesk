# ComplyDesk — Product Requirements

## Purpose

Indian employers must meet many recurring and event-driven statutory obligations (provident fund, ESI, professional tax, labour welfare fund, factory and shop licences, contract labour, registers, returns, notices). ComplyDesk lets an organisation define which obligations apply to it, generates the work on a calendar, routes each item through Maker → Checker → Approver review with evidence, and keeps a complete, tamper-evident record.

ComplyDesk does **not** decide the law. Administrators maintain compliance definitions, templates and applicability rules. The system applies those rules deterministically and always shows why something was recommended or considered applicable. There is no AI at runtime.

## Users and roles

| Role | Scope | Main tasks |
| --- | --- | --- |
| Super Admin | Platform | Manage companies and Company Admins, global statutory references and templates, lists (frequencies, criticality, types…), system and notification settings; view all audit logs |
| Company Admin | Company | Manage company profile, establishments and users; create, approve and activate compliance definitions; configure applicability and workflow; review recommendations; generate obligations; reopen closed items; reports |
| HR / Compliance Manager | Company | Monitor, assign work, record events, cancel items, view reports |
| Maker | Assigned establishments | Prepare compliance, enter completion details, upload evidence, save drafts, submit |
| Checker | Assigned establishments | Verify submissions, review evidence, return for correction, forward to the Approver |
| Approver | Assigned establishments | Approve or reject verified submissions with remarks |
| Auditor | Company | Read compliance records, evidence, workflow history and audit trail; export reports |

A user can hold several roles. Segregation of duties is enforced per submission regardless of roles.

## Core capabilities

1. **Compliance definitions** — code, title, description, type, law / act / rule / section, scope (company or establishment), frequency, criticality, applicability rules, due-date rule, evidence requirements and accepted file types, which workflow stages are required, event-based flag, reminder and escalation days, effective dates, version, created by, approved by. Every change is a new version that another Company Admin must approve. Codes are unique per company. History is preserved.
2. **Admin-managed configuration** — compliance types, scopes, frequencies (period length and cycle anchor, e.g. financial-year quarters), criticality levels with rank and colour, industries, establishment and company types, states, registrations, business activities, departments, evidence file types, status labels and colours, holidays, due windows, generation horizon, evidence size limit, notification defaults.
3. **Applicability engine** — rules over company and establishment facts with equals, not equals, greater/less than (or equal), contains, is present and is absent, combined with nested AND / OR groups. Results store the outcome, matched and unmatched conditions, evaluation date and rule version.
4. **Rule-based recommendations** — admin-maintained templates (definition content plus conditions on industry, establishment type, state, company type, employee and contract-worker thresholds, registrations and business activities). Matching templates are shown with reason, matched conditions, legal reference, frequency, criticality and duplicate status (by code, normalised title, legal reference). Admins accept (optionally after editing), reject, or defer. Accepting creates a definition that still needs approval; nothing is activated automatically.
5. **Obligations** — generated from approved, active definitions for each applicable company or establishment and period, with admin-configured due-date rules and holiday handling; also event-based (e.g. accident report) and one-time obligations. Duplicate obligations for the same definition, company, establishment and period are impossible. Assignment, evidence, workflow, cancellation, reopening and full history.
6. **Maker–Checker–Approver workflow** — statuses Pending, Due, In Progress, Submitted, Under Review, Returned, Approved, Overdue, Completed, Rejected, Cancelled. The required stages come from the definition. A Maker cannot check or approve their own submission; the Checker cannot approve the same submission; stages cannot be skipped; returned items keep their evidence and remarks; each resubmission is a new version; approval locks the submitted version; reopening needs a Company Admin and a reason. Every action is recorded.
7. **Evidence** — PDF, JPG, PNG, XLS, XLSX, DOC, DOCX (configurable), type and size validation, metadata, uploader and date, versions, linked to the obligation, private storage with access checks and no public URLs.
8. **Calendar, dashboard, reports** — calendar views and filters; dashboard figures computed from records (totals by status, due today, overdue, critical overdue, compliance percentage, establishment-wise performance); reports with filters and CSV/Excel export.
9. **Notifications** — reminders before the due date, overdue notices, escalations to configured roles, workflow events; each sent once.
10. **Audit trail** — append-only record of user, action, timestamp, record type and id, previous and new values, reason, company and establishment for every administrative change and workflow action.
11. **Offline (Android)** — cached definitions and obligations, drafts and evidence metadata prepared offline, queued operations synchronised reliably without duplicates; approved submissions are never overwritten.

## Platforms

- Native Android app (Kotlin, Jetpack Compose, Material 3) for all roles' day-to-day work.
- Admin web console for Super Admins and Company Admins.
- Firebase backend (Authentication, Firestore, Storage, Cloud Functions).

## Out of scope

Legal advice or automatic interpretation of statutes; filing returns on government portals; payroll calculation; any paid AI service.
