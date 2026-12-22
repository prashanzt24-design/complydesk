package com.complydesk.app

import android.app.Application
import androidx.work.Configuration
import com.complydesk.app.data.repo.SessionState
import com.complydesk.app.push.PushRegistration
import com.complydesk.app.sync.SyncScheduler
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

class ComplyDeskApp : Application(), Configuration.Provider {
    lateinit var container: AppContainer
        private set

    override val workManagerConfiguration: Configuration
        get() = Configuration.Builder().setMinimumLoggingLevel(android.util.Log.INFO).build()

    @OptIn(ExperimentalCoroutinesApi::class)
    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        container.notifier.createChannels()
        val scope = container.appScope

        // Live listeners follow the signed-in user and the selected company.
        scope.launch {
            container.sessionRepository.state.collectLatest { state ->
                when (state) {
                    is SessionState.Ready -> {
                        val s = state.session
                        container.liveSync.start(s.uid, s.companyId, s.superAdmin)
                        SyncScheduler.schedulePeriodic(this@ComplyDeskApp)
                        SyncScheduler.kick(this@ComplyDeskApp)
                    }
                    is SessionState.SignedOut -> {
                        container.liveSync.stop()
                        SyncScheduler.cancelAll(this@ComplyDeskApp)
                    }
                    else -> container.liveSync.stop()
                }
            }
        }
        // Push: register this device's token for each user who signs in on it.
        if (container.firebase.pushEnabled) {
            scope.launch {
                container.sessionRepository.state.map { (it as? SessionState.Ready)?.session?.uid }
                    .distinctUntilChanged()
                    .collect { uid -> if (uid != null) PushRegistration.schedule(this@ComplyDeskApp) }
            }
        }
        // New server notifications become system notifications while the app is running.
        scope.launch {
            container.sessionRepository.authUser.map { it?.uid }.distinctUntilChanged().flatMapLatest { uid ->
                if (uid == null) emptyFlow() else container.notificationRepository.observe(uid).map { uid }
            }.collect { uid -> container.notificationRepository.postNew(uid) }
        }
    }
}
