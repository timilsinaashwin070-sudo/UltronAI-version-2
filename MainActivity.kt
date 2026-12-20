package com.ultron.assistant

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
            .replace(Regex("[^a-z0-9\\s]"), " ")
            .trim()
        if (cleaned.isEmpty()) return null
        val tokens = cleaned.split(Regex("\\s+")).filter { it.isNotEmpty() }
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
            "^(?:my\\s+|the\\s+)?(?:password|pin|passcode|code|it)(?:\\s+is|'s)?\\s+|^unlock(?:\\s+with)?\\s+",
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
        val isCancel = Regex("^(?:cancel|never\\s*mind|stop|abort|forget\\s+it|no|exit)$")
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
            val js = "window.__ultronNativeWake ? window.__ultronNativeWake(${JSONObject.quote(cmd)}, $armed) : 'not_ready';"
            webView.evaluateJavascript(js) { res ->
                if (res == "\"handled\"") {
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
            val js = "window.__ultronNativeSpeechResult && window.__ultronNativeSpeechResult(${JSONObject.quote(text)}, $isFinal);"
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
            val js = "window.__ultronNativeSpeechError && window.__ultronNativeSpeechError(${JSONObject.quote(errorCode)});"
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
                    Uri.parse("package:${activity.packageName}")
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

                    val handle = cleanQuery.removePrefix("@").replace(Regex("\\s+"), "").lowercase()
                    if (handle.isNotEmpty()) {
                        val igIntent = Intent(
                            Intent.ACTION_VIEW,
                            Uri.parse("https://www.instagram.com/${Uri.encode(handle)}/")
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
                "\\b(movie|movies|film|films|full movie|full film|documentary|cinema)\\b",
                RegexOption.IGNORE_CASE
            ).containsMatchIn(clean) && !Regex(
                "\\b(trailer|teaser|clip|scene|short|shorts|recap|review|ending|explained|song|ost|bgm|soundtrack|theme|edit|reaction)\\b",
                RegexOption.IGNORE_CASE
            ).containsMatchIn(clean)

            val spList = if (wantsMovie) listOf("EgIYAg%253D%253D", "EgIQAQ%253D%253D") else listOf("EgIQAQ%253D%253D")
            val vidRegex = Regex("\"videoRenderer\":\\{\"videoId\":\"([a-zA-Z0-9_-]{11})\"")

            for (sp in spList) {
                var conn: HttpURLConnection? = null
                try {
                    val urlStr = "https://www.youtube.com/results?search_query=${URLEncoder.encode(clean, "UTF-8")}&hl=en&gl=US&sp=$sp"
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
                            .replace(Regex("\\s+by\\s+", RegexOption.IGNORE_CASE), " ")
                            .replace(Regex("\\s+"), " ")
                            .trim()
                        val byParts = Regex("^(.+?)\\s+by\\s+(.+)$", RegexOption.IGNORE_CASE).find(cleanQuery)
                        val trackTitle = byParts?.groupValues?.getOrNull(1)?.trim().orEmpty().ifEmpty { cleanQuery }
                        val trackArtist = byParts?.groupValues?.getOrNull(2)?.trim().orEmpty()

                        if (UltronAccessibilityService.isServiceActive()) {
                            // spotify:search:<q> is 100% deterministic across Free/Premium Spotify builds
                            // whereas MEDIA_PLAY_FROM_SEARCH is silently dropped to Home on many OEMs.
                            val searchUri = "spotify:search:${Uri.encode(normalizedSpotifyQuery)}"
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
                    val routeMatch = Regex("^(?:from\\s+)?(.+?)\\s+to\\s+(.+)$", RegexOption.IGNORE_CASE).find(cleanQuery)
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
                        val handle = cleanQuery.removePrefix("@").replace(Regex("\\s+"), "").lowercase()
                        "https://www.instagram.com/${Uri.encode(handle)}/"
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
                    Uri.parse("package:${activity.packageName}")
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
                    Uri.parse("package:${activity.packageName}")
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
                            put("message", if (ok) "Flashlight turned ${if (enabled) "ON" else "OFF"}." else "Could not toggle camera flashlight.")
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
                                else if (ok) "Screen brightness set to $clamped% inside Ultron. Allow \"Modify system settings\" for system-wide control."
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
                                put("message", "Allow \"Modify system settings\" so I can toggle Auto-Brightness.")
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
                                put("message", "Auto-Brightness turned ${if (enabled) "ON" else "OFF"}.")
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
                                put("message", "Auto-Rotate turned ${if (enabled) "ON" else "OFF"}.")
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
                                    put("message", "Do Not Disturb turned ${if (enabled) "ON" else "OFF"} on your phone.")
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
                                    put("message", "Wi-Fi turned ${if (enabled) "ON" else "OFF"} on your phone.")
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
                                put("message", "Bluetooth turned ${if (enabled) "ON" else "OFF"} on your phone.")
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
                            put("message", "Setting \"$setting\" is not supported directly.")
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
                    "https://www.google.com/maps/dir/?api=1&origin=${Uri.encode(cleanOrigin)}&destination=$encodedDest&travelmode=driving"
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
