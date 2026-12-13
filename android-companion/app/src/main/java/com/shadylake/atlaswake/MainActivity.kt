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
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/** Native companion for Shady Lake. No API keys, uploads, or hidden mic activation. */
class MainActivity : Activity() {
    private lateinit var status: TextView
    private lateinit var arm: Button
    private var registered = false
    private val events = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == WakeService.ACTION_STATUS)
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
        root.addView(label("SHADY LAKE • ATLAS WAKE 0.8", 25f))
        status = label("Microphone OFF • nothing listening", 17f)
        root.addView(status)
        arm = Button(this).apply {
            text = "ARM HEY ATLAS"
            setOnClickListener { tryArm() }
        }
        root.addView(arm, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(Button(this).apply {
            text = "STOP LISTENING"
            setOnClickListener {
                stopService(Intent(this@MainActivity, WakeService::class.java))
                status.text = "Microphone OFF • stopped"
            }
        }, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(label("Wake detection stays ON DEVICE. The foreground notification has a STOP button. " +
            "A verified Hey Atlas model must be included to enable listening.", 13f))
        setContentView(root)
        if (!hasModel()) {
            arm.isEnabled = false
            status.text = "Wake model missing: hey_atlas.onnx. ARM disabled; mic OFF."
        }
    }
    private fun hasModel(): Boolean = try {
        assets.list("")?.contains("hey_atlas.onnx") == true
    } catch (_: Exception) { false }

    private fun tryArm() {
        if (!hasModel()) return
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
        })
        status.text = "Starting offline listener…"
    }
    override fun onRequestPermissionsResult(
        requestCode: Int, permissions: Array<out String>, grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQUEST_MIC) {
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) tryArm()
            else status.text = "Mic permission denied. Listening OFF."
        } else if (requestCode == REQUEST_NOTIFY) {
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) tryArm()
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
    }
}
