plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "com.shadylake.atlaswake"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.shadylake.atlaswake"
        minSdk = 26
        targetSdk = 35
        versionCode = 2
        versionName = "0.8.1-diagnostic"
    }
    buildTypes {
        debug { applicationIdSuffix = ".diagnostics" }
        release { isMinifyEnabled = false }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
dependencies {
    // Local ONNX model executes on the tablet. Do not use Android SpeechRecognizer
    // for standby listening: it can rely on remote recognition services.
    implementation("com.github.msnilsen:openwakeword-android:0.1.0")
}
