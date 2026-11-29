/**
 * alipayCapture.js — Alipay payment-notification capture.
 *
 * Alipay has no personal API, so live capture reads Alipay's own payment
 * notifications on Android (see AlipayNotificationListener.java). The native
 * side only queues raw text; all parsing lives here so new phrasings are a JS
 * change + a test fixture, not a native rebuild.
 *
 * Confirmed format (real notification, 2026-11-28):
 *   title: 交易提醒
 *   text:  你有一笔29.46元的支出，点击领取2个支付宝积分。
 * The notification carries NO merchant name — category comes from
 * companionApps.js inference or the native one-tap prompt.
 *
 * This file must not import @capacitor/* at top level: the pure parser is
 * unit-tested under Node. Native calls use dynamic imports, as in
 * notifications.js.
 */

import { isAndroid } from '../../platform.js'

let _plugin = null
async function plugin() {
  if (!_plugin) {
    const { registerPlugin } = await import('@capacitor/core')
    _plugin = registerPlugin('AlipayCapture')
  }
  return _plugin
}

// ── Native wrapper (no-ops off Android) ─────────────────────────────────────

export async function isCaptureEnabled() {
  if (!isAndroid()) return false
  try { return !!(await (await plugin()).isEnabled()).enabled } catch (e) { console.error('[alipayCapture] isEnabled', e); return false }
}

export async function openCaptureSettings() {
  if (!isAndroid()) return
  try { await (await plugin()).openSettings() } catch (e) { console.error('[alipayCapture] openSettings', e) }
}

export async function drainQueue() {
  if (!isAndroid()) return []
  const { records } = await (await plugin()).drain()
  return records || []
}

export async function ackQueue(keys) {
  if (!isAndroid() || !keys.length) return
  await (await plugin()).ack({ keys })
}

export async function setWatchedApps(apps) {
  if (!isAndroid()) return
  await (await plugin()).setWatchedApps({ apps: apps.map(({ pkg, label }) => ({ pkg, label })) })
}

export async function setPromptEnabled(enabled) {
  if (!isAndroid()) return
  await (await plugin()).setPromptEnabled({ enabled: !!enabled })
}

// ── Parsing ─────────────────────────────────────────────────────────────────

const AMOUNT_RE =/一笔([\d,，.]+)元的(支出|收入)/

/** Returns { key, amount, capturedAt } for an outgoing payment, else null. */
export function parseAlipayNotification(rec) {
  const hay = [rec?.title, rec?.text, rec?.bigText].filter(Boolean).join(' ')
  const m = AMOUNT_RE.exec(hay)
  if (!m || m[2] !== '支出') return null
  const amount = parseFloat(m[1].replace(/[,，]/g, ''))
  if (!amount || isNaN(amount) || amount <= 0) return null
  return { key: rec.key, amount, capturedAt: rec.postedAt }
}
