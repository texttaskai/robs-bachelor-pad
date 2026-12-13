package com.shadylake.atlaswake

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import com.openwakeword.OpenWakeWord

/**
 * ON-DEVICE wake detector. Explicit user ARM required. No cloud, recording storage,
 * network APIs, auto-start at boot, or physical smart-home actions.
 * In 0.8 a wake triggers a visible status; speech handoff is subsequent work.
 */
class WakeService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private var detector: OpenWakeWord? = null
    private var armed = false
    private var lastWakeAt = 0L
    private val rearm = Runnable { if (armed) startListening() }
    // Lab limit: always stop standby mic after 15 minutes unless user explicitly re-arms.
    private val labTimeout = Runnable { status("Lab listening window completed; mic OFF."); stopSelf() }

    override fun onBind(intent: Intent?): IBinder? = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (intent?.action != ACTION_ARM || armed) return START_NOT_STICKY
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED ||
            !ModelIntegrity.isVerified(assets)) {
            status("Not armed: microphone permission denied or lab model hash not verified.")
            stopSelf()
            return START_NOT_STICKY
        }
        try {
            val channel = NotificationChannel(CHANNEL, "Atlas wake listener", NotificationManager.IMPORTANCE_LOW)
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
            val n = notification("Listening locally for Hey Atlas")
            if (Build.VERSION.SDK_INT >= 29)
                startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
            else startForeground(ID, n)
            armed = true
            handler.postDelayed(labTimeout, 15L * 60L * 1000L)
            detector = OpenWakeWord.Builder(applicationContext)
                .setModelAsset("hey_atlas.onnx")
                .setThreshold(0.60f)
                .setDebounceMs(3500L)
                .build()
            startListening()
            status("Local microphone ON • say Hey Atlas")
        } catch (_: Exception) {
            status("Detector failed to start; mic OFF. No cloud fallback.")
            stopSelf()
        }
        return START_NOT_STICKY
    }

    private fun startListening() {
        if (!armed) return
        try {
            detector?.start { score ->
                if (!armed) return@start
                val now = SystemClock.elapsedRealtime()
                if (now - lastWakeAt < 3500L) return@start
                lastWakeAt = now
                detector?.stop()
                handler.removeCallbacks(rearm)
                status("HEY ATLAS heard on-device! Confidence " + score + ". Voice session not attached yet.")
                getSystemService(NotificationManager::class.java)
                    .notify(ID, notification("Hey Atlas detected • local wake test"))
                handler.postDelayed(rearm, 4500L)
            }
        } catch (_: Exception) {
            status("Listener stopped unexpectedly; mic OFF.")
            stopSelf()
        }
    }

    private fun status(message: String) {
        sendBroadcast(Intent(ACTION_STATUS).setPackage(packageName).apply {
            putExtra(EXTRA_STATUS, message)
        })
    }
    private fun notification(message: String): Notification {
        val stop = PendingIntent.getService(
            this, 0, Intent(this, WakeService::class.java).apply { action = ACTION_STOP },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val open = PendingIntent.getActivity(
            this, 1, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Shady Lake • Atlas wake listener")
            .setContentText(message)
            .setContentIntent(open)
            .setOngoing(true)
            .addAction(android.R.drawable.ic_media_pause, "STOP LISTENING", stop)
            .build()
    }
    override fun onDestroy() {
        armed = false
        handler.removeCallbacks(rearm)
        handler.removeCallbacks(labTimeout)
        try { detector?.stop() } catch (_: Exception) {}
        try { detector?.release() } catch (_: Exception) {}
        detector = null
        status("Microphone OFF • listener stopped")
        super.onDestroy()
    }
    companion object {
        const val ACTION_ARM = "com.shadylake.atlaswake.ARM"
        const val ACTION_STOP = "com.shadylake.atlaswake.STOP"
        const val ACTION_STATUS = "com.shadylake.atlaswake.STATUS"
        const val EXTRA_STATUS = "status"
        private const val CHANNEL = "shady-lake-wake"
        private const val ID = 802
    }
}
