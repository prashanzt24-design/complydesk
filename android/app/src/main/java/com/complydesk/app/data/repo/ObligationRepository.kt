package com.complydesk.app.data.repo

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import com.complydesk.app.core.FirebaseProvider
import com.complydesk.app.data.local.AppDatabase
import com.complydesk.app.data.local.DraftEntity
import com.complydesk.app.data.local.PendingOperationEntity
import com.complydesk.app.data.local.PendingOperationEntity.Companion.STAGE_NEW
import com.complydesk.app.data.local.PendingOperationEntity.Companion.STATE_QUEUED
import com.complydesk.app.data.local.PendingOperationEntity.Companion.TYPE_TRANSITION
import com.complydesk.app.data.local.PendingOperationEntity.Companion.TYPE_UPLOAD
import com.complydesk.app.data.local.PendingOperationEntity.Companion.TYPE_WITHDRAW
import com.complydesk.app.data.remote.FunctionsApi
import com.complydesk.app.domain.Decision
import com.complydesk.app.domain.Draft
import com.complydesk.app.domain.Establishment
import com.complydesk.app.domain.EventDefinition
import com.complydesk.app.domain.Evidence
import com.complydesk.app.domain.HistoryEntry
import com.complydesk.app.domain.LookupItem
import com.complydesk.app.domain.Member
import com.complydesk.app.domain.Obligation
import com.complydesk.app.domain.ObligationStatus
import com.complydesk.app.domain.Submission
import com.complydesk.app.domain.WorkflowAction
import com.complydesk.app.domain.WorkflowRules
import com.complydesk.app.domain.Actor
import com.complydesk.app.sync.SyncScheduler
import com.google.firebase.firestore.ListenerRegistration
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID

/** Lookup lists by name, with label helpers for codes. */
class Lookups(val items: List<LookupItem>) {
    private val byList = items.groupBy { it.list }
    fun list(name: String): List<LookupItem> = byList[name].orEmpty().filter { it.active }
    fun label(list: String, code: String?): String =
        if (code.isNullOrBlank()) "" else byList[list]?.firstOrNull { it.code == code }?.label ?: code
    /** Admin-configured label, or the built-in one when the list has not synced yet or has no label for it. */
    fun statusLabel(s: ObligationStatus): String =
        byList["obligationStatuses"]?.firstOrNull { it.code == s.name }?.label?.takeIf { it.isNotBlank() } ?: s.defaultLabel
    fun statusColor(s: ObligationStatus): String? = byList["obligationStatuses"]?.firstOrNull { it.code == s.name }?.color
    fun criticalityColor(code: String): String? = byList["criticalities"]?.firstOrNull { it.code == code }?.color
    fun system(key: String): String? = byList["_system"]?.firstOrNull { it.code == key }?.label
    val maxEvidenceSizeMb: Int get() = system("maxEvidenceSizeMb")?.toDoubleOrNull()?.toInt() ?: 20
    fun list(name: String, includeInactive: Boolean): List<LookupItem> = if (includeInactive) byList[name].orEmpty() else list(name)
    fun criticalityRank(code: String): Int = byList["criticalities"]?.firstOrNull { it.code == code }?.rank ?: 99
}

/** A file chosen by the user, described before it is queued for upload. */
data class PickedFile(val uri: Uri, val name: String, val sizeBytes: Long, val contentType: String)

