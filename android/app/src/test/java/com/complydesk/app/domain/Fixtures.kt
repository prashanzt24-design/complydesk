package com.complydesk.app.domain

fun obligation(
    status: ObligationStatus = ObligationStatus.DUE,
    makerId: String? = "maker",
    checkerId: String? = "checker",
    approverId: String? = "approver",
    submittedBy: String? = null,
    verifiedBy: String? = null,
    requirements: Requirements = Requirements(makerRequired = true, checkerRequired = true, approverRequired = true, evidenceRequired = false),
    evidenceCount: Int = 0,
    locked: Boolean = false,
    dueDate: String = "2026-12-20",
    overdue: Boolean = false,
    criticality: String = "HIGH",
    establishmentId: String? = "E1",
    id: String = "D1__E1__2026-11",
    title: String = "PF monthly return",
    reminderOffsets: List<Int> = emptyList(),
) = Obligation(
    id = id, companyId = "C1", definitionId = "D1", code = "PF-ECR", title = title, complianceType = "RETURN",
    criticality = criticality, frequency = "MONTHLY", department = null, legalReference = "EPF Act s.6",
    establishmentId = establishmentId, establishmentName = establishmentId?.let { "Plant $it" }, periodKey = "2026-11",
    periodStart = "2026-11-01", periodEnd = "2026-11-30", eventDate = null, eventReference = null, dueDate = dueDate,
    dueWindowStart = "2026-12-05", requirements = requirements, evidenceTypes = emptyList(), reminderOffsets = reminderOffsets,
    status = status, overdue = overdue, makerId = makerId, makerName = "M", checkerId = checkerId, checkerName = "C",
    approverId = approverId, approverName = "A", submittedBy = submittedBy, verifiedBy = verifiedBy, submissionVersion = 0,
    evidenceCount = evidenceCount, locked = locked, draft = null, lastRemarks = null, updatedAtMillis = 0,
)

val MAKER = Actor("maker", setOf(CompanyRole.MAKER))
val CHECKER = Actor("checker", setOf(CompanyRole.CHECKER))
val APPROVER = Actor("approver", setOf(CompanyRole.APPROVER))
val ADMIN = Actor("admin", setOf(CompanyRole.COMPANY_ADMIN))
val MANAGER = Actor("manager", setOf(CompanyRole.COMPLIANCE_MANAGER))
