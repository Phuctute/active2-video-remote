package com.videoremote.bridge

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

class MainActivity : Activity() {

    private lateinit var statusView: TextView
    private lateinit var permView: TextView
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
            setPadding(0, 24, 0, 8)
        }

        permView = TextView(this).apply {
            textSize = 14f
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, 12)
        }

        lastView = TextView(this).apply {
            textSize = 14f
            setTextColor(Color.parseColor("#94A3B8"))
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, 28)
        }

        val accBtn = Button(this).apply {
            text = "1. Mở cài đặt Trợ năng (Accessibility)"
            setOnClickListener {
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            }
        }

        val permBtn = Button(this).apply {
            text = "2. Cấp quyền Đọc & Xoá ảnh"
            setOnClickListener {
                requestPhotoPermissions()
            }
        }

        root.addView(title)
        root.addView(statusView)
        root.addView(permView)
        root.addView(lastView)
        root.addView(accBtn)
        root.addView(permBtn)
        setContentView(root)
    }

    override fun onResume() {
        super.onResume()
        refreshStatus()
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        refreshStatus()
        if (hasReadMediaPermission() && Build.VERSION.SDK_INT >= 30 && !Environment.isExternalStorageManager()) {
            openAllFilesPermission()
        }
    }

    private fun refreshStatus() {
        if (RemoteAccessibilityService.isRunning) {
            statusView.text = "● Đang lắng nghe http://127.0.0.1:8080"
            statusView.setTextColor(Color.parseColor("#4ADE80"))
        } else {
            statusView.text = "○ Chưa bật Trợ năng (Accessibility)"
            statusView.setTextColor(Color.parseColor("#F87171"))
        }

        val canRead = hasReadMediaPermission()
        val canManage = Build.VERSION.SDK_INT < 30 || Environment.isExternalStorageManager()
        when {
            canRead && canManage -> {
                permView.text = "● Đã cấp quyền Xem & Xoá ảnh trên đồng hồ"
                permView.setTextColor(Color.parseColor("#4ADE80"))
            }
            canRead -> {
                permView.text = "◐ Đã có quyền Xem ảnh (cấp All Files để Xoá nhanh)"
                permView.setTextColor(Color.parseColor("#FACC15"))
            }
            else -> {
                permView.text = "○ Chưa cấp quyền Xem & Xoá ảnh"
                permView.setTextColor(Color.parseColor("#F87171"))
            }
        }

        lastView.text = "Lệnh gần nhất: ${RemoteAccessibilityService.lastAction}"
    }

    private fun hasReadMediaPermission(): Boolean {
        val perm = if (Build.VERSION.SDK_INT >= 33) {
            Manifest.permission.READ_MEDIA_IMAGES
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }
        return checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED
    }

    private fun requestPhotoPermissions() {
        if (!hasReadMediaPermission()) {
            val perm = if (Build.VERSION.SDK_INT >= 33) {
                Manifest.permission.READ_MEDIA_IMAGES
            } else {
                Manifest.permission.READ_EXTERNAL_STORAGE
            }
            requestPermissions(arrayOf(perm), 101)
            return
        }
        if (Build.VERSION.SDK_INT >= 30 && !Environment.isExternalStorageManager()) {
            openAllFilesPermission()
        }
    }

    private fun openAllFilesPermission() {
        try {
            val intent = Intent(
                Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                Uri.parse("package:$packageName")
            )
            startActivity(intent)
        } catch (_: Exception) {
            try {
                startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
            } catch (_: Exception) {}
        }
    }
}
