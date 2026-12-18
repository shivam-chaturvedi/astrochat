package com.astrochat.kundli

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class PlayAiDeliveryPackage : BaseReactPackage() {

  override fun getModule(
    name: String,
    reactContext: ReactApplicationContext,
  ): NativeModule? {
    return when (name) {
      PlayAiDeliveryModule.NAME -> PlayAiDeliveryModule(reactContext)
      LocalNotificationsModule.NAME -> LocalNotificationsModule(reactContext)
      else -> null
    }
  }

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
    return ReactModuleInfoProvider {
      mapOf(
        PlayAiDeliveryModule.NAME to ReactModuleInfo(
          PlayAiDeliveryModule.NAME,
          PlayAiDeliveryModule.NAME,
          false,
          false,
          false,
          true,
        ),
        LocalNotificationsModule.NAME to ReactModuleInfo(
          LocalNotificationsModule.NAME,
          LocalNotificationsModule.NAME,
          false,
          false,
          false,
          false,
        ),
      )
    }
  }
}
