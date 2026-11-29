/**
 * platform.js — the one place that decides what "native" means.
 *
 * Capacitor.isNativePlatform() returns true on Android AND under Electron
 * (@capacitor-community/electron) — but the desktop build deliberately
 * behaves like the web build (no SQLite, no PIN lock, no encryption-at-rest,
 * no Drive sync UI), since it's personal-use-only and manually synced to
 * Android via JSON export/import rather than matched feature-for-feature.
 * Every native-vs-web branch in this app checks isAndroid() rather than the
 * generic isNativePlatform(), so Electron falls through to the same code
 * paths as a browser tab.
 */

import { Capacitor } from '@capacitor/core'

export function isAndroid() {
  return Capacitor.getPlatform() === 'android'
}
