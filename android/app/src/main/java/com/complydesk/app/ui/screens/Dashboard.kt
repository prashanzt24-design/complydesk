package com.complydesk.app.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Card
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.complydesk.app.data.repo.Lookups
import com.complydesk.app.domain.Analytics
import com.complydesk.app.domain.Dates
import com.complydesk.app.domain.Obligation
import com.complydesk.app.domain.ObligationFilter
import com.complydesk.app.domain.ObligationStatus
import com.complydesk.app.domain.sortedForWork
import com.complydesk.app.ui.WorkspaceViewModel
import com.complydesk.app.ui.components.CriticalityTag
import com.complydesk.app.ui.components.EmptyState
import com.complydesk.app.ui.components.LoadingBox
import com.complydesk.app.ui.components.SectionCard
import com.complydesk.app.ui.components.StatTile
import com.complydesk.app.ui.components.StatusChip
import com.complydesk.app.ui.theme.parseHex

@Composable
fun DashboardScreen(workspace: WorkspaceViewModel, onOpen: (String) -> Unit, onShowList: (ObligationFilter) -> Unit) {
    val all by workspace.obligations.collectAsStateWithLifecycle()
    val lookups by workspace.lookups.collectAsStateWithLifecycle()
    val status by workspace.syncStatus.collectAsStateWithLifecycle()
    val list = all ?: return LoadingBox()
    val today = Dates.today()
    val fyStart = Dates.financialYearStart(today)
    val uid = workspace.session.uid
    val stats = remember(list, lookups, today) {
        Analytics.dashboard(list.filter { it.dueDate >= fyStart }, today, lookups.list("criticalities", includeInactive = true), uid)
    }
    val myTasks = remember(list, today) {
        list.filter { Analytics.isMyTask(it, uid) }.sortedForWork(today, lookups::criticalityRank).take(5)
    }
    val error = MaterialTheme.colorScheme.error

    LazyColumn(Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Text(
                "Financial year from ${Dates.format(fyStart)}" + (status.lastSyncMillis?.let { " · updated ${com.complydesk.app.ui.components.formatMillis(it)}" } ?: " · showing data saved on this device"),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                StatTile(stats.compliancePercent?.let { "$it%" } ?: "—", "Compliance", Modifier.weight(1f), hint = "${stats.closed} of ${stats.dueSoFar} due so far closed")
                StatTile("${stats.myOpenTasks}", "Waiting for me", Modifier.weight(1f), onClick = { onShowList(ObligationFilter(onlyMine = true)) })
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                StatTile("${stats.dueToday}", "Due today", Modifier.weight(1f), onClick = { onShowList(ObligationFilter(fromDate = today, toDate = today)) })
                StatTile("${stats.dueThisWeek}", "Due in 7 days", Modifier.weight(1f), onClick = { onShowList(ObligationFilter(fromDate = today, toDate = Dates.plusDays(today, 7))) })
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                StatTile("${stats.overdue}", "Overdue", Modifier.weight(1f), accent = if (stats.overdue > 0) error else null, onClick = { onShowList(ObligationFilter(onlyLate = true)) })
                StatTile("${stats.criticalOverdue}", "Critical overdue", Modifier.weight(1f), accent = if (stats.criticalOverdue > 0) error else null,
                    onClick = { onShowList(ObligationFilter(onlyLate = true, criticality = Analytics.topCriticalities(lookups.list("criticalities", true)).firstOrNull())) })
            }
        }
        item {
            SectionCard("By status") {
                val shown = ObligationStatus.entries.filter { (stats.byStatus[it] ?: 0) > 0 }
                if (shown.isEmpty()) Text("No compliances this financial year yet.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                shown.forEach { s ->
                    val n = stats.byStatus[s] ?: 0
                    StatusBar(s, n, stats.total, lookups) { onShowList(ObligationFilter(statuses = setOf(s))) }
                }
            }
        }
        item {
            SectionCard("Waiting for me") {
                if (myTasks.isEmpty()) Text("Nothing is waiting for you.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                myTasks.forEach { o -> ObligationRow(o, lookups, today, onClick = { onOpen(o.id) }, compact = true) }
            }
        }
        if (stats.establishments.isNotEmpty()) {
            item {
                SectionCard("Establishment performance") {
                    stats.establishments.forEach { e ->
                        Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(e.name, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(e.percent?.let { "$it%" } ?: "—", fontWeight = FontWeight.SemiBold)
                            }
                            LinearProgressIndicator(progress = { (e.percent ?: 0) / 100f }, modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp))
                            Text(
                                "${e.closed} closed of ${e.dueSoFar} due · ${e.late} late",
                                style = MaterialTheme.typography.labelSmall,
                                color = if (e.late > 0) error else MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }
        if (list.isEmpty()) item { EmptyState("No compliances yet", message = "Compliances appear here once your Company Admin generates them from approved definitions.") }
    }
}

@Composable
private fun StatusBar(s: ObligationStatus, n: Int, total: Int, lookups: Lookups, onClick: () -> Unit) {
    val color = parseHex(lookups.statusColor(s), MaterialTheme.colorScheme.primary)
    Card(onClick = onClick, colors = androidx.compose.material3.CardDefaults.cardColors(containerColor = Color.Transparent)) {
        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(lookups.statusLabel(s), Modifier.width(110.dp), style = MaterialTheme.typography.bodyMedium)
            LinearProgressIndicator(progress = { if (total == 0) 0f else n / total.toFloat() }, color = color, modifier = Modifier.weight(1f).height(8.dp))
            Spacer(Modifier.width(8.dp))
            Text("$n", fontWeight = FontWeight.SemiBold)
        }
    }
}

/** One compliance in a list. */
@Composable
fun ObligationRow(o: Obligation, lookups: Lookups, today: String, onClick: () -> Unit, compact: Boolean = false, pendingCount: Int = 0) {
    val late = Analytics.isLate(o, today)
    Card(onClick = onClick, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(if (compact) 10.dp else 14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(o.title, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis)
                Spacer(Modifier.width(8.dp))
                StatusChip(o.status, lookups)
            }
            Text(
                listOfNotNull(o.code.takeIf { it.isNotBlank() }, o.establishmentName ?: "Company level", o.periodKey.takeIf { it.isNotBlank() }).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                CriticalityTag(o.criticality, lookups)
                Spacer(Modifier.weight(1f))
                if (pendingCount > 0) {
                    Text("$pendingCount waiting to sync · ", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                }
                Text(
                    if (o.status.isFinal) "Due ${Dates.formatShort(o.dueDate)}" else Dates.relativeDue(o.dueDate, today),
                    style = MaterialTheme.typography.labelMedium,
                    color = if (late) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                    fontWeight = if (late) FontWeight.SemiBold else FontWeight.Normal,
                )
            }
        }
    }
}
