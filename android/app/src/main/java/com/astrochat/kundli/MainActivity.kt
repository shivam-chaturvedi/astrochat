package com.astrochat.kundli

import android.app.Activity
import android.os.Bundle
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.google.android.play.core.aipacks.AiPackManager

class MainActivity : ReactActivity() {

  private var aiPackConfirmationLauncher: ActivityResultLauncher<IntentSenderRequest>? = null
  private var pendingConfirmationCallback: ((Boolean) -> Unit)? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(null)
    aiPackConfirmationLauncher =
      registerForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { result ->
        val accepted = result.resultCode == Activity.RESULT_OK
        val cb = pendingConfirmationCallback
        pendingConfirmationCallback = null
        cb?.invoke(accepted)
      }
  }

  fun launchAiPackConfirmation(
    aiPackManager: AiPackManager,
    callback: (Boolean) -> Unit,
  ) {
    runOnUiThread {
      val launcher = aiPackConfirmationLauncher
      if (launcher == null) {
        callback(false)
        return@runOnUiThread
      }
      pendingConfirmationCallback?.invoke(false)
      pendingConfirmationCallback = callback
      val started = aiPackManager.showConfirmationDialog(launcher)
      if (!started) {
        pendingConfirmationCallback = null
        callback(false)
      }
    }
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "AstroChat"

  /**
   * Returns the instance of the [ReactActivityDelegate].
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
    DefaultReactActivityDelegate(this, mainComponentName)
}
