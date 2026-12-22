package com.complydesk.app.domain

/**
 * Domain models used by the UI. They mirror the Firestore documents described
 * in docs/DATABASE_SCHEMA.md. Status and role codes are fixed by the backend;
 * their labels and colours come from admin-managed lookups.
 */
enum class CompanyRole(val label: String) {
    COMPANY_ADMIN("Company Admin"),
    COMPLIANCE_MANAGER("Compliance Manager"),
    MAKER("Maker"),
    CHECKER("Checker"),
    APPROVER("Approver"),
    AUDITOR("Auditor");

    companion object {
        fun parse(code: String?): CompanyRole? = entries.firstOrNull { it.name == code }
        fun parseAll(codes: Collection<String>): Set<CompanyRole> = codes.mapNotNull(::parse).toSet()
    }
}

enum class ObligationStatus(val defaultLabel: String) {
    PENDING("Pending"),
    DUE("Due"),
    IN_PROGRESS("In progress"),
    SUBMITTED("Submitted"),
    UNDER_REVIEW("Under review"),
    RETURNED("Returned"),
    APPROVED("Approved"),
    OVERDUE("Overdue"),
    COMPLETED("Completed"),
    REJECTED("Rejected"),
    CANCELLED("Cancelled");

    val isFinal: Boolean get() = this in FINAL
    val isPreSubmission: Boolean get() = this in PRE_SUBMISSION
    val isClosed: Boolean get() = this == APPROVED || this == COMPLETED

    companion object {
        val FINAL = setOf(APPROVED, COMPLETED, REJECTED, CANCELLED)
        val PRE_SUBMISSION = setOf(PENDING, DUE, OVERDUE, IN_PROGRESS, RETURNED)
        fun parse(code: String?): ObligationStatus = entries.firstOrNull { it.name == code } ?: PENDING
    }
}

enum class WorkflowAction(val label: String, val needsRemarks: Boolean) {
    START("Start", false),
    SAVE_DRAFT("Save draft", false),
    SUBMIT("Submit", false),
    VERIFY("Verify", false),
    RETURN("Return for correction", true),
    APPROVE("Approve", false),
    REJECT("Reject", true),
    CANCEL("Cancel compliance", true),
    REOPEN("Reopen", true),
}

data class Requirements(
    val makerRequired: Boolean = true,
    val checkerRequired: Boolean = true,
    val approverRequired: Boolean = true,
    val evidenceRequired: Boolean = false,
)

data class Draft(
    val completedOn: String? = null,
    val referenceNumber: String = "",
    val details: String = "",
)

data class Obligation(
    val id: String,
    val companyId: String,
    val definitionId: String,
    val code: String,
    val title: String,
    val complianceType: String,
    val criticality: String,
    val frequency: String,
    val department: String?,
    val legalReference: String,
    val establishmentId: String?,
    val establishmentName: String?,
    val periodKey: String,
    val periodStart: String?,
    val periodEnd: String?,
    val eventDate: String?,
    val eventReference: String?,
    val dueDate: String,
    val dueWindowStart: String?,
    val requirements: Requirements,
    val evidenceTypes: List<String>,
    val reminderOffsets: List<Int>,
    val status: ObligationStatus,
    val overdue: Boolean,
    val makerId: String?,
    val makerName: String?,
    val checkerId: String?,
    val checkerName: String?,
    val approverId: String?,
    val approverName: String?,
    val submittedBy: String?,
    val verifiedBy: String?,
    val submissionVersion: Int,
    val evidenceCount: Int,
    val locked: Boolean,
    val draft: Draft?,
    val lastRemarks: String?,
    val updatedAtMillis: Long,
)

data class Establishment(
    val id: String,
    val name: String,
    val code: String,
    val city: String,
    val state: String,
    val active: Boolean,
)

data class Member(
    val uid: String,
    val displayName: String,
    val email: String,
    val roles: Set<CompanyRole>,
    val establishmentIds: List<String>,
    val active: Boolean,
) {
    val label: String get() = displayName.ifBlank { email }
}

data class Membership(
    val companyId: String,
    val companyName: String,
    val roles: Set<CompanyRole>,
    val active: Boolean,
)

data class UserProfile(
    val uid: String,
    val email: String,
    val displayName: String,
    val superAdmin: Boolean,
    val active: Boolean,
    val memberships: List<Membership>,
)

data class Evidence(
    val id: String,
    val fileName: String,
    val contentType: String,
    val sizeBytes: Long,
    val evidenceType: String,
    val description: String,
    val storagePath: String,
    val status: String,
    val version: Int,
    val submissionVersion: Int?,
    val uploaderName: String,
    val uploadedAtMillis: Long?,
)

data class HistoryEntry(
    val id: String,
    val action: String,
    val fromStatus: String?,
    val toStatus: String?,
    val remarks: String?,
    val actorName: String,
    val roleUsed: String?,
    val atMillis: Long,
)

data class Submission(
    val version: Int,
    val draft: Draft,
    val evidenceIds: List<String>,
    val submittedByName: String,
    val submittedAtMillis: Long?,
    val outcome: String,
    val reviewSummary: List<String>,
)

data class AppNotification(
    val id: String,
    val type: String,
    val title: String,
    val body: String,
    val companyId: String?,
    val obligationId: String?,
    val read: Boolean,
    val createdAtMillis: Long,
)

data class LookupItem(
    val list: String,
    val code: String,
    val label: String,
    val color: String?,
    val rank: Int?,
    val extensions: List<String>,
    val mimeTypes: List<String>,
    val active: Boolean,
)

data class EventDefinition(
    val id: String,
    val code: String,
    val title: String,
    val scope: String,
)
