package com.complydesk.app.data.remote

import com.complydesk.app.domain.Draft
import com.google.firebase.functions.FirebaseFunctions
import kotlinx.coroutines.tasks.await

/**
 * Typed wrappers for the backend callables (backend/functions/src/api). All
 * writes the app makes, except marking a notification read, go through here.
 */
class FunctionsApi(private val functions: FirebaseFunctions) {

    private suspend fun call(name: String, data: Map<String, Any?>): Map<*, *> {
        val payload = data.filterValues { it != null }
        val result = functions.getHttpsCallable(name).call(payload).await()
        return result.getData() as? Map<*, *> ?: emptyMap<String, Any?>()
    }

    data class TransitionResult(val status: String, val replayed: Boolean)

    suspend fun transitionObligation(
        companyId: String,
        obligationId: String,
        action: String,
        clientRequestId: String,
        expectedStatus: String?,
        remarks: String?,
        draft: Draft?,
    ): TransitionResult {
        val r = call(
            "transitionObligation",
            mapOf(
                "companyId" to companyId,
                "obligationId" to obligationId,
                "action" to action,
                "clientRequestId" to clientRequestId,
                "expectedStatus" to expectedStatus,
                "remarks" to remarks?.takeIf { it.isNotBlank() },
                "draft" to draft?.let {
                    mapOf("completedOn" to it.completedOn, "referenceNumber" to it.referenceNumber, "details" to it.details)
                },
            ),
        )
        return TransitionResult(r["status"] as? String ?: "", r["replayed"] as? Boolean ?: false)
    }

    data class UploadSlot(val evidenceId: String, val storagePath: String)

    suspend fun beginEvidenceUpload(
        companyId: String,
        obligationId: String,
        fileName: String,
        contentType: String,
        sizeBytes: Long,
        description: String?,
        replacesEvidenceId: String?,
    ): UploadSlot {
        val r = call(
            "beginEvidenceUpload",
            mapOf(
                "companyId" to companyId,
                "obligationId" to obligationId,
                "fileName" to fileName,
                "contentType" to contentType,
                "sizeBytes" to sizeBytes,
                "description" to description?.takeIf { it.isNotBlank() },
                "replacesEvidenceId" to replacesEvidenceId,
            ),
        )
        return UploadSlot(r["evidenceId"] as String, r["storagePath"] as String)
    }

    suspend fun completeEvidenceUpload(companyId: String, obligationId: String, evidenceId: String) {
        call("completeEvidenceUpload", mapOf("companyId" to companyId, "obligationId" to obligationId, "evidenceId" to evidenceId))
    }

    suspend fun withdrawEvidence(companyId: String, obligationId: String, evidenceId: String, reason: String) {
        call("withdrawEvidence", mapOf("companyId" to companyId, "obligationId" to obligationId, "evidenceId" to evidenceId, "reason" to reason))
    }

    data class AssignResult(val obligationId: String, val ok: Boolean, val error: String?)

    suspend fun assignObligation(companyId: String, obligationIds: List<String>, makerId: String?, checkerId: String?, approverId: String?): List<AssignResult> {
        val r = call(
            "assignObligation",
            mapOf("companyId" to companyId, "obligationIds" to obligationIds, "makerId" to makerId, "checkerId" to checkerId, "approverId" to approverId),
        )
        return (r["results"] as? List<*>)?.mapNotNull { it as? Map<*, *> }?.map {
            AssignResult(it["obligationId"] as? String ?: "", it["ok"] as? Boolean ?: false, it["error"] as? String)
        } ?: emptyList()
    }

    suspend fun createEventObligation(
        companyId: String,
        definitionId: String,
        establishmentId: String?,
        eventDate: String,
        eventReference: String,
        eventDescription: String?,
    ) {
        call(
            "createEventObligation",
            mapOf(
                "companyId" to companyId,
                "definitionId" to definitionId,
                "establishmentId" to establishmentId,
                "eventDate" to eventDate,
                "eventReference" to eventReference,
                "eventDescription" to eventDescription?.takeIf { it.isNotBlank() },
            ),
        )
    }

    suspend fun updateMyProfile(displayName: String) {
        call("updateMyProfile", mapOf("displayName" to displayName))
    }

    /** Registers this device's Cloud Messaging token for the signed-in user. */
    suspend fun registerDevice(token: String, appVersion: String) {
        call("registerDevice", mapOf("token" to token, "platform" to "ANDROID", "appVersion" to appVersion))
    }
}
