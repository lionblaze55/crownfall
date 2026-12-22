// The Android app: a full-screen WebView showing the game, plus the two things a web page can't do
// itself: LAN sockets and installing updates. The game is built from src/ by build.py on every build.
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The version comes from VERSION in src/data.js, so there's one place to change it.
// 1.8.0 becomes version code 10800.
val gameVersion = Regex("const VERSION = '([0-9.]+)'").find(rootProject.file("src/data.js").readText())!!.groupValues[1]
val gameVersionCode = gameVersion.split('.').map { it.toInt() }.let { (major, minor, patch) -> major * 10000 + minor * 100 + patch }

/** Runs build.py and puts index.html where the app's assets are picked up. */
val buildGame by tasks.registering(Exec::class) {
    val out = layout.buildDirectory.dir("game")
    inputs.dir(rootProject.file("src"))
    inputs.file(rootProject.file("build.py"))
    outputs.dir(out)
    commandLine("python3", rootProject.file("build.py").path, out.get().asFile.path)
}

android {
    namespace = "com.crownfall.game"
    compileSdk = 35

    defaultConfig {
        // Don't change the id: Android would treat it as a different app, without the old saves.
        applicationId = "com.crownfall.game"
        minSdk = 24
        targetSdk = 34
        versionCode = gameVersionCode
        versionName = gameVersion
    }

    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("game"))

    // Release signing. The keystore comes through environment variables (from tools/drop-release.sh,
    // or repository secrets on GitHub). Without them release builds use the debug key, so they still
    // install, but not over a real release. See docs/Releasing.md.
    val ksFile = System.getenv("CROWNFALL_KEYSTORE")?.let { file(it) }?.takeIf { it.exists() }
    signingConfigs {
        if (ksFile != null) create("release") {
            storeFile = ksFile
            storePassword = System.getenv("CROWNFALL_KEYSTORE_PASSWORD")
            keyAlias = System.getenv("CROWNFALL_KEY_ALIAS")
            keyPassword = System.getenv("CROWNFALL_KEY_PASSWORD")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

tasks.named("preBuild") { dependsOn(buildGame) }

dependencies {
    // FileProvider, which hands a downloaded update to Android's installer
    implementation("androidx.core:core:1.13.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303") // Android's org.json is only a stub in unit tests
}
