package com.otakit

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.util.Base64
import android.util.Log
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.zip.ZipInputStream

/**
 * OtaUpdateModule
 * ───────────────
 * New Architecture TurboModule exposing OTA operations to the JS layer.
 */
class OtaUpdateModule(reactContext: ReactApplicationContext) :
    NativeOtaUpdateModuleSpec(reactContext) {

    init {
        OtaBundleManager.ensureInit(reactContext.applicationContext)
    }

    override fun getName(): String = NAME

    // ─── Bundle path accessors ────────────────────────────────────────────────

    override fun getPendingBundlePath(promise: Promise) {
        promise.resolve(OtaBundleManager.getPendingBundlePath())
    }

    override fun setPendingBundle(path: String, promise: Promise) {
        OtaBundleManager.setPendingBundlePath(path)
        promise.resolve(null)
    }

    override fun clearPendingBundle(promise: Promise) {
        OtaBundleManager.clearPendingBundlePath()
        promise.resolve(null)
    }

    override fun getActiveBundlePath(promise: Promise) {
        promise.resolve(OtaBundleManager.getActiveBundlePath())
    }

    override fun setActiveBundlePath(path: String, promise: Promise) {
        OtaBundleManager.setActiveBundlePath(path)
        promise.resolve(null)
    }

    override fun clearActiveBundlePath(promise: Promise) {
        OtaBundleManager.clearActiveBundlePath()
        promise.resolve(null)
    }

    override fun setPreviousBundlePath(path: String?, promise: Promise) {
        OtaBundleManager.setPreviousBundlePath(path)
        promise.resolve(null)
    }

    override fun getPreviousBundlePath(promise: Promise) {
        promise.resolve(OtaBundleManager.getPreviousBundlePath())
    }

    // ─── Crash counter ────────────────────────────────────────────────────────

    override fun incrementCrashCount(promise: Promise) {
        OtaBundleManager.incrementCrashCount()
        promise.resolve(null)
    }

    override fun getCrashCount(promise: Promise) {
        promise.resolve(OtaBundleManager.getCrashCount())
    }

    override fun resetCrashCount(promise: Promise) {
        OtaBundleManager.resetCrashCount()
        promise.resolve(null)
    }

    // ─── App restart ──────────────────────────────────────────────────────────

    /**
     * Schedules a 300ms-delayed re-launch of the app via AlarmManager,
     * then kills the current process. This forces a cold start so the
     * new bundle path is picked up by MainApplication.
     */
    override fun restartApp(promise: Promise) {
        try {
            Log.d(TAG, "Restarting app to load new bundle.")
            val ctx = reactApplicationContext.applicationContext
            val launchIntent = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
                ?: throw IllegalStateException("No launch intent found for ${ctx.packageName}")
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)

            val pendingIntent = PendingIntent.getActivity(
                ctx,
                0,
                launchIntent,
                PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE,
            )
            val alarmManager = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            alarmManager.set(
                AlarmManager.RTC,
                System.currentTimeMillis() + 300,
                pendingIntent,
            )
            promise.resolve(null)
            android.os.Process.killProcess(android.os.Process.myPid())
        } catch (e: Exception) {
            promise.reject("RESTART_ERROR", e.message, e)
        }
    }

    // ─── File utilities ───────────────────────────────────────────────────────

    override fun getOrCreateOtaDir(label: String, promise: Promise) {
        try {
            val dir = OtaBundleManager.getOrCreateOtaDir(reactApplicationContext.filesDir, label)
            promise.resolve(dir.absolutePath)
        } catch (e: Exception) {
            promise.reject("DIR_ERROR", e.message, e)
        }
    }

    override fun writeBase64File(path: String, base64Data: String, promise: Promise) {
        Thread {
            try {
                val bytes = Base64.decode(base64Data, Base64.DEFAULT)
                val file = File(path)
                file.parentFile?.mkdirs()
                FileOutputStream(file).use { it.write(bytes) }
                Log.d(TAG, "writeBase64File — wrote ${bytes.size} bytes to $path")
                promise.resolve(null)
            } catch (e: Exception) {
                Log.e(TAG, "writeBase64File error: ${e.message}")
                promise.reject("WRITE_ERROR", e.message, e)
            }
        }.start()
    }

    override fun sha256File(path: String, promise: Promise) {
        Thread {
            try {
                Log.d(TAG, "sha256File — hashing: $path")
                val digest = MessageDigest.getInstance("SHA-256")
                FileInputStream(path).use { fis ->
                    val buffer = ByteArray(8192)
                    var bytes = fis.read(buffer)
                    while (bytes != -1) {
                        digest.update(buffer, 0, bytes)
                        bytes = fis.read(buffer)
                    }
                }
                val hex = digest.digest().joinToString("") { "%02x".format(it) }
                Log.d(TAG, "sha256File — result: $hex")
                promise.resolve(hex)
            } catch (e: Exception) {
                Log.e(TAG, "sha256File error: ${e.message}")
                promise.reject("HASH_ERROR", e.message, e)
            }
        }.start()
    }

    /**
     * Verifies a downloaded release ZIP against the release signing public key
     * compiled into the host app (`R.string.ota_public_key`, base64 SPKI DER, P-256).
     * Resolves with the hex hash on success; rejects otherwise (fail closed).
     */
    override fun verifyRelease(
        zipPath: String,
        label: String,
        channel: String,
        sequence: Double,
        appVersionRange: String,
        signature: String?,
        promise: Promise,
    ) {
        Thread {
            try {
                val keyB64 = readHostPublicKey()
                if (keyB64.isEmpty()) {
                    throw SecurityException("No OTA public key configured (ota_public_key); refusing update")
                }
                if (signature.isNullOrEmpty()) {
                    throw SecurityException("Release is not signed; refusing update")
                }
                if (!OtaBundleManager.LABEL_REGEX.matches(label) || !OtaBundleManager.LABEL_REGEX.matches(channel)) {
                    throw SecurityException("Invalid label or channel")
                }
                if (!RANGE_REGEX.matches(appVersionRange)) {
                    throw SecurityException("Invalid appVersion range")
                }
                val seq = toSequence(sequence)
                val floor = OtaBundleManager.getMinSequence()
                if (seq <= floor) {
                    throw SecurityException("Release sequence $seq is not newer than installed $floor; refusing downgrade")
                }

                val digest = MessageDigest.getInstance("SHA-256")
                FileInputStream(zipPath).use { fis ->
                    val buffer = ByteArray(8192)
                    var n = fis.read(buffer)
                    while (n != -1) {
                        digest.update(buffer, 0, n)
                        n = fis.read(buffer)
                    }
                }
                val hex = digest.digest().joinToString("") { "%02x".format(it) }
                val message = "rn-ota-v2\n$label\nandroid\n$channel\n$seq\n$appVersionRange\n$hex"
                    .toByteArray(Charsets.UTF_8)

                val publicKey = KeyFactory.getInstance("EC")
                    .generatePublic(X509EncodedKeySpec(Base64.decode(keyB64, Base64.DEFAULT)))
                val verifier = Signature.getInstance("SHA256withECDSA")
                verifier.initVerify(publicKey)
                verifier.update(message)
                if (!verifier.verify(Base64.decode(signature, Base64.DEFAULT))) {
                    throw SecurityException("Release signature is invalid")
                }
                Log.d(TAG, "verifyRelease — signature OK for $label")
                promise.resolve(hex)
            } catch (e: Exception) {
                Log.e(TAG, "verifyRelease failed: ${e.message}")
                promise.reject("SIGNATURE_ERROR", e.message, e)
            }
        }.start()
    }

    override fun commitSequence(sequence: Double, promise: Promise) {
        try {
            OtaBundleManager.commitSequence(toSequence(sequence))
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("SEQUENCE_ERROR", e.message, e)
        }
    }

    override fun unzipFile(zipPath: String, destDir: String, promise: Promise) {
        Thread {
            try {
                Log.d(TAG, "unzipFile — extracting $zipPath → $destDir")
                val dest = File(destDir)
                dest.mkdirs()
                val destCanonical = dest.canonicalPath
                var count = 0

                ZipInputStream(FileInputStream(zipPath)).use { zis ->
                    var entry = zis.nextEntry
                    while (entry != null) {
                        val outFile = File(dest, entry.name)
                        if (!outFile.canonicalPath.startsWith(destCanonical + File.separator)) {
                            throw SecurityException("Zip slip detected: ${entry.name}")
                        }
                        if (entry.isDirectory) {
                            outFile.mkdirs()
                        } else {
                            outFile.parentFile?.mkdirs()
                            FileOutputStream(outFile).use { out ->
                                val buffer = ByteArray(8192)
                                var len = zis.read(buffer)
                                while (len != -1) {
                                    out.write(buffer, 0, len)
                                    len = zis.read(buffer)
                                }
                            }
                            count++
                        }
                        zis.closeEntry()
                        entry = zis.nextEntry
                    }
                }
                Log.d(TAG, "unzipFile — extracted $count files to $destDir")
                promise.resolve(null)
            } catch (e: Exception) {
                Log.e(TAG, "unzipFile error: ${e.message}")
                promise.reject("UNZIP_ERROR", e.message, e)
            }
        }.start()
    }

    private fun readHostPublicKey(): String {
        val resId = reactApplicationContext.resources.getIdentifier(
            "ota_public_key",
            "string",
            reactApplicationContext.packageName,
        )
        if (resId == 0) return ""
        return reactApplicationContext.getString(resId).trim()
    }

    private fun toSequence(value: Double): Long {
        if (value.isNaN() || value < 1.0 || value > MAX_SAFE_INTEGER || value != Math.floor(value)) {
            throw SecurityException("Invalid release sequence")
        }
        return value.toLong()
    }

    companion object {
        const val NAME = "OtaUpdateModule"
        private const val TAG = "OTA"
        private const val MAX_SAFE_INTEGER = 9007199254740991.0
        private val RANGE_REGEX = Regex("^[*<>=0-9. ]{1,100}$")
    }
}
