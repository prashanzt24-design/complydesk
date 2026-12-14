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

/**
 * Initialises Firebase from BuildConfig values (local.properties) rather than
 * google-services.json, so no project credentials live in the repository.
 */
class FirebaseProvider(context: Context) {
    val configured: Boolean = BuildConfig.FIREBASE_PROJECT_ID.isNotBlank() &&
        BuildConfig.FIREBASE_API_KEY.isNotBlank() && BuildConfig.FIREBASE_APP_ID.isNotBlank()

    val app: FirebaseApp = FirebaseApp.getApps(context).firstOrNull() ?: FirebaseApp.initializeApp(
        context,
        FirebaseOptions.Builder()
            .setProjectId(BuildConfig.FIREBASE_PROJECT_ID.ifBlank { "complydesk-unconfigured" })
            .setApiKey(BuildConfig.FIREBASE_API_KEY.ifBlank { "unconfigured" })
            .setApplicationId(BuildConfig.FIREBASE_APP_ID.ifBlank { "1:0:android:0" })
            .setStorageBucket(BuildConfig.FIREBASE_STORAGE_BUCKET.ifBlank { null })
            .build(),
    )

    val auth: FirebaseAuth = FirebaseAuth.getInstance(app)
    val firestore: FirebaseFirestore = FirebaseFirestore.getInstance(app)
    val functions: FirebaseFunctions = FirebaseFunctions.getInstance(app, BuildConfig.FUNCTIONS_REGION)
    val storage: FirebaseStorage = FirebaseStorage.getInstance(app)

    init {
        if (BuildConfig.USE_EMULATORS) {
            val host = BuildConfig.EMULATOR_HOST
            auth.useEmulator(host, 9099)
            firestore.useEmulator(host, 8080)
            functions.useEmulator(host, 5001)
            storage.useEmulator(host, 9199)
        }
        // Room is the offline store (see data/local); Firestore keeps only a memory cache.
        firestore.firestoreSettings = FirebaseFirestoreSettings.Builder()
            .setLocalCacheSettings(memoryCacheSettings {})
            .build()
    }
}
