/**
 * syncEngine.js — sync-on-change orchestration: dirty tracking, debounce,
 * and push/pull/conflict resolution against the Drive sync file.
 *
 * Every local write funnels through Storage.set (storage.js), which calls
 * markDirty() below via the registered sync hook — that's what "on-change"
 * means here, not a fixed timer. A write reschedules a trailing debounce
 * (so a burst of edits collapses into one sync) with a max-wait ceiling (so
 * a long continuous editing session still syncs periodically rather than
 * being pushed off indefinitely).
 *
 * Conflict policy is whole-blob newest-wins: there's no per-record
 * timestamp anywhere in the data model (see backup.js), so "what changed"
 * can only be answered at the level of "the whole local dataset" vs "the
 * whole remote dataset", each compared against SYNC_LAST_SYNCED_AT — the
 * wall-clock moment of the last known-good sync. If only one side changed
 * since then, it wins outright (push or pull). If both did, the newer of
 * the two change-timestamps wins and SYNC_LAST_CONFLICT is recorded so the
 * Settings UI can show a one-time "a conflict was resolved" banner.
 */

import { Storage, KEYS, _setSyncHook } from './storage.js'
import { buildBackup, restoreBackup } from './backup.js'
import * as drive from './driveSync.js'

const DEBOUNCE_MS = 4_000
const MAX_WAIT_MS = 30_000
const LAUNCH_SYNC_TIMEOUT_MS = 8_000

let debounceTimer = null
let maxWaitTimer = null
let syncPromise = null   // in-flight sync — acts as a mutex
let pendingRerun = false // a write arrived while a sync was already running

// ── Dirty tracking (hooked into every Storage.set) ──────────────────────────

async function markDirty() {
  await Storage.set(KEYS.SYNC_LOCAL_DIRTY_AT, String(Date.now()))
  scheduleDebouncedSync()
}

_setSyncHook(() => { markDirty() })

function scheduleDebouncedSync() {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    triggerSync('debounce')
  }, DEBOUNCE_MS)

  if (!maxWaitTimer) {
    maxWaitTimer = setTimeout(() => {
      maxWaitTimer = null
      if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null }
      triggerSync('max-wait')
    }, MAX_WAIT_MS)
  }
}

function clearTimers() {
  if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null }
  if (maxWaitTimer) { clearTimeout(maxWaitTimer); maxWaitTimer = null }
}

// ── Mutex-protected trigger ──────────────────────────────────────────────────

function triggerSync(reason) {
  if (syncPromise) { pendingRerun = true; return syncPromise }
  syncPromise = doSync(reason).finally(() => {
    syncPromise = null
    if (pendingRerun) { pendingRerun = false; triggerSync('rerun') }
  })
  return syncPromise
}

/**
 * Run `fn` while holding the sync mutex: waits for any in-flight Drive sync,
 * and any sync triggered meanwhile is deferred until `fn` finishes (as a
 * rerun). Used by Alipay live capture (captureSync.js) so a Drive pull's
 * wipe-and-restore can never interleave with a capture's load/save/ack —
 * otherwise a pull could erase captures that were already acked natively.
 */
export async function runExclusive(fn) {
  // Re-check after every wait; check-and-set below happens in one tick.
  while (syncPromise) { try { await syncPromise } catch { /* sync logs its own errors */ } }
  const job = Promise.resolve().then(fn)
  syncPromise = job.catch(() => {}).finally(() => {
    syncPromise = null
    if (pendingRerun) { pendingRerun = false; triggerSync('rerun') }
  })
  return job
}

// ── Core algorithm ───────────────────────────────────────────────────────────

