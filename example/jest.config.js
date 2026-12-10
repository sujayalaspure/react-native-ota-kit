module.exports = {
  preset: 'react-native',
  moduleNameMapper: {
    '^react-native-ota-kit$': '<rootDir>/../src/index.ts',
    '^react$': '<rootDir>/node_modules/react',
    '^react-native$': '<rootDir>/node_modules/react-native',
  },
  modulePathIgnorePatterns: ['<rootDir>/../node_modules/'],
  transformIgnorePatterns: [
    'node_modules/(?!(react-native|@react-native|react-native-safe-area-context|react-native-ota-kit)/)',
  ],
};
