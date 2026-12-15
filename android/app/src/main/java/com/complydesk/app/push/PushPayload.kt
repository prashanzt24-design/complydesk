package com.complydesk.app.push

import com.complydesk.app.data.local.NotificationEntity

/**
 * Reads the data-only message built by the backend (functions/src/domain/push.ts).
 * Firestore stays the source of truth: the push only shows the notification
 * sooner; the live listener later replaces the entry with the server copy.
 */
object PushPayload {
    /**
     * The notification for [signedInUid], or null when the message is malformed or
     * addressed to someone else (a token can briefly outlive a sign-out, e.g. offline).
     */
    fun parse(data: Map<String, String>, signedInUid: String?, nowMillis: Long): NotificationEntity? {
        val uid = data["uid"]?.takeIf { it.isNotBlank() } ?: return null
        if (signedInUid == null || uid != signedInUid) return null
        val id = data["notificationId"]?.takeIf { it.isNotBlank() } ?: return null
        val title = data["title"].orEmpty()
        val body = data["body"].orEmpty()
        if (title.isBlank() && body.isBlank()) return null
        return NotificationEntity(
            uid = uid,
            id = id,
            type = data["type"]?.takeIf { it.isNotBlank() } ?: "SYSTEM",
            title = title,
            body = body,
            companyId = data["companyId"]?.takeIf { it.isNotBlank() },
            obligationId = data["obligationId"]?.takeIf { it.isNotBlank() },
            read = false,
            createdAtMillis = nowMillis,
            posted = false,
        )
    }
}
