import { test, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import BudgetMeter from './BudgetMeter.jsx'
import { T } from '../../theme.js'

const fmt = n => `¥${Number(n).toFixed(2)}`
const html = (spent, limit, extra = {}) => renderToStaticMarkup(<BudgetMeter spent={spent} limit={limit} fmt={fmt} {...extra} />)

test('green under 75% with remaining shown', () => {
  const h = html(86, 150, { sub: 'last: ¥29.46 at 11:53' })
  expect(h).toContain(`background:${T.good}`)
  expect(h).toContain('¥64.00 left')
  expect(h).toContain('last: ¥29.46 at 11:53')
  expect(h).toContain('width:57.3')
})

test('amber at 80%', () => {
  expect(html(120, 150)).toContain(`background:${T.warn}`)
})

test('red, full bar and "over" past the limit', () => {
  const h = html(170, 150)
  expect(h).toContain(`background:${T.bad}`)
  expect(h).toContain('width:100%')
  expect(h).toContain('¥20.00 over')
})

test('renders nothing without a limit', () => {
  expect(html(10, null)).toBe('')
})
