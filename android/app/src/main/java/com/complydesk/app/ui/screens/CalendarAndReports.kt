package com.complydesk.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.FileDownload
import androidx.compose.material.icons.filled.FilterList
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.complydesk.app.domain.Analytics
import com.complydesk.app.domain.CalendarModel
import com.complydesk.app.domain.Dates
import com.complydesk.app.domain.ObligationFilter
import com.complydesk.app.domain.ObligationStatus
import com.complydesk.app.domain.sortedForWork
import com.complydesk.app.ui.WorkspaceViewModel
import com.complydesk.app.ui.components.EmptyState
import com.complydesk.app.ui.components.LoadingBox
import com.complydesk.app.ui.components.SectionCard
import com.complydesk.app.ui.components.StatTile
import com.complydesk.app.ui.theme.parseHex
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.util.Locale

@Composable
fun CalendarScreen(workspace: WorkspaceViewModel, onOpen: (String) -> Unit) {
    val all by workspace.obligations.collectAsStateWithLifecycle()
    val lookups by workspace.lookups.collectAsStateWithLifecycle()
    val establishments by workspace.establishments.collectAsStateWithLifecycle()
    val today = Dates.today()
    var month by rememberSaveable { mutableStateOf(today.substring(0, 7)) }
    var selected by rememberSaveable { mutableStateOf(today) }
    var filter by remember { mutableStateOf(ObligationFilter()) }
    var showFilters by remember { mutableStateOf(false) }
    val list = all ?: return LoadingBox()
    val uid = workspace.session.uid
    val ym = YearMonth.parse(month)
    val filtered = remember(list, filter) { list.filter { it.status != ObligationStatus.CANCELLED && filter.matches(it, uid, today) } }
    val byDay = remember(filtered, month) { CalendarModel.byDay(filtered, month) }
    val dayItems = remember(filtered, selected) { filtered.filter { it.dueDate == selected }.sortedForWork(today, lookups::criticalityRank) }
    val error = MaterialTheme.colorScheme.error

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxSize()) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = { month = ym.minusMonths(1).toString() }) { Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, "Previous month") }
                Text(ym.format(DateTimeFormatter.ofPattern("MMMM yyyy", Locale.ENGLISH)), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f), textAlign = TextAlign.Center)
                IconButton(onClick = { month = ym.plusMonths(1).toString() }) { Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, "Next month") }
                IconButton(onClick = { showFilters = true }) { Icon(Icons.Default.FilterList, "Filters", tint = if (filter.isActive) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant) }
            }
            if (month != today.substring(0, 7)) {
                TextButton(onClick = { month = today.substring(0, 7); selected = today }) { Text("Today") }
            }
        }
        item {
            Row(Modifier.fillMaxWidth()) {
                listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun").forEach {
                    Text(it, Modifier.weight(1f), textAlign = TextAlign.Center, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        item {
            val cells = CalendarModel.monthGrid(ym)
            Column {
                cells.chunked(7).forEach { week ->
                    Row(Modifier.fillMaxWidth()) {
                        week.forEach { day ->
                            Box(Modifier.weight(1f).aspectRatio(1f).padding(2.dp)) {
                                if (day != null) DayCell(day, byDay[day.toString()].orEmpty().size, byDay[day.toString()].orEmpty().any { Analytics.isLate(it, today) },
                                    byDay[day.toString()].orEmpty().isNotEmpty() && byDay[day.toString()].orEmpty().all { it.status.isFinal },
                                    isToday = day.toString() == today, isSelected = day.toString() == selected, onClick = { selected = day.toString() })
                            }
                        }
                    }
                }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp), modifier = Modifier.padding(vertical = 4.dp)) {
                Legend(MaterialTheme.colorScheme.primary, "Open")
                Legend(error, "Overdue")
                Legend(parseHex("#2E7D32", MaterialTheme.colorScheme.tertiary), "Closed")
            }
        }
        item { Text("Due ${Dates.format(selected)}", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 8.dp)) }
        if (dayItems.isEmpty()) item { Text("Nothing due on this day.", color = MaterialTheme.colorScheme.onSurfaceVariant) }
        items(dayItems, key = { it.id }) { o -> ObligationRow(o, lookups, today, onClick = { onOpen(o.id) }) }
    }
    if (showFilters) FilterSheet(filter, lookups, establishments, onApply = { filter = it; showFilters = false }, onDismiss = { showFilters = false })
}

@Composable
private fun Legend(color: androidx.compose.ui.graphics.Color, label: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(10.dp).clip(CircleShape).background(color))
        Spacer(Modifier.width(4.dp))
        Text(label, style = MaterialTheme.typography.labelSmall)
    }
}

