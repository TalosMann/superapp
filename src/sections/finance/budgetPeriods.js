/**
 * budgetPeriods.js — local-time spending math for the overall daily /
 * weekly / monthly budgets (FIN_DATA.settings.dailyBudget etc).
 *
 * Everything here uses LOCAL date getters. utils.js's todayStr/weekStart use
 * toISOString() (UTC), which in China (UTC+8) puts anything before 8am on
 * the previous day — fine for some legacy uses, wrong for a daily meter.
 *
 * Weeks start Monday. Thresholds: warn at >= 75% of the limit, over at >= 100%.
 */

const pad = n => String(n).padStart(2, '0')

export function localDateStr(d) {
  const date = d instanceof Date ? d : new Date(d)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Inclusive { start, end } as YYYY-MM-DD for the period containing `now`. */
export function periodRange(period, now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate()
  if (period === 'day') {
    const s = localDateStr(now)
    return { start: s, end: s }
  }
  if (period === 'week') {
    const offset = (now.getDay() + 6) % 7 // Monday = 0
    return {
      start: localDateStr(new Date(y, m, d - offset)),
      end: localDateStr(new Date(y, m, d - offset + 6)),
    }
  }
  if (period === 'month') {
    return { start: localDateStr(new Date(y, m, 1)), end: localDateStr(new Date(y, m + 1, 0)) }
  }
  throw new Error(`Unknown period: ${period}`)
}

/** Sum of expense amounts (every source) whose date falls in the period. */
export function spendingInPeriod(transactions, period, now = new Date()) {
  const { start, end } = periodRange(period, now)
  let sum = 0
  for (const t of transactions || []) {
    if (t.type === 'expense' && t.date >= start && t.date <= end) sum += t.amount
  }
  return Math.round(sum * 100) / 100
}

export const WARN_PCT = 75

/** null when no limit is set; pct is uncapped so callers can say "over". */
export function budgetStatus(spent, limit) {
  if (!limit || limit <= 0) return null
  const pct = (spent / limit) * 100
  const state = pct >= 100 ? 'over' : pct >= WARN_PCT ? 'warn' : 'ok'
  return { pct, state, remaining: Math.round((limit - spent) * 100) / 100 }
}

/** Settings input -> positive number, or null (= no budget). */
export function parseBudgetInput(str) {
  const n = parseFloat(String(str ?? '').replace(/[,，\s]/g, ''))
  return isNaN(n) || n <= 0 ? null : n
}
