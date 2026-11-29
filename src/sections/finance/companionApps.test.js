import { test, expect } from 'vitest'
import { inferCategory } from './companionApps.js'

const pay = Date.parse('2026-11-28T11:53:00+08:00')
const m = s => pay + s * 1000

test('美团 same minute -> food', () => {
  expect(inferCategory(pay, [{ pkg: 'com.sankuai.meituan', postedAt: m(20) }])).toEqual({ categoryId: 'food', desc: '美团' })
})

test('window edges are inclusive', () => {
  expect(inferCategory(pay, [{ pkg: 'com.sankuai.meituan', postedAt: m(-300) }])).not.toBeNull()
  expect(inferCategory(pay, [{ pkg: 'com.sankuai.meituan', postedAt: m(120) }])).not.toBeNull()
})

test('outside window -> null', () => {
  expect(inferCategory(pay, [{ pkg: 'com.sankuai.meituan', postedAt: m(-301) }])).toBeNull()
  expect(inferCategory(pay, [{ pkg: 'com.sankuai.meituan', postedAt: m(121) }])).toBeNull()
})

test('nearest wins', () => {
  expect(inferCategory(pay, [
    { pkg: 'com.sdu.didi.psnger', postedAt: m(-180) },
    { pkg: 'com.taobao.taobao', postedAt: m(30) },
  ]).categoryId).toBe('shopping')
})

test('unknown package ignored', () => {
  expect(inferCategory(pay, [{ pkg: 'com.reddit.frontpage', postedAt: m(5) }])).toBeNull()
})
