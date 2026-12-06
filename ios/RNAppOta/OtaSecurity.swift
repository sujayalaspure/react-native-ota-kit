import Foundation
import CryptoKit
import Compression

/**
 * OtaSecurity (iOS)
 * ─────────────────
 * Pure-Foundation helpers used by OtaUpdateModule: release signature
 * verification (rn-ota-v2) and a self-contained, zip-slip-safe ZIP extractor.
 * No React dependency, so this file can be compiled and tested on its own.
 */
public enum OtaSecurity {

    public struct Failure: LocalizedError {
        public let message: String
        public init(_ message: String) { self.message = message }
        public var errorDescription: String? { message }
    }

    /// Allowed release label / channel syntax (matches tools/ota-cli/src/signing.ts).
    public static func isValidName(_ s: String) -> Bool {
        return s.range(of: "^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$", options: .regularExpression) != nil
    }

    static func isValidRange(_ s: String) -> Bool {
        return s.range(of: "^[*<>=0-9. ]{1,100}$", options: .regularExpression) != nil
    }

    /// JS numbers arrive as Double; accept only exact positive safe integers.
    public static func sequence(from value: Double) throws -> Int64 {
        guard value.isFinite, value >= 1, value <= 9_007_199_254_740_991, value == value.rounded(.down) else {
            throw Failure("Invalid release sequence")
        }
        return Int64(value)
    }

    /// Verifies a release ZIP and returns its SHA-256 hex.
    ///
    /// Signed message (must match tools/ota-cli/src/signing.ts):
    ///   rn-ota-v2\n<label>\nios\n<channel>\n<sequence>\n<appVersionRange>\n<sha256 hex>
    ///
    /// Refuses (throws) when no key is configured, the signature is missing or
    /// invalid, or `sequence` is not greater than `minSequence` (downgrade).
    public static func verifyRelease(zipPath: String,
                                     label: String,
                                     channel: String,
                                     sequence: Int64,
                                     appVersionRange: String,
                                     signatureB64: String?,
                                     publicKeyB64: String,
                                     minSequence: Int64) throws -> String {
        let keyB64 = publicKeyB64.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !keyB64.isEmpty, let keyDer = Data(base64Encoded: keyB64) else {
            throw Failure("No OTA public key configured (OtaPublicKey); refusing update")
        }
        guard let sigB64 = signatureB64, !sigB64.isEmpty, let sigDer = Data(base64Encoded: sigB64) else {
            throw Failure("Release is not signed; refusing update")
        }
        guard isValidName(label), isValidName(channel) else {
            throw Failure("Invalid label or channel")
        }
        guard isValidRange(appVersionRange) else {
            throw Failure("Invalid appVersion range")
        }
        guard sequence > minSequence else {
            throw Failure("Release sequence \(sequence) is not newer than installed \(minSequence); refusing downgrade")
        }

        let data = try Data(contentsOf: URL(fileURLWithPath: zipPath), options: .mappedIfSafe)
        let hex = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        let message = Data("rn-ota-v2\n\(label)\nios\n\(channel)\n\(sequence)\n\(appVersionRange)\n\(hex)".utf8)

        let publicKey = try P256.Signing.PublicKey(derRepresentation: keyDer)
        let ecdsa = try P256.Signing.ECDSASignature(derRepresentation: sigDer)
        guard publicKey.isValidSignature(ecdsa, for: message) else {
            throw Failure("Release signature is invalid")
        }
        return hex
    }
}

/**
 * Minimal ZIP extractor (stored + deflate, no ZIP64, no encryption) built on
 * Apple's Compression framework. iOS apps cannot spawn /usr/bin/unzip.
 * Every entry path is checked so nothing can be written outside `destDir`.
 */
public enum OtaZipExtractor {

    /// Per-entry and total uncompressed size caps (defence against zip bombs).
    static let maxEntrySize = 200 * 1024 * 1024
    static let maxTotalSize = 500 * 1024 * 1024

