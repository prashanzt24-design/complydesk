package com.complydesk.app

import android.content.Context
import com.complydesk.app.core.FirebaseConfig
import com.complydesk.app.core.FirebaseProvider
import com.complydesk.app.data.local.AppDatabase
import com.complydesk.app.data.remote.FunctionsApi
import com.complydesk.app.data.repo.LiveSync
import com.complydesk.app.data.repo.NotificationRepository
import com.complydesk.app.data.repo.ObligationRepository
import com.complydesk.app.data.repo.SessionRepository
import com.complydesk.app.sync.Notifier
import com.complydesk.app.sync.SyncProcessor
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/** Manual dependency injection: one instance of each service for the process. */
class AppContainer(context: Context, firebaseConfig: FirebaseConfig = FirebaseConfig()) {
    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    val firebase = FirebaseProvider(context, firebaseConfig)
    val db = AppDatabase.create(context)
    val api = FunctionsApi(firebase.functions)
    val notifier = Notifier(context)
    val liveSync = LiveSync(firebase, db, appScope)
    val sessionRepository = SessionRepository(context, firebase, api, appScope)
    val obligationRepository = ObligationRepository(context, db, firebase, api, liveSync)
    val notificationRepository = NotificationRepository(db, firebase, notifier)
    val syncProcessor = SyncProcessor(db, firebase, api, notifier)
}
