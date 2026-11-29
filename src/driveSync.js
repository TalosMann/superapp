/**
 * driveSync.js — Google Drive OAuth (PKCE) + Drive v3 REST wrapper.
 *
 * Uses the installed-app / PKCE authorization code flow (RFC 8252) — no
 * client secret, since Android-type OAuth clients are public clients. The
 * consent screen opens in a Chrome Custom Tab (@capacitor/browser); Google
 * redirects back into the app via a custom URI scheme that Capacitor's
 * `appUrlOpen` listener catches (see App.jsx wiring).
 *
 * Data lives in Drive's hidden appDataFolder — invisible in the normal
 * Drive UI, reachable only via this app's own API calls with the narrow
 * `drive.appdata` scope (no access to the user's other Drive files).
 *
 * PREREQUISITE (one-time, manual, in Google Cloud Console — not automatable):
 *   1. Create a project, enable the Drive API.
 *   2. Configure the OAuth consent screen for scope drive.appdata only.
 *   3. Create an "Android" OAuth client ID for package com.superapp.app,
 *      registered with the SHA-1 of your signing keystore (debug and
 *      release keystores have different SHA-1s — register both if you'll
 *      test debug builds and later ship a release build).
 *   4. Paste the resulting client ID into GOOGLE_CLIENT_ID below.
 *
 * Known gotcha (best understanding, confirm in Cloud Console): while the
 * consent screen is in "Testing" publishing status, Google expires refresh
 * tokens after 7 days, forcing weekly re-auth. Moving to "In production"
 * should avoid this for a narrow, non-restricted scope like drive.appdata.
 */

import { Storage, KEYS } from './storage.js'

// Fill in after completing the Cloud Console setup above.
export const GOOGLE_CLIENT_ID = '57964511365-4e3atuu0nc8jvo66kdcrqgl6err85449.apps.googleusercontent.com'

const REDIRECT_URI = 'com.superapp.app:/oauth2redirect'
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata'
const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
const REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke'
const DRIVE_FILES = 'https://www.googleapis.com/drive/v3/files'
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'

const SYNC_FILENAME = 'sync.json'

// ── PKCE helpers ─────────────────────────────────────────────────────────────

function base64url(bytes) {
  const str = btoa(String.fromCharCode(...bytes))
  return str.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function randomString(len = 64) {
  const bytes = new Uint8Array(len)
  crypto.getRandomValues(bytes)
  return base64url(bytes)
}

async function codeChallengeFor(verifier) {
  const enc = new TextEncoder()
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(verifier))
  return base64url(new Uint8Array(digest))
}

// ── Connection state ─────────────────────────────────────────────────────────

export async function isConnected() {
  return (await Storage.get(KEYS.SYNC_REFRESH_TOKEN)) != null
}

/**
 * Kick off the auth flow: generates PKCE params, persists them (survives the
 * app being backgrounded/killed while the Custom Tab is foregrounded), and
 * opens the consent screen. Completion arrives asynchronously via the
 * `appUrlOpen` listener → handleAuthRedirect(), not as a return value here.
 */
export async function startAuth() {
  if (GOOGLE_CLIENT_ID.startsWith('YOUR_')) {
    throw new Error('Set GOOGLE_CLIENT_ID in driveSync.js first (see file header for setup steps).')
  }
  const verifier = randomString(64)
  const state = randomString(16)
  const challenge = await codeChallengeFor(verifier)
  await Storage.set(KEYS.SYNC_OAUTH_VERIFIER, verifier)
  await Storage.set(KEYS.SYNC_OAUTH_STATE, state)

  const url = new URL(AUTH_ENDPOINT)
  url.searchParams.set('client_id', GOOGLE_CLIENT_ID)
  url.searchParams.set('redirect_uri', REDIRECT_URI)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', SCOPE)
  url.searchParams.set('code_challenge', challenge)
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set('access_type', 'offline')
  url.searchParams.set('prompt', 'consent')
  url.searchParams.set('state', state)

  const { Browser } = await import('@capacitor/browser')
  await Browser.open({ url: url.toString() })
}

/**
 * Call from the `appUrlOpen` listener with the full redirect URL. Validates
 * state, exchanges the code for tokens, and closes the Custom Tab.
 * Returns true on success, false if the URL wasn't our redirect or the
 * exchange failed (caller should surface an error toast).
 */
export async function handleAuthRedirect(url) {
  if (!url || !url.startsWith(REDIRECT_URI)) return false

  const { Browser } = await import('@capacitor/browser')
  Browser.close().catch(() => {})

  const params = new URL(url).searchParams
  const error = params.get('error')
  const code = params.get('code')
  const state = params.get('state')

  const expectedState = await Storage.get(KEYS.SYNC_OAUTH_STATE)
  const verifier = await Storage.get(KEYS.SYNC_OAUTH_VERIFIER)
  await Storage.remove(KEYS.SYNC_OAUTH_STATE)
  await Storage.remove(KEYS.SYNC_OAUTH_VERIFIER)

  if (error || !code || !state || state !== expectedState || !verifier) {
    console.error('[driveSync] auth redirect rejected:', error || 'state/verifier mismatch')
    return false
  }

  try {
    await exchangeCodeForTokens(code, verifier)
    await Storage.set(KEYS.SYNC_ENABLED, 'true')
    return true
  } catch (e) {
    console.error('[driveSync] token exchange failed:', e?.message || e)
    return false
  }
}

