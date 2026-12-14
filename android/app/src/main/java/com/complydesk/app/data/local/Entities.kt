package com.complydesk.app.data.local

import androidx.room.Entity
import androidx.room.Index
import androidx.room.TypeConverter
import com.complydesk.app.domain.AppNotification
import com.complydesk.app.domain.CompanyRole
import com.complydesk.app.domain.Draft
import com.complydesk.app.domain.Establishment
import com.complydesk.app.domain.EventDefinition
import com.complydesk.app.domain.Evidence
import com.complydesk.app.domain.HistoryEntry
import com.complydesk.app.domain.LookupItem
import com.complydesk.app.domain.Member
import com.complydesk.app.domain.Obligation
import com.complydesk.app.domain.ObligationStatus
import com.complydesk.app.domain.Requirements
import com.complydesk.app.domain.Submission

/** Lists are stored as unit-separator joined text; they hold codes and ids, never free text with that character. */
class Converters {
    @TypeConverter
    fun fromList(v: List<String>?): String = v.orEmpty().joinToString(SEP)

    @TypeConverter
    fun toList(v: String?): List<String> = if (v.isNullOrEmpty()) emptyList() else v.split(SEP)

    companion object {
        const val SEP = "\u001F"
    }
}

@Entity(
    tableName = "obligations",
    primaryKeys = ["companyId", "id"],
    indices = [Index("companyId", "dueDate"), Index("companyId", "status")],
)
data class ObligationEntity(
    val companyId: String,
    val id: String,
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
    val makerRequired: Boolean,
    val checkerRequired: Boolean,
    val approverRequired: Boolean,
    val evidenceRequired: Boolean,
    val evidenceTypes: List<String>,
    val reminderOffsets: List<String>,
    val status: String,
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
    val hasDraft: Boolean,
    val draftCompletedOn: String?,
    val draftReference: String,
    val draftDetails: String,
    val lastRemarks: String?,
    val updatedAtMillis: Long,
) {
    fun toDomain() = Obligation(
        id = id, companyId = companyId, definitionId = definitionId, code = code, title = title,
        complianceType = complianceType, criticality = criticality, frequency = frequency, department = department,
        legalReference = legalReference, establishmentId = establishmentId, establishmentName = establishmentName,
        periodKey = periodKey, periodStart = periodStart, periodEnd = periodEnd, eventDate = eventDate,
        eventReference = eventReference, dueDate = dueDate, dueWindowStart = dueWindowStart,
        requirements = Requirements(makerRequired, checkerRequired, approverRequired, evidenceRequired),
        evidenceTypes = evidenceTypes, reminderOffsets = reminderOffsets.mapNotNull { it.toIntOrNull() },
        status = ObligationStatus.parse(status), overdue = overdue, makerId = makerId, makerName = makerName,
        checkerId = checkerId, checkerName = checkerName, approverId = approverId, approverName = approverName,
        submittedBy = submittedBy, verifiedBy = verifiedBy, submissionVersion = submissionVersion,
        evidenceCount = evidenceCount, locked = locked,
        draft = if (hasDraft) Draft(draftCompletedOn, draftReference, draftDetails) else null,
        lastRemarks = lastRemarks, updatedAtMillis = updatedAtMillis,
    )
}

@Entity(tableName = "establishments", primaryKeys = ["companyId", "id"])
data class EstablishmentEntity(
    val companyId: String,
    val id: String,
    val name: String,
    val code: String,
    val city: String,
    val state: String,
    val active: Boolean,
) {
    fun toDomain() = Establishment(id, name, code, city, state, active)
}

@Entity(tableName = "members", primaryKeys = ["companyId", "uid"])
data class MemberEntity(
    val companyId: String,
    val uid: String,
    val displayName: String,
    val email: String,
    val roles: List<String>,
    val establishmentIds: List<String>,
    val active: Boolean,
) {
    fun toDomain() = Member(uid, displayName, email, CompanyRole.parseAll(roles), establishmentIds, active)
}

@Entity(tableName = "lookups", primaryKeys = ["list", "code"])
data class LookupEntity(
    val list: String,
    val code: String,
    val label: String,
    val color: String?,
    val rank: Int?,
    val extensions: List<String>,
    val mimeTypes: List<String>,
    val active: Boolean,
    val position: Int,
) {
    fun toDomain() = LookupItem(list, code, label, color, rank, extensions, mimeTypes, active)
}

