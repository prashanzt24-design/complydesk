package com.complydesk.app.push

import com.complydesk.app.ComplyDeskApp
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull

/** Receives the backend's data-only pushes and token rotations. */
class PushService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        val c = (application as ComplyDeskApp).container
        if (c.firebase.pushEnabled && c.firebase.auth.currentUser != null) PushRegistration.schedule(this)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val c = (application as ComplyDeskApp).container
        if (!c.firebase.pushEnabled) return
        val n = PushPayload.parse(message.data, c.firebase.auth.currentUser?.uid, System.currentTimeMillis()) ?: return
        // Called on a background thread with a short time budget; Room needs only milliseconds.
        runBlocking { withTimeoutOrNull(8_000) { c.notificationRepository.receivePush(n) } }
    }
}
