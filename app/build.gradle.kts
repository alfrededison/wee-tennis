plugins {
    id("com.android.application")
}

// The release key is kept out of the project: the keystore in ~/.android, its password in the macOS
// Keychain (see "Release" in docs/DEVELOPMENT.md). Elsewhere, both can be given in the environment. Without a
// keystore a release build comes out unsigned, and only a release build asks for the password.
val releaseKeystore = file(
    System.getenv("PING_SWING_KEYSTORE") ?: "${System.getProperty("user.home")}/.android/ping-swing-release.jks"
)
val signRelease = releaseKeystore.exists() && gradle.startParameter.taskNames.any { it.contains("release", ignoreCase = true) }

fun releasePassword(): String = System.getenv("PING_SWING_KEYSTORE_PASSWORD")
    ?: providers.exec {
        commandLine("security", "find-generic-password", "-s", "ping-swing-release", "-w")
    }.standardOutput.asText.get().trim()

// Set by .github/workflows/release.yml, one higher at each run: an update has to have a higher version code
// than what it replaces. A build made by hand has none.
val ciBuild = System.getenv("PING_SWING_BUILD")?.toInt()

android {
    namespace = "dev.pingswing.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "dev.pingswing.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 5 + (ciBuild ?: 0)
        versionName = "3.0" + (ciBuild?.let { ".$it" } ?: "")
    }

    if (signRelease) {
        val key = signingConfigs.create("release") {
            storeFile = releaseKeystore
            storePassword = releasePassword()
            keyAlias = "ping-swing"
            keyPassword = storePassword
        }
        buildTypes.getByName("release").signingConfig = key
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// A signed release is also put in dist/, under a name that says what it is.
val dist = tasks.register<Copy>("dist") {
    from(layout.buildDirectory.dir("outputs/apk/release")) { include("app-release.apk") }
    into(rootProject.layout.projectDirectory.dir("dist"))
    rename { "ping-swing-${android.defaultConfig.versionName}.apk" }
}
tasks.matching { it.name == "assembleRelease" }.configureEach { finalizedBy(dist) }

dependencies {
    implementation("com.squareup.okhttp3:okhttp:4.12.0")                    // the games (PageStore), and the link to a room (RoomLink)
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")          // scans the room's QR code
    implementation("androidx.core:core:1.16.0")        // the scanner crashes without it, and does not bring it along
    testImplementation("junit:junit:4.13.2")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
    testImplementation("org.json:json:20240303")       // the real one: android.jar's is a stub
}
