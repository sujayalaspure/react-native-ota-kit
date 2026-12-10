/**
 * react-native-ota-kit public API
 * ───────────────────────────────
 */

// Types
export type {
  OtaConfig,
  OtaRelease,
  OtaStatus,
  OtaPlatform,
  OtaChannel,
  UpdateStrategy,
  CheckUpdateResponse,
  DownloadProgress,
  OtaInstallRecord,
} from './types';
export type { OtaProviderProps, OtaContextValue } from './OtaUpdater';
export type { OtaBannerProps } from './OtaBanner';

// Core client
export { OtaClient } from './OtaClient';

// React layer (headless by default + optional UI banner)
export { OtaProvider, useOtaUpdate } from './OtaUpdater';
export { OtaBanner } from './OtaBanner';

// Storage (for advanced usage)
export { otaStorage } from './OtaStorage';

// Native module (for advanced usage)
export { OtaNativeModule, isSupported } from './OtaNativeModule';

// Crash guard
export { initCrashGuard, markSuccessfulLaunch } from './crashGuard';
