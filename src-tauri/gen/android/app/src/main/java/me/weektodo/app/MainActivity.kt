package me.weektodo.app

import android.content.res.Configuration
import android.os.Bundle
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

class MainActivity : TauriActivity() {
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
    webView.addJavascriptInterface(SystemBarsBridge(), "WeekToDoAndroid")
  }

  private fun applySystemBarsTheme(isDark: Boolean) {
    val bgColor = if (isDark) 0xFF090B0E.toInt() else 0xFFFBFCFD.toInt()
    window.decorView.setBackgroundColor(bgColor)
    val controller = WindowInsetsControllerCompat(window, window.decorView)
    controller.isAppearanceLightStatusBars = !isDark
    controller.isAppearanceLightNavigationBars = !isDark
  }

  private inner class SystemBarsBridge {
    @JavascriptInterface
    fun setTheme(isDark: Boolean) {
      runOnUiThread { applySystemBarsTheme(isDark) }
    }
  }
}
