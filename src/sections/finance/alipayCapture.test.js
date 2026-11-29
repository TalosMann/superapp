import { test, expect } from 'vitest'
import { parseAlipayNotification } from './alipayCapture.js'

const t0 = Date.parse('2026-11-28T11:53:00+08:00')
const rec = text => ({ key: 'k1', postedAt: t0, title: '交易提醒', text, bigText: '' })

test('real sample', () => {
  expect(parseAlipayNotification(rec('你有一笔29.46元的支出，点击领取2个支付宝积分。')))
    .toEqual({ key: 'k1', amount: 29.46, capturedAt: t0 })
})

test('thousands separators (ascii and full-width)', () => {
  expect(parseAlipayNotification(rec('你有一笔1,280.00元的支出')).amount).toBe(1280)
  expect(parseAlipayNotification(rec('你有一笔1，280.00元的支出')).amount).toBe(1280)
})

test('amount found in bigText', () => {
  expect(parseAlipayNotification({ ...rec(''), bigText: '你有一笔8.00元的支出' }).amount).toBe(8)
})

test('income and marketing are ignored', () => {
  expect(parseAlipayNotification(rec('你有一笔50.00元的收入'))).toBeNull()
  expect(parseAlipayNotification(rec('送你一个红包，点击领取'))).toBeNull()
})

test('missing fields do not throw', () => {
  expect(parseAlipayNotification({ key: 'k', postedAt: t0 })).toBeNull()
})
