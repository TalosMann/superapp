# Alipay Live Capture + Daily Budget Meter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn Alipay payment notifications into Finance transactions
automatically. The category is guessed from a nearby companion-app
notification, or else asked with a one-tap prompt. CSV imports reconcile
against what was captured live. Home shows a fixed daily budget meter, and
the Finance tab gains overall weekly and monthly budgets.

**Architecture:**
- **Native (Java).** An Android `NotificationListenerService` writes raw
  records to a SharedPreferences-backed queue: Alipay notification text,
  companion-app post times, and prompt-button taps. It posts the one-tap
  prompt itself, because the JS layer isn't running at payment time.
- **JS, pure functions.** Parsing, category inference, applying records to
  `FIN_DATA` and CSV reconciliation are all unit-tested pure functions.
- **JS, orchestration.** A thin `syncAlipayCapture()` drains the queue on
  unlock and resume, saves `FIN_DATA`, acks the queue, and broadcasts a
  `fin-data-changed` window event that Home and Finance reload on.

**Tech Stack:** React 18 + Vite, Capacitor 6 (Android, Java), vitest (new,
dev only).

**Spec:** `docs/superpowers/specs/2026-11-28-alipay-live-capture-design.md`

## Global Constraints

- Every native call is gated on `isAndroid()` from `src/platform.js`. On web
  and Electron the capture functions are no-ops, and the meter works from
  CSV and manual transactions.
- Alipay package: `com.eg.android.AlipayGphone`.
- For companion apps, store only `pkg` and `postedAt`. Never store their
  title or text.
- Dates are **local**: `YYYY-MM-DD` built from `getFullYear`, `getMonth`
  and `getDate`. Never `toISOString()`.
- Thresholds: `warn` at ≥ 75% of the limit, `over` at ≥ 100%. Week starts
  Monday. Days reset at local midnight.
- Category window: companion post in **[payment − 5 min, payment + 2 min]**,
  nearest wins.
- Reconciliation: exact amount (|Δ| < 0.005), timestamps within ±10 min,
  closest wins, and each live transaction matches at most once.
- Precedence: `user` tap > CSV > `app-guess` > `none`. The CSV always
  replaces `desc`.
- New `FIN_DATA.settings` fields: `dailyBudget`, `weeklyBudget`,
  `monthlyBudget` (number | null), and `capturePromptEnabled` (bool,
  default true). New `FIN_DATA.captureLog`: `[{ postedAt, title, text }]`,
  capped at the newest 50.
- Live transaction shape:
  `{ id, date, desc, amount, type:'expense', categoryId, tags:['alipay','live'], source:'alipay-notif', notifKey, capturedAt, categorySource }`
- Colours from `T` in `src/theme.js`: ok `T.good`, warn `T.warn`, over
  `T.bad`.
- Tests run with `TZ=Asia/Shanghai`, which is set in `vitest.config.js`.

## Review Focus

1. **Finance tab open while a sync lands.** Finance must reload and must not
   overwrite the new transactions with its stale in-memory copy. Pinned by
   the reload-on-event step in Task 6, plus the manual check in Task 9.
2. **Purchase before 8am China time** must land on today, not yesterday.
   Pinned by the local-date tests in Tasks 1 and 3.
3. **The app is opened within 2 minutes of paying,** before the 美团
   notification arrives. The transaction appears as `other`, and is upgraded
   on the next drain when the companion post shows up. Pinned by the
   "late companion post" test in Task 3.
4. **Companion post arrives before the payment in a separate drain.** App
   records must stay queued for 10 minutes so they can still match. Pinned
   by the "app record retained" test in Task 3.
5. **Re-importing the same CSV after reconciliation** must not duplicate
   rows (sourceKey) or re-upgrade anything. Pinned by a test in Task 4.

---

## File Structure

