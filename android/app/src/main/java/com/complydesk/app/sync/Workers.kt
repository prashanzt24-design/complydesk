package com.complydesk.app.sync

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.complydesk.app.ComplyDeskApp
import com.complydesk.app.data.local.SentReminderEntity
import com.complydesk.app.domain.Dates
import com.complydesk.app.domain.ReminderPlanner
import java.util.concurrent.TimeUnit

object SyncScheduler {
    private const val SYNC = "complydesk-sync"
    private const val PERIODIC = "complydesk-background"

    private val network = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /** Send queued operations as soon as there is a connection. */
    fun kick(context: Context) {
        val request = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(network)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(SYNC, ExistingWorkPolicy.APPEND_OR_REPLACE, request)
    }

    /** Refresh, notifications and local reminders every few hours. */
    fun schedulePeriodic(context: Context) {
        val request = PeriodicWorkRequestBuilder<BackgroundWorker>(4, TimeUnit.HOURS)
            .setConstraints(network)
            .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, request)
    }

    fun cancelAll(context: Context) {
        WorkManager.getInstance(context).cancelUniqueWork(PERIODIC)
    }
}

class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val container = (applicationContext as ComplyDeskApp).container
        return when (container.syncProcessor.run()) {
            SyncProcessor.Outcome.DONE -> Result.success()
            SyncProcessor.Outcome.RETRY -> if (runAttemptCount < 20) Result.retry() else Result.success()
        }
    }
}

/**
 * Periodic background work: send anything queued, refresh obligations and
 * notifications for the selected company, show new server notifications and
 * local due-date reminders (each at most once).
 */
class BackgroundWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val c = (applicationContext as ComplyDeskApp).container
        val uid = c.firebase.auth.currentUser?.uid ?: return Result.success()
        c.syncProcessor.run()
        val session = c.sessionRepository.readySession() ?: return Result.success()
        try {
            c.liveSync.fetchOnce(uid, session.companyId, session.superAdmin)
        } catch (_: Exception) {
            // Offline or refused: reminders below still work from the device copy.
        }
        c.notificationRepository.postNew(uid)
        postReminders(c, uid, session.companyId)
        return Result.success()
    }

    private suspend fun postReminders(c: com.complydesk.app.AppContainer, uid: String, companyId: String) {
        val today = Dates.today()
        val dao = c.db.reminders()
        dao.prune(System.currentTimeMillis() - TimeUnit.DAYS.toMillis(120))
        for (o in c.db.obligations().all(companyId).map { it.toDomain() }) {
            for (r in ReminderPlanner.remindersFor(o, uid, today)) {
                if (dao.wasSent(r.key)) continue
                c.notifier.reminder(r.key, r.title, r.body, companyId, o.id)
                dao.markSent(SentReminderEntity(r.key, System.currentTimeMillis()))
            }
        }
    }
}