@Entity(tableName = "event_definitions", primaryKeys = ["companyId", "id"])
data class EventDefinitionEntity(
    val companyId: String,
    val id: String,
    val code: String,
    val title: String,
    val scope: String,
) {
    fun toDomain() = EventDefinition(id, code, title, scope)
}

@Entity(tableName = "evidence", primaryKeys = ["companyId", "obligationId", "id"])
data class EvidenceEntity(
    val companyId: String,
    val obligationId: String,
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
) {
    fun toDomain() = Evidence(id, fileName, contentType, sizeBytes, evidenceType, description, storagePath, status, version, submissionVersion, uploaderName, uploadedAtMillis)
}

@Entity(tableName = "history", primaryKeys = ["companyId", "obligationId", "id"])
data class HistoryEntity(
    val companyId: String,
    val obligationId: String,
    val id: String,
    val action: String,
    val fromStatus: String?,
    val toStatus: String?,
    val remarks: String?,
    val actorName: String,
    val roleUsed: String?,
    val atMillis: Long,
) {
    fun toDomain() = HistoryEntry(id, action, fromStatus, toStatus, remarks, actorName, roleUsed, atMillis)
}

@Entity(tableName = "submissions", primaryKeys = ["companyId", "obligationId", "version"])
data class SubmissionEntity(
    val companyId: String,
    val obligationId: String,
    val version: Int,
    val completedOn: String?,
    val referenceNumber: String,
    val details: String,
    val evidenceIds: List<String>,
    val submittedByName: String,
    val submittedAtMillis: Long?,
    val outcome: String,
    val reviewSummary: List<String>,
) {
    fun toDomain() = Submission(version, Draft(completedOn, referenceNumber, details), evidenceIds, submittedByName, submittedAtMillis, outcome, reviewSummary)
}

@Entity(tableName = "notifications", primaryKeys = ["uid", "id"])
data class NotificationEntity(
    val uid: String,
    val id: String,
    val type: String,
    val title: String,
    val body: String,
    val companyId: String?,
    val obligationId: String?,
    val read: Boolean,
    val createdAtMillis: Long,
    /** Whether a system notification was already shown for this entry on this device. */
    val posted: Boolean,
) {
    fun toDomain() = AppNotification(id, type, title, body, companyId, obligationId, read, createdAtMillis)
}

/** A Maker's work-in-progress completion details, kept on the device until sent. */
@Entity(tableName = "drafts", primaryKeys = ["companyId", "obligationId"])
data class DraftEntity(
    val companyId: String,
    val obligationId: String,
    val completedOn: String?,
    val referenceNumber: String,
    val details: String,
    val updatedAtMillis: Long,
)

/**
 * A change made on the device that must reach the server. Processed in
 * creation order by SyncWorker. The id doubles as the backend clientRequestId,
 * so a retry after a lost response can never act twice.
 */
@Entity(tableName = "pending_operations", indices = [Index("companyId", "obligationId")])
data class PendingOperationEntity(
    @androidx.room.PrimaryKey val id: String,
    val uid: String,
    val companyId: String,
    val obligationId: String,
    val obligationTitle: String,
    val type: String,
    val action: String?,
    val expectedStatus: String?,
    val remarks: String?,
    val hasDraft: Boolean,
    val draftCompletedOn: String?,
    val draftReference: String,
    val draftDetails: String,
    val localFilePath: String?,
    val fileName: String?,
    val contentType: String?,
    val sizeBytes: Long?,
    val description: String?,
    val replacesEvidenceId: String?,
    val evidenceId: String?,
    val storagePath: String?,
    val stage: String,
    val state: String,
    val attempts: Int,
    val lastError: String?,
    val createdAtMillis: Long,
) {
    companion object {
        const val TYPE_TRANSITION = "TRANSITION"
        const val TYPE_UPLOAD = "UPLOAD_EVIDENCE"
        const val TYPE_WITHDRAW = "WITHDRAW_EVIDENCE"

        const val STAGE_NEW = "NEW"
        const val STAGE_BEGUN = "BEGUN"
        const val STAGE_UPLOADED = "UPLOADED"

        const val STATE_QUEUED = "QUEUED"
        const val STATE_FAILED = "FAILED"
    }
}

@Entity(tableName = "sent_reminders", primaryKeys = ["key"])
data class SentReminderEntity(val key: String, val sentAtMillis: Long)
