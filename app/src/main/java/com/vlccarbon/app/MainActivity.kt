package com.vlccarbon.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.Context
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONArray
import org.json.JSONObject
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.util.VLCVideoLayout
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

class MainActivity : AppCompatActivity() {

    private lateinit var libVlc: LibVLC
    private lateinit var mediaPlayer: MediaPlayer
    private lateinit var videoLayout: VLCVideoLayout
    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.statusBarColor = Color.BLACK
        window.navigationBarColor = Color.BLACK
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        videoLayout = VLCVideoLayout(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.TRANSPARENT)
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            webViewClient = WebViewClient()
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            addJavascriptInterface(VlcBridge(), "AndroidVLC")
        }

        root.addView(videoLayout)
        root.addView(webView)
        setContentView(root)

        val args = arrayListOf(
            "--no-drop-late-frames",
            "--no-skip-frames",
            "--rtsp-tcp",
            "-vv"
        )
        libVlc = LibVLC(this, args)
        mediaPlayer = MediaPlayer(libVlc)
        mediaPlayer.attachViews(videoLayout, null, true, false)

        webView.loadUrl("file:///android_asset/index.html")
    }

    private fun applyImmersive(enabled: Boolean) {
        runOnUiThread {
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            if (enabled) {
                controller.systemBarsBehavior =
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                controller.hide(WindowInsetsCompat.Type.systemBars())
                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            } else {
                controller.show(WindowInsetsCompat.Type.systemBars())
                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            }
        }
    }

    override fun onPause() {
        super.onPause()
        if (mediaPlayer.isPlaying) {
            mediaPlayer.pause()
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        mediaPlayer.stop()
        mediaPlayer.detachViews()
        mediaPlayer.release()
        libVlc.release()
    }

    inner class VlcBridge {

        @JavascriptInterface
        fun open(target: String) {
            runOnUiThread {
                val media = if (target.startsWith("/")) {
                    Media(libVlc, target)
                } else if (target.startsWith("file://")) {
                    val p = Uri.parse(target).path
                    if (!p.isNullOrEmpty()) Media(libVlc, p) else Media(libVlc, Uri.parse(target))
                } else {
                    Media(libVlc, Uri.parse(target))
                }
                media.setHWDecoderEnabled(true, false)
                mediaPlayer.media = media
                media.release()
                mediaPlayer.play()
            }
        }

        private fun sanitizeFileName(name: String): String {
            val cleaned = name.replace(Regex("[<>:\"/\\\\|?*\\x00-\\x1F]"), "_").trim().trim('.')
            return if (cleaned.isEmpty()) "media.mkv" else cleaned
        }

        @JavascriptInterface
        fun startDownload(urlStr: String, authHeader: String, fileName: String, title: String): String {
            return try {
                if (Build.VERSION.SDK_INT >= 33 &&
                    ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.POST_NOTIFICATIONS
                    ) != PackageManager.PERMISSION_GRANTED
                ) {
                    ActivityCompat.requestPermissions(
                        this@MainActivity,
                        arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                        101
                    )
                }

                val safeName = sanitizeFileName(fileName)
                val outDir = getExternalFilesDir(Environment.DIRECTORY_MOVIES)
                if (outDir != null) {
                    val sub = File(outDir, "VLCCarbon")
                    if (!sub.exists()) sub.mkdirs()
                }

                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                val req = DownloadManager.Request(Uri.parse(urlStr)).apply {
                    setTitle(title)
                    setDescription("Downloading for offline playback")
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setAllowedOverMetered(true)
                    setAllowedOverRoaming(false)
                    if (authHeader.isNotBlank()) {
                        addRequestHeader("Authorization", authHeader)
                    }
                    setDestinationInExternalFilesDir(
                        this@MainActivity,
                        Environment.DIRECTORY_MOVIES,
                        "VLCCarbon/$safeName"
                    )
                }
                val dlId = dm.enqueue(req)
                JSONObject().put("downloadId", dlId).toString()
            } catch (e: Exception) {
                JSONObject().put("error", e.message ?: "Download failed").toString()
            }
        }

        @JavascriptInterface
        fun getDownloadStatus(dlId: Long): String {
            val out = JSONObject()
            val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            val query = DownloadManager.Query().setFilterById(dlId)
            val cursor = dm.query(query) ?: return out.put("status", "missing").toString()
            cursor.use { c ->
                if (!c.moveToFirst()) {
                    return out.put("status", "missing").toString()
                }
                val statusCode = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                val downloaded = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
                val total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
                val localUri = c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI)) ?: ""
                val reason = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON))
                val statusStr = when (statusCode) {
                    DownloadManager.STATUS_PENDING -> "pending"
                    DownloadManager.STATUS_RUNNING -> "downloading"
                    DownloadManager.STATUS_PAUSED -> "paused"
                    DownloadManager.STATUS_SUCCESSFUL -> "completed"
                    DownloadManager.STATUS_FAILED -> "error"
                    else -> "pending"
                }
                val localPath = if (localUri.startsWith("file://")) {
                    Uri.parse(localUri).path ?: localUri
                } else {
                    localUri
                }
                out.put("status", statusStr)
                out.put("downloaded", downloaded.coerceAtLeast(0L))
                out.put("total", total.coerceAtLeast(0L))
                out.put("file_path", localPath)
                out.put("reason", reason)
            }
            return out.toString()
        }

        @JavascriptInterface
        fun cancelDownload(dlId: Long) {
            try {
                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                dm.remove(dlId)
            } catch (_: Exception) {}
        }

        @JavascriptInterface
        fun deleteDownload(dlId: Long, path: String) {
            try {
                if (dlId >= 0) {
                    val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                    dm.remove(dlId)
                }
                if (path.isNotBlank()) {
                    val f = File(path)
                    if (f.exists()) f.delete()
                }
            } catch (_: Exception) {}
        }

        @JavascriptInterface
        fun togglePause() {
            runOnUiThread {
                if (mediaPlayer.isPlaying) mediaPlayer.pause() else mediaPlayer.play()
            }
        }

        @JavascriptInterface
        fun stop() {
            runOnUiThread {
                mediaPlayer.stop()
            }
        }

        @JavascriptInterface
        fun setPosition(pos: Float) {
            runOnUiThread {
                mediaPlayer.position = pos.coerceIn(0f, 1f)
            }
        }

        @JavascriptInterface
        fun setTime(timeMs: Long) {
            runOnUiThread {
                mediaPlayer.time = timeMs.coerceAtLeast(0L)
            }
        }

        @JavascriptInterface
        fun seekRelative(deltaMs: Long) {
            runOnUiThread {
                val len = mediaPlayer.length
                val next = (mediaPlayer.time + deltaMs).coerceAtLeast(0L)
                mediaPlayer.time = if (len > 0) next.coerceAtMost(len) else next
            }
        }

        @JavascriptInterface
        fun setRate(rate: Float) {
            runOnUiThread {
                mediaPlayer.rate = rate.coerceIn(0.25f, 4.0f)
            }
        }

        @JavascriptInterface
        fun setAudioTrack(id: Int) {
            runOnUiThread {
                mediaPlayer.audioTrack = id
            }
        }

        @JavascriptInterface
        fun setSubTrack(id: Int) {
            runOnUiThread {
                mediaPlayer.spuTrack = id
            }
        }

        @JavascriptInterface
        fun setChapter(index: Int) {
            runOnUiThread {
                mediaPlayer.chapter = index
            }
        }

        @JavascriptInterface
        fun setFullscreen(enabled: Boolean) {
            applyImmersive(enabled)
        }

        @JavascriptInterface
        fun getStatus(): String {
            val obj = JSONObject()
            val stateCode = mediaPlayer.playerState
            val stateStr = when (stateCode) {
                1 -> "opening"
                2 -> "buffering"
                3 -> "playing"
                4 -> "paused"
                5 -> "stopped"
                6 -> "ended"
                7 -> "error"
                else -> "idle"
            }
            obj.put("state", stateStr)
            obj.put("is_playing", mediaPlayer.isPlaying)
            obj.put("time_ms", mediaPlayer.time.coerceAtLeast(0L))
            obj.put("length_ms", mediaPlayer.length.coerceAtLeast(0L))
            obj.put("position", mediaPlayer.position.coerceIn(0f, 1f).toDouble())
            obj.put("rate", mediaPlayer.rate.toDouble())
            obj.put("has_video", mediaPlayer.hasMedia() && stateCode in 2..4)
            obj.put("audio_track", mediaPlayer.audioTrack)
            obj.put("sub_track", mediaPlayer.spuTrack)
            obj.put("chapter", mediaPlayer.chapter)

            val audioArr = JSONArray()
            mediaPlayer.audioTracks?.forEach { t ->
                audioArr.put(JSONObject().put("id", t.id).put("name", t.name ?: "Track ${t.id}"))
            }
            obj.put("audio_tracks", audioArr)

            val subArr = JSONArray()
            mediaPlayer.spuTracks?.forEach { t ->
                subArr.put(JSONObject().put("id", t.id).put("name", t.name ?: "Sub ${t.id}"))
            }
            obj.put("sub_tracks", subArr)

            val chapArr = JSONArray()
            mediaPlayer.getChapters(-1)?.forEachIndexed { idx, ch ->
                chapArr.put(
                    JSONObject()
                        .put("index", idx)
                        .put("name", if (ch.name.isNullOrBlank()) "Chapter ${idx + 1}" else ch.name)
                        .put("time_offset_ms", ch.timeOffset.coerceAtLeast(0L))
                )
            }
            obj.put("chapters", chapArr)

            return obj.toString()
        }

        @JavascriptInterface
        fun httpRequest(urlStr: String, method: String, authHeader: String, body: String?): String {
            val out = JSONObject()
            var conn: HttpURLConnection? = null
            try {
                conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                    requestMethod = method
                    connectTimeout = 10000
                    readTimeout = 15000
                    setRequestProperty("X-Emby-Authorization", authHeader)
                    setRequestProperty("Content-Type", "application/json")
                    if (!body.isNullOrEmpty()) {
                        doOutput = true
                        OutputStreamWriter(outputStream, Charsets.UTF_8).use { it.write(body) }
                    }
                }
                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val text = if (stream != null) {
                    BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
                } else ""
                out.put("status", code)
                out.put("body", text)
            } catch (e: Exception) {
                out.put("status", 0)
                out.put("error", e.message ?: "Connection failed")
            } finally {
                conn?.disconnect()
            }
            return out.toString()
        }
    }
}
