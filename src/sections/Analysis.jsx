/**
 * Analysis.jsx — Chat-style page where Claude answers questions using a
 * snapshot of the person's own app data (finance, nutrition, timetable,
 * gym, goals) as context. See src/analysisContext.js for exactly what's
 * included/excluded, and src/claudeApi.js for the request itself.
 *
 * Ephemeral by design — no chat history is persisted. App.jsx renders tabs
 * conditionally ({tab === 'x' && <X/>}, not display:none), so leaving this
 * tab unmounts it and coming back remounts fresh — that's what makes "reset
 * every visit" true with no extra code.
 *
 * The data context is built once on mount (not per-keystroke) and reused
 * unchanged across a conversation's turns, both for round-trip cost (it's
 * marked cache_control:ephemeral in claudeApi.js) and simplicity. The
 * "Refresh data" button lets you pull in edits made in another tab without
 * losing the conversation, which navigating away and back would do.
 */

import { useState, useEffect, useRef } from 'react'
import { T, S } from '../theme.js'
import { EmptyState } from '../shared.jsx'
import Icon from '../Icon.jsx'
import { getGlobalSettings } from '../settings.js'
import { buildAnalysisContext } from '../analysisContext.js'
import { askAnalysis } from '../claudeApi.js'

const EXAMPLE_PROMPTS = [
  'How can I reduce my grocery spending while keeping my calorie deficit?',
  'What are my biggest spending categories this month?',
  'Am I hitting my protein targets most days this week?',
]

export default function Analysis() {
  const [ready, setReady] = useState(false)
  const [configured, setConfigured] = useState(false)
  const [apiKey, setApiKey] = useState('')
  const [messages, setMessages] = useState([]) // [{role:'user'|'assistant', content}]
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState(null)
  const [refreshedJustNow, setRefreshedJustNow] = useState(false)
  const contextRef = useRef(null)
  const scrollRef = useRef(null)

  useEffect(() => {
    (async () => {
      const settings = await getGlobalSettings()
      const isConfigured = settings.claudeEnabled && !!settings.claudeApiKey
      setConfigured(isConfigured)
      setApiKey(settings.claudeApiKey)
      if (isConfigured) contextRef.current = JSON.stringify(await buildAnalysisContext())
      setReady(true)
    })()
  }, [])

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  }, [messages, sending])

  async function refreshData() {
    contextRef.current = JSON.stringify(await buildAnalysisContext())
    setRefreshedJustNow(true)
    setTimeout(() => setRefreshedJustNow(false), 2000)
  }

  async function send(text) {
    const trimmed = text.trim()
    if (!trimmed || sending) return
    setError(null)
    const nextMessages = [...messages, { role: 'user', content: trimmed }]
    setMessages(nextMessages)
    setInput('')
    setSending(true)
    const result = await askAnalysis(nextMessages, contextRef.current, apiKey)
    setSending(false)
    if (result.ok) setMessages(m => [...m, { role: 'assistant', content: result.text }])
    else setError(result.error)
  }

  if (!ready) return <div style={S.screen} />

  if (!configured) {
    return (
      <div style={S.screen}>
        <div style={S.header}><div style={S.headerTitle}>Analysis</div></div>
        <EmptyState icon="sparkle" title="Set up Claude first"
          hint="Add your Claude API key in Home → Settings to ask questions about your data." />
      </div>
    )
  }

  return (
    <div style={S.screen}>
      <div style={S.header}>
        <div style={S.headerTitle}>Analysis</div>
        <button onClick={refreshData} style={S.iconBtn} title="Refresh data">
          <Icon name="history" size={20} color={refreshedJustNow ? T.good : T.text2} />
        </button>
      </div>

      <div ref={scrollRef} style={{ flex: 1, overflowY: 'auto', padding: '4px 16px' }}>
        {messages.length === 0 ? (
          <div style={{ padding: '20px 4px' }}>
            <div style={{ color: T.text3, fontSize: 13, marginBottom: 14, lineHeight: 1.5 }}>
              Ask Claude anything about your finance, nutrition, timetable, gym, or goals data.
            </div>
            {EXAMPLE_PROMPTS.map((p, i) => (
              <button key={i} onClick={() => setInput(p)} style={{
                display: 'block', width: '100%', textAlign: 'left', background: T.bg2,
                border: `1px solid ${T.border}`, borderRadius: 12, padding: 12,
                color: T.text2, fontSize: 13, marginBottom: 8, cursor: 'pointer', fontFamily: 'inherit',
              }}>{p}</button>
            ))}
          </div>
        ) : (
          messages.map((m, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start', marginBottom: 10 }}>
              <div style={{
                maxWidth: '85%', padding: '10px 14px', borderRadius: 14,
                background: m.role === 'user' ? T.accent : T.bg2,
                color: m.role === 'user' ? '#031018' : T.text,
                border: m.role === 'user' ? 'none' : `1px solid ${T.border}`,
                fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-wrap',
              }}>{m.content}</div>
            </div>
          ))
        )}
        {sending && (
          <div style={{ display: 'flex', justifyContent: 'flex-start', marginBottom: 10 }}>
            <div style={{
              padding: '10px 14px', borderRadius: 14, background: T.bg2,
              border: `1px solid ${T.border}`, color: T.text3, fontSize: 14,
            }}>Thinking…</div>
          </div>
        )}
        {error && <div style={{ color: T.bad, fontSize: 13, padding: '8px 4px' }}>Error: {error}</div>}
      </div>

      <div style={{ display: 'flex', gap: 8, padding: '10px 16px', borderTop: `1px solid ${T.border}`, flexShrink: 0 }}>
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input) } }}
          placeholder="Ask about your data…"
          style={{ ...S.input, flex: 1, width: 'auto' }}
        />
        <button onClick={() => send(input)} disabled={sending || !input.trim()} style={{
          background: T.accent, border: 'none', borderRadius: 10, padding: '0 18px',
          color: '#031018', fontSize: 14, fontWeight: 700, cursor: sending ? 'wait' : 'pointer',
          fontFamily: 'inherit', opacity: sending || !input.trim() ? 0.6 : 1,
        }}>Send</button>
      </div>
    </div>
  )
}
