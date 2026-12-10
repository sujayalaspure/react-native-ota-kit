import Foundation
import CryptoKit

/**
 * OtaUpdateModuleImpl (iOS)
 * ─────────────────────────
 * Pure-Swift implementation invoked by the Objective-C++ TurboModule wrapper.
 */
@objc(OtaUpdateModuleImpl)
public class OtaUpdateModuleImpl: NSObject {

    private var manager: OtaBundleManager { OtaBundleManager.shared }

    @objc public func getPendingBundlePath() -> String? {
        return manager.pendingBundlePath
    }

    @objc public func setPendingBundle(_ path: String) {
        manager.setPendingBundlePath(path)
    }

    @objc public func clearPendingBundle() {
        manager.clearPendingBundlePath()
    }

    @objc public func getActiveBundlePath() -> String? {
        return manager.activeBundlePath
    }

    @objc public func setActiveBundlePath(_ path: String) {
        manager.setActiveBundlePath(path)
    }

    @objc public func clearActiveBundlePath() {
        manager.clearActiveBundlePath()
    }

    @objc public func setPreviousBundlePath(_ path: String?) {
        manager.setPreviousBundlePath(path)
    }

    @objc public func getPreviousBundlePath() -> String? {
        return manager.previousBundlePath
    }

    @objc public func incrementCrashCount() {
        manager.incrementCrashCount()
    }

    @objc public func getCrashCount() -> Int {
        return manager.crashCount
    }

    @objc public func resetCrashCount() {
        manager.resetCrashCount()
    }

    @objc public func getOrCreateOtaDir(
        _ label: String,
        resolve: @escaping (String) -> Void,
        reject: @escaping (String, String, Error?) -> Void
    ) {
        do {
            let dir = try manager.getOrCreateOtaDir(label: label)
            resolve(dir.path)
        } catch {
            reject("DIR_ERROR", error.localizedDescription, error)
        }
    }

    @objc public func writeBase64File(
        _ path: String,
        base64Data: String,
        resolve: @escaping () -> Void,
        reject: @escaping (String, String, Error?) -> Void
    ) {
        DispatchQueue.global(qos: .utility).async {
            guard let data = Data(base64Encoded: base64Data) else {
                reject("DECODE_ERROR", "Invalid base64 data", nil)
                return
            }
            do {
                let url = URL(fileURLWithPath: path)
                try FileManager.default.createDirectory(
                    at: url.deletingLastPathComponent(),
                    withIntermediateDirectories: true
                )
                try data.write(to: url, options: .atomic)
                resolve()
            } catch {
                reject("WRITE_ERROR", error.localizedDescription, error)
            }
        }
    }

    @objc public func sha256File(
        _ path: String,
        resolve: @escaping (String) -> Void,
        reject: @escaping (String, String, Error?) -> Void
    ) {
        DispatchQueue.global(qos: .utility).async {
            do {
                let data = try Data(contentsOf: URL(fileURLWithPath: path), options: .mappedIfSafe)
                let hex = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
                resolve(hex)
            } catch {
                reject("HASH_ERROR", error.localizedDescription, error)
            }
        }
    }

    @objc public func verifyRelease(
        _ zipPath: String,
        label: String,
        channel: String,
        sequence: Double,
        appVersionRange: String,
        signature: String?,
        resolve: @escaping (String) -> Void,
        reject: @escaping (String, String, Error?) -> Void
    ) {
        DispatchQueue.global(qos: .utility).async {
            do {
                let hex = try OtaSecurity.verifyRelease(
                    zipPath: zipPath,
                    label: label,
                    channel: channel,
                    sequence: try OtaSecurity.sequence(from: sequence),
                    appVersionRange: appVersionRange,
                    signatureB64: signature,
                    publicKeyB64: Bundle.main.object(forInfoDictionaryKey: "OtaPublicKey") as? String ?? "",
                    minSequence: self.manager.minSequence
                )
                resolve(hex)
            } catch {
                reject("SIGNATURE_ERROR", error.localizedDescription, error)
            }
        }
    }

    @objc public func commitSequence(
        _ sequence: Double,
        resolve: @escaping () -> Void,
        reject: @escaping (String, String, Error?) -> Void
    ) {
        do {
            manager.commitSequence(try OtaSecurity.sequence(from: sequence))
            resolve()
        } catch {
            reject("SEQUENCE_ERROR", error.localizedDescription, error)
        }
    }

    @objc public func unzipFile(
        _ zipPath: String,
        destDir: String,
        resolve: @escaping () -> Void,
        reject: @escaping (String, String, Error?) -> Void
    ) {
        DispatchQueue.global(qos: .utility).async {
            do {
                try OtaZipExtractor.extract(zipPath: zipPath, destDir: destDir)
                resolve()
            } catch {
                reject("UNZIP_ERROR", error.localizedDescription, error)
            }
        }
    }
}
