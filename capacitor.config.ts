import type { CapacitorElectronConfig } from '@capacitor-community/electron';

const config: CapacitorElectronConfig = {
  appId: 'com.superapp.app',
  appName: 'SuperApp',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_icon_config_sample',
      iconColor: '#06c6d4',
    },
    CapacitorSQLite: {
      iosDatabaseLocation: 'Library/CapacitorDatabase',
      androidIsEncryption: true,
    },
  },
  // Desktop build (personal use) — see src/platform.js: Electron intentionally
  // behaves like the web build, so nothing here needs to match the Android
  // native config above. Just window chrome.
  electron: {
    customUrlScheme: 'superapp-desktop',
    backgroundColor: '#060b14', // matches T.bg in src/theme.js — avoids a white flash on launch
  },
};

export default config;