async function exchangeCodeForTokens(code, verifier) {
  const res = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
      redirect_uri: REDIRECT_URI,
    }),
  })
  if (!res.ok) throw new Error(`Token exchange failed: ${res.status} ${await res.text()}`)
  await storeTokens(await res.json())
}

async function storeTokens({ access_token, expires_in, refresh_token }) {
  await Storage.set(KEYS.SYNC_ACCESS_TOKEN, access_token)
  await Storage.set(KEYS.SYNC_ACCESS_TOKEN_EXPIRES, String(Date.now() + expires_in * 1000))
  // Google only returns refresh_token on the first consent (access_type=offline
  // + prompt=consent forces this every time, but guard anyway) — don't
  // overwrite a previously-stored one with nothing on a plain refresh.
  if (refresh_token) await Storage.set(KEYS.SYNC_REFRESH_TOKEN, refresh_token)
}

async function refreshAccessToken() {
  const refreshToken = await Storage.get(KEYS.SYNC_REFRESH_TOKEN)
  if (!refreshToken) throw new Error('Not connected — no refresh token')

  const res = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  })
  if (!res.ok) throw new Error(`Token refresh failed: ${res.status} ${await res.text()}`)
  const json = await res.json()
  await storeTokens(json)
  return json.access_token
}

async function getValidAccessToken() {
  const token = await Storage.get(KEYS.SYNC_ACCESS_TOKEN)
  const expires = Number((await Storage.get(KEYS.SYNC_ACCESS_TOKEN_EXPIRES)) || 0)
  // 60s safety margin so a call doesn't start with a token that expires mid-flight.
  if (token && Date.now() < expires - 60_000) return token
  return await refreshAccessToken()
}

export async function disconnect() {
  const refreshToken = await Storage.get(KEYS.SYNC_REFRESH_TOKEN)
  if (refreshToken) {
    await fetch(`${REVOKE_ENDPOINT}?token=${encodeURIComponent(refreshToken)}`, { method: 'POST' }).catch(() => {})
  }
  for (const key of [
    KEYS.SYNC_ENABLED, KEYS.SYNC_ACCESS_TOKEN, KEYS.SYNC_ACCESS_TOKEN_EXPIRES,
    KEYS.SYNC_REFRESH_TOKEN, KEYS.SYNC_DRIVE_FILE_ID, KEYS.SYNC_LOCAL_DIRTY_AT,
    KEYS.SYNC_LAST_SYNCED_AT, KEYS.SYNC_LAST_CONFLICT,
  ]) {
    await Storage.remove(key)
  }
}

// ── Drive REST wrapper ───────────────────────────────────────────────────────

async function driveFetch(url, options = {}, retried = false) {
  const token = await getValidAccessToken()
  const res = await fetch(url, {
    ...options,
    headers: { ...options.headers, Authorization: `Bearer ${token}` },
  })
  if (res.status === 401 && !retried) {
    await refreshAccessToken()
    return driveFetch(url, options, true)
  }
  return res
}

/**
 * Find the sync file in the hidden appDataFolder.
 * Returns { id, modifiedTime } or null if it doesn't exist yet.
 */
export async function driveFindSyncFile() {
  const url = new URL(DRIVE_FILES)
  url.searchParams.set('spaces', 'appDataFolder')
  url.searchParams.set('q', `name='${SYNC_FILENAME}' and trashed=false`)
  url.searchParams.set('fields', 'files(id,modifiedTime)')
  const res = await driveFetch(url.toString())
  if (!res.ok) throw new Error(`driveFindSyncFile failed: ${res.status} ${await res.text()}`)
  const json = await res.json()
  const file = json.files?.[0]
  return file ? { id: file.id, modifiedTime: file.modifiedTime } : null
}

/**
 * Create (fileId == null) or update (fileId set) the sync file with `json`
 * (a string). Returns the file id.
 */
export async function driveUploadSyncFile(fileId, json) {
  const metadata = fileId ? {} : { name: SYNC_FILENAME, parents: ['appDataFolder'] }
  const boundary = 'superapp_sync_boundary'
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${json}\r\n` +
    `--${boundary}--`

  const url = fileId
    ? `${DRIVE_UPLOAD}/${fileId}?uploadType=multipart`
    : `${DRIVE_UPLOAD}?uploadType=multipart`

  const res = await driveFetch(url, {
    method: fileId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  })
  if (!res.ok) throw new Error(`driveUploadSyncFile failed: ${res.status} ${await res.text()}`)
  const result = await res.json()
  return result.id
}

/**
 * Download and JSON-parse the sync file contents.
 */
export async function driveDownloadSyncFile(fileId) {
  const res = await driveFetch(`${DRIVE_FILES}/${fileId}?alt=media`)
  if (!res.ok) throw new Error(`driveDownloadSyncFile failed: ${res.status} ${await res.text()}`)
  return await res.json()
}