class ObligationRepository(
    private val context: Context,
    private val db: AppDatabase,
    private val firebase: FirebaseProvider,
    private val api: FunctionsApi,
    private val liveSync: LiveSync,
) {
    fun observeAll(companyId: String): Flow<List<Obligation>> =
        db.obligations().observe(companyId).map { list -> list.map { it.toDomain() } }

    fun observe(companyId: String, id: String): Flow<Obligation?> =
        db.obligations().observeOne(companyId, id).map { it?.toDomain() }

    fun evidence(companyId: String, id: String): Flow<List<Evidence>> =
        db.details().evidence(companyId, id).map { l -> l.map { it.toDomain() } }

    fun history(companyId: String, id: String): Flow<List<HistoryEntry>> =
        db.details().history(companyId, id).map { l -> l.map { it.toDomain() } }

    fun submissions(companyId: String, id: String): Flow<List<Submission>> =
        db.details().submissions(companyId, id).map { l -> l.map { it.toDomain() } }

    fun establishments(companyId: String): Flow<List<Establishment>> =
        db.company().establishments(companyId).map { l -> l.map { it.toDomain() } }

    fun members(companyId: String): Flow<List<Member>> =
        db.company().members(companyId).map { l -> l.map { it.toDomain() } }

    fun eventDefinitions(companyId: String): Flow<List<EventDefinition>> =
        db.company().eventDefinitions(companyId).map { l -> l.map { it.toDomain() } }

    fun lookups(): Flow<Lookups> = db.lookups().observe().map { l -> Lookups(l.map { it.toDomain() }) }

    fun pendingFor(companyId: String, id: String): Flow<List<PendingOperationEntity>> = db.pending().observeFor(companyId, id)
    fun pendingAll(): Flow<List<PendingOperationEntity>> = db.pending().observeAll()

    fun listenDetail(companyId: String, id: String): ListenerRegistration = liveSync.listenDetail(companyId, id)

    // ---- drafts -------------------------------------------------------------------

    fun localDraft(companyId: String, id: String): Flow<DraftEntity?> = db.drafts().observe(companyId, id)

    suspend fun saveLocalDraft(companyId: String, id: String, draft: Draft) {
        db.drafts().upsert(DraftEntity(companyId, id, draft.completedOn, draft.referenceNumber, draft.details, System.currentTimeMillis()))
    }

    suspend fun discardLocalDraft(companyId: String, id: String) = db.drafts().delete(companyId, id)

    // ---- queued workflow actions --------------------------------------------------

    /**
     * The status the obligation will have once the actions already queued on
     * this device reach the server. Used as `expectedStatus` for the next one.
     */
    suspend fun predictedStatus(o: Obligation, actor: Actor): ObligationStatus {
        var status = o.status
        for (op in db.pending().listFor(o.companyId, o.id)) {
            if (op.type != TYPE_TRANSITION) continue
            val action = WorkflowAction.valueOf(op.action!!)
            val d = WorkflowRules.decide(o, actor, action, op.remarks ?: "x", evidenceCount = Int.MAX_VALUE, status = status)
            if (d is Decision.Allowed) status = d.toStatus
        }
        return status
    }

    suspend fun queueTransition(o: Obligation, actor: Actor, action: WorkflowAction, remarks: String?, draft: Draft?) {
        val expected = predictedStatus(o, actor)
        val id = UUID.randomUUID().toString()
        db.pending().insert(
            PendingOperationEntity(
                id = id, uid = actor.uid, companyId = o.companyId, obligationId = o.id, obligationTitle = o.title,
                type = TYPE_TRANSITION, action = action.name, expectedStatus = expected.name, remarks = remarks?.trim(),
                hasDraft = draft != null, draftCompletedOn = draft?.completedOn, draftReference = draft?.referenceNumber.orEmpty(),
                draftDetails = draft?.details.orEmpty(), localFilePath = null, fileName = null, contentType = null, sizeBytes = null,
                description = null, replacesEvidenceId = null, evidenceId = null, storagePath = null,
                stage = STAGE_NEW, state = STATE_QUEUED, attempts = 0, lastError = null, createdAtMillis = System.currentTimeMillis(),
            ),
        )
        SyncScheduler.kick(context)
    }

    /** Reads a picked file's name, size and type. */
    suspend fun describe(uri: Uri): PickedFile = withContext(Dispatchers.IO) {
        val resolver = context.contentResolver
        var name = "evidence"
        var size = -1L
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                c.getString(0)?.let { name = it }
                if (!c.isNull(1)) size = c.getLong(1)
            }
        }
        val ext = name.substringAfterLast('.', "").lowercase()
        val type = resolver.getType(uri) ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
        PickedFile(uri, name, size, type.lowercase())
    }

    /** Checks a file against the accepted evidence types and size limit before queuing it. */
    fun validateEvidence(file: PickedFile, allowedTypes: List<LookupItem>, maxSizeMb: Int): String? {
        if (file.sizeBytes <= 0) return "The file is empty or could not be read"
        if (file.sizeBytes > maxSizeMb * 1024L * 1024L) return "Files must be $maxSizeMb MB or smaller"
        val ext = file.name.substringAfterLast('.', "").lowercase()
        val ok = allowedTypes.any { t ->
            t.extensions.map { it.lowercase().removePrefix(".") }.contains(ext) && t.mimeTypes.map { it.lowercase() }.contains(file.contentType)
        }
        if (!ok) return "This file type is not accepted here. Accepted: " + allowedTypes.flatMap { it.extensions }.joinToString(", ") { it.uppercase() }
        return null
    }

    /** Copies the file into app storage so the upload survives restarts, then queues it. */
    suspend fun queueUpload(o: Obligation, uid: String, file: PickedFile, description: String, replacesEvidenceId: String?) {
        val id = UUID.randomUUID().toString()
        val local = withContext(Dispatchers.IO) {
            val dir = File(context.filesDir, "pending-evidence/$id").apply { mkdirs() }
            val target = File(dir, safeName(file.name))
            context.contentResolver.openInputStream(file.uri)?.use { input -> target.outputStream().use { input.copyTo(it) } }
                ?: error("Could not read the selected file")
            target
        }
        db.pending().insert(
            PendingOperationEntity(
                id = id, uid = uid, companyId = o.companyId, obligationId = o.id, obligationTitle = o.title,
                type = TYPE_UPLOAD, action = null, expectedStatus = null, remarks = null, hasDraft = false,
                draftCompletedOn = null, draftReference = "", draftDetails = "", localFilePath = local.absolutePath,
                fileName = safeName(file.name), contentType = file.contentType, sizeBytes = local.length(),
                description = description.trim(), replacesEvidenceId = replacesEvidenceId, evidenceId = null, storagePath = null,
                stage = STAGE_NEW, state = STATE_QUEUED, attempts = 0, lastError = null, createdAtMillis = System.currentTimeMillis(),
            ),
        )
        SyncScheduler.kick(context)
    }

    suspend fun queueWithdraw(o: Obligation, uid: String, evidence: Evidence, reason: String) {
        db.pending().insert(
            PendingOperationEntity(
                id = UUID.randomUUID().toString(), uid = uid, companyId = o.companyId, obligationId = o.id, obligationTitle = o.title,
                type = TYPE_WITHDRAW, action = null, expectedStatus = null, remarks = reason.trim(), hasDraft = false,
                draftCompletedOn = null, draftReference = "", draftDetails = "", localFilePath = null, fileName = evidence.fileName,
                contentType = null, sizeBytes = null, description = null, replacesEvidenceId = null, evidenceId = evidence.id,
                storagePath = null, stage = STAGE_NEW, state = STATE_QUEUED, attempts = 0, lastError = null,
                createdAtMillis = System.currentTimeMillis(),
            ),
        )
        SyncScheduler.kick(context)
    }

    suspend fun retry(op: PendingOperationEntity) {
        db.pending().update(op.copy(state = STATE_QUEUED, lastError = null))
        SyncScheduler.kick(context)
    }

    suspend fun discard(op: PendingOperationEntity) {
        db.pending().delete(op.id)
        op.localFilePath?.let { File(it).parentFile?.deleteRecursively() }
        repredict(op.companyId, op.obligationId)
    }

    /**
     * After an operation is discarded, the statuses predicted for the actions
     * queued after it are wrong. Recompute them from the cached server status,
     * in queue order. (Roles were checked when each action was queued; here
     * only the chain of statuses matters.)
     */
    private suspend fun repredict(companyId: String, obligationId: String) {
        val o = db.obligations().get(companyId, obligationId)?.toDomain() ?: return
        var status = o.status
        for (op in db.pending().listFor(companyId, obligationId)) {
            if (op.type != TYPE_TRANSITION) continue
            val actor = Actor(op.uid, com.complydesk.app.domain.CompanyRole.entries.toSet())
            if (op.expectedStatus != status.name) db.pending().update(op.copy(expectedStatus = status.name))
            val d = WorkflowRules.decide(o, actor, WorkflowAction.valueOf(op.action!!), op.remarks ?: "x", evidenceCount = Int.MAX_VALUE, status = status)
            if (d is Decision.Allowed) status = d.toStatus
        }
    }

    // ---- online-only manager actions ------------------------------------------------

    suspend fun assign(companyId: String, obligationIds: List<String>, makerId: String?, checkerId: String?, approverId: String?) =
        api.assignObligation(companyId, obligationIds, makerId, checkerId, approverId)

    suspend fun recordEvent(companyId: String, definitionId: String, establishmentId: String?, date: String, reference: String, description: String?) =
        api.createEventObligation(companyId, definitionId, establishmentId, date, reference, description)

    /** Downloads evidence into the private cache for viewing (never a public URL). */
    suspend fun download(evidence: Evidence): File {
        val dir = File(context.cacheDir, "evidence-view/${evidence.id}").apply { mkdirs() }
        val target = File(dir, safeName(evidence.fileName))
        if (!target.exists() || target.length() != evidence.sizeBytes) {
            firebase.storage.reference.child(evidence.storagePath).getFile(target).await()
        }
        return target
    }

    private fun safeName(name: String): String =
        name.substringAfterLast('/').replace(Regex("[^A-Za-z0-9._ -]"), "_").trim().take(120).ifBlank { "evidence" }
            .let { if (it.startsWith(".")) "file$it" else it }
}
