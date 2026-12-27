package com.vlccarbon.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.Icon
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.util.Rational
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
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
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
import java.net.SocketTimeoutException
import java.net.URL
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.ceil

class MainActivity : AppCompatActivity() {

    private lateinit var rootView: FrameLayout
    private lateinit var videoLayout: VLCVideoLayout
    private lateinit var webView: WebView
    private var libVlc: LibVLC? = null
    private var mediaPlayer: MediaPlayer? = null
    private var mediaSession: MediaSession? = null
    private val httpExecutor: ExecutorService = Executors.newCachedThreadPool()

    @Volatile private var currentPlayerState: String = "idle"
    @Volatile private var hasVideo: Boolean = false
    @Volatile private var currentLengthMs: Long = 0L
    @Volatile private var currentTitle: String = "VLC Carbon"
    @Volatile private var currentSubtitle: String = ""

    private var safeTopDp: Int = 0
    private var safeBottomDp: Int = 0
    private var safeLeftDp: Int = 0
    private var safeRightDp: Int = 0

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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                ActivityCompat.requestPermissions(
                    this,
                    arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                    1001
                )
            }
        }

        rootView = FrameLayout(this).apply {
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
            overScrollMode = View.OVER_SCROLL_NEVER
            webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    applySafeAreaCss()
                }
            }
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

        rootView.addView(videoLayout)
        rootView.addView(webView)
        setContentView(rootView)

        ViewCompat.setOnApplyWindowInsetsListener(rootView) { _, insets ->
            val cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            val density = resources.displayMetrics.density
            safeTopDp = ceil(cutout.top / density).toInt()
            safeBottomDp = ceil(cutout.bottom / density).toInt()
            safeLeftDp = ceil(cutout.left / density).toInt()
            safeRightDp = ceil(cutout.right / density).toInt()
            applySafeAreaCss()
            insets
        }
        ViewCompat.requestApplyInsets(rootView)

        applyImmersiveFullscreen()
        initVlc()
        setupMediaSession()
        setupServiceActions()
        setupBackHandler()

        webView.loadUrl("file:///android_asset/index.html")
    }

    private fun isTvDevice(): Boolean {
        return packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
    }

    private fun applyImmersiveFullscreen() {
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
    }

    private fun applySafeAreaCss() {
        val js = """
            (function(){
              var s = document.documentElement.style;
              s.setProperty('--safe-top', '${safeTopDp}px');
              s.setProperty('--safe-bottom', '${safeBottomDp}px');
              s.setProperty('--safe-left', '${safeLeftDp}px');
              s.setProperty('--safe-right', '${safeRightDp}px');
            })();
        """.trimIndent()
        webView.post { webView.evaluateJavascript(js, null) }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            applyImmersiveFullscreen()
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applyImmersiveFullscreen()
        ViewCompat.requestApplyInsets(rootView)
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
            attachViews(videoLayout, null, true, true)
            videoScale = MediaPlayer.ScaleType.SURFACE_BEST_FIT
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
                            MediaPlaybackService.startOrUpdate(
                                this@MainActivity,
                                currentTitle,
                                currentSubtitle,
                                true,
                                mediaSession?.sessionToken
                            )
                            updatePipParams()
                        }
                    }
                    MediaPlayer.Event.Paused -> {
                        currentPlayerState = "paused"
                        runOnUiThread {
                            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                            updateMediaSessionState(PlaybackState.STATE_PAUSED)
                            MediaPlaybackService.startOrUpdate(
                                this@MainActivity,
                                currentTitle,
                                currentSubtitle,
                                false,
                                mediaSession?.sessionToken
                            )
                            updatePipParams()
                        }
                    }
                    MediaPlayer.Event.Stopped -> {
                        currentPlayerState = "stopped"
                        hasVideo = false
                        runOnUiThread {
                            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                            updateMediaSessionState(PlaybackState.STATE_STOPPED)
                            mediaSession?.isActive = false
                            MediaPlaybackService.stop(this@MainActivity)
                            updatePipParams()
                        }
                    }
                    MediaPlayer.Event.EndReached -> {
                        currentPlayerState = "ended"
                        hasVideo = false
                        runOnUiThread {
                            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                            updateMediaSessionState(PlaybackState.STATE_STOPPED)
                            mediaSession?.isActive = false
                            MediaPlaybackService.stop(this@MainActivity)
                            updatePipParams()
                            webView.evaluateJavascript(
                                "window.onAndroidPlaybackEnded && window.onAndroidPlaybackEnded()",
                                null
                            )
                        }
                    }
                    MediaPlayer.Event.EncounteredError -> {
                        currentPlayerState = "error"
                        hasVideo = false
                        runOnUiThread {
                            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                            updateMediaSessionState(PlaybackState.STATE_ERROR)
                            mediaSession?.isActive = false
                            MediaPlaybackService.stop(this@MainActivity)
                            updatePipParams()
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

    private fun setupServiceActions() {
        MediaPlaybackService.onAction = { action ->
            runOnUiThread {
                when (action) {
                    MediaPlaybackService.ACTION_PLAY_PAUSE -> {
                        val mp = mediaPlayer
                        if (mp != null) {
                            if (mp.isPlaying) mp.pause() else mp.play()
                        }
                    }
                    MediaPlaybackService.ACTION_NEXT -> {
                        webView.evaluateJavascript(
                            "window.onAndroidMediaAction && window.onAndroidMediaAction('next')",
                            null
                        )
                    }
                    MediaPlaybackService.ACTION_PREV -> {
                        webView.evaluateJavascript(
                            "window.onAndroidMediaAction && window.onAndroidMediaAction('prev')",
                            null
                        )
                    }
                    MediaPlaybackService.ACTION_STOP -> {
                        mediaPlayer?.stop()
                    }
                }
            }
        }
    }

    private fun buildPipParams(): PictureInPictureParams? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return null
        val isPlaying = mediaPlayer?.isPlaying == true

        fun pi(action: String, code: Int): PendingIntent {
            val intent = Intent(this, MediaPlaybackService::class.java).setAction(action)
            return PendingIntent.getService(
                this,
                code,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        val actions = listOf(
            RemoteAction(
                Icon.createWithResource(this, android.R.drawable.ic_media_previous),
                "Previous",
                "Previous",
                pi(MediaPlaybackService.ACTION_PREV, 11)
            ),
            RemoteAction(
                Icon.createWithResource(
                    this,
                    if (isPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
                ),
                if (isPlaying) "Pause" else "Play",
                if (isPlaying) "Pause" else "Play",
                pi(MediaPlaybackService.ACTION_PLAY_PAUSE, 12)
            ),
            RemoteAction(
                Icon.createWithResource(this, android.R.drawable.ic_media_next),
                "Next",
                "Next",
                pi(MediaPlaybackService.ACTION_NEXT, 13)
            )
        )

        val builder = PictureInPictureParams.Builder()
            .setAspectRatio(Rational(16, 9))
            .setActions(actions)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setAutoEnterEnabled(isPlaying)
        }
        return builder.build()
    }

    private fun updatePipParams() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        try {
            buildPipParams()?.let { setPictureInPictureParams(it) }
        } catch (_: Exception) {}
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (Build.VERSION.SDK_INT in Build.VERSION_CODES.O until Build.VERSION_CODES.S) {
            if (mediaPlayer?.isPlaying == true) {
                try {
                    buildPipParams()?.let { enterPictureInPictureMode(it) }
                } catch (_: Exception) {}
            }
        }
    }

    override fun onPictureInPictureModeChanged(
        isInPictureInPictureMode: Boolean,
        newConfig: Configuration
    ) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        webView.visibility = if (isInPictureInPictureMode) View.GONE else View.VISIBLE
        if (!isInPictureInPictureMode) {
            applyImmersiveFullscreen()
            ViewCompat.requestApplyInsets(rootView)
        }
    }

    override fun onResume() {
        super.onResume()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N || !isInPictureInPictureMode) {
            webView.visibility = View.VISIBLE
            applyImmersiveFullscreen()
            ViewCompat.requestApplyInsets(rootView)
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

    private fun performHttpRequest(urlStr: String, method: String, authHeader: String, body: String?): String {
        val result = JSONObject()
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = method.uppercase()
                connectTimeout = 5_000
                readTimeout = 10_000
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
        } catch (_: SocketTimeoutException) {
            result.put("status", 0)
            result.put("error", "Connection timed out — check server & Wi-Fi")
            result.toString()
        } catch (e: Exception) {
            result.put("status", 0)
            result.put("error", e.message ?: "Network error")
            result.toString()
        } finally {
            conn?.disconnect()
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        httpExecutor.shutdownNow()
        MediaPlaybackService.onAction = null
        MediaPlaybackService.stop(this)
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
            openAt(target, 0L)
        }

        @JavascriptInterface
        fun openAt(target: String, startTimeMs: Long) {
            runOnUiThread {
                val vlc = libVlc ?: return@runOnUiThread
                val mp = mediaPlayer ?: return@runOnUiThread
                if (!mp.vlcVout.areViewsAttached()) {
                    mp.attachViews(videoLayout, null, true, true)
                }
                hasVideo = false
                currentLengthMs = 0L
                val media = if (target.startsWith("http://") || target.startsWith("https://") || target.startsWith("content://")) {
                    Media(vlc, Uri.parse(target))
                } else {
                    Media(vlc, target)
                }
                media.setHWDecoderEnabled(true, false)
                if (startTimeMs > 1000L) {
                    val sec = startTimeMs / 1000L
                    media.addOption(":start-time=$sec")
                }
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
        fun enterPip() {
            runOnUiThread {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    try {
                        buildPipParams()?.let { enterPictureInPictureMode(it) }
                    } catch (_: Exception) {}
                }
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
                currentTitle = title.ifBlank { "VLC Carbon" }
                currentSubtitle = subtitle
                val meta = MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, currentSubtitle)
                    .build()
                mediaSession?.setMetadata(meta)
                mediaSession?.isActive = true
                if (mediaPlayer?.isPlaying == true) {
                    MediaPlaybackService.startOrUpdate(
                        this@MainActivity,
                        currentTitle,
                        currentSubtitle,
                        true,
                        mediaSession?.sessionToken
                    )
                }
            }
        }

        @JavascriptInterface
        fun setFullscreen(enabled: Boolean) {
            runOnUiThread {
                applyImmersiveFullscreen()
            }
        }

        @JavascriptInterface
        fun setOrientation(mode: String) {
            runOnUiThread {
                if (isTvDevice()) return@runOnUiThread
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
                json.put("is_seekable", false)
                json.put("has_video", false)
                json.put("time_ms", 0)
                json.put("length_ms", 0)
                json.put("position", 0.0)
                json.put("rate", 1.0)
                json.put("audio_track", -1)
                json.put("sub_track", -1)
                json.put("audio_tracks", JSONArray())
                json.put("sub_tracks", JSONArray())
                json.put("chapters", JSONArray())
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

            val chaptersArr = JSONArray()
            try {
                mp.getChapters(-1)?.forEach { ch ->
                    chaptersArr.put(
                        JSONObject()
                            .put("name", ch.name ?: "")
                            .put("time_offset_ms", ch.timeOffset.coerceAtLeast(0L))
                            .put("duration_ms", ch.duration.coerceAtLeast(0L))
                    )
                }
            } catch (_: Throwable) {}

            json.put("state", currentPlayerState)
            json.put("is_playing", mp.isPlaying)
            json.put("is_seekable", mp.isSeekable)
            json.put("has_video", hasVideo)
            json.put("time_ms", time)
            json.put("length_ms", len)
            json.put("position", pos.toDouble())
            json.put("rate", mp.rate.toDouble())
            json.put("audio_track", mp.audioTrack)
            json.put("sub_track", mp.spuTrack)
            json.put("audio_tracks", audioArr)
            json.put("sub_tracks", subArr)
            json.put("chapters", chaptersArr)
            return json.toString()
        }

        @JavascriptInterface
        fun httpRequest(urlStr: String, method: String, authHeader: String, body: String?): String {
            return performHttpRequest(urlStr, method, authHeader, body)
        }

        @JavascriptInterface
        fun httpRequestAsync(reqId: Int, urlStr: String, method: String, authHeader: String, body: String?) {
            httpExecutor.execute {
                val res = performHttpRequest(urlStr, method, authHeader, body)
                val quoted = JSONObject.quote(res)
                    .replace("\u2028", "\\u2028")
                    .replace("\u2029", "\\u2029")
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        webView.evaluateJavascript(
                            "window.__onNativeHttp && window.__onNativeHttp($reqId, $quoted)",
                            null
                        )
                    }
                }
            }
        }

        @JavascriptInterface
        fun startDownload(urlStr: String, authHeader: String, fileName: String, title: String): String {
            val out = JSONObject()
            return try {
                val safeName = fileName.replace(Regex("[<>:\"/\\\\|?*\\x00-\\x1F]"), "_").trim().ifEmpty { "media.mkv" }
                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                val req = DownloadManager.Request(Uri.parse(urlStr)).apply {
                    setTitle(title.ifBlank { safeName })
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
                out.put("downloadId", dm.enqueue(req))
                out.toString()
            } catch (e: Exception) {
                out.put("error", e.message ?: "Could not start download")
                out.toString()
            }
        }

        @JavascriptInterface
        fun getDownloadStatus(dlId: Long): String {
            val out = JSONObject()
            if (dlId < 0) {
                out.put("status", "missing")
                return out.toString()
            }
            val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            val query = DownloadManager.Query().setFilterById(dlId)
            dm.query(query)?.use { c ->
                if (!c.moveToFirst()) {
                    out.put("status", "missing")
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
                    DownloadManager.STATUS_PENDING -> "pending"
                    DownloadManager.STATUS_RUNNING -> "downloading"
                    else -> "error"
                }

                out.put("status", statusStr)
                out.put("downloaded", downloaded.coerceAtLeast(0L))
                out.put("total", total.coerceAtLeast(0L))
                out.put("reason", reason)
                if (!localUri.isNullOrEmpty()) {
                    out.put("file_path", Uri.parse(localUri).path ?: localUri)
                }
                return out.toString()
            }
            out.put("status", "missing")
            return out.toString()
        }

        @JavascriptInterface
        fun cancelDownload(dlId: Long) {
            if (dlId < 0) return
            val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            dm.remove(dlId)
        }

        @JavascriptInterface
        fun deleteDownload(dlId: Long, filePath: String): Boolean {
            return try {
                if (dlId >= 0) {
                    val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                    dm.remove(dlId)
                }
                if (filePath.isNotEmpty()) {
                    val f = File(filePath)
                    if (f.exists()) f.delete()
                }
                true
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