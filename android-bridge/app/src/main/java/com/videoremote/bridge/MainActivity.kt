package com.videoremote.bridge

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

class MainActivity : Activity() {

    private lateinit var statusView: TextView
    private lateinit var lastView: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#0F172A"))
            setPadding(48, 48, 48, 48)
        }

        val title = TextView(this).apply {
            text = "VideoRemote Bridge"
            textSize = 24f
            setTextColor(Color.parseColor("#38BDF8"))
            gravity = Gravity.CENTER
        }

        statusView = TextView(this).apply {
            textSize = 16f
            gravity = Gravity.CENTER
            setPadding(0, 24, 0, 12)
        }

        lastView = TextView(this).apply {
            textSize = 14f
            setTextColor(Color.parseColor("#94A3B8"))
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, 32)
        }

        val btn = Button(this).apply {
            text = "Mở cài đặt Trợ năng (Accessibility)"
            setOnClickListener {
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            }
        }

        root.addView(title)
        root.addView(statusView)
        root.addView(lastView)
        root.addView(btn)
        setContentView(root)
    }

    override fun onResume() {
        super.onResume()
        if (RemoteAccessibilityService.isRunning) {
            statusView.text = "● Đang lắng nghe http://127.0.0.1:8080"
            statusView.setTextColor(Color.parseColor("#4ADE80"))
        } else {
            statusView.text = "○ Chưa bật Trợ năng (Accessibility)"
            statusView.setTextColor(Color.parseColor("#F87171"))
        }
        lastView.text = "Lệnh gần nhất: ${RemoteAccessibilityService.lastAction}"
    }
}
