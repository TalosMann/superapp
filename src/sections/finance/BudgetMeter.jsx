/**
 * BudgetMeter — animated spending bar shared by the Home daily card and the
 * Finance tab's weekly/monthly rows. Green < 75%, amber >= 75%, red >= 100%.
 */

import { T } from '../../theme.js'
import { budgetStatus } from './budgetPeriods.js'

const STATE_COLOR = { ok: T.good, warn: T.warn, over: T.bad }

export default function BudgetMeter({ label, spent, limit, fmt, sub, onClick }) {
  const status = budgetStatus(spent, limit)
  if (!status) return null
  const color = STATE_COLOR[status.state]
  const width = Math.min(status.pct, 100)
  const Wrapper = onClick ? 'button' : 'div'

  return (
    <Wrapper onClick={onClick} style={{
      display: 'block', width: '100%', textAlign: 'left', font: 'inherit', color: 'inherit',
      background: T.bg2, border: `1px solid ${status.state === 'ok' ? T.border : color + '66'}`,
      borderRadius: 14, padding: 14, marginBottom: 10, cursor: onClick ? 'pointer' : 'default',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8, gap: 8 }}>
        {label && <div style={{ fontSize: 13, fontWeight: 700, color: T.text2 }}>{label}</div>}
        <div className="mono" style={{ fontSize: 13, color: T.text, marginLeft: 'auto' }}>
          <span style={{ color, fontWeight: 700 }}>{fmt(spent)}</span>
          <span style={{ color: T.text3 }}> / {fmt(limit)}</span>
        </div>
      </div>
      <div role="meter" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={spent}
        style={{ height: 10, borderRadius: 6, background: T.bg3, overflow: 'hidden' }}>
        <div style={{
          height: '100%', width: `${width}%`, background: color, borderRadius: 6,
          transition: 'width 0.6s ease, background-color 0.3s ease',
        }} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 12, gap: 8 }}>
        {status.state === 'over'
          ? <span style={{ color: T.bad, fontWeight: 700 }}>{fmt(-status.remaining)} over</span>
          : <span style={{ color: T.text2 }}>{fmt(status.remaining)} left</span>}
        {sub && <span style={{ color: T.text3, textAlign: 'right' }}>{sub}</span>}
      </div>
    </Wrapper>
  )
}
