package com.ultron.assistant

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
                "(?:^|\\s)(?:(?:hey|ok|okay|hi|hello|yo)\\s+)?${Regex.escape(variant)}\\b[,:\\s]*(.*)$",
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
            .replace(Regex("[^a-z0-9\\s]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
        if (clean.isEmpty()) return null

        // Do not intercept compound commands, app-open requests, or specific-account like requests.
        if (Regex("\\b(open|search|find|play|call|message|text|whatsapp|timer|alarm|remind|weather|screenshot|volume|brightness|wifi|bluetooth|latest post|first post|profile|account|real madrid)\\b").containsMatchIn(clean)) {
            return null
        }

        val isScrollUp =
            Regex("^(?:please\\s+)?(?:scroll|swipe|go)\\s+(?:up|back|downwards|to\\s+(?:the\\s+)?(?:previous|last)\\s+(?:reel|video|short|shorts|post|one))(?:\\s+(?:the\\s+|this\\s+)?(?:reel|video|short|shorts|feed|page))?$").matches(clean) ||
                Regex("^(?:please\\s+)?(?:previous|last|prev)\\s+(?:reel|video|short|shorts|post|one)$").matches(clean) ||
                Regex("^(?:please\\s+)?scroll\\s+(?:the\\s+|this\\s+)?(?:reel|video|short|shorts|feed|page)\\s+(?:up|back)$").matches(clean)
        if (isScrollUp) return "scroll_up"

        val isScrollDown =
            Regex("^(?:please\\s+)?(?:scroll|swipe)(?:\\s+(?:down|next|upwards))?(?:\\s+(?:the|this|that|to\\s+the\\s+next|to\\s+next|another))?(?:\\s+(?:reel|reels|video|videos|short|shorts|feed|page|one))?(?:\\s+(?:down|next))?$").matches(clean) ||
                Regex("^(?:please\\s+)?(?:next|skip|another)\\s+(?:the\\s+|this\\s+)?(?:reel|video|short|shorts|one)$").matches(clean) ||
                Regex("^(?:please\\s+)?swipe\\s+up$").matches(clean) ||
                Regex("^(?:please\\s+)?go\\s+(?:to\\s+)?(?:the\\s+)?next\\s+(?:reel|video|short|shorts|one)$").matches(clean)
        if (isScrollDown) return "scroll_down"

        val isLikeCurrent =
            Regex("^(?:please\\s+)?(?:like|heart|love|upvote)\\s+(?:the|this|that)?\\s*(?:video|reel|short|shorts|post|one|it)$").matches(clean) ||
                Regex("^(?:please\\s+)?(?:like|double\\s+tap|hit\\s+like|press\\s+like|tap\\s+like|give\\s+(?:it|this)\\s+a\\s+like)(?:\\s+(?:to\\s+like|the\\s+video|the\\s+reel|the\\s+short|this\\s+video|this\\s+reel|this\\s+short|it))?$").matches(clean) ||
                Regex("^(?:please\\s+)?give\\s+(?:this|the)\\s+(?:video|reel|short|post)\\s+a\\s+like$").matches(clean)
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
            .setContentText("Say \"${activeWakeWord()}\" anytime to open & command Ultron")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setOngoing(true)
            .setContentIntent(openIntent)
            .build()
    }
}
