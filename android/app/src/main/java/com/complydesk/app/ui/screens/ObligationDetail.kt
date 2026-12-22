package com.complydesk.app.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.complydesk.app.AppContainer
import com.complydesk.app.data.local.PendingOperationEntity
import com.complydesk.app.data.repo.Lookups
import com.complydesk.app.domain.CompanyRole
import com.complydesk.app.domain.Dates
import com.complydesk.app.domain.Draft
import com.complydesk.app.domain.Evidence
import com.complydesk.app.domain.Member
import com.complydesk.app.domain.Obligation
import com.complydesk.app.domain.ObligationStatus
import com.complydesk.app.domain.WorkflowAction
import com.complydesk.app.domain.WorkflowRules
import com.complydesk.app.ui.WorkspaceViewModel
import com.complydesk.app.ui.components.Choice
import com.complydesk.app.ui.components.ChoiceField
import com.complydesk.app.ui.components.CriticalityTag
import com.complydesk.app.ui.components.DateField
import com.complydesk.app.ui.components.LabelValue
import com.complydesk.app.ui.components.LoadingBox
import com.complydesk.app.ui.components.MessageBanner
import com.complydesk.app.ui.components.RemarksDialog
import com.complydesk.app.ui.components.SectionCard
import com.complydesk.app.ui.components.StatusChip
import com.complydesk.app.ui.components.formatBytes
import com.complydesk.app.ui.components.formatMillis

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ObligationDetailScreen(container: AppContainer, workspace: WorkspaceViewModel, obligationId: String, onBack: () -> Unit) {
    val vm: DetailViewModel = viewModel(
        key = "detail-$obligationId",
        factory = viewModelFactory { initializer { DetailViewModel(container, workspace.session, obligationId) } },
    )
    val o by vm.obligation.collectAsStateWithLifecycle()
    val eff by vm.effective.collectAsStateWithLifecycle()
    val lookups by workspace.lookups.collectAsStateWithLifecycle()
    val evidence by vm.evidence.collectAsStateWithLifecycle()
    val history by vm.history.collectAsStateWithLifecycle()
    val submissions by vm.submissions.collectAsStateWithLifecycle()
    val pending by vm.pending.collectAsStateWithLifecycle()
    val draft by vm.draft.collectAsStateWithLifecycle()
    val dirty by vm.hasUnsavedLocalDraft.collectAsStateWithLifecycle()
    val message by vm.message.collectAsStateWithLifecycle()
    val members by vm.members.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    val context = LocalContext.current

    var confirm by remember { mutableStateOf<WorkflowAction?>(null) }
    var uploadReplace by remember { mutableStateOf<Evidence?>(null) }
    var pickedForUpload by remember { mutableStateOf<android.net.Uri?>(null) }
    var withdrawTarget by remember { mutableStateOf<Evidence?>(null) }
    var assigning by remember { mutableStateOf(false) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> if (uri != null) pickedForUpload = uri }

    LaunchedEffect(message) {
        message?.let { snackbar.showSnackbar(it); vm.clearMessage() }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(o?.code?.ifBlank { null } ?: "Compliance", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                actions = {
                    val ob = o
                    if (ob != null && workspace.session.canManage && !ob.status.isFinal) {
                        IconButton(onClick = { assigning = true }) { Icon(Icons.Default.PersonAdd, "Assign people") }
                    }
                },
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        val ob = o
        val e = eff
        if (ob == null || e == null) {
            LoadingBox(Modifier.padding(padding))
            return@Scaffold
        }
        val today = Dates.today()
        val actions = WorkflowRules.availableActions(ob, vm.actor, e.evidenceCount, e.status)
        val canPrepare = WorkflowRules.availableActions(ob, vm.actor, e.evidenceCount, e.status).contains(WorkflowAction.SAVE_DRAFT)
        val canEditEvidence = canPrepare && !ob.locked
        val failed = pending.filter { it.state == PendingOperationEntity.STATE_FAILED }

        LazyColumn(Modifier.padding(padding).fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item { Header(ob, e.status, lookups, today) }
            if (failed.isNotEmpty()) item {
                SectionCard("Not sent") {
                    failed.forEach { op ->
                        MessageBanner("${describe(op)}: ${op.lastError}")
                        Row { TextButton(onClick = { vm.retry(op) }) { Text("Retry") }; TextButton(onClick = { vm.discard(op) }) { Text("Discard") } }
                    }
                }
            }
            val queued = pending.filter { it.state != PendingOperationEntity.STATE_FAILED }
            if (queued.isNotEmpty()) item {
                MessageBanner("Waiting to sync: " + queued.joinToString(", ") { describe(it) }, isError = false)
            }
            if (ob.status == ObligationStatus.RETURNED || ob.status == ObligationStatus.REJECTED) {
                ob.lastRemarks?.takeIf { it.isNotBlank() }?.let { r -> item { MessageBanner("${lookups.statusLabel(ob.status)}: $r") } }
            }
            if (ob.locked) item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Lock, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.width(6.dp))
                    Text("Locked. Approved submissions cannot change unless a Company Admin reopens it.", style = MaterialTheme.typography.bodySmall)
                }
            }
            item { Details(ob, lookups) }
            item {
                Completion(
                    draft = draft,
                    editable = canPrepare,
                    dirty = dirty,
                    serverDraft = ob.draft,
                    onChange = vm::editDraft,
                    onDiscard = vm::discardLocalDraft,
                )
            }
            item {
                EvidenceSection(
                    evidence = evidence,
                    queuedUploads = pending.filter { it.type == PendingOperationEntity.TYPE_UPLOAD },
                    required = ob.requirements.evidenceRequired,
                    accepted = lookups.list("evidenceTypes").filter { ob.evidenceTypes.isEmpty() || it.code in ob.evidenceTypes }.flatMap { it.extensions }.joinToString(", ") { it.uppercase() },
                    canEdit = canEditEvidence,
                    lookups = lookups,
                    onAdd = { uploadReplace = null; picker.launch(arrayOf("*/*")) },
                    onReplace = { ev -> uploadReplace = ev; picker.launch(arrayOf("*/*")) },
                    onWithdraw = { withdrawTarget = it },
                    onOpen = { vm.open(context, it) },
                )
            }
            if (actions.isNotEmpty()) item {
                SectionCard("Actions") {
                    @OptIn(ExperimentalLayoutApi::class)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        actions.forEach { a ->
                            val primary = a in setOf(WorkflowAction.SUBMIT, WorkflowAction.VERIFY, WorkflowAction.APPROVE)
                            if (primary) Button(onClick = { confirm = a }) { Text(a.label) } else OutlinedButton(onClick = { confirm = a }) { Text(a.label) }
                        }
                    }
                    Text(
                        "Actions work offline. They are sent in order when a connection is available, and the server re-checks every rule.",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            if (submissions.isNotEmpty()) item {
                SectionCard("Submissions") {
                    submissions.forEachIndexed { i, s ->
                        if (i > 0) HorizontalDivider()
                        Text("Version ${s.version} · ${lookups.statusLabel(ObligationStatus.parse(s.outcome))}", fontWeight = FontWeight.SemiBold)
                        Text("By ${s.submittedByName} ${formatMillis(s.submittedAtMillis)}", style = MaterialTheme.typography.bodySmall)
                        LabelValue("Completed on", Dates.format(s.draft.completedOn))
                        LabelValue("Reference", s.draft.referenceNumber)
                        LabelValue("Details", s.draft.details)
                        LabelValue("Evidence", "${s.evidenceIds.size} file(s)")
                        s.reviewSummary.forEach { Text(it, style = MaterialTheme.typography.bodySmall) }
                    }
                }
            }
            item {
                SectionCard("History") {
                    if (history.isEmpty()) Text("No history loaded yet.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    history.forEach { h ->
                        Row(verticalAlignment = Alignment.Top) {
                            Icon(Icons.Default.Schedule, null, Modifier.padding(top = 2.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            Spacer(Modifier.width(8.dp))
                            Column {
                                Text(
                                    h.action.replace('_', ' ').lowercase().replaceFirstChar { it.uppercase() } +
                                        if (h.fromStatus != h.toStatus && h.toStatus != null) " → ${lookups.statusLabel(ObligationStatus.parse(h.toStatus))}" else "",
                                    style = MaterialTheme.typography.bodyMedium,
                                )
                                Text(listOfNotNull(h.actorName, h.roleUsed?.let { r -> CompanyRole.parse(r)?.label ?: r }, formatMillis(h.atMillis)).joinToString(" · "), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                h.remarks?.takeIf { it.isNotBlank() }?.let { Text("“$it”", style = MaterialTheme.typography.bodySmall) }
                            }
                        }
                    }
                }
            }
        }

        confirm?.let { a ->
            RemarksDialog(
                title = a.label,
                message = when (a) {
                    WorkflowAction.SUBMIT -> "Submit the completion details and ${e.evidenceCount} evidence file(s) for ${if (ob.requirements.checkerRequired) "checking" else if (ob.requirements.approverRequired) "approval" else "completion"}?"
                    WorkflowAction.APPROVE -> "Approval locks this submission."
                    WorkflowAction.REOPEN -> "Reopening returns the compliance to the Maker and unlocks it."
                    else -> null
                },
                confirmLabel = a.label,
                remarksLabel = if (a == WorkflowAction.START || a == WorkflowAction.SAVE_DRAFT) null else if (a == WorkflowAction.CANCEL || a == WorkflowAction.REOPEN) "Reason" else "Remarks",
                remarksRequired = a.needsRemarks,
                onConfirm = { r -> confirm = null; vm.perform(a, r) },
                onDismiss = { confirm = null },
            )
        }
        pickedForUpload?.let { uri ->
            RemarksDialog(
                title = if (uploadReplace != null) "Replace ${uploadReplace!!.fileName}" else "Add evidence",
                message = "The file is copied to this device and uploaded as soon as there is a connection.",
                confirmLabel = "Upload",
                remarksLabel = "Description",
                remarksRequired = false,
                onConfirm = { d -> vm.upload(uri, d, uploadReplace); pickedForUpload = null; uploadReplace = null },
                onDismiss = { pickedForUpload = null; uploadReplace = null },
            )
        }
        withdrawTarget?.let { ev ->
            RemarksDialog(
                title = "Withdraw ${ev.fileName}?",
                message = "The record is kept in the history.",
                confirmLabel = "Withdraw",
                remarksLabel = "Reason",
                remarksRequired = true,
                onConfirm = { r -> vm.withdraw(ev, r); withdrawTarget = null },
                onDismiss = { withdrawTarget = null },
            )
        }
        if (assigning) AssignDialog(ob, members, onAssign = { m, c, a -> vm.assign(m, c, a) { assigning = false } }, onDismiss = { assigning = false })
    }
}

private fun describe(op: PendingOperationEntity): String = when (op.type) {
    PendingOperationEntity.TYPE_TRANSITION -> WorkflowAction.entries.firstOrNull { it.name == op.action }?.label ?: op.action.orEmpty()
    PendingOperationEntity.TYPE_UPLOAD -> "Upload ${op.fileName}"
    PendingOperationEntity.TYPE_WITHDRAW -> "Withdraw ${op.fileName}"
    else -> op.type
}

@Composable
private fun Header(o: Obligation, effective: ObligationStatus, lookups: Lookups, today: String) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(o.title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            StatusChip(o.status, lookups)
            if (effective != o.status) Text("→ ${lookups.statusLabel(effective)} after sync", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
            CriticalityTag(o.criticality, lookups)
        }
        Text(
            "Due ${Dates.format(o.dueDate)}" + if (!o.status.isFinal) " · ${Dates.relativeDue(o.dueDate, today)}" else "",
            color = if (com.complydesk.app.domain.Analytics.isLate(o, today)) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun Details(o: Obligation, lookups: Lookups) {
    SectionCard("Details") {
        LabelValue("Establishment", o.establishmentName ?: "Company level")
        LabelValue("Period", listOfNotNull(o.periodKey.takeIf { it.isNotBlank() }, if (o.periodStart != null) "${Dates.format(o.periodStart)} – ${Dates.format(o.periodEnd)}" else null).joinToString(" · "))
        LabelValue("Event", listOfNotNull(o.eventReference, o.eventDate?.let { Dates.format(it) }).joinToString(" · "))
        LabelValue("Type", lookups.label("complianceTypes", o.complianceType))
        LabelValue("Frequency", lookups.label("frequencies", o.frequency))
        LabelValue("Department", lookups.label("departments", o.department))
        LabelValue("Legal reference", o.legalReference)
        LabelValue("Workflow", listOfNotNull("Maker", "Checker".takeIf { o.requirements.checkerRequired }, "Approver".takeIf { o.requirements.approverRequired }).joinToString(" → ") + if (o.requirements.evidenceRequired) " · evidence required" else "")
        LabelValue("Maker", o.makerName ?: if (o.requirements.makerRequired) "Not assigned" else "Any Maker")
        if (o.requirements.checkerRequired) LabelValue("Checker", o.checkerName ?: "Any Checker")
        if (o.requirements.approverRequired) LabelValue("Approver", o.approverName ?: "Any Approver")
        if (o.submissionVersion > 0) LabelValue("Submission", "Version ${o.submissionVersion}")
    }
}

@Composable
private fun Completion(draft: Draft, editable: Boolean, dirty: Boolean, serverDraft: Draft?, onChange: (Draft) -> Unit, onDiscard: () -> Unit) {
    SectionCard("Completion details") {
        if (editable) {
            DateField("Completed on", draft.completedOn, { onChange(draft.copy(completedOn = it)) }, maxDate = Dates.today())
            OutlinedTextField(
                draft.referenceNumber, { onChange(draft.copy(referenceNumber = it.take(120))) },
                label = { Text("Reference / challan / acknowledgement no.") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                draft.details, { onChange(draft.copy(details = it.take(4000))) },
                label = { Text("Details") }, minLines = 3, modifier = Modifier.fillMaxWidth(),
            )
            if (dirty) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Saved on this device. Use Save draft or Submit to send it.", style = MaterialTheme.typography.labelSmall, modifier = Modifier.weight(1f))
                    if (serverDraft != null) TextButton(onClick = onDiscard) { Text("Undo changes") }
                }
            }
        } else {
            val d = serverDraft
            if (d == null || (d.completedOn == null && d.referenceNumber.isBlank() && d.details.isBlank())) {
                Text("No completion details yet.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            } else {
                LabelValue("Completed on", Dates.format(d.completedOn))
                LabelValue("Reference", d.referenceNumber)
                LabelValue("Details", d.details)
            }
        }
    }
}

@Composable
private fun EvidenceSection(
    evidence: List<Evidence>,
    queuedUploads: List<PendingOperationEntity>,
    required: Boolean,
    accepted: String,
    canEdit: Boolean,
    lookups: Lookups,
    onAdd: () -> Unit,
    onReplace: (Evidence) -> Unit,
    onWithdraw: (Evidence) -> Unit,
    onOpen: (Evidence) -> Unit,
) {
    val active = evidence.filter { it.status == "ACTIVE" }
    val older = evidence.filter { it.status == "SUPERSEDED" || it.status == "WITHDRAWN" }
    SectionCard("Evidence" + if (required) " (required)" else "") {
        if (active.isEmpty() && queuedUploads.isEmpty()) Text("No evidence yet.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        active.forEach { e ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.Description, null, tint = MaterialTheme.colorScheme.primary)
                Spacer(Modifier.width(8.dp))
                Column(Modifier.weight(1f)) {
                    Text(e.fileName, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(
                        listOf(lookups.label("evidenceTypes", e.evidenceType), formatBytes(e.sizeBytes), "v${e.version}", e.uploaderName, formatMillis(e.uploadedAtMillis))
                            .filter { it.isNotBlank() }.joinToString(" · "),
                        style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    if (e.description.isNotBlank()) Text(e.description, style = MaterialTheme.typography.bodySmall)
                    if (e.submissionVersion != null) Text("Part of submission ${e.submissionVersion}", style = MaterialTheme.typography.labelSmall)
                }
            }
            Row {
                TextButton(onClick = { onOpen(e) }) { Text("Open") }
                if (canEdit) {
                    TextButton(onClick = { onReplace(e) }) { Text("Replace") }
                    if (e.submissionVersion == null) TextButton(onClick = { onWithdraw(e) }) { Text("Withdraw") }
                }
            }
        }
        queuedUploads.forEach { op ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.AttachFile, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.width(8.dp))
                Text("${op.fileName} · ${formatBytes(op.sizeBytes ?: 0)} · " + if (op.state == PendingOperationEntity.STATE_FAILED) "not uploaded" else "waiting to upload",
                    style = MaterialTheme.typography.bodySmall)
            }
        }
        if (older.isNotEmpty()) {
            Text("${older.size} earlier version(s) or withdrawn file(s) kept in the record.", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (canEdit) {
            OutlinedButton(onClick = onAdd) { Icon(Icons.Default.AttachFile, null); Spacer(Modifier.width(6.dp)); Text("Add evidence") }
            if (accepted.isNotBlank()) Text("Accepted: $accepted", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun AssignDialog(o: Obligation, members: List<Member>, onAssign: (String?, String?, String?) -> Unit, onDismiss: () -> Unit) {
    fun eligible(role: CompanyRole) = members.filter { m ->
        m.active && role in m.roles && (m.establishmentIds.isEmpty() || (o.establishmentId != null && o.establishmentId in m.establishmentIds))
    }
    var maker by remember { mutableStateOf(o.makerId) }
    var checker by remember { mutableStateOf(o.checkerId) }
    var approver by remember { mutableStateOf(o.approverId) }
    val distinct = listOfNotNull(maker, checker, approver).let { it.size == it.toSet().size }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Assign people") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                ChoiceField("Maker", listOf(Choice(null, "Not assigned")) + eligible(CompanyRole.MAKER).map { Choice(it.uid, it.label) }, maker, { maker = it }, Modifier.fillMaxWidth())
                if (o.requirements.checkerRequired) ChoiceField("Checker", listOf(Choice(null, "Any Checker")) + eligible(CompanyRole.CHECKER).map { Choice(it.uid, it.label) }, checker, { checker = it }, Modifier.fillMaxWidth())
                if (o.requirements.approverRequired) ChoiceField("Approver", listOf(Choice(null, "Any Approver")) + eligible(CompanyRole.APPROVER).map { Choice(it.uid, it.label) }, approver, { approver = it }, Modifier.fillMaxWidth())
                if (!distinct) MessageBanner("Maker, Checker and Approver must be different people.")
                Text("Needs a connection.", style = MaterialTheme.typography.labelSmall)
            }
        },
        confirmButton = { TextButton(enabled = distinct, onClick = { onAssign(maker, checker, approver) }) { Text("Save") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
