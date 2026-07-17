/**
 * data.js — Timetable constants + template definitions.
 *
 * Categories are the explicit organizing dimension for events. Each category
 * has a default color; events inherit it but can override. Category keywords
 * power the smart title → category suggestion at add time.
 */

import { uid } from '../../utils.js'

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

// Short labels for the day strip (mobile-friendly)
export const DAY_SHORT = {
  Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu',
  Friday: 'Fri', Saturday: 'Sat', Sunday: 'Sun',
}

// Capacitor LocalNotifications uses Sunday=1 … Saturday=7
export const DAY_WEEKDAY = {
  Sunday: 1, Monday: 2, Tuesday: 3, Wednesday: 4,
  Thursday: 5, Friday: 6, Saturday: 7,
}

// ── Categories ───────────────────────────────────────────────────────────────

/**
 * Each category: id, label shown to user, color used for cards/notifications,
 * and a list of title keywords that trigger a smart suggestion.
 */
export const CATEGORIES = [
  { id: 'class',    label: 'Class',    color: '#818CF8', keywords: ['schola', 'nova', 'lecture', 'seminar', 'tutorial', 'class'] },
  { id: 'study',    label: 'Study',    color: '#a78bfa', keywords: ['study', 'revision', 'homework', 'reading', 'french', 'chinese', 'language'] },
  { id: 'gym',      label: 'Gym',      color: '#ef4444', keywords: ['push', 'pull', 'legs', 'gym', 'workout', 'lifting', 'arms', 'chest', 'back'] },
  { id: 'sport',    label: 'Sport',    color: '#fb923c', keywords: ['football', 'soccer', 'dodgeball', 'tennis', 'basketball', 'sport', 'match', 'training', 'plyo', 'plyometric', 'stamina', 'speed', 'shot power', 'ball control', 'curling'] },
  { id: 'routine',  label: 'Routine',  color: '#06c6d4', keywords: ['routine', 'morning', 'evening', 'night', 'wake', 'sleep', 'shower'] },
  { id: 'meal',     label: 'Meal',     color: '#f59e0b', keywords: ['breakfast', 'lunch', 'dinner', 'meal', 'snack', 'food', 'cook'] },
  { id: 'career',   label: 'Career',   color: '#10b981', keywords: ['internship', 'application', 'apply', 'work', 'project', 'borsch', 'interview'] },
  { id: 'social',   label: 'Social',   color: '#ec4899', keywords: ['date', 'dinner with', 'lunch with', 'drinks', 'meet', 'party', 'social', 'call'] },
  { id: 'personal', label: 'Personal', color: '#fbbf24', keywords: ['hobby', 'errand', 'shopping', 'admin', 'chore', 'laundry'] },
  { id: 'other',    label: 'Other',    color: '#64748b', keywords: [] },
]

export const CATEGORY_BY_ID = Object.fromEntries(CATEGORIES.map(c => [c.id, c]))

/**
 * Suggest a category id from an event title.
 * Returns null if no keyword matches — caller should use 'other' or last-used.
 */
export function suggestCategory(title) {
  if (!title) return null
  const t = title.toLowerCase()
  for (const cat of CATEGORIES) {
    for (const kw of cat.keywords) {
      if (t.includes(kw)) return cat.id
    }
  }
  return null
}

// ── Notification timing options ──────────────────────────────────────────────

export const NOTIFY_OPTIONS = [
  { value: 0,  label: 'At start time' },
  { value: 5,  label: '5 min before' },
  { value: 10, label: '10 min before' },
  { value: 15, label: '15 min before' },
  { value: 30, label: '30 min before' },
  { value: 60, label: '1 hour before' },
]

// ── Multi-day quick-select shortcuts ─────────────────────────────────────────

export const DAY_PRESETS = [
  { label: 'Weekdays', days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] },
  { label: 'Weekend',  days: ['Saturday', 'Sunday'] },
  { label: 'All',      days: [...DAYS] },
  { label: 'M/W/F',    days: ['Monday', 'Wednesday', 'Friday'] },
  { label: 'T/Th',     days: ['Tuesday', 'Thursday'] },
]

// ── Templates ─────────────────────────────────────────────────────────────────

