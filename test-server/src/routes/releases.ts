import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { createHash, randomUUID, timingSafeEqual } from 'crypto';
import fs from 'fs';
import path from 'path';
import { store, UPLOADS_DIR } from '../store';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
});

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export function releasesRouter(secret: string): Router {
  const router = Router();
  const secretDigest = createHash('sha256').update(secret).digest();

  function authMiddleware(req: Request, res: Response, next: NextFunction) {
    const provided = req.headers['x-ota-secret'];
    const ok =
      typeof provided === 'string' &&
      timingSafeEqual(createHash('sha256').update(provided).digest(), secretDigest);

    if (!ok) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    next();
  }

  router.get('/', authMiddleware, (req: Request, res: Response) => {
    const { channel } = req.query as Record<string, string>;
    return res.json({ releases: store.listReleases(channel) });
  });

  router.post(
    '/',
    authMiddleware,
    upload.single('bundle') as any,
    (req: Request, res: Response) => {
      const file = (req as any).file as Express.Multer.File | undefined;
      if (!file) return res.status(400).json({ error: 'bundle file is required' });

      const {
        label,
        appVersion,
        channel = 'production',
        platform,
        mandatory = 'false',
        hash,
        signature,
        sequence,
      } = req.body;

      if (!label || !appVersion || !platform) {
        return res.status(400).json({ error: 'label, appVersion, platform are required' });
      }
      if (typeof signature !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(signature) || signature.length > 200) {
        return res.status(400).json({ error: 'signature is required' });
      }
      if (!NAME_RE.test(label) || !NAME_RE.test(channel)) {
        return res.status(400).json({ error: 'label and channel may only contain letters, digits, ".", "_", "-" (max 64)' });
      }
      if (typeof sequence !== 'string' || !/^[1-9]\d{0,15}$/.test(sequence) || !Number.isSafeInteger(Number(sequence))) {
        return res.status(400).json({ error: 'sequence must be a positive safe integer' });
      }
      if (!['android', 'ios', 'both'].includes(platform)) {
        return res.status(400).json({ error: 'platform must be one of: android, ios, both' });
      }

      const actualHash = createHash('sha256').update(file.buffer).digest('hex');
      if (hash && actualHash !== hash) {
        return res.status(400).json({ error: `Hash mismatch. Expected: ${hash}, Got: ${actualHash}` });
      }

      if (store.getReleaseByLabel(label)) {
        return res.status(409).json({ error: `Release with label "${label}" already exists` });
      }

      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      const fileName = `${label}-${platform}.zip`;
      const destPath = path.join(UPLOADS_DIR, fileName);
      fs.writeFileSync(destPath, file.buffer);

      const id = randomUUID();
      store.insertRelease({
        id,
        label,
        app_version: appVersion,
        channel,
        platform,
        bundle_path: fileName,
        hash: actualHash,
        size: file.size,
        mandatory: mandatory === 'true',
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

  router.delete('/:id', authMiddleware, (req: Request, res: Response) => {
    const release = store.getReleaseById(req.params.id);
    if (!release) return res.status(404).json({ error: 'Release not found' });
    store.deactivateRelease(req.params.id);
    return res.json({ ok: true, message: `Release "${release.label}" deactivated` });
  });

  return router;
}
