package com.videoremote.bridge

import android.Manifest
import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.media.AudioManager
import android.media.ExifInterface
import android.media.MediaScannerConnection
import android.media.ThumbnailUtils
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.Size
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min

class RemoteAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var isRunning: Boolean = false
        @Volatile
        var lastAction: String = "Chưa có lệnh"
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val ioPool = Executors.newCachedThreadPool()
    private var serverSocket: ServerSocket? = null
    @Volatile
    private var running = false
    @Volatile
    private var currentPkg: String = ""
    @Volatile
    private var holding2x = false
    @Volatile
    private var pendingHoldRelease = false
    @Volatile
    private var activeHoldStroke: GestureDescription.StrokeDescription? = null
    @Volatile
    private var holdX = 0f
    @Volatile
    private var holdY = 0f
    @Volatile
    private var lastHoldPingTs = 0L
    @Volatile
    private var holdStartTs = 0L
    @Volatile
    private var lastPermPromptTs = 0L
    @Volatile
    private var lastCamMode: String = "photo"
    private val holdWatchdogRunnable = Runnable { stopHold2x() }

    override fun onServiceConnected() {
        super.onServiceConnected()
        // Explicitly zero passive event/flag subscriptions to eliminate idle IPC wakeups
        serviceInfo = serviceInfo?.apply {
            eventTypes = 0
            flags = 0
            notificationTimeout = 0
        }
        isRunning = true
        startHttpServer()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val pkg = event?.packageName?.toString()
        if (!pkg.isNullOrEmpty() && pkg != "com.android.systemui") {
            currentPkg = pkg
        }
    }

    override fun onInterrupt() {
        stopHold2x()
    }

    override fun onUnbind(intent: Intent?): Boolean {
        stopServiceWork()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        stopServiceWork()
        ioPool.shutdownNow()
        super.onDestroy()
    }

    private fun stopServiceWork() {
        running = false
        isRunning = false
        holding2x = false
        pendingHoldRelease = false
        activeHoldStroke = null
        mainHandler.removeCallbacks(holdWatchdogRunnable)
        try {
            serverSocket?.close()
        } catch (_: Exception) {}
        serverSocket = null
    }

    private fun resolveActivePkg(root: AccessibilityNodeInfo?): String {
        val pkg = root?.packageName?.toString()
        if (!pkg.isNullOrEmpty() && pkg != "com.android.systemui") {
            currentPkg = pkg
            return pkg
        }
        return currentPkg
    }

    private fun startHttpServer() {
        if (running) return
        running = true
        ioPool.execute {
            try {
                val ss = ServerSocket()
                ss.reuseAddress = true
                ss.bind(InetSocketAddress(InetAddress.getByName("127.0.0.1"), 8080), 32)
                serverSocket = ss
                while (running) {
                    val client = ss.accept()
                    ioPool.execute { handleClient(client) }
                }
            } catch (_: Exception) {
                isRunning = false
            }
        }
    }

    private fun parseQuery(rawQuery: String?): Map<String, String> {
        if (rawQuery.isNullOrEmpty()) return emptyMap()
        val map = HashMap<String, String>()
        for (pair in rawQuery.split("&")) {
            val idx = pair.indexOf("=")
            if (idx > 0) {
                map[pair.substring(0, idx)] = Uri.decode(pair.substring(idx + 1))
            }
        }
        return map
    }

    private fun handleClient(socket: Socket) {
        try {
            socket.tcpNoDelay = true
            socket.soTimeout = 4000
            val reader = BufferedReader(InputStreamReader(socket.getInputStream()))
            val reqLine = reader.readLine() ?: ""
            while (true) {
                val line = reader.readLine()
                if (line.isNullOrEmpty()) break
            }
            val rawTarget = reqLine.split(" ").getOrNull(1) ?: "/"
            val path = rawTarget.substringBefore("?")
            val query = parseQuery(rawTarget.substringAfter("?", ""))

            if (path == "/cam_latest_photo") {
                val offset = query["offset"]?.toIntOrNull() ?: 0
                val pngBytes = renderLatestMediaPng(offset)
                if (pngBytes != null) {
                    writeBytesResponse(socket, "200 OK", "image/png", pngBytes)
                } else {
                    val err = """{"ok":false,"error":"Không đọc được ảnh/video"}"""
                    writeBytesResponse(socket, "404 Not Found", "application/json", err.toByteArray())
                }
                return
            }

            if (path == "/cam_latest_meta") {
                val offset = query["offset"]?.toIntOrNull() ?: 0
                val (code, body) = getLatestMediaMeta(offset)
                writeBytesResponse(socket, code, "application/json", body.toByteArray())
                return
            }

            if (path == "/cam_open_media") {
                lastAction = "cam_open_media"
                val id = query["id"]?.toLongOrNull()
                openMediaOnPhone(id)
                val body = """{"ok":true,"action":"cam_open_media"}"""
                writeBytesResponse(socket, "200 OK", "application/json", body.toByteArray())
                return
            }

            if (path == "/cam_delete") {
                lastAction = "cam_delete"
                val id = query["id"]?.toLongOrNull()
                val type = query["type"]
                val (ok, body) = deleteMediaSync(id, type)
                val code = if (ok) "200 OK" else "400 Bad Request"
                writeBytesResponse(socket, code, "application/json", body.toByteArray())
                return
            }

            val ok = when (path) {
                "/next" -> { performSwipe(up = true); true }
                "/prev" -> { performSwipe(up = false); true }
                "/back" -> { performPhoneBack(); true }
                "/like" -> { performDoubleTap(); true }
                "/pause" -> { performPause(); true }
                "/hold_start" -> { startHold2x(); true }
                "/hold_ping" -> { onHoldPing(); true }
                "/hold_end" -> { stopHold2x(); true }
                "/vol_up" -> { adjustVolume(AudioManager.ADJUST_RAISE); true }
                "/vol_down" -> { adjustVolume(AudioManager.ADJUST_LOWER); true }
                "/cam_open" -> { openCamera(); true }
                "/cam_shutter" -> { triggerCameraShutter(); true }
                "/cam_flip" -> { triggerCameraFlip(); true }
                "/cam_photo" -> { switchCameraMode(video = false); true }
                "/cam_video" -> { switchCameraMode(video = true); true }
                "/cam_zoom_in" -> { pinchZoom(zoomIn = true); true }
                "/cam_zoom_out" -> { pinchZoom(zoomIn = false); true }
                "/cam_gallery" -> { openCapturedGallery(); true }
                "/status", "/" -> true
                else -> false
            }

            if (ok && path != "/status" && path != "/" && path != "/pause" && path != "/cam_photo" && path != "/cam_video" && path != "/hold_ping") {
                lastAction = path.removePrefix("/")
            }

            val body = if (ok) {
                """{"ok":true,"action":"${path.removePrefix("/")}"}"""
            } else {
                """{"ok":false,"error":"Unknown route"}"""
            }
            val code = if (ok) "200 OK" else "404 Not Found"
            writeBytesResponse(socket, code, "application/json", body.toByteArray())
        } catch (_: Exception) {
        } finally {
            try {
                socket.close()
            } catch (_: Exception) {}
        }
    }

    private fun writeBytesResponse(socket: Socket, code: String, contentType: String, payload: ByteArray) {
        val header = ("HTTP/1.1 $code\r\n" +
            "Content-Type: $contentType\r\n" +
            "Access-Control-Allow-Origin: *\r\n" +
            "Content-Length: ${payload.size}\r\n" +
            "Connection: close\r\n\r\n").toByteArray()
        val out = socket.getOutputStream()
        out.write(header)
        out.write(payload)
        out.flush()
    }

    private fun hasImageReadPerm(): Boolean {
        val perm = if (Build.VERSION.SDK_INT >= 33) {
            Manifest.permission.READ_MEDIA_IMAGES
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }
        return checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED
    }

    private fun hasVideoReadPerm(): Boolean {
        val perm = if (Build.VERSION.SDK_INT >= 33) {
            Manifest.permission.READ_MEDIA_VIDEO
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }
        return checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED
    }

    private fun hasAnyMediaReadPerm(): Boolean = hasImageReadPerm() || hasVideoReadPerm()

    private fun bringPermissionPrompt() {
        val now = System.currentTimeMillis()
        if (now - lastPermPromptTs < 5000) return
        lastPermPromptTs = now
        mainHandler.post {
            try {
                val i = Intent(this, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                startActivity(i)
            } catch (_: Exception) {}
        }
    }

    private data class MediaEntry(
        val id: Long,
        val mediaType: String, // "photo" | "video"
        val name: String,
        val path: String,
        val count: Int,
        val offset: Int
    )

    private fun mediaContentUri(id: Long, mediaType: String): Uri {
        val base = if (mediaType == "video") {
            MediaStore.Video.Media.EXTERNAL_CONTENT_URI
        } else {
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI
        }
        return ContentUris.withAppendedId(base, id)
    }

    private fun queryMediaAtOffset(offset: Int, targetId: Long? = null): MediaEntry? {
        if (!hasAnyMediaReadPerm()) return null

        val types = ArrayList<Int>()
        if (hasImageReadPerm()) types.add(MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE)
        if (hasVideoReadPerm()) types.add(MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO)
        if (types.isEmpty()) return null

        val typeFilter = "${MediaStore.Files.FileColumns.MEDIA_TYPE} IN (${types.joinToString(",")})"
        val selection = if (targetId == null) {
            val pathFilter = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                "(${MediaStore.Files.FileColumns.RELATIVE_PATH} LIKE 'DCIM/Camera%' OR ${MediaStore.Files.FileColumns.DATA} LIKE '%/DCIM/Camera/%')"
            } else {
                "${MediaStore.Files.FileColumns.DATA} LIKE '%/DCIM/Camera/%'"
            }
            "$typeFilter AND $pathFilter"
        } else {
            typeFilter
        }
        val projection = arrayOf(
            MediaStore.Files.FileColumns._ID,
            MediaStore.Files.FileColumns.MEDIA_TYPE,
            MediaStore.Files.FileColumns.DISPLAY_NAME,
            MediaStore.Files.FileColumns.DATA
        )
        val sortOrder = "${MediaStore.Files.FileColumns.DATE_ADDED} DESC, ${MediaStore.Files.FileColumns._ID} DESC"

        contentResolver.query(
            MediaStore.Files.getContentUri("external"),
            projection,
            selection,
            null,
            sortOrder
        )?.use { cursor ->
            val count = cursor.count
            if (count == 0) return null
            val idCol = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns._ID)
            val typeCol = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns.MEDIA_TYPE)
            val nameCol = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns.DISPLAY_NAME)
            val dataCol = cursor.getColumnIndex(MediaStore.Files.FileColumns.DATA)

            fun rowToEntry(idx: Int): MediaEntry {
                val id = cursor.getLong(idCol)
                val mt = if (cursor.getInt(typeCol) == MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO) "video" else "photo"
                val name = cursor.getString(nameCol) ?: ""
                val path = if (dataCol >= 0) (cursor.getString(dataCol) ?: "") else ""
                return MediaEntry(id, mt, name, path, count, idx)
            }

            if (targetId != null) {
                var idx = 0
                while (cursor.moveToNext()) {
                    if (cursor.getLong(idCol) == targetId) {
                        return rowToEntry(idx)
                    }
                    idx++
                }
                return null
            }

            val clamped = max(0, min(offset, count - 1))
            if (!cursor.moveToPosition(clamped)) return null
            return rowToEntry(clamped)
        }
        return null
    }

    private fun getLatestMediaMeta(offset: Int): Pair<String, String> {
        if (!hasAnyMediaReadPerm()) {
            bringPermissionPrompt()
            return "403 Forbidden" to """{"ok":false,"error":"Mở Bridge trên ĐT\ncấp quyền Ảnh/Video"}"""
        }
        val entry = queryMediaAtOffset(offset)
            ?: return "404 Not Found" to """{"ok":false,"error":"Chưa có ảnh/video\ntrong Camera"}"""
        val safeName = entry.name.replace("\"", "")
        return "200 OK" to """{"ok":true,"id":"${entry.id}","mediaType":"${entry.mediaType}","count":${entry.count},"offset":${entry.offset},"name":"$safeName"}"""
    }

    private fun renderLatestMediaPng(offset: Int): ByteArray? {
        val entry = queryMediaAtOffset(offset) ?: return null
        val uri = mediaContentUri(entry.id, entry.mediaType)
        var bmp: Bitmap? = null

        if (entry.mediaType == "video") {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                try {
                    bmp = contentResolver.loadThumbnail(uri, Size(160, 160), null)
                } catch (_: Exception) {}
            }
            if (bmp == null && entry.path.isNotEmpty()) {
                @Suppress("DEPRECATION")
                bmp = ThumbnailUtils.createVideoThumbnail(entry.path, MediaStore.Images.Thumbnails.MINI_KIND)
            }
        } else {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
            if (bounds.outWidth > 0 && bounds.outHeight > 0) {
                var sample = 1
                val maxDim = max(bounds.outWidth, bounds.outHeight)
                while (maxDim / sample > 320) {
                    sample *= 2
                }
                val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sample }
                bmp = contentResolver.openInputStream(uri)?.use {
                    BitmapFactory.decodeStream(it, null, decodeOpts)
                }
                if (bmp != null) {
                    var rotation = 0
                    try {
                        contentResolver.openInputStream(uri)?.use { exifStream ->
                            val exif = ExifInterface(exifStream)
                            rotation = when (exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                                ExifInterface.ORIENTATION_ROTATE_90 -> 90
                                ExifInterface.ORIENTATION_ROTATE_180 -> 180
                                ExifInterface.ORIENTATION_ROTATE_270 -> 270
                                else -> 0
                            }
                        }
                    } catch (_: Exception) {}
                    if (rotation != 0) {
                        val mat = Matrix().apply { postRotate(rotation.toFloat()) }
                        val rotated = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, mat, true)
                        if (rotated !== bmp) bmp.recycle()
                        bmp = rotated
                    }
                }
            }
        }

        val src = bmp ?: return null
        val targetSize = 160
        val outBmp = Bitmap.createBitmap(targetSize, targetSize, Bitmap.Config.RGB_565)
        val canvas = Canvas(outBmp)
        canvas.drawColor(Color.BLACK)

        val scale = min(targetSize.toFloat() / src.width, targetSize.toFloat() / src.height)
        val drawW = (src.width * scale).toInt().coerceAtLeast(1)
        val drawH = (src.height * scale).toInt().coerceAtLeast(1)
        val left = (targetSize - drawW) / 2
        val top = (targetSize - drawH) / 2
        canvas.drawBitmap(src, null, Rect(left, top, left + drawW, top + drawH), null)
        src.recycle()

        if (entry.mediaType == "video") {
            val badgePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(210, 225, 29, 72) }
            val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.WHITE
                textSize = 12f
                isFakeBoldText = true
                textAlign = Paint.Align.CENTER
            }
            canvas.drawRoundRect(RectF(96f, 6f, 154f, 26f), 8f, 8f, badgePaint)
            canvas.drawText("VIDEO", 125f, 20f, textPaint)
        }

        val baos = ByteArrayOutputStream()
        outBmp.compress(Bitmap.CompressFormat.PNG, 100, baos)
        outBmp.recycle()
        return baos.toByteArray()
    }

    private fun openMediaOnPhoneNow(id: Long?) {
        val entry = if (id != null) queryMediaAtOffset(0, id) else queryMediaAtOffset(0)
        if (entry != null) {
            val uri = mediaContentUri(entry.id, entry.mediaType)
            val mime = if (entry.mediaType == "video") "video/*" else "image/*"
            try {
                val intent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(uri, mime)
                    addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK or
                            Intent.FLAG_ACTIVITY_CLEAR_TOP or
                            Intent.FLAG_ACTIVITY_SINGLE_TOP or
                            Intent.FLAG_GRANT_READ_URI_PERMISSION
                    )
                }
                startActivity(intent)
                return
            } catch (_: Exception) {}
        }
        openPhoneGalleryApp()
    }

    private fun openMediaOnPhone(id: Long?) {
        mainHandler.post { openMediaOnPhoneNow(id) }
    }

    private fun openMediaOnPhoneSync(id: Long?) {
        runOnMainSync { openMediaOnPhoneNow(id) }
    }

    private fun deleteMediaSync(targetId: Long?, targetType: String?): Pair<Boolean, String> {
        val canDirect = hasAnyMediaReadPerm() &&
            (Build.VERSION.SDK_INT < 30 || Environment.isExternalStorageManager())

        if (canDirect) {
            val entry = queryMediaAtOffset(0, targetId)
            if (entry == null) {
                lastAction = "delete:not_found"
                return false to """{"ok":false,"error":"Không thấy ảnh"}"""
            }
            val uri = mediaContentUri(entry.id, targetType ?: entry.mediaType)
            var deleted = false
            try {
                if (contentResolver.delete(uri, null, null) > 0) {
                    deleted = true
                }
            } catch (_: Exception) {}

            if (!deleted && entry.path.isNotEmpty()) {
                try {
                    val f = File(entry.path)
                    if (f.exists() && f.delete()) {
                        deleted = true
                        MediaScannerConnection.scanFile(this, arrayOf(entry.path), null, null)
                    }
                } catch (_: Exception) {}
            }
            return if (deleted) {
                lastAction = "delete:direct_ok"
                true to """{"ok":true,"deleted":true,"mode":"direct"}"""
            } else {
                lastAction = "delete:direct_fail"
                false to """{"ok":false,"error":"Xoá thất bại"}"""
            }
        }

        var hasDeleteBtn = false
        runOnMainSync {
            val root = rootInActiveWindow
            hasDeleteBtn = root != null && findDeleteButton(root) != null
        }
        if (!hasDeleteBtn) {
            openMediaOnPhoneSync(targetId)
            try { Thread.sleep(900) } catch (_: InterruptedException) {}
        }

        val ok = deleteViaUiSync()
        return if (ok) {
            lastAction = "delete:ui_ok"
            true to """{"ok":true,"deleted":true,"mode":"ui"}"""
        } else {
            lastAction = if (hasAnyMediaReadPerm()) "delete:need_manage_perm" else "delete:no_perm"
            bringPermissionPrompt()
            false to """{"ok":false,"error":"Cần quyền xoá"}"""
        }
    }

    private fun deleteViaUiSync(): Boolean {
        var alreadyInViewer = false
        var clickedDelete = false
        runOnMainSync {
            val root = rootInActiveWindow
            val delNode = if (root != null) findDeleteButton(root) else null
            if (delNode != null) {
                alreadyInViewer = true
                clickedDelete = clickNodeOrTap(delNode)
            } else if (resolveActivePkg(root).contains("camera", ignoreCase = true)) {
                openGalleryOnCurrentScreen()
            }
        }

        if (!clickedDelete) {
            for (attempt in 0 until 4) {
                try { Thread.sleep(450) } catch (_: InterruptedException) {}
                runOnMainSync {
                    val root = rootInActiveWindow
                    val delNode = if (root != null) findDeleteButton(root) else null
                    if (delNode != null) {
                        clickedDelete = clickNodeOrTap(delNode)
                    }
                }
                if (clickedDelete) break
            }
        }

        if (!clickedDelete) return false

        var confirmed = false
        for (attempt in 0 until 3) {
            try { Thread.sleep(450) } catch (_: InterruptedException) {}
            runOnMainSync {
                val root = rootInActiveWindow
                if (root != null) {
                    confirmed = confirmDeleteDialog(root)
                }
            }
            if (confirmed) break
        }

        if (confirmed && !alreadyInViewer) {
            try { Thread.sleep(450) } catch (_: InterruptedException) {}
            runOnMainSync {
                performGlobalAction(GLOBAL_ACTION_BACK)
            }
        }
        return confirmed
    }

    private fun runOnMainSync(action: () -> Unit) {
        val lock = Object()
        var done = false
        mainHandler.post {
            try {
                action()
            } finally {
                synchronized(lock) {
                    done = true
                    lock.notifyAll()
                }
            }
        }
        synchronized(lock) {
            val deadline = System.currentTimeMillis() + 1200
            while (!done) {
                val rem = deadline - System.currentTimeMillis()
                if (rem <= 0) break
                try { lock.wait(rem) } catch (_: InterruptedException) { break }
            }
        }
    }

    private fun scheduleHoldWatchdog() {
        mainHandler.removeCallbacks(holdWatchdogRunnable)
        val now = System.currentTimeMillis()
        val remainingMax = 20000L - (now - holdStartTs)
        if (remainingMax <= 0L) {
            stopHold2x()
            return
        }
        val delay = min(2600L, remainingMax)
        mainHandler.postDelayed(holdWatchdogRunnable, delay)
    }

    private fun onHoldPing() {
        lastHoldPingTs = System.currentTimeMillis()
        mainHandler.post {
            if (holding2x) {
                scheduleHoldWatchdog()
            }
        }
    }

    private fun dispatchHoldRelease(stroke: GestureDescription.StrokeDescription) {
        val endPath = Path().apply { moveTo(holdX, holdY) }
        val endStroke = stroke.continueStroke(endPath, 0, 20L, false)
        val endGesture = GestureDescription.Builder().addStroke(endStroke).build()
        val ok = dispatchGesture(endGesture, null, null)
        if (!ok) {
            val dm = resources.displayMetrics
            tapAt(dm.widthPixels * 0.04f, dm.heightPixels * 0.5f, 20L)
        }
    }

    private fun startHold2x() {
        mainHandler.post {
            val now = System.currentTimeMillis()
            lastHoldPingTs = now
            if (holding2x) {
                scheduleHoldWatchdog()
                return@post
            }
            holding2x = true
            pendingHoldRelease = false
            activeHoldStroke = null
            holdStartTs = now
            val dm = resources.displayMetrics
            holdX = dm.widthPixels * 0.88f
            holdY = dm.heightPixels * 0.45f
            val path = Path().apply { moveTo(holdX, holdY) }
            val stroke = GestureDescription.StrokeDescription(path, 0, 80L, true)
            val gesture = GestureDescription.Builder().addStroke(stroke).build()
            val dispatched = dispatchGesture(gesture, object : GestureResultCallback() {
                override fun onCompleted(gestureDescription: GestureDescription?) {
                    if (pendingHoldRelease || !holding2x) {
                        activeHoldStroke = null
                        dispatchHoldRelease(stroke)
                    } else {
                        activeHoldStroke = stroke
                    }
                }

                override fun onCancelled(gestureDescription: GestureDescription?) {
                    holding2x = false
                    pendingHoldRelease = false
                    activeHoldStroke = null
                    mainHandler.removeCallbacks(holdWatchdogRunnable)
                }
            }, mainHandler)
            if (dispatched) {
                scheduleHoldWatchdog()
            } else {
                holding2x = false
                pendingHoldRelease = false
                activeHoldStroke = null
            }
        }
    }

    private fun stopHold2x() {
        holding2x = false
        pendingHoldRelease = true
        lastAction = "hold_end"
        mainHandler.post {
            mainHandler.removeCallbacks(holdWatchdogRunnable)
            val stroke = activeHoldStroke
            activeHoldStroke = null
            if (stroke != null) {
                dispatchHoldRelease(stroke)
            }
        }
    }

    private fun performPhoneBack() {
        mainHandler.post {
            performGlobalAction(GLOBAL_ACTION_BACK)
        }
    }

    private fun performSwipe(up: Boolean) {
        mainHandler.post {
            if (holding2x || activeHoldStroke != null) stopHold2x()
            val dm = resources.displayMetrics
            val x = dm.widthPixels * 0.42f
            val yStart = dm.heightPixels * (if (up) 0.66f else 0.24f)
            val yEnd = dm.heightPixels * (if (up) 0.16f else 0.76f)
            val path = Path().apply {
                moveTo(x, yStart)
                lineTo(x, yEnd)
            }
            val gesture = GestureDescription.Builder()
                .addStroke(GestureDescription.StrokeDescription(path, 0, 300L))
                .build()
            dispatchGesture(gesture, null, null)
        }
    }

    private fun performDoubleTap() {
        mainHandler.post {
            if (holding2x || activeHoldStroke != null) stopHold2x()
            val dm = resources.displayMetrics
            val x = dm.widthPixels * 0.5f
            val y = dm.heightPixels * 0.45f
            val p1 = Path().apply { moveTo(x, y) }
            val p2 = Path().apply { moveTo(x, y) }
            val gesture = GestureDescription.Builder()
                .addStroke(GestureDescription.StrokeDescription(p1, 0, 25))
                .addStroke(GestureDescription.StrokeDescription(p2, 65, 25))
                .build()
            dispatchGesture(gesture, null, null)
        }
    }

    private fun dispatchMediaPlayPause() {
        val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE))
        am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE))
    }

    private fun findExplicitPlayPauseButton(root: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
        if (root == null) return null
        val exactLabels = setOf(
            "tạm dừng", "phát", "tạm dừng video", "phát video",
            "pause", "play", "pause video", "play video"
        )
        val nodes = collectUsableNodes(root)
        return nodes.firstOrNull { node ->
            val id = (node.viewIdResourceName ?: "").lowercase()
            id.contains("player_control_play_pause_replay_button") ||
                id.contains("play_pause") ||
                id.contains("pause_btn") ||
                id.contains("play_btn") ||
                id.contains("exo_pause") ||
                id.contains("exo_play")
        } ?: nodes.firstOrNull { node ->
            val desc = (node.contentDescription?.toString() ?: "").trim().lowercase()
            val txt = (node.text?.toString() ?: "").trim().lowercase()
            desc in exactLabels || txt in exactLabels
        }
    }

    private fun performPause() {
        mainHandler.post {
            if (holding2x || activeHoldStroke != null) {
                stopHold2x()
            }
            val dm = resources.displayMetrics
            val root = rootInActiveWindow
            val activePkg = resolveActivePkg(root)
            val pkg = activePkg.lowercase()
            val shortPkg = pkg.substringAfterLast('.').ifEmpty { "unknown" }

            // 1. TikTok / Douyin: always tap center-upper video area
            val tiktokApps = listOf("tiktok", "musically", "trill", "aweme")
            if (tiktokApps.any { pkg.contains(it) }) {
                tapAt(dm.widthPixels * 0.5f, dm.heightPixels * 0.45f, 65)
                lastAction = "pause:$shortPkg:tap_tiktok"
                return@post
            }

            // 2. Music apps: click visible play/pause button if present, plus media key fallback
            val musicApps = listOf("spotify", "zing", "nhaccuatui", "soundcloud", "music")
            if (musicApps.any { pkg.contains(it) }) {
                val btn = findExplicitPlayPauseButton(root)
                if (btn != null && clickNodeOrTap(btn)) {
                    lastAction = "pause:$shortPkg:btn"
                } else {
                    dispatchMediaPlayPause()
                    lastAction = "pause:$shortPkg:media"
                }
                return@post
            }

            // 3. YouTube (Shorts vs regular player)
            if (pkg.contains("youtube")) {
                val isShorts = root != null && findNode(root) { node ->
                    val id = (node.viewIdResourceName ?: "").lowercase()
                    val txt = (node.text?.toString() ?: "").lowercase()
                    val desc = (node.contentDescription?.toString() ?: "").lowercase()
                    id.contains("reel") || id.contains("shorts") || id.contains("short_video") ||
                        (node.isSelected && (txt.contains("shorts") || desc.contains("shorts")))
                } != null

                if (isShorts) {
                    tapAt(dm.widthPixels * 0.5f, dm.heightPixels * 0.45f, 65)
                    lastAction = "pause:$shortPkg:shorts_tap"
                    return@post
                }

                val existingBtn = findExplicitPlayPauseButton(root)
                if (existingBtn != null && clickNodeOrTap(existingBtn)) {
                    lastAction = "pause:$shortPkg:yt_btn"
                    return@post
                }

                dispatchMediaPlayPause()
                tapAt(dm.widthPixels * 0.5f, dm.heightPixels * 0.22f, 65)
                lastAction = "pause:$shortPkg:yt_media+tap"
                mainHandler.postDelayed({
                    val overlayBtn = findExplicitPlayPauseButton(rootInActiveWindow)
                    if (overlayBtn != null && clickNodeOrTap(overlayBtn)) {
                        lastAction = "pause:$shortPkg:yt_overlay_btn"
                    }
                }, 220)
                return@post
            }

            // 4. Explicit already-visible Play/Pause button in other apps
            val visibleBtn = findExplicitPlayPauseButton(root)
            if (visibleBtn != null && clickNodeOrTap(visibleBtn)) {
                lastAction = "pause:$shortPkg:btn"
                return@post
            }

            // 5. All other apps (Instagram / Facebook / etc.): tap + check for revealed overlay button
            tapAt(dm.widthPixels * 0.5f, dm.heightPixels * 0.45f, 65)
            lastAction = "pause:$shortPkg:tap"
            mainHandler.postDelayed({
                val overlayBtn = findExplicitPlayPauseButton(rootInActiveWindow)
                if (overlayBtn != null && clickNodeOrTap(overlayBtn)) {
                    lastAction = "pause:$shortPkg:tap+btn"
                }
            }, 220)
        }
    }

    private fun adjustVolume(direction: Int) {
        mainHandler.post {
            val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
            am.adjustStreamVolume(
                AudioManager.STREAM_MUSIC,
                direction,
                AudioManager.FLAG_SHOW_UI
            )
        }
    }

    private fun openCamera() {
        mainHandler.post {
            lastCamMode = "photo"
            try {
                val launch = packageManager.getLaunchIntentForPackage("com.oplus.camera")
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
                    startActivity(launch)
                    return@post
                }
            } catch (_: Exception) {}

            try {
                val fallback = Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(fallback)
            } catch (_: Exception) {}
        }
    }

    private fun triggerCameraShutter() {
        mainHandler.post {
            val dm = resources.displayMetrics
            val root = rootInActiveWindow
            if (root != null) {
                val nodes = collectUsableNodes(root)
                val excluded = listOf("pause", "tạm dừng", "mode", "chế độ", "flip", "switch", "thumb", "gallery", "macro", "zoom")
                val bottomCenter = nodes.filter { node ->
                    val r = Rect()
                    node.getBoundsInScreen(r)
                    r.centerY() >= dm.heightPixels * 0.70f &&
                        r.centerX() >= dm.widthPixels * 0.30f &&
                        r.centerX() <= dm.widthPixels * 0.70f
                }

                val matched = bottomCenter.firstOrNull { node ->
                    val id = (node.viewIdResourceName ?: "").lowercase()
                    val desc = (node.contentDescription?.toString() ?: "").lowercase()
                    val txt = (node.text?.toString() ?: "").lowercase()
                    if (excluded.any { id.contains(it) || desc.contains(it) || txt.contains(it) }) return@firstOrNull false
                    id.contains("shutter") || id.contains("record") || id.contains("capture") || id.contains("take_photo") || id.contains("stop")
                } ?: bottomCenter.firstOrNull { node ->
                    val id = (node.viewIdResourceName ?: "").lowercase()
                    val desc = (node.contentDescription?.toString() ?: "").lowercase()
                    val txt = (node.text?.toString() ?: "").lowercase()
                    if (excluded.any { id.contains(it) || desc.contains(it) || txt.contains(it) }) return@firstOrNull false
                    listOf("màn trập", "shutter", "bắt đầu quay", "dừng quay", "start recording", "stop recording", "take photo", "chụp", "quay", "dừng", "record", "stop", "capture")
                        .any { desc.contains(it) || txt == it }
                } ?: nodes.firstOrNull { node ->
                    val id = (node.viewIdResourceName ?: "").lowercase()
                    val r = Rect()
                    node.getBoundsInScreen(r)
                    id.contains("shutter") && !id.contains("pause") && r.width() >= 70 && r.height() >= 70
                }

                if (matched != null && clickNodeOrTap(matched)) return@post
            }
            tapAt(dm.widthPixels * 0.5f, dm.heightPixels * 0.835f, 45)
        }
    }

    private fun triggerCameraFlip() {
        mainHandler.post {
            val root = rootInActiveWindow
            if (root != null) {
                val matched = findNode(root) { node ->
                    val id = (node.viewIdResourceName ?: "").lowercase()
                    val desc = (node.contentDescription?.toString() ?: "").lowercase()
                    val idMatch = id.contains("switch_camera") || id.contains("camera_switch") || id.contains("switch_btn") || id.contains("flip")
                    val descMatch = listOf("chuyển đổi camera", "chuyển camera", "đổi camera", "camera trước", "camera sau", "switch camera", "flip camera")
                        .any { desc.contains(it) }
                    (idMatch || descMatch) && isUsableSize(node)
                }
                if (matched != null && clickNodeOrTap(matched)) return@post
            }
            val dm = resources.displayMetrics
            tapAt(dm.widthPixels * 0.81f, dm.heightPixels * 0.835f, 45)
        }
    }

    private fun findCameraModeNode(root: AccessibilityNodeInfo, video: Boolean): AccessibilityNodeInfo? {
        val dm = resources.displayMetrics
        val minY = dm.heightPixels * 0.68f
        val maxY = dm.heightPixels * 0.83f
        val maxW = dm.widthPixels * 0.35f
        val candidates = collectUsableNodes(root).filter { node ->
            val r = Rect()
            node.getBoundsInScreen(r)
            val inModeBand = r.centerY() >= minY && r.centerY() <= maxY &&
                r.width() < maxW && r.height() < 150
            val inBottomCorner = r.centerY() > dm.heightPixels * 0.78f &&
                (r.centerX() < dm.widthPixels * 0.26f || r.centerX() > dm.widthPixels * 0.74f)
            inModeBand && !inBottomCorner
        }

        val exactTargets = if (video) {
            listOf("video", "quay video", "quay phim")
        } else {
            listOf("ảnh", "chụp ảnh", "photo")
        }
        val banned = listOf(
            "thumb", "gallery", "review", "album", "thư viện", "thu nhỏ",
            "xem", "xóa", "xoá", "delete", "share", "chia sẻ",
            "shutter", "flip", "switch", "chuyển đổi",
            "4k", "1080", "720", "fps", "hdr", "dừng", "tạm dừng", "pause", "stop",
            "cài đặt", "setting", "live", "macro"
        )

        return candidates.firstOrNull { node ->
            val id = (node.viewIdResourceName ?: "").lowercase()
            val txt = (node.text?.toString() ?: "").trim().lowercase()
            val desc = (node.contentDescription?.toString() ?: "").trim().lowercase()
            if (banned.any { id.contains(it) || txt.contains(it) || desc.contains(it) }) return@firstOrNull false
            exactTargets.any { txt == it || desc == it }
        } ?: candidates.firstOrNull { node ->
            val id = (node.viewIdResourceName ?: "").lowercase()
            val txt = (node.text?.toString() ?: "").trim().lowercase()
            val desc = (node.contentDescription?.toString() ?: "").trim().lowercase()
            val combined = "$id $txt $desc"
            if (banned.any { combined.contains(it) }) return@firstOrNull false
            if (video) {
                txt.contains("quay video") || desc.contains("quay video") || txt.contains("video") || desc.contains("chế độ video")
            } else {
                txt.contains("chụp ảnh") || desc.contains("chụp ảnh") || desc.contains("chế độ ảnh") || txt == "ảnh" || txt == "photo" || desc == "ảnh" || desc == "photo"
            }
        }
    }

    private fun isCameraInVideoMode(root: AccessibilityNodeInfo?): Boolean {
        if (root == null) return false
        val nodes = collectUsableNodes(root)
        return nodes.any { node ->
            val id = (node.viewIdResourceName ?: "").lowercase()
            val txt = (node.text?.toString() ?: "").trim().lowercase()
            val desc = (node.contentDescription?.toString() ?: "").trim().lowercase()
            val isVideoShutter = (id.contains("shutter") || id.contains("record") || id.contains("video_btn")) &&
                (desc.contains("quay") || desc.contains("record") || desc.contains("video") || desc.contains("dừng") || desc.contains("stop"))
            val isVideoSelected = node.isSelected && (txt == "video" || txt == "quay video" || desc == "video" || desc == "quay video")
            val isVideoBadge = txt.contains("fps") || desc.contains("quay video") || desc.contains("bắt đầu quay") || desc.contains("dừng quay") || desc.contains("start recording") || desc.contains("stop recording")
            isVideoShutter || isVideoSelected || isVideoBadge
        }
    }

    private fun performCameraModeSwipe(toVideo: Boolean) {
        val dm = resources.displayMetrics
        val y = dm.heightPixels * 0.48f
        val xStart = dm.widthPixels * (if (toVideo) 0.22f else 0.78f)
        val xEnd = dm.widthPixels * (if (toVideo) 0.78f else 0.22f)
        val path = Path().apply {
            moveTo(xStart, y)
            lineTo(xEnd, y)
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 260L))
            .build()
        dispatchGesture(gesture, null, null)
    }

    private fun applyCameraModeInApp(video: Boolean) {
        val tag = if (video) "cam_video" else "cam_photo"
        val root = rootInActiveWindow
        val matched = if (root != null) findCameraModeNode(root, video) else null
        val currentlyVideo = isCameraInVideoMode(root)

        if (matched != null) {
            val r = Rect()
            matched.getBoundsInScreen(r)
            if (r.width() > 0 && r.height() > 0) {
                tapAt(r.exactCenterX(), r.exactCenterY(), 65)
                lastAction = "$tag:tap(${r.centerX()},${r.centerY()})"
                mainHandler.postDelayed({
                    val stillVideo = isCameraInVideoMode(rootInActiveWindow)
                    if (!video && stillVideo) {
                        performCameraModeSwipe(toVideo = false)
                        lastCamMode = "photo"
                        lastAction = "$tag:tap+swipe"
                    } else if (video && !stillVideo) {
                        performCameraModeSwipe(toVideo = true)
                        lastCamMode = "video"
                        lastAction = "$tag:tap+swipe"
                    } else {
                        lastCamMode = if (video) "video" else "photo"
                    }
                }, 320)
                return
            }
        }

        if (!video && (currentlyVideo || lastCamMode == "video")) {
            performCameraModeSwipe(toVideo = false)
            lastCamMode = "photo"
            lastAction = "$tag:swipe"
        } else if (video && !currentlyVideo && lastCamMode != "video") {
            performCameraModeSwipe(toVideo = true)
            lastCamMode = "video"
            lastAction = "$tag:swipe"
        } else {
            lastAction = "$tag:already"
        }
    }

    private fun switchCameraMode(video: Boolean) {
        mainHandler.post {
            val tag = if (video) "cam_video" else "cam_photo"
            val root = rootInActiveWindow
            val activePkg = resolveActivePkg(root)
            val inCamera = activePkg.contains("camera", ignoreCase = true)

            if (root != null && inCamera) {
                if (findDeleteButton(root) != null) {
                    lastAction = "$tag:from_viewer"
                    performGlobalAction(GLOBAL_ACTION_BACK)
                    mainHandler.postDelayed({ applyCameraModeInApp(video) }, 400)
                    return@post
                }
                applyCameraModeInApp(video)
                return@post
            }

            openCamera()
            if (video) {
                lastAction = "$tag:open+switch"
                mainHandler.postDelayed({ applyCameraModeInApp(video = true) }, 700)
            } else {
                lastAction = "$tag:open"
            }
        }
    }

    private fun openCapturedGallery() {
        mainHandler.post {
            if (openGalleryOnCurrentScreen()) return@post
            openPhoneGalleryApp()
        }
    }

    private fun openGalleryOnCurrentScreen(): Boolean {
        val root = rootInActiveWindow ?: return false
        val dm = resources.displayMetrics
        val nodes = collectUsableNodes(root)
        val matched = nodes.firstOrNull { node ->
            val r = Rect()
            node.getBoundsInScreen(r)
            if (r.centerY() < dm.heightPixels * 0.65f) return@firstOrNull false
            val id = (node.viewIdResourceName ?: "").lowercase()
            val desc = (node.contentDescription?.toString() ?: "").lowercase()
            val txt = (node.text?.toString() ?: "").lowercase()
            val idMatch = id.contains("thumb") || id.contains("gallery") || id.contains("review") || id.contains("preview_btn")
            val descMatch = listOf("thư viện", "ảnh thu nhỏ", "xem ảnh", "xem trước", "gallery", "thumbnail", "recent", "preview")
                .any { desc.contains(it) || txt.contains(it) }
            (idMatch || descMatch) && !id.contains("mode")
        }
        if (matched != null && clickNodeOrTap(matched)) return true

        if (resolveActivePkg(root).contains("camera", ignoreCase = true)) {
            tapAt(dm.widthPixels * 0.19f, dm.heightPixels * 0.835f, 45)
            return true
        }
        return false
    }

    private fun openPhoneGalleryApp() {
        val galleryPkgs = listOf("com.coloros.gallery3d", "com.oneplus.gallery", "com.google.android.apps.photos")
        for (pkg in galleryPkgs) {
            try {
                val intent = packageManager.getLaunchIntentForPackage(pkg)
                if (intent != null) {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    startActivity(intent)
                    return
                }
            } catch (_: Exception) {}
        }
        try {
            val view = Intent(Intent.ACTION_VIEW, MediaStore.Images.Media.EXTERNAL_CONTENT_URI)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(view)
        } catch (_: Exception) {}
    }

    private fun findDeleteButton(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val nodes = collectUsableNodes(root)
        val banned = listOf("đã xóa", "đã xoá", "recently deleted", "thùng rác của tôi")
        return nodes.firstOrNull { node ->
            val id = (node.viewIdResourceName ?: "").lowercase()
            val desc = (node.contentDescription?.toString() ?: "").lowercase()
            val txt = (node.text?.toString() ?: "").lowercase()
            if (banned.any { desc.contains(it) || txt.contains(it) }) return@firstOrNull false
            id.contains("delete") || id.contains("trash") || id.contains("remove") || id.contains("recycle")
        } ?: nodes.firstOrNull { node ->
            val desc = (node.contentDescription?.toString() ?: "").trim().lowercase()
            val txt = (node.text?.toString() ?: "").trim().lowercase()
            if (banned.any { desc.contains(it) || txt.contains(it) }) return@firstOrNull false
            listOf("xóa", "xoá", "delete", "trash", "bỏ").any {
                txt == it || desc == it || desc.contains("xóa ảnh") || desc.contains("xoá ảnh") || desc.contains("delete")
            }
        }
    }

    private fun confirmDeleteDialog(root: AccessibilityNodeInfo): Boolean {
        val dm = resources.displayMetrics
        val nodes = collectUsableNodes(root)
        val confirms = listOf(
            "xóa", "xoá", "xóa ảnh", "xoá ảnh", "xóa video", "xoá video",
            "chuyển vào thùng rác", "chuyển đến thùng rác", "đưa vào thùng rác",
            "move to trash", "delete", "ok", "đồng ý", "xác nhận"
        )
        val candidate = nodes.filter { node ->
            val txt = (node.text?.toString() ?: "").trim().lowercase()
            val desc = (node.contentDescription?.toString() ?: "").trim().lowercase()
            val combined = "$txt $desc"
            if (combined.contains("hủy") || combined.contains("huỷ") || combined.contains("cancel")) return@filter false
            confirms.any { txt == it || desc == it || combined.contains("thùng rác") || combined.contains("move to trash") }
        }.maxByOrNull { node ->
            val r = Rect()
            node.getBoundsInScreen(r)
            (if (node.isClickable) 10000 else 0) + r.centerY()
        }
        if (candidate != null) {
            val r = Rect()
            candidate.getBoundsInScreen(r)
            if (r.centerY() >= dm.heightPixels * 0.45f) {
                return clickNodeOrTap(candidate)
            }
        }
        return false
    }

    private fun pinchZoom(zoomIn: Boolean) {
        mainHandler.post {
            val dm = resources.displayMetrics
            val cx = dm.widthPixels * 0.5f
            val cy = dm.heightPixels * 0.42f
            val near = dm.widthPixels * 0.12f
            val far = dm.widthPixels * 0.20f

            val dStart = if (zoomIn) near else far
            val dEnd = if (zoomIn) far else near

            val p1 = Path().apply {
                moveTo(cx - dStart, cy)
                lineTo(cx - dEnd, cy)
            }
            val p2 = Path().apply {
                moveTo(cx + dStart, cy)
                lineTo(cx + dEnd, cy)
            }
            val gesture = GestureDescription.Builder()
                .addStroke(GestureDescription.StrokeDescription(p1, 0, 180))
                .addStroke(GestureDescription.StrokeDescription(p2, 0, 180))
                .build()
            dispatchGesture(gesture, null, null)
        }
    }

    private fun tapAt(x: Float, y: Float, durationMs: Long = 65) {
        val path = Path().apply {
            moveTo(x, y)
            lineTo(x + 1f, y)
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, durationMs))
            .build()
        dispatchGesture(gesture, null, null)
    }

    private fun isUsableSize(node: AccessibilityNodeInfo): Boolean {
        val r = Rect()
        node.getBoundsInScreen(r)
        return r.width() > 10 && r.height() > 10 && node.isVisibleToUser
    }

    private fun clickNodeOrTap(node: AccessibilityNodeInfo): Boolean {
        var cur: AccessibilityNodeInfo? = node
        while (cur != null) {
            if (cur.isClickable) {
                if (cur.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true
                break
            }
            cur = cur.parent
        }
        val r = Rect()
        node.getBoundsInScreen(r)
        if (r.width() > 0 && r.height() > 0) {
            tapAt(r.exactCenterX(), r.exactCenterY(), 40)
            return true
        }
        return false
    }

    private fun collectUsableNodes(root: AccessibilityNodeInfo): List<AccessibilityNodeInfo> {
        val out = ArrayList<AccessibilityNodeInfo>()
        fun walk(node: AccessibilityNodeInfo) {
            if (isUsableSize(node)) out.add(node)
            for (i in 0 until node.childCount) {
                val child = node.getChild(i) ?: continue
                walk(child)
            }
        }
        walk(root)
        return out
    }

    private fun findNode(
        root: AccessibilityNodeInfo,
        predicate: (AccessibilityNodeInfo) -> Boolean
    ): AccessibilityNodeInfo? {
        if (predicate(root)) return root
        for (i in 0 until root.childCount) {
            val child = root.getChild(i) ?: continue
            val found = findNode(child, predicate)
            if (found != null) return found
        }
        return null
    }
}
