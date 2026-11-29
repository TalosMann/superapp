/**
 * captureSync.js — turn queued native capture records into Finance data.
 *
 * Queue record kinds (written by the Android side, see CaptureQueue.java):
 *   alipay: { kind, key, postedAt, title, text, bigText }  — Alipay notification
 *   app:    { kind, key, pkg, postedAt }                    — companion-app post time only
 *   tag:    { kind, key, alipayKey, categoryId }            — one-tap prompt answer
 *
 * applyCaptureRecords() is pure and unit-tested. It returns the keys that are
 * safe to remove from the native queue; the caller acks them only AFTER
 * FIN_DATA is saved, so a crash in between loses nothing.
 *
 * App records are kept in the queue for 10 minutes so a companion post that
 * arrives in a different drain than its payment can still be matched, in
 * either order.
 *
 * Category precedence: user (tap) > csv > app-guess > none.
 */

import { uid } from '../../utils.js'
import { parseAlipayNotification } from './alipayCapture.js'
import { inferCategory } from './companionApps.js'
import { localDateStr } from './budgetPeriods.js'

export const APP_RECORD_TTL_MS = 10 * 60_000
export const CAPTURE_LOG_MAX = 50
export const LIVE_DESC = 'Alipay payment'

export function applyCaptureRecords(finData, records, nowMs) {
  let transactions = [...(finData.transactions || [])]
  let captureLog = [...(finData.captureLog || [])]
  const ackKeys = []
  let changed = false

  const appRecords = records.filter(r => r.kind === 'app')
  const knownNotifKeys = new Set(transactions.filter(t => t.notifKey).map(t => t.notifKey))

  // 1. Alipay notifications -> new live transactions (or capture log)
  for (const r of records) {
    if (r.kind !== 'alipay') continue
    ackKeys.push(r.key)
    const p = parseAlipayNotification(r)
    if (!p) {
      captureLog = [{ postedAt: r.postedAt, title: r.title || '', text: r.text || r.bigText || '' }, ...captureLog]
      changed = true
      continue
    }
    if (knownNotifKeys.has(p.key)) continue
    knownNotifKeys.add(p.key)
    const guess = inferCategory(p.capturedAt, appRecords)
    transactions.push({
      id: uid('tx'),
      date: localDateStr(p.capturedAt),
      desc: guess ? guess.desc : LIVE_DESC,
      amount: p.amount,
      type: 'expense',
      categoryId: guess ? guess.categoryId : 'other',
      tags: ['alipay', 'live'],
      source: 'alipay-notif',
      notifKey: p.key,
      capturedAt: p.capturedAt,
      categorySource: guess ? 'app-guess' : 'none',
    })
    changed = true
  }
  if (captureLog.length > CAPTURE_LOG_MAX) captureLog = captureLog.slice(0, CAPTURE_LOG_MAX)

  // 2. Late guesses for earlier live transactions that had no companion match
  if (appRecords.length) {
    transactions = transactions.map(t => {
      if (t.source !== 'alipay-notif' || t.categorySource !== 'none') return t
      const guess = inferCategory(t.capturedAt, appRecords)
      if (!guess) return t
      changed = true
      return { ...t, categoryId: guess.categoryId, desc: guess.desc, categorySource: 'app-guess' }
    })
  }

  // 3. Prompt answers
  for (const r of records) {
    if (r.kind !== 'tag') continue
    const idx = transactions.findIndex(t => t.notifKey === r.alipayKey)
    if (idx === -1) continue // payment not drained yet — keep the tag queued
    transactions[idx] = { ...transactions[idx], categoryId: r.categoryId, categorySource: 'user' }
    ackKeys.push(r.key)
    changed = true
  }

  // 4. Companion posts expire after the TTL
  for (const r of appRecords) {
    if (r.postedAt < nowMs - APP_RECORD_TTL_MS) ackKeys.push(r.key)
  }

  return { finData: changed ? { ...finData, transactions, captureLog } : finData, ackKeys, changed }
}

// ── Orchestration ───────────────────────────────────────────────────────────

export const FIN_DATA_CHANGED = 'fin-data-changed'

async function defaultDeps() {
  const [{ loadJSON, saveJSON, KEYS }, cap, { COMPANION_APPS }, { isAndroid }, { runExclusive }] = await Promise.all([
    import('../../storage.js'),
    import('./alipayCapture.js'),
    import('./companionApps.js'),
    import('../../platform.js'),
    import('../../syncEngine.js'),
  ])
  return {
    isNative: isAndroid,
    load: () => loadJSON(KEYS.FIN_DATA, null),
    save: d => saveJSON(KEYS.FIN_DATA, d),
    drain: cap.drainQueue,
    ack: cap.ackQueue,
    setWatchedApps: () => cap.setWatchedApps(COMPANION_APPS),
    setPromptEnabled: cap.setPromptEnabled,
    notify: () => window.dispatchEvent(new Event(FIN_DATA_CHANGED)),
    now: () => Date.now(),
    exclusive: runExclusive,
  }
}

let _inFlight = null

/**
 * Drain the native capture queue into FIN_DATA. Safe to call often (unlock,
 * resume): concurrent calls share one run. No-op off Android, and before
 * Finance has created FIN_DATA.
 *
 * Runs under the Drive sync mutex (syncEngine.runExclusive) so a pull's
 * wipe-and-restore can't interleave with load/save/ack. Acks only after the
 * save is confirmed by reading FIN_DATA back — Storage.set swallows write
 * errors on native, so "save didn't throw" proves nothing.
 */
export function syncAlipayCapture(deps) {
  if (_inFlight) return _inFlight
  _inFlight = (async () => {
    const d = deps || await defaultDeps()
    if (!d.isNative()) return { added: 0 }
    return d.exclusive(async () => {
      const finData = await d.load()
      if (!finData) return { added: 0 }
      await d.setWatchedApps()
      await d.setPromptEnabled(finData.settings?.capturePromptEnabled !== false)
      const records = await d.drain()
      const before = (finData.transactions || []).length
      const result = applyCaptureRecords(finData, records, d.now())
      if (result.changed) {
        await d.save(result.finData)
        const readBack = await d.load()
        if (JSON.stringify(readBack) !== JSON.stringify(result.finData)) {
          console.error('[captureSync] FIN_DATA save not confirmed — keeping records queued')
          return { added: 0 }
        }
        d.notify()
      }
      await d.ack(result.ackKeys)
      return { added: (result.finData.transactions || []).length - before }
    })
  })().catch(e => {
    console.error('[captureSync] sync failed', e)
    return { added: 0 }
  }).finally(() => { _inFlight = null })
  return _inFlight
}

/**
 * Patch for a manual edit from the transaction modal. Changing the category
 * of a live-captured transaction marks it user-set, so later companion-app
 * guesses (and CSV reconciliation) never overwrite the user's choice.
 */
export function applyUserEdit(prev, patch) {
  if (prev?.source === 'alipay-notif' && patch.categoryId !== prev.categoryId) {
    return { ...patch, categorySource: 'user' }
  }
  return patch
}
