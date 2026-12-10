package com.rnappota

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.otakit.OtaBundleManager

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList = PackageList(this).packages,
      // Returns active OTA bundle path on disk, or null to fall back to the APK asset.
      jsBundleFilePath = OtaBundleManager.getActiveBundlePath(this),
    )
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
  }
}
