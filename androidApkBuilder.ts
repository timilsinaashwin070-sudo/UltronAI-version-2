import zlib from 'zlib';

interface ZipEntryInput {
  name: string;
  content: string | Buffer;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZipArchive(entries: ZipEntryInput[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/^\/+/, ''), 'utf8');
    const rawBuf = Buffer.isBuffer(entry.content)
      ? entry.content
      : Buffer.from(entry.content, 'utf8');
    const compressedBuf = zlib.deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressedBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressedBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressedBuf.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressedBuf.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralDir.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, endRecord]);
}

function escapeKotlinString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function getUltronAndroidProjectFiles(params: {
  appUrl: string;
  wakeWord: string;
}): ZipEntryInput[] {
  const safeUrl = escapeKotlinString(params.appUrl.trim());
  const safeWake = escapeKotlinString(
    params.wakeWord.trim().toLowerCase().replace(/[^a-z0-9\s-]/g, '') || 'ultron'
  );

  return [
    {
      name: 'settings.gradle.kts',
      content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "UltronAssistant"
include(":app")
`,
    },
    {
      name: 'build.gradle.kts',
      content: `plugins {
    id("com.android.application") version "8.7.2" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}
`,
    },
    {
      name: 'gradle.properties',
      content: `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`,
    },
    {
      name: 'app/build.gradle.kts',
      content: `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.ultron.assistant"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.ultron.assistant"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
}
`,
    },
    {
      name: 'app/proguard-rules.pro',
      content: `-keepclassmembers class com.ultron.assistant.MainActivity$UltronNativeBridge { *; }
`,
    },
    {
      name: 'app/src/main/AndroidManifest.xml',
      content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.FLASHLIGHT" />
    <uses-permission android:name="android.permission.CALL_PHONE" />
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
    <uses-permission android:name="android.permission.ACCESS_NOTIFICATION_POLICY" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.CHANGE_WIFI_STATE" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />
    <uses-permission android:name="android.permission.BLUETOOTH_ADMIN" android:maxSdkVersion="30" />
    <uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
    <uses-permission android:name="android.permission.USE_FULL_SCREEN_INTENT" />
    <uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />
    <uses-permission android:name="android.permission.VIBRATE" />
    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />
    <uses-permission android:name="android.permission.USE_EXACT_ALARM" />
    <uses-permission
        android:name="android.permission.QUERY_ALL_PACKAGES"
        tools:ignore="QueryAllPackagesPermission" />
    <uses-permission
        android:name="android.permission.WRITE_SETTINGS"
        tools:ignore="ProtectedPermissions" />

    <application
        android:allowBackup="true"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.Ultron"
        android:usesCleartextTraffic="true">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTop"
            android:showWhenLocked="true"
            android:turnScreenOn="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.ASSIST" />
                <category android:name="android.intent.category.DEFAULT" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VOICE_COMMAND" />
                <category android:name="android.intent.category.DEFAULT" />
            </intent-filter>
        </activity>

        <service
            android:name=".UltronWakeService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="microphone" />

        <service
            android:name=".UltronVoiceInteractionService"
            android:exported="true"
            android:label="@string/app_name"
            android:permission="android.permission.BIND_VOICE_INTERACTION">
            <meta-data
                android:name="android.voice_interaction"
                android:resource="@xml/voice_interaction_service" />
            <intent-filter>
                <action android:name="android.service.voice.VoiceInteractionService" />
            </intent-filter>
        </service>

        <service
            android:name=".UltronVoiceSessionService"
            android:exported="true"
            android:permission="android.permission.BIND_VOICE_INTERACTION" />

        <service
            android:name=".UltronAccessibilityService"
            android:exported="false"
            android:label="@string/accessibility_label"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/accessibility_service_config" />
        </service>

        <receiver
            android:name=".BootReceiver"
            android:enabled="true"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.LOCKED_BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>

        <receiver
            android:name=".UltronTimerReceiver"
            android:enabled="true"
            android:exported="false">
            <intent-filter>
                <action android:name="com.ultron.assistant.ACTION_TIMER_EXPIRED" />
                <action android:name="com.ultron.assistant.ACTION_STOP_ALARM" />
            </intent-filter>
        </receiver>
    </application>
</manifest>
`,
    },
    {
      name: 'app/src/main/res/values/strings.xml',
      content: `<resources>
    <string name="app_name">Ultron</string>
    <string name="accessibility_label">Ultron Device Control Bridge</string>
</resources>
`,
    },
    {
      name: 'app/src/main/res/values/themes.xml',
      content: `<resources>
    <style name="Theme.Ultron" parent="Theme.MaterialComponents.DayNight.NoActionBar">
        <item name="android:statusBarColor">#070A10</item>
        <item name="android:navigationBarColor">#070A10</item>
        <item name="android:windowBackground">#070A10</item>
    </style>
</resources>
`,
    },
    {
      name: 'app/src/main/res/xml/voice_interaction_service.xml',
      content: `<voice-interaction-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:sessionService="com.ultron.assistant.UltronVoiceSessionService"
    android:recognitionService="com.ultron.assistant.UltronVoiceInteractionService"
    android:supportsAssist="true"
    android:supportsLaunchVoiceAssistFromKeyguard="true"
    android:supportsLocalInteraction="true" />
`,
    },
    {
      name: 'app/src/main/res/xml/accessibility_service_config.xml',
      content: `<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeAllMask"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagDefault|flagRetrieveInteractiveWindows"
    android:canPerformGestures="true"
    android:canRetrieveWindowContent="true"
    android:canTakeScreenshot="true"
    android:notificationTimeout="100" />
`,
    },
    {
      name: 'app/src/main/java/com/ultron/assistant/UltronConfig.kt',
      content: `package com.ultron.assistant

object UltronConfig {
    const val APP_URL = "${safeUrl}"
    const val DEFAULT_WAKE_WORD = "${safeWake}"
    const val PREFS_NAME = "ultron_native_prefs"
    const val KEY_WAKE_WORD = "wake_word"
    const val KEY_BACKGROUND_ENABLED = "bg_wake_enabled"
}
`,
    },
    {
      name: 'app/src/main/java/com/ultron/assistant/MainActivity.kt',
      content: `package com.ultron.assistant

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.KeyguardManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.SearchManager
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.media.AudioManager
import android.media.ToneGenerator
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.MediaStore
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.KeyEvent
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.lang.ref.WeakReference
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity(), TextToSpeech.OnInitListener {

    companion object {
        @Volatile
        private var activeInstance: WeakReference<MainActivity>? = null

        fun notifyTimerStoppedFromNative() {
            activeInstance?.get()?.let { act ->
                act.mainHandler.post {
                    if (act.pageLoaded) {
                        act.webView.evaluateJavascript(
                            "window.__ultronNativeTimerStopped && window.__ultronNativeTimerStopped();",
                            null
                        )
                    }
                }
            }
        }
    }

    private lateinit var webView: WebView
    private var tts: TextToSpeech? = null
    private var ttsReady = false

    private val mainHandler = Handler(Looper.getMainLooper())
    private var nativeRecognizer: SpeechRecognizer? = null

    @Volatile
    private var isResumed = false

    @Volatile
    private var pageLoaded = false

    @Volatile
    private var nativeListeningRequested = false

    @Volatile
    private var nativeListeningActive = false

    @Volatile
    private var nativeContinuousMode = true

    @Volatile
    private var nativeListenLang = "en-US"

    @Volatile
    private var isTtsSpeaking = false

    @Volatile
    private var pendingWakeCommand: String? = null

    @Volatile
    private var pendingWakeArmed: Boolean = false

    @Volatile
    private var pendingLockedCommand: String? = null

    @Volatile
    private var pendingLockedArmed: Boolean = false

    @Volatile
    private var awaitingVoicePassword: Boolean = false

    @Volatile
    private var attemptingKeyguardUnlock: Boolean = false

    @Volatile
    private var waitingForManualUnlock: Boolean = false

    @Volatile
    private var manualUnlockExpiresAtMs: Long = 0L

    @Volatile
    private var passwordRetryCount: Int = 0

    @Volatile
    private var passwordListenRetries: Int = 0

    @Volatile
    private var startPasswordListenAfterTts: Boolean = false

    @Volatile
    private var pendingNativeSpeakText: String? = null

    @Volatile
    private var pendingNativeSpeakListenPasswordAfter: Boolean = false

    @Volatile
    private var unlockedDispatchDone: Boolean = false

    private var userPresentRegistered = false

    private val userPresentReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == Intent.ACTION_USER_PRESENT) {
                mainHandler.post { handleDeviceUnlocked() }
            }
        }
    }

    private val unlockWatchdogRunnable = Runnable {
        if (attemptingKeyguardUnlock) {
            val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
            if (km?.isKeyguardLocked == false) {
                handleDeviceUnlocked()
            } else {
                val status = UltronAccessibilityService.lastUnlockStatus
                handleAccessibilityUnlockStatus(
                    if (status == UltronAccessibilityService.UNLOCK_STATUS_SUBMITTED) {
                        UltronAccessibilityService.UNLOCK_STATUS_SUBMITTED
                    } else {
                        UltronAccessibilityService.UNLOCK_STATUS_BLOCKED
                    }
                )
            }
        }
    }

    private val ttsInitPasswordFallbackRunnable = Runnable {
        if (awaitingVoicePassword && !isTtsSpeaking && !nativeListeningActive) {
            startPasswordVoiceCapture()
        }
    }

    private fun isLockFlowActive(): Boolean = awaitingVoicePassword || attemptingKeyguardUnlock

    private val restartNativeListenRunnable = Runnable {
        if (isResumed && nativeListeningRequested && !isTtsSpeaking && !isLockFlowActive()) {
            startNativeListeningInternal(nativeListenLang, nativeContinuousMode)
        }
    }

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        if (results[Manifest.permission.RECORD_AUDIO] == true) {
            startWakeService()
            if (isResumed && (nativeListeningRequested || pendingWakeArmed)) {
                scheduleNativeListenRestart(150)
            }
        }
        promptOverlayIfNeeded()
        promptBatteryOptimizationIfNeeded()
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            ttsReady = true
            tts?.language = Locale("en", "US")
            tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {
                    isTtsSpeaking = true
                }

                override fun onDone(utteranceId: String?) {
                    handleTtsFinished()
                }

                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    handleTtsFinished()
                }

                override fun onError(utteranceId: String?, errorCode: Int) {
                    handleTtsFinished()
                }
            })
            val queuedText = pendingNativeSpeakText
            val queuedListenPwd = pendingNativeSpeakListenPasswordAfter
            if (!queuedText.isNullOrBlank()) {
                pendingNativeSpeakText = null
                pendingNativeSpeakListenPasswordAfter = false
                speakNativeSystem(queuedText, listenPasswordAfter = queuedListenPwd)
            }
        }
    }

    private fun handleTtsFinished() {
        isTtsSpeaking = false
        mainHandler.post {
            if (startPasswordListenAfterTts) {
                startPasswordListenAfterTts = false
                mainHandler.removeCallbacks(ttsInitPasswordFallbackRunnable)
                if (awaitingVoicePassword) {
                    startPasswordVoiceCapture()
                }
                return@post
            }
            if (isLockFlowActive()) {
                return@post
            }
            if (pageLoaded) {
                webView.evaluateJavascript("window.__ultronNativeTtsDone && window.__ultronNativeTtsDone();", null)
            }
            if (isResumed && nativeListeningRequested && !nativeListeningActive) {
                scheduleNativeListenRestart(180)
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        activeInstance = WeakReference(this)
        tts = TextToSpeech(this, this)

        if (!userPresentRegistered) {
            runCatching {
                registerReceiver(userPresentReceiver, IntentFilter(Intent.ACTION_USER_PRESENT))
                userPresentRegistered = true
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            )
        }

        webView = WebView(this)
        setContentView(webView)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            setGeolocationEnabled(true)
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(true)
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            userAgentString = userAgentString.replace("; wv", "")
        }

        webView.addJavascriptInterface(UltronNativeBridge(this), "UltronNative")

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread { request.grant(request.resources) }
            }

            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?
            ) {
                runOnUiThread {
                    val hasLoc =
                        ContextCompat.checkSelfPermission(
                            this@MainActivity,
                            Manifest.permission.ACCESS_FINE_LOCATION
                        ) == PackageManager.PERMISSION_GRANTED ||
                            ContextCompat.checkSelfPermission(
                                this@MainActivity,
                                Manifest.permission.ACCESS_COARSE_LOCATION
                            ) == PackageManager.PERMISSION_GRANTED
                    callback?.invoke(origin, hasLoc, false)
                    if (!hasLoc) {
                        requestAllRuntimePermissions()
                    }
                }
            }

            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: android.os.Message?
            ): Boolean {
                val popupView = WebView(this@MainActivity).apply {
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.userAgentString = settings.userAgentString.replace("; wv", "")
                }
                val dialog = android.app.Dialog(this@MainActivity, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
                dialog.setContentView(popupView)
                popupView.webChromeClient = object : WebChromeClient() {
                    override fun onCloseWindow(window: WebView?) {
                        dialog.dismiss()
                    }
                }
                popupView.webViewClient = WebViewClient()
                dialog.show()
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                transport.webView = popupView
                resultMsg.sendToTarget()
                return true
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                pageLoaded = true
                dispatchPendingWakeToJs()
            }

            override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                if (url.isNullOrBlank()) return false
                if (url.startsWith("intent:")) {
                    return try {
                        val parsed = Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
                        if (parsed.resolveActivity(packageManager) != null) {
                            startActivity(parsed)
                            true
                        } else {
                            val fallback = parsed.getStringExtra("browser_fallback_url")
                            if (!fallback.isNullOrBlank()) {
                                view?.loadUrl(fallback)
                                true
                            } else {
                                false
                            }
                        }
                    } catch (_: Exception) {
                        false
                    }
                }
                if (url.startsWith("tel:") || url.startsWith("sms:") || url.startsWith("mailto:") || url.startsWith("spotify:")) {
                    return try {
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                        true
                    } catch (_: Exception) {
                        false
                    }
                }
                return false
            }
        }

        handleIncomingIntent(intent, fromNewIntent = false)
        requestAllRuntimePermissions()
        webView.loadUrl(UltronConfig.APP_URL)
    }

    override fun onResume() {
        super.onResume()
        isResumed = true
        runCatching {
            val nm = getSystemService(NotificationManager::class.java)
            nm?.cancel(UltronWakeService.WAKE_LAUNCH_NOTIFICATION_ID)
        }
        UltronWakeService.setForegroundActive(this, true)
        val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
        if (km?.isKeyguardLocked == false &&
            (waitingForManualUnlock || attemptingKeyguardUnlock || awaitingVoicePassword)
        ) {
            handleDeviceUnlocked()
            return
        }
        if (nativeListeningRequested && !isTtsSpeaking && !isLockFlowActive()) {
            scheduleNativeListenRestart(240)
        }
    }

    override fun onPause() {
        isResumed = false
        if (!awaitingVoicePassword) {
            stopNativeListeningInternal(keepRequestedFlag = true)
        }
        UltronWakeService.setForegroundActive(this, false)
        super.onPause()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingIntent(intent, fromNewIntent = true)
    }

    private fun handleIncomingIntent(intent: Intent?, fromNewIntent: Boolean) {
        val voiceCmd = intent?.getStringExtra("voiceCommand")?.trim().orEmpty()
        val wakeArmed = intent?.getBooleanExtra("wakeArmed", false) == true
        val lockedAtWake = intent?.getBooleanExtra("lockedAtWake", false) == true

        val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
        val isLockedNow = km?.isKeyguardLocked == true
        val isSecureLock = km?.isKeyguardSecure == true

        if ((voiceCmd.isNotEmpty() || wakeArmed) && (isLockedNow || (lockedAtWake && isLockedNow))) {
            pendingLockedCommand = voiceCmd.ifEmpty { null }
            pendingLockedArmed = wakeArmed && voiceCmd.isEmpty()
            pendingWakeCommand = null
            pendingWakeArmed = false
            unlockedDispatchDone = false

            if (!isSecureLock) {
                awaitingVoicePassword = false
                attemptingKeyguardUnlock = true
                requestDismissKeyguardForUnlock()
                return
            }

            awaitingVoicePassword = true
            attemptingKeyguardUnlock = false
            waitingForManualUnlock = false
            passwordRetryCount = 0
            passwordListenRetries = 0
            stopNativeListeningInternal(keepRequestedFlag = true)
            mainHandler.removeCallbacks(ttsInitPasswordFallbackRunnable)
            mainHandler.postDelayed(ttsInitPasswordFallbackRunnable, 3800L)
            speakNativeSystem("What's the password, sir?", listenPasswordAfter = true)
            return
        }

        if (voiceCmd.isNotEmpty()) {
            pendingWakeCommand = voiceCmd
            pendingWakeArmed = false
        } else if (wakeArmed) {
            pendingWakeArmed = true
            playQuickWakeTone()
            nativeListeningRequested = true
            nativeContinuousMode = true
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) ==
                PackageManager.PERMISSION_GRANTED
            ) {
                scheduleNativeListenRestart(80)
            }
        }

        if (fromNewIntent && pageLoaded) {
            dispatchPendingWakeToJs()
        }
    }

    private fun speakNativeSystem(text: String, listenPasswordAfter: Boolean = false) {
        if (text.isBlank()) return
        mainHandler.post {
            val engine = tts
            if (engine == null || !ttsReady) {
                pendingNativeSpeakText = text
                pendingNativeSpeakListenPasswordAfter = listenPasswordAfter
                return@post
            }
            isTtsSpeaking = true
            startPasswordListenAfterTts = listenPasswordAfter
            stopNativeListeningInternal(keepRequestedFlag = true)
            engine.setLanguage(Locale("en", "US"))
            val voices = engine.voices?.filter {
                it.locale.language.equals("en", ignoreCase = true)
            }.orEmpty()
            val preferredTokens = listOf(
                "ryan", "andrew", "brian", "guy", "christopher", "eric",
                "daniel", "davis", "tony", "jason", "mark", "david",
                "male", "-m-", "rishi", "hemant", "iol", "iom", "tpd", "rjs"
            )
            val femaleTokens = listOf("female", "-f-", "samantha", "victoria", "karen", "serena")
            val maleVoice = voices.firstOrNull { voice ->
                val n = voice.name.lowercase()
                preferredTokens.any { n.contains(it) } && femaleTokens.none { n.contains(it) }
            }
            if (maleVoice != null) {
                engine.voice = maleVoice
            }
            engine.setPitch(0.72f)
            engine.setSpeechRate(1.08f)
            engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "ultron_lock_utt")
        }
    }

    private fun startPasswordVoiceCapture() {
        if (!awaitingVoicePassword) return
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED ||
            !SpeechRecognizer.isRecognitionAvailable(this)
        ) {
            awaitingVoicePassword = false
            waitingForManualUnlock = true
            manualUnlockExpiresAtMs = System.currentTimeMillis() + 90_000L
            speakNativeSystem("Please unlock the screen, sir. I'll run your task right after.")
            requestDismissKeyguardForUnlock()
            return
        }

        mainHandler.post {
            if (!awaitingVoicePassword || isTtsSpeaking) return@post
            runCatching {
                nativeRecognizer?.cancel()
                nativeRecognizer?.destroy()
            }
            nativeRecognizer = null

            try {
                nativeRecognizer = SpeechRecognizer.createSpeechRecognizer(this).apply {
                    setRecognitionListener(object : RecognitionListener {
                        override fun onReadyForSpeech(params: Bundle?) {
                            nativeListeningActive = true
                        }
                        override fun onBeginningOfSpeech() {}
                        override fun onRmsChanged(rmsdB: Float) {}
                        override fun onBufferReceived(buffer: ByteArray?) {}
                        override fun onEndOfSpeech() {}
                        override fun onEvent(eventType: Int, params: Bundle?) {}
                        override fun onPartialResults(partialResults: Bundle?) {
                            // Never forward spoken password partials to WebView JS
                        }

                        override fun onResults(results: Bundle?) {
                            nativeListeningActive = false
                            if (!awaitingVoicePassword) return
                            val matches = results
                                ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                                .orEmpty()
                            handleSpokenPassword(matches)
                        }

                        override fun onError(error: Int) {
                            nativeListeningActive = false
                            if (!awaitingVoicePassword) return
                            if (passwordListenRetries < 2 &&
                                error != SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS
                            ) {
                                passwordListenRetries++
                                mainHandler.postDelayed({
                                    if (awaitingVoicePassword && !isTtsSpeaking) {
                                        startPasswordVoiceCapture()
                                    }
                                }, 450L)
                            } else {
                                awaitingVoicePassword = false
                                waitingForManualUnlock = true
                                manualUnlockExpiresAtMs = System.currentTimeMillis() + 90_000L
                                speakNativeSystem("I couldn't hear a password, sir. Please unlock on screen and I'll run your task.")
                                requestDismissKeyguardForUnlock()
                            }
                        }
                    })
                }
                val listenIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
                    putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-US")
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "en-US")
                    putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L)
                }
                nativeRecognizer?.startListening(listenIntent)
            } catch (_: Exception) {
                nativeListeningActive = false
                awaitingVoicePassword = false
                waitingForManualUnlock = true
                manualUnlockExpiresAtMs = System.currentTimeMillis() + 90_000L
                speakNativeSystem("Please unlock the screen, sir. I'll run your task right after.")
                requestDismissKeyguardForUnlock()
            }
        }
    }

    private fun wordsToDigits(raw: String): String? {
        val cleaned = raw.lowercase()
            .replace(Regex("[^a-z0-9\\\\s]"), " ")
            .trim()
        if (cleaned.isEmpty()) return null
        val tokens = cleaned.split(Regex("\\\\s+")).filter { it.isNotEmpty() }
        val map = mapOf(
            "zero" to "0", "oh" to "0", "o" to "0", "nil" to "0",
            "one" to "1", "won" to "1",
            "two" to "2", "to" to "2", "too" to "2",
            "three" to "3", "tree" to "3",
            "four" to "4", "for" to "4", "fore" to "4",
            "five" to "5",
            "six" to "6",
            "seven" to "7",
            "eight" to "8", "ate" to "8",
            "nine" to "9", "niner" to "9"
        )
        val out = StringBuilder()
        var i = 0
        while (i < tokens.size) {
            val tok = tokens[i]
            if ((tok == "double" || tok == "triple") && i + 1 < tokens.size) {
                val next = tokens[i + 1]
                val nextDigit = when {
                    next.length == 1 && next[0] in '0'..'9' -> next
                    next in map -> map[next]
                    else -> null
                }
                if (nextDigit == null) return null
                val repeatCount = if (tok == "double") 2 else 3
                repeat(repeatCount) { out.append(nextDigit) }
                i += 2
                continue
            }
            if (tok.all { it in '0'..'9' }) {
                out.append(tok)
            } else {
                val mapped = map[tok] ?: return null
                out.append(mapped)
            }
            i++
        }
        val result = out.toString()
        return if (result.length >= 3) result else null
    }

    private fun extractSpokenPassword(matches: List<String>): String {
        val prefixRegex = Regex(
            "^(?:my\\\\s+|the\\\\s+)?(?:password|pin|passcode|code|it)(?:\\\\s+is|'s)?\\\\s+|^unlock(?:\\\\s+with)?\\\\s+",
            RegexOption.IGNORE_CASE
        )
        val cleanedList = matches.map { raw ->
            raw.trim()
                .replace(prefixRegex, "")
                .trim(' ', ',', '.', '!', '?')
        }.filter { it.isNotEmpty() }

        for (candidate in cleanedList) {
            val digits = wordsToDigits(candidate)
            if (digits != null && digits.length in 4..12) {
                return digits
            }
        }
        for (candidate in cleanedList) {
            val digits = wordsToDigits(candidate)
            if (digits != null) {
                return digits
            }
        }
        return cleanedList.firstOrNull().orEmpty()
    }

    private fun handleSpokenPassword(matches: List<String>) {
        val primaryLower = matches.firstOrNull()?.trim()?.lowercase().orEmpty()
        val isCancel = Regex("^(?:cancel|never\\\\s*mind|stop|abort|forget\\\\s+it|no|exit)$")
            .matches(primaryLower)
        if (isCancel) {
            awaitingVoicePassword = false
            attemptingKeyguardUnlock = false
            waitingForManualUnlock = false
            pendingLockedCommand = null
            pendingLockedArmed = false
            UltronAccessibilityService.clearKeyguardUnlock()
            mainHandler.removeCallbacks(unlockWatchdogRunnable)
            speakNativeSystem("Cancelled, sir.")
            return
        }

        val secret = extractSpokenPassword(matches)
        if (secret.isEmpty()) {
            if (passwordListenRetries < 2) {
                passwordListenRetries++
                speakNativeSystem("I didn't catch that. What's the password, sir?", listenPasswordAfter = true)
            } else {
                awaitingVoicePassword = false
                waitingForManualUnlock = true
                manualUnlockExpiresAtMs = System.currentTimeMillis() + 90_000L
                speakNativeSystem("Please unlock the screen manually, sir. I'll run your task right after.")
                requestDismissKeyguardForUnlock()
            }
            return
        }

        if (!UltronAccessibilityService.isServiceActive()) {
            awaitingVoicePassword = false
            waitingForManualUnlock = true
            manualUnlockExpiresAtMs = System.currentTimeMillis() + 90_000L
            speakNativeSystem("Turn on Ultron Accessibility Service in Settings for automatic unlocking. Please unlock on screen, sir.")
            requestDismissKeyguardForUnlock()
            return
        }

        awaitingVoicePassword = false
        attemptingKeyguardUnlock = true
        mainHandler.removeCallbacks(unlockWatchdogRunnable)
        mainHandler.postDelayed(unlockWatchdogRunnable, 6800L)

        UltronAccessibilityService.queueKeyguardUnlock(secret) { status ->
            mainHandler.post { handleAccessibilityUnlockStatus(status) }
        }
        requestDismissKeyguardForUnlock()
    }

    private fun requestDismissKeyguardForUnlock() {
        mainHandler.post {
            val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
            if (km == null || !km.isKeyguardLocked) {
                handleDeviceUnlocked()
                return@post
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                runCatching {
                    km.requestDismissKeyguard(
                        this,
                        object : KeyguardManager.KeyguardDismissCallback() {
                            override fun onDismissSucceeded() {
                                mainHandler.post { handleDeviceUnlocked() }
                            }

                            override fun onDismissCancelled() {
                                mainHandler.post {
                                    if (attemptingKeyguardUnlock) {
                                        val stillLocked = km.isKeyguardLocked
                                        if (!stillLocked) {
                                            handleDeviceUnlocked()
                                        }
                                    }
                                }
                            }

                            override fun onDismissError() {
                                mainHandler.post {
                                    if (attemptingKeyguardUnlock) {
                                        handleAccessibilityUnlockStatus(UltronAccessibilityService.UNLOCK_STATUS_BLOCKED)
                                    }
                                }
                            }
                        }
                    )
                }
            } else {
                @Suppress("DEPRECATION")
                window.addFlags(WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD)
            }
        }
    }

    private fun handleAccessibilityUnlockStatus(status: String) {
        if (!attemptingKeyguardUnlock) return
        mainHandler.removeCallbacks(unlockWatchdogRunnable)
        val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
        if (km != null && !km.isKeyguardLocked) {
            handleDeviceUnlocked()
            return
        }
        UltronAccessibilityService.clearKeyguardUnlock()

        if (status == UltronAccessibilityService.UNLOCK_STATUS_UNLOCKED) {
            handleDeviceUnlocked()
            return
        }

        if (status == UltronAccessibilityService.UNLOCK_STATUS_SUBMITTED && passwordRetryCount < 1) {
            passwordRetryCount++
            attemptingKeyguardUnlock = false
            awaitingVoicePassword = true
            passwordListenRetries = 0
            runCatching {
                val reopen = Intent(this, MainActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                }
                startActivity(reopen)
            }
            mainHandler.postDelayed({
                if (awaitingVoicePassword) {
                    speakNativeSystem("That didn't unlock the phone. Please say the password again, sir.", listenPasswordAfter = true)
                }
            }, 350L)
            return
        }

        attemptingKeyguardUnlock = false
        waitingForManualUnlock = true
        manualUnlockExpiresAtMs = System.currentTimeMillis() + 90_000L
        if (status == UltronAccessibilityService.UNLOCK_STATUS_SUBMITTED) {
            speakNativeSystem("Still locked, sir. Please enter your password on screen and I'll complete your task right after.")
        } else {
            speakNativeSystem("Android blocked automatic entry on this lock screen. Please unlock manually, sir, and I'll run your task right after.")
        }
    }

    private fun handleDeviceUnlocked() {
        val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
        if (km?.isKeyguardLocked == true) return
        if (unlockedDispatchDone) return

        val hasPending = !pendingLockedCommand.isNullOrBlank() ||
            pendingLockedArmed ||
            awaitingVoicePassword ||
            attemptingKeyguardUnlock ||
            waitingForManualUnlock
        if (!hasPending) return

        if (waitingForManualUnlock && manualUnlockExpiresAtMs > 0L && System.currentTimeMillis() > manualUnlockExpiresAtMs) {
            waitingForManualUnlock = false
            pendingLockedCommand = null
            pendingLockedArmed = false
            UltronAccessibilityService.clearKeyguardUnlock()
            return
        }

        unlockedDispatchDone = true
        mainHandler.removeCallbacks(unlockWatchdogRunnable)
        mainHandler.removeCallbacks(ttsInitPasswordFallbackRunnable)
        UltronAccessibilityService.clearKeyguardUnlock()

        awaitingVoicePassword = false
        attemptingKeyguardUnlock = false
        waitingForManualUnlock = false
        startPasswordListenAfterTts = false
        pendingNativeSpeakText = null
        pendingNativeSpeakListenPasswordAfter = false

        val cmd = pendingLockedCommand.orEmpty().trim()
        val armed = pendingLockedArmed
        pendingLockedCommand = null
        pendingLockedArmed = false

        if (cmd.isNotEmpty()) {
            pendingWakeCommand = cmd
            pendingWakeArmed = false
            if (ttsReady) {
                speakNativeSystem("Unlocked, sir.", listenPasswordAfter = false)
                mainHandler.postDelayed({ dispatchPendingWakeToJs() }, 780L)
            } else {
                dispatchPendingWakeToJs()
            }
        } else if (armed) {
            pendingWakeArmed = true
            nativeListeningRequested = true
            nativeContinuousMode = true
            if (ttsReady) {
                speakNativeSystem("Unlocked, sir. How can I help?", listenPasswordAfter = false)
                mainHandler.postDelayed({ dispatchPendingWakeToJs() }, 1250L)
            } else {
                dispatchPendingWakeToJs()
            }
        }
    }

    private fun playQuickWakeTone() {
        runCatching {
            val tg = ToneGenerator(AudioManager.STREAM_MUSIC, 75)
            tg.startTone(ToneGenerator.TONE_PROP_BEEP, 130)
            mainHandler.postDelayed({ runCatching { tg.release() } }, 350)
        }
    }

    private fun dispatchPendingWakeToJs() {
        val cmd = pendingWakeCommand.orEmpty()
        val armed = pendingWakeArmed
        if (cmd.isEmpty() && !armed) return
        if (!pageLoaded) return

        mainHandler.post {
            val js = "window.__ultronNativeWake ? window.__ultronNativeWake(\${JSONObject.quote(cmd)}, $armed) : 'not_ready';"
            webView.evaluateJavascript(js) { res ->
                if (res == "\\"handled\\"") {
                    pendingWakeCommand = null
                    pendingWakeArmed = false
                }
            }
        }
    }

    private fun scheduleNativeListenRestart(delayMs: Long) {
        mainHandler.removeCallbacks(restartNativeListenRunnable)
        mainHandler.postDelayed(restartNativeListenRunnable, delayMs)
    }

    private fun startNativeListeningInternal(lang: String, continuous: Boolean): Boolean {
        if (!isResumed) return false
        if (isLockFlowActive()) return true
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            notifyJsSpeechError("not-allowed")
            return false
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            notifyJsSpeechError("service-not-allowed")
            return false
        }

        nativeListenLang = lang.ifBlank { "en-US" }
        nativeContinuousMode = continuous
        nativeListeningRequested = true

        if (isTtsSpeaking) {
            return true
        }

        mainHandler.post {
            if (!isResumed || isTtsSpeaking) return@post
            runCatching {
                nativeRecognizer?.cancel()
                nativeRecognizer?.destroy()
            }
            nativeRecognizer = null

            try {
                nativeRecognizer = SpeechRecognizer.createSpeechRecognizer(this).apply {
                    setRecognitionListener(object : RecognitionListener {
                        override fun onReadyForSpeech(params: Bundle?) {
                            nativeListeningActive = true
                            notifyJsSpeechState(true)
                        }

                        override fun onBeginningOfSpeech() {}
                        override fun onRmsChanged(rmsdB: Float) {}
                        override fun onBufferReceived(buffer: ByteArray?) {}
                        override fun onEndOfSpeech() {}
                        override fun onEvent(eventType: Int, params: Bundle?) {}

                        override fun onPartialResults(partialResults: Bundle?) {
                            if (isTtsSpeaking) return
                            val text = partialResults
                                ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                                ?.firstOrNull()
                                ?.trim()
                                .orEmpty()
                            if (text.isNotEmpty()) {
                                notifyJsSpeechResult(text, isFinal = false)
                            }
                        }

                        override fun onResults(results: Bundle?) {
                            nativeListeningActive = false
                            notifyJsSpeechState(false)
                            val text = results
                                ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                                ?.firstOrNull()
                                ?.trim()
                                .orEmpty()

                            if (text.isNotEmpty() && !isTtsSpeaking) {
                                if (!pageLoaded && pendingWakeArmed) {
                                    // User finished speaking while WebView was still loading after "Ultron" wake
                                    pendingWakeCommand = text
                                    pendingWakeArmed = false
                                } else {
                                    notifyJsSpeechResult(text, isFinal = true)
                                }
                            }

                            if (nativeContinuousMode && nativeListeningRequested && isResumed && !isTtsSpeaking) {
                                scheduleNativeListenRestart(240)
                            }
                        }

                        override fun onError(error: Int) {
                            nativeListeningActive = false
                            notifyJsSpeechState(false)
                            if (!nativeListeningRequested || !isResumed) return

                            when (error) {
                                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> {
                                    nativeListeningRequested = false
                                    notifyJsSpeechError("not-allowed")
                                }
                                12, 13 -> {
                                    nativeListenLang = if (nativeListenLang == "en-US") "en-IN" else "en-US"
                                    notifyJsSpeechError("language-not-supported")
                                    if (nativeContinuousMode && !isTtsSpeaking) {
                                        scheduleNativeListenRestart(350)
                                    }
                                }
                                SpeechRecognizer.ERROR_NO_MATCH,
                                SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> {
                                    if (nativeContinuousMode && !isTtsSpeaking) {
                                        scheduleNativeListenRestart(220)
                                    }
                                }
                                SpeechRecognizer.ERROR_RECOGNIZER_BUSY,
                                SpeechRecognizer.ERROR_AUDIO -> {
                                    if (nativeContinuousMode && !isTtsSpeaking) {
                                        scheduleNativeListenRestart(650)
                                    }
                                }
                                else -> {
                                    if (nativeContinuousMode && !isTtsSpeaking) {
                                        scheduleNativeListenRestart(450)
                                    }
                                }
                            }
                        }
                    })
                }

                val listenIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, nativeListenLang)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, nativeListenLang)
                }
                nativeRecognizer?.startListening(listenIntent)
            } catch (_: Exception) {
                nativeListeningActive = false
                notifyJsSpeechState(false)
                if (nativeContinuousMode && nativeListeningRequested && isResumed) {
                    scheduleNativeListenRestart(700)
                }
            }
        }
        return true
    }

    private fun stopNativeListeningInternal(keepRequestedFlag: Boolean = false) {
        if (!keepRequestedFlag) {
            nativeListeningRequested = false
        }
        mainHandler.removeCallbacks(restartNativeListenRunnable)
        mainHandler.post {
            runCatching {
                nativeRecognizer?.cancel()
                nativeRecognizer?.destroy()
            }
            nativeRecognizer = null
            nativeListeningActive = false
            notifyJsSpeechState(false)
        }
    }

    private fun notifyJsSpeechResult(text: String, isFinal: Boolean) {
        if (!pageLoaded || isLockFlowActive()) return
        mainHandler.post {
            val js = "window.__ultronNativeSpeechResult && window.__ultronNativeSpeechResult(\${JSONObject.quote(text)}, $isFinal);"
            webView.evaluateJavascript(js, null)
        }
    }

    private fun notifyJsSpeechState(listening: Boolean) {
        if (!pageLoaded || isLockFlowActive()) return
        mainHandler.post {
            val js = "window.__ultronNativeSpeechState && window.__ultronNativeSpeechState($listening);"
            webView.evaluateJavascript(js, null)
        }
    }

    private fun notifyJsSpeechError(errorCode: String) {
        if (!pageLoaded || isLockFlowActive()) return
        mainHandler.post {
            val js = "window.__ultronNativeSpeechError && window.__ultronNativeSpeechError(\${JSONObject.quote(errorCode)});"
            webView.evaluateJavascript(js, null)
        }
    }

    private fun requestAllRuntimePermissions() {
        val needed = mutableListOf(
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.CAMERA,
            Manifest.permission.CALL_PHONE,
            Manifest.permission.ACCESS_COARSE_LOCATION,
            Manifest.permission.ACCESS_FINE_LOCATION
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        val missing = needed.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) {
            startWakeService()
            promptOverlayIfNeeded()
            promptBatteryOptimizationIfNeeded()
        } else {
            permissionLauncher.launch(missing.toTypedArray())
        }
    }

    private fun promptOverlayIfNeeded() {
        val prefs = getSharedPreferences(UltronConfig.PREFS_NAME, Context.MODE_PRIVATE)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
            !Settings.canDrawOverlays(this) &&
            !prefs.getBoolean("asked_overlay", false)
        ) {
            prefs.edit().putBoolean("asked_overlay", true).apply()
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:$packageName")
            )
            runCatching { startActivity(intent) }
        }
    }

    @SuppressLint("BatteryLife")
    private fun promptBatteryOptimizationIfNeeded() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        val prefs = getSharedPreferences(UltronConfig.PREFS_NAME, Context.MODE_PRIVATE)
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (!pm.isIgnoringBatteryOptimizations(packageName) &&
            !prefs.getBoolean("asked_battery_opt", false)
        ) {
            prefs.edit().putBoolean("asked_battery_opt", true).apply()
            val intent = Intent(
                Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:$packageName")
            )
            runCatching { startActivity(intent) }
        }
    }

    private fun startWakeService() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        val prefs = getSharedPreferences(UltronConfig.PREFS_NAME, Context.MODE_PRIVATE)
        if (!prefs.contains(UltronConfig.KEY_WAKE_WORD)) {
            prefs.edit().putString(UltronConfig.KEY_WAKE_WORD, UltronConfig.DEFAULT_WAKE_WORD).apply()
        }
        val serviceIntent = Intent(this, UltronWakeService::class.java)
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(serviceIntent)
            } else {
                startService(serviceIntent)
            }
        }
    }

    class UltronNativeBridge(private val activity: MainActivity) {
        @JavascriptInterface
        fun isNativeVoiceAvailable(): Boolean {
            return SpeechRecognizer.isRecognitionAvailable(activity)
        }

        @JavascriptInterface
        fun startNativeListening(lang: String, continuous: Boolean): Boolean {
            return activity.startNativeListeningInternal(lang, continuous)
        }

        @JavascriptInterface
        fun stopNativeListening() {
            if (activity.isLockFlowActive()) return
            activity.stopNativeListeningInternal(keepRequestedFlag = false)
        }

        @JavascriptInterface
        fun consumePendingNativeWake(): String {
            val cmd = activity.pendingWakeCommand.orEmpty()
            val armed = activity.pendingWakeArmed
            activity.pendingWakeCommand = null
            activity.pendingWakeArmed = false
            return JSONObject().apply {
                put("command", cmd)
                put("armed", armed)
            }.toString()
        }

        @JavascriptInterface
        fun scheduleNativeTimer(timerId: String, durationSeconds: Int, label: String): Boolean {
            return try {
                val safeDuration = durationSeconds.coerceAtLeast(1)
                val reqCode = timerId.hashCode()
                val am = activity.getSystemService(Context.ALARM_SERVICE) as AlarmManager
                val intent = Intent(activity, UltronTimerReceiver::class.java).apply {
                    action = UltronTimerReceiver.ACTION_TIMER_EXPIRED
                    putExtra("timerId", timerId)
                    putExtra("timerLabel", label.ifBlank { "Timer" })
                }
                val pi = PendingIntent.getBroadcast(
                    activity,
                    reqCode,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                val triggerAtMs = System.currentTimeMillis() + safeDuration * 1000L
                val prefs = activity.getSharedPreferences(UltronConfig.PREFS_NAME, Context.MODE_PRIVATE)
                val existing = prefs.getStringSet("active_timer_req_codes", emptySet())?.toMutableSet() ?: mutableSetOf()
                existing.add(reqCode.toString())
                prefs.edit().putStringSet("active_timer_req_codes", existing).apply()

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    try {
                        am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
                    } catch (_: SecurityException) {
                        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
                    }
                } else {
                    am.setExact(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
                }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun cancelNativeTimer(timerId: String): Boolean {
            return try {
                val reqCode = timerId.hashCode()
                val am = activity.getSystemService(Context.ALARM_SERVICE) as AlarmManager
                val intent = Intent(activity, UltronTimerReceiver::class.java).apply {
                    action = UltronTimerReceiver.ACTION_TIMER_EXPIRED
                }
                val pi = PendingIntent.getBroadcast(
                    activity,
                    reqCode,
                    intent,
                    PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
                )
                if (pi != null) {
                    am.cancel(pi)
                    pi.cancel()
                }
                val prefs = activity.getSharedPreferences(UltronConfig.PREFS_NAME, Context.MODE_PRIVATE)
                val existing = prefs.getStringSet("active_timer_req_codes", emptySet())?.toMutableSet() ?: mutableSetOf()
                existing.remove(reqCode.toString())
                prefs.edit().putStringSet("active_timer_req_codes", existing).apply()
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun cancelAllNativeTimers(): Boolean {
            return try {
                val am = activity.getSystemService(Context.ALARM_SERVICE) as AlarmManager
                val prefs = activity.getSharedPreferences(UltronConfig.PREFS_NAME, Context.MODE_PRIVATE)
                val codes = prefs.getStringSet("active_timer_req_codes", emptySet()).orEmpty()
                for (codeStr in codes) {
                    val reqCode = codeStr.toIntOrNull() ?: continue
                    val intent = Intent(activity, UltronTimerReceiver::class.java).apply {
                        action = UltronTimerReceiver.ACTION_TIMER_EXPIRED
                    }
                    val pi = PendingIntent.getBroadcast(
                        activity,
                        reqCode,
                        intent,
                        PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
                    )
                    if (pi != null) {
                        am.cancel(pi)
                        pi.cancel()
                    }
                }
                prefs.edit().remove("active_timer_req_codes").apply()
                UltronAlarmPlayer.stopAlarm(activity)
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun playTimerRingtone(label: String): Boolean {
            UltronAlarmPlayer.startAlarm(activity, label)
            return true
        }

        @JavascriptInterface
        fun stopTimerAlarm(): Boolean {
            UltronAlarmPlayer.stopAlarm(activity)
            return true
        }

        @JavascriptInterface
        fun canDrawOverlays(): Boolean {
            return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(activity)
        }

        @JavascriptInterface
        fun isIgnoringBatteryOptimizations(): Boolean {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
            val pm = activity.getSystemService(Context.POWER_SERVICE) as PowerManager
            return pm.isIgnoringBatteryOptimizations(activity.packageName)
        }

        @SuppressLint("BatteryLife")
        @JavascriptInterface
        fun requestIgnoreBatteryOptimizations(): Boolean {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
            return try {
                val intent = Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:\${activity.packageName}")
                ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
                activity.startActivity(intent)
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun isWakeServiceRunning(): Boolean {
            return UltronWakeService.isRunning
        }

        @JavascriptInterface
        fun ensureWakeServiceRunning(): Boolean {
            activity.startWakeService()
            return UltronWakeService.isRunning
        }

        @JavascriptInterface
        fun openDefaultAssistantSettings(): Boolean {
            return try {
                val intent = Intent(Settings.ACTION_VOICE_INPUT_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                activity.startActivity(intent)
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun setTorch(enabled: Boolean): Boolean {
            return try {
                val cm = activity.getSystemService(Context.CAMERA_SERVICE) as CameraManager
                val backId = cm.cameraIdList.firstOrNull { id ->
                    val chars = cm.getCameraCharacteristics(id)
                    chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true &&
                        chars.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_BACK
                } ?: cm.cameraIdList.firstOrNull() ?: return false
                cm.setTorchMode(backId, enabled)
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun callNumber(phone: String): Boolean {
            return try {
                val clean = phone.replace(Regex("[^0-9+]"), "")
                val action = if (ContextCompat.checkSelfPermission(
                        activity,
                        Manifest.permission.CALL_PHONE
                    ) == PackageManager.PERMISSION_GRANTED
                ) Intent.ACTION_CALL else Intent.ACTION_DIAL
                activity.startActivity(Intent(action, Uri.parse("tel:$clean")))
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun openAppPackage(pkg: String): Boolean {
            return try {
                val launch = activity.packageManager.getLaunchIntentForPackage(pkg)
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    activity.startActivity(launch)
                    return true
                }
                val fallbackIntent = when (pkg) {
                    "com.android.camera" -> Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA)
                    "com.android.settings" -> Intent(Settings.ACTION_SETTINGS)
                    "com.google.android.calculator" -> Intent.makeMainSelectorActivity(
                        Intent.ACTION_MAIN,
                        Intent.CATEGORY_APP_CALCULATOR
                    )
                    "com.google.android.deskclock" -> Intent("android.intent.action.SHOW_ALARMS")
                    "com.google.android.dialer" -> Intent(Intent.ACTION_DIAL)
                    "com.google.android.apps.messaging" -> Intent.makeMainSelectorActivity(
                        Intent.ACTION_MAIN,
                        Intent.CATEGORY_APP_MESSAGING
                    )
                    "com.google.android.contacts" -> Intent.makeMainSelectorActivity(
                        Intent.ACTION_MAIN,
                        Intent.CATEGORY_APP_CONTACTS
                    )
                    "com.google.android.apps.photos" -> Intent.makeMainSelectorActivity(
                        Intent.ACTION_MAIN,
                        Intent.CATEGORY_APP_GALLERY
                    )
                    "com.android.chrome" -> Intent.makeMainSelectorActivity(
                        Intent.ACTION_MAIN,
                        Intent.CATEGORY_APP_BROWSER
                    )
                    else -> null
                } ?: return false
                fallbackIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                activity.startActivity(fallbackIntent)
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun isAccessibilityEnabled(): Boolean {
            return UltronAccessibilityService.isServiceActive()
        }

        @JavascriptInterface
        fun openAccessibilitySettings(): Boolean {
            return try {
                val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                activity.startActivity(intent)
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun automateInApp(pkg: String, query: String, targetAction: String): Boolean {
            val cleanQuery = query.trim()
            val cleanAction = targetAction.trim().lowercase().ifBlank { "search" }
            val autoPlay = cleanAction == "search_and_play" ||
                cleanAction == "play" ||
                cleanAction == "play_video" ||
                cleanAction == "play_reel"

            UltronAccessibilityService.queueInAppAutomation(
                pkg = pkg,
                query = cleanQuery,
                targetAction = cleanAction,
                autoPlay = autoPlay
            )

            return try {
                if (cleanQuery.isEmpty() && !autoPlay) {
                    return if (pkg.isNotBlank()) openAppPackage(pkg) else false
                }

                if (pkg == "com.instagram.android") {
                    val isVideoPlayIntent =
                        cleanAction == "play_video" ||
                            cleanAction == "play_reel" ||
                            cleanAction == "search_and_play" ||
                            cleanAction == "play"
                    if (isVideoPlayIntent && !cleanQuery.startsWith("@")) {
                        if (cleanQuery.isEmpty() || cleanAction == "play_reel") {
                            val reelsIntent = Intent(
                                Intent.ACTION_VIEW,
                                Uri.parse("https://www.instagram.com/reels/")
                            ).apply {
                                setPackage(pkg)
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                            if (reelsIntent.resolveActivity(activity.packageManager) != null) {
                                activity.startActivity(reelsIntent)
                                return true
                            }
                        }
                        // For topic video/reel playback, open Instagram directly so Accessibility
                        // searches the topic, opens Reels/Videos tab, and taps the matching video
                        // (instead of hitting a 404 profile URL like instagram.com/funnycatvideo/).
                        return openAppPackage(pkg)
                    }

                    val handle = cleanQuery.removePrefix("@").replace(Regex("\\\\s+"), "").lowercase()
                    if (handle.isNotEmpty()) {
                        val igIntent = Intent(
                            Intent.ACTION_VIEW,
                            Uri.parse("https://www.instagram.com/\${Uri.encode(handle)}/")
                        ).apply {
                            setPackage(pkg)
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        if (igIntent.resolveActivity(activity.packageManager) != null) {
                            activity.startActivity(igIntent)
                            return true
                        }
                    }
                    return openAppPackage(pkg)
                }

                playMediaInAppInternal(pkg, cleanQuery, autoPlay, preserveQueuedAction = true)
            } catch (_: Exception) {
                if (pkg.isNotBlank()) openAppPackage(pkg) else false
            }
        }

        private fun resolveTopYouTubeVideoId(query: String): String? {
            val clean = query.trim()
            if (clean.isEmpty()) return null
            val wantsMovie = Regex(
                "\\\\b(movie|movies|film|films|full movie|full film|documentary|cinema)\\\\b",
                RegexOption.IGNORE_CASE
            ).containsMatchIn(clean) && !Regex(
                "\\\\b(trailer|teaser|clip|scene|short|shorts|recap|review|ending|explained|song|ost|bgm|soundtrack|theme|edit|reaction)\\\\b",
                RegexOption.IGNORE_CASE
            ).containsMatchIn(clean)

            val spList = if (wantsMovie) listOf("EgIYAg%253D%253D", "EgIQAQ%253D%253D") else listOf("EgIQAQ%253D%253D")
            val vidRegex = Regex("\\"videoRenderer\\":\\\\{\\"videoId\\":\\"([a-zA-Z0-9_-]{11})\\"")

            for (sp in spList) {
                var conn: HttpURLConnection? = null
                try {
                    val urlStr = "https://www.youtube.com/results?search_query=\${URLEncoder.encode(clean, "UTF-8")}&hl=en&gl=US&sp=$sp"
                    conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                        requestMethod = "GET"
                        connectTimeout = 2800
                        readTimeout = 3500
                        setRequestProperty(
                            "User-Agent",
                            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
                        )
                        setRequestProperty("Accept-Language", "en-US,en;q=0.9")
                    }
                    if (conn.responseCode in 200..299) {
                        val html = conn.inputStream.bufferedReader().use { it.readText() }
                        val match = vidRegex.find(html)
                        val vid = match?.groupValues?.getOrNull(1)
                        if (!vid.isNullOrBlank()) return vid
                    }
                } catch (_: Exception) {
                    // Fall through to next sp or search fallback
                } finally {
                    runCatching { conn?.disconnect() }
                }
            }
            return null
        }

        private fun launchYouTubeSearchFallback(pkg: String, cleanQuery: String, autoPlay: Boolean): Boolean {
            if (autoPlay) {
                UltronAccessibilityService.queueInAppAutomation(
                    pkg = pkg,
                    query = cleanQuery,
                    targetAction = "search_and_play",
                    autoPlay = true
                )
            }
            val encoded = Uri.encode(cleanQuery)
            val deepUri = if (pkg == "com.google.android.apps.youtube.music") {
                "https://music.youtube.com/search?q=$encoded"
            } else {
                "https://www.youtube.com/results?search_query=$encoded"
            }
            val viewIntent = Intent(Intent.ACTION_VIEW, Uri.parse(deepUri)).apply {
                setPackage(pkg)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (viewIntent.resolveActivity(activity.packageManager) != null) {
                activity.startActivity(viewIntent)
                return true
            }
            return openAppPackage(pkg)
        }

        @JavascriptInterface
        fun openYouTubeVideo(videoId: String, fallbackQuery: String): Boolean {
            val cleanId = videoId.trim()
            if (!Regex("^[a-zA-Z0-9_-]{11}$").matches(cleanId)) {
                return if (fallbackQuery.isNotBlank()) {
                    playMediaInApp("com.google.android.youtube", fallbackQuery, true)
                } else {
                    openAppPackage("com.google.android.youtube")
                }
            }
            UltronAccessibilityService.clearPending()
            return try {
                val nativeIntent = Intent(Intent.ACTION_VIEW, Uri.parse("vnd.youtube:$cleanId")).apply {
                    setPackage("com.google.android.youtube")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (nativeIntent.resolveActivity(activity.packageManager) != null) {
                    activity.startActivity(nativeIntent)
                    return true
                }
                val httpsAppIntent = Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/watch?v=$cleanId")).apply {
                    setPackage("com.google.android.youtube")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (httpsAppIntent.resolveActivity(activity.packageManager) != null) {
                    activity.startActivity(httpsAppIntent)
                    return true
                }
                val browserIntent = Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/watch?v=$cleanId")).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                activity.startActivity(browserIntent)
                true
            } catch (_: Exception) {
                if (fallbackQuery.isNotBlank()) {
                    launchYouTubeSearchFallback("com.google.android.youtube", fallbackQuery, true)
                } else {
                    openAppPackage("com.google.android.youtube")
                }
            }
        }

        private fun sendMediaPlayKey(delayMs: Long) {
            activity.mainHandler.postDelayed({
                runCatching {
                    val am = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                    am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PLAY))
                    am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_MEDIA_PLAY))
                }
            }, delayMs)
        }

        @JavascriptInterface
        fun playMediaInApp(pkg: String, query: String, autoPlay: Boolean): Boolean {
            return playMediaInAppInternal(pkg, query, autoPlay, preserveQueuedAction = false)
        }

        private fun playMediaInAppInternal(
            pkg: String,
            query: String,
            autoPlay: Boolean,
            preserveQueuedAction: Boolean
        ): Boolean {
            val cleanQuery = query.trim()
            if (!preserveQueuedAction && (cleanQuery.isNotEmpty() || autoPlay)) {
                UltronAccessibilityService.queueInAppAutomation(
                    pkg = pkg,
                    query = cleanQuery,
                    targetAction = if (pkg == "com.instagram.android" && autoPlay) {
                        if (cleanQuery.isEmpty()) "play_reel" else "play_video"
                    } else if (autoPlay && cleanQuery.isEmpty()) {
                        "play"
                    } else if (autoPlay) {
                        "search_and_play"
                    } else {
                        "search"
                    },
                    autoPlay = autoPlay
                )
            }
            return try {
                if (cleanQuery.isEmpty() && !autoPlay) {
                    return if (pkg.isNotBlank()) openAppPackage(pkg) else false
                }

                // Generic playback request (e.g., "open Spotify and play one of the songs" / "play music")
                if (cleanQuery.isEmpty() && autoPlay) {
                    if (pkg == "com.instagram.android") {
                        val reelsIntent = Intent(
                            Intent.ACTION_VIEW,
                            Uri.parse("https://www.instagram.com/reels/")
                        ).apply {
                            setPackage(pkg)
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        if (reelsIntent.resolveActivity(activity.packageManager) != null) {
                            activity.startActivity(reelsIntent)
                            return true
                        }
                        return openAppPackage(pkg)
                    }
                    var started = false
                    val playIntent = Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).apply {
                        if (pkg.isNotBlank()) setPackage(pkg)
                        putExtra(SearchManager.QUERY, "")
                        putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*")
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    if (playIntent.resolveActivity(activity.packageManager) != null) {
                        runCatching {
                            activity.startActivity(playIntent)
                            started = true
                        }
                    }
                    if (!started && pkg.isNotBlank()) {
                        started = openAppPackage(pkg)
                    }
                    if (started) {
                        sendMediaPlayKey(1400L)
                        sendMediaPlayKey(2600L)
                    }
                    return started
                }

                if (autoPlay && (pkg == "com.google.android.youtube" || pkg == "com.google.android.apps.youtube.music")) {
                    thread(isDaemon = true) {
                        val videoId = resolveTopYouTubeVideoId(cleanQuery)
                        activity.runOnUiThread {
                            if (videoId != null) {
                                if (pkg == "com.google.android.apps.youtube.music") {
                                    UltronAccessibilityService.clearPending()
                                    val musicIntent = Intent(
                                        Intent.ACTION_VIEW,
                                        Uri.parse("https://music.youtube.com/watch?v=$videoId")
                                    ).apply {
                                        setPackage(pkg)
                                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                    }
                                    if (musicIntent.resolveActivity(activity.packageManager) != null) {
                                        activity.startActivity(musicIntent)
                                    } else {
                                        openYouTubeVideo(videoId, cleanQuery)
                                    }
                                } else {
                                    openYouTubeVideo(videoId, cleanQuery)
                                }
                            } else {
                                launchYouTubeSearchFallback(pkg, cleanQuery, true)
                            }
                        }
                    }
                    return true
                }

                if (autoPlay && pkg == "com.instagram.android") {
                    return openAppPackage(pkg)
                }

                if (autoPlay && pkg != "com.google.android.youtube") {
                    val isSpotify = pkg == "com.spotify.music"
                    if (isSpotify) {
                        val normalizedSpotifyQuery = cleanQuery
                            .replace(Regex("\\\\s+by\\\\s+", RegexOption.IGNORE_CASE), " ")
                            .replace(Regex("\\\\s+"), " ")
                            .trim()
                        val byParts = Regex("^(.+?)\\\\s+by\\\\s+(.+)$", RegexOption.IGNORE_CASE).find(cleanQuery)
                        val trackTitle = byParts?.groupValues?.getOrNull(1)?.trim().orEmpty().ifEmpty { cleanQuery }
                        val trackArtist = byParts?.groupValues?.getOrNull(2)?.trim().orEmpty()

                        if (UltronAccessibilityService.isServiceActive()) {
                            // spotify:search:<q> is 100% deterministic across Free/Premium Spotify builds
                            // whereas MEDIA_PLAY_FROM_SEARCH is silently dropped to Home on many OEMs.
                            val searchUri = "spotify:search:\${Uri.encode(normalizedSpotifyQuery)}"
                            val searchViewIntent = Intent(Intent.ACTION_VIEW, Uri.parse(searchUri)).apply {
                                setPackage(pkg)
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                            }
                            if (searchViewIntent.resolveActivity(activity.packageManager) != null) {
                                activity.startActivity(searchViewIntent)
                                return true
                            }
                        }

                        val playIntent = Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).apply {
                            setPackage(pkg)
                            putExtra(SearchManager.QUERY, normalizedSpotifyQuery)
                            putExtra(MediaStore.EXTRA_MEDIA_FOCUS, MediaStore.Audio.Media.ENTRY_CONTENT_TYPE)
                            putExtra(MediaStore.EXTRA_MEDIA_TITLE, trackTitle)
                            if (trackArtist.isNotEmpty()) {
                                putExtra(MediaStore.EXTRA_MEDIA_ARTIST, trackArtist)
                            }
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        if (playIntent.resolveActivity(activity.packageManager) != null) {
                            activity.startActivity(playIntent)
                            if (!UltronAccessibilityService.isServiceActive()) {
                                sendMediaPlayKey(2600L)
                                sendMediaPlayKey(4000L)
                            }
                            return true
                        }
                    } else {
                        val playIntent = Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).apply {
                            if (pkg.isNotBlank()) setPackage(pkg)
                            putExtra(SearchManager.QUERY, cleanQuery)
                            putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*")
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        if (playIntent.resolveActivity(activity.packageManager) != null) {
                            activity.startActivity(playIntent)
                            return true
                        }
                    }
                }

                val encoded = Uri.encode(cleanQuery)
                if (pkg == "com.google.android.apps.maps") {
                    val routeMatch = Regex("^(?:from\\\\s+)?(.+?)\\\\s+to\\\\s+(.+)$", RegexOption.IGNORE_CASE).find(cleanQuery)
                    if (routeMatch != null) {
                        val originPart = routeMatch.groupValues[1].trim()
                        val destPart = routeMatch.groupValues[2].trim()
                        if (openMapsDirections(originPart, destPart)) {
                            return true
                        }
                    }
                    val mapsSearchUri = "https://www.google.com/maps/search/?api=1&query=$encoded"
                    val mapsIntent = Intent(Intent.ACTION_VIEW, Uri.parse(mapsSearchUri)).apply {
                        setPackage(pkg)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    if (mapsIntent.resolveActivity(activity.packageManager) != null) {
                        activity.startActivity(mapsIntent)
                        return true
                    }
                }
                val deepUri = when (pkg) {
                    "com.spotify.music" -> "spotify:search:$encoded"
                    "com.google.android.youtube" -> "https://www.youtube.com/results?search_query=$encoded"
                    "com.google.android.apps.youtube.music" -> "https://music.youtube.com/search?q=$encoded"
                    "com.google.android.apps.maps" -> "geo:0,0?q=$encoded"
                    "com.instagram.android" -> {
                        val handle = cleanQuery.removePrefix("@").replace(Regex("\\\\s+"), "").lowercase()
                        "https://www.instagram.com/\${Uri.encode(handle)}/"
                    }
                    else -> null
                }
                if (deepUri != null) {
                    val viewIntent = Intent(Intent.ACTION_VIEW, Uri.parse(deepUri)).apply {
                        if (pkg.isNotBlank()) setPackage(pkg)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    if (viewIntent.resolveActivity(activity.packageManager) != null) {
                        activity.startActivity(viewIntent)
                        return true
                    }
                }

                val searchIntent = Intent(Intent.ACTION_SEARCH).apply {
                    if (pkg.isNotBlank()) setPackage(pkg)
                    putExtra(SearchManager.QUERY, cleanQuery)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (searchIntent.resolveActivity(activity.packageManager) != null) {
                    activity.startActivity(searchIntent)
                    return true
                }

                if (pkg.isNotBlank()) openAppPackage(pkg) else false
            } catch (_: Exception) {
                if (pkg.isNotBlank()) openAppPackage(pkg) else false
            }
        }

        @JavascriptInterface
        fun openOverlaySettings() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(activity)) {
                val intent = Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:\${activity.packageName}")
                )
                activity.startActivity(intent)
            }
        }

        @JavascriptInterface
        fun setWakeWord(word: String) {
            val cleaned = word.trim().lowercase().ifEmpty { UltronConfig.DEFAULT_WAKE_WORD }
            activity.getSharedPreferences(UltronConfig.PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(UltronConfig.KEY_WAKE_WORD, cleaned)
                .apply()
        }

        @JavascriptInterface
        fun speak(text: String, lang: String, sigmaMale: Boolean) {
            if (activity.isLockFlowActive()) return
            val engine = activity.tts ?: return
            if (!activity.ttsReady || text.isBlank()) return
            activity.runOnUiThread {
                if (activity.isLockFlowActive()) return@runOnUiThread
                activity.isTtsSpeaking = true
                activity.stopNativeListeningInternal(keepRequestedFlag = true)

                val parts = lang.split("-", "_")
                val locale = if (parts.size >= 2) Locale(parts[0], parts[1]) else Locale("en", "US")
                val res = engine.setLanguage(locale)
                if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                    engine.setLanguage(Locale("en", "US"))
                }
                if (sigmaMale) {
                    val voices = engine.voices?.filter {
                        it.locale.language.equals("en", ignoreCase = true)
                    }.orEmpty()
                    val preferredTokens = listOf(
                        "ryan", "andrew", "brian", "guy", "christopher", "eric",
                        "daniel", "davis", "tony", "jason", "mark", "david",
                        "male", "-m-", "rishi", "hemant", "iol", "iom", "tpd", "rjs"
                    )
                    val femaleTokens = listOf("female", "-f-", "samantha", "victoria", "karen", "serena")
                    val maleVoice = voices.firstOrNull { voice ->
                        val n = voice.name.lowercase()
                        preferredTokens.any { n.contains(it) } && femaleTokens.none { n.contains(it) }
                    }
                    if (maleVoice != null) {
                        engine.voice = maleVoice
                    }
                    engine.setPitch(0.72f)
                    engine.setSpeechRate(1.08f)
                } else {
                    engine.setPitch(1.0f)
                    engine.setSpeechRate(1.06f)
                }
                engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "ultron_utt")
            }
        }

        @JavascriptInterface
        fun stopSpeaking() {
            if (activity.isLockFlowActive()) return
            activity.runOnUiThread {
                if (activity.isLockFlowActive()) return@runOnUiThread
                activity.tts?.stop()
                activity.handleTtsFinished()
            }
        }

        @JavascriptInterface
        fun isScreenReadSupported(): Boolean {
            return UltronAccessibilityService.isServiceActive()
        }

        @JavascriptInterface
        fun captureScreenNow(): Boolean {
            val a11y = UltronAccessibilityService.instance ?: return false
            activity.runOnUiThread {
                a11y.captureScreenSnapshot(excludeUltron = true, onComplete = null)
            }
            return true
        }

        @JavascriptInterface
        fun getCapturedScreenContext(maxAgeMs: Long): String {
            val safeAge = if (maxAgeMs > 0L) maxAgeMs else 120_000L
            return UltronAccessibilityService.getLastCapturedScreenJson(safeAge)
        }

        @JavascriptInterface
        fun takeSystemScreenshot(): Boolean {
            val a11y = UltronAccessibilityService.instance ?: return false
            return a11y.takeSystemScreenshot()
        }

        @JavascriptInterface
        fun performMediaGesture(gesture: String): Boolean {
            val a11y = UltronAccessibilityService.instance ?: return false
            val clean = gesture.trim().lowercase()
            if (clean != "scroll_down" && clean != "scroll_up" && clean != "like_current_video") {
                return false
            }
            activity.runOnUiThread {
                runCatching { activity.moveTaskToBack(true) }
                Handler(Looper.getMainLooper()).postDelayed({
                    UltronAccessibilityService.instance?.performMediaGesture(clean)
                }, 420L)
            }
            return a11y === UltronAccessibilityService.instance
        }

        @JavascriptInterface
        fun getVolume(): Int {
            return try {
                val am = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                val maxVol = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
                val curVol = am.getStreamVolume(AudioManager.STREAM_MUSIC)
                ((curVol.toFloat() / maxVol.toFloat()) * 100f).roundToInt().coerceIn(0, 100)
            } catch (_: Exception) {
                -1
            }
        }

        @JavascriptInterface
        fun setVolume(percent: Int): Boolean {
            return try {
                val clamped = percent.coerceIn(0, 100)
                val am = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                val maxVol = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
                val target = ((clamped / 100f) * maxVol).roundToInt().coerceIn(0, maxVol)
                am.setStreamVolume(AudioManager.STREAM_MUSIC, target, AudioManager.FLAG_SHOW_UI)
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun adjustVolume(deltaPercent: Int): Int {
            val current = getVolume().takeIf { it >= 0 } ?: 50
            val next = (current + deltaPercent).coerceIn(0, 100)
            setVolume(next)
            return getVolume().takeIf { it >= 0 } ?: next
        }

        @JavascriptInterface
        fun canWriteSystemSettings(): Boolean {
            return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.System.canWrite(activity)
        }

        @JavascriptInterface
        fun openWriteSettingsPermission(): Boolean {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
            return try {
                val intent = Intent(
                    Settings.ACTION_MANAGE_WRITE_SETTINGS,
                    Uri.parse("package:\${activity.packageName}")
                ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
                activity.startActivity(intent)
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun getBrightness(): Int {
            return try {
                val sysVal = Settings.System.getInt(
                    activity.contentResolver,
                    Settings.System.SCREEN_BRIGHTNESS,
                    128
                )
                ((sysVal.toFloat() / 255f) * 100f).roundToInt().coerceIn(0, 100)
            } catch (_: Exception) {
                -1
            }
        }

        @JavascriptInterface
        fun setBrightness(percent: Int): Boolean {
            return try {
                val clamped = percent.coerceIn(1, 100)
                activity.runOnUiThread {
                    val lp = activity.window.attributes
                    lp.screenBrightness = (clamped / 100f).coerceAtLeast(0.02f)
                    activity.window.attributes = lp
                }
                if (canWriteSystemSettings()) {
                    Settings.System.putInt(
                        activity.contentResolver,
                        Settings.System.SCREEN_BRIGHTNESS_MODE,
                        Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
                    )
                    val sysVal = ((clamped / 100f) * 255f).roundToInt().coerceIn(5, 255)
                    Settings.System.putInt(
                        activity.contentResolver,
                        Settings.System.SCREEN_BRIGHTNESS,
                        sysVal
                    )
                }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun setStreamVolume(stream: String, percent: Int): Boolean {
            return try {
                val streamType = when (stream.trim().lowercase()) {
                    "ring", "ringer", "ringtone" -> AudioManager.STREAM_RING
                    "alarm" -> AudioManager.STREAM_ALARM
                    "notification", "notif" -> AudioManager.STREAM_NOTIFICATION
                    "call", "voice" -> AudioManager.STREAM_VOICE_CALL
                    else -> AudioManager.STREAM_MUSIC
                }
                val clamped = percent.coerceIn(0, 100)
                val am = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                val maxVol = am.getStreamMaxVolume(streamType).coerceAtLeast(1)
                val target = ((clamped / 100f) * maxVol).roundToInt().coerceIn(0, maxVol)
                am.setStreamVolume(streamType, target, AudioManager.FLAG_SHOW_UI)
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun setRingerMode(mode: String): String {
            return try {
                val am = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                val nm = activity.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                val target = mode.trim().lowercase()
                when (target) {
                    "silent", "mute" -> {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
                            nm != null && !nm.isNotificationPolicyAccessGranted
                        ) {
                            return "needs_dnd_permission"
                        }
                        am.ringerMode = AudioManager.RINGER_MODE_SILENT
                        "applied"
                    }
                    "vibrate" -> {
                        am.ringerMode = AudioManager.RINGER_MODE_VIBRATE
                        "applied"
                    }
                    else -> {
                        am.ringerMode = AudioManager.RINGER_MODE_NORMAL
                        "applied"
                    }
                }
            } catch (_: Exception) {
                "failed"
            }
        }

        @JavascriptInterface
        fun setKeepScreenOn(enabled: Boolean): Boolean {
            return try {
                activity.runOnUiThread {
                    if (enabled) {
                        activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    } else {
                        activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    }
                }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun hasDndAccess(): Boolean {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val nm = activity.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                nm?.isNotificationPolicyAccessGranted == true
            } else {
                true
            }
        }

        @JavascriptInterface
        fun openDndPolicySettings(): Boolean {
            return try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    val intent = Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    activity.startActivity(intent)
                    true
                } else {
                    openSystemSettingsAction(Settings.ACTION_SOUND_SETTINGS)
                }
            } catch (_: Exception) {
                openSystemSettingsAction(Settings.ACTION_SOUND_SETTINGS)
            }
        }

        @JavascriptInterface
        fun openSystemSettingsAction(action: String): Boolean {
            return try {
                val clean = action.trim().ifEmpty { Settings.ACTION_SETTINGS }
                val intent = Intent(clean).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (intent.resolveActivity(activity.packageManager) != null) {
                    activity.startActivity(intent)
                    true
                } else {
                    val fallback = Intent(Settings.ACTION_SETTINGS).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    activity.startActivity(fallback)
                    true
                }
            } catch (_: Exception) {
                false
            }
        }

        private fun getBluetoothAdapterSafe(): BluetoothAdapter? {
            return runCatching {
                val bm = activity.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
                bm?.adapter
            }.getOrNull()
        }

        private fun isWifiEnabledReal(): Boolean {
            return runCatching {
                val wm = activity.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
                wm?.isWifiEnabled == true
            }.getOrDefault(false)
        }

        private fun isBluetoothEnabledReal(): Boolean {
            return runCatching {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                    ContextCompat.checkSelfPermission(activity, Manifest.permission.BLUETOOTH_CONNECT) !=
                    PackageManager.PERMISSION_GRANTED
                ) {
                    return false
                }
                getBluetoothAdapterSafe()?.isEnabled == true
            }.getOrDefault(false)
        }

        private fun isMobileDataEnabledReal(): Boolean {
            return runCatching {
                val globalVal = Settings.Global.getInt(activity.contentResolver, "mobile_data", -1)
                if (globalVal >= 0) return globalVal == 1
                val cm = activity.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                val net = cm?.activeNetwork ?: return false
                val caps = cm.getNetworkCapabilities(net) ?: return false
                caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
            }.getOrDefault(false)
        }

        private fun isDndEnabledReal(): Boolean {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                runCatching {
                    val nm = activity.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                    nm != null && nm.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL
                }.getOrDefault(false)
            } else {
                false
            }
        }

        private fun isBatterySaverEnabledReal(): Boolean {
            return runCatching {
                val pm = activity.getSystemService(Context.POWER_SERVICE) as? PowerManager
                pm?.isPowerSaveMode == true
            }.getOrDefault(false)
        }

        private fun isAirplaneModeEnabledReal(): Boolean {
            return runCatching {
                Settings.Global.getInt(activity.contentResolver, Settings.Global.AIRPLANE_MODE_ON, 0) == 1
            }.getOrDefault(false)
        }

        private fun isLocationEnabledReal(): Boolean {
            return runCatching {
                val lm = activity.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return false
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    lm.isLocationEnabled
                } else {
                    lm.isProviderEnabled(LocationManager.GPS_PROVIDER) ||
                        lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
                }
            }.getOrDefault(false)
        }

        private fun isAutoRotateEnabledReal(): Boolean {
            return runCatching {
                Settings.System.getInt(activity.contentResolver, Settings.System.ACCELEROMETER_ROTATION, 0) == 1
            }.getOrDefault(false)
        }

        private fun isAutoBrightnessEnabledReal(): Boolean {
            return runCatching {
                Settings.System.getInt(
                    activity.contentResolver,
                    Settings.System.SCREEN_BRIGHTNESS_MODE,
                    Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
                ) == Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC
            }.getOrDefault(false)
        }

        private fun getRingerModeLabel(): String {
            return runCatching {
                val am = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                when (am.ringerMode) {
                    AudioManager.RINGER_MODE_SILENT -> "silent"
                    AudioManager.RINGER_MODE_VIBRATE -> "vibrate"
                    else -> "normal"
                }
            }.getOrDefault("normal")
        }

        @JavascriptInterface
        fun getRealDeviceStateJson(): String {
            return try {
                val am = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                val pct = { stream: Int ->
                    val maxV = am.getStreamMaxVolume(stream).coerceAtLeast(1)
                    val curV = am.getStreamVolume(stream)
                    ((curV.toFloat() / maxV.toFloat()) * 100f).roundToInt().coerceIn(0, 100)
                }
                JSONObject().apply {
                    put("ok", true)
                    put("volume", pct(AudioManager.STREAM_MUSIC))
                    put("ringVolume", pct(AudioManager.STREAM_RING))
                    put("alarmVolume", pct(AudioManager.STREAM_ALARM))
                    put("brightness", getBrightness().coerceAtLeast(10))
                    put("autoBrightness", isAutoBrightnessEnabledReal())
                    put("autoRotate", isAutoRotateEnabledReal())
                    put("wifi", isWifiEnabledReal())
                    put("bluetooth", isBluetoothEnabledReal())
                    put("mobileData", isMobileDataEnabledReal())
                    put("dnd", isDndEnabledReal())
                    put("batterySaver", isBatterySaverEnabledReal())
                    put("airplaneMode", isAirplaneModeEnabledReal())
                    put("locationEnabled", isLocationEnabledReal())
                    put("ringerMode", getRingerModeLabel())
                    put("canWriteSettings", canWriteSystemSettings())
                    put("hasDndAccess", hasDndAccess())
                    put("accessibilityEnabled", UltronAccessibilityService.isServiceActive())
                }.toString()
            } catch (_: Exception) {
                JSONObject().apply { put("ok", false) }.toString()
            }
        }

        private fun openSettingsAndQueueToggle(toggleKey: String, desired: Boolean, primaryAction: String, fallbackAction: String = Settings.ACTION_SETTINGS): JSONObject {
            val a11yActive = UltronAccessibilityService.isServiceActive()
            if (a11yActive) {
                UltronAccessibilityService.queueSystemToggle(toggleKey, desired)
            }
            val opened = openSystemSettingsAction(primaryAction) ||
                (fallbackAction != primaryAction && openSystemSettingsAction(fallbackAction))
            val friendly = when (toggleKey) {
                "wifi" -> "Wi-Fi"
                "bluetooth" -> "Bluetooth"
                "mobiledata" -> "Mobile Data"
                "batterysaver" -> "Battery Saver"
                "airplanemode" -> "Airplane Mode"
                "hotspot" -> "Hotspot"
                "location" -> "Location"
                "darkmode" -> "Dark Mode"
                "autorotate" -> "Auto-Rotate"
                else -> toggleKey
            }
            val verb = if (desired) "ON" else "OFF"
            return JSONObject().apply {
                put("ok", opened)
                put("status", if (a11yActive && opened) "toggling" else if (opened) "panel_opened" else "failed")
                put(
                    "message",
                    when {
                        a11yActive && opened -> "Turning $friendly $verb in Android Settings."
                        opened -> "Opened $friendly panel on your phone. Enable Ultron Accessibility Service for hands-free toggling."
                        else -> "Could not open $friendly settings on this device."
                    }
                )
                if (!a11yActive) put("actionKind", "open_accessibility_settings")
            }
        }

        @Suppress("DEPRECATION")
        @JavascriptInterface
        fun setSystemSettingReal(setting: String, enabled: Boolean, level: Int, mode: String): String {
            return try {
                val key = setting.trim().lowercase()
                val res: JSONObject = when (key) {
                    "flashlight" -> {
                        val ok = setTorch(enabled)
                        JSONObject().apply {
                            put("ok", ok)
                            put("status", if (ok) "applied" else "failed")
                            put("message", if (ok) "Flashlight turned \${if (enabled) "ON" else "OFF"}." else "Could not toggle camera flashlight.")
                        }
                    }
                    "volume" -> {
                        val clamped = level.coerceIn(0, 100)
                        val ok = setVolume(clamped)
                        JSONObject().apply {
                            put("ok", ok)
                            put("status", if (ok) "applied" else "failed")
                            put("message", "Phone media volume set to $clamped%.")
                        }
                    }
                    "ringvolume" -> {
                        val clamped = level.coerceIn(0, 100)
                        val ok = setStreamVolume("ring", clamped)
                        JSONObject().apply {
                            put("ok", ok)
                            put("status", if (ok) "applied" else "failed")
                            put("message", "Phone ringtone volume set to $clamped%.")
                        }
                    }
                    "alarmvolume" -> {
                        val clamped = level.coerceIn(0, 100)
                        val ok = setStreamVolume("alarm", clamped)
                        JSONObject().apply {
                            put("ok", ok)
                            put("status", if (ok) "applied" else "failed")
                            put("message", "Phone alarm volume set to $clamped%.")
                        }
                    }
                    "ringermode" -> {
                        val targetMode = mode.ifBlank { if (enabled) "normal" else "silent" }
                        val status = setRingerMode(targetMode)
                        if (status == "needs_dnd_permission") {
                            openDndPolicySettings()
                            JSONObject().apply {
                                put("ok", false)
                                put("status", "needs_dnd_permission")
                                put("message", "Allow Do Not Disturb access for Ultron so I can switch to Silent mode.")
                                put("actionKind", "open_dnd_settings")
                            }
                        } else {
                            JSONObject().apply {
                                put("ok", status == "applied")
                                put("status", status)
                                put("message", "Phone ringer mode set to $targetMode.")
                            }
                        }
                    }
                    "brightness" -> {
                        val clamped = level.coerceIn(1, 100)
                        val ok = setBrightness(clamped)
                        val canWrite = canWriteSystemSettings()
                        JSONObject().apply {
                            put("ok", ok)
                            put("status", if (ok && canWrite) "applied" else if (ok) "needs_write_settings" else "failed")
                            put(
                                "message",
                                if (ok && canWrite) "Phone brightness set to $clamped%."
                                else if (ok) "Screen brightness set to $clamped% inside Ultron. Allow \\"Modify system settings\\" for system-wide control."
                                else "Could not adjust brightness."
                            )
                            if (!canWrite) put("actionKind", "open_write_settings")
                        }
                    }
                    "autobrightness" -> {
                        if (!canWriteSystemSettings()) {
                            JSONObject().apply {
                                put("ok", false)
                                put("status", "needs_write_settings")
                                put("message", "Allow \\"Modify system settings\\" so I can toggle Auto-Brightness.")
                                put("actionKind", "open_write_settings")
                            }
                        } else {
                            Settings.System.putInt(
                                activity.contentResolver,
                                Settings.System.SCREEN_BRIGHTNESS_MODE,
                                if (enabled) Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC
                                else Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
                            )
                            JSONObject().apply {
                                put("ok", true)
                                put("status", "applied")
                                put("message", "Auto-Brightness turned \${if (enabled) "ON" else "OFF"}.")
                            }
                        }
                    }
                    "autorotate" -> {
                        if (canWriteSystemSettings()) {
                            Settings.System.putInt(
                                activity.contentResolver,
                                Settings.System.ACCELEROMETER_ROTATION,
                                if (enabled) 1 else 0
                            )
                            JSONObject().apply {
                                put("ok", true)
                                put("status", "applied")
                                put("message", "Auto-Rotate turned \${if (enabled) "ON" else "OFF"}.")
                            }
                        } else {
                            openSettingsAndQueueToggle("autorotate", enabled, Settings.ACTION_DISPLAY_SETTINGS)
                        }
                    }
                    "dnd" -> {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                            val nm = activity.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                            if (nm != null && nm.isNotificationPolicyAccessGranted) {
                                nm.setInterruptionFilter(
                                    if (enabled) NotificationManager.INTERRUPTION_FILTER_PRIORITY
                                    else NotificationManager.INTERRUPTION_FILTER_ALL
                                )
                                JSONObject().apply {
                                    put("ok", true)
                                    put("status", "applied")
                                    put("message", "Do Not Disturb turned \${if (enabled) "ON" else "OFF"} on your phone.")
                                }
                            } else {
                                openDndPolicySettings()
                                JSONObject().apply {
                                    put("ok", false)
                                    put("status", "needs_dnd_permission")
                                    put("message", "Allow Do Not Disturb access for Ultron to toggle DND in real.")
                                    put("actionKind", "open_dnd_settings")
                                }
                            }
                        } else {
                            JSONObject().apply {
                                put("ok", false)
                                put("status", "unsupported")
                                put("message", "Do Not Disturb control requires Android 6.0 or newer.")
                            }
                        }
                    }
                    "wifi" -> {
                        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                            val wm = activity.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
                            val ok = runCatching { wm?.setWifiEnabled(enabled) == true }.getOrDefault(false)
                            if (ok) {
                                JSONObject().apply {
                                    put("ok", true)
                                    put("status", "applied")
                                    put("message", "Wi-Fi turned \${if (enabled) "ON" else "OFF"} on your phone.")
                                }
                            } else {
                                openSettingsAndQueueToggle("wifi", enabled, Settings.ACTION_WIFI_SETTINGS)
                            }
                        } else {
                            val action = if (UltronAccessibilityService.isServiceActive()) {
                                Settings.ACTION_WIFI_SETTINGS
                            } else {
                                Settings.Panel.ACTION_WIFI
                            }
                            openSettingsAndQueueToggle("wifi", enabled, action, Settings.ACTION_WIFI_SETTINGS)
                        }
                    }
                    "bluetooth" -> {
                        var directOk = false
                        if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.S_V2) {
                            val hasPerm = Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
                                ContextCompat.checkSelfPermission(activity, Manifest.permission.BLUETOOTH_CONNECT) ==
                                PackageManager.PERMISSION_GRANTED
                            if (hasPerm) {
                                val adapter = getBluetoothAdapterSafe()
                                directOk = runCatching {
                                    if (enabled) adapter?.enable() == true else adapter?.disable() == true
                                }.getOrDefault(false)
                            }
                        }
                        if (directOk) {
                            JSONObject().apply {
                                put("ok", true)
                                put("status", "applied")
                                put("message", "Bluetooth turned \${if (enabled) "ON" else "OFF"} on your phone.")
                            }
                        } else {
                            openSettingsAndQueueToggle("bluetooth", enabled, Settings.ACTION_BLUETOOTH_SETTINGS)
                        }
                    }
                    "mobiledata" -> {
                        val action = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && !UltronAccessibilityService.isServiceActive()) {
                            Settings.Panel.ACTION_INTERNET_CONNECTIVITY
                        } else {
                            Settings.ACTION_DATA_ROAMING_SETTINGS
                        }
                        openSettingsAndQueueToggle("mobiledata", enabled, action, Settings.ACTION_WIRELESS_SETTINGS)
                    }
                    "batterysaver" -> {
                        val action = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
                            Settings.ACTION_BATTERY_SAVER_SETTINGS
                        } else {
                            Settings.ACTION_SETTINGS
                        }
                        openSettingsAndQueueToggle("batterysaver", enabled, action, Settings.ACTION_SETTINGS)
                    }
                    "airplanemode" -> {
                        openSettingsAndQueueToggle("airplanemode", enabled, Settings.ACTION_AIRPLANE_MODE_SETTINGS)
                    }
                    "hotspot" -> {
                        openSettingsAndQueueToggle("hotspot", enabled, "android.settings.TETHER_SETTINGS", Settings.ACTION_WIRELESS_SETTINGS)
                    }
                    "location" -> {
                        openSettingsAndQueueToggle("location", enabled, Settings.ACTION_LOCATION_SOURCE_SETTINGS)
                    }
                    "darkmode" -> {
                        openSettingsAndQueueToggle("darkmode", enabled, Settings.ACTION_DISPLAY_SETTINGS)
                    }
                    "screenwakelock" -> {
                        val ok = setKeepScreenOn(enabled)
                        JSONObject().apply {
                            put("ok", ok)
                            put("status", if (ok) "applied" else "failed")
                            put("message", if (enabled) "Keeping your phone screen awake." else "Normal screen timeout restored.")
                        }
                    }
                    else -> {
                        JSONObject().apply {
                            put("ok", false)
                            put("status", "unsupported")
                            put("message", "Setting \\"$setting\\" is not supported directly.")
                        }
                    }
                }
                res.put("realState", JSONObject(getRealDeviceStateJson()))
                res.toString()
            } catch (_: Exception) {
                JSONObject().apply {
                    put("ok", false)
                    put("status", "failed")
                    put("message", "Could not change that setting right now.")
                }.toString()
            }
        }

        private fun isSelfLocationWord(raw: String): Boolean {
            val clean = raw.trim().lowercase().replace(Regex("[.,!?]+$"), "")
            return clean.isEmpty() ||
                clean == "here" ||
                clean == "my location" ||
                clean == "current location" ||
                clean == "my current location" ||
                clean == "the current location" ||
                clean == "this location" ||
                clean == "my place" ||
                clean == "right here"
        }

        @JavascriptInterface
        fun openMapsDirections(origin: String, destination: String): Boolean {
            return try {
                val rawDest = destination.trim()
                if (rawDest.isEmpty()) {
                    return openAppPackage("com.google.android.apps.maps")
                }
                val cleanOrigin = if (isSelfLocationWord(origin)) "" else origin.trim()
                val encodedDest = Uri.encode(rawDest)
                val dirUrl = if (cleanOrigin.isNotEmpty()) {
                    "https://www.google.com/maps/dir/?api=1&origin=\${Uri.encode(cleanOrigin)}&destination=$encodedDest&travelmode=driving"
                } else {
                    "https://www.google.com/maps/dir/?api=1&destination=$encodedDest&travelmode=driving"
                }
                val mapsPkg = "com.google.android.apps.maps"

                // 1. Primary: Google Maps app directions overview (shows route from here/origin to destination)
                val dirIntent = Intent(Intent.ACTION_VIEW, Uri.parse(dirUrl)).apply {
                    setPackage(mapsPkg)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (dirIntent.resolveActivity(activity.packageManager) != null) {
                    activity.startActivity(dirIntent)
                    return true
                }

                // 2. Fallback: native Google Maps navigation intent (when no custom origin was given)
                if (cleanOrigin.isEmpty()) {
                    val navIntent = Intent(Intent.ACTION_VIEW, Uri.parse("google.navigation:q=$encodedDest")).apply {
                        setPackage(mapsPkg)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    if (navIntent.resolveActivity(activity.packageManager) != null) {
                        activity.startActivity(navIntent)
                        return true
                    }
                }

                // 3. Fallback: geo: URI pinned to Google Maps
                val geoIntent = Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=$encodedDest")).apply {
                    setPackage(mapsPkg)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (geoIntent.resolveActivity(activity.packageManager) != null) {
                    activity.startActivity(geoIntent)
                    return true
                }

                // 4. Final fallback: system browser / any Maps handler
                val webIntent = Intent(Intent.ACTION_VIEW, Uri.parse(dirUrl)).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (webIntent.resolveActivity(activity.packageManager) != null) {
                    activity.startActivity(webIntent)
                    return true
                }
                openAppPackage(mapsPkg)
            } catch (_: Exception) {
                false
            }
        }

        private fun checkHasLocationPermission(): Boolean {
            return ContextCompat.checkSelfPermission(
                activity,
                Manifest.permission.ACCESS_FINE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED ||
                ContextCompat.checkSelfPermission(
                    activity,
                    Manifest.permission.ACCESS_COARSE_LOCATION
                ) == PackageManager.PERMISSION_GRANTED
        }

        @JavascriptInterface
        fun hasLocationPermission(): Boolean = checkHasLocationPermission()

        @JavascriptInterface
        fun requestLocationPermission(): Boolean {
            return try {
                activity.runOnUiThread {
                    activity.permissionLauncher.launch(
                        arrayOf(
                            Manifest.permission.ACCESS_COARSE_LOCATION,
                            Manifest.permission.ACCESS_FINE_LOCATION
                        )
                    )
                }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun openLocationSettings(): Boolean {
            return try {
                val intent = Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                activity.startActivity(intent)
                true
            } catch (_: Exception) {
                false
            }
        }

        @SuppressLint("MissingPermission")
        @JavascriptInterface
        fun getCurrentLocationJson(): String {
            return try {
                if (!checkHasLocationPermission()) {
                    return JSONObject().apply {
                        put("ok", false)
                        put("reason", "permission_denied")
                    }.toString()
                }
                val lm = activity.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
                    ?: return JSONObject().apply {
                        put("ok", false)
                        put("reason", "unavailable")
                    }.toString()

                val providers = listOf(
                    LocationManager.GPS_PROVIDER,
                    LocationManager.NETWORK_PROVIDER,
                    LocationManager.PASSIVE_PROVIDER
                )
                val nowMs = System.currentTimeMillis()
                var bestLoc: Location? = null
                for (provider in providers) {
                    val loc = runCatching { lm.getLastKnownLocation(provider) }.getOrNull() ?: continue
                    val prev = bestLoc
                    if (prev == null) {
                        bestLoc = loc
                    } else {
                        val locFresh = nowMs - loc.time < 10 * 60_000L
                        val prevFresh = nowMs - prev.time < 10 * 60_000L
                        val better = when {
                            locFresh && !prevFresh -> true
                            locFresh && prevFresh -> loc.accuracy < prev.accuracy
                            else -> loc.time > prev.time
                        }
                        if (better) bestLoc = loc
                    }
                }

                val cachedFresh = bestLoc != null && (nowMs - bestLoc.time) < 15 * 60_000L
                val isMainThread = Looper.myLooper() == Looper.getMainLooper()
                if (!cachedFresh && !isMainThread) {
                    val enabledProviders = providers.filter { p ->
                        p != LocationManager.PASSIVE_PROVIDER && runCatching { lm.isProviderEnabled(p) }.getOrDefault(false)
                    }
                    if (enabledProviders.isNotEmpty()) {
                        val freshRef = AtomicReference<Location?>(null)
                        val latch = CountDownLatch(1)
                        val targetProvider = if (enabledProviders.contains(LocationManager.NETWORK_PROVIDER)) {
                            LocationManager.NETWORK_PROVIDER
                        } else {
                            enabledProviders.first()
                        }
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                            val cancelSignal = CancellationSignal()
                            runCatching {
                                lm.getCurrentLocation(
                                    targetProvider,
                                    cancelSignal,
                                    activity.mainExecutor
                                ) { loc ->
                                    if (loc != null) freshRef.set(loc)
                                    latch.countDown()
                                }
                                latch.await(4200L, TimeUnit.MILLISECONDS)
                                if (freshRef.get() == null) cancelSignal.cancel()
                            }
                        } else {
                            val listener = object : LocationListener {
                                override fun onLocationChanged(location: Location) {
                                    freshRef.set(location)
                                    runCatching { lm.removeUpdates(this) }
                                    latch.countDown()
                                }
                                @Deprecated("Deprecated in Java")
                                override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
                                override fun onProviderEnabled(provider: String) {}
                                override fun onProviderDisabled(provider: String) {}
                            }
                            runCatching {
                                activity.runOnUiThread {
                                    runCatching {
                                        lm.requestLocationUpdates(targetProvider, 0L, 0f, listener, Looper.getMainLooper())
                                    }.onFailure { latch.countDown() }
                                }
                                latch.await(4200L, TimeUnit.MILLISECONDS)
                                activity.runOnUiThread {
                                    runCatching { lm.removeUpdates(listener) }
                                }
                            }
                        }
                        freshRef.get()?.let { bestLoc = it }
                    } else if (bestLoc == null) {
                        return JSONObject().apply {
                            put("ok", false)
                            put("reason", "location_disabled")
                        }.toString()
                    }
                }

                val finalLoc = bestLoc
                if (finalLoc != null) {
                    JSONObject().apply {
                        put("ok", true)
                        put("lat", finalLoc.latitude)
                        put("lon", finalLoc.longitude)
                        put("accuracy", finalLoc.accuracy.toDouble())
                        put("provider", finalLoc.provider.orEmpty())
                    }.toString()
                } else {
                    JSONObject().apply {
                        put("ok", false)
                        put("reason", "unavailable")
                    }.toString()
                }
            } catch (_: Exception) {
                JSONObject().apply {
                    put("ok", false)
                    put("reason", "unavailable")
                }.toString()
            }
        }
    }

    override fun onDestroy() {
        UltronAccessibilityService.clearKeyguardUnlock()
        if (userPresentRegistered) {
            runCatching { unregisterReceiver(userPresentReceiver) }
            userPresentRegistered = false
        }
        if (activeInstance?.get() === this) {
            activeInstance = null
        }
        mainHandler.removeCallbacksAndMessages(null)
        runCatching {
            nativeRecognizer?.cancel()
            nativeRecognizer?.destroy()
        }
        tts?.stop()
        tts?.shutdown()
        super.onDestroy()
    }
}
`,
    },
    {
      name: 'app/src/main/java/com/ultron/assistant/UltronWakeService.kt',
      content: `package com.ultron.assistant

import android.Manifest
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import java.util.concurrent.atomic.AtomicBoolean

class UltronWakeService : Service() {

    companion object {
        const val ACTION_PAUSE_FOR_FOREGROUND = "com.ultron.assistant.ACTION_PAUSE_FOR_FOREGROUND"
        const val ACTION_RESUME_BACKGROUND = "com.ultron.assistant.ACTION_RESUME_BACKGROUND"
        const val WAKE_LAUNCH_NOTIFICATION_ID = 1002

        @Volatile
        var isRunning: Boolean = false

        @Volatile
        var isForegroundAppActive: Boolean = false

        @Volatile
        private var instance: UltronWakeService? = null

        fun setForegroundActive(context: Context, active: Boolean) {
            isForegroundAppActive = active
            val svc = instance
            if (svc != null) {
                if (active) {
                    svc.pauseForForegroundApp()
                } else {
                    svc.resumeAfterForegroundApp()
                }
            } else if (!active &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
                PackageManager.PERMISSION_GRANTED
            ) {
                runCatching {
                    val intent = Intent(context, UltronWakeService::class.java).apply {
                        action = ACTION_RESUME_BACKGROUND
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        context.startForegroundService(intent)
                    } else {
                        context.startService(intent)
                    }
                }
            }
        }
    }

    private var recognizer: SpeechRecognizer? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var isStopping = false
    private var lastWakeElapsedMs = 0L
    private var useIndianEnglishFallback = false
    private var pendingPartialCommand: String? = null
    private var pendingPartialArmed = false

    private val restartRunnable = Runnable { startListeningLoop() }
    private val partialCommitRunnable = Runnable {
        val armed = pendingPartialArmed
        val cmd = pendingPartialCommand.orEmpty()
        pendingPartialCommand = null
        pendingPartialArmed = false
        if ((armed || cmd.isNotEmpty()) && !isForegroundAppActive && !isStopping) {
            commitWakeTrigger(cmd, armed)
        }
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
        isRunning = true
        createNotificationChannels()
        val started = runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    1001,
                    buildNotification(),
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                )
            } else {
                startForeground(1001, buildNotification())
            }
        }.isSuccess
        if (!started) {
            isRunning = false
            stopSelf()
            return
        }
        if (!isForegroundAppActive) {
            mainHandler.post(restartRunnable)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_PAUSE_FOR_FOREGROUND -> {
                isForegroundAppActive = true
                pauseForForegroundApp()
            }
            ACTION_RESUME_BACKGROUND -> {
                isForegroundAppActive = false
                resumeAfterForegroundApp()
            }
            else -> {
                if (!isForegroundAppActive && recognizer == null) {
                    scheduleRestart(200)
                }
            }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        isStopping = true
        isRunning = false
        if (instance === this) instance = null
        mainHandler.removeCallbacksAndMessages(null)
        destroyRecognizer()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun pauseForForegroundApp() {
        mainHandler.post {
            mainHandler.removeCallbacks(restartRunnable)
            mainHandler.removeCallbacks(partialCommitRunnable)
            pendingPartialCommand = null
            pendingPartialArmed = false
            destroyRecognizer()
        }
    }

    private fun resumeAfterForegroundApp() {
        if (isStopping || isForegroundAppActive) return
        scheduleRestart(350)
    }

    private fun destroyRecognizer() {
        runCatching {
            recognizer?.cancel()
            recognizer?.destroy()
        }
        recognizer = null
    }

    private fun activeWakeWord(): String {
        val prefs = getSharedPreferences(UltronConfig.PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getString(UltronConfig.KEY_WAKE_WORD, UltronConfig.DEFAULT_WAKE_WORD)
            ?.trim()
            ?.lowercase()
            ?.ifEmpty { UltronConfig.DEFAULT_WAKE_WORD }
            ?: UltronConfig.DEFAULT_WAKE_WORD
    }

    private fun startListeningLoop() {
        if (isStopping || isForegroundAppActive) return
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            scheduleRestart(5000)
            return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            scheduleRestart(5000)
            return
        }

        try {
            destroyRecognizer()
            recognizer = SpeechRecognizer.createSpeechRecognizer(this).apply {
                setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {}
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {}
                    override fun onEvent(eventType: Int, params: Bundle?) {}

                    override fun onError(error: Int) {
                        if (isStopping || isForegroundAppActive) return
                        when (error) {
                            SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> scheduleRestart(5000)
                            SpeechRecognizer.ERROR_RECOGNIZER_BUSY,
                            SpeechRecognizer.ERROR_AUDIO -> scheduleRestart(900)
                            12, 13 -> {
                                useIndianEnglishFallback = !useIndianEnglishFallback
                                scheduleRestart(400)
                            }
                            else -> scheduleRestart(260)
                        }
                    }

                    override fun onPartialResults(partialResults: Bundle?) {
                        if (isStopping || isForegroundAppActive) return
                        checkWakeMatches(partialResults, isFinal = false)
                    }

                    override fun onResults(results: Bundle?) {
                        if (isStopping || isForegroundAppActive) return
                        val matched = checkWakeMatches(results, isFinal = true)
                        if (!matched && !isForegroundAppActive) {
                            scheduleRestart(240)
                        }
                    }
                })
            }

            val lang = if (useIndianEnglishFallback) "en-IN" else "en-US"
            val listenIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 4)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1100L)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 900L)
            }
            recognizer?.startListening(listenIntent)
        } catch (_: Exception) {
            scheduleRestart(1000)
        }
    }

    private fun extractWakeMatch(raw: String, wake: String): String? {
        val variants = if (wake == "ultron") {
            listOf("ultron", "altron", "oltron", "eltron", "ultra on", "ultran")
        } else {
            listOf(wake)
        }
        for (variant in variants) {
            val pattern = Regex(
                "(?:^|\\\\s)(?:(?:hey|ok|okay|hi|hello|yo)\\\\s+)?\${Regex.escape(variant)}\\\\b[,:\\\\s]*(.*)$",
                RegexOption.IGNORE_CASE
            )
            val match = pattern.find(raw)
            if (match != null) {
                return match.groupValues[1].trim(' ', ',', ':', '.')
            }
        }
        return null
    }

    private fun checkWakeMatches(bundle: Bundle?, isFinal: Boolean): Boolean {
        val matches = bundle?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) ?: return false
        val wake = activeWakeWord()

        for (raw in matches) {
            val trailing = extractWakeMatch(raw, wake) ?: continue

            if (isFinal) {
                mainHandler.removeCallbacks(partialCommitRunnable)
                pendingPartialCommand = null
                pendingPartialArmed = false
                commitWakeTrigger(trailing, armed = trailing.isEmpty())
                return true
            } else {
                mainHandler.removeCallbacks(partialCommitRunnable)
                if (trailing.isNotEmpty()) {
                    pendingPartialCommand = trailing
                    pendingPartialArmed = false
                    mainHandler.postDelayed(partialCommitRunnable, 950L)
                } else {
                    pendingPartialCommand = ""
                    pendingPartialArmed = true
                    mainHandler.postDelayed(partialCommitRunnable, 550L)
                }
                return true
            }
        }
        return false
    }

    private fun parseDirectMediaGesture(rawCommand: String): String? {
        val clean = rawCommand
            .lowercase()
            .replace(Regex("[^a-z0-9\\\\s]"), " ")
            .replace(Regex("\\\\s+"), " ")
            .trim()
        if (clean.isEmpty()) return null

        // Do not intercept compound commands, app-open requests, or specific-account like requests.
        if (Regex("\\\\b(open|search|find|play|call|message|text|whatsapp|timer|alarm|remind|weather|screenshot|volume|brightness|wifi|bluetooth|latest post|first post|profile|account|real madrid)\\\\b").containsMatchIn(clean)) {
            return null
        }

        val isScrollUp =
            Regex("^(?:please\\\\s+)?(?:scroll|swipe|go)\\\\s+(?:up|back|downwards|to\\\\s+(?:the\\\\s+)?(?:previous|last)\\\\s+(?:reel|video|short|shorts|post|one))(?:\\\\s+(?:the\\\\s+|this\\\\s+)?(?:reel|video|short|shorts|feed|page))?$").matches(clean) ||
                Regex("^(?:please\\\\s+)?(?:previous|last|prev)\\\\s+(?:reel|video|short|shorts|post|one)$").matches(clean) ||
                Regex("^(?:please\\\\s+)?scroll\\\\s+(?:the\\\\s+|this\\\\s+)?(?:reel|video|short|shorts|feed|page)\\\\s+(?:up|back)$").matches(clean)
        if (isScrollUp) return "scroll_up"

        val isScrollDown =
            Regex("^(?:please\\\\s+)?(?:scroll|swipe)(?:\\\\s+(?:down|next|upwards))?(?:\\\\s+(?:the|this|that|to\\\\s+the\\\\s+next|to\\\\s+next|another))?(?:\\\\s+(?:reel|reels|video|videos|short|shorts|feed|page|one))?(?:\\\\s+(?:down|next))?$").matches(clean) ||
                Regex("^(?:please\\\\s+)?(?:next|skip|another)\\\\s+(?:the\\\\s+|this\\\\s+)?(?:reel|video|short|shorts|one)$").matches(clean) ||
                Regex("^(?:please\\\\s+)?swipe\\\\s+up$").matches(clean) ||
                Regex("^(?:please\\\\s+)?go\\\\s+(?:to\\\\s+)?(?:the\\\\s+)?next\\\\s+(?:reel|video|short|shorts|one)$").matches(clean)
        if (isScrollDown) return "scroll_down"

        val isLikeCurrent =
            Regex("^(?:please\\\\s+)?(?:like|heart|love|upvote)\\\\s+(?:the|this|that)?\\\\s*(?:video|reel|short|shorts|post|one|it)$").matches(clean) ||
                Regex("^(?:please\\\\s+)?(?:like|double\\\\s+tap|hit\\\\s+like|press\\\\s+like|tap\\\\s+like|give\\\\s+(?:it|this)\\\\s+a\\\\s+like)(?:\\\\s+(?:to\\\\s+like|the\\\\s+video|the\\\\s+reel|the\\\\s+short|this\\\\s+video|this\\\\s+reel|this\\\\s+short|it))?$").matches(clean) ||
                Regex("^(?:please\\\\s+)?give\\\\s+(?:this|the)\\\\s+(?:video|reel|short|post)\\\\s+a\\\\s+like$").matches(clean)
        if (isLikeCurrent) return "like_current_video"

        return null
    }

    private fun commitWakeTrigger(command: String, armed: Boolean) {
        val directGesture = parseDirectMediaGesture(command)
        val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
        val screenLocked = km?.isKeyguardLocked == true
        val a11y = UltronAccessibilityService.instance

        val now = SystemClock.elapsedRealtime()
        val cooldownMs = if (directGesture != null && !screenLocked && a11y != null) 850L else 2200L
        if (now - lastWakeElapsedMs < cooldownMs) return
        lastWakeElapsedMs = now

        mainHandler.removeCallbacks(restartRunnable)
        mainHandler.removeCallbacks(partialCommitRunnable)
        pendingPartialCommand = null
        pendingPartialArmed = false

        // Release the microphone immediately so gestures or MainActivity run cleanly
        destroyRecognizer()

        // Fast hands-free path: while watching Instagram Reels or YouTube Shorts,
        // scroll or like immediately WITHOUT covering the video with MainActivity!
        if (directGesture != null && !screenLocked && a11y != null) {
            mainHandler.post {
                a11y.performMediaGesture(directGesture)
            }
            if (!isForegroundAppActive && !isStopping) {
                scheduleRestart(550)
            }
            return
        }

        val launchedOnce = AtomicBoolean(false)
        val proceedToLaunch = {
            if (launchedOnce.compareAndSet(false, true)) {
                wakeAndLaunchUltron(command, armed)
                if (!isForegroundAppActive && !isStopping) {
                    scheduleRestart(2200)
                }
            }
        }

        if (a11y != null && !screenLocked) {
            // Capture what the user is currently watching BEFORE MainActivity covers the screen
            mainHandler.postDelayed({ proceedToLaunch() }, 850L)
            a11y.captureScreenSnapshot(excludeUltron = true) {
                mainHandler.post { proceedToLaunch() }
            }
        } else {
            proceedToLaunch()
        }
    }

    private fun wakeAndLaunchUltron(command: String, armed: Boolean) {
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            @Suppress("DEPRECATION")
            val wl = pm.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK or
                    PowerManager.ACQUIRE_CAUSES_WAKEUP or
                    PowerManager.ON_AFTER_RELEASE,
                "Ultron:WakeLock"
            )
            wl.acquire(6500L)
        } catch (_: Exception) {
        }

        val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
        val screenLocked = km?.isKeyguardLocked == true

        val launch = Intent(this, MainActivity::class.java).apply {
            addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            )
            if (command.isNotEmpty()) {
                putExtra("voiceCommand", command)
            }
            putExtra("wakeArmed", armed)
            putExtra("lockedAtWake", screenLocked)
            putExtra("wakeTimestamp", System.currentTimeMillis())
        }

        var launched = false
        val hasOverlay = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this)

        if (hasOverlay) {
            launched = runCatching { startActivity(launch) }.isSuccess
        }

        if (!launched) {
            val a11y = UltronAccessibilityService.instance
            if (a11y != null) {
                launched = runCatching { a11y.startActivity(launch) }.isSuccess
            }
        }

        if (!launched) {
            runCatching { startActivity(launch) }
        }

        if (!hasOverlay || screenLocked) {
            postWakeFullScreenNotification(launch, command, screenLocked)
        }
    }

    private fun postWakeFullScreenNotification(launchIntent: Intent, command: String, screenLocked: Boolean) {
        runCatching {
            val nm = getSystemService(NotificationManager::class.java) ?: return
            val pi = PendingIntent.getActivity(
                this,
                1002,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val msg = when {
                screenLocked && command.isNotEmpty() -> "Password required to run: $command"
                screenLocked -> "Password required — speak your password to unlock"
                command.isNotEmpty() -> "Executing: $command"
                else -> "Tap or speak your instruction to Ultron"
            }
            val notif = NotificationCompat.Builder(this, "ultron_wake_launch_v2")
                .setContentTitle("Ultron Activated")
                .setContentText(msg)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setAutoCancel(true)
                .setTimeoutAfter(3500L)
                .setContentIntent(pi)
                .setFullScreenIntent(pi, true)
                .build()
            nm.notify(WAKE_LAUNCH_NOTIFICATION_ID, notif)
        }
    }

    private fun scheduleRestart(delayMs: Long) {
        if (isStopping || isForegroundAppActive) return
        mainHandler.removeCallbacks(restartRunnable)
        mainHandler.postDelayed(restartRunnable, delayMs)
    }

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java) ?: return
            val serviceChannel = NotificationChannel(
                "ultron_wake_channel",
                "Ultron Always-On Wake Word",
                NotificationManager.IMPORTANCE_LOW
            )
            nm.createNotificationChannel(serviceChannel)

            val wakeLaunchChannel = NotificationChannel(
                "ultron_wake_launch_v2",
                "Ultron Wake Activation",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Wakes and opens Ultron when you say your wake word"
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            }
            nm.createNotificationChannel(wakeLaunchChannel)
        }
    }

    private fun buildNotification(): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, "ultron_wake_channel")
            .setContentTitle("Ultron Active")
            .setContentText("Say \\"\${activeWakeWord()}\\" anytime to open & command Ultron")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setOngoing(true)
            .setContentIntent(openIntent)
            .build()
    }
}
`,
    },
    {
      name: 'app/src/main/java/com/ultron/assistant/UltronVoiceInteractionService.kt',
      content: `package com.ultron.assistant

import android.content.Intent
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService

class UltronVoiceInteractionService : VoiceInteractionService()

class UltronVoiceSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession {
        return object : VoiceInteractionSession(this) {
            override fun onShow(args: Bundle?, showFlags: Int) {
                super.onShow(args, showFlags)
                val launch = Intent(context, MainActivity::class.java).apply {
                    addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK or
                            Intent.FLAG_ACTIVITY_SINGLE_TOP or
                            Intent.FLAG_ACTIVITY_CLEAR_TOP
                    )
                    putExtra("wakeArmed", true)
                }
                context.startActivity(launch)
                finish()
            }
        }
    }
}
`,
    },
    {
      name: 'app/src/main/java/com/ultron/assistant/UltronAccessibilityService.kt',
      content: `package com.ultron.assistant

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.app.KeyguardManager
import android.app.SearchManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.Rect
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.Base64
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.ServerSocket
import kotlin.concurrent.thread
import kotlin.math.max
import kotlin.math.roundToInt

class UltronAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: UltronAccessibilityService? = null

        @Volatile
        private var pendingPackage: String = ""

        @Volatile
        private var pendingQuery: String = ""

        @Volatile
        private var pendingTargetAction: String = ""

        @Volatile
        private var pendingAutoPlay: Boolean = false

        @Volatile
        private var pendingStage: Int = 0

        @Volatile
        private var pendingExpiresAt: Long = 0L

        @Volatile
        private var searchSubmittedForCurrentTask: Boolean = false

        @Volatile
        private var igScrollAttempts: Int = 0

        @Volatile
        private var igFirstPostTapAttempts: Int = 0

        @Volatile
        private var igLastScrollMs: Long = 0L

        @Volatile
        private var igQueuedAtMs: Long = 0L

        @Volatile
        private var igLastPostBounds: Rect? = null

        @Volatile
        private var igDoubleTapAttempted: Boolean = false

        @Volatile
        private var igOpenedPostAtMs: Long = 0L

        @Volatile
        private var igSearchTabTapped: Boolean = false

        @Volatile
        private var igVideoTabTapped: Boolean = false

        @Volatile
        private var igProfileFallbackTapped: Boolean = false

        @Volatile
        private var igActionAtMs: Long = 0L

        @Volatile
        private var spotifySongTapped: Boolean = false

        @Volatile
        private var spotifySearchTabTapped: Boolean = false

        @Volatile
        private var spotifyActionAtMs: Long = 0L

        @Volatile
        private var lastAutoDispatchMs: Long = 0L

        @Volatile
        private var lastScreenPackage: String = ""

        @Volatile
        private var lastScreenText: String = ""

        @Volatile
        private var lastScreenImageBase64: String = ""

        @Volatile
        private var lastScreenCapturedAtMs: Long = 0L

        @Volatile
        private var lastScreenshotAttemptMs: Long = 0L

        const val UNLOCK_STATUS_NONE = "none"
        const val UNLOCK_STATUS_UNLOCKED = "unlocked"
        const val UNLOCK_STATUS_SUBMITTED = "submitted"
        const val UNLOCK_STATUS_BLOCKED = "blocked"

        @Volatile
        private var pendingUnlockSecret: String = ""

        @Volatile
        private var pendingUnlockExpiresAtMs: Long = 0L

        @Volatile
        private var unlockSubmitting: Boolean = false

        @Volatile
        private var unlockSubmitted: Boolean = false

        @Volatile
        private var unlockSwipeRevealTried: Boolean = false

        @Volatile
        private var unlockCallback: ((String) -> Unit)? = null

        @Volatile
        var lastUnlockStatus: String = UNLOCK_STATUS_NONE

        @Volatile
        private var pendingToggleKey: String = ""

        @Volatile
        private var pendingToggleDesired: Boolean = false

        @Volatile
        private var pendingToggleExpiresAtMs: Long = 0L

        @Volatile
        private var pendingToggleClicked: Boolean = false

        @Volatile
        private var pendingToggleClickedAtMs: Long = 0L

        fun isServiceActive(): Boolean = instance != null

        fun queueSystemToggle(settingKey: String, desiredEnabled: Boolean): Boolean {
            val svc = instance ?: return false
            val clean = settingKey.trim().lowercase()
            if (clean.isEmpty()) return false
            pendingToggleKey = clean
            pendingToggleDesired = desiredEnabled
            pendingToggleClicked = false
            pendingToggleClickedAtMs = 0L
            pendingToggleExpiresAtMs = System.currentTimeMillis() + 9_000L
            svc.scheduleSystemToggleChecks()
            return true
        }

        fun clearPendingToggle() {
            pendingToggleKey = ""
            pendingToggleExpiresAtMs = 0L
            pendingToggleClicked = false
            pendingToggleClickedAtMs = 0L
        }

        fun queueKeyguardUnlock(secret: String, onStatus: ((String) -> Unit)? = null): Boolean {
            val cleaned = secret.trim()
            if (cleaned.isEmpty()) return false
            val svc = instance ?: return false
            pendingUnlockSecret = cleaned
            pendingUnlockExpiresAtMs = System.currentTimeMillis() + 14_000L
            unlockSubmitting = false
            unlockSubmitted = false
            unlockSwipeRevealTried = false
            unlockCallback = onStatus
            lastUnlockStatus = UNLOCK_STATUS_NONE
            svc.scheduleKeyguardUnlockChecks()
            return true
        }

        fun clearKeyguardUnlock() {
            pendingUnlockSecret = ""
            pendingUnlockExpiresAtMs = 0L
            unlockSubmitting = false
            unlockSubmitted = false
            unlockSwipeRevealTried = false
            unlockCallback = null
        }

        fun getLastCapturedScreenJson(maxAgeMs: Long = 120_000L): String {
            val svc = instance
            val now = System.currentTimeMillis()
            val age = if (lastScreenCapturedAtMs > 0L) now - lastScreenCapturedAtMs else Long.MAX_VALUE
            val fresh = age in 0..maxAgeMs && (lastScreenText.isNotEmpty() || lastScreenImageBase64.isNotEmpty())
            if (!fresh && svc != null) {
                val (livePkg, liveText) = svc.captureScreenTextFromWindows(excludeUltron = true)
                if (liveText.isNotEmpty()) {
                    lastScreenPackage = livePkg
                    lastScreenText = liveText
                    lastScreenCapturedAtMs = now
                }
            }
            val effectiveAge = if (lastScreenCapturedAtMs > 0L) now - lastScreenCapturedAtMs else -1L
            val hasData = (lastScreenText.isNotEmpty() || lastScreenImageBase64.isNotEmpty()) &&
                effectiveAge in 0..maxAgeMs
            return JSONObject().apply {
                put("ok", hasData)
                put("serviceActive", svc != null)
                put("packageName", lastScreenPackage)
                put("screenText", if (hasData) lastScreenText else "")
                put("imageBase64", if (hasData) lastScreenImageBase64 else "")
                put("mimeType", "image/jpeg")
                put("capturedAtMs", lastScreenCapturedAtMs)
                put("ageMs", effectiveAge)
            }.toString()
        }

        fun queueAutoSearchAndPlay(pkg: String, query: String, autoPlay: Boolean) {
            queueInAppAutomation(
                pkg = pkg,
                query = query,
                targetAction = if (autoPlay) "search_and_play" else "search",
                autoPlay = autoPlay
            )
        }

        fun queueInAppAutomation(
            pkg: String,
            query: String,
            targetAction: String,
            autoPlay: Boolean
        ) {
            val cleanPkg = pkg.trim()
            val cleanQuery = query.trim()
            val cleanAction = targetAction.trim().lowercase()
            val isDirectActionWithoutQuery =
                cleanAction == "play" ||
                    cleanAction == "play_video" ||
                    cleanAction == "play_reel" ||
                    cleanAction == "search_and_play" ||
                    cleanAction == "open_first_post" ||
                    cleanAction == "like_latest_post" ||
                    cleanAction == "tap_text"
            if (cleanQuery.isEmpty() && !isDirectActionWithoutQuery) return
            pendingPackage = cleanPkg
            pendingQuery = cleanQuery
            pendingTargetAction = cleanAction
            pendingAutoPlay = autoPlay ||
                cleanAction == "play" ||
                cleanAction == "play_video" ||
                cleanAction == "play_reel" ||
                cleanAction == "search_and_play"
            pendingStage = 0
            searchSubmittedForCurrentTask = false
            igScrollAttempts = 0
            igFirstPostTapAttempts = 0
            igLastScrollMs = 0L
            igQueuedAtMs = System.currentTimeMillis()
            igLastPostBounds = null
            igDoubleTapAttempted = false
            igOpenedPostAtMs = 0L
            igSearchTabTapped = false
            igVideoTabTapped = false
            igProfileFallbackTapped = false
            igActionAtMs = 0L
            spotifySongTapped = false
            spotifySearchTabTapped = false
            spotifyActionAtMs = 0L
            lastAutoDispatchMs = 0L
            pendingExpiresAt = System.currentTimeMillis() + 36_000L
            instance?.scheduleQueuedPlayChecks()
        }

        fun clearPending() {
            pendingPackage = ""
            pendingQuery = ""
            pendingTargetAction = ""
            pendingAutoPlay = false
            pendingStage = 0
            searchSubmittedForCurrentTask = false
            igScrollAttempts = 0
            igFirstPostTapAttempts = 0
            igLastScrollMs = 0L
            igQueuedAtMs = 0L
            igLastPostBounds = null
            igDoubleTapAttempted = false
            igOpenedPostAtMs = 0L
            igSearchTabTapped = false
            igVideoTabTapped = false
            igProfileFallbackTapped = false
            igActionAtMs = 0L
            spotifySongTapped = false
            spotifySearchTabTapped = false
            spotifyActionAtMs = 0L
            lastAutoDispatchMs = 0L
            pendingExpiresAt = 0L
        }
    }

    @Volatile
    private var running = false
    private var server: ServerSocket? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        running = true
        thread(isDaemon = true) {
            try {
                server = ServerSocket(8080)
                while (running) {
                    val sock = server?.accept() ?: break
                    val raw = sock.getInputStream().bufferedReader().readText()
                    val body = raw.substringAfter("\\r\\n\\r\\n", "{}")
                    runCatching {
                        val json = JSONObject(body)
                        val action = json.optString("action")
                        val params = json.optJSONObject("params") ?: JSONObject()
                        val rootIntentUri = json.optString("intentUri")
                        handleBridgeAction(action, params, rootIntentUri)
                    }
                    val resp = "HTTP/1.1 200 OK\\r\\nAccess-Control-Allow-Origin: *\\r\\nContent-Type: application/json\\r\\n\\r\\n{\\"ok\\":true}"
                    sock.getOutputStream().write(resp.toByteArray())
                    sock.close()
                }
            } catch (_: Exception) {
            }
        }
    }

    private fun scheduleQueuedPlayChecks() {
        val delays = longArrayOf(750L, 1550L, 2500L, 3600L, 4900L, 6400L, 8200L, 10200L)
        for (d in delays) {
            mainHandler.postDelayed({ triggerQueuedPlayIfReady() }, d)
        }
    }

    private fun handleBridgeAction(action: String, params: JSONObject, rootIntentUri: String = "") {
        when (action) {
            "accessibility_gesture",
            "GLOBAL_ACTION_HOME",
            "GLOBAL_ACTION_BACK",
            "GLOBAL_ACTION_RECENTS",
            "GLOBAL_ACTION_NOTIFICATIONS",
            "GLOBAL_ACTION_QUICK_SETTINGS",
            "GLOBAL_ACTION_LOCK_SCREEN",
            "GLOBAL_ACTION_TAKE_SCREENSHOT",
            "READ_ACTIVE_WINDOW_TREE" -> {
                val gesture = when (action) {
                    "GLOBAL_ACTION_HOME" -> "home"
                    "GLOBAL_ACTION_BACK" -> "back"
                    "GLOBAL_ACTION_RECENTS" -> "recents"
                    "GLOBAL_ACTION_NOTIFICATIONS" -> "notifications"
                    "GLOBAL_ACTION_QUICK_SETTINGS" -> "quick_settings"
                    "GLOBAL_ACTION_LOCK_SCREEN" -> "lock_screen"
                    "GLOBAL_ACTION_TAKE_SCREENSHOT" -> "take_screenshot"
                    "READ_ACTIVE_WINDOW_TREE" -> "read_screen"
                    else -> params.optString("gesture")
                }
                when (gesture) {
                    "home" -> performGlobalAction(GLOBAL_ACTION_HOME)
                    "back" -> performGlobalAction(GLOBAL_ACTION_BACK)
                    "recents" -> performGlobalAction(GLOBAL_ACTION_RECENTS)
                    "notifications" -> performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS)
                    "quick_settings" -> performGlobalAction(GLOBAL_ACTION_QUICK_SETTINGS)
                    "lock_screen" -> if (Build.VERSION.SDK_INT >= 28) performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN)
                    "take_screenshot" -> takeSystemScreenshot()
                    "read_screen" -> captureScreenSnapshot(excludeUltron = true, onComplete = null)
                    "scroll_down", "scroll_up", "like_current_video" -> performMediaGesture(gesture)
                }
            }
            "open_app", "LAUNCH_APP", "IN_APP_AUTOMATION" -> {
                val pkg = params.optString("packageName")
                val query = params.optString("query")
                    .ifBlank { params.optString("searchQuery") }
                    .trim()
                val targetAction = params.optString("targetAction").trim().lowercase()
                val intentUri = params.optString("intentUri").ifBlank { rootIntentUri }
                val autoPlay = params.optBoolean(
                    "autoPlay",
                    targetAction == "search_and_play" || targetAction == "play"
                )

                queueInAppAutomation(
                    pkg = pkg,
                    query = query,
                    targetAction = targetAction.ifBlank { if (autoPlay) "search_and_play" else "search" },
                    autoPlay = autoPlay
                )

                var launched = false
                if (autoPlay && query.isNotEmpty()) {
                    val playIntent = Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).apply {
                        if (pkg.isNotEmpty()) setPackage(pkg)
                        putExtra(SearchManager.QUERY, query)
                        putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*")
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    if (playIntent.resolveActivity(packageManager) != null) {
                        startActivity(playIntent)
                        launched = true
                    }
                }

                if (!launched && intentUri.isNotEmpty()) {
                    runCatching {
                        val parsed = if (intentUri.startsWith("intent:")) {
                            Intent.parseUri(intentUri, Intent.URI_INTENT_SCHEME)
                        } else {
                            Intent(Intent.ACTION_VIEW, Uri.parse(intentUri))
                        }
                        parsed.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        if (parsed.resolveActivity(packageManager) != null) {
                            startActivity(parsed)
                            launched = true
                        }
                    }
                }

                if (!launched && pkg.isNotEmpty()) {
                    packageManager.getLaunchIntentForPackage(pkg)?.let {
                        it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        startActivity(it)
                    }
                }
            }
        }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (pendingUnlockSecret.isNotEmpty() && !unlockSubmitting && !unlockSubmitted) {
            if (System.currentTimeMillis() > pendingUnlockExpiresAtMs) {
                notifyUnlockStatus(UNLOCK_STATUS_BLOCKED)
                clearKeyguardUnlock()
            } else {
                val eventPkg = event?.packageName?.toString()?.lowercase().orEmpty()
                if (eventPkg.contains("systemui") || eventPkg.contains("keyguard") || eventPkg.contains("lockscreen") || eventPkg.isEmpty()) {
                    mainHandler.post { tryPerformKeyguardUnlockStep() }
                }
            }
        }
        if (pendingToggleKey.isNotEmpty()) {
            val eventPkg = event?.packageName?.toString()?.lowercase().orEmpty()
            if (eventPkg.contains("settings") || eventPkg == "com.android.systemui" || eventPkg.isEmpty()) {
                mainHandler.post { triggerQueuedToggleIfReady() }
            }
        }
        if (pendingTargetAction.isEmpty() && pendingQuery.isEmpty()) return
        if (System.currentTimeMillis() > pendingExpiresAt) {
            clearPending()
            return
        }
        val pkg = pendingPackage
        val eventPkg = event?.packageName?.toString().orEmpty()
        if (pkg.isEmpty() || eventPkg == pkg) {
            triggerQueuedPlayIfReady()
        }
    }

    private fun scheduleKeyguardUnlockChecks() {
        val delays = longArrayOf(300L, 750L, 1300L, 2000L, 2900L, 3900L, 5200L)
        for (d in delays) {
            mainHandler.postDelayed({ tryPerformKeyguardUnlockStep() }, d)
        }
    }

    private fun notifyUnlockStatus(status: String) {
        lastUnlockStatus = status
        val cb = unlockCallback
        if (cb != null) {
            mainHandler.post { cb.invoke(status) }
        }
    }

    private fun findKeyguardWindowRoots(): List<AccessibilityNodeInfo> {
        val roots = ArrayList<AccessibilityNodeInfo>()
        runCatching {
            for (win in windows.orEmpty()) {
                val r = win.root ?: continue
                val pkg = r.packageName?.toString()?.lowercase().orEmpty()
                val isSys = win.type == AccessibilityWindowInfo.TYPE_SYSTEM ||
                    pkg.contains("systemui") ||
                    pkg.contains("keyguard") ||
                    pkg.contains("lockscreen") ||
                    pkg.contains("biometric")
                if (isSys && pkg != packageName.lowercase()) {
                    roots.add(r)
                }
            }
        }
        runCatching {
            val active = rootInActiveWindow
            if (active != null) {
                val pkg = active.packageName?.toString()?.lowercase().orEmpty()
                if (pkg != packageName.lowercase() &&
                    (pkg.contains("systemui") || pkg.contains("keyguard") || pkg.contains("lockscreen")) &&
                    roots.none { it === active }
                ) {
                    roots.add(active)
                }
            }
        }
        return roots
    }

    private fun findKeyguardPasswordField(allNodes: List<AccessibilityNodeInfo>): AccessibilityNodeInfo? {
        return allNodes.firstOrNull { node ->
            val cls = node.className?.toString().orEmpty()
            val resId = node.viewIdResourceName?.lowercase().orEmpty()
            val isPwdField = node.isPassword ||
                resId.contains("passwordentry") ||
                resId.contains("password_entry") ||
                resId.contains("keyguard_password") ||
                resId.contains("lock_password") ||
                resId.contains("input_password")
            isPwdField && (node.isEditable || cls.contains("EditText"))
        } ?: allNodes.firstOrNull { node ->
            val cls = node.className?.toString().orEmpty()
            val resId = node.viewIdResourceName?.lowercase().orEmpty()
            (node.isEditable || cls.contains("EditText")) &&
                !resId.contains("search") &&
                !resId.contains("url")
        }
    }

    private fun findKeyguardConfirmButton(allNodes: List<AccessibilityNodeInfo>): AccessibilityNodeInfo? {
        return allNodes.firstOrNull { node ->
            val cls = node.className?.toString().orEmpty()
            if (cls.contains("EditText")) return@firstOrNull false
            val resId = node.viewIdResourceName?.lowercase().orEmpty()
            val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
            val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
            if (resId.contains("delete") || resId.contains("backspace") ||
                desc.contains("delete") || desc.contains("backspace") ||
                desc.contains("emergency") || text.contains("emergency") ||
                desc.contains("cancel") || text == "cancel"
            ) {
                return@firstOrNull false
            }
            val idMatch =
                resId.endsWith("key_enter") ||
                    resId.endsWith("btn_enter") ||
                    resId.endsWith("btn_ok") ||
                    resId.endsWith("keyguard_ok") ||
                    resId.endsWith("confirm_button") ||
                    resId.contains("enter_button") ||
                    resId.contains("ok_button") ||
                    resId.contains("key_done")
            val labelMatch =
                desc == "enter" ||
                    desc == "ok" ||
                    desc == "done" ||
                    desc == "confirm" ||
                    desc == "submit" ||
                    desc == "unlock" ||
                    desc == "next" ||
                    desc.contains("checkmark") ||
                    text == "enter" ||
                    text == "ok" ||
                    text == "done" ||
                    text == "confirm"
            (idMatch || labelMatch) && isClickableOrHasClickableParent(node)
        }
    }

    private fun findKeyguardPinDigitButtons(allNodes: List<AccessibilityNodeInfo>): Map<Char, AccessibilityNodeInfo> {
        val wordToDigit = mapOf(
            "zero" to '0', "one" to '1', "two" to '2', "three" to '3', "four" to '4',
            "five" to '5', "six" to '6', "seven" to '7', "eight" to '8', "nine" to '9'
        )
        val digitMap = HashMap<Char, AccessibilityNodeInfo>()
        for (node in allNodes) {
            val resId = node.viewIdResourceName?.lowercase().orEmpty()
            if (resId.contains("clock") || resId.contains("time") || resId.contains("date") ||
                resId.contains("battery") || resId.contains("status_bar") ||
                resId.contains("notification") || resId.contains("carrier") ||
                resId.contains("emergency") || resId.contains("alarm") ||
                resId.contains("delete") || resId.contains("backspace")
            ) {
                continue
            }
            if (!isClickableOrHasClickableParent(node)) continue

            val text = node.text?.toString()?.trim().orEmpty()
            val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
            var digit: Char? = null

            // Check explicit resource IDs first (e.g. key0..key9, digit_0..digit_9)
            val idMatch = Regex("(?:^|[_/])(?:key|digit|pin_key|num|btn)_?([0-9])$").find(resId)
            if (idMatch != null) {
                digit = idMatch.groupValues[1].firstOrNull()
            }
            if (digit == null && text.length == 1 && text[0] in '0'..'9') {
                digit = text[0]
            }
            if (digit == null && text.length in 2..8 && text[0] in '0'..'9' &&
                (text[1] == ' ' || text[1] == '\\n')
            ) {
                digit = text[0]
            }
            if (digit == null && desc.length == 1 && desc[0] in '0'..'9') {
                digit = desc[0]
            }
            if (digit == null && desc in wordToDigit) {
                digit = wordToDigit[desc]
            }
            if (digit == null) {
                val descPrefix = Regex("^([0-9])(?:\\\\s|,|$)").find(desc)
                if (descPrefix != null && desc.length <= 16) {
                    digit = descPrefix.groupValues[1].firstOrNull()
                }
            }

            if (digit != null && !digitMap.containsKey(digit)) {
                digitMap[digit] = node
            }
        }
        return digitMap
    }

    private fun tryPerformKeyguardUnlockStep() {
        val secret = pendingUnlockSecret
        if (secret.isEmpty() || unlockSubmitting || unlockSubmitted) return

        val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
        if (km != null && !km.isKeyguardLocked) {
            clearKeyguardUnlock()
            notifyUnlockStatus(UNLOCK_STATUS_UNLOCKED)
            return
        }

        if (System.currentTimeMillis() > pendingUnlockExpiresAtMs) {
            clearKeyguardUnlock()
            notifyUnlockStatus(UNLOCK_STATUS_BLOCKED)
            return
        }

        val kgRoots = findKeyguardWindowRoots()
        val allNodes = ArrayList<AccessibilityNodeInfo>(220)
        for (r in kgRoots) {
            allNodes.addAll(collectNodes(r))
        }

        // 1. Alphanumeric password field
        val pwdField = findKeyguardPasswordField(allNodes)
        if (pwdField != null) {
            unlockSubmitting = true
            pwdField.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
            pwdField.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            val args = Bundle().apply {
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, secret)
            }
            val setOk = pwdField.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
            if (setOk) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    pwdField.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)
                }
                mainHandler.postDelayed({
                    val stillLocked = (getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager)?.isKeyguardLocked == true
                    if (stillLocked) {
                        val confirmBtn = findKeyguardConfirmButton(
                            findKeyguardWindowRoots().flatMap { collectNodes(it) }
                        )
                        if (confirmBtn != null) {
                            clickNodeOrAncestor(confirmBtn)
                        }
                    }
                    unlockSubmitting = false
                    unlockSubmitted = true
                    pendingUnlockSecret = ""
                    mainHandler.postDelayed({
                        val lockedAfter = (getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager)?.isKeyguardLocked == true
                        notifyUnlockStatus(if (lockedAfter) UNLOCK_STATUS_SUBMITTED else UNLOCK_STATUS_UNLOCKED)
                    }, 950L)
                }, 220L)
                return
            } else {
                unlockSubmitting = false
            }
        }

        // 2. Numeric PIN keypad (requires all digits present & >= 8 distinct keypad buttons detected)
        if (secret.all { it in '0'..'9' }) {
            val digitButtons = findKeyguardPinDigitButtons(allNodes)
            if (digitButtons.size >= 8 && secret.all { digitButtons.containsKey(it) }) {
                unlockSubmitting = true
                val confirmBtnSnapshot = findKeyguardConfirmButton(allNodes)
                secret.forEachIndexed { idx, ch ->
                    val btn = digitButtons[ch]
                    mainHandler.postDelayed({
                        if (btn != null) {
                            if (!clickNodeOrAncestor(btn)) {
                                tapCenterOfNode(btn)
                            }
                        }
                    }, idx * 165L)
                }
                val afterDigitsDelay = secret.length * 165L + 260L
                mainHandler.postDelayed({
                    val kmNow = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
                    if (kmNow != null && !kmNow.isKeyguardLocked) {
                        // Auto-confirm PIN unlocked immediately on the last digit
                        clearKeyguardUnlock()
                        notifyUnlockStatus(UNLOCK_STATUS_UNLOCKED)
                        return@postDelayed
                    }
                    val liveConfirm = findKeyguardConfirmButton(
                        findKeyguardWindowRoots().flatMap { collectNodes(it) }
                    ) ?: confirmBtnSnapshot
                    if (liveConfirm != null) {
                        if (!clickNodeOrAncestor(liveConfirm)) {
                            tapCenterOfNode(liveConfirm)
                        }
                    }
                    unlockSubmitting = false
                    unlockSubmitted = true
                    pendingUnlockSecret = ""
                    mainHandler.postDelayed({
                        val lockedAfter = (getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager)?.isKeyguardLocked == true
                        notifyUnlockStatus(if (lockedAfter) UNLOCK_STATUS_SUBMITTED else UNLOCK_STATUS_UNLOCKED)
                    }, 1050L)
                }, afterDigitsDelay)
                return
            }
        }

        // 3. If locked screen is still showing clock preview instead of bouncer, swipe up once to reveal PIN/password
        if (!unlockSwipeRevealTried) {
            unlockSwipeRevealTried = true
            performVerticalScroll(0.84f, 0.22f, 300L)
        }
    }

    private fun scheduleSystemToggleChecks() {
        val delays = longArrayOf(450L, 950L, 1600L, 2400L, 3400L, 4600L, 6000L)
        for (d in delays) {
            mainHandler.postDelayed({ triggerQueuedToggleIfReady() }, d)
        }
    }

    private fun toggleAliasesFor(key: String): List<String> {
        return when (key) {
            "wifi" -> listOf("use wi-fi", "wi-fi", "wifi")
            "bluetooth" -> listOf("use bluetooth", "bluetooth")
            "mobiledata" -> listOf("mobile data", "cellular data", "use mobile data", "data connection")
            "batterysaver" -> listOf("use battery saver", "battery saver", "power saving", "power saving mode")
            "airplanemode" -> listOf("airplane mode", "flight mode", "aeroplane mode")
            "location" -> listOf("use location", "location", "gps")
            "darkmode" -> listOf("dark theme", "dark mode", "night mode")
            "hotspot" -> listOf("use wi-fi hotspot", "wi-fi hotspot", "mobile hotspot", "portable hotspot", "personal hotspot", "hotspot")
            "autorotate" -> listOf("auto-rotate screen", "auto-rotate", "auto rotate", "rotate screen")
            else -> listOf(key)
        }
    }

    private fun triggerQueuedToggleIfReady() {
        val key = pendingToggleKey
        if (key.isEmpty()) return
        val now = System.currentTimeMillis()
        if (now > pendingToggleExpiresAtMs) {
            clearPendingToggle()
            return
        }
        val active = runCatching { rootInActiveWindow }.getOrNull() ?: return
        val pkg = active.packageName?.toString()?.lowercase().orEmpty()
        if (pkg != "com.android.settings" && !pkg.contains("settings") && pkg != "com.android.systemui") {
            return
        }
        val allNodes = collectNodes(active)
        val aliases = toggleAliasesFor(key)

        // Find a checkable toggle node (Switch / ToggleButton / CheckBox) whose label or row text matches
        var matchedSwitch: AccessibilityNodeInfo? = null
        var bestScore = 0
        for (node in allNodes) {
            val cls = node.className?.toString()?.lowercase().orEmpty()
            val isSwitchLike = node.isCheckable ||
                cls.contains("switch") ||
                cls.contains("togglebutton") ||
                cls.contains("checkbox")
            if (!isSwitchLike) continue

            val ownText = node.text?.toString()?.trim()?.lowercase().orEmpty()
            val ownDesc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
            var rowContext = "$ownText $ownDesc".trim()
            val parent = node.parent
            if (parent != null) {
                val sb = StringBuilder(rowContext)
                for (i in 0 until minOf(parent.childCount, 8)) {
                    val ch = parent.getChild(i) ?: continue
                    val ct = ch.text?.toString()?.trim()?.lowercase().orEmpty()
                    val cd = ch.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
                    if (ct.isNotEmpty()) sb.append(' ').append(ct)
                    if (cd.isNotEmpty()) sb.append(' ').append(cd)
                }
                rowContext = sb.toString().trim()
            }
            val gp = parent?.parent
            if (gp != null && rowContext.length < 4) {
                val sb = StringBuilder(rowContext)
                for (i in 0 until minOf(gp.childCount, 6)) {
                    val ch = gp.getChild(i) ?: continue
                    val ct = ch.text?.toString()?.trim()?.lowercase().orEmpty()
                    if (ct.isNotEmpty()) sb.append(' ').append(ct)
                }
                rowContext = sb.toString().trim()
            }
            if (rowContext.isEmpty()) continue

            // Avoid flipping unrelated sub-toggles like "Wi-Fi calling", "Bluetooth scanning", or "Data roaming"
            if (key == "wifi" && (rowContext.contains("calling") || rowContext.contains("scanning") || rowContext.contains("hotspot") || rowContext.contains("assistant"))) {
                continue
            }
            if (key == "bluetooth" && (rowContext.contains("scanning") || rowContext.contains("tethering"))) {
                continue
            }
            if (key == "mobiledata" && (rowContext.contains("roaming") || rowContext.contains("warning") || rowContext.contains("limit"))) {
                continue
            }
            if (key == "hotspot" && (rowContext.contains("bluetooth") || rowContext.contains("usb") || rowContext.contains("ethernet"))) {
                continue
            }

            var score = 0
            for (alias in aliases) {
                if (ownText == alias || ownDesc == alias) score = maxOf(score, 100)
                else if (rowContext == alias) score = maxOf(score, 90)
                else if (rowContext.contains("use $alias")) score = maxOf(score, 85)
                else if (rowContext.contains(alias)) score = maxOf(score, 60)
            }
            if (score > bestScore && score >= 60) {
                bestScore = score
                matchedSwitch = node
            }
        }

        val target = matchedSwitch ?: return
        val currentlyOn = target.isChecked
        val desired = pendingToggleDesired

        if (currentlyOn == desired) {
            clearPendingToggle()
            // Return smoothly to the previous screen if we already flipped it
            mainHandler.postDelayed({ performGlobalAction(GLOBAL_ACTION_BACK) }, 350L)
            return
        }

        if (!pendingToggleClicked || now - pendingToggleClickedAtMs >= 1100L) {
            val tapped = clickNodeOrAncestor(target) || tapCenterOfNode(target)
            if (tapped) {
                pendingToggleClicked = true
                pendingToggleClickedAtMs = now
                mainHandler.postDelayed({ triggerQueuedToggleIfReady() }, 550L)
            }
        }
    }

    private fun triggerQueuedPlayIfReady() {
        if (pendingToggleKey.isNotEmpty()) {
            triggerQueuedToggleIfReady()
        }
        val query = pendingQuery
        val targetAction = pendingTargetAction
        if (query.isEmpty() && targetAction.isEmpty()) return
        if (System.currentTimeMillis() > pendingExpiresAt) {
            clearPending()
            return
        }
        val pkg = pendingPackage
        val root = findTargetWindowRoot(pkg) ?: return
        val activePkg = root.packageName?.toString().orEmpty()
        if (pkg.isNotEmpty() && activePkg != pkg) return

        val nowMs = System.currentTimeMillis()
        if (nowMs - lastAutoDispatchMs < 350L) return
        lastAutoDispatchMs = nowMs

        val queryLower = query.lowercase()

        // Instagram workflow: open first/latest post on profile, then click Like
        // Always return here so we never fall through and accidentally tap the Search tab
        if (pkg == "com.instagram.android" &&
            (targetAction == "like_latest_post" || targetAction == "open_first_post")
        ) {
            handleInstagramAutomation(root, queryLower, targetAction)
            return
        }

        // Instagram video / reel playback workflow
        if (pkg == "com.instagram.android" &&
            (targetAction == "play_video" ||
                targetAction == "play_reel" ||
                targetAction == "search_and_play" ||
                targetAction == "play")
        ) {
            handleInstagramVideoAutomation(root, queryLower, targetAction)
            return
        }

        // Spotify dedicated song search + play workflow
        if (pkg == "com.spotify.music" &&
            (pendingAutoPlay || targetAction == "play" || targetAction == "search_and_play")
        ) {
            handleSpotifyAutomation(root, queryLower)
            return
        }

        // Media play / search-and-play workflow (YouTube, YouTube Music, etc.)
        if (pendingAutoPlay || targetAction == "play" || targetAction == "search_and_play") {
            val playTarget = findPlayOrResultNode(root, pkg, queryLower)
            if (playTarget != null && (clickNodeOrAncestor(playTarget) || tapCenterOfNode(playTarget))) {
                clearPending()
                return
            }
        }

        // Explicit tap_text workflow
        if (targetAction == "tap_text" && queryLower.isNotEmpty()) {
            val targetNode = collectNodes(root).firstOrNull { node ->
                val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
                val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
                (text.contains(queryLower) || desc.contains(queryLower)) &&
                    isClickableOrHasClickableParent(node)
            }
            if (targetNode != null && clickNodeOrAncestor(targetNode)) {
                clearPending()
                return
            }
        }

        // Fallback: only submit search text if we actually have a non-empty query AND haven't submitted it
        if (query.isNotEmpty() && targetAction != "play" && !searchSubmittedForCurrentTask) {
            val editNode = findEditTextNode(root)
            if (editNode != null) {
                editNode.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
                editNode.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                val args = Bundle().apply {
                    putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, query)
                }
                if (editNode.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) {
                    searchSubmittedForCurrentTask = true
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        editNode.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)
                    }
                    mainHandler.postDelayed({ triggerQueuedPlayIfReady() }, 1600L)
                }
                return
            }

            val searchButton = findSearchTriggerNode(root)
            if (searchButton != null) {
                clickNodeOrAncestor(searchButton)
                mainHandler.postDelayed({ triggerQueuedPlayIfReady() }, 900L)
            }
        }
    }

    private data class GridCandidate(
        val node: AccessibilityNodeInfo,
        val rect: Rect,
        val score: Int,
        val isPinned: Boolean
    )

    private fun isInstagramProfileScreen(allNodes: List<AccessibilityNodeInfo>): Boolean {
        var hits = 0
        for (node in allNodes) {
            val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
            val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
            val resId = node.viewIdResourceName?.lowercase().orEmpty()
            if (resId.contains("profile_header") || resId.contains("profile_tabs") || resId.contains("profile_grid")) {
                return true
            }
            if (text == "posts" || text == "followers" || text == "following" ||
                text == "follow" || text == "message" || desc.contains("profile picture")
            ) {
                hits++
                if (hits >= 2) return true
            }
        }
        return false
    }

    private fun isInstagramLikeButtonNode(node: AccessibilityNodeInfo): Boolean {
        val cls = node.className?.toString().orEmpty()
        if (cls.contains("EditText")) return false
        val resId = node.viewIdResourceName?.lowercase().orEmpty()
        val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
        val text = node.text?.toString()?.trim()?.lowercase().orEmpty()

        // Never match pure like-count labels or social action siblings,
        // but DO allow real heart button descriptions like "Like, 123K likes" or "Like button. Double tap to like."
        val startsWithLikeAction =
            desc == "like" ||
                desc == "unlike" ||
                desc == "liked" ||
                desc.startsWith("like button") ||
                desc.startsWith("like this ") ||
                desc.startsWith("like,") ||
                desc.startsWith("like ") ||
                desc.startsWith("unlike ") ||
                desc == "double tap to like"
        val isCountOrNoise =
            desc.contains("view likes") ||
                desc.contains("liked by") ||
                desc.contains("comment") ||
                desc.contains("share") ||
                desc.contains("send") ||
                desc.contains("save") ||
                desc.contains("bookmark") ||
                desc.contains("more") ||
                resId.contains("like_count") ||
                resId.contains("likes_count") ||
                resId.contains("social_context") ||
                text.contains("likes") ||
                text.contains("others") ||
                (desc.contains("likes") && !startsWithLikeAction)
        if (isCountOrNoise) return false

        val resIdMatch =
            resId.endsWith("row_feed_button_like") ||
                resId.endsWith("clips_like_button") ||
                resId.endsWith("like_button") ||
                resId.contains("ufi_like") ||
                resId.contains("button_like")

        val descMatch =
            desc == "like" ||
                desc == "like button" ||
                desc == "like this post" ||
                desc == "like this reel" ||
                desc == "like this video" ||
                desc == "double tap to like" ||
                desc.startsWith("like ") ||
                desc == "unlike" ||
                desc == "liked" ||
                desc.startsWith("unlike ")

        val textMatch = text == "like" || text == "unlike" || text == "liked"

        return (resIdMatch || descMatch || textMatch) && isClickableOrHasClickableParent(node)
    }

    private fun isNodeAlreadyLiked(node: AccessibilityNodeInfo): Boolean {
        val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
        val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
        if (node.isSelected) return true
        if (desc == "unlike" || desc.startsWith("unlike ") || desc == "liked" || text == "unlike" || text == "liked") {
            return true
        }
        val parent = node.parent
        if (parent != null && parent.isSelected) return true
        return false
    }

    private fun scheduleInstagramChecks(delays: LongArray) {
        for (delay in delays) {
            mainHandler.postDelayed({ triggerQueuedPlayIfReady() }, delay)
        }
    }

    private fun handleInstagramAutomation(
        root: AccessibilityNodeInfo,
        queryLower: String,
        targetAction: String
    ): Boolean {
        val allNodes = collectNodes(root)
        val displayHeight = resources.displayMetrics.heightPixels
        val displayWidth = resources.displayMetrics.widthPixels
        val now = System.currentTimeMillis()
        val onProfile = isInstagramProfileScreen(allNodes)

        // Step 1: If we are inside a post / reel (or stage >= 1), try to find & tap Like safely
        if (targetAction == "like_latest_post" && (pendingStage >= 1 || !onProfile)) {
            val likeCandidates = allNodes.filter { isInstagramLikeButtonNode(it) }
            val alreadyLikedNode = likeCandidates.firstOrNull { isNodeAlreadyLiked(it) }
            if (alreadyLikedNode != null) {
                clearPending()
                return true
            }

            val likeNode = likeCandidates.firstOrNull()
            if (likeNode != null) {
                val tapped = clickNodeOrAncestor(likeNode) || tapCenterOfNode(likeNode)
                if (tapped) {
                    clearPending()
                    return true
                }
            }

            // Final idempotent fallback on Instagram: double-tapping the media center ONLY likes
            // the post/reel and NEVER unlikes an already-liked post.
            if (!onProfile && pendingStage >= 1 && !igDoubleTapAttempted &&
                igOpenedPostAtMs > 0L && now - igOpenedPostAtMs >= 1600L
            ) {
                igDoubleTapAttempted = true
                if (doubleTapAt(displayWidth * 0.50f, displayHeight * 0.44f)) {
                    clearPending()
                    return true
                }
            }

            // If inside a post/reel and Like bar isn't visible yet (e.g. tall portrait post),
            // nudge scroll down slightly so the Like heart row enters the viewport.
            if (!onProfile && pendingStage >= 1 && igScrollAttempts < 1 && now - igLastScrollMs > 1200L) {
                igScrollAttempts++
                igLastScrollMs = now
                performVerticalScroll(0.74f, 0.46f, 240L)
                scheduleInstagramChecks(longArrayOf(650L, 1300L, 2100L))
                return true
            }
        }

        // Step 2: Retry tapping cached first post bounds with a raw coordinate gesture
        // if ACTION_CLICK ran once but Instagram is still showing the profile page.
        val cachedBounds = igLastPostBounds
        if (onProfile && cachedBounds != null && igFirstPostTapAttempts == 1 && now - igLastScrollMs > 1100L) {
            igFirstPostTapAttempts = 2
            igLastScrollMs = now
            if (tapAt(cachedBounds.exactCenterX(), cachedBounds.exactCenterY())) {
                pendingStage = 1
                igOpenedPostAtMs = now
                if (targetAction == "open_first_post") {
                    clearPending()
                } else {
                    scheduleInstagramChecks(longArrayOf(800L, 1550L, 2400L, 3400L, 4600L))
                }
                return true
            }
        }

        // Step 3: Find & tap the latest post tile on the 3-column Instagram profile grid
        if (onProfile || pendingStage == 0) {
            val minTileW = (displayWidth * 0.24f).toInt()
            val maxTileW = (displayWidth * 0.42f).toInt()
            val minTileH = (displayWidth * 0.20f).toInt()
            val maxTileH = (displayWidth * 0.68f).toInt()

            val candidates = ArrayList<GridCandidate>()

            for (node in allNodes) {
                val cls = node.className?.toString().orEmpty()
                if (cls.contains("EditText")) continue

                val rect = Rect()
                node.getBoundsInScreen(rect)
                if (rect.top < (displayHeight * 0.16f).toInt() ||
                    rect.bottom > (displayHeight * 0.90f).toInt() ||
                    rect.top >= (displayHeight * 0.86f).toInt() ||
                    rect.width() <= 0 || rect.height() <= 0
                ) {
                    continue
                }

                val resId = node.viewIdResourceName?.lowercase().orEmpty()
                val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
                val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
                val combined = "$text $desc".trim()

                val isHardNavNoise =
                    resId.contains("profile_header") ||
                        resId.contains("bottom_navigation") ||
                        resId.contains("tab_") ||
                        resId.contains("clips_tab") ||
                        resId.contains("action_bar") ||
                        combined.contains("profile picture") ||
                        combined.contains("suggested for you") ||
                        combined.contains("edit profile") ||
                        combined.contains("share profile") ||
                        (combined.length in 1..26 && (
                            combined == "follow" ||
                                combined == "following" ||
                                combined == "message" ||
                                combined == "email" ||
                                combined == "contact" ||
                                combined == "call" ||
                                combined == "subscribe" ||
                                combined == "search" ||
                                combined == "home" ||
                                combined == "reels" ||
                                combined == "posts" ||
                                combined == "tagged" ||
                                combined == "back" ||
                                combined == "options" ||
                                combined == "menu" ||
                                combined == "more" ||
                                combined == "story" ||
                                combined == "highlight" ||
                                combined == "highlights"
                            ))
                if (isHardNavNoise) continue

                val isGridResId =
                    resId.contains("image_button") ||
                        resId.contains("media_set") ||
                        resId.contains("grid_item") ||
                        resId.contains("profile_grid") ||
                        resId.contains("clips_grid") ||
                        resId.contains("media_grid") ||
                        resId.contains("thumbnail")

                val isGridDesc =
                    desc.contains("photo by") ||
                        desc.contains("reel by") ||
                        desc.contains("video by") ||
                        desc.contains("carousel by") ||
                        desc.contains("post by") ||
                        desc.contains("image by") ||
                        desc.contains("album by") ||
                        desc.contains("clip by") ||
                        desc.contains("row 1") ||
                        desc.contains("column 1") ||
                        desc.contains("pinned post") ||
                        desc.contains("pinned reel")

                val isThreeColGeometry =
                    rect.top > (displayHeight * 0.28f).toInt() &&
                        rect.width() in minTileW..maxTileW &&
                        rect.height() in minTileH..maxTileH

                if (!isGridResId && !isGridDesc && !isThreeColGeometry) continue
                if (!node.isClickable && !isClickableOrHasClickableParent(node) && !isGridResId) continue

                var score = 0
                if (isGridDesc) score += 60
                if (isGridResId) score += 50
                if (isThreeColGeometry) score += 35
                if (node.isClickable) score += 15
                if (cls.contains("ImageView") || cls.contains("Button") || cls.contains("ViewGroup") || cls.contains("FrameLayout")) {
                    score += 5
                }

                val isPinned = desc.contains("pinned") || text.contains("pinned")
                if (score >= 50) {
                    candidates.add(GridCandidate(node, rect, score, isPinned))
                }
            }

            if (candidates.isNotEmpty()) {
                // Sort row-by-row (60px tolerance), then left-to-right (top-leftmost post first)
                val sorted = candidates.sortedWith { a, b ->
                    val rowDiff = a.rect.top - b.rect.top
                    if (kotlin.math.abs(rowDiff) > 60) {
                        rowDiff
                    } else {
                        val colDiff = a.rect.left - b.rect.left
                        if (kotlin.math.abs(colDiff) > 20) colDiff else b.score - a.score
                    }
                }
                // For "like_latest_post", prefer the first non-pinned tile if row 1 has a pinned post
                val targetCandidate = if (targetAction == "like_latest_post") {
                    sorted.firstOrNull { !it.isPinned } ?: sorted.first()
                } else {
                    sorted.first()
                }

                igLastPostBounds = Rect(targetCandidate.rect)
                igFirstPostTapAttempts = 1
                igLastScrollMs = now
                val clicked = clickNodeOrAncestor(targetCandidate.node) ||
                    tapAt(targetCandidate.rect.exactCenterX(), targetCandidate.rect.exactCenterY())
                if (clicked) {
                    pendingStage = 1
                    igOpenedPostAtMs = now
                    if (targetAction == "open_first_post") {
                        clearPending()
                    } else {
                        scheduleInstagramChecks(longArrayOf(850L, 1650L, 2550L, 3650L, 5000L))
                    }
                    return true
                }
            }

            // If we're on a profile page with a tall bio/highlights strip pushing posts below the fold, scroll up
            if (onProfile && igScrollAttempts < 2 && now - igQueuedAtMs > 1500L && now - igLastScrollMs > 1300L) {
                igScrollAttempts++
                igLastScrollMs = now
                performVerticalScroll(0.78f, 0.38f, 280L)
                scheduleInstagramChecks(longArrayOf(750L, 1500L, 2400L))
                return true
            }
        }

        // Step 4: Fallback if Instagram opened Search/Home instead of the profile deep link
        if (!onProfile && pendingStage == 0 && queryLower.isNotEmpty() && !searchSubmittedForCurrentTask) {
            val handleToken = queryLower.replace(" ", "")
            val matchingProfileRow = allNodes.firstOrNull { node ->
                val cls = node.className?.toString().orEmpty()
                if (cls.contains("EditText")) return@firstOrNull false
                val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
                val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
                val combined = "$text $desc"
                (combined.contains(queryLower) || combined.contains(handleToken)) &&
                    !combined.contains("search") &&
                    isClickableOrHasClickableParent(node)
            }
            if (matchingProfileRow != null && clickNodeOrAncestor(matchingProfileRow)) {
                searchSubmittedForCurrentTask = true
                scheduleInstagramChecks(longArrayOf(1100L, 2000L, 3200L))
                return true
            }
        }

        return false
    }

    private fun handleInstagramVideoAutomation(
        root: AccessibilityNodeInfo,
        queryLower: String,
        targetAction: String
    ): Boolean {
        val allNodes = collectNodes(root)
        val displayHeight = resources.displayMetrics.heightPixels
        val displayWidth = resources.displayMetrics.widthPixels
        val now = System.currentTimeMillis()

        // Case A: Generic "play a reel / video on Instagram" (no specific topic)
        if (queryLower.isEmpty() || targetAction == "play_reel") {
            val onReelsViewer = allNodes.any { node ->
                val resId = node.viewIdResourceName?.lowercase().orEmpty()
                resId.contains("clips_viewer") || resId.contains("reel_viewer")
            }
            if (onReelsViewer) {
                clearPending()
                return true
            }
            val reelsTab = allNodes.firstOrNull { node ->
                val rect = Rect()
                node.getBoundsInScreen(rect)
                val resId = node.viewIdResourceName?.lowercase().orEmpty()
                val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
                val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
                val inBottomBar = rect.top > (displayHeight * 0.78f).toInt()
                inBottomBar &&
                    (resId.contains("clips_tab") ||
                        resId.contains("reels_tab") ||
                        desc == "reels" ||
                        text == "reels") &&
                    isClickableOrHasClickableParent(node)
            }
            if (reelsTab != null && (clickNodeOrAncestor(reelsTab) || tapCenterOfNode(reelsTab))) {
                clearPending()
                return true
            }
            return false
        }

        // Case B: Specific topic video/reel playback on Instagram
        // Step 1: Open Search tab and submit the query text
        if (!searchSubmittedForCurrentTask) {
            val editNode = findEditTextNode(root)
            if (editNode != null) {
                editNode.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
                editNode.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                val args = Bundle().apply {
                    putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, pendingQuery)
                }
                if (editNode.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) {
                    searchSubmittedForCurrentTask = true
                    pendingStage = 1
                    igActionAtMs = now
                    val imeSent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        editNode.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)
                    } else {
                        false
                    }
                    if (!imeSent) {
                        // Some Instagram versions require tapping the first search suggestion row to execute search
                        mainHandler.postDelayed({ triggerQueuedPlayIfReady() }, 900L)
                    }
                    scheduleInstagramChecks(longArrayOf(1100L, 2000L, 3100L, 4400L, 5800L))
                    return true
                }
            }

            // Tap top search bar placeholder if visible (Explore screen)
            val searchBox = allNodes.firstOrNull { node ->
                val rect = Rect()
                node.getBoundsInScreen(rect)
                val resId = node.viewIdResourceName?.lowercase().orEmpty()
                val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
                val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
                rect.top < (displayHeight * 0.22f).toInt() &&
                    rect.bottom > (displayHeight * 0.04f).toInt() &&
                    (resId.contains("search_edit_text") ||
                        resId.contains("search_bar") ||
                        desc == "search" ||
                        text == "search" ||
                        text.contains("ask meta ai") ||
                        text.contains("search with meta ai")) &&
                    isClickableOrHasClickableParent(node)
            }
            if (searchBox != null && (clickNodeOrAncestor(searchBox) || tapCenterOfNode(searchBox))) {
                igActionAtMs = now
                scheduleInstagramChecks(longArrayOf(500L, 1050L, 1750L))
                return true
            }

            // Tap bottom Search / Explore tab
            if (!igSearchTabTapped) {
                val searchTab = allNodes.firstOrNull { node ->
                    val rect = Rect()
                    node.getBoundsInScreen(rect)
                    val resId = node.viewIdResourceName?.lowercase().orEmpty()
                    val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
                    val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
                    val inBottom = rect.top > (displayHeight * 0.78f).toInt()
                    inBottom &&
                        (resId.contains("search_tab") ||
                            desc.contains("search and explore") ||
                            desc == "search" ||
                            text == "search") &&
                        isClickableOrHasClickableParent(node)
                }
                if (searchTab != null && (clickNodeOrAncestor(searchTab) || tapCenterOfNode(searchTab))) {
                    igSearchTabTapped = true
                    igActionAtMs = now
                    scheduleInstagramChecks(longArrayOf(750L, 1500L, 2400L))
                    return true
                }
            }
            return false
        }

        // Step 2: Search submitted — handle results screen or profile fallback
        val queryTokens = queryLower
            .split(Regex("\\\\s+"))
            .filter { it.length >= 3 }

        // If we opened a matching profile (e.g. "play Real Madrid video on Instagram"),
        // switch to the profile's Reels tab once, then tap the first reel tile.
        val onProfile = isInstagramProfileScreen(allNodes)
        if (onProfile && !igVideoTabTapped) {
            val profileReelsTab = allNodes.firstOrNull { node ->
                val rect = Rect()
                node.getBoundsInScreen(rect)
                val resId = node.viewIdResourceName?.lowercase().orEmpty()
                val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
                val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
                rect.top in (displayHeight * 0.20f).toInt()..(displayHeight * 0.74f).toInt() &&
                    (resId.contains("clips_tab") ||
                        resId.contains("reels_tab") ||
                        desc == "reels" ||
                        desc.startsWith("reels") ||
                        text == "reels") &&
                    isClickableOrHasClickableParent(node)
            }
            if (profileReelsTab != null && (clickNodeOrAncestor(profileReelsTab) || tapCenterOfNode(profileReelsTab))) {
                igVideoTabTapped = true
                igActionAtMs = now
                scheduleInstagramChecks(longArrayOf(850L, 1650L, 2600L))
                return true
            }
        }

        // On Search Results screen: tap the "Reels" or "Videos" top filter tab first if visible
        if (!onProfile && !igVideoTabTapped && now - igActionAtMs >= 500L) {
            val filterTab = allNodes.firstOrNull { node ->
                val rect = Rect()
                node.getBoundsInScreen(rect)
                val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
                val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
                rect.top in (displayHeight * 0.08f).toInt()..(displayHeight * 0.28f).toInt() &&
                    (text == "reels" ||
                        desc == "reels" ||
                        text == "videos" ||
                        desc == "videos" ||
                        text == "video" ||
                        desc == "video") &&
                    isClickableOrHasClickableParent(node)
            }
            if (filterTab != null && (clickNodeOrAncestor(filterTab) || tapCenterOfNode(filterTab))) {
                igVideoTabTapped = true
                igActionAtMs = now
                scheduleInstagramChecks(longArrayOf(900L, 1750L, 2700L, 3900L))
                return true
            }
        }

        // Step 3: Score & tap the best Reel / Video thumbnail tile on the results screen or profile Reels tab
        if (now - igActionAtMs >= 650L) {
            var bestVideoNode: AccessibilityNodeInfo? = null
            var bestVideoScore = 0
            val minTileW = (displayWidth * 0.22f).toInt()
            val minTileH = (displayWidth * 0.20f).toInt()

            for (node in allNodes) {
                val cls = node.className?.toString().orEmpty()
                if (cls.contains("EditText")) continue
                val rect = Rect()
                node.getBoundsInScreen(rect)
                if (rect.top < (displayHeight * 0.16f).toInt() ||
                    rect.bottom > (displayHeight * 0.90f).toInt() ||
                    rect.width() < minTileW ||
                    rect.height() < minTileH
                ) {
                    continue
                }
                val resId = node.viewIdResourceName?.lowercase().orEmpty()
                val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
                val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
                val combined = "$text $desc".trim()

                val isNoise =
                    resId.contains("bottom_navigation") ||
                        resId.contains("profile_header") ||
                        resId.contains("action_bar") ||
                        resId.contains("search_row") ||
                        resId.contains("row_search") ||
                        combined.contains("profile picture") ||
                        combined.contains("suggested for you") ||
                        combined.contains("see all results") ||
                        combined.startsWith("search ") ||
                        combined == "follow" ||
                        combined == "following" ||
                        combined == "message"
                if (isNoise) continue

                val isMediaRes =
                    resId.contains("image_button") ||
                        resId.contains("clips_grid") ||
                        resId.contains("media_set") ||
                        resId.contains("grid_item") ||
                        resId.contains("thumbnail") ||
                        resId.contains("preview") ||
                        resId.contains("video")
                val isVideoDesc =
                    desc.contains("reel") ||
                        desc.contains("video") ||
                        desc.contains("clip") ||
                        desc.contains("watch") ||
                        desc.contains("play")
                val isGridDesc =
                    isVideoDesc ||
                        desc.contains("photo by") ||
                        desc.contains("post by") ||
                        desc.contains("carousel by") ||
                        desc.contains("row 1") ||
                        desc.contains("column 1")

                val tokenHits = if (queryTokens.isNotEmpty()) {
                    queryTokens.count { combined.contains(it) }
                } else {
                    0
                }
                val isTileShape = rect.width() <= (displayWidth * 0.56f).toInt() && rect.top >= (displayHeight * 0.22f).toInt()

                if (!isMediaRes && !isGridDesc && !(igVideoTabTapped && isTileShape)) continue
                if (!node.isClickable && !isClickableOrHasClickableParent(node) && !isMediaRes) continue

                var score = 0
                if (isVideoDesc) score += 60
                else if (isGridDesc) score += 35
                if (isMediaRes) score += 35
                if (tokenHits > 0) score += tokenHits * 20
                if (isTileShape) score += 20
                if (igVideoTabTapped && isTileShape) score += 20
                if (node.isClickable) score += 10

                if (score >= 50 && score > bestVideoScore) {
                    bestVideoScore = score
                    bestVideoNode = node
                }
            }

            if (bestVideoNode != null && (clickNodeOrAncestor(bestVideoNode) || tapCenterOfNode(bestVideoNode))) {
                clearPending()
                return true
            }
        }

        // Step 4: Fallback if Instagram is still showing search suggestions / accounts list after SET_TEXT
        if (!onProfile && !igProfileFallbackTapped && now - igActionAtMs >= 1000L) {
            val handleToken = queryLower.replace(" ", "")
            val suggestionRow = allNodes.firstOrNull { node ->
                val cls = node.className?.toString().orEmpty()
                if (cls.contains("EditText")) return@firstOrNull false
                val rect = Rect()
                node.getBoundsInScreen(rect)
                if (rect.top < (displayHeight * 0.11f).toInt() ||
                    rect.top > (displayHeight * 0.65f).toInt() ||
                    rect.height() < 60
                ) {
                    return@firstOrNull false
                }
                val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
                val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
                val combined = "$text $desc".trim()
                val matches = combined.contains(queryLower) ||
                    (handleToken.length >= 3 && combined.contains(handleToken)) ||
                    (queryTokens.isNotEmpty() && queryTokens.count { combined.contains(it) } >= 1)
                matches &&
                    !combined.contains("clear") &&
                    !combined.contains("cancel") &&
                    isClickableOrHasClickableParent(node)
            }
            if (suggestionRow != null && (clickNodeOrAncestor(suggestionRow) || tapCenterOfNode(suggestionRow))) {
                igProfileFallbackTapped = true
                igActionAtMs = now
                scheduleInstagramChecks(longArrayOf(1050L, 1950L, 3000L, 4200L))
                return true
            }
        }

        return false
    }

    private fun hasSpotifyPauseButton(allNodes: List<AccessibilityNodeInfo>): Boolean {
        return allNodes.any { node ->
            val resId = node.viewIdResourceName?.lowercase().orEmpty()
            val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
            val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
            desc == "pause" ||
                desc == "pause button" ||
                desc.startsWith("pause ") ||
                text == "pause" ||
                resId.endsWith("pause_button")
        }
    }

    private fun spotifyMeaningfulTokens(queryLower: String): List<String> {
        val stopWords = setOf(
            "of", "the", "to", "in", "on", "at", "by", "for", "and", "or",
            "a", "an", "is", "it", "my", "me", "you", "with", "from",
            "song", "songs", "track", "tracks", "music", "play", "open", "spotify"
        )
        val raw = queryLower
            .replace(Regex("[^a-z0-9\\\\s]"), " ")
            .split(Regex("\\\\s+"))
            .filter { it.isNotEmpty() }
        val filtered = raw.filter { it.length >= 2 && it !in stopWords }
        if (filtered.isNotEmpty()) return filtered
        return raw.filter { it.length >= 3 }.ifEmpty { raw.filter { it.length >= 2 } }
    }

    private fun isSpotifySearchResultsScreen(
        allNodes: List<AccessibilityNodeInfo>,
        queryLower: String,
        tokens: List<String>
    ): Boolean {
        val displayHeight = resources.displayMetrics.heightPixels
        for (node in allNodes) {
            val cls = node.className?.toString().orEmpty()
            val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
            val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
            if (cls.contains("EditText") && text.isNotEmpty()) {
                if (queryLower.isNotEmpty() &&
                    (text.contains(queryLower) || (tokens.isNotEmpty() && tokens.any { text.contains(it) }))
                ) {
                    return true
                }
            }
            val combined = "$text $desc".trim()
            if (combined == "top result" ||
                combined == "top results" ||
                combined == "search results" ||
                combined == "songs" ||
                combined == "artists" ||
                combined == "albums" ||
                combined == "playlists"
            ) {
                val rect = Rect()
                node.getBoundsInScreen(rect)
                if (rect.top < (displayHeight * 0.65f).toInt()) {
                    return true
                }
            }
        }
        return false
    }

    private fun spotifyMinTokenHits(tokenCount: Int): Int {
        return when {
            tokenCount <= 0 -> Int.MAX_VALUE
            tokenCount == 1 -> 1
            else -> (tokenCount + 1) / 2
        }
    }

    private fun findSpotifyQueryMatchedPlayButton(
        allNodes: List<AccessibilityNodeInfo>,
        queryLower: String,
        tokens: List<String>
    ): AccessibilityNodeInfo? {
        if (queryLower.isEmpty() || tokens.isEmpty()) return null
        val minHits = spotifyMinTokenHits(tokens.size)
        return allNodes.firstOrNull { node ->
            val cls = node.className?.toString().orEmpty()
            if (cls.contains("EditText")) return@firstOrNull false
            val resId = node.viewIdResourceName?.lowercase().orEmpty()
            val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
            val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
            val combined = "$text $desc".trim()
            if (combined.contains("pause") || combined.contains("google play") ||
                combined.contains("play store") || combined.contains("autoplay")
            ) {
                return@firstOrNull false
            }
            val isPlayBtn =
                resId.endsWith("play_button") ||
                    resId.endsWith("btn_play") ||
                    resId.endsWith("floating_play_button") ||
                    desc == "play" ||
                    desc == "play button" ||
                    desc.startsWith("play ") ||
                    text == "play"
            if (!isPlayBtn || !isClickableOrHasClickableParent(node)) return@firstOrNull false

            // Direct label match (e.g. "Play Blinding Lights" or "Play Shape of You")
            val directHits = tokens.count { combined.contains(it) }
            if (combined.contains(queryLower) || directHits >= minHits) {
                return@firstOrNull true
            }
            // Or sibling text inside parent/grandparent matches the song title (e.g. Top Result card Play button)
            var parent: AccessibilityNodeInfo? = node.parent
            var depth = 0
            while (parent != null && depth < 4) {
                var childHit = false
                for (i in 0 until parent.childCount) {
                    val ch = parent.getChild(i) ?: continue
                    val ct = ch.text?.toString()?.trim()?.lowercase().orEmpty()
                    val cd = ch.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
                    val cAll = "$ct $cd".trim()
                    if (cAll.isEmpty()) continue
                    val sibHits = tokens.count { cAll.contains(it) }
                    if (cAll.contains(queryLower) || sibHits >= minHits) {
                        childHit = true
                        break
                    }
                }
                if (childHit) return@firstOrNull true
                parent = parent.parent
                depth++
            }
            false
        }
    }

    private fun findSpotifyMatchingSongRow(
        allNodes: List<AccessibilityNodeInfo>,
        queryLower: String,
        tokens: List<String>
    ): AccessibilityNodeInfo? {
        if (queryLower.isEmpty() || tokens.isEmpty()) return null
        val displayHeight = resources.displayMetrics.heightPixels
        val minHits = spotifyMinTokenHits(tokens.size)
        var bestNode: AccessibilityNodeInfo? = null
        var bestScore = 0

        for (node in allNodes) {
            val cls = node.className?.toString().orEmpty()
            if (cls.contains("EditText")) continue
            val rect = Rect()
            node.getBoundsInScreen(rect)
            if (rect.top < (displayHeight * 0.14f).toInt() ||
                rect.bottom > (displayHeight * 0.84f).toInt() ||
                rect.height() < 30 ||
                rect.width() < 60
            ) {
                continue
            }
            val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
            val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
            val combined = "$text $desc".trim()
            if (combined.length < 2) continue

            val isNoise =
                combined == "home" ||
                    combined == "search" ||
                    combined == "your library" ||
                    combined == "premium" ||
                    combined == "create" ||
                    combined == "all" ||
                    combined == "songs" ||
                    combined == "artists" ||
                    combined == "albums" ||
                    combined == "playlists" ||
                    combined == "podcasts" ||
                    combined == "profiles" ||
                    combined == "genres" ||
                    combined == "top result" ||
                    combined == "top results" ||
                    combined == "search results" ||
                    combined == "play" ||
                    combined == "pause" ||
                    combined == "shuffle" ||
                    combined == "like" ||
                    combined == "unlike" ||
                    combined == "save" ||
                    combined == "follow" ||
                    combined == "following" ||
                    combined == "download" ||
                    combined == "downloaded" ||
                    combined.contains("clear query") ||
                    combined.contains("what do you want to listen") ||
                    combined.contains("more options") ||
                    combined.contains("voice search") ||
                    combined.contains("recent searches") ||
                    combined.contains("remove") ||
                    combined.contains("add to") ||
                    combined.contains("back")
            if (isNoise) continue

            val hasClickable = isClickableOrHasClickableParent(node)
            val isTextView = cls.contains("TextView")
            if (!hasClickable && !isTextView) continue

            val exactMatch = combined == queryLower || combined.contains(queryLower)
            val hits = tokens.count { combined.contains(it) }
            if (!exactMatch && hits < minHits) continue

            var score = 0
            if (combined == queryLower) score += 85
            else if (combined.contains(queryLower)) score += 62
            score += hits * 22
            if (hits == tokens.size) score += 18

            // Prefer rows whose own or sibling text labels them as a Song / Track / Single
            var siblingContext = combined
            val parent = node.parent
            if (parent != null) {
                val sb = StringBuilder(combined)
                for (i in 0 until minOf(parent.childCount, 8)) {
                    val ch = parent.getChild(i) ?: continue
                    val ct = ch.text?.toString()?.trim()?.lowercase().orEmpty()
                    val cd = ch.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
                    if (ct.isNotEmpty()) sb.append(' ').append(ct)
                    if (cd.isNotEmpty()) sb.append(' ').append(cd)
                }
                siblingContext = sb.toString()
            }
            if (siblingContext.contains("song") ||
                siblingContext.contains("track") ||
                siblingContext.contains("single")
            ) {
                score += 32
            }
            if (siblingContext.contains("podcast") ||
                siblingContext.contains("episode") ||
                siblingContext.contains("audiobook")
            ) {
                score -= 28
            }
            if (rect.top in (displayHeight * 0.16f).toInt()..(displayHeight * 0.72f).toInt()) {
                score += 12
            }
            if (hasClickable) score += 14
            if (node.isClickable) score += 10

            if (score >= 34 && score > bestScore) {
                bestScore = score
                bestNode = node
            }
        }
        return bestNode
    }

    private fun handleSpotifyAutomation(
        root: AccessibilityNodeInfo,
        queryLower: String
    ): Boolean {
        val allNodes = collectNodes(root)
        val displayHeight = resources.displayMetrics.heightPixels
        val now = System.currentTimeMillis()

        // If we already tapped a song/play button and Spotify now shows Pause, playback started!
        if ((spotifySongTapped || pendingStage >= 1) && hasSpotifyPauseButton(allNodes)) {
            clearPending()
            return true
        }

        // Case A: Specific song requested (e.g. "play Blinding Lights in Spotify")
        if (queryLower.isNotEmpty()) {
            val tokens = spotifyMeaningfulTokens(queryLower)
            val editNode = findEditTextNode(root)
            val editTextLower = editNode?.text?.toString()?.trim()?.lowercase().orEmpty()
            val wasSubmitted = searchSubmittedForCurrentTask
            if (editTextLower.isNotEmpty() &&
                (editTextLower.contains(queryLower) ||
                    (tokens.isNotEmpty() && tokens.any { editTextLower.contains(it) }))
            ) {
                searchSubmittedForCurrentTask = true
            }
            val onSearchResults = isSpotifySearchResultsScreen(allNodes, queryLower, tokens)

            // Stage 1+: We tapped a song row or card — tap explicit Play button if Spotify opened a Track/Album page
            if (pendingStage >= 1 && now - spotifyActionAtMs >= 500L) {
                val playBtn = findSpotifyExplicitPlayButton(root, queryLower)
                if (playBtn != null && (clickNodeOrAncestor(playBtn) || tapCenterOfNode(playBtn))) {
                    clearPending()
                    return true
                }
            }

            // Only tap a song row / query-matched Play button once we are actually on Search results
            // so Spotify never taps a random Home card matching a stray word.
            if (onSearchResults || searchSubmittedForCurrentTask) {
                // 1. Prefer an explicit Play button matching the requested song
                if (!spotifySongTapped || now - spotifyActionAtMs >= 1600L) {
                    val matchedPlay = findSpotifyQueryMatchedPlayButton(allNodes, queryLower, tokens)
                    if (matchedPlay != null && (clickNodeOrAncestor(matchedPlay) || tapCenterOfNode(matchedPlay))) {
                        spotifySongTapped = true
                        pendingStage = 1
                        spotifyActionAtMs = now
                        scheduleInstagramChecks(longArrayOf(1100L, 2200L, 3400L))
                        return true
                    }
                }

                // 2. Tap the matching song row / Top Result card in Spotify search results
                if (!spotifySongTapped) {
                    val songRow = findSpotifyMatchingSongRow(allNodes, queryLower, tokens)
                    if (songRow != null && (clickNodeOrAncestor(songRow) || tapCenterOfNode(songRow))) {
                        spotifySongTapped = true
                        pendingStage = 1
                        spotifyActionAtMs = now
                        scheduleInstagramChecks(longArrayOf(950L, 1850L, 2900L, 4200L))
                        return true
                    }
                }

                // Query was pre-filled via spotify:search: URI — wait and re-check as results load
                if (!wasSubmitted && searchSubmittedForCurrentTask) {
                    spotifyActionAtMs = now
                    scheduleInstagramChecks(longArrayOf(900L, 1800L, 2900L, 4200L))
                    return false
                }
            }

            // 3. If Spotify hasn't searched yet, fill the EditText or navigate to Search tab
            if (!searchSubmittedForCurrentTask) {
                if (editNode != null) {
                    editNode.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
                    editNode.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                    val args = Bundle().apply {
                        putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, pendingQuery)
                    }
                    if (editNode.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) {
                        searchSubmittedForCurrentTask = true
                        spotifyActionAtMs = now
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                            editNode.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)
                        }
                        scheduleInstagramChecks(longArrayOf(1000L, 1950L, 3000L, 4300L, 5800L))
                        return true
                    }
                }

                val searchBox = allNodes.firstOrNull { node ->
                    val rect = Rect()
                    node.getBoundsInScreen(rect)
                    val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
                    val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
                    val combined = "$text $desc"
                    rect.top < (displayHeight * 0.34f).toInt() &&
                        (combined.contains("what do you want to listen") ||
                            combined.contains("search spotify") ||
                            text == "search") &&
                        isClickableOrHasClickableParent(node)
                }
                if (searchBox != null && (clickNodeOrAncestor(searchBox) || tapCenterOfNode(searchBox))) {
                    spotifyActionAtMs = now
                    scheduleInstagramChecks(longArrayOf(550L, 1150L, 1900L))
                    return true
                }

                if (!spotifySearchTabTapped) {
                    val searchTab = allNodes.firstOrNull { node ->
                        val rect = Rect()
                        node.getBoundsInScreen(rect)
                        val resId = node.viewIdResourceName?.lowercase().orEmpty()
                        val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
                        val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
                        rect.top > (displayHeight * 0.78f).toInt() &&
                            (resId.contains("search_tab") || desc == "search" || text == "search") &&
                            isClickableOrHasClickableParent(node)
                    }
                    if (searchTab != null && (clickNodeOrAncestor(searchTab) || tapCenterOfNode(searchTab))) {
                        spotifySearchTabTapped = true
                        spotifyActionAtMs = now
                        scheduleInstagramChecks(longArrayOf(750L, 1500L, 2400L))
                        return true
                    }
                }
            }
            return false
        }

        // Case B: Generic "play a song on Spotify"
        val explicitBtn = findSpotifyExplicitPlayButton(root, "")
        if (explicitBtn != null && (clickNodeOrAncestor(explicitBtn) || tapCenterOfNode(explicitBtn))) {
            clearPending()
            return true
        }
        if (pendingStage == 0) {
            val card = findSpotifyFirstContentCard(root)
            if (card != null && (clickNodeOrAncestor(card) || tapCenterOfNode(card))) {
                pendingStage = 1
                spotifyActionAtMs = now
                scheduleInstagramChecks(longArrayOf(900L, 1800L, 2800L, 4000L))
                return true
            }
        }
        return false
    }

    private fun findTargetWindowRoot(pkg: String): AccessibilityNodeInfo? {
        val active = runCatching { rootInActiveWindow }.getOrNull()
        if (active != null && (pkg.isEmpty() || active.packageName?.toString().orEmpty() == pkg)) {
            return active
        }
        if (pkg.isNotEmpty()) {
            runCatching {
                for (win in windows.orEmpty()) {
                    val root = win.root ?: continue
                    if (root.packageName?.toString().orEmpty() == pkg) return root
                }
            }
        }
        return active
    }

    private fun findSpotifyExplicitPlayButton(
        root: AccessibilityNodeInfo,
        queryLower: String
    ): AccessibilityNodeInfo? {
        val allNodes = collectNodes(root)
        return allNodes.firstOrNull { node ->
            val cls = node.className?.toString().orEmpty()
            if (cls.contains("EditText")) return@firstOrNull false
            val resId = node.viewIdResourceName?.lowercase().orEmpty()
            val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
            val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
            val combined = "$text $desc".trim()

            if (combined.contains("pause") || combined.contains("google play") ||
                combined.contains("play store") || combined.contains("autoplay") ||
                desc == "create playlist" || text == "create playlist"
            ) {
                return@firstOrNull false
            }

            val resIdPlay =
                resId.endsWith("play_button") ||
                    resId.endsWith("btn_play") ||
                    resId.endsWith("action_play") ||
                    resId.endsWith("floating_play_button") ||
                    resId.endsWith("play_pause_button") ||
                    resId.endsWith("now_playing_bar_play") ||
                    resId.contains("row_play")

            val labelPlay =
                desc == "play" ||
                    desc == "play button" ||
                    desc == "shuffle play" ||
                    desc == "resume" ||
                    desc.startsWith("play ") ||
                    text == "play" ||
                    text == "shuffle play" ||
                    (queryLower.isNotEmpty() && desc.contains("play $queryLower"))

            (resIdPlay || labelPlay) && isClickableOrHasClickableParent(node)
        }
    }

    private fun findSpotifyFirstContentCard(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val allNodes = collectNodes(root)
        val displayHeight = resources.displayMetrics.heightPixels
        val displayWidth = resources.displayMetrics.widthPixels

        return allNodes.firstOrNull { node ->
            val cls = node.className?.toString().orEmpty()
            if (cls.contains("EditText")) return@firstOrNull false
            val rect = Rect()
            node.getBoundsInScreen(rect)
            if (rect.top < (displayHeight * 0.14f).toInt() ||
                rect.bottom > (displayHeight * 0.84f).toInt() ||
                rect.height() < 100 ||
                rect.width() < (displayWidth * 0.28f).toInt()
            ) {
                return@firstOrNull false
            }
            val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
            val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
            val combined = "$text $desc".trim()
            if (combined.length < 3) return@firstOrNull false

            val isNavOrChip =
                combined == "home" ||
                    combined == "search" ||
                    combined == "your library" ||
                    combined == "premium" ||
                    combined == "create" ||
                    combined == "all" ||
                    combined == "music" ||
                    combined == "podcasts" ||
                    combined == "audiobooks" ||
                    combined.contains("settings") ||
                    combined.contains("notification") ||
                    combined.contains("profile") ||
                    combined.contains("recently played") ||
                    combined.contains("jump back in") ||
                    combined.contains("made for") ||
                    combined.contains("what's new") ||
                    combined.contains("dismiss") ||
                    combined.contains("close") ||
                    combined.contains("more options") ||
                    combined.contains("filter")

            !isNavOrChip && isClickableOrHasClickableParent(node)
        }
    }

    private fun findPlayOrResultNode(
        root: AccessibilityNodeInfo,
        pkg: String,
        queryLower: String
    ): AccessibilityNodeInfo? {
        val allNodes = collectNodes(root)

        val explicitPlay = allNodes.firstOrNull { node ->
            val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
            val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
            val combined = "$text $desc".trim()
            val isPlay = combined == "play" ||
                desc.startsWith("play ") ||
                (queryLower.isNotEmpty() && desc.contains("play $queryLower"))
            val isNoise = combined.contains("google play") ||
                combined.contains("play store") ||
                combined.contains("pause") ||
                combined.contains("autoplay")
            isPlay && !isNoise && isClickableOrHasClickableParent(node)
        }
        if (explicitPlay != null) return explicitPlay

        // YouTube / YouTube Music scored video result card matching
        if (pkg == "com.google.android.youtube" || pkg == "com.google.android.apps.youtube.music") {
            val displayHeight = resources.displayMetrics.heightPixels
            val displayWidth = resources.displayMetrics.widthPixels
            val durationRegex = Regex("\\\\b\\\\d{1,2}:\\\\d{2}\\\\b")
            val queryTokens = queryLower
                .split(Regex("\\\\s+"))
                .filter { it.length >= 3 }

            var bestNode: AccessibilityNodeInfo? = null
            var bestScore = 0

            for (node in allNodes) {
                val cls = node.className?.toString().orEmpty()
                if (cls.contains("EditText")) continue
                val rect = Rect()
                node.getBoundsInScreen(rect)
                if (rect.top < (displayHeight * 0.16f).toInt() ||
                    rect.top > (displayHeight * 0.88f).toInt() ||
                    rect.height() < 90 ||
                    rect.width() < 160
                ) {
                    continue
                }
                val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
                val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
                val combined = "$text $desc".trim()
                if (combined.length < 6) continue

                val isControlNoise =
                    combined.contains("clear query") ||
                        combined.contains("voice search") ||
                        combined.contains("search youtube") ||
                        combined.contains("search bar") ||
                        combined.contains("navigate up") ||
                        combined.contains("cast") ||
                        combined.contains("filter") ||
                        combined.contains("sponsored") ||
                        combined.contains("ad ·") ||
                        combined.contains("subscribe") ||
                        combined.contains("mix -") ||
                        combined.contains("shorts") ||
                        combined == "home" ||
                        combined == "subscriptions" ||
                        combined == "you" ||
                        combined.startsWith("action menu") ||
                        combined.startsWith("more options")

                if (isControlNoise) continue

                var score = 0
                if (durationRegex.containsMatchIn(combined) ||
                    combined.contains("minute") ||
                    combined.contains("second") ||
                    combined.contains("hour")
                ) {
                    score += 40
                }
                if (combined.contains("views") ||
                    combined.contains("ago") ||
                    combined.contains("go to channel") ||
                    combined.contains("play video")
                ) {
                    score += 25
                }
                if (queryTokens.isNotEmpty()) {
                    score += queryTokens.count { combined.contains(it) } * 15
                }
                if (rect.width() >= (displayWidth * 0.45f).toInt()) {
                    score += 10
                }
                if (isClickableOrHasClickableParent(node)) {
                    score += 10
                }

                if (score >= 35 && score > bestScore) {
                    bestScore = score
                    bestNode = node
                }
            }
            if (bestNode != null) return bestNode
        }

        if (queryLower.isEmpty()) return null

        val queryTokens = queryLower.split(Regex("\\\\s+")).filter { it.length >= 3 }
        return allNodes.firstOrNull { node ->
            val cls = node.className?.toString().orEmpty()
            if (cls.contains("EditText")) return@firstOrNull false
            val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
            val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
            val combined = "$text $desc"
            val isControlNoise = combined.contains("clear") ||
                combined.contains("voice search") ||
                combined.contains("remove") ||
                combined.contains("search bar") ||
                combined.contains("search ")
            val matches = combined.contains(queryLower) ||
                (queryTokens.isNotEmpty() && queryTokens.all { combined.contains(it) })
            matches && !isControlNoise && isClickableOrHasClickableParent(node)
        }
    }

    private fun findEditTextNode(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        return collectNodes(root).firstOrNull { node ->
            val cls = node.className?.toString().orEmpty()
            node.isEditable || cls.contains("EditText")
        }
    }

    private fun findSearchTriggerNode(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        return collectNodes(root).firstOrNull { node ->
            val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
            val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
            (text == "search" || desc == "search" || desc.contains("search and explore")) &&
                isClickableOrHasClickableParent(node)
        }
    }

    private fun collectNodes(root: AccessibilityNodeInfo): List<AccessibilityNodeInfo> {
        val result = ArrayList<AccessibilityNodeInfo>(160)
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty() && result.size < 700) {
            val current = queue.removeFirst()
            result.add(current)
            for (i in 0 until current.childCount) {
                current.getChild(i)?.let { queue.add(it) }
            }
        }
        return result
    }

    private fun isClickableOrHasClickableParent(node: AccessibilityNodeInfo): Boolean {
        var cur: AccessibilityNodeInfo? = node
        var depth = 0
        while (cur != null && depth < 8) {
            if (cur.isClickable) return true
            cur = cur.parent
            depth++
        }
        return false
    }

    private fun tapAt(cx: Float, cy: Float): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
        if (cx <= 0f || cy <= 0f) return false
        val path = Path().apply { moveTo(cx, cy) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0L, 80L))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    private fun doubleTapAt(cx: Float, cy: Float): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
        if (cx <= 0f || cy <= 0f) return false
        val p1 = Path().apply { moveTo(cx, cy) }
        val p2 = Path().apply { moveTo(cx, cy) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(p1, 0L, 60L))
            .addStroke(GestureDescription.StrokeDescription(p2, 130L, 60L))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    private fun performVerticalScroll(startYFrac: Float, endYFrac: Float, durationMs: Long): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
        val w = resources.displayMetrics.widthPixels.toFloat()
        val h = resources.displayMetrics.heightPixels.toFloat()
        if (w <= 0f || h <= 0f) return false
        val path = Path().apply {
            moveTo(w * 0.5f, h * startYFrac)
            lineTo(w * 0.5f, h * endYFrac)
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0L, durationMs))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    private fun tapCenterOfNode(node: AccessibilityNodeInfo): Boolean {
        val rect = Rect()
        node.getBoundsInScreen(rect)
        if (rect.width() <= 0 || rect.height() <= 0) return false
        return tapAt(rect.exactCenterX(), rect.exactCenterY())
    }

    private fun clickNodeOrAncestor(node: AccessibilityNodeInfo): Boolean {
        var cur: AccessibilityNodeInfo? = node
        var depth = 0
        while (cur != null && depth < 8) {
            if (cur.isClickable) {
                if (cur.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true
            }
            cur = cur.parent
            depth++
        }
        if (node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true
        return tapCenterOfNode(node)
    }

    fun captureScreenTextFromWindows(excludeUltron: Boolean): Pair<String, String> {
        val isNoisePkg = { p: String ->
            p.isEmpty() ||
                p == "com.android.systemui" ||
                p.contains("inputmethod") ||
                p.contains("gboard") ||
                p.contains("honeyboard") ||
                p.contains("swiftkey")
        }
        val candidateRoots = ArrayList<AccessibilityNodeInfo>()
        runCatching {
            val active = rootInActiveWindow
            if (active != null) {
                val pkg = active.packageName?.toString().orEmpty()
                if (!isNoisePkg(pkg) && (!excludeUltron || pkg != packageName)) {
                    candidateRoots.add(active)
                }
            }
        }
        if (candidateRoots.isEmpty()) {
            runCatching {
                for (win in windows.orEmpty()) {
                    val root = win.root ?: continue
                    val pkg = root.packageName?.toString().orEmpty()
                    if (isNoisePkg(pkg)) continue
                    if (!excludeUltron || pkg != packageName) {
                        candidateRoots.add(root)
                    }
                }
            }
        }
        val targetRoot = candidateRoots.firstOrNull() ?: return Pair("", "")
        val targetPkg = targetRoot.packageName?.toString().orEmpty()
        val seen = LinkedHashSet<String>()
        val nodes = collectNodes(targetRoot)
        var totalLen = 0
        for (node in nodes) {
            val cls = node.className?.toString().orEmpty()
            val text = node.text?.toString()?.trim().orEmpty()
            val desc = node.contentDescription?.toString()?.trim().orEmpty()
            if (text.length >= 2 && !cls.contains("ProgressBar") && seen.add(text)) {
                totalLen += text.length + 1
            } else if (desc.length >= 3 && seen.add(desc)) {
                totalLen += desc.length + 1
            }
            if (totalLen >= 7800) break
        }
        val joined = seen.joinToString("\\n").take(7800)
        return Pair(targetPkg, joined)
    }

    fun captureScreenSnapshot(excludeUltron: Boolean = true, onComplete: ((Boolean) -> Unit)? = null) {
        val now = System.currentTimeMillis()
        val (pkg, text) = captureScreenTextFromWindows(excludeUltron)
        if (text.isNotEmpty() || pkg.isNotEmpty()) {
            lastScreenPackage = pkg
            lastScreenText = text
            lastScreenCapturedAtMs = now
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            onComplete?.invoke(text.isNotEmpty())
            return
        }

        if (now - lastScreenshotAttemptMs < 1100L) {
            onComplete?.invoke(lastScreenImageBase64.isNotEmpty() || text.isNotEmpty())
            return
        }
        lastScreenshotAttemptMs = now

        val capturedPkg = pkg
        val capturedText = text
        runCatching {
            takeScreenshot(
                Display.DEFAULT_DISPLAY,
                mainExecutor,
                object : TakeScreenshotCallback {
                    override fun onSuccess(screenshot: ScreenshotResult) {
                        var hwBuffer = screenshot.hardwareBuffer
                        var swBitmap: Bitmap? = null
                        var scaledBitmap: Bitmap? = null
                        try {
                            val wrapped = Bitmap.wrapHardwareBuffer(hwBuffer, screenshot.colorSpace)
                            swBitmap = wrapped?.copy(Bitmap.Config.ARGB_8888, false)
                            if (swBitmap != null) {
                                val maxSide = 1080f
                                val largest = max(swBitmap.width, swBitmap.height).toFloat()
                                val target = if (largest > maxSide) {
                                    val ratio = maxSide / largest
                                    val w = max(1, (swBitmap.width * ratio).roundToInt())
                                    val h = max(1, (swBitmap.height * ratio).roundToInt())
                                    scaledBitmap = Bitmap.createScaledBitmap(swBitmap, w, h, true)
                                    scaledBitmap
                                } else {
                                    swBitmap
                                }
                                val out = ByteArrayOutputStream()
                                target.compress(Bitmap.CompressFormat.JPEG, 70, out)
                                val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                                lastScreenImageBase64 = b64
                                if (capturedPkg.isNotEmpty()) lastScreenPackage = capturedPkg
                                if (capturedText.isNotEmpty()) lastScreenText = capturedText
                                lastScreenCapturedAtMs = System.currentTimeMillis()
                                onComplete?.invoke(true)
                                return
                            }
                        } catch (_: Exception) {
                            // Fall back to text snapshot
                        } finally {
                            runCatching { scaledBitmap?.takeIf { it !== swBitmap }?.recycle() }
                            runCatching { swBitmap?.recycle() }
                            runCatching { hwBuffer.close() }
                        }
                        onComplete?.invoke(capturedText.isNotEmpty())
                    }

                    override fun onFailure(errorCode: Int) {
                        onComplete?.invoke(capturedText.isNotEmpty())
                    }
                }
            )
        }.onFailure {
            onComplete?.invoke(capturedText.isNotEmpty())
        }
    }

    fun takeSystemScreenshot(): Boolean {
        return if (Build.VERSION.SDK_INT >= 28) {
            performGlobalAction(GLOBAL_ACTION_TAKE_SCREENSHOT)
        } else {
            false
        }
    }

    private fun findNonUltronActiveRoot(): AccessibilityNodeInfo? {
        val isNoisePkg = { p: String ->
            p.isEmpty() ||
                p == "com.android.systemui" ||
                p.contains("inputmethod") ||
                p.contains("gboard") ||
                p.contains("honeyboard") ||
                p.contains("swiftkey")
        }
        runCatching {
            val active = rootInActiveWindow
            if (active != null) {
                val pkg = active.packageName?.toString().orEmpty()
                if (!isNoisePkg(pkg) && pkg != packageName) {
                    return active
                }
            }
        }
        runCatching {
            for (win in windows.orEmpty()) {
                val root = win.root ?: continue
                val pkg = root.packageName?.toString().orEmpty()
                if (!isNoisePkg(pkg) && pkg != packageName) {
                    return root
                }
            }
        }
        return null
    }

    private fun isYouTubeShortsScreen(allNodes: List<AccessibilityNodeInfo>): Boolean {
        for (node in allNodes) {
            val resId = node.viewIdResourceName?.lowercase().orEmpty()
            if (resId.contains("reel_player") ||
                resId.contains("reel_watch") ||
                resId.contains("reel_like") ||
                resId.contains("shorts_player") ||
                resId.contains("shorts_")
            ) {
                return true
            }
            val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
            val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
            if (desc == "remix" || text == "remix" ||
                desc == "like this short" || desc.startsWith("like this short") ||
                desc == "shorts" || desc.startsWith("remix this")
            ) {
                return true
            }
        }
        return false
    }

    private fun isYouTubeLikeButtonNode(node: AccessibilityNodeInfo): Boolean {
        val cls = node.className?.toString().orEmpty()
        if (cls.contains("EditText")) return false
        val resId = node.viewIdResourceName?.lowercase().orEmpty()
        val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
        val text = node.text?.toString()?.trim()?.lowercase().orEmpty()

        val isNoise =
            desc.contains("dislike") ||
                text.contains("dislike") ||
                resId.contains("dislike") ||
                desc.contains("comment") ||
                desc.contains("share") ||
                desc.contains("remix") ||
                desc.contains("subscribe") ||
                desc.contains("save") ||
                desc.contains("download") ||
                desc.contains("view likes") ||
                desc.contains("liked by") ||
                resId.contains("like_count") ||
                text.contains("likes")
        if (isNoise) return false

        val displayHeight = resources.displayMetrics.heightPixels
        val rect = Rect()
        node.getBoundsInScreen(rect)
        if (rect.top < (displayHeight * 0.12f).toInt() || rect.bottom > (displayHeight * 0.96f).toInt()) {
            return false
        }

        val resIdMatch =
            resId.endsWith("like_button") ||
                resId.endsWith("reel_like_button") ||
                resId.endsWith("shorts_like_button") ||
                resId.contains("reel_like") ||
                resId.contains("shorts_like")

        val descMatch =
            desc == "like" ||
                desc == "like button" ||
                desc == "like this video" ||
                desc == "like this short" ||
                desc.startsWith("like this video") ||
                desc.startsWith("like this short") ||
                desc.startsWith("like,") ||
                desc.startsWith("like ") ||
                desc == "unlike" ||
                desc == "liked" ||
                desc.startsWith("unlike ") ||
                desc.contains("remove like")

        val textMatch = text == "like" || text == "unlike" || text == "liked"
        return (resIdMatch || descMatch || textMatch) && isClickableOrHasClickableParent(node)
    }

    private fun isCurrentVideoAlreadyLiked(node: AccessibilityNodeInfo): Boolean {
        if (isNodeAlreadyLiked(node)) return true
        val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
        if (desc.contains("remove like")) return true
        if (node.isChecked) return true
        val parent = node.parent
        if (parent != null && parent.isChecked) return true
        return false
    }

    fun performMediaGesture(gesture: String): Boolean {
        val clean = gesture.trim().lowercase()
        val displayWidth = resources.displayMetrics.widthPixels.toFloat()
        val displayHeight = resources.displayMetrics.heightPixels.toFloat()
        return when (clean) {
            "scroll_down", "next_reel", "next_video" -> {
                // Swipe finger upward to advance to the next Reel / Short or scroll down the video feed.
                performVerticalScroll(0.80f, 0.16f, 240L)
            }
            "scroll_up", "previous_reel", "previous_video" -> {
                // Swipe finger downward to return to the previous Reel / Short or scroll up.
                performVerticalScroll(0.24f, 0.82f, 240L)
            }
            "like_current_video", "like_video", "like_reel" -> {
                val root = findNonUltronActiveRoot()
                val pkg = root?.packageName?.toString()?.lowercase().orEmpty()
                if (root != null) {
                    val allNodes = collectNodes(root)
                    val isInstagram = pkg.contains("instagram")
                    val isYouTube = pkg.contains("youtube")
                    val isTikTok = pkg.contains("musically") || pkg.contains("trill") || pkg.contains("tiktok")

                    val likeCandidates = when {
                        isInstagram -> allNodes.filter { isInstagramLikeButtonNode(it) }
                        isYouTube -> allNodes.filter { isYouTubeLikeButtonNode(it) }
                        else -> allNodes.filter { isInstagramLikeButtonNode(it) || isYouTubeLikeButtonNode(it) }
                    }

                    // Keep liking idempotent: never toggle off an already-liked video.
                    if (likeCandidates.any { isCurrentVideoAlreadyLiked(it) }) {
                        return true
                    }

                    val targetLike = likeCandidates.firstOrNull()
                    if (targetLike != null) {
                        if (clickNodeOrAncestor(targetLike) || tapCenterOfNode(targetLike)) {
                            return true
                        }
                    }

                    // Double-tap center is idempotent (only likes, never unlikes) on Reels, Shorts, and TikTok.
                    if (isInstagram || isTikTok || (isYouTube && isYouTubeShortsScreen(allNodes))) {
                        return doubleTapAt(displayWidth * 0.50f, displayHeight * 0.44f)
                    }
                    // Fallback: if another short-video app didn't expose a Like node, avoid accidental pause.
                    return false
                }
                // No readable window root — double-tap center as a best-effort fallback.
                doubleTapAt(displayWidth * 0.50f, displayHeight * 0.44f)
            }
            else -> false
        }
    }

    override fun onInterrupt() {}

    override fun onDestroy() {
        clearKeyguardUnlock()
        if (instance === this) instance = null
        running = false
        mainHandler.removeCallbacksAndMessages(null)
        runCatching { server?.close() }
        super.onDestroy()
    }
}
`,
    },
    {
      name: 'app/src/main/java/com/ultron/assistant/BootReceiver.kt',
      content: `package com.ultron.assistant

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED ||
            intent.action == Intent.ACTION_LOCKED_BOOT_COMPLETED ||
            intent.action == Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            try {
                val serviceIntent = Intent(context, UltronWakeService::class.java)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(serviceIntent)
                } else {
                    context.startService(serviceIntent)
                }
            } catch (_: Exception) {
                // Android 14+ may defer background mic FGS until next foreground unlock or assistant trigger
            }
        }
    }
}
`,
    },
    {
      name: 'app/src/main/java/com/ultron/assistant/UltronTimerReceiver.kt',
      content: `package com.ultron.assistant

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.media.ToneGenerator
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import androidx.core.app.NotificationCompat

object UltronAlarmPlayer {
    const val CHANNEL_ID = "ultron_timer_alarm_channel"
    const val NOTIFICATION_ID = 2001

    @Volatile
    var isRinging: Boolean = false

    private var mediaPlayer: MediaPlayer? = null
    private var toneHandler: Handler? = null
    private var toneGenerator: ToneGenerator? = null
    private var autoStopHandler: Handler? = null
    private var vibrator: Vibrator? = null

    private val toneBeepRunnable = object : Runnable {
        override fun run() {
            if (!isRinging) return
            runCatching {
                toneGenerator?.startTone(ToneGenerator.TONE_CDMA_ALERT_CALL_GUARD, 600)
            }
            toneHandler?.postDelayed(this, 1000L)
        }
    }

    @Synchronized
    fun startAlarm(context: Context, label: String) {
        val appCtx = context.applicationContext
        val cleanLabel = label.trim().ifEmpty { "Timer" }
        ensureChannel(appCtx)
        postAlarmNotification(appCtx, cleanLabel)

        if (isRinging) return
        isRinging = true

        startVibration(appCtx)

        val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)

        var playerStarted = false
        if (uri != null) {
            playerStarted = runCatching {
                mediaPlayer = MediaPlayer().apply {
                    setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ALARM)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build()
                    )
                    setDataSource(appCtx, uri)
                    isLooping = true
                    prepare()
                    start()
                }
                true
            }.getOrDefault(false)
        }

        if (!playerStarted) {
            runCatching {
                toneGenerator = ToneGenerator(AudioManager.STREAM_ALARM, 100)
                toneHandler = Handler(Looper.getMainLooper())
                toneHandler?.post(toneBeepRunnable)
            }
        }

        autoStopHandler?.removeCallbacksAndMessages(null)
        autoStopHandler = Handler(Looper.getMainLooper()).apply {
            postDelayed({ stopAlarm(appCtx) }, 60_000L)
        }
    }

    @Synchronized
    fun stopAlarm(context: Context) {
        val appCtx = context.applicationContext
        isRinging = false
        autoStopHandler?.removeCallbacksAndMessages(null)
        autoStopHandler = null
        toneHandler?.removeCallbacksAndMessages(null)
        toneHandler = null

        runCatching {
            mediaPlayer?.stop()
            mediaPlayer?.release()
        }
        mediaPlayer = null

        runCatching {
            toneGenerator?.stopTone()
            toneGenerator?.release()
        }
        toneGenerator = null

        runCatching {
            vibrator?.cancel()
        }
        vibrator = null

        runCatching {
            val nm = appCtx.getSystemService(NotificationManager::class.java)
            nm?.cancel(NOTIFICATION_ID)
        }
    }

    private fun startVibration(context: Context) {
        runCatching {
            @Suppress("DEPRECATION")
            val vib = context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator ?: return
            vibrator = vib
            val pattern = longArrayOf(0, 450, 300, 450, 650)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vib.vibrate(VibrationEffect.createWaveform(pattern, 0))
            } else {
                @Suppress("DEPRECATION")
                vib.vibrate(pattern, 0)
            }
        }
    }

    private fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = context.getSystemService(NotificationManager::class.java) ?: return
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Ultron Timer Alarms",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Rings when an Ultron countdown timer finishes"
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                setSound(null, null)
                enableVibration(false)
            }
            nm.createNotificationChannel(channel)
        }
    }

    private fun postAlarmNotification(context: Context, label: String) {
        runCatching {
            val nm = context.getSystemService(NotificationManager::class.java) ?: return
            val openAppIntent = Intent(context, MainActivity::class.java).apply {
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP or
                        Intent.FLAG_ACTIVITY_CLEAR_TOP
                )
            }
            val openPi = PendingIntent.getActivity(
                context,
                2002,
                openAppIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            val stopIntent = Intent(context, UltronTimerReceiver::class.java).apply {
                action = UltronTimerReceiver.ACTION_STOP_ALARM
            }
            val stopPi = PendingIntent.getBroadcast(
                context,
                2003,
                stopIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            val notif = NotificationCompat.Builder(context, CHANNEL_ID)
                .setContentTitle("Ultron Timer Done")
                .setContentText("\${label} timer finished — Tap Stop to silence")
                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setOngoing(true)
                .setAutoCancel(false)
                .setContentIntent(openPi)
                .setFullScreenIntent(openPi, true)
                .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop Alarm", stopPi)
                .build()

            nm.notify(NOTIFICATION_ID, notif)
        }
    }
}

class UltronTimerReceiver : BroadcastReceiver() {
    companion object {
        const val ACTION_TIMER_EXPIRED = "com.ultron.assistant.ACTION_TIMER_EXPIRED"
        const val ACTION_STOP_ALARM = "com.ultron.assistant.ACTION_STOP_ALARM"
    }

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            ACTION_TIMER_EXPIRED -> {
                val label = intent.getStringExtra("timerLabel")?.trim().orEmpty().ifEmpty { "Timer" }
                runCatching {
                    val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
                    @Suppress("DEPRECATION")
                    val wl = pm.newWakeLock(
                        PowerManager.SCREEN_BRIGHT_WAKE_LOCK or
                            PowerManager.ACQUIRE_CAUSES_WAKEUP or
                            PowerManager.ON_AFTER_RELEASE,
                        "Ultron:TimerAlarmWake"
                    )
                    wl.acquire(6000L)
                }
                UltronAlarmPlayer.startAlarm(context, label)
            }
            ACTION_STOP_ALARM -> {
                UltronAlarmPlayer.stopAlarm(context)
                MainActivity.notifyTimerStoppedFromNative()
            }
        }
    }
}
`,
    },
    {
      name: '.github/workflows/build-apk.yml',
      content: `name: Build Ultron Android APK

on:
  workflow_dispatch:
  push:
    branches: [ main, master ]

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17
      - uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: 8.9
      - name: Build Debug APK
        run: gradle assembleDebug
      - name: Upload Ultron APK
        uses: actions/upload-artifact@v4
        with:
          name: Ultron-Assistant-APK
          path: app/build/outputs/apk/debug/app-debug.apk
`,
    },
    {
      name: 'README.md',
      content: `# Ultron Android Native APK Project

This native Android project wraps your Ultron assistant (${params.appUrl}) with:
- **Always-on background wake-word service** (\`UltronWakeService\`) listening for "${params.wakeWord}" even when the app is closed.
- **System Digital Assistant support** (\`VoiceInteractionService\`) so you can replace Google Assistant in Android Settings -> Apps -> Default apps -> Digital assistant app -> Ultron.
- **Direct hardware flashlight, calling, app launching, and Accessibility bridge**.

## Build the APK (2 Ways)

### Option 1: Free Cloud APK Build via GitHub Actions (No PC Setup Needed)
1. Create a new GitHub repository and upload the contents of \`ultron-android/\`.
2. Open the **Actions** tab -> **Build Ultron Android APK** -> **Run workflow**.
3. Download **Ultron-Assistant-APK** (\`app-debug.apk\`) and install it on your phone.

### Option 2: Android Studio
1. Open the \`ultron-android\` folder in Android Studio.
2. Click **Build -> Build Bundle(s) / APK(s) -> Build APK(s)**.
3. Install \`app/build/outputs/apk/debug/app-debug.apk\` on your Android phone.

## Phone Setup After Installing APK
1. Open Ultron once and allow **Microphone**, **Camera**, **Phone**, and **Notifications**.
2. Allow **Display over other apps** and set Battery usage to **Unrestricted** so Android does not kill the background "${params.wakeWord}" listener.
3. (Optional, like Siri / Google Assistant) Go to **Android Settings -> Apps -> Default apps -> Digital assistant app** and pick **Ultron**.
`,
    },
  ];
}

export function generateUltronAndroidProjectZip(params: {
  appUrl: string;
  wakeWord: string;
}): Buffer {
  return buildZipArchive(getUltronAndroidProjectFiles(params));
}
