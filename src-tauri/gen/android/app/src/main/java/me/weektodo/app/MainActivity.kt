package me.weektodo.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.media.AudioManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject

class MainActivity : TauriActivity() {
  private var webViewRef: WebView? = null
  private var speechRecognizer: SpeechRecognizer? = null
  private var pendingSpeechLang: String = ""
  private val mainHandler = Handler(Looper.getMainLooper())
  private val mutedStreamsForRestart = mutableListOf<Int>()
  private var unmuteRunnable: Runnable? = null

  private val audioPermissionLauncher =
    registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
      if (granted) {
        startSpeechRecognitionOnMain(pendingSpeechLang)
      } else {
        emitVoiceEvent("error", "not-allowed")
        emitVoiceEvent("end")
      }
    }
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)

    val isSystemDark =
      (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
        Configuration.UI_MODE_NIGHT_YES
    applySystemBarsTheme(isSystemDark)

    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val systemAndCutout = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
      view.setPadding(
        systemAndCutout.left,
        systemAndCutout.top,
        systemAndCutout.right,
        maxOf(systemAndCutout.bottom, ime.bottom)
      )
      insets
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webViewRef = webView
    webView.addJavascriptInterface(SystemBarsBridge(), "WeekToDoAndroid")
  }

  override fun onDestroy() {
    unmuteRestartStreams()
    speechRecognizer?.destroy()
    speechRecognizer = null
    webViewRef = null
    super.onDestroy()
  }

  private fun muteRestartStreams() {
    unmuteRunnable?.let { mainHandler.removeCallbacks(it) }
    val audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
    val streams =
      intArrayOf(
        AudioManager.STREAM_NOTIFICATION,
        AudioManager.STREAM_SYSTEM,
        AudioManager.STREAM_MUSIC
      )
    for (stream in streams) {
      if (!mutedStreamsForRestart.contains(stream) && !audioManager.isStreamMute(stream)) {
        try {
          audioManager.adjustStreamVolume(stream, AudioManager.ADJUST_MUTE, 0)
          mutedStreamsForRestart.add(stream)
        } catch (_: SecurityException) {
          // Ignore if Do Not Disturb restricts muting notification stream
        }
      }
    }
    val runnable = Runnable { unmuteRestartStreams() }
    unmuteRunnable = runnable
    mainHandler.postDelayed(runnable, 900L)
  }

  private fun unmuteRestartStreams() {
    unmuteRunnable?.let { mainHandler.removeCallbacks(it) }
    unmuteRunnable = null
    if (mutedStreamsForRestart.isEmpty()) return
    val audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    if (audioManager != null) {
      for (stream in mutedStreamsForRestart) {
        try {
          audioManager.adjustStreamVolume(stream, AudioManager.ADJUST_UNMUTE, 0)
        } catch (_: SecurityException) {
          // Ignore
        }
      }
    }
    mutedStreamsForRestart.clear()
  }

  private fun applySystemBarsTheme(isDark: Boolean) {
    val bgColor = if (isDark) 0xFF090B0E.toInt() else 0xFFFEFFFF.toInt()
    window.decorView.setBackgroundColor(bgColor)
    val controller = WindowInsetsControllerCompat(window, window.decorView)
    controller.isAppearanceLightStatusBars = !isDark
    controller.isAppearanceLightNavigationBars = !isDark
  }

  private fun emitVoiceEvent(type: String, payload: String? = null) {
    val webView = webViewRef ?: return
    val typeQuoted = JSONObject.quote(type)
    val payloadQuoted = if (payload != null) JSONObject.quote(payload) else "null"
    val js = "window.__weektodoAndroidVoice?.($typeQuoted, $payloadQuoted);"
    webView.post { webView.evaluateJavascript(js, null) }
  }

  private fun startSpeechRecognitionOnMain(lang: String, silent: Boolean = false) {
    pendingSpeechLang = lang
    val hasPermission =
      ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) ==
        PackageManager.PERMISSION_GRANTED
    if (!hasPermission) {
      unmuteRestartStreams()
      audioPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
      return
    }

    if (!SpeechRecognizer.isRecognitionAvailable(this)) {
      unmuteRestartStreams()
      emitVoiceEvent("error", "unavailable")
      emitVoiceEvent("end")
      return
    }

    if (silent) {
      muteRestartStreams()
    } else {
      unmuteRestartStreams()
    }

    speechRecognizer?.destroy()
    val recognizer = SpeechRecognizer.createSpeechRecognizer(this)
    speechRecognizer = recognizer

    recognizer.setRecognitionListener(
      object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) {
          if (mutedStreamsForRestart.isNotEmpty()) {
            unmuteRunnable?.let { mainHandler.removeCallbacks(it) }
            val runnable = Runnable { unmuteRestartStreams() }
            unmuteRunnable = runnable
            mainHandler.postDelayed(runnable, 150L)
          }
          emitVoiceEvent("start")
        }

        override fun onBeginningOfSpeech() {}
        override fun onRmsChanged(rmsdB: Float) {}
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() {
          muteRestartStreams()
        }

        override fun onError(error: Int) {
          val code =
            when (error) {
              SpeechRecognizer.ERROR_NO_MATCH,
              SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "no-speech"
              SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "not-allowed"
              SpeechRecognizer.ERROR_CLIENT -> "aborted"
              else -> "error"
            }
          emitVoiceEvent("error", code)
          emitVoiceEvent("end")
        }

        override fun onResults(results: Bundle?) {
          val text =
            results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""
          if (text.isNotBlank()) {
            emitVoiceEvent("final", text)
          }
          emitVoiceEvent("end")
        }

        override fun onPartialResults(partialResults: Bundle?) {
          val text =
            partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
              ?: ""
          if (text.isNotBlank()) {
            emitVoiceEvent("partial", text)
          }
        }

        override fun onEvent(eventType: Int, params: Bundle?) {}
      }
    )

    val intent =
      Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 5000L)
        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 5000L)
        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 10000L)
        if (lang.isNotBlank()) {
          putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
        }
      }
    recognizer.startListening(intent)
  }

  private inner class SystemBarsBridge {
    @JavascriptInterface
    fun setTheme(isDark: Boolean) {
      runOnUiThread { applySystemBarsTheme(isDark) }
    }

    @JavascriptInterface
    fun isVoiceAvailable(): Boolean = true

    @JavascriptInterface
    fun startVoiceInput(lang: String) {
      runOnUiThread { startSpeechRecognitionOnMain(lang, silent = false) }
    }

    @JavascriptInterface
    fun restartVoiceInput(lang: String) {
      runOnUiThread { startSpeechRecognitionOnMain(lang, silent = true) }
    }

    @JavascriptInterface
    fun stopVoiceInput(abort: Boolean) {
      runOnUiThread {
        unmuteRestartStreams()
        if (abort) {
          speechRecognizer?.cancel()
        } else {
          speechRecognizer?.stopListening()
        }
      }
    }
  }
}
