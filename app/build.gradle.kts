import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val releaseSigningFile = providers.environmentVariable("KEYPAD_SIGNING_PROPERTIES").orNull?.let { file(it) }
    ?: file("${System.getProperty("user.home")}/.keypad/signing/release-signing.properties")
val releaseSigning = Properties().apply {
    if (releaseSigningFile.isFile) releaseSigningFile.inputStream().use { load(it) }
}
val hasReleaseSigning = listOf("storeFile", "storePassword", "keyAlias", "keyPassword")
    .all { !releaseSigning.getProperty(it).isNullOrBlank() }

android {
    namespace = "com.keypad"
    compileSdk = 36
    buildToolsVersion = "35.0.0"
    defaultConfig {
        applicationId = "com.keypad"
        minSdk = 28
        // M0 is a sideloaded hardware probe. Raise after edge-to-edge/large-screen validation.
        targetSdk = 34
        versionCode = 47
        versionName = "1.10.11"
        manifestPlaceholders["appLabel"] = "KeyPad"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    signingConfigs {
        if (hasReleaseSigning) create("release") {
            storeFile = file(releaseSigning.getProperty("storeFile"))
            storeType = releaseSigning.getProperty("storeType", "PKCS12")
            storePassword = releaseSigning.getProperty("storePassword")
            keyAlias = releaseSigning.getProperty("keyAlias")
            keyPassword = releaseSigning.getProperty("keyPassword")
        }
    }
    buildTypes {
        // Keep local development separate from production data.
        debug { applicationIdSuffix = ".dev"; manifestPlaceholders["appLabel"] = "KeyPad（调试）" }
        release {
            isMinifyEnabled = false
            isDebuggable = false
            if (hasReleaseSigning) signingConfig = signingConfigs.getByName("release")
        }
    }
    buildFeatures { buildConfig = true }
}
tasks.matching { it.name == "assembleRelease" }.configureEach {
    doFirst {
        check(hasReleaseSigning) {
            "Release signing is missing. Configure ~/.keypad/signing/release-signing.properties or KEYPAD_SIGNING_PROPERTIES."
        }
    }
}
kotlin { jvmToolchain(17) }
dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
    testImplementation("junit:junit:4.13.2")
}
