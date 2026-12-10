package com.otakit

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import java.io.File

/**
 * OtaBundleManager
 * ────────────────
 * Singleton that reads / writes OTA bundle paths from SharedPreferences.
 * Called from MainApplication BEFORE the React runtime starts, so it must
 * be pure Kotlin — no RN dependencies.
 *
 * Keys:
 *   ota_active_bundle_path    — absolute path of the currently active OTA bundle (or null)
 *   ota_pending_bundle_path   — absolute path of a downloaded-but-not-yet-active bundle
 *   ota_previous_bundle_path  — absolute path of the bundle before the current one (rollback)
 *   ota_crash_count           — number of consecutive cold-start crashes
 *   ota_min_sequence          — highest release sequence ever staged; releases
 *                               at or below it are refused (anti-downgrade)
 */
object OtaBundleManager {

    private const val TAG = "OTA"
    private const val PREFS_NAME = "ota_prefs"
    private const val KEY_ACTIVE = "ota_active_bundle_path"
    private const val KEY_PENDING = "ota_pending_bundle_path"
    private const val KEY_PREVIOUS = "ota_previous_bundle_path"
    private const val KEY_CRASH_COUNT = "ota_crash_count"
    private const val KEY_MIN_SEQUENCE = "ota_min_sequence"

    /** Allowed release label / channel syntax (matches cli/src/signing.ts). */
    val LABEL_REGEX = Regex("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")

    @Volatile
    private var prefs: SharedPreferences? = null

    @JvmStatic
    fun init(context: Context) {
        ensureInit(context)
    }

    @JvmStatic
    fun ensureInit(context: Context) {
        if (prefs == null) {
            synchronized(this) {
                if (prefs == null) {
                    prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                }
            }
        }
    }

    private fun requirePrefs(): SharedPreferences {
        return prefs ?: throw IllegalStateException(
            "OtaBundleManager not initialized. Call OtaBundleManager.getActiveBundlePath(this) or OtaBundleManager.init(this) in MainApplication."
        )
    }

    // ─── Active bundle ────────────────────────────────────────────────────────

    /**
     * Convenience entry point for MainApplication: lazily initializes SharedPreferences
     * and returns the filesystem path of the active OTA bundle, or null for the APK asset.
     */
    @JvmStatic
    fun getActiveBundlePath(context: Context): String? {
        ensureInit(context)
        return getActiveBundlePath()
    }

    /**
     * Returns the filesystem path of the active OTA bundle, or null if the
     * app should load the bundled APK asset (default behaviour).
     * Also validates the file exists; clears the path and returns null if not.
     */
    @JvmStatic
    fun getActiveBundlePath(): String? {
        val path = requirePrefs().getString(KEY_ACTIVE, null) ?: run {
            Log.d(TAG, "No active OTA bundle — loading from APK asset.")
            return null
        }
        if (!File(path).exists()) {
            Log.w(TAG, "Active bundle path set but file missing: $path — clearing, falling back to APK asset.")
            clearActiveBundlePath()
            return null
        }
        Log.d(TAG, "Active OTA bundle: $path")
        return path
    }

    fun setActiveBundlePath(path: String) {
        requirePrefs().edit().putString(KEY_ACTIVE, path).apply()
    }

    fun clearActiveBundlePath() {
        requirePrefs().edit().remove(KEY_ACTIVE).apply()
    }

    // ─── Pending bundle ───────────────────────────────────────────────────────

    fun getPendingBundlePath(): String? = requirePrefs().getString(KEY_PENDING, null)

    fun setPendingBundlePath(path: String) {
        requirePrefs().edit().putString(KEY_PENDING, path).apply()
    }

    fun clearPendingBundlePath() {
        requirePrefs().edit().remove(KEY_PENDING).apply()
    }

    // ─── Previous bundle (rollback target) ────────────────────────────────────

    fun getPreviousBundlePath(): String? = requirePrefs().getString(KEY_PREVIOUS, null)

    fun setPreviousBundlePath(path: String?) {
        if (path == null) {
            requirePrefs().edit().remove(KEY_PREVIOUS).apply()
        } else {
            requirePrefs().edit().putString(KEY_PREVIOUS, path).apply()
        }
    }

    // ─── Crash counter ────────────────────────────────────────────────────────

    fun getCrashCount(): Int = requirePrefs().getInt(KEY_CRASH_COUNT, 0)

    fun incrementCrashCount() {
        val count = getCrashCount()
        val next = count + 1
        requirePrefs().edit().putInt(KEY_CRASH_COUNT, next).apply()
        Log.d(TAG, "Crash count incremented: $count → $next")
    }

    fun resetCrashCount() {
        requirePrefs().edit().putInt(KEY_CRASH_COUNT, 0).apply()
    }

    // ─── Anti-downgrade sequence floor ─────────────────────────────────────────

    /** Highest release sequence this install has staged (0 if none). */
    fun getMinSequence(): Long = requirePrefs().getLong(KEY_MIN_SEQUENCE, 0L)

    /** Raises the floor to [sequence]; never lowers it. */
    @Synchronized
    fun commitSequence(sequence: Long) {
        if (sequence > getMinSequence()) {
            requirePrefs().edit().putLong(KEY_MIN_SEQUENCE, sequence).commit()
        }
    }

    // ─── Rollback ─────────────────────────────────────────────────────────────

    /**
     * Atomically rolls back: sets active to previous, clears pending.
     * Called from the crash guard path when JS keeps crashing.
     */
    fun rollback() {
        val previous = getPreviousBundlePath()
        if (previous != null && File(previous).exists()) {
            Log.d(TAG, "Rollback — restoring previous bundle: $previous")
            setActiveBundlePath(previous)
        } else {
            Log.w(TAG, "Rollback — no valid previous bundle found, falling back to APK asset.")
            clearActiveBundlePath()
        }
        clearPendingBundlePath()
        requirePrefs().edit().remove(KEY_PREVIOUS).apply()
    }

    // ─── OTA files directory ──────────────────────────────────────────────────

    /**
     * Returns (creating if needed) /data/data/<pkg>/files/ota/<label>/
     */
    fun getOrCreateOtaDir(filesDir: File, label: String): File {
        require(LABEL_REGEX.matches(label)) { "Invalid release label" }
        val dir = File(filesDir, "ota/$label")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }
}
