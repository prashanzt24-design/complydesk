import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.ksp)
}

// Firebase settings come from local.properties (or -P / environment) so no
// project credentials are committed. See local.properties.example.
val localProps = Properties().apply {
    val f = rootProject.file("local.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
fun setting(key: String, default: String = ""): String =
    (project.findProperty(key) as String?)
        ?: localProps.getProperty(key)
        ?: System.getenv(key.uppercase().replace('.', '_'))
        ?: default
fun quoted(v: String) = "\"" + v.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

android {
    namespace = "com.complydesk.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.complydesk.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        buildConfigField("String", "FIREBASE_PROJECT_ID", quoted(setting("complydesk.firebase.projectId")))
        buildConfigField("String", "FIREBASE_API_KEY", quoted(setting("complydesk.firebase.apiKey")))
        buildConfigField("String", "FIREBASE_APP_ID", quoted(setting("complydesk.firebase.appId")))
        buildConfigField("String", "FIREBASE_STORAGE_BUCKET", quoted(setting("complydesk.firebase.storageBucket")))
        // Project number (Cloud Messaging sender ID); push notifications stay off while it is blank.
        buildConfigField("String", "FIREBASE_SENDER_ID", quoted(setting("complydesk.firebase.senderId")))
        buildConfigField("String", "FUNCTIONS_REGION", quoted(setting("complydesk.functions.region", "asia-south1")))
        buildConfigField("boolean", "USE_EMULATORS", setting("complydesk.useEmulators", "false"))
        buildConfigField("String", "EMULATOR_HOST", quoted(setting("complydesk.emulatorHost", "10.0.2.2")))
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    testOptions {
        unitTests.isReturnDefaultValues = true
        unitTests.isIncludeAndroidResources = true
        unitTests.all { test ->
            // End-to-end test against the local Firebase emulators: -Pcomplydesk.e2e=true
            test.systemProperty("complydesk.e2e", project.findProperty("complydesk.e2e") ?: "false")
            test.systemProperty("complydesk.e2e.host", project.findProperty("complydesk.e2e.host") ?: "127.0.0.1")
            test.systemProperty("complydesk.e2e.storagePort", project.findProperty("complydesk.e2e.storagePort") ?: "9199")
            // Optional Maven mirror for Robolectric's Android jars (-Probolectric.dependency.repo.url=...).
            project.findProperty("robolectric.dependency.repo.url")?.let { test.systemProperty("robolectric.dependency.repo.url", it) }
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

ksp {
    arg("room.schemaLocation", "$projectDir/schemas")
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.navigation.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.extended)
    debugImplementation(libs.androidx.compose.ui.tooling)
    // Hosts ComponentActivity for Compose UI tests (debug builds only).
    debugImplementation(libs.androidx.compose.ui.test.manifest)

    implementation(libs.androidx.room.runtime)
    implementation(libs.androidx.room.ktx)
    ksp(libs.androidx.room.compiler)
    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.androidx.datastore.preferences)

    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.auth)
    implementation(libs.firebase.firestore)
    implementation(libs.firebase.functions)
    implementation(libs.firebase.storage)
    implementation(libs.firebase.messaging)

    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.coroutines.play.services)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core)
    testImplementation(libs.androidx.work.testing)
    testImplementation(platform(libs.androidx.compose.bom))
    testImplementation(libs.androidx.compose.ui.test.junit4)
}