@Composable
private fun DayCell(day: LocalDate, count: Int, late: Boolean, allClosed: Boolean, isToday: Boolean, isSelected: Boolean, onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val dot = when {
        late -> scheme.error
        allClosed -> parseHex("#2E7D32", scheme.tertiary)
        else -> scheme.primary
    }
    Column(
        Modifier.fillMaxSize().clip(RoundedCornerShape(8.dp))
            .background(if (isSelected) scheme.primaryContainer else androidx.compose.ui.graphics.Color.Transparent)
            .then(if (isToday) Modifier.border(1.dp, scheme.primary, RoundedCornerShape(8.dp)) else Modifier)
            .clickable(onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text("${day.dayOfMonth}", style = MaterialTheme.typography.bodyMedium, fontWeight = if (isToday) FontWeight.Bold else FontWeight.Normal)
        if (count > 0) {
            Box(Modifier.padding(top = 2.dp).clip(RoundedCornerShape(50)).background(dot).padding(horizontal = 5.dp)) {
                Text("$count", style = MaterialTheme.typography.labelSmall, color = scheme.onPrimary)
            }
        } else Spacer(Modifier.height(14.dp))
    }
}

@Composable
fun ReportsScreen(workspace: WorkspaceViewModel) {
    val all by workspace.obligations.collectAsStateWithLifecycle()
    val lookups by workspace.lookups.collectAsStateWithLifecycle()
    val establishments by workspace.establishments.collectAsStateWithLifecycle()
    val today = Dates.today()
    var filter by remember { mutableStateOf(ObligationFilter(fromDate = Dates.financialYearStart(today), toDate = today)) }
    var showFilters by remember { mutableStateOf(false) }
    val context = LocalContext.current
    val list = all ?: return LoadingBox()
    val uid = workspace.session.uid
    val rows = remember(list, filter) { list.filter { filter.matches(it, uid, today) }.sortedBy { it.dueDate } }
    val stats = remember(rows, lookups) { Analytics.dashboard(rows, today, lookups.list("criticalities", true), uid) }
    val byType = remember(rows) { rows.groupBy { it.complianceType }.mapValues { (_, v) -> v.size to v.count { it.status.isClosed } } }

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxSize()) {
        item {
            Text(
                listOfNotNull(
                    filter.fromDate?.let { "From ${Dates.format(it)}" },
                    filter.toDate?.let { "to ${Dates.format(it)}" },
                    filter.establishmentId?.let { id -> if (id == ObligationFilter.COMPANY_LEVEL) "Company level" else establishments.firstOrNull { it.id == id }?.name },
                    filter.criticality?.let { lookups.label("criticalities", it) },
                    filter.complianceType?.let { lookups.label("complianceTypes", it) },
                    filter.statuses.takeIf { it.isNotEmpty() }?.joinToString { lookups.statusLabel(it) },
                ).joinToString(" · ").ifBlank { "All compliances" },
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                OutlinedButton(onClick = { showFilters = true }) {
                    Icon(Icons.Default.FilterList, null); Spacer(Modifier.width(6.dp)); Text("Filters")
                }
                Button(onClick = { workspace.shareCsv(context, rows, "compliance-register") }, enabled = rows.isNotEmpty()) {
                    Icon(Icons.Default.FileDownload, null); Spacer(Modifier.width(6.dp)); Text("Export CSV")
                }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                StatTile("${rows.size}", "Compliances", Modifier.weight(1f))
                StatTile(stats.compliancePercent?.let { "$it%" } ?: "—", "Closed of due", Modifier.weight(1f))
                StatTile("${stats.overdue}", "Overdue", Modifier.weight(1f), accent = if (stats.overdue > 0) MaterialTheme.colorScheme.error else null)
            }
        }
        item {
            SectionCard("Status summary") {
                ObligationStatus.entries.forEach { s ->
                    val n = stats.byStatus[s] ?: 0
                    if (n > 0) ReportLine(lookups.statusLabel(s), "$n")
                }
                if (rows.isEmpty()) Text("No compliances match these filters.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        if (stats.establishments.isNotEmpty()) item {
            SectionCard("Establishment-wise") {
                stats.establishments.forEach { e -> ReportLine(e.name, "${e.closed}/${e.dueSoFar} closed · ${e.late} late · ${e.percent?.let { "$it%" } ?: "—"}") }
            }
        }
        if (byType.isNotEmpty()) item {
            SectionCard("By compliance type") {
                byType.entries.sortedBy { lookups.label("complianceTypes", it.key) }.forEach { (code, v) ->
                    ReportLine(lookups.label("complianceTypes", code).ifBlank { "Unspecified" }, "${v.second} closed of ${v.first}")
                }
            }
        }
        item {
            SectionCard("Overdue register") {
                val late = rows.filter { Analytics.isLate(it, today) }
                if (late.isEmpty()) Text("No overdue compliances.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                late.take(50).forEach { o ->
                    ReportLine("${o.title} (${o.establishmentName ?: "Company"})", "${Dates.daysBetween(o.dueDate, today)} days")
                }
                if (late.size > 50) Text("${late.size - 50} more in the CSV export.", style = MaterialTheme.typography.labelSmall)
            }
        }
        if (rows.isEmpty() && list.isEmpty()) item { EmptyState("No data yet") }
    }
    if (showFilters) FilterSheet(filter, lookups, establishments, onApply = { filter = it; showFilters = false }, onDismiss = { showFilters = false })
}

@Composable
private fun ReportLine(label: String, value: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
        Text(label, Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium)
        Spacer(Modifier.width(8.dp))
        Text(value, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
    }
}
