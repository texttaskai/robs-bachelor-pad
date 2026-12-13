package com.shadylake.atlaswake

import android.Manifest
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/** Native companion for Shady Lake. No API keys, uploads, or hidden mic activation. */
class MainActivity : Activity() {
    private lateinit var status: TextView
    private lateinit var arm: Button
    private lateinit var sensitiveArm: Button
    private lateinit var probeButton: Button
    private var probeRunning = false
    private var pendingThreshold = 0.60f
    private var registered = false
    private val events = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == WakeService.ACTION_STATUS && !probeRunning)
                status.text = intent.getStringExtra(WakeService.EXTRA_STATUS) ?: "Unknown status"
        }
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(32, 20, 32, 20)
            setBackgroundColor(0xFF292C24.toInt())
        }
        fun label(message: String, size: Float): TextView = TextView(this).apply {
            text = message
            textSize = size
            setTextColor(0xFFEAD8A8.toInt())
            gravity = Gravity.CENTER
            setPadding(0, 12, 0, 12)
        }
        root.addView(label("SHADY LAKE • ATLAS WAKE 0.8.1", 25f))
        status = label("Microphone OFF • nothing listening", 17f)
        root.addView(status)
        arm = Button(this).apply {
            text = "ARM HEY ATLAS (STANDARD 0.60)"
            setOnClickListener { tryArm(0.60f) }
        }
        root.addView(arm, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        sensitiveArm = Button(this).apply {
            text = "ARM DIAGNOSTIC (SENSITIVE 0.20)"
            setOnClickListener { tryArm(0.20f) }
        }
        root.addView(sensitiveArm, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        probeButton = Button(this).apply {
            text = "TEST MIC SIGNAL (3 SEC)"
            setOnClickListener { tryProbe() }
        }
        root.addView(probeButton, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(Button(this).apply {
            text = "STOP LISTENING"
            setOnClickListener {
                stopService(Intent(this@MainActivity, WakeService::class.java))
                status.text = "Microphone OFF • stopped"
            }
        }, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(label("DIAGNOSTIC LAB • Before comparing thresholds: STOP, then arm a mode. " +
            "The mic signal test temporarily stops the wake service and never saves audio. " +
            "Sensitive 0.20 may false-trigger; do not use unattended. " +
            "15-minute auto-stop. No online audio.", 13f))
        setContentView(root)
        if (!hasModel()) {
            arm.isEnabled = false
            sensitiveArm.isEnabled = false
            status.text = "Verified Hey Atlas lab model missing. ARM disabled; mic OFF. Mic probe remains available."
        }
    }
    private fun hasModel(): Boolean = ModelIntegrity.isVerified(assets)

    private fun tryArm(threshold: Float) {
        if (probeRunning) {
            status.text = "Mic probe active. Finish the three-second test before arming."
            return
        }
        if (!hasModel()) return
        pendingThreshold = threshold
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQUEST_MIC)
            return
        }
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQUEST_NOTIFY)
            status.text = "Allow visible wake-listener notification to arm."
            return
        }
        // Must be called while this Activity is visible; Android 14+ blocks background starts.
        startForegroundService(Intent(this, WakeService::class.java).apply {
            action = WakeService.ACTION_ARM
            putExtra(WakeService.EXTRA_THRESHOLD, threshold)
        })
        status.text = "Starting local detector (threshold " + threshold + ")…"
    }
    private fun tryProbe() {
        if (probeRunning) return
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQUEST_PROBE)
            return
        }
        probeRunning = true
        arm.isEnabled = false
        sensitiveArm.isEnabled = false
        probeButton.isEnabled = false
        status.text = "Stopping wake listener; preparing 3-second mic signal test…"
        stopService(Intent(this, WakeService::class.java))
        // Stop the wake AudioRecord before opening the independent probe AudioRecord.
        Handler(Looper.getMainLooper()).postDelayed({
            MicProbe.run(
                onReport = { text -> runOnUiThread { status.text = text } },
                onDone = {
                    runOnUiThread {
                        probeRunning = false
                        arm.isEnabled = hasModel()
                        sensitiveArm.isEnabled = hasModel()
                        probeButton.isEnabled = true
                    }
                }
            )
        }, 900)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int, permissions: Array<out String>, grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQUEST_PROBE) {
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) tryProbe()
            else status.text = "Mic probe permission denied. Microphone OFF."
        } else if (requestCode == REQUEST_MIC) {
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) tryArm(pendingThreshold)
            else status.text = "Mic permission denied. Listening OFF."
        } else if (requestCode == REQUEST_NOTIFY) {
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) tryArm(pendingThreshold)
            else status.text = "Notification permission denied. Wake listener stays OFF."
        }
    }
    override fun onStart() {
        super.onStart()
        val filter = IntentFilter(WakeService.ACTION_STATUS)
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(events, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(events, filter)
        }
        registered = true
    }
    override fun onStop() {
        if (registered) {
            unregisterReceiver(events)
            registered = false
        }
        super.onStop()
    }
    companion object {
        private const val REQUEST_MIC = 101
        private const val REQUEST_NOTIFY = 102
        private const val REQUEST_PROBE = 103
    }
}
