/**
 * @format
 */

import { AppRegistry } from 'react-native';
import { initCrashGuard } from 'react-native-ota-kit';
import App from './App';
import { name as appName } from './app.json';

// Must run BEFORE registerComponent so a crash-looping bundle
// can be detected and rolled back before app code fails.
initCrashGuard(3);

AppRegistry.registerComponent(appName, () => App);
