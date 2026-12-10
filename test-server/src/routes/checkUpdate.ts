import { Router, Request, Response } from 'express';
import semver from 'semver';
import path from 'path';
import { store } from '../store';

export function checkUpdateRouter(baseUrlOverride?: string): Router {
  const router = Router();

  router.get('/', (req: Request, res: Response) => {
    const {
      appVersion,
      currentLabel = '',
      platform,
      channel = 'production',
    } = req.query as Record<string, string>;

    if (!appVersion || !platform) {
      return res.status(400).json({ error: 'appVersion and platform are required' });
    }

    const release = store.findLatestRelease({ channel, platform, currentLabel });
    if (!release) {
      return res.json({ hasUpdate: false });
    }

    if (release.app_version && !semver.satisfies(appVersion, release.app_version)) {
      return res.json({ hasUpdate: false });
    }

    const baseUrl = (baseUrlOverride || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    const fileName = path.basename(release.bundle_path);

    return res.json({
      hasUpdate: true,
      release: {
        id: release.id,
        label: release.label,
        downloadUrl: `${baseUrl}/v1/download/${encodeURIComponent(fileName)}`,
        hash: release.hash,
        signature: release.signature,
        sequence: release.sequence,
        size: release.size,
        mandatory: release.mandatory,
        minAppVersion: release.app_version,
        platform: release.platform,
        channel: release.channel,
        createdAt: release.created_at,
      },
    });
  });

  return router;
}