| File | Responsibility |
|---|---|
| `vitest.config.js` (create) | test runner config, TZ |
| `src/sections/finance/budgetPeriods.js` (create) | local dates, period ranges, spending sums, budget status |
| `src/sections/finance/companionApps.js` (create) | `COMPANION_APPS` table + `inferCategory` |
| `src/sections/finance/alipayCapture.js` (create) | `parseAlipayNotification` (pure) + native plugin wrapper |
| `src/sections/finance/captureSync.js` (create) | `applyCaptureRecords` (pure) + `syncAlipayCapture` (orchestration) |
| `src/sections/finance/BudgetMeter.jsx` (create) | shared animated bar used by Home and Finance |
| `src/sections/finance/importAlipay.js` (modify) | keep timestamp on rows, reconcile in `buildImportTransactions` |
| `src/sections/finance/Finance.jsx` (modify) | apply upgrades, reload on event, settings UI, overall budget rows, `initialTab` |
| `src/sections/Home.jsx` (modify) | daily budget card, reload on event, `onNavigate` |
| `src/App.jsx` (modify) | run sync on unlock/resume, pass navigation to Home/Finance |
| `android/.../CaptureQueue.java` (create) | synchronized JSON-array queue in SharedPreferences |
| `android/.../AlipayNotificationListener.java` (create) | listener service, delayed prompt check |
| `android/.../SpendingPromptReceiver.java` (create) | button taps → `tag` records |
| `android/.../AlipayCapturePlugin.java` (create) | Capacitor bridge |
| `android/.../MainActivity.java`, `AndroidManifest.xml` (modify) | register plugin, service, receiver |

`android/...` = `android/app/src/main/java/com/superapp/app/`.

---

### Task 0: Commit current work-in-progress (needs the user's OK)

`main` has a lot of uncommitted user work, including untracked files that
this feature depends on (`src/platform.js`, `src/settings.js`). Before
Task 1, with the user's agreement:

- [ ] Commit the existing WIP as its own commit, using the user's message
      or `wip: snapshot before alipay live capture`.
- [ ] `git checkout -b feat/alipay-live-capture`

---

### Task 1: Test runner + budget period math

**Files:**
- Create: `vitest.config.js`, `src/sections/finance/budgetPeriods.js`,
  `src/sections/finance/budgetPeriods.test.js`
- Modify: `package.json` (devDependency `vitest`, script `"test": "vitest run"`)

**Interfaces:**
- Produces:
  - `localDateStr(d: Date|number) -> 'YYYY-MM-DD'`
  - `periodRange(period: 'day'|'week'|'month', now: Date) -> { start: 'YYYY-MM-DD', end: 'YYYY-MM-DD' }`
    (both ends inclusive)
  - `spendingInPeriod(transactions, period, now) -> number`
    (expenses only, every source)
  - `budgetStatus(spent: number, limit: number|null) -> null | { pct, state:'ok'|'warn'|'over', remaining }`
    (`pct` uncapped, `remaining = limit - spent`)

- [ ] **Step 1: Install and configure.**
  - Run `npm i -D vitest`.
  - Add the script `"test": "vitest run"`.
  - Create `vitest.config.js`, with `process.env.TZ = 'Asia/Shanghai'` as
    its first line, then `export default { test: { include: ['src/**/*.test.js'] } }`.

- [ ] **Step 2: Write failing tests** in `budgetPeriods.test.js`:

```js
import { localDateStr, periodRange, spendingInPeriod, budgetStatus } from './budgetPeriods.js'
const at = s => new Date(s) // ISO with +08:00
test('localDateStr uses local date before 8am', () => {
  expect(localDateStr(at('2026-11-28T07:30:00+08:00'))).toBe('2026-11-28')
})
test('week starts Monday; Sunday belongs to previous Monday', () => {
  expect(periodRange('week', at('2026-11-29T10:00:00+08:00'))).toEqual({ start: '2026-11-23', end: '2026-11-29' })
})
test('month range', () => {
  expect(periodRange('month', at('2026-11-29T10:00:00+08:00'))).toEqual({ start: '2026-11-01', end: '2026-11-30' })
})
test('spendingInPeriod sums expenses only', () => {
  const tx = [
    { date: '2026-11-29', amount: 30, type: 'expense' },
    { date: '2026-11-29', amount: 500, type: 'income' },
    { date: '2026-11-28', amount: 20, type: 'expense' },
    { date: '2026-11-22', amount: 99, type: 'expense' },
  ]
  const now = at('2026-11-29T10:00:00+08:00')
  expect(spendingInPeriod(tx, 'day', now)).toBe(30)
  expect(spendingInPeriod(tx, 'week', now)).toBe(50)
  expect(spendingInPeriod(tx, 'month', now)).toBe(149)
})
test('budgetStatus thresholds', () => {
  expect(budgetStatus(74, 100).state).toBe('ok')
  expect(budgetStatus(75, 100).state).toBe('warn')
  expect(budgetStatus(100, 100)).toEqual({ pct: 100, state: 'over', remaining: 0 })
  expect(budgetStatus(120, 100)).toEqual({ pct: 120, state: 'over', remaining: -20 })
  expect(budgetStatus(10, null)).toBeNull()
  expect(budgetStatus(10, 0)).toBeNull()
})
```