/**
 * A template is a reusable weekly layout: a name + a list of permanent-event
 * blueprints (no ids). Only permanent weekly events are captured — one-off
 * temp events are date-bound and excluded.
 *
 * Built-in defaults (Student/Professional/Content creator/CEO) live here in
 * code: always fresh, undeletable, and excluded from storage/backups.
 * User-saved templates live in storage under KEYS.TT_TEMPLATES and DO ride
 * along in backups.
 *
 * Template shape:
 *   { id, name, builtin, createdAt, events: [ eventBlueprint ] }
 *   eventBlueprint: { groupId, day, title, category, color, start, end,
 *                     notes, notify, notifyBefore }
 *
 * `groupId` in a template is template-local (e.g. 'g0') and only records which
 * blueprints were one multi-day block. templateToEvents() remaps every distinct
 * groupId to a fresh global groupId (and assigns fresh event ids) on apply, so
 * applied events never collide with existing data or each other.
 *
 * Built-in blueprints default notify:false so applying a whole week doesn't
 * schedule dozens of notifications at once — enable per event afterwards.
 * Saved-from-current templates preserve whatever notify settings the events had.
 */

// Expand compact blocks → per-day blueprints, one shared groupId per block.
function expandBlocks(blocks) {
  const events = []
  blocks.forEach((b, i) => {
    const groupId = `g${i}`
    b.days.forEach(day => {
      events.push({
        groupId,
        day,
        title: b.title,
        category: b.category,
        color: CATEGORY_BY_ID[b.category]?.color || CATEGORY_BY_ID.other.color,
        start: b.start,
        end: b.end,
        notes: b.notes || '',
        notify: b.notify ?? false,
        notifyBefore: b.notifyBefore ?? 10,
      })
    })
  })
  return events
}

