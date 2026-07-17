# 2026-07-08 — Timetable: weekly templates (save / apply)

Reusable weekly layouts for the Timetable module. Save the current week as a
named template, or apply one of four built-in defaults. Applying **replaces**
the permanent weekly events; one-off temp events are left untouched.

## Summary

- **Built-in defaults** (Student, Professional, Content creator, CEO) live in
  code — always fresh, undeletable, and excluded from storage/backups. They're
  realistic-but-generic full weeks using existing categories only.
- **User templates** are saved snapshots of the current weekly events, stored
  under the new `TT_TEMPLATES` key. They ride along in backups automatically.
- **Apply = replace.** A confirm dialog spells out the current weekly-event
  count being cleared and that one-offs are kept. No merge mode.
- **Built-in events default `notify:false`** so applying a whole week doesn't
  schedule dozens of notifications at once. Saved-from-current templates
  preserve whatever notify settings the events had.

## What changed

| File | Change |
|------|--------|
| `sections/timetable/data.js` | Added template shape docs, `DEFAULT_TEMPLATES`, and pure helpers `templateToEvents` / `eventsToTemplate` / `templateBlockCount`. Now imports `uid`. |
| `storage.js` | Added `TT_TEMPLATES: 'personal.timetable.templates'` under the Timetable block. |
| `sections/timetable/Timetable.jsx` | Loads/persists `userTemplates`; apply/save/delete handlers; opens the manager from Settings; replaced the stale "coming later" note with a Templates card. |
| `sections/timetable/TemplateManager.jsx` | **New.** Modal to save current, list built-ins + saved, apply (replace, confirmed) and delete saved templates. |

No change needed to `backup.js`: it enumerates `Object.values(KEYS)`, so the new
key is automatically included in export, restore, and storage-stats.

## Data model

```js
// Timetable template (built-in in code; user templates under KEYS.TT_TEMPLATES)
{ id, name, builtin, createdAt,
  events: [ eventBlueprint ] }

// eventBlueprint — a permanent event minus its id
{ groupId, day, title, category, color, start, end, notes, notify, notifyBefore }
```

`groupId` inside a template is **template-local** (`g0`, `g1`, …): it only
records which blueprints were one multi-day block. On apply, `templateToEvents`
remaps every distinct local groupId to a fresh global `grp_…` and mints a fresh
`ev_…` per event, so applied events never collide with existing data or with a
second apply. `eventsToTemplate` strips event ids but keeps `groupId`, so
multi-day links survive the save→apply round-trip.

Built-in `id`s are stable strings (`builtin_student`, …) so a template can't be
duplicated by re-instantiation; user `id`s use `uid('tpl')`.

## Android note

JS-only change — no native code, no plugins, no schema change. Ships with an
ordinary `cap:sync` + `assembleDebug`; **no app-data clear required**. The one
new storage key is created on first write via the existing `store` table.
On apply, the existing `rescheduleAll` effect re-runs off the new events; since
built-in blueprints carry `notify:false`, nothing new is scheduled from them
until the user turns notifications on per event.

## Verification

- esbuild syntax check on all four files — clean.
- Node logic test (34 assertions): built-in integrity (colors, start<end,
  notify:false), group remap + fresh unique ids on apply, no id/group collision
  across repeated applies, and a save→apply round-trip preserving both group
  linkage and per-event notify settings.
