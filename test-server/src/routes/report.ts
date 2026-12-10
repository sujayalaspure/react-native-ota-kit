import { Router, Request, Response } from 'express';
import { randomUUID } from 'crypto';
import { store } from '../store';

const AUTO_DEACTIVATE_THRESHOLD = 0.3;

export function reportRouter(): Router {
  const router = Router();

  router.post('/', (req: Request, res: Response) => {
    const { releaseId, status, platform, appVersion, deviceId } = req.body;

    if (!releaseId || !status || !platform) {
      return res.status(400).json({ error: 'releaseId, status, platform are required' });
    }

    const validStatuses = ['installed', 'rollback', 'failed'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: `status must be one of: ${validStatuses.join(', ')}` });
    }

    const release = store.getReleaseById(releaseId);
    if (!release) {
      return res.status(404).json({ error: 'Release not found' });
    }

    store.insertReport({
      id: randomUUID(),
      release_id: releaseId,
      device_id: deviceId ?? null,
      platform,
      status,
      app_version: appVersion ?? null,
    });

    const rate = store.updateRollbackRate(releaseId);
    if (rate >= AUTO_DEACTIVATE_THRESHOLD && release.active) {
      store.deactivateRelease(releaseId);
      console.warn(
        `[OtaTestServer] Release "${release.label}" auto-deactivated: rollback rate ${(rate * 100).toFixed(1)}%`,
      );
    }

    return res.json({ ok: true });
  });

  return router;
}