function builtin(name, blocks) {
  return {
    id: `builtin_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    name,
    builtin: true,
    createdAt: null,
    events: expandBlocks(blocks),
  }
}

const WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
const ALL = [...DAYS]

export const DEFAULT_TEMPLATES = [
  builtin('Student', [
    { title: 'Morning routine', category: 'routine', days: WD, start: '07:00', end: '07:45' },
    { title: 'Breakfast', category: 'meal', days: ALL, start: '08:00', end: '08:30' },
    { title: 'Lectures', category: 'class', days: WD, start: '09:00', end: '12:00' },
    { title: 'Lunch', category: 'meal', days: WD, start: '12:00', end: '13:00' },
    { title: 'Study session', category: 'study', days: WD, start: '14:00', end: '16:00' },
    { title: 'Gym', category: 'gym', days: ['Monday', 'Wednesday', 'Friday'], start: '17:00', end: '18:00' },
    { title: 'Dinner', category: 'meal', days: ALL, start: '19:00', end: '19:45' },
    { title: 'Evening reading', category: 'study', days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday'], start: '20:00', end: '21:30' },
    { title: 'Social night', category: 'social', days: ['Friday'], start: '20:00', end: '23:00' },
    { title: 'Weekend sport', category: 'sport', days: ['Saturday'], start: '10:00', end: '11:30' },
    { title: 'Errands & chores', category: 'personal', days: ['Sunday'], start: '11:00', end: '12:30' },
  ]),
  builtin('Professional', [
    { title: 'Morning routine', category: 'routine', days: WD, start: '06:30', end: '07:15' },
    { title: 'Breakfast', category: 'meal', days: WD, start: '07:15', end: '07:45' },
    { title: 'Commute', category: 'personal', days: WD, start: '08:00', end: '08:45' },
    { title: 'Focus work', category: 'career', days: WD, start: '09:00', end: '11:00' },
    { title: 'Meetings', category: 'career', days: WD, start: '11:00', end: '12:00' },
    { title: 'Lunch', category: 'meal', days: WD, start: '12:30', end: '13:15' },
    { title: 'Project work', category: 'career', days: WD, start: '13:30', end: '17:00' },
    { title: 'Gym', category: 'gym', days: ['Tuesday', 'Thursday'], start: '18:00', end: '19:00' },
    { title: 'Dinner', category: 'meal', days: ALL, start: '19:30', end: '20:15' },
    { title: 'Wind down', category: 'personal', days: WD, start: '21:00', end: '22:00' },
    { title: 'Errands', category: 'personal', days: ['Saturday'], start: '10:00', end: '12:00' },
    { title: 'Social', category: 'social', days: ['Saturday'], start: '19:00', end: '22:00' },
  ]),
  builtin('Content creator', [
    { title: 'Morning routine', category: 'routine', days: WD, start: '08:00', end: '08:45' },
    { title: 'Gym', category: 'gym', days: ['Tuesday', 'Thursday', 'Saturday'], start: '09:00', end: '10:00' },
    { title: 'Content planning', category: 'career', days: ['Monday'], start: '10:30', end: '12:00' },
    { title: 'Filming', category: 'career', days: ['Tuesday', 'Thursday'], start: '10:30', end: '13:00' },
    { title: 'Analytics review', category: 'career', days: ['Friday'], start: '10:30', end: '11:30' },
    { title: 'Lunch', category: 'meal', days: WD, start: '13:00', end: '13:45' },
    { title: 'Editing', category: 'career', days: ['Monday', 'Wednesday', 'Friday'], start: '14:00', end: '17:00' },
    { title: 'Community & DMs', category: 'social', days: WD, start: '17:00', end: '18:00' },
    { title: 'Collab & networking', category: 'social', days: ['Wednesday'], start: '18:30', end: '19:00' },
    { title: 'Dinner', category: 'meal', days: ALL, start: '19:00', end: '19:45' },
    { title: 'Script batch', category: 'career', days: ['Sunday'], start: '15:00', end: '17:00' },
  ]),
  builtin('CEO', [
    { title: 'Morning routine', category: 'routine', days: WD, start: '05:30', end: '06:15' },
    { title: 'Gym', category: 'gym', days: ['Monday', 'Wednesday', 'Friday'], start: '06:15', end: '07:00' },
    { title: 'Breakfast & briefing', category: 'meal', days: WD, start: '07:30', end: '08:00' },
    { title: 'Exec standup', category: 'career', days: WD, start: '08:30', end: '09:00' },
    { title: 'Strategy block', category: 'career', days: WD, start: '09:00', end: '10:30' },
    { title: 'Meetings', category: 'career', days: WD, start: '10:30', end: '12:30' },
    { title: 'Working lunch', category: 'meal', days: WD, start: '12:30', end: '13:15' },
    { title: '1:1s', category: 'career', days: ['Tuesday', 'Thursday'], start: '14:00', end: '16:00' },
    { title: 'Reviews', category: 'career', days: ['Monday', 'Wednesday', 'Friday'], start: '14:00', end: '16:00' },
    { title: 'Inbox & admin', category: 'career', days: WD, start: '16:00', end: '17:00' },
    { title: 'Dinner', category: 'meal', days: ALL, start: '19:30', end: '20:30' },
    { title: 'Networking dinner', category: 'social', days: ['Thursday'], start: '20:30', end: '22:00' },
    { title: 'Reading & learning', category: 'personal', days: WD, start: '21:00', end: '22:00' },
    { title: 'Golf', category: 'sport', days: ['Saturday'], start: '07:30', end: '09:30' },
    { title: 'Family time', category: 'personal', days: ['Saturday'], start: '10:00', end: '13:00' },
  ]),
]

/**
 * Instantiate a template into fresh permanent events ready to drop into state.
 * Remaps every distinct template-local groupId to a new global groupId so
 * multi-day blocks stay linked, and mints a fresh event id per event.
 */
export function templateToEvents(template) {
  const groupMap = {}
  return (template.events || []).map(e => {
    if (!groupMap[e.groupId]) groupMap[e.groupId] = uid('grp')
    return {
      id: uid('ev'),
      groupId: groupMap[e.groupId],
      day: e.day,
      title: e.title,
      category: e.category,
      color: e.color,
      start: e.start,
      end: e.end,
      notes: e.notes || '',
      notify: e.notify ?? false,
      notifyBefore: e.notifyBefore ?? 10,
    }
  })
}

/**
 * Snapshot the current permanent events into a saveable user template.
 * Strips event ids (regenerated on apply) but keeps groupId so multi-day
 * links survive the round-trip. Preserves each event's notify settings.
 */
export function eventsToTemplate(events, name) {
  return {
    id: uid('tpl'),
    name: name.trim(),
    builtin: false,
    createdAt: new Date().toISOString(),
    events: (events || []).map(e => ({
      groupId: e.groupId,
      day: e.day,
      title: e.title,
      category: e.category,
      color: e.color,
      start: e.start,
      end: e.end,
      notes: e.notes || '',
      notify: e.notify ?? false,
      notifyBefore: e.notifyBefore ?? 10,
    })),
  }
}

/** Distinct multi-day blocks in a template (for display counts). */
export function templateBlockCount(template) {
  return new Set((template.events || []).map(e => e.groupId)).size
}
