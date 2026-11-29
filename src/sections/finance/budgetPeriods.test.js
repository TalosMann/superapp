import { test, expect } from 'vitest'
import { localDateStr, periodRange, spendingInPeriod, budgetStatus } from './budgetPeriods.js'

const at = s => new Date(s) // ISO with +08:00

test('localDateStr uses local date before 8am', () => {
  expect(localDateStr(at('2026-11-28T07:30:00+08:00'))).toBe('2026-11-28')
})

test('localDateStr accepts epoch ms', () => {
  expect(localDateStr(Date.parse('2026-11-28T07:30:00+08:00'))).toBe('2026-11-28')
})

test('week starts Monday; Sunday belongs to previous Monday', () => {
  expect(periodRange('week', at('2026-11-29T10:00:00+08:00'))).toEqual({ start: '2026-11-23', end: '2026-11-29' })
})

test('week range on a Monday', () => {
  expect(periodRange('week', at('2026-11-23T00:10:00+08:00'))).toEqual({ start: '2026-11-23', end: '2026-11-29' })
})

test('day range', () => {
  expect(periodRange('day', at('2026-11-29T10:00:00+08:00'))).toEqual({ start: '2026-11-29', end: '2026-11-29' })
})

test('month range', () => {
  expect(periodRange('month', at('2026-11-29T10:00:00+08:00'))).toEqual({ start: '2026-11-01', end: '2026-11-30' })
})

test('spendingInPeriod sums expenses only', () => {
  const tx = [
    { date: '2026-11-29', amount: 30, type: 'expense' },
    { date: '2026-11-29', amount: 500, type: 'income' },
    { date: '2026-11-28', amount: 20, type: 'expense' },
    { date: '2026-11-22', amount: 99, type: 'expense' },
  ]
  const now = at('2026-11-29T10:00:00+08:00')
  expect(spendingInPeriod(tx, 'day', now)).toBe(30)
  expect(spendingInPeriod(tx, 'week', now)).toBe(50)
  expect(spendingInPeriod(tx, 'month', now)).toBe(149)
})

test('budgetStatus thresholds', () => {
  expect(budgetStatus(74, 100).state).toBe('ok')
  expect(budgetStatus(75, 100).state).toBe('warn')
  expect(budgetStatus(100, 100)).toEqual({ pct: 100, state: 'over', remaining: 0 })
  expect(budgetStatus(120, 100)).toEqual({ pct: 120, state: 'over', remaining: -20 })
  expect(budgetStatus(10, null)).toBeNull()
  expect(budgetStatus(10, 0)).toBeNull()
})

import { parseBudgetInput } from './budgetPeriods.js'
test('parseBudgetInput: empty/invalid/non-positive -> null, numbers kept', () => {
  expect(parseBudgetInput('')).toBeNull()
  expect(parseBudgetInput('  ')).toBeNull()
  expect(parseBudgetInput('abc')).toBeNull()
  expect(parseBudgetInput('0')).toBeNull()
  expect(parseBudgetInput('-5')).toBeNull()
  expect(parseBudgetInput('150')).toBe(150)
  expect(parseBudgetInput(' 99.5 ')).toBe(99.5)
  expect(parseBudgetInput('1,500')).toBe(1500)
})
