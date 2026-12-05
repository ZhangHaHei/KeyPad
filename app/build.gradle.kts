plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.keypad"
    compileSdk = 36
    buildToolsVersion = "35.0.0"
    defaultConfig {
        applicationId = "com.keypad"
        minSdk = 28
        // M0 is a sideloaded hardware probe. Raise after edge-to-edge/large-screen validation.
        targetSdk = 34
        versionCode = 5
        versionName = "0.2.2-drag"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildTypes { release { isMinifyEnabled = false } }
    buildFeatures { buildConfig = true }
}
kotlin { jvmToolchain(17) }
dependencies { testImplementation("junit:junit:4.13.2") }
