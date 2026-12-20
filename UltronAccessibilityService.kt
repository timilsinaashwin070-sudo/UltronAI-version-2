package com.ultron.assistant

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
                    val body = raw.substringAfter("\r\n\r\n", "{}")
                    runCatching {
                        val json = JSONObject(body)
                        val action = json.optString("action")
                        val params = json.optJSONObject("params") ?: JSONObject()
                        val rootIntentUri = json.optString("intentUri")
                        handleBridgeAction(action, params, rootIntentUri)
                    }
                    val resp = "HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: *\r\nContent-Type: application/json\r\n\r\n{\"ok\":true}"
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
                (text[1] == ' ' || text[1] == '\n')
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
                val descPrefix = Regex("^([0-9])(?:\\s|,|$)").find(desc)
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
            .split(Regex("\\s+"))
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
            .replace(Regex("[^a-z0-9\\s]"), " ")
            .split(Regex("\\s+"))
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
            val durationRegex = Regex("\\b\\d{1,2}:\\d{2}\\b")
            val queryTokens = queryLower
                .split(Regex("\\s+"))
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

        val queryTokens = queryLower.split(Regex("\\s+")).filter { it.length >= 3 }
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
        val joined = seen.joinToString("\n").take(7800)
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
