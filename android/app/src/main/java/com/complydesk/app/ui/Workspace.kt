package com.complydesk.app.ui

import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.complydesk.app.AppContainer
import com.complydesk.app.core.Errors
import com.complydesk.app.data.local.PendingOperationEntity
import com.complydesk.app.data.repo.AppSession
import com.complydesk.app.data.repo.Lookups
import com.complydesk.app.data.repo.SyncStatus
import com.complydesk.app.domain.Actor
import com.complydesk.app.domain.Dates
import com.complydesk.app.domain.Establishment
import com.complydesk.app.domain.EventDefinition
import com.complydesk.app.domain.Member
import com.complydesk.app.domain.Obligation
import com.complydesk.app.domain.ReportExport
import com.complydesk.app.sync.SyncScheduler
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.io.File

/**
 * State shared by the dashboard, compliance list, calendar and reports for
 * the selected company. Everything is read from Room, so it works offline.
 */
class WorkspaceViewModel(private val c: AppContainer, val session: AppSession) : ViewModel() {
    private val repo = c.obligationRepository
    private fun <T> stateOf(flow: kotlinx.coroutines.flow.Flow<T>, initial: T): StateFlow<T> =
        flow.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), initial)

    val actor = Actor(session.uid, session.roles, session.superAdmin)
    val obligations: StateFlow<List<Obligation>?> = stateOf(repo.observeAll(session.companyId), null)
    val lookups: StateFlow<Lookups> = stateOf(repo.lookups(), Lookups(emptyList()))
    val establishments: StateFlow<List<Establishment>> = stateOf(repo.establishments(session.companyId), emptyList())
    val members: StateFlow<List<Member>> = stateOf(repo.members(session.companyId), emptyList())
    val eventDefinitions: StateFlow<List<EventDefinition>> = stateOf(repo.eventDefinitions(session.companyId), emptyList())
    val pending: StateFlow<List<PendingOperationEntity>> = stateOf(repo.pendingAll(), emptyList())
    val unread: StateFlow<Int> = stateOf(c.notificationRepository.unread(session.uid), 0)
    val syncStatus: StateFlow<SyncStatus> = c.liveSync.status

    fun syncNow(context: Context) = SyncScheduler.kick(context)

    suspend fun recordEvent(definitionId: String, establishmentId: String?, date: String, reference: String, description: String): String? = try {
        repo.recordEvent(session.companyId, definitionId, establishmentId, date, reference, description)
        null
    } catch (e: Exception) {
        Errors.classify(e).message
    }

    /** Writes a CSV report to the private cache and opens the share sheet. */
    fun shareCsv(context: Context, items: List<Obligation>, title: String) {
        viewModelScope.launch {
            val l = lookups.value
            val csv = ReportExport.csv(items, Dates.today(), l::statusLabel) { list, code -> l.label(list, code) }
            val dir = File(context.cacheDir, "exports").apply { mkdirs() }
            val file = File(dir, "complydesk-${title.lowercase().replace(Regex("[^a-z0-9]+"), "-")}-${Dates.today()}.csv")
            // UTF-8 BOM so spreadsheet apps read Indian-language names correctly.
            file.writeText("\uFEFF" + csv)
            val uri = FileProvider.getUriForFile(context, context.packageName + ".files", file)
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "text/csv"
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_SUBJECT, "ComplyDesk report: $title")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(Intent.createChooser(send, "Export report").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }
}
