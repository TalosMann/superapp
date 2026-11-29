/**
 * App.jsx — Personal super-app shell.
 *
 * Stage 5: Home, Timetable, Finance, Nutrition, Goals, and Gym all built.
 * Stage 6: app-wide PIN lock + SQLCipher encryption-at-rest (see
 * LockScreen.jsx, migration.js, pinAuth.js for the actual mechanics and
 * their honest limits — no biometric yet, PIN is an access gate not
 * independent crypto, deliberately deferred per the Stage 6 changelog).
 */

import { useState, useEffect, useRef } from 'react'
import { App as CapApp } from '@capacitor/app'
import { T, S } from './theme.js'
import Icon from './Icon.jsx'
import Home from './sections/Home.jsx'
import Nutrition from './sections/Nutrition.jsx'
import Timetable from './sections/timetable/Timetable.jsx'
import Goals from './sections/goals/Goals.jsx'
import Gym from './sections/gym/Gym.jsx'
import Finance from './sections/finance/Finance.jsx'
import Analysis from './sections/Analysis.jsx'
import LockScreen from './LockScreen.jsx'
import { completeAuth, runResumeSync } from './syncEngine.js'
import { isAndroid } from './platform.js'
import { syncAlipayCapture } from './sections/finance/captureSync.js'

const TABS = [
  { id: 'home',      label: 'Home',      icon: 'dashboard', color: T.accent    },
  { id: 'timetable', label: 'Timetable', icon: 'calendar',  color: T.timetable },
  { id: 'finance',   label: 'Finance',   icon: 'wallet',    color: T.finance   },
  { id: 'nutrition', label: 'Nutrition', icon: 'fork',      color: T.nutrition },
  { id: 'gym',       label: 'Gym',       icon: 'dumbbell',  color: T.gym       },
  { id: 'goals',     label: 'Goals',     icon: 'target',    color: T.goals     },
  { id: 'analysis',  label: 'Analysis',  icon: 'sparkle',   color: T.analysis  },
]

const BUILT_TABS = ['home', 'timetable', 'finance', 'nutrition', 'goals', 'gym', 'analysis']
const LOCK_TIMEOUT_MS = 60 * 60_000 // re-lock after 1hr in the background

export default function App() {
  const [tab, setTab] = useState('home')
  const [financeTab, setFinanceTab] = useState(null) // Finance sub-tab to open on next mount
  const navigate = (to, sub) => { setFinanceTab(sub || null); setTab(to) }
  const onNative = isAndroid()
  // Web/dev: never locked at all (matches existing storage.js bypass pattern).
  const [unlocked, setUnlocked] = useState(!onNative)
  const bgTimestamp = useRef(null)

  useEffect(() => {
    if (!onNative) return
    const sub = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) {
        bgTimestamp.current = Date.now()
      } else {
        if (bgTimestamp.current && Date.now() - bgTimestamp.current > LOCK_TIMEOUT_MS) {
          setUnlocked(false)
        }
        const relocking = bgTimestamp.current && Date.now() - bgTimestamp.current > LOCK_TIMEOUT_MS
        bgTimestamp.current = null
        runResumeSync()
        // Locked storage can't be written; the unlock effect below syncs instead.
        if (!relocking) syncAlipayCapture()
      }
    })
    return () => { sub.then(h => h.remove()).catch(() => {}) }
  }, [onNative])

  // OAuth redirect (com.superapp.app:/oauth2redirect) lands here via
  // Capacitor's deep-link handling — see AndroidManifest.xml's intent-filter.
  useEffect(() => {
    if (!onNative) return
    const sub = CapApp.addListener('appUrlOpen', ({ url }) => { completeAuth(url) })
    return () => { sub.then(h => h.remove()).catch(() => {}) }
  }, [onNative])

  // Alipay live capture: drain queued notifications once storage is unlocked.
  useEffect(() => { if (unlocked) syncAlipayCapture() }, [unlocked])

  useEffect(() => {
    if (onNative) return
    const onVisible = () => { if (document.visibilityState === 'visible') runResumeSync() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [onNative])

  if (onNative && !unlocked) {
    return <LockScreen onUnlock={() => setUnlocked(true)} />
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: T.bg }}>
      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        {tab === 'home'      && <Home onNavigate={navigate} />}
        {tab === 'timetable' && <Timetable />}
        {tab === 'finance'   && <Finance initialTab={financeTab} />}
        {tab === 'nutrition' && <Nutrition />}
        {tab === 'gym'       && <Gym />}
        {tab === 'goals'     && <Goals />}
        {tab === 'analysis'  && <Analysis />}
        {!BUILT_TABS.includes(tab) && <Stub tab={tab} />}
      </div>

      <div style={{
        display: 'flex', flexShrink: 0, background: T.bg2,
        borderTop: `1px solid ${T.border}`,
        paddingBottom: 'env(safe-area-inset-bottom, 0)',
      }}>
        {TABS.map(t => {
          const active = tab === t.id
          return (
            <button key={t.id} onClick={() => navigate(t.id)} style={{
              flex: 1, background: 'transparent', border: 'none',
              padding: '10px 4px 8px', cursor: 'pointer', fontFamily: 'inherit',
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3,
              color: active ? t.color : T.text4,
              transition: 'color .15s',
            }}>
              <Icon name={t.icon} size={22} stroke={active ? 2.2 : 1.8} />
              <div style={{
                fontSize: 10, fontWeight: active ? 700 : 500,
                letterSpacing: '.02em',
              }}>{t.label}</div>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Stub({ tab }) {
  const t = TABS.find(x => x.id === tab)
  return (
    <div style={S.screen}>
      <div style={S.header}>
        <div style={S.headerTitle}>{t.label}</div>
      </div>
      <div style={{
        flex: 1, display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', padding: 40, gap: 16,
      }}>
        <div style={{ color: t.color }}>
          <Icon name={t.icon} size={56} stroke={1.5} />
        </div>
        <div style={{ fontSize: 18, fontWeight: 700, color: T.text }}>{t.label} module</div>
        <div style={{ fontSize: 14, color: T.text3, textAlign: 'center', maxWidth: 280, lineHeight: 1.5 }}>
          Coming in a future build stage.
        </div>
      </div>
    </div>
  )
}
