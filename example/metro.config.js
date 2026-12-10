const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');
const path = require('path');

const root = path.resolve(__dirname, '..');

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const config = {
  watchFolders: [root],
  resolver: {
    // Prevent Metro from resolving duplicate react / react-native from the library root's devDependencies
    blockList: [
      new RegExp(`^${escapeRegExp(path.join(root, 'node_modules', 'react'))}\\/.*$`),
      new RegExp(`^${escapeRegExp(path.join(root, 'node_modules', 'react-native'))}\\/.*$`),
    ],
    extraNodeModules: {
      'react-native-ota-kit': root,
      react: path.join(__dirname, 'node_modules', 'react'),
      'react-native': path.join(__dirname, 'node_modules', 'react-native'),
    },
    nodeModulesPaths: [path.resolve(__dirname, 'node_modules')],
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
