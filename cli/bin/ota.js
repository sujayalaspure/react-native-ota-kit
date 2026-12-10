#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const distEntry = path.join(__dirname, '..', 'dist', 'index.js');

if (fs.existsSync(distEntry) && !process.env.OTA_CLI_TS_DEV) {
  require(distEntry);
} else {
  const locations = [
    path.join(__dirname, '..', 'node_modules', 'ts-node'),
    path.join(__dirname, '..', '..', 'node_modules', 'ts-node'),
  ];
  for (const loc of locations) {
    try {
      require(loc).register({ transpileOnly: true });
      require('../src/index');
      return;
    } catch (_) {}
  }
  console.error('react-native-ota-kit CLI is not built. Run `yarn build:cli` first.');
  process.exit(1);
}
