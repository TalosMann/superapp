import { test, expect } from 'vitest'
import { applyCaptureRecords, syncAlipayCapture } from './captureSync.js'

const fin = (tx = []) => ({ transactions: tx, captureLog: [], settings: {} })
const T0 = Date.parse('2026-11-28T07:30:00+08:00')
const SAMPLE = '你有一笔29.46元的支出，点击领取2个支付宝积分。'
const alipay = (key = 'k1', postedAt = T0, text = SAMPLE) => ({ kind: 'alipay', key, postedAt, title: '交易提醒', text, bigText: '' })
const meituan = (postedAt = T0 + 20000, key = 'a1') => ({ kind: 'app', key, pkg: 'com.sankuai.meituan', postedAt })

test('inserts live expense with local date', () => {
  const { finData, ackKeys, changed } = applyCaptureRecords(fin(), [alipay()], T0 + 1000)
  expect(changed).toBe(true)
  expect(finData.transactions).toHaveLength(1)
  expect(finData.transactions[0]).toMatchObject({
    date: '2026-11-28', amount: 29.46, type: 'expense', categoryId: 'other',
    desc: 'Alipay payment', categorySource: 'none', notifKey: 'k1',
    source: 'alipay-notif', capturedAt: T0, tags: ['alipay', 'live'],
  })
  expect(finData.transactions[0].id).toBeTruthy()
  expect(ackKeys).toContain('k1')
})

test('does not mutate input', () => {
  const input = fin()
  applyCaptureRecords(input, [alipay()], T0)
  expect(input.transactions).toHaveLength(0)
})

test('dedupes by notifKey', () => {
  const first = applyCaptureRecords(fin(), [alipay()], T0).finData
  const second = applyCaptureRecords(first, [alipay()], T0)
  expect(second.finData.transactions).toHaveLength(1)
  expect(second.changed).toBe(false)
  expect(second.ackKeys).toContain('k1')
})

test('guesses from app record in same batch', () => {
  const { finData } = applyCaptureRecords(fin(), [alipay(), meituan()], T0 + 60000)
  expect(finData.transactions[0]).toMatchObject({ categoryId: 'food', desc: '美团', categorySource: 'app-guess' })
})

test('app record retained for 10 min', () => {
  expect(applyCaptureRecords(fin(), [meituan()], T0 + 60000).ackKeys).not.toContain('a1')
  expect(applyCaptureRecords(fin(), [meituan()], T0 + 11 * 60000).ackKeys).toContain('a1')
})

test('app record arriving before payment (separate drain) still matches when retained', () => {
  const earlyApp = meituan(T0 - 60000)
  const r1 = applyCaptureRecords(fin(), [earlyApp], T0 - 30000)
  expect(r1.ackKeys).not.toContain('a1')
  // next drain: queue still holds the app record plus the new payment
  const r2 = applyCaptureRecords(r1.finData, [earlyApp, alipay()], T0 + 10000)
  expect(r2.finData.transactions[0].categoryId).toBe('food')
})

test("late companion post upgrades 'none' tx", () => {
  const r1 = applyCaptureRecords(fin(), [alipay()], T0 + 1000)
  expect(r1.finData.transactions[0].categorySource).toBe('none')
  const r2 = applyCaptureRecords(r1.finData, [meituan(T0 + 90000)], T0 + 100000)
  expect(r2.changed).toBe(true)
  expect(r2.finData.transactions[0]).toMatchObject({ categoryId: 'food', desc: '美团', categorySource: 'app-guess' })
})

test('tag sets user category and beats later guess', () => {
  const r1 = applyCaptureRecords(fin(), [alipay()], T0)
  const r2 = applyCaptureRecords(r1.finData, [{ kind: 'tag', key: 't1', alipayKey: 'k1', categoryId: 'transport' }], T0 + 130000)
  expect(r2.finData.transactions[0]).toMatchObject({ categoryId: 'transport', categorySource: 'user' })
  expect(r2.ackKeys).toContain('t1')
  const r3 = applyCaptureRecords(r2.finData, [meituan()], T0 + 140000)
  expect(r3.finData.transactions[0]).toMatchObject({ categoryId: 'transport', categorySource: 'user' })
})

test('tag in same batch as its payment applies', () => {
  const { finData } = applyCaptureRecords(fin(), [{ kind: 'tag', key: 't1', alipayKey: 'k1', categoryId: 'shopping' }, alipay()], T0)
  expect(finData.transactions[0].categoryId).toBe('shopping')
})

test('tag for unknown tx is not acked', () => {
  const r = applyCaptureRecords(fin(), [{ kind: 'tag', key: 't9', alipayKey: 'nope', categoryId: 'food' }], T0)
  expect(r.ackKeys).not.toContain('t9')
  expect(r.changed).toBe(false)
})

