# Factory compliance library

ComplyDesk ships a starting **compliance master** for factories in India. A Super Admin loads it into the platform masters (statutory references and compliance templates), then edits, deactivates or adds to it from the Admin console.

- **What it covers:** the four Labour Codes in force from 21 November 2025 (Code on Wages, 2019; Industrial Relations Code, 2020; Code on Social Security, 2020; Occupational Safety, Health and Working Conditions Code, 2020), other central laws that commonly apply to factories (POSH, Apprentices, Water/Air/Environment Protection and hazardous waste, Boilers), and state rules for **Gujarat** and **Maharashtra** (Labour Code rules, professional tax, labour welfare fund, fire safety, factory licence and returns).
- **Where it lives:** `backend/functions/src/domain/library/factoryLibrary.ts` (data and version), loaded by `services/library.ts`.
- **How to load:** Admin console → *Compliance templates* → **Load factory library**, or `npm run seed:library` in `backend/functions`. `npm run seed:demo` loads it too.

## It is a starting point, not legal advice

State rules under the Labour Codes were still being notified and amended through 2026: Maharashtra notified its Wages (5 Nov 2026), Social Security and Industrial Relations rules (1 Dec 2026), while its OSH rules for factories were still in draft, so the Maharashtra factory items cite the Maharashtra Factories Rules, 1963, which continue under section 143 of the OSH Code until replaced. Every reference carries a source link and, for state items, a reminder to check the gazette. **Have your compliance team verify each item, form and due date before relying on it.**

Nothing from the library reaches a company on its own: templates become *recommendations*; a Company Admin accepts them, and the resulting definition goes through the normal approval workflow before obligations are generated.

## State-wise list

Each template and reference has a `jurisdiction`: `CENTRAL` or a state code. The templates and references pages have a **State** filter: choosing *Gujarat (with central)* lists everything that applies to a Gujarat factory. For recommendations, each state template also has the condition `State equals GJ` (or `MH`), checked against the establishment's state, so a company with plants in both states gets each plant's own state items.

To add another state: add its references and templates (from the console, or in `factoryLibrary.ts` with a test), set their jurisdiction to the state code and include a `State equals …` condition.

## Editing and reloading

- Saving a template or reference in the console marks it `customized`. Loading the library again never changes a customised item.
- **Load factory library** in the console refreshes library items that nobody has edited, and adds new ones. `npm run seed:library` only adds missing items unless given `--update`.
- Deactivate an item that does not apply to you rather than deleting it; the audit log records every change.
- Thresholds use the establishment's employee and contract worker counts, and business activities (*Operates a boiler*, *Generates hazardous waste*, *Holds pollution control board consent*, *Hazardous process*). Event-based items (licence renewals, accident notices, full and final settlement…) are created by the Company Admin when the event happens; for renewals, enter the expiry date as the event date and the due date falls before it.
- Due dates that fall on a Sunday or configured holiday move to the previous working day.

## Contents (library version 2026.12.1)

Generated from `factoryLibrary.ts`.

### Central (all states)