async function doSync(reason) {
  try {
    if (!(await drive.isConnected())) return { ran: false, reason: 'not-connected' }

    const localDirtyAt = Number((await Storage.get(KEYS.SYNC_LOCAL_DIRTY_AT)) || 0)
    const lastSyncedAt = Number((await Storage.get(KEYS.SYNC_LAST_SYNCED_AT)) || 0)
    const localDirty = localDirtyAt > lastSyncedAt

    const remote = await drive.driveFindSyncFile()

    if (!remote) return await pushLocal() // bootstrap — nothing in Drive yet

    const remoteModifiedAt = new Date(remote.modifiedTime).getTime()
    const remoteDirty = remoteModifiedAt > lastSyncedAt

    if (!localDirty && !remoteDirty) return { ran: false, reason: 'up-to-date' }
    if (localDirty && !remoteDirty) return await pushLocal(remote.id)
    if (!localDirty && remoteDirty) return await pullRemote(remote.id)

    // Both sides changed since the last sync — newest wins.
    const winner = localDirtyAt >= remoteModifiedAt ? 'local' : 'remote'
    await Storage.set(KEYS.SYNC_LAST_CONFLICT, JSON.stringify({ winner, at: Date.now() }))
    return winner === 'local' ? await pushLocal(remote.id) : await pullRemote(remote.id)
  } catch (e) {
    console.error(`[syncEngine] sync failed (${reason}):`, e?.message || e)
    return { ran: false, reason: 'error', error: e }
  }
}

async function pushLocal(existingFileId) {
  // Snapshot before building/uploading, not after — a write landing while the
  // upload is in flight must still show up as dirty on the next sync round,
  // not get silently marked "already synced".
  const startedAt = Date.now()
  const backup = await buildBackup()
  const targetFileId = existingFileId || (await Storage.get(KEYS.SYNC_DRIVE_FILE_ID)) || null
  const fileId = await drive.driveUploadSyncFile(targetFileId, JSON.stringify(backup))
  await Storage.set(KEYS.SYNC_DRIVE_FILE_ID, fileId)
  await Storage.set(KEYS.SYNC_LAST_SYNCED_AT, String(startedAt))
  return { ran: true, direction: 'push' }
}

async function pullRemote(fileId) {
  const backup = await drive.driveDownloadSyncFile(fileId)
  if (!backup || typeof backup !== 'object' || !backup.data) {
    throw new Error('Remote sync file is malformed')
  }
  await restoreBackup(backup.data)
  // Captured *after* restoreBackup's writes (which each re-mark us dirty via
  // the same Storage.set hook) so the round-trip settles as "up to date"
  // rather than immediately re-triggering a push of what we just pulled.
  const finishedAt = Date.now()
  await Storage.set(KEYS.SYNC_DRIVE_FILE_ID, fileId)
  await Storage.set(KEYS.SYNC_LAST_SYNCED_AT, String(finishedAt))
  // Mounted screens holding FIN_DATA in memory (Finance, Home) must reload,
  // or their next persist would overwrite what was just pulled. Same event
  // name as captureSync.js's FIN_DATA_CHANGED (not imported to avoid a cycle).
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('fin-data-changed'))
  return { ran: true, direction: 'pull' }
}

// ── Public API ────────────────────────────────────────────────────────────────

export async function connect() {
  await drive.startAuth()
}

/** Call from the appUrlOpen listener with the redirect URL. */
export async function completeAuth(url) {
  const ok = await drive.handleAuthRedirect(url)
  if (ok) triggerSync('post-auth')
  return ok
}

export async function disconnect() {
  clearTimers()
  await drive.disconnect()
}

/** Bounded pull-first sync, meant to run before the module tree mounts. */
export async function runLaunchSync({ timeoutMs = LAUNCH_SYNC_TIMEOUT_MS, onProgress } = {}) {
  if (!(await drive.isConnected())) return { ran: false, reason: 'not-connected' }
  onProgress?.('Syncing…')
  const timeout = new Promise(resolve => setTimeout(() => resolve({ ran: false, reason: 'timeout' }), timeoutMs))
  return await Promise.race([triggerSync('launch'), timeout])
}

export function runResumeSync() {
  return triggerSync('resume')
}

/** Manual "Sync now" button — bypasses the debounce and runs immediately. */
export function syncNow() {
  clearTimers()
  return triggerSync('manual')
}

export async function getStatus() {
  const connected = await drive.isConnected()
  const lastSyncedAt = Number((await Storage.get(KEYS.SYNC_LAST_SYNCED_AT)) || 0)
  const conflictRaw = await Storage.get(KEYS.SYNC_LAST_CONFLICT)
  return {
    connected,
    lastSyncedAt: lastSyncedAt ? new Date(lastSyncedAt) : null,
    conflict: conflictRaw ? JSON.parse(conflictRaw) : null,
  }
}

export async function dismissConflict() {
  await Storage.remove(KEYS.SYNC_LAST_CONFLICT)
}
