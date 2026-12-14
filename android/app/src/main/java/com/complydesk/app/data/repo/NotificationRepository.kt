package com.complydesk.app.data.repo

import com.complydesk.app.core.FirebaseProvider
import com.complydesk.app.data.local.AppDatabase
import com.complydesk.app.domain.AppNotification
import com.complydesk.app.sync.Notifier
import com.google.firebase.firestore.FieldValue
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

class NotificationRepository(
    private val db: AppDatabase,
    private val firebase: FirebaseProvider,
    private val notifier: Notifier,
) {
    fun observe(uid: String): Flow<List<AppNotification>> = db.notifications().observe(uid).map { l -> l.map { it.toDomain() } }
    fun unread(uid: String): Flow<Int> = db.notifications().unreadCount(uid)

    /** The one client write the security rules allow: marking one's own notification read. */
    suspend fun markRead(uid: String, id: String) {
        db.notifications().markReadLocally(uid, id)
        firebase.firestore.document("users/$uid/notifications/$id")
            .update(mapOf("read" to true, "readAt" to FieldValue.serverTimestamp()))
    }

    /**
     * Shows a system notification for unread entries not yet shown on this
     * device. Entries older than three days are only listed in the inbox.
     */
    suspend fun postNew(uid: String) {
        val cutoff = System.currentTimeMillis() - 3L * 24 * 60 * 60 * 1000
        val dao = db.notifications()
        val posted = dao.postedIds(uid).toSet()
        val fresh = mutableListOf<String>()
        for (n in dao.snapshot(uid)) {
            if (n.id in posted || n.read) continue
            if (n.createdAtMillis >= cutoff) notifier.serverNotification(n)
            fresh += n.id
        }
        if (fresh.isNotEmpty()) dao.markPosted(uid, fresh)
    }
}