| Code | Compliance | Law / rule | Frequency | Due | Applies when (factory and…) |
| --- | --- | --- | --- | --- | --- |
| OSH-REGISTRATION | Register the establishment under the OSH Code | Occupational Safety, Health and Working Conditions Code, 2020 — Section 3 (registration) | One time | 60 days from the effective date | employees ≥ 10 |
| OSH-CESSATION-NOTICE | Notify cessation of the establishment's activity | Occupational Safety, Health and Working Conditions Code, 2020 — Section 3 (registration) | Event based | 30 days after the event | employees ≥ 10 |
| OSH-APPOINTMENT-LETTER | Issue appointment letter to a new employee | Occupational Safety, Health and Working Conditions Code, 2020 — Section 6 (duties of employer) | Event based | Same day as the event | All factories |
| OSH-SAFETY-COMMITTEE | Hold the quarterly safety committee meeting | Occupational Safety, Health and Working Conditions Code, 2020 — Sections 22–23 (safety committee, safety officers) | Quarterly | Last day of the period | (employees ≥ 250 or activity HAZARDOUS_PROCESS) |
| OSH-SAFETY-OFFICER | Appoint qualified safety officers | Occupational Safety, Health and Working Conditions Code, 2020 — Sections 22–23 (safety committee, safety officers) | One time | 30 days from the effective date | (employees ≥ 500 or (employees ≥ 250 and activity HAZARDOUS_PROCESS)) |
| OSH-WELFARE-OFFICER | Appoint a welfare officer | Occupational Safety, Health and Working Conditions Code, 2020 — Section 24 (welfare facilities) | One time | 30 days from the effective date | employees ≥ 250 |
| OSH-CANTEEN | Provide and maintain a canteen | Occupational Safety, Health and Working Conditions Code, 2020 — Section 24 (welfare facilities) | Annual (FY) | 30 Apr | employees ≥ 100 |
| OSH-AMBULANCE-ROOM | Maintain ambulance room and first-aid boxes | Occupational Safety, Health and Working Conditions Code, 2020 — Section 24 (welfare facilities) | Annual (FY) | 30 Apr | All factories |
| OSH-CONTRACTOR-CHECK | Verify contractors' wages, licences and remittances | Occupational Safety, Health and Working Conditions Code, 2020 — Chapter XI (contract labour) | Monthly | 20th of the following month | contract workers ≥ 1 |
| COW-WAGE-PAYMENT | Pay monthly wages by the 7th | Code on Wages, 2019 — Section 17 (time limit for payment of wages) | Monthly | 7th of the following month | All factories |
| COW-FULL-FINAL | Settle full and final dues of a leaving employee | Code on Wages, 2019 — Section 17 (time limit for payment of wages) | Event based | 2 days after the event | All factories |
| COW-BONUS | Pay statutory bonus | Code on Wages, 2019 — Chapter IV, sections 26 and 40 (bonus) | Annual (FY) | 30 Nov | employees ≥ 20 |
| SS-EPF-MONTHLY | Pay EPF contributions and file ECR | Code on Social Security, 2020; Employees' Provident Fund Scheme — Chapter III (EPF) | Monthly | 15th of the following month | employees ≥ 20 |
| SS-ESI-MONTHLY | Pay ESI contributions | Code on Social Security, 2020; ESI (Central) Regulations — Chapter IV (ESI) | Monthly | 15th of the following month | employees ≥ 10 |
| SS-GRATUITY-PAYMENT | Pay gratuity to an eligible employee | Code on Social Security, 2020 — Chapter V, section 53 (gratuity) | Event based | 30 days after the event | employees ≥ 10 |
| SS-CRECHE | Provide a creche facility | Code on Social Security, 2020 — Section 67 (creche) | Annual (FY) | 30 Apr | employees ≥ 50 |
| IR-GRIEVANCE-COMMITTEE | Constitute the grievance redressal committee | Industrial Relations Code, 2020 — Section 4 (grievance redressal committee) | One time | 30 days from the effective date | employees ≥ 20 |
| IR-WORKS-COMMITTEE | Constitute the works committee | Industrial Relations Code, 2020 — Section 3 (works committee) | One time | 60 days from the effective date | employees ≥ 100 |
| IR-STANDING-ORDERS | Adopt standing orders | Industrial Relations Code, 2020 — Sections 28–30 (standing orders) | One time | 180 days from the effective date | employees ≥ 300 |
| IR-CHANGE-NOTICE | Give notice of change in service conditions | Industrial Relations Code, 2020 — Section 40 (notice of change) | Event based | 21 days before the event date | All factories |
| POSH-ANNUAL-REPORT | Submit the Internal Committee annual report | Sexual Harassment of Women at Workplace (Prevention, Prohibition and Redressal) Act, 2013 — Sections 4, 21 and 22 | Annual (calendar) | 31 Jan | employees ≥ 10 |
| APPR-ENGAGEMENT | Review apprentice engagement band | Apprentices Act, 1961; Apprenticeship Rules, 1992 — Section 8; rule 7 | Annual (FY) | 30 Apr | employees ≥ 30 |
| ENV-CONSENT-RENEWAL | Renew consent to operate (Water and Air Acts) | Water (Prevention and Control of Pollution) Act, 1974; Air (Prevention and Control of Pollution) Act, 1981 — Water Act s.25; Air Act s.21 | Event based | 60 days before the event date | activity POLLUTION_CONSENT |
| ENV-STATEMENT | File the environmental statement (Form V) | Environment (Protection) Act, 1986; Environment (Protection) Rules, 1986 — Rule 14 (Form V environmental statement) | Annual (FY) | 30 Sep | activity POLLUTION_CONSENT |
| ENV-HW-ANNUAL-RETURN | File the hazardous waste annual return (Form 4) | Environment (Protection) Act, 1986; Hazardous and Other Wastes (Management and Transboundary Movement) Rules, 2016 — Rule 20 (Form 4 annual return) | Annual (FY) | 30 Jun | activity HAZARDOUS_WASTE |
| BOILER-CERT-RENEWAL | Renew the boiler certificate | Boilers Act, 2025 — Registration and certificate for use | Event based | 30 days before the event date | activity BOILER |

