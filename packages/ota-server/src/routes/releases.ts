/**
 * POST /v1/releases
 * Used exclusively by the ota-cli to publish a new bundle.
 * Protected by the OTA_SECRET header.
 *
 * Multipart form fields:
 *   bundle       — the ZIP file
 *   label        — unique version label, e.g. "v1.2.3-patch1"
 *   appVersion   — semver range of compatible native versions, e.g. ">=1.0.0"
 *   channel      — deployment channel (default: "production")
 *   platform     — "android" | "ios" | "both"
 *   mandatory    — "true" | "false" (default: "false")
 *   hash         — expected SHA-256 of the ZIP (server verifies)
 *   signature    — base64 ECDSA P-256 signature from `ota publish` (required).
 *                  Devices verify it against the public key compiled into the
 *                  app; the server only stores and relays it.
 *   sequence     — signed anti-downgrade sequence number (positive integer).
 *
 * GET /v1/releases
 * Lists all releases (most recent first), with optional ?channel= filter.
 *
 * DELETE /v1/releases/:id
 * Deactivates a release.
 */

import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { createHash, randomUUID, timingSafeEqual } from 'crypto';
import { queries } from '../db';
import type { StorageBackend } from '../storage';

// In-memory multer storage so we can validate before writing to disk
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });

// Fail closed: refuse to start without a real secret. A missing env var used to
// silently fall back to the publicly known value "dev-secret".
const OTA_SECRET = process.env.OTA_SECRET ?? '';
if (OTA_SECRET.length < 32 || OTA_SECRET === 'change-me-in-production') {
  throw new Error(
    'OTA_SECRET must be set to a random value of at least 32 characters ' +
      '(e.g. `openssl rand -hex 32`). Refusing to start.',
  );
}
const OTA_SECRET_DIGEST = createHash('sha256').update(OTA_SECRET).digest();

// Simple in-memory limiter on failed auth attempts, per client IP.
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_FAILURES = 10;
const authFailures = new Map<string, { count: number; resetAt: number }>();

function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const ip = req.ip ?? 'unknown';
  const now = Date.now();
  const entry = authFailures.get(ip);
  if (entry && entry.resetAt <= now) authFailures.delete(ip);
  const current = authFailures.get(ip);
  if (current && current.count >= AUTH_MAX_FAILURES) {
    res.setHeader('Retry-After', Math.ceil((current.resetAt - now) / 1000));
    return res.status(429).json({ error: 'Too many failed attempts' });
  }

  const provided = req.headers['x-ota-secret'];
  // Compare fixed-length digests so timingSafeEqual never throws on length
  // mismatch and timing does not leak the secret's length or prefix.
  const ok =
    typeof provided === 'string' &&
    timingSafeEqual(createHash('sha256').update(provided).digest(), OTA_SECRET_DIGEST);

  if (!ok) {
    const e = authFailures.get(ip) ?? { count: 0, resetAt: now + AUTH_WINDOW_MS };
    e.count += 1;
    authFailures.set(ip, e);
    return res.status(401).json({ error: 'Unauthorized' });
  }
  authFailures.delete(ip);
  next();
}

export function releasesRouter(storage: StorageBackend): Router {
  const router = Router();

  // ── List releases ──────────────────────────────────────────────────────────
  router.get('/', authMiddleware, async (req: Request, res: Response) => {
    const { channel } = req.query as Record<string, string>;
    const rows = await queries.listReleases(channel);
    return res.json({ releases: rows });
  });

  // ── Publish release ────────────────────────────────────────────────────────
  router.post(
    '/',
    authMiddleware,
    upload.single('bundle') as any,
    async (req: Request, res: Response) => {
      const file = (req as any).file;
      if (!file) return res.status(400).json({ error: 'bundle file is required' });

      const { label, appVersion, channel = 'production', platform, mandatory = 'false', hash, signature, sequence } = req.body;

      if (!label || !appVersion || !platform) {
        return res.status(400).json({ error: 'label, appVersion, platform are required' });
      }

      if (typeof signature !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(signature) || signature.length > 200) {
        return res.status(400).json({ error: 'signature is required (publish with an up-to-date ota-cli)' });
      }

      // Label becomes part of a storage path; channel is part of the signed message.
      const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
      if (typeof label !== 'string' || !NAME_RE.test(label) || typeof channel !== 'string' || !NAME_RE.test(channel)) {
        return res.status(400).json({ error: 'label and channel may only contain letters, digits, ".", "_", "-" (max 64)' });
      }

      if (typeof sequence !== 'string' || !/^[1-9]\d{0,15}$/.test(sequence) || !Number.isSafeInteger(Number(sequence))) {
        return res.status(400).json({ error: 'sequence is required (publish with an up-to-date ota-cli)' });
      }

      const validPlatforms = ['android', 'ios', 'both'];
      if (!validPlatforms.includes(platform)) {
        return res.status(400).json({ error: `platform must be one of: ${validPlatforms.join(', ')}` });
      }

      // Verify hash if provided
      if (hash) {
        const actual = createHash('sha256').update(file.buffer).digest('hex');
        if (actual !== hash) {
          return res.status(400).json({ error: `Hash mismatch. Expected: ${hash}, Got: ${actual}` });
        }
      }

      // Check label uniqueness
      const existing = await queries.getReleaseByLabel(label);
      if (existing) {
        return res.status(409).json({ error: `Release with label "${label}" already exists` });
      }

      const id = randomUUID();
      const fileName = `${label}-${platform}.zip`;
      const storedKey = await storage.save(fileName, file.buffer);
      const actualHash = createHash('sha256').update(file.buffer).digest('hex');

      await queries.insertRelease({
        id,
        label,
        app_version: appVersion,
        channel,
        platform,
        bundle_path: storedKey,
        hash: actualHash,
        size: file.size,
        mandatory: mandatory === 'true' ? 1 : 0,
        signature,
        sequence: Number(sequence),
      });

      return res.status(201).json({
        release: {
          id,
          label,
          appVersion,
          channel,
          platform,
          hash: actualHash,
          size: file.size,
          mandatory: mandatory === 'true',
        },
      });
    },
  );

  // ── Deactivate release ─────────────────────────────────────────────────────
  router.delete('/:id', authMiddleware, async (req: Request, res: Response) => {
    const { id } = req.params;
    const release = await queries.getReleaseById(id);
    if (!release) return res.status(404).json({ error: 'Release not found' });
    await queries.deactivateRelease(id);
    return res.json({ ok: true, message: `Release "${release.label}" deactivated` });
  });

  return router;
}
