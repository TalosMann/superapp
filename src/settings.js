/**
 * settings.js — cross-module global settings blob (personal.settings).
 *
 * Currently just the Claude API opt-in (key + enabled flag), shared by
 * Nutrition's photo-logging tab and the Analysis page rather than each
 * having its own copy — same key entered once in Home → Settings.
 */

import { loadJSON, saveJSON, KEYS } from './storage.js'

const DEFAULTS = { claudeEnabled: false, claudeApiKey: '' }

export async function getGlobalSettings() {
  return { ...DEFAULTS, ...(await loadJSON(KEYS.SETTINGS, {})) }
}

export async function setGlobalSettings(patch) {
  const next = { ...(await getGlobalSettings()), ...patch }
  await saveJSON(KEYS.SETTINGS, next)
  return next
}
