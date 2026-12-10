/**
 * store.ts — Minimal JSON-file persistence for local OTA testing.
 * Stores releases and install reports in ./data/store.json and bundle ZIPs in ./uploads/.
 */

import fs from 'fs';
import path from 'path';

export interface StoredRelease {
  id: string;
  label: string;
  app_version: string;
  channel: string;
  platform: 'android' | 'ios' | 'both';
  bundle_path: string;
  hash: string;
  size: number;
  mandatory: boolean;
  signature: string;
  sequence: number;
  active: boolean;
  rollback_rate: number;
  created_at: string;
}

export interface StoredReport {
  id: string;
  release_id: string;
  device_id: string | null;
  platform: string;
  status: 'installed' | 'rollback' | 'failed';
  app_version: string | null;
  created_at: string;
}

interface StoreData {
  releases: StoredRelease[];
  reports: StoredReport[];
}

const DATA_DIR = path.resolve(__dirname, '..', 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
export const UPLOADS_DIR = path.resolve(__dirname, '..', 'uploads');

function ensureDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function readStore(): StoreData {
  ensureDirs();
  if (!fs.existsSync(STORE_PATH)) {
    return { releases: [], reports: [] };
  }
  return JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as StoreData;
}

function writeStore(data: StoreData): void {
  ensureDirs();
  fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2));
}

export const store = {
  findLatestRelease(params: { channel: string; platform: string; currentLabel: string }): StoredRelease | null {
    const data = readStore();
    const current = params.currentLabel
      ? data.releases.find((r) => r.label === params.currentLabel)
      : undefined;
    const cutoff = current ? Date.parse(current.created_at) : 0;

    const matches = data.releases
      .filter(
        (r) =>
          r.active &&
          r.channel === params.channel &&
          (r.platform === params.platform || r.platform === 'both') &&
          Date.parse(r.created_at) > cutoff,
      )
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

    return matches[0] ?? null;
  },

  getReleaseById(id: string): StoredRelease | null {
    return readStore().releases.find((r) => r.id === id) ?? null;
  },

  getReleaseByLabel(label: string): StoredRelease | null {
    return readStore().releases.find((r) => r.label === label) ?? null;
  },

  getReleaseByFileName(fileName: string): StoredRelease | null {
    return readStore().releases.find((r) => path.basename(r.bundle_path) === fileName) ?? null;
  },

  insertRelease(release: Omit<StoredRelease, 'active' | 'rollback_rate' | 'created_at'>): StoredRelease {
    const data = readStore();
    const record: StoredRelease = {
      ...release,
      active: true,
      rollback_rate: 0,
      created_at: new Date().toISOString(),
    };
    data.releases.push(record);
    writeStore(data);
    return record;
  },

  deactivateRelease(id: string): void {
    const data = readStore();
    const target = data.releases.find((r) => r.id === id);
    if (target) {
      target.active = false;
      writeStore(data);
    }
  },

  listReleases(channel?: string): StoredRelease[] {
    const { releases } = readStore();
    const filtered = channel ? releases.filter((r) => r.channel === channel) : releases;
    return filtered.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  insertReport(report: Omit<StoredReport, 'created_at'>): void {
    const data = readStore();
    data.reports.push({ ...report, created_at: new Date().toISOString() });
    writeStore(data);
  },

  updateRollbackRate(releaseId: string): number {
    const data = readStore();
    const relevant = data.reports.filter(
      (rep) => rep.release_id === releaseId && (rep.status === 'installed' || rep.status === 'rollback'),
    );
    const rate =
      relevant.length === 0
        ? 0
        : relevant.filter((rep) => rep.status === 'rollback').length / relevant.length;

    const release = data.releases.find((r) => r.id === releaseId);
    if (release) {
      release.rollback_rate = rate;
      writeStore(data);
    }
    return rate;
  },
};
