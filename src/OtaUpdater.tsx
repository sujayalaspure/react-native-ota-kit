/**
 * OtaUpdater — React Context + Hook
 * ───────────────────────────────────
 * Wraps OtaClient and provides a React-friendly API.
 *
 * Usage:
 *   // In your App root:
 *   <OtaProvider config={{ serverUrl, channel, appVersion }}>
 *     <YourApp />
 *   </OtaProvider>
 *
 *   // Anywhere inside:
 *   const { status, progress, checkForUpdate, applyNow } = useOtaUpdate();
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { OtaClient } from './OtaClient';
import { markSuccessfulLaunch } from './crashGuard';
import type {
  CheckUpdateResponse,
  DownloadProgress,
  OtaConfig,
  OtaRelease,
  OtaStatus,
} from './types';

// ─── Context types ────────────────────────────────────────────────────────────

export interface OtaContextValue {
  /** Current state of the update pipeline */
  status: OtaStatus;
  /** Download progress (0-100), only set during DOWNLOADING */
  progress: number;
  /** The release available for install, if any */
  availableRelease: OtaRelease | null;
  /** Error message if status === 'ERROR' */
  error: string | null;
  /** Manually trigger an update check */
  checkForUpdate: () => Promise<CheckUpdateResponse | null>;
  /** Immediately download + apply the available release */
  applyNow: () => Promise<void>;
  /** Rollback to the previous bundle */
  rollback: () => Promise<void>;
}

const OtaContext = createContext<OtaContextValue | null>(null);

// ─── Provider ─────────────────────────────────────────────────────────────────

export interface OtaProviderProps {
  config: OtaConfig;
  children: React.ReactNode;
  /** Check for updates automatically on mount (default: true) */
  checkOnMount?: boolean;
  /** Automatically call markSuccessfulLaunch() on mount (default: true) */
  autoMarkLaunched?: boolean;
}

export function OtaProvider({
  config,
  children,
  checkOnMount = true,
  autoMarkLaunched = true,
}: OtaProviderProps) {
  const clientRef = useRef<OtaClient>(new OtaClient(config));
  const [status, setStatus] = useState<OtaStatus>('IDLE');
  const [progress, setProgress] = useState(0);
  const [availableRelease, setAvailableRelease] = useState<OtaRelease | null>(null);
  const [error, setError] = useState<string | null>(null);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  const strategy = config.strategy ?? 'BACKGROUND';

  // Keep client updated when config values change
  const serializedHeaders = JSON.stringify(config.headers ?? {});
  useEffect(() => {
    clientRef.current = new OtaClient(config);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    config.serverUrl,
    config.channel,
    config.appVersion,
    config.strategy,
    config.crashThreshold,
    serializedHeaders,
  ]);

  // Mark launch successful once the React root mounts so CrashGuard resets
  useEffect(() => {
    if (autoMarkLaunched) {
      markSuccessfulLaunch();
    }
  }, [autoMarkLaunched]);

  const _download = useCallback(
    async (release: OtaRelease) => {
      const client = clientRef.current;
      setStatus('DOWNLOADING');
      setProgress(0);
      console.log(`[OTA] Status → DOWNLOADING (${release.label})`);

      try {
        await client.downloadAndApply(release, (p: DownloadProgress) => {
          setProgress(p.percent);
        });

        if (strategy === 'IMMEDIATE') {
          setStatus('INSTALLING');
          console.log('[OTA] Status → INSTALLING (app will restart now)');
        } else {
          setStatus('READY_TO_INSTALL');
          console.log('[OTA] Status → READY_TO_INSTALL (will apply on next cold start)');
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Download failed';
        setStatus('ERROR');
        setError(message);
        console.error('[OTA] Status → ERROR during download:', message);
      }
    },
    [strategy],
  );

  const checkForUpdate = useCallback(async (): Promise<CheckUpdateResponse | null> => {
    const client = clientRef.current;
    setStatus('CHECKING');
    setError(null);
    console.log('[OTA] Status → CHECKING');

    try {
      const result = await client.checkForUpdate();

      if (result.hasUpdate) {
        setAvailableRelease(result.release);
        setStatus('UPDATE_AVAILABLE');
        console.log(`[OTA] Status → UPDATE_AVAILABLE (${result.release.label})`);

        // Auto-download for BACKGROUND and IMMEDIATE strategies
        if (strategy === 'BACKGROUND' || strategy === 'IMMEDIATE') {
          console.log(`[OTA] Auto-downloading for strategy: ${strategy}`);
          await _download(result.release);
        }
      } else {
        setStatus('UP_TO_DATE');
        setAvailableRelease(null);
        console.log('[OTA] Status → UP_TO_DATE');
      }

      return result;
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unknown error during update check';
      setStatus('ERROR');
      setError(message);
      console.error('[OTA] Status → ERROR during checkForUpdate:', message);
      return null;
    }
  }, [strategy, _download]);

  const applyNow = useCallback(async () => {
    if (!availableRelease) return;
    await _download(availableRelease);
    await clientRef.current.restart();
  }, [availableRelease, _download]);

  const rollback = useCallback(async () => {
    console.log('[OTA] Manual rollback triggered.');
    await clientRef.current.rollback();
    setStatus('ROLLED_BACK');
    console.log('[OTA] Status → ROLLED_BACK');
  }, []);

  // ── AppState listener for ON_RESUME strategy ──────────────────────────────
  useEffect(() => {
    if (strategy !== 'ON_RESUME') return;

    const sub = AppState.addEventListener('change', async (nextState) => {
      if (
        appStateRef.current.match(/inactive|background/) &&
        nextState === 'active'
      ) {
        if (status === 'READY_TO_INSTALL') {
          await clientRef.current.restart();
        }
      }
      appStateRef.current = nextState;
    });

    return () => sub.remove();
  }, [strategy, status]);

  // ── Auto-check on mount ───────────────────────────────────────────────────
  useEffect(() => {
    if (checkOnMount) {
      checkForUpdate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <OtaContext.Provider
      value={{
        status,
        progress,
        availableRelease,
        error,
        checkForUpdate,
        applyNow,
        rollback,
      }}
    >
      {children}
    </OtaContext.Provider>
  );
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useOtaUpdate(): OtaContextValue {
  const ctx = useContext(OtaContext);
  if (!ctx) {
    throw new Error('[OtaSDK] useOtaUpdate must be used inside <OtaProvider>');
  }
  return ctx;
}
