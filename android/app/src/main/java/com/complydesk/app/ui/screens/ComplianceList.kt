package com.complydesk.app.ui.screens

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.FilterList
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.complydesk.app.data.repo.Lookups
import com.complydesk.app.domain.Dates
import com.complydesk.app.domain.Establishment
import com.complydesk.app.domain.ObligationFilter
import com.complydesk.app.domain.ObligationStatus
import com.complydesk.app.domain.sortedForWork
import com.complydesk.app.ui.WorkspaceViewModel
import com.complydesk.app.ui.components.Choice
import com.complydesk.app.ui.components.ChoiceField
import com.complydesk.app.ui.components.DateField
import com.complydesk.app.ui.components.EmptyState
import com.complydesk.app.ui.components.LoadingBox
import com.complydesk.app.ui.components.MessageBanner
import kotlinx.coroutines.launch

@Composable
fun ComplianceListScreen(workspace: WorkspaceViewModel, filter: ObligationFilter, onFilterChange: (ObligationFilter) -> Unit, onOpen: (String) -> Unit) {
    val all by workspace.obligations.collectAsStateWithLifecycle()
    val lookups by workspace.lookups.collectAsStateWithLifecycle()
    val establishments by workspace.establishments.collectAsStateWithLifecycle()
    val pending by workspace.pending.collectAsStateWithLifecycle()
    var showFilters by remember { mutableStateOf(false) }
    var recordEvent by remember { mutableStateOf(false) }
    val list = all ?: return LoadingBox()
    val today = Dates.today()
    val uid = workspace.session.uid
    val shown = remember(list, filter, lookups) {
        list.filter { filter.matches(it, uid, today) }.sortedForWork(today, lookups::criticalityRank)
    }
    val pendingByObligation = remember(pending) { pending.groupingBy { it.obligationId }.eachCount() }

    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            OutlinedTextField(
                value = filter.query,
                onValueChange = { onFilterChange(filter.copy(query = it.take(100))) },
                placeholder = { Text("Search code, title, establishment, period") },
                leadingIcon = { Icon(Icons.Default.Search, null) },
                trailingIcon = {
                    IconButton(onClick = { showFilters = true }) { Icon(Icons.Default.FilterList, contentDescription = "Filters") }
                },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
            )
            Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = filter.onlyMine, onClick = { onFilterChange(filter.copy(onlyMine = !filter.onlyMine)) }, label = { Text("Waiting for me") })
                FilterChip(selected = filter.onlyLate, onClick = { onFilterChange(filter.copy(onlyLate = !filter.onlyLate)) }, label = { Text("Overdue") })
                val open = setOf(ObligationStatus.PENDING, ObligationStatus.DUE, ObligationStatus.OVERDUE, ObligationStatus.IN_PROGRESS, ObligationStatus.RETURNED, ObligationStatus.SUBMITTED, ObligationStatus.UNDER_REVIEW)
                FilterChip(selected = filter.statuses == open, onClick = { onFilterChange(filter.copy(statuses = if (filter.statuses == open) emptySet() else open)) }, label = { Text("Open") })
                if (filter.isActive) {
                    FilterChip(selected = false, onClick = { onFilterChange(ObligationFilter()) }, label = { Text("Clear all") }, leadingIcon = { Icon(Icons.Default.Close, null) })
                }
            }
            Text(
                "${shown.size} of ${list.size} compliances",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
            )
            if (shown.isEmpty()) {
                EmptyState(if (list.isEmpty()) "No compliances yet" else "Nothing matches these filters")
            } else {
                LazyColumn(contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 96.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(shown, key = { it.id }) { o ->
                        ObligationRow(o, lookups, today, onClick = { onOpen(o.id) }, pendingCount = pendingByObligation[o.id] ?: 0)
                    }
                }
            }
        }
        if (workspace.session.canManage) {
            ExtendedFloatingActionButton(
                onClick = { recordEvent = true },
                icon = { Icon(Icons.Default.Add, null) },
                text = { Text("Record event") },
                modifier = Modifier.align(androidx.compose.ui.Alignment.BottomEnd).padding(16.dp),
            )
        }
    }
    if (showFilters) FilterSheet(filter, lookups, establishments, onApply = { onFilterChange(it); showFilters = false }, onDismiss = { showFilters = false })
    if (recordEvent) RecordEventDialog(workspace, establishments, onDismiss = { recordEvent = false })
}

