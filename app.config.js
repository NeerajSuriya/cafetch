module.exports = ({ config }) => {
  const testPackage = process.env.CAFETCH_ANDROID_PACKAGE?.trim();

  return {
    ...config,
    ...(testPackage
      ? {
          name: `${config.name} Test`,
          scheme: 'cafetch-test',
          android: { ...config.android, package: testPackage },
        }
      : {}),
    plugins: [
      ...(config.plugins ?? []),
      '@maplibre/maplibre-react-native',
    ],
  };
};
