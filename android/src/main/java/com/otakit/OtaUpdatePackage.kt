package com.otakit

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

/**
 * OtaUpdatePackage
 * ────────────────
 * Autolinked TurboReactPackage registering OtaUpdateModule.
 */
class OtaUpdatePackage : BaseReactPackage() {

    override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? {
        return if (name == OtaUpdateModule.NAME) {
            OtaUpdateModule(reactContext)
        } else {
            null
        }
    }

    override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
        return ReactModuleInfoProvider {
            mapOf(
                OtaUpdateModule.NAME to ReactModuleInfo(
                    OtaUpdateModule.NAME,
                    OtaUpdateModule.NAME,
                    false, // canOverrideExistingModule
                    false, // needsEagerInit
                    false, // isCxxModule
                    true,  // isTurboModule
                ),
            )
        }
    }
}