@OptIn(ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
fun FilterSheet(initial: ObligationFilter, lookups: Lookups, establishments: List<Establishment>, onApply: (ObligationFilter) -> Unit, onDismiss: () -> Unit) {
    var f by remember { mutableStateOf(initial) }
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Filters", style = MaterialTheme.typography.titleLarge)
            ChoiceField(
                "Establishment",
                listOf(Choice(null, "All"), Choice(ObligationFilter.COMPANY_LEVEL, "Company level")) + establishments.map { Choice(it.id, it.name) },
                f.establishmentId,
                { f = f.copy(establishmentId = it) },
                Modifier.fillMaxWidth(),
            )
            ChoiceField("Criticality", listOf(Choice(null, "All")) + lookups.list("criticalities").map { Choice(it.code, it.label) }, f.criticality, { f = f.copy(criticality = it) }, Modifier.fillMaxWidth())
            ChoiceField("Compliance type", listOf(Choice(null, "All")) + lookups.list("complianceTypes").map { Choice(it.code, it.label) }, f.complianceType, { f = f.copy(complianceType = it) }, Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                DateField("Due from", f.fromDate, { f = f.copy(fromDate = it) }, Modifier.weight(1f))
                DateField("Due to", f.toDate, { f = f.copy(toDate = it) }, Modifier.weight(1f))
            }
            Text("Status", style = MaterialTheme.typography.titleSmall)
            androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                ObligationStatus.entries.forEach { s ->
                    FilterChip(
                        selected = s in f.statuses,
                        onClick = { f = f.copy(statuses = if (s in f.statuses) f.statuses - s else f.statuses + s) },
                        label = { Text(lookups.statusLabel(s)) },
                    )
                }
            }
            Row(Modifier.fillMaxWidth().padding(bottom = 24.dp), horizontalArrangement = Arrangement.End) {
                TextButton(onClick = { f = ObligationFilter(query = f.query) }) { Text("Reset") }
                TextButton(onClick = { onApply(f) }) { Text("Apply") }
            }
        }
    }
}

/** Company Admin / Compliance Manager: record an event that creates an event-based compliance. */
@Composable
fun RecordEventDialog(workspace: WorkspaceViewModel, establishments: List<Establishment>, onDismiss: () -> Unit) {
    val definitions by workspace.eventDefinitions.collectAsStateWithLifecycle()
    var definitionId by remember { mutableStateOf<String?>(null) }
    var establishmentId by remember { mutableStateOf<String?>(null) }
    var date by remember { mutableStateOf<String?>(Dates.today()) }
    var reference by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var done by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val def = definitions.firstOrNull { it.id == definitionId }
    val needsEstablishment = def?.scope == "ESTABLISHMENT"
    val valid = def != null && date != null && reference.isNotBlank() && (!needsEstablishment || establishmentId != null)

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Record an event") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (done) {
                    MessageBanner("Event recorded. The compliance will appear in the list in a moment.", isError = false)
                    return@Column
                }
                Text("Creates the compliance for an event such as an accident or a new contractor. Needs a connection.", style = MaterialTheme.typography.bodySmall)
                if (definitions.isEmpty()) MessageBanner("There are no active event-based compliance definitions.", isError = false)
                ChoiceField("Compliance", definitions.map { Choice(it.id, "${it.code} · ${it.title}") }, definitionId, { definitionId = it }, Modifier.fillMaxWidth())
                if (needsEstablishment) {
                    ChoiceField("Establishment", establishments.filter { it.active }.map { Choice(it.id, it.name) }, establishmentId, { establishmentId = it }, Modifier.fillMaxWidth())
                }
                DateField("Event date", date, { date = it }, maxDate = Dates.today(), clearable = false)
                OutlinedTextField(reference, { reference = it.take(60) }, label = { Text("Event reference") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(description, { description = it.take(2000) }, label = { Text("Description (optional)") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                error?.let { MessageBanner(it) }
            }
        },
        confirmButton = {
            if (done) TextButton(onClick = onDismiss) { Text("Close") }
            else TextButton(
                enabled = valid && !busy,
                onClick = {
                    busy = true; error = null
                    scope.launch {
                        error = workspace.recordEvent(definitionId!!, if (needsEstablishment) establishmentId else null, date!!, reference.trim(), description.trim())
                        busy = false
                        if (error == null) done = true
                    }
                },
            ) { Text(if (busy) "Saving…" else "Record") }
        },
        dismissButton = { if (!done) TextButton(onClick = onDismiss, enabled = !busy) { Text("Cancel") } },
    )
}
