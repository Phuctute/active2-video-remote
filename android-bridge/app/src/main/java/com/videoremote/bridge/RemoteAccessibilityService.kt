package com.videoremote.bridge

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Context
import android.content.Intent
import android.graphics.Path
import android.graphics.Rect
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.Executors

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

    override fun onServiceConnected() {
        super.onServiceConnected()
        isRunning = true
        startHttpServer()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val pkg = event?.packageName?.toString()
        if (!pkg.isNullOrEmpty() && pkg != "com.android.systemui") {
            currentPkg = pkg
        }
    }

    override fun onInterrupt() {}

    override fun onDestroy() {
        running = false
        isRunning = false
        try {
            serverSocket?.close()
        } catch (_: Exception) {}
        serverSocket = null
        ioPool.shutdownNow()
        super.onDestroy()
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

    private fun handleClient(socket: Socket) {
        try {
            socket.tcpNoDelay = true
            socket.soTimeout = 1500
            val reader = BufferedReader(InputStreamReader(socket.getInputStream()))
            val reqLine = reader.readLine() ?: ""
            while (true) {
                val line = reader.readLine()
                if (line.isNullOrEmpty()) break
            }
            val path = reqLine.split(" ").getOrNull(1)?.substringBefore("?") ?: "/"

            val ok = when (path) {
                "/next" -> { performSwipe(up = true); true }
                "/prev" -> { performSwipe(up = false); true }
                "/back" -> { performPhoneBack(); true }
                "/like" -> { performDoubleTap(); true }
                "/pause" -> { performPause(); true }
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
                "/cam_delete" -> { deleteCapturedMedia(); true }
                "/status", "/" -> true
                else -> false
            }

            if (ok && path != "/status" && path != "/") {
                lastAction = path.removePrefix("/")
            }

            val body = if (ok) {
                """{"ok":true,"action":"${path.removePrefix("/")}"}"""
            } else {
                """{"ok":false,"error":"Unknown route"}"""
            }
            val code = if (ok) "200 OK" else "404 Not Found"
            val resp = "HTTP/1.1 $code\r\n" +
                "Content-Type: application/json\r\n" +
                "Access-Control-Allow-Origin: *\r\n" +
                "Content-Length: ${body.toByteArray().size}\r\n" +
                "Connection: close\r\n\r\n$body"

            socket.getOutputStream().write(resp.toByteArray())
            socket.getOutputStream().flush()
        } catch (_: Exception) {
        } finally {
            try {
                socket.close()
            } catch (_: Exception) {}
        }
    }

    private fun performPhoneBack() {
        mainHandler.post {
            performGlobalAction(GLOBAL_ACTION_BACK)
        }
    }

    private fun performSwipe(up: Boolean) {
        mainHandler.post {
            val dm = resources.displayMetrics
            val x = dm.widthPixels * 0.5f
            val yStart = dm.heightPixels * (if (up) 0.72f else 0.28f)
            val yEnd = dm.heightPixels * (if (up) 0.25f else 0.75f)
            val path = Path().apply {
                moveTo(x, yStart)
                lineTo(x, yEnd)
            }
            val gesture = GestureDescription.Builder()
                .addStroke(GestureDescription.StrokeDescription(path, 0, 210))
                .build()
            dispatchGesture(gesture, null, null)
        }
    }

    private fun performDoubleTap() {
        mainHandler.post {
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

    private fun performPause() {
        mainHandler.post {
            val pkg = currentPkg.lowercase()
            val musicApps = listOf("spotify", "zing", "nhaccuatui", "soundcloud", "music")
            if (musicApps.any { pkg.contains(it) }) {
                val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
                am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE))
                am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE))
                return@post
            }

            if (pkg.contains("youtube")) {
                val root = rootInActiveWindow
                val isShorts = root != null && findNode(root) {
                    (it.viewIdResourceName ?: "").contains("reel", ignoreCase = true)
                } != null
                if (!isShorts) {
                    val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
                    am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE))
                    am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE))
                    return@post
                }
            }

            val dm = resources.displayMetrics
            tapAt(dm.widthPixels * 0.5f, dm.heightPixels * 0.45f, 30)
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

    private fun openCamera(videoMode: Boolean = false) {
        mainHandler.post {
            val action = if (videoMode) {
                MediaStore.INTENT_ACTION_VIDEO_CAMERA
            } else {
                MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA
            }
            try {
                if (!videoMode) {
                    val launch = packageManager.getLaunchIntentForPackage("com.oplus.camera")
                    if (launch != null) {
                        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
                        startActivity(launch)
                        return@post
                    }
                }
                val camIntent = Intent(action).apply {
                    setPackage("com.oplus.camera")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                }
                if (camIntent.resolveActivity(packageManager) != null) {
                    startActivity(camIntent)
                    return@post
                }
            } catch (_: Exception) {}

            try {
                val fallback = Intent(action)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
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

    private fun switchCameraMode(video: Boolean) {
        mainHandler.post {
            val root = rootInActiveWindow
            if (root != null && currentPkg.contains("camera", ignoreCase = true)) {
                val dm = resources.displayMetrics
                val lowerNodes = collectUsableNodes(root).filter { node ->
                    val r = Rect()
                    node.getBoundsInScreen(r)
                    r.centerY() >= dm.heightPixels * 0.45f
                }

                val exactTargets = if (video) {
                    listOf("video", "quay video", "quay phim")
                } else {
                    listOf("ảnh", "chụp ảnh", "photo", "camera")
                }
                val banned = listOf("4k", "1080", "720", "fps", "hdr", "dừng", "tạm dừng", "pause", "stop", "xem", "thư viện", "gallery", "cài đặt", "setting", "chuyển đổi", "switch", "live")

                val matched = lowerNodes.firstOrNull { node ->
                    val txt = (node.text?.toString() ?: "").trim().lowercase()
                    val desc = (node.contentDescription?.toString() ?: "").trim().lowercase()
                    exactTargets.any { txt == it || desc == it }
                } ?: lowerNodes.firstOrNull { node ->
                    val txt = (node.text?.toString() ?: "").trim().lowercase()
                    val desc = (node.contentDescription?.toString() ?: "").trim().lowercase()
                    val combined = "$txt $desc"
                    if (banned.any { combined.contains(it) }) return@firstOrNull false
                    if (video) {
                        combined.contains("quay video") || combined.contains("quay phim") || combined.contains("video")
                    } else {
                        combined.contains("chụp ảnh") || combined.contains("photo") || txt == "ảnh" || desc.contains("chế độ ảnh")
                    }
                }

                if (matched != null && clickNodeOrTap(matched)) {
                    return@post
                }
            }
            // Fallback: launch camera intent directly into Video or Photo mode
            openCamera(videoMode = video)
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

        if (currentPkg.contains("camera", ignoreCase = true)) {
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

    private fun deleteCapturedMedia() {
        ioPool.execute {
            var triggeredDelete = false
            val lock = Object()
            mainHandler.post {
                val root = rootInActiveWindow
                val delNode = if (root != null) findDeleteButton(root) else null
                if (delNode != null) {
                    triggeredDelete = clickNodeOrTap(delNode)
                } else if (currentPkg.contains("camera", ignoreCase = true)) {
                    openGalleryOnCurrentScreen()
                }
                synchronized(lock) { lock.notifyAll() }
            }
            synchronized(lock) {
                try { lock.wait(800) } catch (_: InterruptedException) {}
            }

            if (!triggeredDelete) {
                try { Thread.sleep(750) } catch (_: InterruptedException) {}
                mainHandler.post {
                    val root = rootInActiveWindow
                    val delNode = if (root != null) findDeleteButton(root) else null
                    if (delNode != null) {
                        triggeredDelete = clickNodeOrTap(delNode)
                    }
                    synchronized(lock) { lock.notifyAll() }
                }
                synchronized(lock) {
                    try { lock.wait(800) } catch (_: InterruptedException) {}
                }
            }

            if (triggeredDelete) {
                try { Thread.sleep(550) } catch (_: InterruptedException) {}
                mainHandler.post {
                    val root = rootInActiveWindow ?: return@post
                    confirmDeleteDialog(root)
                }
            }
        }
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

    private fun confirmDeleteDialog(root: AccessibilityNodeInfo) {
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
        if (candidate != null && candidate.let {
                val r = Rect()
                it.getBoundsInScreen(r)
                r.centerY() >= dm.heightPixels * 0.45f
            }) {
            clickNodeOrTap(candidate)
        }
    }

    private fun pinchZoom(zoomIn: Boolean) {
        mainHandler.post {
            val dm = resources.displayMetrics
            val cx = dm.widthPixels * 0.5f
            val cy = dm.heightPixels * 0.42f
            val near = dm.widthPixels * 0.06f
            val far = dm.widthPixels * 0.40f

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
                .addStroke(GestureDescription.StrokeDescription(p1, 0, 340))
                .addStroke(GestureDescription.StrokeDescription(p2, 0, 340))
                .build()
            dispatchGesture(gesture, null, null)
        }
    }

    private fun tapAt(x: Float, y: Float, durationMs: Long = 40) {
        val path = Path().apply { moveTo(x, y) }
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
