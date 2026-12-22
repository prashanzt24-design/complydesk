package com.complydesk.app.core

import android.content.Context
import com.complydesk.app.BuildConfig
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreSettings
import com.google.firebase.firestore.memoryCacheSettings
import com.google.firebase.functions.FirebaseFunctions
import com.google.firebase.storage.FirebaseStorage

/** Firebase project settings; by default from BuildConfig (local.properties). */
data class FirebaseConfig(
    val projectId: String = BuildConfig.FIREBASE_PROJECT_ID,
    val apiKey: String = BuildConfig.FIREBASE_API_KEY,
    val appId: String = BuildConfig.FIREBASE_APP_ID,
    val storageBucket: String = BuildConfig.FIREBASE_STORAGE_BUCKET,
    val senderId: String = BuildConfig.FIREBASE_SENDER_ID,
    val functionsRegion: String = BuildConfig.FUNCTIONS_REGION,
    val useEmulators: Boolean = BuildConfig.USE_EMULATORS,
    val emulatorHost: String = BuildConfig.EMULATOR_HOST,
    val storageEmulatorPort: Int = 9199,
)

/**
 * Initialises Firebase from BuildConfig values (local.properties) rather than
 * google-services.json, so no project credentials live in the repository.
 */
class FirebaseProvider(context: Context, config: FirebaseConfig = FirebaseConfig()) {
    val configured: Boolean = config.projectId.isNotBlank() && config.apiKey.isNotBlank() && config.appId.isNotBlank()

    /**
     * Cloud Messaging needs a real project and its sender ID; there is no FCM emulator,
     * so push is off with the emulators and the app relies on its listeners instead.
     */
    val pushEnabled: Boolean = configured && config.senderId.isNotBlank() && !config.useEmulators

    val app: FirebaseApp = FirebaseApp.getApps(context).firstOrNull() ?: FirebaseApp.initializeApp(
        context,
        FirebaseOptions.Builder()
            .setProjectId(config.projectId.ifBlank { "complydesk-unconfigured" })
            .setApiKey(config.apiKey.ifBlank { "unconfigured" })
            .setApplicationId(config.appId.ifBlank { "1:0:android:0" })
            .setStorageBucket(config.storageBucket.ifBlank { null })
            .setGcmSenderId(config.senderId.ifBlank { null })
            .build(),
    )

    val auth: FirebaseAuth = FirebaseAuth.getInstance(app)
    val firestore: FirebaseFirestore = FirebaseFirestore.getInstance(app)
    val functions: FirebaseFunctions = FirebaseFunctions.getInstance(app, config.functionsRegion)
    val storage: FirebaseStorage = FirebaseStorage.getInstance(app)

    init {
        if (config.useEmulators) {
            val host = config.emulatorHost
            auth.useEmulator(host, 9099)
            firestore.useEmulator(host, 8080)
            functions.useEmulator(host, 5001)
            storage.useEmulator(host, config.storageEmulatorPort)
        }
        // Room is the offline store (see data/local); Firestore keeps only a memory cache.
        firestore.firestoreSettings = FirebaseFirestoreSettings.Builder()
            .setLocalCacheSettings(memoryCacheSettings {})
            .build()
    }
}
