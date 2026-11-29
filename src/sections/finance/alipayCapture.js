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

const AMOUNT_RE = /一笔([\d,，.]+)元的(支出|收入)/

/** Returns { key, amount, capturedAt } for an outgoing payment, else null. */
export function parseAlipayNotification(rec) {
  const hay = [rec?.title, rec?.text, rec?.bigText].filter(Boolean).join(' ')
  const m = AMOUNT_RE.exec(hay)
  if (!m || m[2] !== '支出') return null
  const amount = parseFloat(m[1].replace(/[,，]/g, ''))
  if (!amount || isNaN(amount) || amount <= 0) return null
  return { key: rec.key, amount, capturedAt: rec.postedAt }
}
