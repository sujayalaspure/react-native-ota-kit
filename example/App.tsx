/**
 * Example React Native app demonstrating plug-and-play `react-native-ota-kit`.
 */

import React from 'react';
import {
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  OtaBanner,
  OtaProvider,
  useOtaUpdate,
  type OtaConfig,
} from 'react-native-ota-kit';

// Android emulator reaches host localhost via 10.0.2.2; iOS simulator uses localhost.
const DEFAULT_SERVER_URL =
  Platform.OS === 'android' ? 'http://10.0.2.2:3000' : 'http://localhost:3000';

const OTA_CONFIG: OtaConfig = {
  serverUrl: DEFAULT_SERVER_URL,
  channel: 'production',
  appVersion: '1.0.0',
  strategy: 'BACKGROUND',
};

function DemoScreen() {
  const { status, progress, availableRelease, error, checkForUpdate, applyNow, rollback } =
    useOtaUpdate();
  const isDarkMode = useColorScheme() === 'dark';

  return (
    <SafeAreaView style={[styles.container, isDarkMode && styles.darkBg]}>
      <View style={styles.card}>
        <Text style={[styles.title, isDarkMode && styles.darkText]}>
          react-native-ota-kit Demo
        </Text>
        <Text style={[styles.subtitle, isDarkMode && styles.darkMuted]}>
          App Version: {OTA_CONFIG.appVersion} • Channel: {OTA_CONFIG.channel}
        </Text>
        <Text style={[styles.subtitle, isDarkMode && styles.darkMuted]}>
          Server: {OTA_CONFIG.serverUrl}
        </Text>

        <View style={styles.statusBox}>
          <Text style={styles.statusLabel}>Status</Text>
          <Text style={styles.statusValue}>{status}</Text>
          {status === 'DOWNLOADING' && (
            <Text style={styles.metaText}>Progress: {progress}%</Text>
          )}
          {availableRelease && (
            <Text style={styles.metaText}>
              Release: {availableRelease.label} (seq {availableRelease.sequence ?? 'n/a'})
            </Text>
          )}
          {error && <Text style={styles.errorText}>{error}</Text>}
        </View>

        <View style={styles.actions}>
          <TouchableOpacity style={styles.primaryBtn} onPress={checkForUpdate}>
            <Text style={styles.btnText}>Check for Update</Text>
          </TouchableOpacity>

          {availableRelease && (
            <TouchableOpacity style={styles.secondaryBtn} onPress={applyNow}>
              <Text style={styles.btnText}>Apply & Restart</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity style={styles.dangerBtn} onPress={rollback}>
            <Text style={styles.btnText}>Rollback</Text>
          </TouchableOpacity>
        </View>
      </View>
    </SafeAreaView>
  );
}

function App() {
  const isDarkMode = useColorScheme() === 'dark';

  return (
    <SafeAreaProvider>
      <OtaProvider config={OTA_CONFIG}>
        <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
        <DemoScreen />
        {/* Optional drop-in UI banner; omit to run 100% headless */}
        <OtaBanner />
      </OtaProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F7FA',
    justifyContent: 'center',
    padding: 20,
  },
  darkBg: {
    backgroundColor: '#111827',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 6,
  },
  darkText: {
    color: '#111827',
  },
  subtitle: {
    fontSize: 13,
    color: '#6B7280',
    marginBottom: 4,
  },
  darkMuted: {
    color: '#6B7280',
  },
  statusBox: {
    marginTop: 16,
    padding: 14,
    borderRadius: 12,
    backgroundColor: '#F3F4F6',
  },
  statusLabel: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    color: '#6B7280',
  },
  statusValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1F2937',
    marginTop: 4,
  },
  metaText: {
    fontSize: 13,
    color: '#374151',
    marginTop: 4,
  },
  errorText: {
    fontSize: 13,
    color: '#DC2626',
    marginTop: 6,
  },
  actions: {
    marginTop: 18,
    gap: 10,
  },
  primaryBtn: {
    backgroundColor: '#2563EB',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  secondaryBtn: {
    backgroundColor: '#059669',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  dangerBtn: {
    backgroundColor: '#DC2626',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 15,
  },
});

export default App;