    /// Extracts the archive and returns the number of files written.
    @discardableResult
    public static func extract(zipPath: String, destDir: String) throws -> Int {
        let fail = OtaSecurity.Failure.init
        let data = try Data(contentsOf: URL(fileURLWithPath: zipPath), options: .mappedIfSafe)
        let fm = FileManager.default
        let destURL = URL(fileURLWithPath: destDir, isDirectory: true)
        try fm.createDirectory(at: destURL, withIntermediateDirectories: true)
        let rootURL = destURL.resolvingSymlinksInPath().standardizedFileURL
        let rootPath = rootURL.path

        func u16(_ o: Int) throws -> Int {
            guard o >= 0, o + 2 <= data.count else { throw fail("Truncated ZIP") }
            let b = data.startIndex + o
            return Int(data[b]) | Int(data[b + 1]) << 8
        }
        func u32(_ o: Int) throws -> Int {
            return try u16(o) | (try u16(o + 2)) << 16
        }

        // End of central directory record: last 22 bytes + up to 64 KiB comment.
        guard data.count >= 22 else { throw fail("Not a ZIP file") }
        var eocd = -1
        var i = data.count - 22
        let lowest = max(0, data.count - 22 - 0xFFFF)
        while i >= lowest {
            if try u32(i) == 0x0605_4B50 { eocd = i; break }
            i -= 1
        }
        guard eocd >= 0 else { throw fail("ZIP end record not found") }

        let entryCount = try u16(eocd + 10)
        var p = try u32(eocd + 16)
        var written = 0
        var total = 0

        for _ in 0..<entryCount {
            guard try u32(p) == 0x0201_4B50 else { throw fail("Bad central directory") }
            let flags = try u16(p + 8)
            let method = try u16(p + 10)
            let compSize = try u32(p + 20)
            let size = try u32(p + 24)
            let nameLen = try u16(p + 28)
            let extraLen = try u16(p + 30)
            let commentLen = try u16(p + 32)
            let localOffset = try u32(p + 42)
            guard p + 46 + nameLen <= data.count else { throw fail("Truncated ZIP") }
            let nameStart = data.startIndex + p + 46
            guard let name = String(data: data[nameStart..<nameStart + nameLen], encoding: .utf8) else {
                throw fail("Invalid entry name")
            }
            p += 46 + nameLen + extraLen + commentLen

            if flags & 0x1 != 0 { throw fail("Encrypted ZIP entries are not supported") }
            if compSize == 0xFFFF_FFFF || size == 0xFFFF_FFFF || localOffset == 0xFFFF_FFFF {
                throw fail("ZIP64 is not supported")
            }
            guard size <= maxEntrySize else { throw fail("ZIP entry too large: \(name)") }
            total += size
            guard total <= maxTotalSize else { throw fail("ZIP contents too large") }

            // ── Zip-slip protection ────────────────────────────────────────
            let components = name.split(separator: "/", omittingEmptySubsequences: true)
            if name.isEmpty || name.hasPrefix("/") || name.contains("\\") || name.contains("\0")
                || components.contains(where: { $0 == ".." || $0 == "." }) {
                throw fail("Unsafe ZIP entry path: \(name)")
            }
            let outURL = rootURL.appendingPathComponent(name).standardizedFileURL
            guard outURL.path.hasPrefix(rootPath + "/") else {
                throw fail("Unsafe ZIP entry path: \(name)")
            }

            if name.hasSuffix("/") {
                try fm.createDirectory(at: outURL, withIntermediateDirectories: true)
                continue
            }

            // Local file header: its own name/extra lengths may differ.
            guard try u32(localOffset) == 0x0403_4B50 else { throw fail("Bad local header") }
            let dataStart = localOffset + 30 + (try u16(localOffset + 26)) + (try u16(localOffset + 28))
            guard dataStart + compSize <= data.count else { throw fail("Truncated ZIP entry") }
            let raw = data.subdata(in: (data.startIndex + dataStart)..<(data.startIndex + dataStart + compSize))

            let contents: Data
            switch method {
            case 0:
                guard compSize == size else { throw fail("Bad stored entry size") }
                contents = raw
            case 8:
                contents = try inflate(raw, expectedSize: size)
            default:
                throw fail("Unsupported ZIP compression method \(method)")
            }

            try fm.createDirectory(at: outURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            // Refuse to write through a pre-existing symlink.
            if let attrs = try? fm.attributesOfItem(atPath: outURL.path),
               attrs[.type] as? FileAttributeType == .typeSymbolicLink {
                throw fail("Refusing to overwrite symlink: \(name)")
            }
            try contents.write(to: outURL, options: .atomic)
            written += 1
        }
        return written
    }

    /// Raw DEFLATE (RFC 1951) decode; COMPRESSION_ZLIB is raw deflate.
    static func inflate(_ src: Data, expectedSize: Int) throws -> Data {
        if expectedSize == 0 { return Data() }
        guard !src.isEmpty else { throw OtaSecurity.Failure("Empty deflate stream") }
        var dst = Data(count: expectedSize)
        let n = dst.withUnsafeMutableBytes { (dstBuf: UnsafeMutableRawBufferPointer) -> Int in
            src.withUnsafeBytes { (srcBuf: UnsafeRawBufferPointer) -> Int in
                compression_decode_buffer(
                    dstBuf.bindMemory(to: UInt8.self).baseAddress!, expectedSize,
                    srcBuf.bindMemory(to: UInt8.self).baseAddress!, src.count,
                    nil, COMPRESSION_ZLIB)
            }
        }
        guard n == expectedSize else { throw OtaSecurity.Failure("Corrupt deflate stream") }
        return dst
    }
}
