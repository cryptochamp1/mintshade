package app.mintshade.mobile

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager

// Android 9 and 10 cannot combine strong biometrics and DEVICE_CREDENTIAL
// in the same AndroidX BiometricPrompt. Use the system confirmation activity
// on those versions if a strong biometric could not verify the user.
class DeviceCredentialPackage : ReactPackage {
  override fun createNativeModules(ctx: ReactApplicationContext): List<NativeModule> =
    listOf(DeviceCredential(ctx))

  override fun createViewManagers(ctx: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

private class DeviceCredential(private val ctx: ReactApplicationContext) :
  ReactContextBaseJavaModule(ctx) {
  private val request = 16831
  private var pending: Promise? = null
  private val listener = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, code: Int, result: Int, data: Intent?) {
      if (code != request) return
      val promise = pending ?: return
      pending = null
      promise.resolve(result == Activity.RESULT_OK)
    }
  }

  init { ctx.addActivityEventListener(listener) }

  override fun getName() = "MintshadeCredential"

  @Suppress("DEPRECATION")
  @ReactMethod
  fun confirm(reply: Promise) {
    ctx.runOnUiQueueThread {
      val screen = ctx.currentActivity
      val manager = ctx.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
      if (screen == null || pending != null || Build.VERSION.SDK_INT !in 28..29 || !manager.isDeviceSecure) {
        reply.resolve(false)
        return@runOnUiQueueThread
      }
      val intent = manager.createConfirmDeviceCredentialIntent("Unlock Mintshade", null)
      if (intent == null) {
        reply.resolve(false)
        return@runOnUiQueueThread
      }
      pending = reply
      try {
        screen.startActivityForResult(intent, request)
      } catch (_: RuntimeException) {
        pending = null
        reply.resolve(false)
      }
    }
  }

  override fun invalidate() {
    ctx.removeActivityEventListener(listener)
    pending?.resolve(false)
    pending = null
    super.invalidate()
  }
}
