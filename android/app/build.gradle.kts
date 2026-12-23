plugins { id("com.android.application") }

// One version for the computer and the phone.
val ours = providers.fileContents(rootProject.layout.projectDirectory.file("../Cargo.toml")).asText.get().lines().first { it.startsWith("version = ") }.substringAfter('"').substringBefore('"')

android {
    namespace = "com.dotmoon.pallow"
    compileSdk { version = release(36) { minorApiLevel = 1 } }
    defaultConfig {
        applicationId = "com.dotmoon.pallow"
        minSdk = 30
        targetSdk = 36
        versionCode = ours.split(".").fold(0) { all, n -> all * 100 + n.toInt() }
        versionName = ours
        // Both are public by design. Row Level Security protects the data.
        buildConfigField("String", "SERVER", "\"https://fylqlenmittrkeksbmyw.supabase.co\"")
        buildConfigField("String", "KEY", "\"sb_publishable_Y5QWrq6JsFb824tDzddhzQ_rqTtEWPU\"")
    }
    signingConfigs {
        // Whoever holds this key can update the app, so it is never in the repository.
        create("ours") {
            providers.environmentVariable("PALLOW_KEYSTORE").orNull?.let {
                storeFile = file(it)
                storePassword = System.getenv("PALLOW_KEYSTORE_PASSWORD")
                keyAlias = "pallow"
                keyPassword = storePassword
            }
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "keep.pro")
            signingConfig = signingConfigs[if (System.getenv("PALLOW_KEYSTORE") != null) "ours" else "debug"]
        }
        debug {
            // Only the test build can be pointed at a test server.
            providers.gradleProperty("server").orNull?.let { buildConfigField("String", "SERVER", "\"$it\"") }
        }
    }
    // The pages are the same ones the computer shows.
    sourceSets["main"].assets.directories += "../../ui"
    buildFeatures { buildConfig = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    testOptions { unitTests.isReturnDefaultValues = true }
}

dependencies {
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20260814")
}
