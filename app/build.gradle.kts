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
        versionCode = 38
        versionName = "1.10.2"
        manifestPlaceholders["appLabel"] = "KeyPad 验证版"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildTypes {
        // Debug keeps a .dev applicationId so a test build can coexist with the release app.
        debug { applicationIdSuffix = ".dev"; manifestPlaceholders["appLabel"] = "KeyPad 验证版 DEV" }
        release { isMinifyEnabled = false }
    }
    buildFeatures { buildConfig = true }
}
kotlin { jvmToolchain(17) }
dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
    testImplementation("junit:junit:4.13.2")
}
