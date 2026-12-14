package com.complydesk.app.data.remote

import com.complydesk.app.data.local.EstablishmentEntity
import com.complydesk.app.data.local.EventDefinitionEntity
import com.complydesk.app.data.local.EvidenceEntity
import com.complydesk.app.data.local.HistoryEntity
import com.complydesk.app.data.local.LookupEntity
import com.complydesk.app.data.local.MemberEntity
import com.complydesk.app.data.local.NotificationEntity
import com.complydesk.app.data.local.ObligationEntity
import com.complydesk.app.data.local.SubmissionEntity
import com.complydesk.app.domain.CompanyRole
import com.complydesk.app.domain.Membership
import com.complydesk.app.domain.UserProfile
import com.google.firebase.Timestamp
import com.google.firebase.firestore.DocumentSnapshot

/**
 * Hand-written mappers from Firestore documents to Room entities. They are
 * tolerant of missing fields so an older or partially written document never
 * crashes the app.
 */
internal object FirestoreMappers {

    private fun Any?.str(): String? = this as? String
    private fun Any?.int(): Int? = (this as? Number)?.toInt()
    private fun Any?.long(): Long? = (this as? Number)?.toLong()
    private fun Any?.bool(): Boolean? = this as? Boolean
    private fun Any?.strings(): List<String> = (this as? List<*>)?.mapNotNull { it?.toString() } ?: emptyList()

    @Suppress("UNCHECKED_CAST")
    private fun Any?.map(): Map<String, Any?> = (this as? Map<String, Any?>) ?: emptyMap()
    private fun Any?.millis(): Long? = when (this) {
        is Timestamp -> toDate().time
        is java.util.Date -> time
        is Number -> toLong()
        else -> null
    }

    fun obligation(companyId: String, d: DocumentSnapshot): ObligationEntity {
        val period = d.get("period").map()
        val req = d.get("requirements").map()
        val draft = d.get("draft") as? Map<*, *>
        val reminder = d.get("reminderRule").map()
        return ObligationEntity(
            companyId = companyId,
            id = d.id,
            definitionId = d.getString("definitionId").orEmpty(),
            code = d.getString("code").orEmpty(),
            title = d.getString("title") ?: "Compliance",
            complianceType = d.getString("complianceType").orEmpty(),
            criticality = d.getString("criticality").orEmpty(),
            frequency = d.getString("frequency").orEmpty(),
            department = d.getString("department"),
            legalReference = d.getString("legalReference").orEmpty(),
            establishmentId = d.getString("establishmentId"),
            establishmentName = d.getString("establishmentName"),
            periodKey = d.getString("periodKey") ?: period["key"].str().orEmpty(),
            periodStart = period["start"].str(),
            periodEnd = period["end"].str(),
            eventDate = d.getString("eventDate"),
            eventReference = d.getString("eventReference"),
            dueDate = d.getString("dueDate").orEmpty(),
            dueWindowStart = d.getString("dueWindowStart"),
            makerRequired = req["makerRequired"].bool() ?: true,
            checkerRequired = req["checkerRequired"].bool() ?: true,
            approverRequired = req["approverRequired"].bool() ?: true,
            evidenceRequired = req["evidenceRequired"].bool() ?: false,
            evidenceTypes = d.get("evidenceTypes").strings(),
            reminderOffsets = (reminder["offsetsDays"] as? List<*>)?.mapNotNull { (it as? Number)?.toInt()?.toString() } ?: emptyList(),
            status = d.getString("status") ?: "PENDING",
            overdue = d.getBoolean("overdue") ?: false,
            makerId = d.getString("makerId"),
            makerName = d.getString("makerName"),
            checkerId = d.getString("checkerId"),
            checkerName = d.getString("checkerName"),
            approverId = d.getString("approverId"),
            approverName = d.getString("approverName"),
            submittedBy = d.getString("submittedBy"),
            verifiedBy = d.getString("verifiedBy"),
            submissionVersion = d.get("submissionVersion").int() ?: 0,
            evidenceCount = d.get("evidenceCount").int() ?: 0,
            locked = d.getBoolean("locked") ?: false,
            hasDraft = draft != null,
            draftCompletedOn = draft?.get("completedOn").str(),
            draftReference = draft?.get("referenceNumber").str().orEmpty(),
            draftDetails = draft?.get("details").str().orEmpty(),
            lastRemarks = d.getString("lastRemarks"),
            updatedAtMillis = d.get("updatedAt").millis() ?: 0L,
        )
    }

    fun establishment(companyId: String, d: DocumentSnapshot) = EstablishmentEntity(
        companyId = companyId,
        id = d.id,
        name = d.getString("name") ?: d.id,
        code = d.getString("code").orEmpty(),
        city = d.getString("city").orEmpty(),
        state = d.getString("state").orEmpty(),
        active = d.getString("status") != "INACTIVE",
    )

    fun member(companyId: String, d: DocumentSnapshot) = MemberEntity(
        companyId = companyId,
        uid = d.id,
        displayName = d.getString("displayName").orEmpty(),
        email = d.getString("email").orEmpty(),
        roles = d.get("roles").strings(),
        establishmentIds = d.get("establishmentIds").strings(),
        active = d.getBoolean("active") ?: false,
    )

