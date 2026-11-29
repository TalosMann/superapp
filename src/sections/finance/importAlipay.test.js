import { test, expect } from 'vitest'
import { buildImportTransactions } from './importAlipay.js'

const row = (time, amount, extra = {}) => ({
  date: time.slice(0, 10),
  timestamp: new Date(time.replace(' ', 'T')).getTime(),
  desc: 'Meituan order', amount, type: 'expense', rawCategory: '餐饮', account: '',
  sourceKey: `alipay|${time}|${amount}|x`, ...extra,
})
const assignment = new Map([['餐饮', 'food']])
const live = (extra = {}) => ({
  id: 'tx1', date: '2026-11-28', desc: 'Alipay payment', amount: 29.46, type: 'expense',
  source: 'alipay-notif', capturedAt: Date.parse('2026-11-28T11:53:10+08:00'),
  categoryId: 'other', categorySource: 'none', ...extra,
})

test('matches live tx within 10 min', () => {
  const r = buildImportTransactions([row('2026-11-28 11:53:00', 29.46)], assignment, [live()])
  expect(r.toInsert).toHaveLength(0)
  expect(r.upgrades).toHaveLength(1)
  expect(r.upgrades[0].id).toBe('tx1')
  expect(r.upgrades[0].patch).toEqual({
    sourceKey: 'alipay|2026-11-28 11:53:00|29.46|x', desc: 'Meituan order',
    source: 'alipay', reconciled: true, categoryId: 'food', categorySource: 'csv',
  })
})

test('keeps user category', () => {
  const r = buildImportTransactions([row('2026-11-28 11:53:00', 29.46)], assignment, [live({ categorySource: 'user', categoryId: 'transport' })])
  expect(r.upgrades[0].patch).not.toHaveProperty('categoryId')
  expect(r.upgrades[0].patch).not.toHaveProperty('categorySource')
})

test('11 min apart inserts', () => {
  const r = buildImportTransactions([row('2026-11-28 11:42:05', 29.46)], assignment, [live()])
  expect(r.upgrades).toHaveLength(0)
  expect(r.toInsert).toHaveLength(1)
})

test('amount mismatch inserts', () => {
  const r = buildImportTransactions([row('2026-11-28 11:53:00', 29.47)], assignment, [live()])
  expect(r.upgrades).toHaveLength(0)
  expect(r.toInsert).toHaveLength(1)
})

test('income rows never match live expenses', () => {
  const r = buildImportTransactions([row('2026-11-28 11:53:00', 29.46, { type: 'income' })], assignment, [live()])
  expect(r.upgrades).toHaveLength(0)
})

test('closest of two rows wins', () => {
  const rows = [row('2026-11-28 11:50:00', 29.46, { sourceKey: 'a' }), row('2026-11-28 11:53:00', 29.46, { sourceKey: 'b' })]
  const r = buildImportTransactions(rows, assignment, [live()])
  expect(r.upgrades).toHaveLength(1)
  expect(r.upgrades[0].patch.sourceKey).toBe('b')
  expect(r.toInsert.map(t => t.sourceKey)).toEqual(['a'])
})

test('one live tx is consumed once even if rows come in far-first order', () => {
  const rows = [row('2026-11-28 11:53:00', 29.46, { sourceKey: 'b' }), row('2026-11-28 11:50:00', 29.46, { sourceKey: 'a' })]
  const r = buildImportTransactions(rows, assignment, [live()])
  expect(r.upgrades).toHaveLength(1)
  expect(r.upgrades[0].patch.sourceKey).toBe('b')
  expect(r.toInsert).toHaveLength(1)
})

test('re-import after reconcile is skipped', () => {
  const first = buildImportTransactions([row('2026-11-28 11:53:00', 29.46)], assignment, [live()])
  const merged = { ...live(), ...first.upgrades[0].patch }
  const r = buildImportTransactions([row('2026-11-28 11:53:00', 29.46)], assignment, [merged])
  expect(r.skipped).toBe(1)
  expect(r.upgrades).toHaveLength(0)
  expect(r.toInsert).toHaveLength(0)
})