test('unparsed alipay goes to captureLog, capped at 50', () => {
  const recs = Array.from({ length: 51 }, (_, i) => alipay(`u${i}`, T0 + i, `营销消息 ${i}`))
  const { finData, ackKeys, changed } = applyCaptureRecords(fin(), recs, T0 + 100)
  expect(changed).toBe(true)
  expect(finData.transactions).toHaveLength(0)
  expect(finData.captureLog).toHaveLength(50)
  expect(finData.captureLog[0]).toEqual({ postedAt: T0 + 50, title: '交易提醒', text: '营销消息 50' })
  expect(ackKeys).toHaveLength(51)
})

test('missing captureLog field is tolerated', () => {
  const { finData } = applyCaptureRecords({ transactions: [], settings: {} }, [alipay('u', T0, 'x')], T0)
  expect(finData.captureLog).toHaveLength(1)
})

// ── syncAlipayCapture orchestration (deps injected) ─────────────────────────

function fakeDeps({ stored = fin(), records = [], promptSetting } = {}) {
  const log = []
  let data = promptSetting === undefined ? stored : { ...stored, settings: { capturePromptEnabled: promptSetting } }
  return {
    log,
    get data() { return data },
    deps: {
      isNative: () => true,
      load: async () => { log.push('load'); return data },
      save: async d => { log.push('save'); data = d },
      drain: async () => { log.push('drain'); return records },
      ack: async keys => { log.push(`ack:${keys.join(',')}`) },
      setWatchedApps: async () => { log.push('watched') },
      setPromptEnabled: async on => { log.push(`prompt:${on}`) },
      notify: () => { log.push('event') },
      now: () => T0 + 1000,
      exclusive: async fn => { log.push('lock'); try { return await fn() } finally { log.push('unlock') } },
    },
  }
}

test('sync saves before acking and fires the change event', async () => {
  const f = fakeDeps({ records: [alipay()] })
  const r = await syncAlipayCapture(f.deps)
  expect(r.added).toBe(1)
  expect(f.data.transactions).toHaveLength(1)
  const i = k => f.log.findIndex(x => x.startsWith(k))
  expect(i('save')).toBeLessThan(i('ack'))
  expect(f.log).toContain('event')
  expect(f.log).toContain('ack:k1')
})

test('sync with nothing new does not save or fire event', async () => {
  const f = fakeDeps({ records: [] })
  await syncAlipayCapture(f.deps)
  expect(f.log).not.toContain('save')
  expect(f.log).not.toContain('event')
})

test('sync pushes prompt setting (default on, respects off)', async () => {
  const on = fakeDeps(); await syncAlipayCapture(on.deps)
  expect(on.log).toContain('prompt:true')
  const off = fakeDeps({ promptSetting: false }); await syncAlipayCapture(off.deps)
  expect(off.log).toContain('prompt:false')
})

test('sync is a no-op before Finance data exists', async () => {
  const f = fakeDeps({ stored: null, records: [alipay()] })
  const r = await syncAlipayCapture(f.deps)
  expect(r.added).toBe(0)
  expect(f.log).not.toContain('drain')
})

test('concurrent syncs share one run', async () => {
  const f = fakeDeps({ records: [alipay()] })
  await Promise.all([syncAlipayCapture(f.deps), syncAlipayCapture(f.deps)])
  expect(f.log.filter(x => x === 'drain')).toHaveLength(1)
})

test('sync runs load, save and ack inside the Drive-sync lock', async () => {
  const f = fakeDeps({ records: [alipay()] })
  await syncAlipayCapture(f.deps)
  const idx = k => f.log.findIndex(x => x.startsWith(k))
  expect(idx('lock')).toBe(0)
  expect(idx('load')).toBeGreaterThan(idx('lock'))
  expect(idx('ack')).toBeLessThan(idx('unlock'))
})

test('save that silently fails is not acked (read-back check)', async () => {
  const f = fakeDeps({ records: [alipay()] })
  f.deps.save = async () => { f.log.push('save') } // Storage.set swallows errors on native
  const r = await syncAlipayCapture(f.deps)
  expect(f.log.some(x => x.startsWith('ack:') && x.includes('k1'))).toBe(false)
  expect(r.added).toBe(0)
})

import { applyUserEdit } from './captureSync.js'

test('manual category change on a live tx marks it user-set, so late guesses skip it', () => {
  const r1 = applyCaptureRecords(fin(), [alipay()], T0 + 1000)
  const tx = r1.finData.transactions[0]
  const patch = applyUserEdit(tx, { ...tx, categoryId: 'health' })
  expect(patch.categorySource).toBe('user')
  const edited = { ...r1.finData, transactions: [{ ...tx, ...patch }] }
  const r2 = applyCaptureRecords(edited, [meituan(T0 + 90000)], T0 + 100000)
  expect(r2.finData.transactions[0]).toMatchObject({ categoryId: 'health', categorySource: 'user' })
})

test('applyUserEdit leaves non-live and unchanged-category edits alone', () => {
  expect(applyUserEdit({ categoryId: 'food' }, { categoryId: 'health' })).not.toHaveProperty('categorySource')
  const live = { source: 'alipay-notif', categoryId: 'other', categorySource: 'none' }
  expect(applyUserEdit(live, { categoryId: 'other', amount: 5 })).not.toHaveProperty('categorySource')
})
