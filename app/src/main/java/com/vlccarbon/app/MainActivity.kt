package com.vlccarbon.app

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONArray
import org.json.JSONObject
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.util.VLCVideoLayout
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

class MainActivity : AppCompatActivity() {

    private lateinit var videoLayout: VLCVideoLayout
    private lateinit var webView: WebView
    private var libVlc: LibVLC? = null
    private var mediaPlayer: MediaPlayer? = null
    private var mediaSession: MediaSession? = null

    @Volatile private var currentPlayerState: String = "idle"
    @Volatile private var hasVideo: Boolean = false
    @Volatile private var currentLengthMs: Long = 0L

    private val noisyReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
                if (mediaPlayer?.isPlaying == true) {
                    mediaPlayer?.pause()
                    updateMediaSessionState(PlaybackState.STATE_PAUSED)
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT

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
            overScrollMode = View.OVER_SCROLL_NEVER
            webViewClient = WebViewClient()
            webChromeClient = WebChromeClient()
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                allowFileAccess = true
                allowContentAccess = true
                mediaPlaybackRequiresUserGesture = false
                mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                cacheMode = WebSettings.LOAD_DEFAULT
            }
            addJavascriptInterface(AndroidVlcBridge(), "AndroidVLC")
        }

        root.addView(videoLayout)
        root.addView(webView)
        setContentView(root)

        initVlc()
        setupMediaSession()
        setupBackHandler()

        webView.loadUrl("file:///android_asset/index.html")
    }

    private fun initVlc() {
        val options = arrayListOf(
            "--network-caching=1500",
            "--file-caching=500",
            "--clock-jitter=0",
            "--clock-synchro=0",
            "--drop-late-frames",
            "--skip-frames"
        )
        libVlc = LibVLC(this, options)
        mediaPlayer = MediaPlayer(libVlc).apply {
            attachViews(videoLayout, null, true, false)
            setEventListener { event ->
                when (event.type) {
                    MediaPlayer.Event.Opening,
                    MediaPlayer.Event.Buffering -> {
                        currentPlayerState = "buffering"
                    }
                    MediaPlayer.Event.Playing -> {
                        currentPlayerState = "playing"
                        currentLengthMs = length.coerceAtLeast(0L)
                        runOnUiThread {
                            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                            updateMediaSessionState(PlaybackState.STATE_PLAYING)
                        }
                    }
                    MediaPlayer.Event.Paused -> {
                        currentPlayerState = "paused"
                        runOnUiThread {
                            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                            updateMediaSessionState(PlaybackState.STATE_PAUSED)
                        }
                    }
                    MediaPlayer.Event.Stopped -> {
                        currentPlayerState = "stopped"
                        hasVideo = false
                        runOnUiThread {
                            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                            updateMediaSessionState(PlaybackState.STATE_STOPPED)
                            mediaSession?.isActive = false
                        }
                    }
                    MediaPlayer.Event.EndReached -> {
                        currentPlayerState = "ended"
                        hasVideo = false
                        runOnUiThread {
                            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                            updateMediaSessionState(PlaybackState.STATE_STOPPED)
                            mediaSession?.isActive = false
                        }
                    }
                    MediaPlayer.Event.EncounteredError -> {
                        currentPlayerState = "error"
                        hasVideo = false
                        runOnUiThread {
                            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                            updateMediaSessionState(PlaybackState.STATE_ERROR)
                            mediaSession?.isActive = false
                        }
                    }
                    MediaPlayer.Event.Vout -> {
                        hasVideo = event.voutCount > 0
                    }
                    MediaPlayer.Event.LengthChanged -> {
                        currentLengthMs = event.lengthChanged.coerceAtLeast(0L)
                    }
                }
            }
        }
    }

    private fun setupMediaSession() {
        val session = MediaSession(this, "VlcCarbonSession")
        session.setCallback(object : MediaSession.Callback() {
            override fun onPlay() {
                mediaPlayer?.play()
                updateMediaSessionState(PlaybackState.STATE_PLAYING)
            }

            override fun onPause() {
                mediaPlayer?.pause()
                updateMediaSessionState(PlaybackState.STATE_PAUSED)
            }

            override fun onStop() {
                mediaPlayer?.stop()
                updateMediaSessionState(PlaybackState.STATE_STOPPED)
                session.isActive = false
            }

            override fun onSkipToNext() {
                runOnUiThread {
                    webView.evaluateJavascript(
                        "window.onAndroidMediaAction && window.onAndroidMediaAction('next')",
                        null
                    )
                }
            }

            override fun onSkipToPrevious() {
                runOnUiThread {
                    webView.evaluateJavascript(
                        "window.onAndroidMediaAction && window.onAndroidMediaAction('prev')",
                        null
                    )
                }
            }

            override fun onFastForward() {
                mediaPlayer?.let { it.time = (it.time + 10_000L).coerceAtLeast(0L) }
            }

            override fun onRewind() {
                mediaPlayer?.let { it.time = (it.time - 10_000L).coerceAtLeast(0L) }
            }

            override fun onSeekTo(pos: Long) {
                mediaPlayer?.time = pos.coerceAtLeast(0L)
            }
        })
        mediaSession = session

        val noisyFilter = IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(noisyReceiver, noisyFilter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(noisyReceiver, noisyFilter)
        }
    }

    private fun updateMediaSessionState(state: Int) {
        val session = mediaSession ?: return
        val actions = PlaybackState.ACTION_PLAY or
            PlaybackState.ACTION_PAUSE or
            PlaybackState.ACTION_PLAY_PAUSE or
            PlaybackState.ACTION_STOP or
            PlaybackState.ACTION_SKIP_TO_NEXT or
            PlaybackState.ACTION_SKIP_TO_PREVIOUS or
            PlaybackState.ACTION_FAST_FORWARD or
            PlaybackState.ACTION_REWIND or
            PlaybackState.ACTION_SEEK_TO

        val pos = mediaPlayer?.time?.coerceAtLeast(0L) ?: 0L
        val speed = if (state == PlaybackState.STATE_PLAYING) (mediaPlayer?.rate ?: 1f) else 0f

        val pbState = PlaybackState.Builder()
            .setActions(actions)
            .setState(state, pos, speed)
            .build()

        session.setPlaybackState(pbState)
        if (state == PlaybackState.STATE_PLAYING || state == PlaybackState.STATE_PAUSED) {
            session.isActive = true
        }
    }

    private fun setupBackHandler() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript(
                    "(function(){ return window.onAndroidBack ? String(window.onAndroidBack()) : 'false'; })()"
                ) { result ->
                    if (result != "\"true\"" && result != "true") {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                        isEnabled = true
                    }
                }
            }
        })
    }

    private fun setSystemBarsVisible(visible: Boolean) {
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        if (visible) {
            controller.show(WindowInsetsCompat.Type.systemBars())
        } else {
            controller.systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        try {
            unregisterReceiver(noisyReceiver)
        } catch (_: Exception) {}
        mediaSession?.isActive = false
        mediaSession?.release()
        mediaSession = null

        mediaPlayer?.stop()
        mediaPlayer?.detachViews()
        mediaPlayer?.release()
        mediaPlayer = null

        libVlc?.release()
        libVlc = null
    }

    inner class AndroidVlcBridge {

        @JavascriptInterface
        fun open(target: String) {
            runOnUiThread {
                val vlc = libVlc ?: return@runOnUiThread
                val mp = mediaPlayer ?: return@runOnUiThread
                hasVideo = false
                currentLengthMs = 0L
                val media = if (target.startsWith("http://") || target.startsWith("https://") || target.startsWith("content://")) {
                    Media(vlc, Uri.parse(target))
                } else {
                    Media(vlc, target)
                }
                media.setHWDecoderEnabled(true, false)
                mp.media = media
                media.release()
                mp.play()
            }
        }

        @JavascriptInterface
        fun togglePause() {
            runOnUiThread {
                val mp = mediaPlayer ?: return@runOnUiThread
                if (mp.isPlaying) mp.pause() else mp.play()
            }
        }

        @JavascriptInterface
        fun play() {
            runOnUiThread { mediaPlayer?.play() }
        }

        @JavascriptInterface
        fun pause() {
            runOnUiThread { mediaPlayer?.pause() }
        }

        @JavascriptInterface
        fun stop() {
            runOnUiThread {
                mediaPlayer?.stop()
                hasVideo = false
                currentPlayerState = "stopped"
            }
        }

        @JavascriptInterface
        fun setPosition(pos: Float) {
            runOnUiThread {
                mediaPlayer?.position = pos.coerceIn(0f, 1f)
            }
        }

        @JavascriptInterface
        fun setTime(timeMs: Long) {
            runOnUiThread {
                mediaPlayer?.time = timeMs.coerceAtLeast(0L)
            }
        }

        @JavascriptInterface
        fun seekRelative(deltaMs: Long) {
            runOnUiThread {
                val mp = mediaPlayer ?: return@runOnUiThread
                val next = (mp.time + deltaMs).coerceAtLeast(0L)
                mp.time = next
            }
        }

        @JavascriptInterface
        fun setRate(rate: Float) {
            runOnUiThread {
                mediaPlayer?.rate = rate.coerceIn(0.25f, 4.0f)
            }
        }

        @JavascriptInterface
        fun setAudioTrack(id: Int) {
            runOnUiThread {
                mediaPlayer?.audioTrack = id
            }
        }

        @JavascriptInterface
        fun setSubTrack(id: Int) {
            runOnUiThread {
                mediaPlayer?.spuTrack = id
            }
        }

        @JavascriptInterface
        fun setMetadata(title: String, subtitle: String) {
            runOnUiThread {
                val meta = MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, subtitle)
                    .build()
                mediaSession?.setMetadata(meta)
                mediaSession?.isActive = true
            }
        }

        @JavascriptInterface
        fun setFullscreen(enabled: Boolean) {
            runOnUiThread {
                setSystemBarsVisible(!enabled)
            }
        }

        @JavascriptInterface
        fun setOrientation(mode: String) {
            runOnUiThread {
                requestedOrientation = when (mode.lowercase()) {
                    "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                    "portrait" -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                    else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                }
            }
        }

        @JavascriptInterface
        fun getStatus(): String {
            val mp = mediaPlayer
            val json = JSONObject()
            if (mp == null) {
                json.put("state", "idle")
                json.put("is_playing", false)
                json.put("has_video", false)
                json.put("time_ms", 0)
                json.put("length_ms", 0)
                json.put("position", 0.0)
                json.put("rate", 1.0)
                json.put("audio_track", -1)
                json.put("sub_track", -1)
                json.put("audio_tracks", JSONArray())
                json.put("sub_tracks", JSONArray())
                return json.toString()
            }

            val len = mp.length.coerceAtLeast(currentLengthMs).coerceAtLeast(0L)
            val time = mp.time.coerceAtLeast(0L)
            val pos = mp.position.coerceIn(0f, 1f)

            val audioArr = JSONArray()
            mp.audioTracks?.forEach { t ->
                audioArr.put(JSONObject().put("id", t.id).put("name", t.name ?: "Track ${t.id}"))
            }

            val subArr = JSONArray()
            mp.spuTracks?.forEach { t ->
                subArr.put(JSONObject().put("id", t.id).put("name", t.name ?: "Sub ${t.id}"))
            }

            json.put("state", currentPlayerState)
            json.put("is_playing", mp.isPlaying)
            json.put("has_video", hasVideo)
            json.put("time_ms", time)
            json.put("length_ms", len)
            json.put("position", pos.toDouble())
            json.put("rate", mp.rate.toDouble())
            json.put("audio_track", mp.audioTrack)
            json.put("sub_track", mp.spuTrack)
            json.put("audio_tracks", audioArr)
            json.put("sub_tracks", subArr)
            return json.toString()
        }

        @JavascriptInterface
        fun httpRequest(urlStr: String, method: String, authHeader: String, body: String?): String {
            val result = JSONObject()
            var conn: HttpURLConnection? = null
            return try {
                conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                    requestMethod = method.uppercase()
                    connectTimeout = 12_000
                    readTimeout = 20_000
                    setRequestProperty("Authorization", authHeader)
                    setRequestProperty("Content-Type", "application/json")
                    if (!body.isNullOrEmpty() && (requestMethod == "POST" || requestMethod == "PUT")) {
                        doOutput = true
                        outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                    }
                }
                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                result.put("status", code)
                result.put("body", text)
                result.toString()
            } catch (e: Exception) {
                result.put("status", 0)
                result.put("body", e.message ?: "Network error")
                result.toString()
            } finally {
                conn?.disconnect()
            }
        }

        @JavascriptInterface
        fun startDownload(urlStr: String, authHeader: String, fileName: String): Long {
            return try {
                val safeName = fileName.replace(Regex("[<>:\"/\\\\|?*\\x00-\\x1F]"), "_").trim().ifEmpty { "media.mkv" }
                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                val req = DownloadManager.Request(Uri.parse(urlStr)).apply {
                    setTitle(safeName)
                    setDescription("VLC Carbon Offline Download")
                    addRequestHeader("Authorization", authHeader)
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setAllowedOverMetered(true)
                    setAllowedOverRoaming(false)
                    setDestinationInExternalFilesDir(
                        this@MainActivity,
                        Environment.DIRECTORY_MOVIES,
                        "VLC Carbon/$safeName"
                    )
                }
                dm.enqueue(req)
            } catch (_: Exception) {
                -1L
            }
        }

        @JavascriptInterface
        fun getDownloadStatus(dlId: Long): String {
            val out = JSONObject()
            if (dlId < 0) {
                out.put("status", "error")
                out.put("error", "Invalid download ID")
                return out.toString()
            }
            val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            val query = DownloadManager.Query().setFilterById(dlId)
            dm.query(query)?.use { c ->
                if (!c.moveToFirst()) {
                    out.put("status", "cancelled")
                    return out.toString()
                }
                val statusInt = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                val downloaded = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
                val total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
                val localUri = c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI))
                val reason = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON))

                val statusStr = when (statusInt) {
                    DownloadManager.STATUS_SUCCESSFUL -> "completed"
                    DownloadManager.STATUS_FAILED -> "error"
                    DownloadManager.STATUS_PAUSED -> "paused"
                    DownloadManager.STATUS_PENDING,
                    DownloadManager.STATUS_RUNNING -> "downloading"
                    else -> "error"
                }

                out.put("status", statusStr)
                out.put("downloaded", downloaded.coerceAtLeast(0L))
                out.put("total", total.coerceAtLeast(0L))
                if (!localUri.isNullOrEmpty()) {
                    out.put("filePath", Uri.parse(localUri).path ?: localUri)
                }
                if (statusInt == DownloadManager.STATUS_FAILED) {
                    out.put("error", "Download failed (code $reason)")
                }
                return out.toString()
            }
            out.put("status", "error")
            out.put("error", "Download not found")
            return out.toString()
        }

        @JavascriptInterface
        fun cancelDownload(dlId: Long) {
            if (dlId < 0) return
            val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            dm.remove(dlId)
        }

        @JavascriptInterface
        fun deleteDownload(filePath: String): Boolean {
            return try {
                val f = File(filePath)
                if (f.exists()) f.delete() else true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun fileExists(filePath: String): Boolean {
            return try {
                File(filePath).exists()
            } catch (_: Exception) {
                false
            }
        }
    }
}
