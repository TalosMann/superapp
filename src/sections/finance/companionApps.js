/**
 * companionApps.js — guess what an Alipay payment was for from the app that
 * posted a notification around the same time (e.g. 美团 "商家已接单" in the
 * same minute as Alipay's 交易提醒).
 *
 * The native listener records only { pkg, postedAt } for these packages —
 * never their notification text. This table is pushed to native on every
 * sync (AlipayCapture.setWatchedApps), so adding an app is a JS-only change.
 *
 * Package names should be verified on-device; a wrong one just never matches.
 */

export const COMPANION_APPS = [
  { pkg: 'com.sankuai.meituan',             label: '美团',   categoryId: 'food' },
  { pkg: 'com.sankuai.meituan.takeoutnew',  label: '美团外卖', categoryId: 'food' },
  { pkg: 'me.ele',                          label: '饿了么', categoryId: 'food' },
  { pkg: 'com.lucky.luckyclient',           label: '瑞幸',   categoryId: 'food' },
  { pkg: 'com.yek.android.kfc.activitys',   label: '肯德基', categoryId: 'food' },
  { pkg: 'com.sdu.didi.psnger',             label: '滴滴',   categoryId: 'transport' },
  { pkg: 'com.autonavi.minimap',            label: '高德',   categoryId: 'transport' },
  { pkg: 'com.MobileTicket',                label: '12306',  categoryId: 'transport' },
  { pkg: 'com.taobao.taobao',               label: '淘宝',   categoryId: 'shopping' },
  { pkg: 'com.jingdong.app.mall',           label: '京东',   categoryId: 'shopping' },
  { pkg: 'com.xunmeng.pinduoduo',           label: '拼多多', categoryId: 'shopping' },
]

export const WINDOW_BEFORE_MS = 5 * 60_000
export const WINDOW_AFTER_MS = 2 * 60_000

/** Nearest companion post in [capturedAt - 5min, capturedAt + 2min], or null. */
export function inferCategory(capturedAt, appRecords, apps = COMPANION_APPS) {
  const byPkg = new Map(apps.map(a => [a.pkg, a]))
  let best = null, bestDist = Infinity
  for (const r of appRecords || []) {
    const app = byPkg.get(r.pkg)
    if (!app) continue
    const delta = r.postedAt - capturedAt
    if (delta < -WINDOW_BEFORE_MS || delta > WINDOW_AFTER_MS) continue
    if (Math.abs(delta) < bestDist) { best = app; bestDist = Math.abs(delta) }
  }
  return best ? { categoryId: best.categoryId, desc: best.label } : null
}
