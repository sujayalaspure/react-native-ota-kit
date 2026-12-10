module.exports = {
  dependency: {
    platforms: {
      android: {
        packageImportPath: 'import com.otakit.OtaUpdatePackage;',
        packageInstance: 'new OtaUpdatePackage()',
      },
      ios: {},
    },
  },
};
