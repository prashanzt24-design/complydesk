package com.complydesk.app.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ListAlt
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.Assessment
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.CloudSync
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.SwapHoriz
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.complydesk.app.AppContainer
import com.complydesk.app.domain.ObligationFilter
import com.complydesk.app.domain.UserProfile
import com.complydesk.app.ui.screens.CalendarScreen
import com.complydesk.app.ui.screens.ComplianceListScreen
import com.complydesk.app.ui.screens.DashboardScreen
import com.complydesk.app.ui.screens.NotificationsScreen
import com.complydesk.app.ui.screens.ObligationDetailScreen
import com.complydesk.app.ui.screens.ProfileScreen
import com.complydesk.app.ui.screens.ReportsScreen
import com.complydesk.app.ui.screens.SyncQueueScreen
import kotlinx.coroutines.launch

enum class Tab(val label: String, val icon: ImageVector) {
    DASHBOARD("Dashboard", Icons.Default.Dashboard),
    COMPLIANCES("Compliances", Icons.AutoMirrored.Filled.ListAlt),
    CALENDAR("Calendar", Icons.Default.CalendarMonth),
    REPORTS("Reports", Icons.Default.Assessment),
}

@Composable
fun HomeNavigation(
    container: AppContainer,
    workspace: WorkspaceViewModel,
    profile: UserProfile,
    deepLinkObligationId: String?,
    onDeepLinkHandled: () -> Unit,
) {
    val nav = rememberNavController()
    LaunchedEffect(deepLinkObligationId) {
        if (deepLinkObligationId != null) {
            nav.navigate("obligation/$deepLinkObligationId")
            onDeepLinkHandled()
        }
    }
    val open: (String) -> Unit = { id -> nav.navigate("obligation/$id") }
    NavHost(nav, startDestination = "home") {
        composable("home") {
            HomeTabs(
                container = container,
                workspace = workspace,
                canSwitchCompany = profile.memberships.count { it.active } > 1,
                onOpen = open,
                onNotifications = { nav.navigate("notifications") },
                onSyncQueue = { nav.navigate("sync") },
                onProfile = { nav.navigate("profile") },
            )
        }
        composable("obligation/{id}") { entry ->
            val id = entry.arguments?.getString("id") ?: return@composable
            ObligationDetailScreen(container, workspace, id, onBack = { nav.popBackStack() })
        }
        composable("notifications") {
            NotificationsScreen(container, workspace, onOpen = open, onBack = { nav.popBackStack() })
        }
        composable("sync") {
            SyncQueueScreen(container, workspace, onOpen = open, onBack = { nav.popBackStack() })
        }
        composable("profile") {
            ProfileScreen(container, workspace, profile, onBack = { nav.popBackStack() })
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HomeTabs(
    container: AppContainer,
    workspace: WorkspaceViewModel,
    canSwitchCompany: Boolean,
    onOpen: (String) -> Unit,
    onNotifications: () -> Unit,
    onSyncQueue: () -> Unit,
    onProfile: () -> Unit,
) {
    var tab by rememberSaveable { mutableStateOf(Tab.DASHBOARD) }
    var listFilter by remember { mutableStateOf(ObligationFilter()) }
    var menu by remember { mutableStateOf(false) }
    var confirmSignOut by remember { mutableStateOf(false) }
    val unread by workspace.unread.collectAsStateWithLifecycle()
    val pending by workspace.pending.collectAsStateWithLifecycle()
    val status by workspace.syncStatus.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val myPending = pending.filter { it.uid == workspace.session.uid }
    val failed = myPending.count { it.state == "FAILED" }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(tab.label)
                        Text(
                            workspace.session.companyName,
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                },
                actions = {
                    IconButton(onClick = onSyncQueue) {
                        BadgedBox(badge = { if (myPending.isNotEmpty()) Badge(containerColor = if (failed > 0) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary) { Text("${myPending.size}") } }) {
                            Icon(
                                if (status.online || myPending.isEmpty()) Icons.Default.CloudSync else Icons.Default.CloudOff,
                                contentDescription = if (myPending.isEmpty()) "Sync status" else "${myPending.size} changes waiting to sync",
                            )
                        }
                    }
                    IconButton(onClick = onNotifications) {
                        BadgedBox(badge = { if (unread > 0) Badge { Text(if (unread > 99) "99+" else "$unread") } }) {
                            Icon(Icons.Default.Notifications, contentDescription = "Notifications, $unread unread")
                        }
                    }
                    Box {
                        IconButton(onClick = { menu = true }) { Icon(Icons.Default.MoreVert, contentDescription = "More") }
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                            DropdownMenuItem(text = { Text("Profile") }, leadingIcon = { Icon(Icons.Default.Person, null) }, onClick = { menu = false; onProfile() })
                            if (canSwitchCompany) {
                                DropdownMenuItem(
                                    text = { Text("Switch company") },
                                    leadingIcon = { Icon(Icons.Default.SwapHoriz, null) },
                                    onClick = { menu = false; scope.launch { container.sessionRepository.selectCompany(null) } },
                                )
                            }
                            DropdownMenuItem(text = { Text("Sign out") }, leadingIcon = { Icon(Icons.AutoMirrored.Filled.Logout, null) }, onClick = { menu = false; confirmSignOut = true })
                        }
                    }
                },
            )
        },
        bottomBar = {
            NavigationBar {
                Tab.entries.forEach { t ->
                    NavigationBarItem(selected = tab == t, onClick = { tab = t }, icon = { Icon(t.icon, contentDescription = null) }, label = { Text(t.label) })
                }
            }
        },
    ) { padding ->
        Box(Modifier.padding(padding)) {
            when (tab) {
                Tab.DASHBOARD -> DashboardScreen(workspace, onOpen = onOpen, onShowList = { f -> listFilter = f; tab = Tab.COMPLIANCES })
                Tab.COMPLIANCES -> ComplianceListScreen(workspace, listFilter, onFilterChange = { listFilter = it }, onOpen = onOpen)
                Tab.CALENDAR -> CalendarScreen(workspace, onOpen = onOpen)
                Tab.REPORTS -> ReportsScreen(workspace)
            }
        }
    }

    if (confirmSignOut) {
        AlertDialog(
            onDismissRequest = { confirmSignOut = false },
            title = { Text("Sign out?") },
            text = {
                Text(
                    if (myPending.isEmpty()) "Data saved on this device for your account stays encrypted at rest by Android and is refreshed when you sign in again."
                    else "${myPending.size} change(s) have not reached the server yet. They will be sent when you sign in again on this device.",
                )
            },
            confirmButton = { TextButton(onClick = { confirmSignOut = false; container.sessionRepository.signOut() }) { Text("Sign out") } },
            dismissButton = { TextButton(onClick = { confirmSignOut = false }) { Text("Cancel") } },
        )
    }
}
