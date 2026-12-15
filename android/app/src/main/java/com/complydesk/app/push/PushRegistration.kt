package com.complydesk.app.push

import android.content.Context
import android.util.Log
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.complydesk.app.BuildConfig
import com.complydesk.app.ComplyDeskApp
import com.google.firebase.functions.FirebaseFunctionsException
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.tasks.await
import java.util.concurrent.TimeUnit

/** Keeps this device's Cloud Messaging token registered with the backend for the signed-in user. */
object PushRegistration {
    private const val WORK = "complydesk-push-register"
    private const val TAG = "ComplyDeskPush"

    /** Register (again) once there is a connection: after sign-in and whenever FCM rotates the token. */
    fun schedule(context: Context) {
        val request = OneTimeWorkRequestBuilder<RegisterDeviceWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(WORK, ExistingWorkPolicy.REPLACE, request)
    }

    /**
     * On sign-out: stop registration and delete the token, so the server's next send to it
     * fails as unregistered and the record is pruned. Best effort; if it cannot reach FCM,
     * the app still drops pushes addressed to anyone but the signed-in user, and the next
     * sign-in on this device moves the token to the new user.
     */
    suspend fun unregister(context: Context) {
        WorkManager.getInstance(context).cancelUniqueWork(WORK)
        try {
            FirebaseMessaging.getInstance().deleteToken().await()
        } catch (e: Exception) {
            Log.w(TAG, "Could not delete the push token: ${e.message}")
        }
    }

    internal const val LOG_TAG = TAG
}

class RegisterDeviceWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val c = (applicationContext as ComplyDeskApp).container
        if (!c.firebase.pushEnabled || c.firebase.auth.currentUser == null) return Result.success()
        return try {
            val token = FirebaseMessaging.getInstance().token.await()
            c.api.registerDevice(token, BuildConfig.VERSION_NAME)
            Result.success()
        } catch (e: FirebaseFunctionsException) {
            when (e.code) {
                // The server refused (signed out meanwhile, deactivated, bad token): retrying cannot help.
                FirebaseFunctionsException.Code.UNAUTHENTICATED,
                FirebaseFunctionsException.Code.PERMISSION_DENIED,
                FirebaseFunctionsException.Code.INVALID_ARGUMENT,
                FirebaseFunctionsException.Code.NOT_FOUND,
                -> {
                    Log.w(PushRegistration.LOG_TAG, "Device registration refused: ${e.code} ${e.message}")
                    Result.failure()
                }
                else -> retry(e)
            }
        } catch (e: Exception) {
            retry(e)
        }
    }

    private fun retry(e: Exception): Result {
        Log.w(PushRegistration.LOG_TAG, "Device registration failed (attempt ${runAttemptCount + 1}): ${e.message}")
        return if (runAttemptCount < 10) Result.retry() else Result.failure()
    }
}
