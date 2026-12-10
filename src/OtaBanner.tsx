/**
 * OtaBanner — Optional drop-in UI banner component
 * ──────────────────────────────────────────────────
 * Renders an animated top banner reflecting the current OTA update status
 * from <OtaProvider>. Headless apps do not need to import this component.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useOtaUpdate } from './OtaUpdater';
import type { OtaStatus } from './types';

export interface OtaBannerProps {
  /** Top padding to accommodate status bar / notch (default: 48) */
  topOffset?: number;
  /** Label for the restart action button (default: "Restart") */
  restartLabel?: string;
  /** Optional container style override */
  style?: StyleProp<ViewStyle>;
}

const BANNER_CONFIG: Partial<Record<OtaStatus, { bg: string; text: string; icon: string }>> = {
  CHECKING: { bg: '#4A90D9', text: 'Checking for updates…', icon: '🔄' },
  UPDATE_AVAILABLE: { bg: '#F5A623', text: 'Update found! Downloading…', icon: '📦' },
  DOWNLOADING: { bg: '#F5A623', text: 'Downloading update…', icon: '⬇️' },
  READY_TO_INSTALL: { bg: '#27AE60', text: 'Update ready — restart to apply', icon: '✅' },
  INSTALLING: { bg: '#8E44AD', text: 'Installing update, restarting…', icon: '⚙️' },
  ROLLED_BACK: { bg: '#E74C3C', text: 'Update rolled back', icon: '↩️' },
  ERROR: { bg: '#E74C3C', text: 'Update failed', icon: '❌' },
};

const AUTO_HIDE_STATUSES: Partial<Record<OtaStatus, number>> = {
  ERROR: 5000,
  ROLLED_BACK: 5000,
  UP_TO_DATE: 3000,
};

export function OtaBanner({
  topOffset = 48,
  restartLabel = 'Restart',
  style,
}: OtaBannerProps) {
  const { status, progress, error, applyNow } = useOtaUpdate();
  const slideAnim = useRef(new Animated.Value(-120)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;
  const [dismissed, setDismissed] = useState(false);
  const prevStatus = useRef<OtaStatus>(status);

  useEffect(() => {
    if (status !== prevStatus.current) {
      setDismissed(false);
      prevStatus.current = status;
    }
  }, [status]);

  useEffect(() => {
    const delay = AUTO_HIDE_STATUSES[status];
    if (!delay) return;
    const timer = setTimeout(() => setDismissed(true), delay);
    return () => clearTimeout(timer);
  }, [status]);

  const config = BANNER_CONFIG[status] ?? null;
  const visible = config !== null && !dismissed;

  useEffect(() => {
    Animated.spring(slideAnim, {
      toValue: visible ? 0 : -120,
      useNativeDriver: true,
      tension: 80,
      friction: 12,
    }).start();
  }, [visible, slideAnim]);

  useEffect(() => {
    if (status === 'DOWNLOADING') {
      Animated.timing(progressAnim, {
        toValue: progress / 100,
        duration: 200,
        useNativeDriver: false,
      }).start();
    } else {
      progressAnim.setValue(0);
    }
  }, [status, progress, progressAnim]);

  if (!config) return null;

  const isDownloading = status === 'DOWNLOADING';
  const isReady = status === 'READY_TO_INSTALL';
  const isError = status === 'ERROR';

  return (
    <Animated.View
      style={[
        styles.banner,
        {
          paddingTop: topOffset,
          backgroundColor: config.bg,
          transform: [{ translateY: slideAnim }],
        },
        style,
      ]}
    >
      <View style={styles.bannerRow}>
        <Text style={styles.bannerIcon}>{config.icon}</Text>
        <View style={styles.bannerTextCol}>
          <Text style={styles.bannerText}>
            {isError ? `${config.text}: ${error ?? ''}` : config.text}
          </Text>
          {isDownloading && <Text style={styles.bannerSubText}>{progress}%</Text>}
        </View>
        {isReady && (
          <TouchableOpacity style={styles.bannerBtn} onPress={applyNow}>
            <Text style={styles.bannerBtnText}>{restartLabel}</Text>
          </TouchableOpacity>
        )}
      </View>

      {isDownloading && (
        <View style={styles.progressTrack}>
          <Animated.View
            style={[
              styles.progressFill,
              {
                width: progressAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0%', '100%'],
                }),
              },
            ]}
          />
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingBottom: 12,
    paddingHorizontal: 16,
    zIndex: 999,
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bannerIcon: {
    fontSize: 20,
  },
  bannerTextCol: {
    flex: 1,
  },
  bannerText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 14,
  },
  bannerSubText: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 12,
    marginTop: 2,
  },
  bannerBtn: {
    backgroundColor: 'rgba(255,255,255,0.25)',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  bannerBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 13,
  },
  progressTrack: {
    height: 3,
    backgroundColor: 'rgba(255,255,255,0.3)',
    borderRadius: 2,
    marginTop: 10,
    overflow: 'hidden',
  },
  progressFill: {
    height: 3,
    backgroundColor: '#fff',
    borderRadius: 2,
  },
});
