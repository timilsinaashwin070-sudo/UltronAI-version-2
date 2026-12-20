package com.ultron.assistant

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
                .setContentText("$label timer finished — Tap Stop to silence")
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