- [ ] **Step 3:** Run `npm test`. Expected: FAIL (module not found).
- [ ] **Step 4:** Implement `budgetPeriods.js`. Use local Date getters
      only, and compare `YYYY-MM-DD` strings lexically.
- [ ] **Step 5:** Run `npm test`. Expected: PASS.
- [ ] **Step 6:** Commit: `feat(finance): budget period math + vitest`.

---

### Task 2: Notification parsing + companion inference

**Files:**
- Create: `src/sections/finance/alipayCapture.js` (pure part only in this
  task), `src/sections/finance/companionApps.js`, and the tests
  `alipayCapture.test.js` and `companionApps.test.js`

**Interfaces:**
- Produces:
  - `parseAlipayNotification(rec: { key, postedAt, title, text, bigText }) -> null | { key, amount, capturedAt }`
  - `COMPANION_APPS: [{ pkg, label, categoryId }]`, the table from spec §2b
  - `inferCategory(capturedAt: number, appRecords: [{ pkg, postedAt }], apps = COMPANION_APPS) -> null | { categoryId, desc }`

- [ ] **Step 1: Write failing tests.**

```js
// alipayCapture.test.js
import { parseAlipayNotification } from './alipayCapture.js'
const t0 = Date.parse('2026-11-28T11:53:00+08:00')
const rec = text => ({ key: 'k1', postedAt: t0, title: '交易提醒', text, bigText: '' })
test('real sample', () => {
  expect(parseAlipayNotification(rec('你有一笔29.46元的支出，点击领取2个支付宝积分。')))
    .toEqual({ key: 'k1', amount: 29.46, capturedAt: t0 })
})
test('thousands separators (ascii and full-width)', () => {
  expect(parseAlipayNotification(rec('你有一笔1,280.00元的支出')).amount).toBe(1280)
  expect(parseAlipayNotification(rec('你有一笔1，280.00元的支出')).amount).toBe(1280)
})
test('amount found in bigText', () => {
  expect(parseAlipayNotification({ ...rec(''), bigText: '你有一笔8.00元的支出' }).amount).toBe(8)
})
test('income and marketing are ignored', () => {
  expect(parseAlipayNotification(rec('你有一笔50.00元的收入'))).toBeNull()
  expect(parseAlipayNotification(rec('送你一个红包，点击领取'))).toBeNull()
})

// companionApps.test.js
import { inferCategory } from './companionApps.js'
const pay = Date.parse('2026-11-28T11:53:00+08:00')
const m = s => pay + s * 1000
test('美团 same minute -> food', () => {
  expect(inferCategory(pay, [{ pkg: 'com.sankuai.meituan', postedAt: m(20) }])).toEqual({ categoryId: 'food', desc: '美团' })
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
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement both modules.
  - The regex is `/一笔([\d,，.]+)元的(支出|收入)/`, run over
    `title + ' ' + text + ' ' + bigText`. Only `支出` returns a result.
  - `alipayCapture.js` must not import `@capacitor/*` at the top level.
    Task 5 adds the native wrapper with dynamic imports, matching
    `notifications.js`.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(finance): parse alipay notifications + companion-app category inference`.

---

### Task 3: Apply queue records to FIN_DATA (pure)

**Files:**
- Create: `src/sections/finance/captureSync.js` (pure part),
  `captureSync.test.js`

**Interfaces:**
- Consumes: `parseAlipayNotification`, `inferCategory`, `localDateStr`.
- Produces:
  `applyCaptureRecords(finData, records, nowMs) -> { finData, ackKeys: string[], changed: boolean }`.
  Each record has a unique `key` and a `kind` of:
  - `'alipay'`: `{ key, postedAt, title, text, bigText }`
  - `'app'`: `{ key, pkg, postedAt }`
  - `'tag'`: `{ key, alipayKey, categoryId }`

Rules, applied in this order:
1. **`alipay` records.** Parse each one. If it parses and no transaction
   has that `notifKey`, insert a live transaction (shape in Global
   Constraints). Use `inferCategory` over all `app` records in the batch,
   giving `categorySource:'app-guess'`. With no match, `categoryId:'other'`,
   `desc:'Alipay payment'` and `categorySource:'none'`. If it doesn't parse,
   prepend `{ postedAt, title, text }` to `captureLog` and cap it at 50.
   Always ack.
2. **Late guesses.** Every existing transaction with `source:'alipay-notif'`
   and `categorySource:'none'` gets `inferCategory` run against the batch's
   `app` records, and is upgraded if one matches.
3. **`tag` records.** Find the transaction with `notifKey === alipayKey` and
   set `categoryId` and `categorySource:'user'`, then ack. If there's no
   such transaction, don't ack.
4. **`app` records.** Ack only if `postedAt < nowMs - 10 min`.

`app-guess` never overwrites `user`.

- [ ] **Step 1: Write failing tests.** Use a fixture helper
      `fin = (tx = []) => ({ transactions: tx, captureLog: [], settings: {} })`
      and `T0 = Date.parse('2026-11-28T07:30:00+08:00')`. Tests:
  - `inserts live expense with local date`: one alipay record with the
    29.46 sample at T0 → one transaction, `date '2026-11-28'`,
    `categoryId 'other'`, `desc 'Alipay payment'`, `categorySource 'none'`,
    `notifKey 'k1'`. `ackKeys` contains `'k1'`.
  - `dedupes by notifKey`: applying the same record to the output again →
    still 1 transaction, `changed false`, `'k1'` acked.
  - `guesses from app record in same batch`: plus
    `{kind:'app', key:'a1', pkg:'com.sankuai.meituan', postedAt:T0+20000}`
    → `categoryId 'food'`, `desc '美团'`, `categorySource 'app-guess'`.
  - `app record retained for 10 min`: with `nowMs = T0 + 60000`, `'a1'` is
    not in `ackKeys`; with `nowMs = T0 + 11*60000` it is.
  - `late companion post upgrades 'none' tx`: the first call has the alipay
    record only, the second call has the app record only → the transaction
    becomes `food` / `app-guess`.
  - `tag sets user category and beats later guess`:
    `{kind:'tag', key:'t1', alipayKey:'k1', categoryId:'transport'}` →
    `transport` / `user`, `'t1'` acked. A later batch with a 美团 app record
    leaves it `transport`.
  - `tag for unknown tx is not acked`.
  - `unparsed alipay goes to captureLog, capped at 50`: 51 unparsed records
    → `captureLog.length === 50`, newest first, and all 51 keys acked.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement `applyCaptureRecords`. It is immutable: return
      a new `finData` and don't mutate the input.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(finance): apply captured notification records to finance data`.

---

### Task 4: CSV reconciliation

**Files:**
- Modify: `src/sections/finance/importAlipay.js`. In both parsers, add
  `timestamp: new Date(time.replace(' ', 'T')).getTime()` to each row.
  Change `buildImportTransactions` and `importAlipayFile`.
- Modify: `src/sections/finance/Finance.jsx`. `handleImportAlipay` applies
  upgrades, and the import result UI shows the matched count.
- Create: `src/sections/finance/importAlipay.test.js`

**Interfaces:**
- Produces:
  - `buildImportTransactions(rows, assignment, existingTransactions) -> { toInsert, skipped, upgrades: [{ id, patch }] }`
  - `importAlipayFile(...)` additionally returns `upgrades`.
  - `handleImportAlipay` returns `{ added, matched, skipped, totalParsed, newCategories, apiTranslated }`.
- The patch is
  `{ sourceKey, desc, source:'alipay', reconciled:true, categoryId?, categorySource? }`.
  `categoryId` is included, and `categorySource:'csv'` set, only when the
  existing `categorySource !== 'user'`.

- [ ] **Step 1: Write failing tests.** Build rows directly:
  `row = (time, amount, extra) => ({ date: time.slice(0,10), timestamp: new Date(time.replace(' ','T')).getTime(), desc: 'Meituan order', amount, type:'expense', rawCategory:'餐饮', account:'', sourceKey:`alipay|${time}|${amount}|x`, ...extra })`,
  with `assignment = new Map([['餐饮','food']])`, and a live transaction
  `live = { id:'tx1', amount:29.46, type:'expense', source:'alipay-notif', capturedAt: Date.parse('2026-11-28T11:53:10+08:00'), categoryId:'other', categorySource:'none' }`.
  - `matches live tx within 10 min`: row `'2026-11-28 11:53:00'`, 29.46 →
    `upgrades[0].id === 'tx1'`, the patch has `categoryId 'food'`,
    `categorySource 'csv'`, `reconciled true`, `source 'alipay'`, plus
    `sourceKey`. `toInsert.length === 0`.
  - `keeps user category`: live with `categorySource:'user'` → the patch
    has no `categoryId` key.
  - `11 min apart inserts`: row `'2026-11-28 11:42:05'` → no upgrades,
    1 inserted.
  - `amount mismatch inserts`: 29.47 → no upgrades.
  - `closest of two rows wins`: rows at 11:50:00 and 11:53:00 → the 11:53
    row upgrades and the 11:50 row is inserted.
  - `re-import after reconcile is skipped`: existing transactions = the
    upgraded transaction (live merged with the patch) → `skipped 1`, no
    upgrades, nothing inserted.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement the reconciliation in
      `buildImportTransactions`. Match only CSV `expense` rows, against live
      transactions that have no `sourceKey`. Use a `Set` of used ids so
      each live transaction is consumed only once.
  - Wire `upgrades` through `importAlipayFile`.
  - In `handleImportAlipay`, map transactions and merge the patch for each
    upgrade id.
  - The import result message in SettingsTab adds "M matched to live
    captures".
- [ ] **Step 4:** Run `npm test`. Expected: PASS. Run `npm run build`.
      Expected: success.
- [ ] **Step 5:** Commit: `feat(finance): reconcile alipay CSV import with live captures`.

---

### Task 5: Native capture (Android)

**Files:**
- Create: `CaptureQueue.java`, `AlipayNotificationListener.java`,
  `SpendingPromptReceiver.java` and `AlipayCapturePlugin.java` in `android/...`
- Modify: `MainActivity.java`, `AndroidManifest.xml`, and
  `src/sections/finance/alipayCapture.js` (the JS wrapper)

**Interfaces:**
- Produces, in Java:
  - `CaptureQueue.add(Context, JSONObject)`
  - `CaptureQueue.all(Context) -> JSONArray`
  - `CaptureQueue.remove(Context, Set<String> keys)`
  - All three are `synchronized` and stored in SharedPreferences
    `superapp_capture` under the key `queue`. `add` drops a record whose
    `key` already exists.
- Produces, the Capacitor plugin `AlipayCapture`:
  - `isEnabled() -> { enabled }`
  - `openSettings()`
  - `drain() -> { records: [...] }`
  - `ack({ keys })`
  - `setWatchedApps({ apps: [{ pkg, label }] })`
  - `setPromptEnabled({ enabled })`
- Produces, the JS wrapper in `alipayCapture.js`, each a no-op or default
  when `!isAndroid()`, using a dynamic `registerPlugin('AlipayCapture')`:
  - `isCaptureEnabled() -> Promise<boolean>`
  - `openCaptureSettings()`
  - `drainQueue() -> Promise<record[]>`
  - `ackQueue(keys)`
  - `setWatchedApps(apps)`
  - `setPromptEnabled(bool)`

Behaviour:
- **Listener, `onNotificationPosted(sbn)`.**
  - Skip `FLAG_GROUP_SUMMARY`.
  - For the Alipay package, enqueue
    `{ kind:'alipay', key: sbn.getKey()+'|'+sbn.getPostTime(), postedAt, title, text, bigText }`
    from `EXTRA_TITLE`, `EXTRA_TEXT` and `EXTRA_BIG_TEXT`.
  - If the text contains `的支出` and prompts are enabled (prefs key
    `promptEnabled`, default true), `postDelayed` a 120 s check.
  - The check: if no queued or seen `app` record falls in
    [postedAt − 5 min, postedAt + 2 min], post the prompt.
  - For a watched package (prefs key `watchedApps`), enqueue
    `{ kind:'app', key: pkg+'|'+postTime, pkg, postedAt }` and nothing else.
- **Prompt.**
  - Channel `spending_prompts`, `IMPORTANCE_LOW`, named "Spending prompts".
  - Notification id `alipayKey.hashCode()`.
  - Title `¥{amount} — what was it?`, where the amount is parsed in Java
    with the same regex as Task 2.
  - Three actions, Food / Transport / Shopping, each a `PendingIntent.getBroadcast`
    (`FLAG_IMMUTABLE | FLAG_UPDATE_CURRENT`, a distinct requestCode per
    action) to `SpendingPromptReceiver` with the extras `alipayKey`,
    `categoryId` (`food`/`transport`/`shopping`) and `notifId`.
  - The content intent simply launches `MainActivity`. Opening a specific
    transaction is deliberately left out; see the end of this plan.
- **Receiver.** Enqueues
  `{ kind:'tag', key:'tag|'+alipayKey, alipayKey, categoryId }` and cancels
  `notifId`.
- **Manifest.**
  - The `<service android:name=".AlipayNotificationListener" android:exported="true" android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE">`
    with an intent-filter for `android.service.notification.NotificationListenerService`.
  - The `<receiver android:name=".SpendingPromptReceiver" android:exported="false"/>`.
  - Make sure `POST_NOTIFICATIONS` is declared.
- **`MainActivity.onCreate`.** Call `registerPlugin(AlipayCapturePlugin.class)`
  before `super.onCreate`.
- **`isEnabled`.** Check `NotificationManagerCompat.getEnabledListenerPackages(ctx).contains(ctx.getPackageName())`.

- [ ] **Step 1:** Write the four Java classes, then edit the manifest and
      `MainActivity`.
- [ ] **Step 2:** Add the JS wrapper functions to `alipayCapture.js`.
      `npm test` should still PASS. The pure tests must not load Capacitor.
- [ ] **Step 3:** Run `npm run cap:sync`, then
      `cd android && ./gradlew assembleDebug`. Expected:
      `BUILD SUCCESSFUL`. If Gradle or a JDK is unavailable in this
      environment, stop and report it. The user builds from Android Studio
      in that case.
- [ ] **Step 4:** Commit: `feat(android): alipay notification listener, capture queue, spending prompt`.

---

### Task 6: Sync wiring

**Files:**
- Modify: `src/sections/finance/captureSync.js` (add the orchestrator),
  `src/App.jsx` and `src/sections/finance/Finance.jsx`

**Interfaces:**
- Consumes: `applyCaptureRecords`, the Task 5 wrapper, `COMPANION_APPS`, and
  `loadJSON`/`saveJSON`/`KEYS.FIN_DATA`.
- Produces:
  - `syncAlipayCapture() -> Promise<{ added: number }>`. It is a no-op on
    non-Android. It has a module-level in-flight guard, so concurrent calls
    share one promise.
  - The window event `'fin-data-changed'`.
  - `Finance({ initialTab?: string })`.

`syncAlipayCapture` steps, in order:
1. Load `FIN_DATA`. If it's null, return; Finance seeds it on first open.
2. Call `setWatchedApps(COMPANION_APPS)` and
   `setPromptEnabled(settings.capturePromptEnabled !== false)`.
3. `drainQueue()`, then `applyCaptureRecords(finData, records, Date.now())`.
4. If `changed`, `saveJSON` and then dispatch `fin-data-changed`.
5. Call `ackQueue(ackKeys)` **after** the save.

- [ ] **Step 1: App.jsx.**
  - Run `syncAlipayCapture()` in a `useEffect` keyed on `unlocked`, when it
    is true.
  - Also run it in the `appStateChange` active branch, only when not
    re-locking.
  - Add the state `financeTab` and pass
    `onNavigate={(tab, sub) => { setFinanceTab(sub || null); setTab(tab) }}`
    to `<Home>`.
  - Pass `initialTab={financeTab}` to `<Finance>`.
  - When the app is resumed with fresh records (`added > 0`) while the tab
    is `finance`, nothing else is needed, because the event handles it.
- [ ] **Step 2: Finance.jsx.**
  - Add `window.addEventListener('fin-data-changed', reload)`. `reload` is
    `loadJSON(KEYS.FIN_DATA)` followed by `setData`.
  - Initialise the sub-tab state from `initialTab || 'dashboard'`.
- [ ] **Step 3:** Run `npm test` and `npm run build`. Expected: PASS and
      success.
- [ ] **Step 4:** Commit: `feat(finance): drain alipay capture on unlock/resume`.

---

### Task 7: BudgetMeter + Home daily card

**Files:**
- Create: `src/sections/finance/BudgetMeter.jsx`
- Modify: `src/sections/Home.jsx`

**Interfaces:**
- Consumes: `budgetStatus`, `spendingInPeriod`, `localDateStr`,
  `isCaptureEnabled`, `openCaptureSettings`, and `makeFormatter`
  (whatever Finance uses to make `fmt`; import it from the same place).
- Produces:
  `BudgetMeter({ label, spent, limit, fmt, sub?: ReactNode, onClick? })`.
  - Bar width is `min(pct,100)%` with `transition: width 0.6s ease`.
  - Colour comes from the state.
  - The right-hand label is `fmt(spent) / fmt(limit)`.
  - The line below reads `fmt(remaining) left`, or `fmt(-remaining) over`
    in `T.bad` when the state is over.

Home changes:
- `Home({ onNavigate })` passes `onNavigate` down to `HomeView`.
- `refresh()` also loads `KEYS.FIN_DATA`.
- Add a `fin-data-changed` listener that calls `refresh`.
- Add a `DailyBudgetCard`, placed first in the home view, under a
  `SectionTitle` with icon `wallet`, label "Today's spending" and colour
  `T.finance`.
  - If `dailyBudget` is set, show a `BudgetMeter` with the sub line
    `last: {fmt(amount)} at {HH:MM}`, taken from today's newest expense.
    Use the `capturedAt` time if present, otherwise just the amount.
    Clicking it calls `onNavigate('finance')`.
  - If it isn't set, show a row "Set a daily budget →" that calls
    `onNavigate('finance','settings')`.
  - On Android with `isCaptureEnabled()` false, add a hint line "Turn on
    Alipay auto-capture →" that calls `openCaptureSettings()`.

- [ ] **Step 1:** Implement `BudgetMeter.jsx` and the Home changes.
- [ ] **Step 2:** Run `npm run build`, then `npm run dev`. With
      `dailyBudget: 150` (temporarily set it in `FIN_DATA` via devtools if
      Task 8 isn't done yet), add manual expenses for today:
      - 86 → `¥86 / ¥150`, green
      - total 120 → amber
      - total 170 → red, "¥20 over"

      Expected: the bar animates between states.
- [ ] **Step 3:** Commit: `feat(home): daily budget meter`.

---

### Task 8: Finance settings + overall budgets

**Files:**
- Modify: `src/sections/finance/Finance.jsx`

Changes:
- **SettingsTab, a "Spending budgets" card.** Three number inputs: Daily,
  Weekly and Monthly. An empty input saves `null`. Save on blur through the
  existing settings patcher (`setTranslateSettings` is a generic
  `settings` patch; rename it to `setSettings` and update its callers).
- **SettingsTab, an "Alipay auto-capture" card.** Only rendered when
  `isAndroid()`.
  - A status line, "On" or "Off", from `isCaptureEnabled()`, refreshed on
    focus or visibility.
  - A "Turn on" button that calls `openCaptureSettings()`.
  - A toggle for "Ask me when it can't tell what a payment was", bound to
    `capturePromptEnabled` and defaulting to true.
  - A collapsible "Capture log (N)" listing `captureLog` entries as the
    time, title and text.
- **Budgets tab.** Above the per-category list, add `BudgetMeter` rows for
  "This week" and "This month", using `spendingInPeriod(…,'week'|'month', new Date())`
  against `weeklyBudget` and `monthlyBudget`. A row is hidden when its
  limit is null, and a hint line reads "Set weekly/monthly budgets in
  Settings".

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run `npm run build` and `npm run dev`. Check that the
      budgets persist across a reload, and that the week and month rows
      reflect existing transactions and change colour at 75% and 100%.
- [ ] **Step 3:** Commit: `feat(finance): overall budgets + auto-capture settings`.

---

### Task 9: On-device verification (with the user)

- [ ] Install the debug build. Then, in Finance settings, tap "Turn on"
      and grant notification access to Superapp.
- [ ] Order from 美团 with Alipay. The meter shows the amount on the next
      open, as 美团 · Food.
- [ ] Pay a shop by scanning a QR code. After about 2 minutes the prompt
      appears. Tap Transport, and the transaction shows Transport and
      `user`.
- [ ] With the Finance tab open, background the app, pay, and return.
      Expected: the new transaction appears, and nothing previously shown
      is lost.
- [ ] Import that day's Alipay CSV. The summary shows "N matched", and
      there are no duplicates.
- [ ] Check the capture log for any unparsed Alipay notifications. Any new
      phrasings become extra test fixtures in Task 2's test file.

---

## Deliberately left out

- Local notifications when the daily budget passes 75% or 100%. The spec
  left this optional, and the meter covers it.
- Opening a specific transaction's editor from the prompt. Tapping the
  prompt body opens the app, and the new transaction is at the top of
  Finance → Transactions.
