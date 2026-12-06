import Foundation

/**
 * OtaBundleManager (iOS)
 * ──────────────────────
 * Singleton that reads / writes OTA bundle paths from UserDefaults.
 * Called from AppDelegate.bundleURL() BEFORE any JS executes.
 */
@objc public class OtaBundleManager: NSObject {

    @objc public static let shared = OtaBundleManager()

    private let defaults = UserDefaults.standard

    private enum Key {
        static let active   = "ota_active_bundle_path"
        static let pending  = "ota_pending_bundle_path"
        static let previous = "ota_previous_bundle_path"
        static let crashCount = "ota_crash_count"
        static let minSequence = "ota_min_sequence"
    }

    // ─── Active bundle ────────────────────────────────────────────────────────

    /// The URL of the active OTA bundle, or nil to use the shipped main.jsbundle.
    @objc public var activeBundleURL: URL? {
        guard let path = defaults.string(forKey: Key.active) else { return nil }
        let url = URL(fileURLWithPath: path)
        guard FileManager.default.fileExists(atPath: path) else {
            clearActiveBundlePath()
            return nil
        }
        return url
    }

    @objc public var activeBundlePath: String? {
        return defaults.string(forKey: Key.active)
    }

    @objc public func setActiveBundlePath(_ path: String) {
        defaults.set(path, forKey: Key.active)
    }

    @objc public func clearActiveBundlePath() {
        defaults.removeObject(forKey: Key.active)
    }

    // ─── Pending bundle ───────────────────────────────────────────────────────

    @objc public var pendingBundlePath: String? {
        return defaults.string(forKey: Key.pending)
    }

    @objc public func setPendingBundlePath(_ path: String) {
        defaults.set(path, forKey: Key.pending)
    }

    @objc public func clearPendingBundlePath() {
        defaults.removeObject(forKey: Key.pending)
    }

    // ─── Previous bundle (rollback) ───────────────────────────────────────────

    @objc public var previousBundlePath: String? {
        return defaults.string(forKey: Key.previous)
    }

    @objc public func setPreviousBundlePath(_ path: String?) {
        if let p = path {
            defaults.set(p, forKey: Key.previous)
        } else {
            defaults.removeObject(forKey: Key.previous)
        }
    }

    // ─── Crash counter ────────────────────────────────────────────────────────

    @objc public var crashCount: Int {
        return defaults.integer(forKey: Key.crashCount)
    }

    @objc public func incrementCrashCount() {
        defaults.set(crashCount + 1, forKey: Key.crashCount)
    }

    @objc public func resetCrashCount() {
        defaults.set(0, forKey: Key.crashCount)
    }

    // ─── Anti-downgrade sequence floor ─────────────────────────────────────────

    /// Highest release sequence this install has staged (0 if none).
    @objc public var minSequence: Int64 {
        return (defaults.object(forKey: Key.minSequence) as? NSNumber)?.int64Value ?? 0
    }

    /// Raises the floor to `sequence`; never lowers it.
    @objc public func commitSequence(_ sequence: Int64) {
        objc_sync_enter(self); defer { objc_sync_exit(self) }
        if sequence > minSequence {
            defaults.set(NSNumber(value: sequence), forKey: Key.minSequence)
        }
    }

    // ─── Rollback ─────────────────────────────────────────────────────────────

    @objc public func rollback() {
        if let prev = previousBundlePath,
           FileManager.default.fileExists(atPath: prev) {
            setActiveBundlePath(prev)
        } else {
            clearActiveBundlePath()
        }
        clearPendingBundlePath()
        defaults.removeObject(forKey: Key.previous)
    }

    // ─── OTA files directory ──────────────────────────────────────────────────

    /// Returns (creating if needed) <Application Support>/ota/<label>/
    ///
    /// Application Support is not user-visible (unlike Documents), and the ota/
    /// folder is excluded from iCloud/Finder backups, so a bundle cannot be
    /// swapped by editing and restoring a backup.
    @objc public func getOrCreateOtaDir(label: String) throws -> URL {
        // The label comes from the server response and is used before the
        // signature is checked, so it must not be able to escape ota/.
        guard OtaSecurity.isValidName(label) else {
            throw OtaSecurity.Failure("Invalid release label")
        }
        let support = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                                  appropriateFor: nil, create: true)
        var otaRoot = support.appendingPathComponent("ota", isDirectory: true)
        try FileManager.default.createDirectory(at: otaRoot, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try otaRoot.setResourceValues(values)
        let dir = otaRoot.appendingPathComponent(label, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }
}
