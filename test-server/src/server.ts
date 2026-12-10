/**
 * Lightweight local OTA test server (JSON metadata + local disk storage).
 * Intended strictly for local development and testing of react-native-ota-kit.
 */

import express from 'express';
import cors from 'cors';
import { checkUpdateRouter } from './routes/checkUpdate';
import { downloadRouter } from './routes/download';
import { reportRouter } from './routes/report';
import { releasesRouter } from './routes/releases';

const PORT = Number(process.env.PORT ?? 3000);
const BASE_URL = process.env.BASE_URL;
const OTA_SECRET = process.env.OTA_SECRET ?? 'local-dev-ota-secret-do-not-use-in-prod';

const app = express();
app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => res.json({ status: 'ok', ts: new Date().toISOString() }));
app.use('/v1/check-update', checkUpdateRouter(BASE_URL));
app.use('/v1/download', downloadRouter());
app.use('/v1/report', reportRouter());
app.use('/v1/releases', releasesRouter(OTA_SECRET));

app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

app.listen(PORT, () => {
  console.log(`\n🚀 OTA Local Test Server running on http://localhost:${PORT}`);
  console.log(`   Health   : http://localhost:${PORT}/health`);
  console.log(`   OTA_SECRET: ${process.env.OTA_SECRET ? '(from env)' : OTA_SECRET}\n`);
});

export default app;
