import { test, expect } from 'vitest'
import { txFormInitial } from './FinanceModals.jsx'

const cats = [{ id: 'income' }, { id: 'food' }, { id: 'other' }]

test('new transaction defaults to the LOCAL date (before 8am in China)', () => {
  const f = txFormInitial(null, cats, new Date('2026-11-28T07:30:00+08:00'))
  expect(f.date).toBe('2026-11-28')
  expect(f.categoryId).toBe('food')
  expect(f.amount).toBe('')
})

test('editing pre-fills the form from the transaction', () => {
  const tx = { date: '2026-11-27', desc: 'Alipay payment', amount: 29.46, type: 'expense', categoryId: 'other', tags: ['alipay', 'live'] }
  expect(txFormInitial(tx, cats, new Date())).toEqual({
    date: '2026-11-27', desc: 'Alipay payment', amount: '29.46', type: 'expense', categoryId: 'other', tags: 'alipay, live',
  })
})
