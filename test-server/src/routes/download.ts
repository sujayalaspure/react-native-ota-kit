import { Router, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { store, UPLOADS_DIR } from '../store';

export function downloadRouter(): Router {
  const router = Router();

  router.get('/:fileName', (req: Request, res: Response) => {
    const safeFileName = path.basename(req.params.fileName);
    const release = store.getReleaseByFileName(safeFileName);
    const localPath = release ? path.join(UPLOADS_DIR, safeFileName) : null;

    if (!localPath || !fs.existsSync(localPath)) {
      return res.status(404).json({ error: 'File not found' });
    }

    const stat = fs.statSync(localPath);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
    fs.createReadStream(localPath).pipe(res);
  });

  return router;
}
