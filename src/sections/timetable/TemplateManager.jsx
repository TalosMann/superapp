/**
 * TemplateManager.jsx — Browse, apply, save, and delete weekly templates.
 *
 * Opened from Timetable settings. Shows built-in defaults (apply-only) and
 * user-saved templates (apply + delete), plus a "Save current timetable"
 * field. Applying REPLACES the current weekly events (one-off temp events are
 * untouched) — confirmed via a dialog. All mutations happen through parent
 * callbacks; this component only owns local input + confirm state.
 */

import { useState } from 'react'
import { T, S } from '../../theme.js'
import { Modal, Confirm } from '../../shared.jsx'
import Icon from '../../Icon.jsx'
import { CATEGORY_BY_ID, templateBlockCount } from './data.js'

export default function TemplateManager({
  templates,        // combined list: built-ins first, then user templates
  currentCount,     // number of current permanent (weekly) events
  onApply,          // (template) => void — replaces current weekly events
  onSaveNew,        // (name) => void
  onDelete,         // (template) => void
  onClose,
}) {
  const [name, setName] = useState('')
  const [applyTarget, setApplyTarget] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [savedFlash, setSavedFlash] = useState(false)

  const trimmed = name.trim()
  const canSave = trimmed.length > 0 && currentCount > 0

  function handleSave() {
    if (!canSave) return
    onSaveNew(trimmed)
    setName('')
    setSavedFlash(true)
    setTimeout(() => setSavedFlash(false), 1800)
  }

  return (
    <Modal title="Timetable templates" onClose={onClose} accent={T.timetable}>
      {/* Save current */}
      <label style={S.label}>Save current timetable</label>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          style={{ ...S.input, flex: 1, marginBottom: 0 }}
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder="Template name"
          maxLength={40}
        />
        <button onClick={handleSave} disabled={!canSave} style={{
          background: T.timetable, color: '#0a0e15', border: 'none',
          borderRadius: 10, padding: '0 16px', fontSize: 14, fontWeight: 700,
          cursor: canSave ? 'pointer' : 'default', fontFamily: 'inherit',
          opacity: canSave ? 1 : 0.4, flexShrink: 0,
        }}>Save</button>
      </div>
      <div style={{ fontSize: 12, color: savedFlash ? T.good : T.text3, marginTop: 6, minHeight: 16, lineHeight: 1.4 }}>
        {savedFlash
          ? 'Saved.'
          : currentCount > 0
            ? `Snapshots your ${currentCount} weekly event${currentCount === 1 ? '' : 's'} (one-offs excluded).`
            : 'Add some weekly events first, then you can save them as a template.'}
      </div>

      {/* Template list */}
      <label style={{ ...S.label, marginTop: 18 }}>Apply a template</label>
      <div style={{ fontSize: 12, color: T.text3, marginBottom: 10, lineHeight: 1.4 }}>
        Applying replaces your weekly events. One-off events are kept.
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {templates.map(tpl => (
          <TemplateRow
            key={tpl.id}
            tpl={tpl}
            onApply={() => setApplyTarget(tpl)}
            onDelete={tpl.builtin ? null : () => setDeleteTarget(tpl)}
          />
        ))}
      </div>

      {/* Confirms */}
      {applyTarget && (
        <Confirm
          title="Replace timetable?"
          message={
            currentCount > 0
              ? `Replace your weekly timetable with "${applyTarget.name}"? This clears your current ${currentCount} weekly event${currentCount === 1 ? '' : 's'}. One-off events are kept.`
              : `Apply "${applyTarget.name}" to your timetable? One-off events are kept.`
          }
          confirmLabel="Replace"
          danger
          onCancel={() => setApplyTarget(null)}
          onConfirm={() => { onApply(applyTarget); setApplyTarget(null) }}
        />
      )}
      {deleteTarget && (
        <Confirm
          title="Delete template?"
          message={`Delete the saved template "${deleteTarget.name}"? This can't be undone.`}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => { onDelete(deleteTarget); setDeleteTarget(null) }}
        />
      )}
    </Modal>
  )
}

// ── Single template row ───────────────────────────────────────────────────────

function TemplateRow({ tpl, onApply, onDelete }) {
  const blocks = templateBlockCount(tpl)
  const eventCount = tpl.events?.length || 0
  // A small color strip from the distinct categories used, for quick visual ID.
  const cats = [...new Set((tpl.events || []).map(e => e.category))].slice(0, 6)

  return (
    <div style={{
      background: T.bg3, border: `1px solid ${T.border}`, borderRadius: 12,
      padding: 12, display: 'flex', alignItems: 'center', gap: 12,
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {tpl.name}
          </div>
          <span style={{
            fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em',
            color: tpl.builtin ? T.text3 : T.timetable,
            border: `1px solid ${tpl.builtin ? T.border : T.timetable}`,
            borderRadius: 6, padding: '1px 6px', flexShrink: 0,
          }}>{tpl.builtin ? 'Default' : 'Saved'}</span>
        </div>
        <div style={{ fontSize: 12, color: T.text3, marginTop: 3 }}>
          {blocks} block{blocks === 1 ? '' : 's'} · {eventCount} event{eventCount === 1 ? '' : 's'}/week
        </div>
        <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
          {cats.map(c => (
            <div key={c} title={CATEGORY_BY_ID[c]?.label || c} style={{
              width: 14, height: 6, borderRadius: 3,
              background: CATEGORY_BY_ID[c]?.color || T.text4,
            }} />
          ))}
        </div>
      </div>

      <button onClick={onApply} style={{
        background: 'transparent', color: T.timetable,
        border: `1px solid ${T.timetable}`, borderRadius: 9,
        padding: '8px 14px', fontSize: 13, fontWeight: 700,
        cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0,
      }}>Apply</button>

      {onDelete && (
        <button onClick={onDelete} style={{
          background: 'transparent', border: 'none', color: T.text3,
          cursor: 'pointer', padding: 4, flexShrink: 0, display: 'flex',
        }} title="Delete template">
          <Icon name="trash" size={18} />
        </button>
      )}
    </div>
  )
}
