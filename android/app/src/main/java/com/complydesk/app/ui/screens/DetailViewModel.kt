package com.complydesk.app.ui.screens

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.complydesk.app.AppContainer
import com.complydesk.app.core.Errors
import com.complydesk.app.data.local.PendingOperationEntity
import com.complydesk.app.data.repo.AppSession
import com.complydesk.app.domain.Actor
import com.complydesk.app.domain.Dates
import com.complydesk.app.domain.Decision
import com.complydesk.app.domain.Draft
import com.complydesk.app.domain.Evidence
import com.complydesk.app.domain.Obligation
import com.complydesk.app.domain.ObligationStatus
import com.complydesk.app.domain.WorkflowAction
import com.complydesk.app.domain.WorkflowRules
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

class DetailViewModel(private val c: AppContainer, val session: AppSession, val obligationId: String) : ViewModel() {
    private val repo = c.obligationRepository
    private val companyId = session.companyId
    private val registration = repo.listenDetail(companyId, obligationId)
    val actor = Actor(session.uid, session.roles, session.superAdmin)

    private fun <T> state(flow: kotlinx.coroutines.flow.Flow<T>, initial: T): StateFlow<T> =
        flow.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), initial)

    val obligation: StateFlow<Obligation?> = state(repo.observe(companyId, obligationId), null)
    val evidence: StateFlow<List<Evidence>> = state(repo.evidence(companyId, obligationId), emptyList())
    val history = state(repo.history(companyId, obligationId), emptyList())
    val submissions = state(repo.submissions(companyId, obligationId), emptyList())
    val pending: StateFlow<List<PendingOperationEntity>> = state(repo.pendingFor(companyId, obligationId), emptyList())
    val members = state(repo.members(companyId), emptyList())

    /** Status after queued actions reach the server, and evidence count including queued changes. */
    data class Effective(val status: ObligationStatus, val evidenceCount: Int)

    val effective: StateFlow<Effective?> = state(
        combine(obligation, pending) { o, ops ->
            if (o == null) return@combine null
            var status = o.status
            for (op in ops.filter { it.type == PendingOperationEntity.TYPE_TRANSITION }) {
                val d = WorkflowRules.decide(o, actor, WorkflowAction.valueOf(op.action!!), op.remarks ?: "x", Int.MAX_VALUE, status)
                if (d is Decision.Allowed) status = d.toStatus
            }
            val uploads = ops.count { it.type == PendingOperationEntity.TYPE_UPLOAD && it.replacesEvidenceId == null }
            val withdrawals = ops.count { it.type == PendingOperationEntity.TYPE_WITHDRAW }
            Effective(status, o.evidenceCount + uploads - withdrawals)
        },
        null,
    )

    // ---- completion details being edited -----------------------------------------

    private val _draft = MutableStateFlow(Draft())
    val draft: StateFlow<Draft> = _draft.asStateFlow()
    private val _dirty = MutableStateFlow(false)
    val hasUnsavedLocalDraft: StateFlow<Boolean> = _dirty.asStateFlow()

    private val _message = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = _message.asStateFlow()
    fun clearMessage() { _message.value = null }

    init {
        viewModelScope.launch {
            // Start from the device copy if there is one, otherwise the server's saved draft.
            val local = repo.localDraft(companyId, obligationId).first()
            if (local != null) {
                _draft.value = Draft(local.completedOn, local.referenceNumber, local.details)
                _dirty.value = true
            } else {
                val o = obligation.filterNotNull().first()
                _draft.value = o.draft ?: Draft()
            }
        }
    }

    fun editDraft(d: Draft) {
        _draft.value = d
        _dirty.value = true
        viewModelScope.launch { repo.saveLocalDraft(companyId, obligationId, d) }
    }

    fun discardLocalDraft() {
        viewModelScope.launch {
            repo.discardLocalDraft(companyId, obligationId)
            _dirty.value = false
            _draft.value = obligation.value?.draft ?: Draft()
        }
    }

    /** Local checks before queuing; the server checks the same and more. */
    fun validate(action: WorkflowAction, remarks: String): String? {
        val o = obligation.value ?: return "Not loaded yet"
        val eff = effective.value ?: return "Not loaded yet"
        val d = WorkflowRules.decide(o, actor, action, remarks, eff.evidenceCount, eff.status)
        if (d is Decision.Refused) return d.reason
        if (action == WorkflowAction.SUBMIT) {
            val dr = _draft.value
            if (dr.completedOn == null) return "Enter the completion date before submitting"
            if (dr.completedOn > Dates.today()) return "Completion date cannot be in the future"
            if (dr.details.isBlank() && dr.referenceNumber.isBlank()) return "Enter completion details or a reference number before submitting"
        }
        return null
    }

    fun perform(action: WorkflowAction, remarks: String) {
        val o = obligation.value ?: return
        validate(action, remarks)?.let { _message.value = it; return }
        val carriesDraft = action == WorkflowAction.START || action == WorkflowAction.SAVE_DRAFT || action == WorkflowAction.SUBMIT
        viewModelScope.launch {
            repo.queueTransition(o, actor, action, remarks.ifBlank { null }, if (carriesDraft) _draft.value else null)
            if (carriesDraft) _dirty.value = false
            _message.value = "${action.label}: saved. It is sent to the server as soon as there is a connection."
        }
    }

    fun upload(uri: Uri, description: String, replaces: Evidence?) {
        val o = obligation.value ?: return
        viewModelScope.launch {
            try {
                val file = repo.describe(uri)
                val l = repo.lookups().first()
                val allowed = l.list("evidenceTypes").filter { o.evidenceTypes.isEmpty() || it.code in o.evidenceTypes }
                repo.validateEvidence(file, allowed, l.maxEvidenceSizeMb)?.let { _message.value = it; return@launch }
                repo.queueUpload(o, session.uid, file, description, replaces?.id)
                _message.value = "${file.name} will be uploaded as soon as there is a connection."
            } catch (e: Exception) {
                _message.value = Errors.classify(e).message
            }
        }
    }

    fun withdraw(e: Evidence, reason: String) {
        val o = obligation.value ?: return
        viewModelScope.launch {
            repo.queueWithdraw(o, session.uid, e, reason)
            _message.value = "${e.fileName} will be withdrawn when the change reaches the server."
        }
    }

    fun retry(op: PendingOperationEntity) = viewModelScope.launch { repo.retry(op) }
    fun discard(op: PendingOperationEntity) = viewModelScope.launch { repo.discard(op) }

    fun assign(makerId: String?, checkerId: String?, approverId: String?, onDone: () -> Unit) {
        viewModelScope.launch {
            try {
                val r = repo.assign(companyId, listOf(obligationId), makerId, checkerId, approverId)
                val failure = r.firstOrNull { !it.ok }
                _message.value = failure?.error ?: "Assignment saved."
                if (failure == null) onDone()
            } catch (e: Exception) {
                _message.value = "Assignment needs a connection. " + Errors.classify(e).message
            }
        }
    }

    fun open(context: Context, e: Evidence) {
        viewModelScope.launch {
            try {
                _message.value = "Opening ${e.fileName}…"
                val file = repo.download(e)
                val uri = FileProvider.getUriForFile(context, context.packageName + ".files", file)
                val view = Intent(Intent.ACTION_VIEW).setDataAndType(uri, e.contentType)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(Intent.createChooser(view, e.fileName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                _message.value = null
            } catch (ex: android.content.ActivityNotFoundException) {
                _message.value = "No app on this device can open ${e.contentType} files"
            } catch (ex: Exception) {
                _message.value = Errors.classify(ex).message
            }
        }
    }

    override fun onCleared() {
        registration.remove()
    }
}
