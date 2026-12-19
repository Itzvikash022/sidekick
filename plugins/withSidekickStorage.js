const { withAndroidManifest } = require('@expo/config-plugins');

const PERMISSIONS = [
  { name: 'android.permission.READ_EXTERNAL_STORAGE', maxSdkVersion: '32' },
  { name: 'android.permission.READ_MEDIA_IMAGES' },
  { name: 'android.permission.READ_MEDIA_VIDEO' },
  { name: 'android.permission.READ_MEDIA_AUDIO' },
  { name: 'android.permission.READ_MEDIA_VISUAL_USER_SELECTED' },
  { name: 'android.permission.MANAGE_EXTERNAL_STORAGE', toolsIgnore: 'ScopedStorage' },
];

module.exports = function withSidekickStorage(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    if (!manifest.$) manifest.$ = {};
    if (!manifest.$['xmlns:tools']) {
      manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    }
    if (!manifest['uses-permission']) {
      manifest['uses-permission'] = [];
    }
    const list = manifest['uses-permission'];

    for (const perm of PERMISSIONS) {
      let existing = list.find((p) => p?.$?.['android:name'] === perm.name);
      if (!existing) {
        existing = { $: { 'android:name': perm.name } };
        list.push(existing);
      }
      if (perm.maxSdkVersion) {
        existing.$['android:maxSdkVersion'] = perm.maxSdkVersion;
      }
      if (perm.toolsIgnore) {
        existing.$['tools:ignore'] = perm.toolsIgnore;
      }
    }

    return cfg;
  });
};
