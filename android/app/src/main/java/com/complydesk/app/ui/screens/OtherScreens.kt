package com.complydesk.app.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.complydesk.app.AppContainer
import com.complydesk.app.BuildConfig
import com.complydesk.app.core.Errors
import com.complydesk.app.data.local.PendingOperationEntity
import com.complydesk.app.domain.UserProfile
import com.complydesk.app.domain.WorkflowAction
import com.complydesk.app.ui.WorkspaceViewModel
import com.complydesk.app.ui.components.EmptyState
import com.complydesk.app.ui.components.LabelValue
import com.complydesk.app.ui.components.MessageBanner
import com.complydesk.app.ui.components.SectionCard
import com.complydesk.app.ui.components.formatMillis
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun BackScaffold(title: String, onBack: () -> Unit, content: @Composable (PaddingValues) -> Unit) {
    Scaffold(
        topBar = {
            TopAppBar(title = { Text(title) }, navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } })
        },
        content = content,
    )
}

@Composable
fun NotificationsScreen(container: AppContainer, workspace: WorkspaceViewModel, onOpen: (String) -> Unit, onBack: () -> Unit) {
    val uid = workspace.session.uid
    val items by remember(uid) { container.notificationRepository.observe(uid) }.collectAsStateWithLifecycle(emptyList())
    val scope = rememberCoroutineScope()
    BackScaffold("Notifications", onBack) { padding ->
        if (items.isEmpty()) {
            EmptyState("No notifications", Modifier.padding(padding), "Reminders, escalations and workflow updates appear here.")
            return@BackScaffold
        }
        LazyColumn(Modifier.padding(padding).fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(items, key = { it.id }) { n ->
                Card(
                    onClick = {
                        if (!n.read) scope.launch { container.notificationRepository.markRead(uid, n.id) }
                        if (n.obligationId != null && (n.companyId == null || n.companyId == workspace.session.companyId)) onOpen(n.obligationId)
                    },
                    colors = if (n.read) CardDefaults.cardColors() else CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.padding(14.dp)) {
                        Text(n.title, fontWeight = if (n.read) FontWeight.Normal else FontWeight.SemiBold)
                        if (n.body.isNotBlank()) Text(n.body, style = MaterialTheme.typography.bodyMedium)
                        Text(
                            n.type.lowercase().replaceFirstChar { it.uppercase() } + " · " + formatMillis(n.createdAtMillis),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun SyncQueueScreen(container: AppContainer, workspace: WorkspaceViewModel, onOpen: (String) -> Unit, onBack: () -> Unit) {
    val all by workspace.pending.collectAsStateWithLifecycle()
    val status by workspace.syncStatus.collectAsStateWithLifecycle()
    val ops = all.filter { it.uid == workspace.session.uid }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    BackScaffold("Sync", onBack) { padding ->
        LazyColumn(Modifier.padding(padding).fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item {
                SectionCard(null) {
                    Text(if (status.online) "Connected" else "Offline or not yet connected", fontWeight = FontWeight.SemiBold)
                    LabelValue("Last update", status.lastSyncMillis?.let { formatMillis(it) } ?: "Not in this session")
                    status.error?.let { MessageBanner(it) }
                    Button(onClick = { workspace.syncNow(context) }) { Text("Sync now") }
                }
            }
            if (ops.isEmpty()) item { EmptyState("Everything is sent", message = "Changes you make offline wait here until they reach the server.") }
            items(ops, key = { it.id }) { op ->
                Card(onClick = { onOpen(op.obligationId) }, modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp)) {
                        Text(label(op), fontWeight = FontWeight.SemiBold)
                        Text(op.obligationTitle, style = MaterialTheme.typography.bodyMedium)
                        Text(
                            (if (op.state == PendingOperationEntity.STATE_FAILED) "Refused" else "Waiting") + " · queued " + formatMillis(op.createdAtMillis) +
                                if (op.attempts > 0) " · ${op.attempts} attempt(s)" else "",
                            style = MaterialTheme.typography.labelSmall,
                        )
                        op.lastError?.let { MessageBanner(it, isError = op.state == PendingOperationEntity.STATE_FAILED, modifier = Modifier.padding(top = 6.dp)) }
                        if (op.state == PendingOperationEntity.STATE_FAILED) {
                            Row {
                                TextButton(onClick = { scope.launch { container.obligationRepository.retry(op) } }) { Text("Retry") }
                                TextButton(onClick = { scope.launch { container.obligationRepository.discard(op) } }) { Text("Discard") }
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun label(op: PendingOperationEntity): String = when (op.type) {
    PendingOperationEntity.TYPE_TRANSITION -> WorkflowAction.entries.firstOrNull { it.name == op.action }?.label ?: "Workflow action"
    PendingOperationEntity.TYPE_UPLOAD -> "Upload ${op.fileName}"
    PendingOperationEntity.TYPE_WITHDRAW -> "Withdraw ${op.fileName}"
    else -> op.type
}

@Composable
fun ProfileScreen(container: AppContainer, workspace: WorkspaceViewModel, profile: UserProfile, onBack: () -> Unit) {
    var name by remember { mutableStateOf(profile.displayName) }
    var busy by remember { mutableStateOf(false) }
    var info by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    BackScaffold("Profile", onBack) { padding ->
        LazyColumn(Modifier.padding(padding).fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                SectionCard("Your account") {
                    LabelValue("Email", profile.email)
                    OutlinedTextField(name, { name = it.take(120) }, label = { Text("Display name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    info?.let { MessageBanner(it, isError = false) }
                    error?.let { MessageBanner(it) }
                    Button(
                        enabled = !busy && name.isNotBlank() && name.trim() != profile.displayName,
                        onClick = {
                            busy = true; info = null; error = null
                            scope.launch {
                                try {
                                    container.sessionRepository.updateDisplayName(name)
                                    info = "Saved."
                                } catch (e: Exception) {
                                    error = Errors.classify(e).message
                                } finally {
                                    busy = false
                                }
                            }
                        },
                    ) { Text("Save") }
                }
            }
            item {
                SectionCard("Current company") {
                    LabelValue("Company", workspace.session.companyName)
                    LabelValue("Roles", workspace.session.roles.joinToString(", ") { it.label }.ifBlank { if (workspace.session.superAdmin) "Super Admin" else "None" })
                    if (profile.superAdmin) LabelValue("Platform", "Super Admin")
                }
            }
            item {
                SectionCard("About") {
                    LabelValue("Version", BuildConfig.VERSION_NAME)
                    LabelValue("Server region", BuildConfig.FUNCTIONS_REGION)
                    if (BuildConfig.USE_EMULATORS) LabelValue("Mode", "Local emulators")
                    Text(
                        "ComplyDesk applies rules maintained by your administrators. It does not give legal advice.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}