    fun eventDefinition(companyId: String, d: DocumentSnapshot) = EventDefinitionEntity(
        companyId = companyId,
        id = d.id,
        code = d.getString("code").orEmpty(),
        title = d.getString("title") ?: d.id,
        scope = d.getString("scope") ?: (d.get("current").map()["scope"].str() ?: "ESTABLISHMENT"),
    )

    /** config/lookups holds one array per list. */
    fun lookups(d: DocumentSnapshot): List<LookupEntity> {
        val out = mutableListOf<LookupEntity>()
        d.data.orEmpty().forEach { (list, value) ->
            (value as? List<*>)?.forEachIndexed { i, raw ->
                val m = raw.map()
                val code = m["code"].str() ?: return@forEachIndexed
                out += LookupEntity(
                    list = list,
                    code = code,
                    label = m["label"].str() ?: code,
                    color = m["color"].str(),
                    rank = m["rank"].int(),
                    extensions = m["extensions"].strings(),
                    mimeTypes = m["mimeTypes"].strings(),
                    active = m["active"].bool() ?: true,
                    position = i,
                )
            }
        }
        return out
    }

    fun evidence(companyId: String, obligationId: String, d: DocumentSnapshot) = EvidenceEntity(
        companyId = companyId,
        obligationId = obligationId,
        id = d.id,
        fileName = d.getString("fileName").orEmpty(),
        contentType = d.getString("contentType").orEmpty(),
        sizeBytes = d.get("sizeBytes").long() ?: 0L,
        evidenceType = d.getString("evidenceType").orEmpty(),
        description = d.getString("description").orEmpty(),
        storagePath = d.getString("storagePath").orEmpty(),
        status = d.getString("status").orEmpty(),
        version = d.get("version").int() ?: 1,
        submissionVersion = d.get("submissionVersion").int(),
        uploaderName = d.getString("uploaderName").orEmpty(),
        uploadedAtMillis = (d.get("uploadedAt") ?: d.get("createdAt")).millis(),
    )

    fun history(companyId: String, obligationId: String, d: DocumentSnapshot) = HistoryEntity(
        companyId = companyId,
        obligationId = obligationId,
        id = d.id,
        action = d.getString("action").orEmpty(),
        fromStatus = d.getString("fromStatus"),
        toStatus = d.getString("toStatus"),
        remarks = d.getString("remarks"),
        actorName = d.getString("actorName") ?: d.getString("actorEmail").orEmpty(),
        roleUsed = d.getString("roleUsed"),
        atMillis = d.get("at").millis() ?: 0L,
    )

    fun submission(companyId: String, obligationId: String, d: DocumentSnapshot): SubmissionEntity {
        val draft = d.get("draft").map()
        val reviews = d.get("reviews").map()
        val summary = listOf("verify" to "Verified", "return" to "Returned", "approve" to "Approved", "reject" to "Rejected")
            .mapNotNull { (key, label) ->
                val r = reviews[key].map().takeIf { it.isNotEmpty() } ?: return@mapNotNull null
                val by = r["byName"].str().orEmpty()
                val remarks = r["remarks"].str()
                listOfNotNull("$label by $by", remarks?.takeIf { it.isNotBlank() }?.let { "“$it”" }).joinToString(": ")
            }
        return SubmissionEntity(
            companyId = companyId,
            obligationId = obligationId,
            version = d.get("version").int() ?: d.id.toIntOrNull() ?: 0,
            completedOn = draft["completedOn"].str(),
            referenceNumber = draft["referenceNumber"].str().orEmpty(),
            details = draft["details"].str().orEmpty(),
            evidenceIds = d.get("evidenceIds").strings(),
            submittedByName = d.getString("submittedByName").orEmpty(),
            submittedAtMillis = d.get("submittedAt").millis(),
            outcome = d.getString("outcome").orEmpty(),
            reviewSummary = summary,
        )
    }

    fun notification(uid: String, d: DocumentSnapshot) = NotificationEntity(
        uid = uid,
        id = d.id,
        type = d.getString("type") ?: "SYSTEM",
        title = d.getString("title").orEmpty(),
        body = d.getString("body").orEmpty(),
        companyId = d.getString("companyId"),
        obligationId = d.getString("obligationId"),
        read = d.getBoolean("read") ?: false,
        createdAtMillis = d.get("createdAt").millis() ?: System.currentTimeMillis(),
        posted = false,
    )

    fun user(d: DocumentSnapshot): UserProfile {
        val memberships = d.get("memberships").map().map { (companyId, raw) ->
            val m = raw.map()
            Membership(
                companyId = companyId,
                companyName = m["companyName"].str() ?: companyId,
                roles = CompanyRole.parseAll(m["roles"].strings()),
                active = m["active"].bool() ?: false,
            )
        }.sortedBy { it.companyName.lowercase() }
        return UserProfile(
            uid = d.id,
            email = d.getString("email").orEmpty(),
            displayName = d.getString("displayName").orEmpty(),
            superAdmin = d.getBoolean("superAdmin") ?: false,
            active = d.getBoolean("active") ?: true,
            memberships = memberships,
        )
    }
}
