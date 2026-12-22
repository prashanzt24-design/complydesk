package com.complydesk.app.sync

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.complydesk.app.MainActivity
import com.complydesk.app.R
import com.complydesk.app.data.local.NotificationEntity
import com.complydesk.app.data.local.PendingOperationEntity

/** Posts system notifications on three channels: reminders, workflow and sync problems. */
class Notifier(private val context: Context) {

    fun createChannels() {
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannels(
            listOf(
                NotificationChannel(CHANNEL_REMINDERS, context.getString(R.string.channel_reminders), NotificationManager.IMPORTANCE_DEFAULT)
                    .apply { description = context.getString(R.string.channel_reminders_desc) },
                NotificationChannel(CHANNEL_WORKFLOW, context.getString(R.string.channel_workflow), NotificationManager.IMPORTANCE_DEFAULT)
                    .apply { description = context.getString(R.string.channel_workflow_desc) },
                NotificationChannel(CHANNEL_SYNC, context.getString(R.string.channel_sync), NotificationManager.IMPORTANCE_LOW)
                    .apply { description = context.getString(R.string.channel_sync_desc) },
            ),
        )
    }

    private fun allowed(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun open(companyId: String?, obligationId: String?, requestCode: Int): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(MainActivity.EXTRA_COMPANY_ID, companyId)
            putExtra(MainActivity.EXTRA_OBLIGATION_ID, obligationId)
        }
        return PendingIntent.getActivity(context, requestCode, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun post(id: Int, channel: String, title: String, body: String, companyId: String?, obligationId: String?) {
        if (!allowed()) return
        val n = NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(open(companyId, obligationId, id))
            .setAutoCancel(true)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(id, n)
        } catch (_: SecurityException) {
            // Permission revoked between the check and the call.
        }
    }

    /** A server notification (reminder, escalation, workflow event) received for this user. */
    fun serverNotification(n: NotificationEntity) {
        val channel = if (n.type == "WORKFLOW" || n.type == "ASSIGNMENT" || n.type == "DEFINITION") CHANNEL_WORKFLOW else CHANNEL_REMINDERS
        post(n.id.hashCode(), channel, n.title.ifBlank { "ComplyDesk" }, n.body, n.companyId, n.obligationId)
    }

    fun reminder(key: String, title: String, body: String, companyId: String, obligationId: String) =
        post(key.hashCode(), CHANNEL_REMINDERS, title, body, companyId, obligationId)

    fun syncFailed(op: PendingOperationEntity, reason: String) = post(
        op.id.hashCode(), CHANNEL_SYNC, "Not sent: ${op.obligationTitle}",
        "$reason Open the sync queue to retry or discard.", op.companyId, op.obligationId,
    )

    companion object {
        const val CHANNEL_REMINDERS = "reminders"
        const val CHANNEL_WORKFLOW = "workflow"
        const val CHANNEL_SYNC = "sync"
    }
}
