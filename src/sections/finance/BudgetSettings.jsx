/**
 * BudgetSettings.jsx — Finance UI for the overall budgets and Alipay live
 * capture: settings cards (daily/weekly/monthly limits, auto-capture status,
 * prompt toggle, capture log) and the Budgets tab's "This week / This month"
 * meters. Per-category budgets stay in Finance.jsx.
 */

import { useState, useEffect } from 'react'
import { T, S } from '../../theme.js'
import { Toggle } from '../../shared.jsx'
import { isAndroid } from '../../platform.js'
import BudgetMeter from './BudgetMeter.jsx'
import { spendingInPeriod, parseBudgetInput } from './budgetPeriods.js'
import { isCaptureEnabled, openCaptureSettings } from './alipayCapture.js'

const inputStyle = {
  background: T.bg3, border: `1px solid ${T.border}`, borderRadius: 10, padding: '10px 12px',
  color: T.text, fontSize: 14, width: '100%', fontFamily: 'inherit', boxSizing: 'border-box',
}
const titleStyle = { fontWeight: 700, color: T.text2, fontSize: 13 }
const hintStyle = { fontSize: 12, color: T.text4, lineHeight: 1.4 }

const FIELDS = [
  { key: 'dailyBudget', label: 'Daily', hint: 'Shown on Home' },
  { key: 'weeklyBudget', label: 'Weekly', hint: 'Mon–Sun' },
  { key: 'monthlyBudget', label: 'Monthly', hint: 'Calendar month' },
]

export function SpendingBudgetsCard({ settings, sym, onSetSettings }) {
  const [draft, setDraft] = useState(() => Object.fromEntries(FIELDS.map(f => [f.key, settings?.[f.key] ?? ''])))
  useEffect(() => {
    setDraft(Object.fromEntries(FIELDS.map(f => [f.key, settings?.[f.key] ?? ''])))
  }, [settings?.dailyBudget, settings?.weeklyBudget, settings?.monthlyBudget])

  function commit(key) {
    const value = parseBudgetInput(draft[key])
    if (value !== (settings?.[key] ?? null)) onSetSettings({ [key]: value })
    setDraft(d => ({ ...d, [key]: value ?? '' }))
  }

  return (
    <div style={{ ...S.card, padding: 16, marginBottom: 12 }}>
      <div style={{ ...titleStyle, marginBottom: 4 }}>Spending budgets</div>
      <div style={{ ...hintStyle, marginBottom: 12 }}>
        Total spending limits across all categories. Turns amber at 75% and red at 100%. Leave empty for none.
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
        {FIELDS.map(f => (
          <label key={f.key} style={{ display: 'block', minWidth: 0 }}>
            <div style={{ fontSize: 12, color: T.text3, marginBottom: 4 }}>{f.label} ({sym})</div>
            <input inputMode="decimal" value={draft[f.key]} placeholder="—"
              onChange={e => setDraft(d => ({ ...d, [f.key]: e.target.value }))}
              onBlur={() => commit(f.key)}
              onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
              style={inputStyle} />
            <div style={{ fontSize: 11, color: T.text4, marginTop: 4 }}>{f.hint}</div>
          </label>
        ))}
      </div>
    </div>
  )
}

export function AutoCaptureCard({ settings, captureLog, onSetSettings }) {
  const [enabled, setEnabled] = useState(null)
  const [showLog, setShowLog] = useState(false)

  useEffect(() => {
    if (!isAndroid()) return
    const check = () => isCaptureEnabled().then(setEnabled)
    check()
    const onVis = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  if (!isAndroid()) return null
  const promptOn = settings?.capturePromptEnabled !== false
  const log = captureLog || []

  return (
    <div style={{ ...S.card, padding: 16, marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
        <div style={titleStyle}>Alipay auto-capture</div>
        <span style={{ fontSize: 12, fontWeight: 700, color: enabled ? T.good : T.text3 }}>
          {enabled == null ? '…' : enabled ? 'On' : 'Off'}
        </span>
      </div>
      <div style={{ ...hintStyle, marginBottom: 12 }}>
        Logs each Alipay payment from its notification. Superapp only sees which shopping/food/transport
        app posted around the same time — never what those notifications say.
      </div>
      {!enabled && (
        <button onClick={openCaptureSettings} style={{
          width: '100%', background: T.finance, border: 'none', borderRadius: 10, padding: 12,
          color: '#0a0e15', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', marginBottom: 12,
        }}>Turn on (allow notification access)</button>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 8 }}>
        <div style={{ fontSize: 13, color: T.text2 }}>Ask me when it can't tell what a payment was</div>
        <Toggle on={promptOn} color={T.finance} onChange={on => onSetSettings({ capturePromptEnabled: on })} />
      </div>
      <button onClick={() => setShowLog(s => !s)} style={{
        background: 'none', border: 'none', padding: 0, color: T.text3, fontSize: 12,
        cursor: 'pointer', fontFamily: 'inherit',
      }}>{showLog ? '▾' : '▸'} Capture log ({log.length})</button>
      {showLog && (
        <div style={{ marginTop: 8 }}>
          {log.length === 0 && <div style={hintStyle}>Alipay notifications Superapp couldn't read will show up here.</div>}
          {log.map((e, i) => (
            <div key={`${e.postedAt}-${i}`} style={{ borderTop: `1px solid ${T.border}`, padding: '6px 0', fontSize: 12 }}>
              <div className="mono" style={{ color: T.text4 }}>{new Date(e.postedAt).toLocaleString()}</div>
              <div style={{ color: T.text2 }}>{e.title}</div>
              <div style={{ color: T.text3, wordBreak: 'break-word' }}>{e.text}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function OverallBudgets({ transactions, settings, fmt }) {
  const now = new Date()
  const week = settings?.weeklyBudget, month = settings?.monthlyBudget
  return (
    <div style={{ marginBottom: 14 }}>
      {week > 0 && <BudgetMeter label="This week" spent={spendingInPeriod(transactions, 'week', now)} limit={week} fmt={fmt} />}
      {month > 0 && <BudgetMeter label="This month" spent={spendingInPeriod(transactions, 'month', now)} limit={month} fmt={fmt} />}
      {!(week > 0 && month > 0) && (
        <div style={{ ...hintStyle, marginBottom: 4 }}>Set weekly/monthly budgets in Settings.</div>
      )}
    </div>
  )
}
