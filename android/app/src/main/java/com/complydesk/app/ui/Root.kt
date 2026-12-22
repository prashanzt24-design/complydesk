package com.complydesk.app.ui

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.complydesk.app.AppContainer
import com.complydesk.app.MainActivity
import com.complydesk.app.data.repo.SessionState
import com.complydesk.app.ui.components.LoadingBox
import com.complydesk.app.ui.screens.CompanyPickerScreen
import com.complydesk.app.ui.screens.ConfigMissingScreen
import com.complydesk.app.ui.screens.LoginScreen
import com.complydesk.app.ui.screens.NoAccessScreen
import kotlinx.coroutines.launch

@Composable
fun ComplyDeskRoot(container: AppContainer, deepLink: MainActivity.DeepLink?, onDeepLinkHandled: () -> Unit) {
    if (!container.firebase.configured) {
        ConfigMissingScreen()
        return
    }
    val state by container.sessionRepository.state.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }

    when (val s = state) {
        SessionState.Loading -> LoadingBox()
        SessionState.SignedOut -> LoginScreen(container.sessionRepository)
        is SessionState.NoAccess -> NoAccessScreen(s.user.email, s.reason, onSignOut = { container.sessionRepository.signOut() })
        is SessionState.ChooseCompany -> CompanyPickerScreen(
            memberships = s.profile.memberships.filter { it.active },
            onChoose = { id -> scope.launch { container.sessionRepository.selectCompany(id) } },
            onSignOut = { container.sessionRepository.signOut() },
        )
        is SessionState.Ready -> {
            LaunchedEffect(Unit) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) permission.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
            // A notification for another company switches company first.
            LaunchedEffect(deepLink) {
                val target = deepLink?.companyId
                if (target != null && target != s.session.companyId && s.profile.memberships.any { it.companyId == target && it.active }) {
                    container.sessionRepository.selectCompany(target)
                }
            }
            val workspace: WorkspaceViewModel = viewModel(
                key = "workspace-${s.session.uid}-${s.session.companyId}",
                factory = viewModelFactory { initializer { WorkspaceViewModel(container, s.session) } },
            )
            val link = deepLink?.takeIf { it.companyId == null || it.companyId == s.session.companyId }
            HomeNavigation(
                container = container,
                workspace = workspace,
                profile = s.profile,
                deepLinkObligationId = link?.obligationId,
                onDeepLinkHandled = onDeepLinkHandled,
            )
        }
    }
}
