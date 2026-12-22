package com.complydesk.app.sync

import android.net.Uri
import com.complydesk.app.core.Errors
import com.complydesk.app.core.FirebaseProvider
import com.complydesk.app.data.local.AppDatabase
import com.complydesk.app.data.local.PendingOperationEntity
import com.complydesk.app.data.local.PendingOperationEntity.Companion.STAGE_BEGUN
import com.complydesk.app.data.local.PendingOperationEntity.Companion.STAGE_NEW
import com.complydesk.app.data.local.PendingOperationEntity.Companion.STAGE_UPLOADED
import com.complydesk.app.data.local.PendingOperationEntity.Companion.STATE_FAILED
import com.complydesk.app.data.local.PendingOperationEntity.Companion.TYPE_TRANSITION
import com.complydesk.app.data.local.PendingOperationEntity.Companion.TYPE_UPLOAD
import com.complydesk.app.data.local.PendingOperationEntity.Companion.TYPE_WITHDRAW
import com.complydesk.app.data.remote.FunctionsApi
import com.complydesk.app.domain.Draft
import com.google.firebase.storage.StorageMetadata
import kotlinx.coroutines.tasks.await
import java.io.File

/**
 * Sends queued operations to the server, oldest first.
 *
 * - Each transition carries its operation id as `clientRequestId`, so a retry
 *   after a lost response is answered from the server's record, not repeated.
 * - Evidence uploads resume from the last completed step (begin, upload, complete).
 * - A refused operation (validation, permission, conflict) is marked FAILED with
 *   the server's reason and blocks later operations on the same obligation
 *   until the user retries or discards it. Nothing is overwritten on the server:
 *   a stale `expectedStatus` is refused as a conflict.
 */
class SyncProcessor(
    private val db: AppDatabase,
    private val firebase: FirebaseProvider,
    private val api: FunctionsApi,
    private val notifier: Notifier,
) {
    enum class Outcome { DONE, RETRY }

    suspend fun run(): Outcome {
        // Signed out: nothing can be sent until a user signs in again.
        val uid = firebase.auth.currentUser?.uid ?: return Outcome.DONE
        var needRetry = false
        val blocked = mutableSetOf<String>()
        for (op in db.pending().all().filter { it.uid == uid }) {
            val key = op.companyId + "/" + op.obligationId
            if (op.state == STATE_FAILED) {
                blocked += key
                continue
            }
            if (key in blocked) continue
            val result = runCatching { execute(op) }
            result.exceptionOrNull()?.let { t ->
                val err = Errors.classify(t)
                android.util.Log.w(TAG, "Operation ${op.type}/${op.action} failed (retryable=${err.retryable})", t)
                // Re-read: an upload may have advanced its stage before failing.
                val current = db.pending().byId(op.id) ?: return@let
                if (err.retryable) {
                    db.pending().update(current.copy(attempts = current.attempts + 1, lastError = err.message))
                    needRetry = true
                    blocked += key
                } else {
                    db.pending().update(current.copy(state = STATE_FAILED, attempts = current.attempts + 1, lastError = err.message))
                    notifier.syncFailed(op, err.message)
                    blocked += key
                }
            }
        }
        return if (needRetry) Outcome.RETRY else Outcome.DONE
    }

    private companion object {
        const val TAG = "ComplyDeskSync"
    }

    private suspend fun execute(op: PendingOperationEntity) {
        when (op.type) {
            TYPE_TRANSITION -> {
                api.transitionObligation(
                    companyId = op.companyId,
                    obligationId = op.obligationId,
                    action = op.action!!,
                    clientRequestId = op.id,
                    expectedStatus = op.expectedStatus,
                    remarks = op.remarks,
                    draft = if (op.hasDraft) Draft(op.draftCompletedOn, op.draftReference, op.draftDetails) else null,
                )
                db.pending().delete(op.id)
                // The server now holds this draft; drop the device copy unless it was edited since.
                if (op.hasDraft) {
                    val local = db.drafts().find(op.companyId, op.obligationId)
                    if (local != null && local.updatedAtMillis <= op.createdAtMillis) db.drafts().delete(op.companyId, op.obligationId)
                }
            }
            TYPE_WITHDRAW -> {
                api.withdrawEvidence(op.companyId, op.obligationId, op.evidenceId!!, op.remarks.orEmpty())
                db.pending().delete(op.id)
            }
            TYPE_UPLOAD -> upload(op)
            else -> db.pending().delete(op.id)
        }
    }

    private suspend fun upload(start: PendingOperationEntity) {
        var op = start
        val file = File(op.localFilePath ?: error("Missing file"))
        if (!file.exists()) throw java.io.IOException("The file prepared for upload is no longer on this device. Discard this item and add the file again.")
        if (op.stage == STAGE_NEW) {
            val slot = api.beginEvidenceUpload(op.companyId, op.obligationId, op.fileName!!, op.contentType!!, file.length(), op.description, op.replacesEvidenceId)
            op = op.copy(stage = STAGE_BEGUN, evidenceId = slot.evidenceId, storagePath = slot.storagePath, lastError = null)
            db.pending().update(op)
        }
        if (op.stage == STAGE_BEGUN) {
            val meta = StorageMetadata.Builder().setContentType(op.contentType).build()
            firebase.storage.reference.child(op.storagePath!!).putFile(Uri.fromFile(file), meta).await()
            op = op.copy(stage = STAGE_UPLOADED)
            db.pending().update(op)
        }
        if (op.stage == STAGE_UPLOADED) {
            api.completeEvidenceUpload(op.companyId, op.obligationId, op.evidenceId!!)
            db.pending().delete(op.id)
            file.parentFile?.deleteRecursively()
        }
    }
}