### Gujarat

| Code | Compliance | Law / rule | Frequency | Due | Applies when (factory and…) |
| --- | --- | --- | --- | --- | --- |
| GJ-FACTORY-LICENCE | Renew the factory licence (Gujarat) | Occupational Safety, Health and Working Conditions Code, 2020; Gujarat Occupational Safety, Health and Working Conditions Rules, 2025 — Rules 3–8, 9, 11, 37, 70–79 | Event based | 60 days before the event date | All factories |
| GJ-OSH-ANNUAL-RETURN | File the OSH annual return (Gujarat) | Occupational Safety, Health and Working Conditions Code, 2020; Gujarat Occupational Safety, Health and Working Conditions Rules, 2025 — Rules 3–8, 9, 11, 37, 70–79 | Annual (calendar) | 1 Feb | All factories |
| GJ-HEALTH-CHECKUP | Annual health check-up of workers aged 45 and above (Gujarat) | Occupational Safety, Health and Working Conditions Code, 2020; Gujarat Occupational Safety, Health and Working Conditions Rules, 2025 — Rules 3–8, 9, 11, 37, 70–79 | Annual (calendar) | 30 Apr of the year | All factories |
| GJ-ACCIDENT-NOTICE | Report an accident or dangerous occurrence (Gujarat) | Occupational Safety, Health and Working Conditions Code, 2020; Gujarat Occupational Safety, Health and Working Conditions Rules, 2025 — Rules 3–8, 9, 11, 37, 70–79 | Event based | Same day as the event | All factories |
| GJ-WAGE-REGISTERS | Maintain wage and employee registers and issue wage slips (Gujarat) | Code on Wages, 2019; Code on Wages (Gujarat) Rules, 2021 — Rules 15, 16, 38, 42, 43 | Monthly | 14th of the following month | All factories |
| GJ-SS-ANNUAL-RETURN | Upload the annual return (Gujarat, Form XXXIII) | Code on Social Security, 2020; Code on Social Security (Gujarat) Rules — Forms IV, XXXIII, XXXVI | Annual (calendar) | 1 Feb | All factories |
| GJ-EMPLOYMENT-RETURN | File the employment information return (Gujarat, Form XXXVI) | Code on Social Security, 2020; Code on Social Security (Gujarat) Rules — Forms IV, XXXIII, XXXVI | Annual (calendar) | 31 May | All factories |
| GJ-PT-MONTHLY | Pay professional tax deducted from salaries (Gujarat) | Gujarat State Tax on Professions, Trades, Callings and Employments Act, 1976; Gujarat Professional Tax Rules, 1976 — Section 4 (employer's liability to deduct) | Monthly | 15th of the following month | All factories |
| GJ-LWF-HALF-YEARLY | Pay labour welfare fund contribution (Gujarat) | Gujarat Labour Welfare Fund Act, 1953; Gujarat Labour Welfare Fund Rules, 1962 — Section 7A (contributions) | Half-yearly (Jan–Jun, Jul–Dec) | 31 Jul and 31 Jan | All factories |
| GJ-FIRE-NOC-RENEWAL | Renew the fire safety certificate (Gujarat) | Gujarat Fire Prevention and Life Safety Measures Act, 2013 — Fire NOC and renewal | Event based | 30 days before the event date | All factories |

### Maharashtra

| Code | Compliance | Law / rule | Frequency | Due | Applies when (factory and…) |
| --- | --- | --- | --- | --- | --- |
| MH-FACTORY-LICENCE | Renew the factory licence (Maharashtra) | Occupational Safety, Health and Working Conditions Code, 2020; Maharashtra Factories Rules, 1963 (continued under OSH Code s.143 until the Maharashtra OSH rules are final) — Annual return (Form 27), half-yearly return (Form 28), licence, accident notice | Event based | 60 days before the event date | All factories |
| MH-FACTORY-ANNUAL-RETURN | File the factory annual return (Maharashtra, Form 27) | Occupational Safety, Health and Working Conditions Code, 2020; Maharashtra Factories Rules, 1963 (continued under OSH Code s.143 until the Maharashtra OSH rules are final) — Annual return (Form 27), half-yearly return (Form 28), licence, accident notice | Annual (calendar) | 31 Jan | All factories |
| MH-FACTORY-HALF-YEARLY | File the factory half-yearly return (Maharashtra, Form 28) | Occupational Safety, Health and Working Conditions Code, 2020; Maharashtra Factories Rules, 1963 (continued under OSH Code s.143 until the Maharashtra OSH rules are final) — Annual return (Form 27), half-yearly return (Form 28), licence, accident notice | Annual (calendar) | 31 Jul of the year | All factories |
| MH-HEALTH-CHECKUP | Annual health check-up of workers (Maharashtra) | Occupational Safety, Health and Working Conditions Code, 2020; Maharashtra Factories Rules, 1963 (continued under OSH Code s.143 until the Maharashtra OSH rules are final) — Annual return (Form 27), half-yearly return (Form 28), licence, accident notice | Annual (calendar) | 30 Apr of the year | All factories |
| MH-ACCIDENT-NOTICE | Report an accident or dangerous occurrence (Maharashtra) | Occupational Safety, Health and Working Conditions Code, 2020; Maharashtra Factories Rules, 1963 (continued under OSH Code s.143 until the Maharashtra OSH rules are final) — Annual return (Form 27), half-yearly return (Form 28), licence, accident notice | Event based | Same day as the event | All factories |
| MH-WAGE-REGISTERS | Maintain consolidated registers and issue wage slips (Maharashtra) | Code on Wages, 2019; Code on Wages (Maharashtra) Rules, 2026 — Registers (Forms I, IV, IX); wage slip (Form V) | Monthly | 7th of the following month | All factories |
| MH-SS-ANNUAL-RETURN | Upload the unified annual return (Maharashtra) | Code on Social Security, 2020; Social Security (Maharashtra) Rules, 2026 — Form XI (gratuity nomination); unified annual return | Annual (calendar) | last day Feb | All factories |
| MH-RESKILLING-DEPOSIT | Deposit reskilling fund amount on retrenchment (Maharashtra) | Industrial Relations Code, 2020; Industrial Relations (Maharashtra) Rules, 2026 — Grievance committee; change notice; reskilling fund | Event based | 10 days after the event | All factories |
| MH-PT-MONTHLY | Pay professional tax and file PTRC return (Maharashtra) | Maharashtra State Tax on Professions, Trades, Callings and Employments Act, 1975 — Sections 4–6 (employer registration, deduction, returns) | Monthly | Last day of the period | All factories |
| MH-LWF-HALF-YEARLY | Pay labour welfare fund contribution (Maharashtra) | Maharashtra Labour Welfare Fund Act, 1953 — Section 6BB (contributions) | Half-yearly (Jan–Jun, Jul–Dec) | 15 Jul and 15 Jan | All factories |
| MH-FIRE-FORM-B | Submit the fire safety certificate in Form B (Maharashtra) | Maharashtra Fire Prevention and Life Safety Measures Act, 2006 — Section 3(3) (Form B certificate) | Half-yearly (Jan–Jun, Jul–Dec) | 31 Jul and 31 Jan | All factories |

### Statutory references

| Id | Jurisdiction | Act / rule | Section | Source |
| --- | --- | --- | --- | --- |
| LIB-REF-COW | Central (all states) | Code on Wages, 2019 | Code, generally | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-COW-S17 | Central (all states) | Code on Wages, 2019 | Section 17 (time limit for payment of wages) | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-COW-BONUS | Central (all states) | Code on Wages, 2019 | Chapter IV, sections 26 and 40 (bonus) | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-SS | Central (all states) | Code on Social Security, 2020 | Code, generally | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-SS-EPF | Central (all states) | Code on Social Security, 2020; Employees' Provident Fund Scheme | Chapter III (EPF) | [link](https://www.epfindia.gov.in) |
| LIB-REF-SS-ESI | Central (all states) | Code on Social Security, 2020; ESI (Central) Regulations | Chapter IV (ESI) | [link](https://www.esic.gov.in) |
| LIB-REF-SS-GRAT | Central (all states) | Code on Social Security, 2020 | Chapter V, section 53 (gratuity) | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-SS-CRECHE | Central (all states) | Code on Social Security, 2020 | Section 67 (creche) | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-IR | Central (all states) | Industrial Relations Code, 2020 | Code, generally | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-IR-S3 | Central (all states) | Industrial Relations Code, 2020 | Section 3 (works committee) | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-IR-S4 | Central (all states) | Industrial Relations Code, 2020 | Section 4 (grievance redressal committee) | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-IR-S28 | Central (all states) | Industrial Relations Code, 2020 | Sections 28–30 (standing orders) | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-IR-S40 | Central (all states) | Industrial Relations Code, 2020 | Section 40 (notice of change) | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-IR-S83 | Central (all states) | Industrial Relations Code, 2020 | Section 83 (worker reskilling fund) | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-OSH | Central (all states) | Occupational Safety, Health and Working Conditions Code, 2020 | Code, generally | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-OSH-S3 | Central (all states) | Occupational Safety, Health and Working Conditions Code, 2020 | Section 3 (registration) | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-OSH-S6 | Central (all states) | Occupational Safety, Health and Working Conditions Code, 2020 | Section 6 (duties of employer) | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-OSH-S22 | Central (all states) | Occupational Safety, Health and Working Conditions Code, 2020 | Sections 22–23 (safety committee, safety officers) | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-OSH-S24 | Central (all states) | Occupational Safety, Health and Working Conditions Code, 2020 | Section 24 (welfare facilities) | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-OSH-CL | Central (all states) | Occupational Safety, Health and Working Conditions Code, 2020 | Chapter XI (contract labour) | [link](https://labour.gov.in/labour-codes) |
| LIB-REF-POSH | Central (all states) | Sexual Harassment of Women at Workplace (Prevention, Prohibition and Redressal) Act, 2013 | Sections 4, 21 and 22 | [link](https://wcd.gov.in) |
| LIB-REF-APPR | Central (all states) | Apprentices Act, 1961; Apprenticeship Rules, 1992 | Section 8; rule 7 | [link](https://www.apprenticeshipindia.gov.in) |
| LIB-REF-WATER-AIR | Central (all states) | Water (Prevention and Control of Pollution) Act, 1974; Air (Prevention and Control of Pollution) Act, 1981 | Water Act s.25; Air Act s.21 | [link](https://cpcb.nic.in) |
| LIB-REF-EPA-ES | Central (all states) | Environment (Protection) Act, 1986; Environment (Protection) Rules, 1986 | Rule 14 (Form V environmental statement) | [link](https://cpcb.nic.in) |
| LIB-REF-HW | Central (all states) | Environment (Protection) Act, 1986; Hazardous and Other Wastes (Management and Transboundary Movement) Rules, 2016 | Rule 20 (Form 4 annual return) | [link](https://cpcb.nic.in) |
| LIB-REF-BOILER | Central (all states) | Boilers Act, 2025 | Registration and certificate for use | [link](https://dpiit.gov.in) |
| LIB-REF-GJ-OSH | Gujarat | Occupational Safety, Health and Working Conditions Code, 2020; Gujarat Occupational Safety, Health and Working Conditions Rules, 2025 | Rules 3–8, 9, 11, 37, 70–79 | [link](https://employmentlaw.lkslaw.com/gujarat-osh-rules) |
| LIB-REF-GJ-COW | Gujarat | Code on Wages, 2019; Code on Wages (Gujarat) Rules, 2021 | Rules 15, 16, 38, 42, 43 | [link](https://employmentlaw.lkslaw.com/gujarat-wages-rules) |
| LIB-REF-GJ-SS | Gujarat | Code on Social Security, 2020; Code on Social Security (Gujarat) Rules | Forms IV, XXXIII, XXXVI | [link](https://employmentlaw.lkslaw.com/gujarat-ss-rules) |
| LIB-REF-GJ-PT | Gujarat | Gujarat State Tax on Professions, Trades, Callings and Employments Act, 1976; Gujarat Professional Tax Rules, 1976 | Section 4 (employer's liability to deduct) | [link](https://commercialtax.gujarat.gov.in) |
| LIB-REF-GJ-LWF | Gujarat | Gujarat Labour Welfare Fund Act, 1953; Gujarat Labour Welfare Fund Rules, 1962 | Section 7A (contributions) | [link](https://glwb.gujarat.gov.in) |
| LIB-REF-GJ-FIRE | Gujarat | Gujarat Fire Prevention and Life Safety Measures Act, 2013 | Fire NOC and renewal | [link](https://gujfiresafetycop.in) |
| LIB-REF-MH-COW | Maharashtra | Code on Wages, 2019; Code on Wages (Maharashtra) Rules, 2026 | Registers (Forms I, IV, IX); wage slip (Form V) | [link](https://elplaw.in/wp-content/uploads/2026/12/Maharashtra-Notifies-Labour-Code-Rules-2026-Key-Compliance-Updates-for-Employers.pdf) |
| LIB-REF-MH-SS | Maharashtra | Code on Social Security, 2020; Social Security (Maharashtra) Rules, 2026 | Form XI (gratuity nomination); unified annual return | [link](https://www.scconline.com/blog/post/2026/12/03/social-security-maharashtra-rules-2026-notified/) |
| LIB-REF-MH-IR | Maharashtra | Industrial Relations Code, 2020; Industrial Relations (Maharashtra) Rules, 2026 | Grievance committee; change notice; reskilling fund | [link](https://elplaw.in/wp-content/uploads/2026/12/Maharashtra-Notifies-Labour-Code-Rules-2026-Key-Compliance-Updates-for-Employers.pdf) |
| LIB-REF-MH-FACT | Maharashtra | Occupational Safety, Health and Working Conditions Code, 2020; Maharashtra Factories Rules, 1963 (continued under OSH Code s.143 until the Maharashtra OSH rules are final) | Annual return (Form 27), half-yearly return (Form 28), licence, accident notice | [link](https://simpliance.in/India/LEI/govt_notification/Maharashtra/draft-notification-of-the-maharashtra-occupational-safety-health-and-working-conditions-factories-and-other-ports-rules-2026-9344) |
| LIB-REF-MH-PT | Maharashtra | Maharashtra State Tax on Professions, Trades, Callings and Employments Act, 1975 | Sections 4–6 (employer registration, deduction, returns) | [link](https://mahagst.gov.in) |
| LIB-REF-MH-LWF | Maharashtra | Maharashtra Labour Welfare Fund Act, 1953 | Section 6BB (contributions) | [link](https://public.mahakamgar.maharashtra.gov.in) |
| LIB-REF-MH-FIRE | Maharashtra | Maharashtra Fire Prevention and Life Safety Measures Act, 2006 | Section 3(3) (Form B certificate) | [link](https://mahafireservice.gov.in) |

