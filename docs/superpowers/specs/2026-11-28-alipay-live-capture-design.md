# Alipay live capture + daily budget meter — design

Date: 2026-11-28 · Status: approved by user 2026-11-29

## Intent

Today the user downloads their Alipay transaction history once a month and
uploads the CSV into Superapp. They want Superapp to stay up to date by
itself, current every time they open it, and to show a daily budget on the
home page that fills with each purchase and turns red when they're close to
or over the limit.

Alipay has no API that lets an app read a person's own transactions. The
Open Platform only serves merchants, and the emailed statement has to be
requested by hand each time. So "automatic" here means capturing Alipay's
own payment notifications on the phone as they arrive.

## Goals

1. **Live capture (Android).** Each Alipay payment notification becomes a
   Finance expense transaction without the user doing anything. This works
   even when Superapp is closed, and the transaction shows up the next time
   the app opens.
2. **CSV import stays as a catch-up.** Importing a statement fills gaps and
   upgrades transactions that were already captured live. It must never
   double-count a payment that a notification already logged.
3. **Daily budget meter on Home.** A fixed daily amount set by the user. The
   bar fills with today's expenses. Green under 75%, amber from 75%, red at
   100% or more, and past the limit it reads "¥X over". Tapping it opens
   Finance.
4. **Overall weekly and monthly budgets in the Finance tab**, with the same
   colour thresholds. These are separate from the existing per-category
   monthly budgets, which stay as they are.

## Non-goals

- WeChat Pay, bank SMS and any source other than Alipay.
- Backfilling history from before capture was turned on (CSV import does that).
- Weekly or monthly figures on the Home page.
- Desktop/Electron and web: there is no capture there. The meter still works
  from CSV and manual transactions.
- Daily limit derived from the monthly budget. The user chose a fixed amount.

## Anti-goals

- **Double-counting.** A payment counted twice makes the meter lie, which is
  worse than having no meter.
- **Silent loss.** A notification that arrives while the app is closed, or
  that fails to parse, must not just vanish. It stays queued, or it gets
  logged where the user can see it.
- **Broad permissions.** Use notification access only. No accessibility
  service, no screen scraping.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | Notification capture only | Live, but leaves gaps permanently (notifications off, phone off, missed formats) |
| **B (chosen)** | **Notification capture + CSV import as reconciliation** | Live, gaps can be filled; costs a cross-source dedup step |
| C | Accessibility-service scraping of Alipay's bill screen | Gets full history but breaks on every Alipay update and needs a very broad permission |

The user picked B.

## Design

### 1. Native capture (Android, Java)

- **`AlipayNotificationListener extends NotificationListenerService`**
  - Declared in `AndroidManifest.xml` with
    `BIND_NOTIFICATION_LISTENER_SERVICE`.
  - In `onNotificationPosted` it ignores every package except
    `com.eg.android.AlipayGphone`.
  - For Alipay notifications it appends a raw record to a persistent queue:
    `{ key: sbn.getKey(), postedAt: sbn.getPostTime(), title, text, bigText }`.
  - The queue is a JSON file in app-private storage, or SharedPreferences.
  - **No parsing happens natively.** Alipay's wording changes, and the
    parsing rules need to be easy to iterate and test in JS.
  - Duplicate reposts with the same `key` + `postedAt` are dropped at enqueue.
- **Capacitor plugin `AlipayCapture`**, registered in `MainActivity`:
  - `isEnabled()`: whether notification access is granted.
  - `openSettings()`: opens `Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS`.
  - `drain()`: returns all queued records. The caller must then call
    `ack(keys)` to remove them, so a crash between drain and save loses
    nothing.
  - `ack(keys)`.
- **JS wrapper** `src/sections/finance/alipayCapture.js`. It is a no-op
  unless `isAndroid()`, matching `platform.js` conventions.

### 2. Parsing (JS)

`parseAlipayNotification(record)` lives in
`src/sections/finance/alipayCapture.js` and returns either
`{ amount, desc, type:'expense', capturedAt }` or `null`.

- **Confirmed format** (real sample from the user, 2026-11-28):
  title `交易提醒`, text `你有一笔29.46元的支出，点击领取2个支付宝积分。`
  Parse with `/一笔([\d,，.]+)元的(支出|收入)/` over title + text + bigText.
  The trailing 积分 promo text varies and is ignored. This sample is the
  first test fixture.
- **Only `支出` (outgoing) becomes a transaction.** `收入`, refunds,
  余额宝 earnings and marketing notifications return `null`.
- **The notification carries no merchant name.** The category and a
  better description come from section 2b. With no guess, `desc` is
  `"Alipay payment"`.
- Natively, ignore group-summary notifications (`FLAG_GROUP_SUMMARY`) so
  Alipay's stacked bundle doesn't produce an extra record.
- **Unparsed Alipay notifications** go to a capped capture log (last 50,
  stored in FIN_DATA). A "Capture log" view in Finance settings shows them,
  so the user can see what was missed and send samples to extend the parser.
- Category defaults to `other` when neither 2b nor the prompt supplies one.

### 2b. Category: guess from the companion app, else ask

The user's real sample showed 美团 "商家已接单" at 11:53, the same minute as
Alipay's 29.46元 payment. The app that posts just before or after a payment
usually says what the payment was for.

**Native side** (same listener, same permission):

- It also watches a **list of companion-app packages**. JS supplies the list
  through `AlipayCapture.setWatchedApps([{ pkg, label }])`, which is stored
  in SharedPreferences so it survives restarts and can grow without a
  rebuild.
- For a watched app it enqueues **only** `{ kind:'app', pkg, postedAt }`.
  **It never stores the title or text** of other apps' notifications.
- Alipay records gain `kind:'alipay'`.

**JS inference** `inferCategory(payment, appRecords)`:

- It looks at companion posts in the window **[payment − 5 min,
  payment + 2 min]** and takes the nearest one by time.
- The mapping lives in a JS table `COMPANION_APPS`:
  `{ pkg, label, categoryId }`.
- On a match: `categoryId` from the table, `desc` = the app label (e.g.
  `"美团"`), and `categorySource:'app-guess'`.

**Default table.** The builder verifies each package name.

| Category | Packages |
|---|---|
| `food` | 美团 `com.sankuai.meituan`, 美团外卖 `com.sankuai.meituan.takeoutnew`, 饿了么 `me.ele`, 瑞幸 `com.lucky.luckyclient`, 肯德基 `com.yek.android.kfc.activitys` |
| `transport` | 滴滴 `com.sdu.didi.psnger`, 高德 `com.autonavi.minimap`, 12306 `com.MobileTicket` |
| `shopping` | 淘宝 `com.taobao.taobao`, 京东 `com.jingdong.app.mall`, 拼多多 `com.xunmeng.pinduoduo` |

**One-tap prompt when there's no guess:**

- The decision has to be native, because Superapp's JS isn't running when
  the payment happens.
- On an Alipay payment notification, the service schedules a check
  **2 minutes later** (a `Handler.postDelayed`). If no watched app posted
  in [−5, +2] min, it posts its own notification on a low-importance
  channel, "Spending prompts":
  **"¥29.46 — what was it?"** with action buttons **Food · Transport ·
  Shopping**. Android allows at most 3 buttons. Tapping the body opens
  Superapp's transaction editor for that payment.
- A button tap goes to a `BroadcastReceiver`, which enqueues
  `{ kind:'tag', alipayKey, categoryId }` and dismisses the prompt. Drain
  applies it with `categorySource:'user'`.
- The native check only asks "did any watched app post in the window?". The
  real category mapping stays in JS.
- The prompt can be turned off in Finance settings
  (`AlipayCapture.setPromptEnabled(bool)`). It is on by default.

**Precedence:** a user tap beats a CSV import, and a CSV import beats an
app guess. On CSV reconciliation, the CSV's merchant name always replaces
`desc`, but `categoryId` is only overwritten when `categorySource !== 'user'`.

### 3. Draining into Finance

- **When:** on app start, and on each `visibilitychange` → visible. This is
  the same trigger Home already uses to refresh.
- **Who:** a single `syncAlipayCapture()` function, called from the app
  shell, so it runs whichever tab is open.
- **What it does:** drain, parse, then write new transactions into
  FIN_DATA. Each transaction is
  `{ ..., source:'alipay-notif', capturedAt, notifKey, tags:['alipay','live'] }`
  and is deduped by `notifKey` against existing transactions. It saves, then
  calls `ack`.
- **Date:** each transaction's `date` is the **local** date of `capturedAt`,
  not `toISOString()`, which is UTC and would put early-morning purchases in
  China on the wrong day.

### 4. CSV reconciliation (change to `buildImportTransactions`)

For each CSV expense row with no `sourceKey` match, look for an unmatched
existing `alipay-notif` transaction with:

- the same amount (to the cent), and
- `capturedAt` within ±10 minutes of the CSV row's full timestamp
  (`交易时间` / `记录时间`). The parser must keep the time portion of the
  timestamp, not just the date.

If one is found, **upgrade that transaction in place** instead of inserting a
new one:

- set `sourceKey` and the CSV-derived `desc`; set `categoryId` from the CSV
  unless `categorySource` is `user` (see 2b precedence);
- keep `id` and `capturedAt`;
- set `source:'alipay'` and add `reconciled:true`.

Each notification transaction can match at most one CSV row, choosing the
closest time if there are several. The import summary reports
"N new, M matched to live captures, K skipped".

### 5. Budget data

Add to `FIN_DATA.settings`:

```js
dailyBudget:   number | null   // null = meter hidden / "Set a daily budget" prompt
weeklyBudget:  number | null
monthlyBudget: number | null
```

These are kept separate from the per-category `budgets` array on purpose,
because they are overall totals.

New helper in `data.js`: `spendingInPeriod(transactions, period, now)`.

- It sums `type==='expense'` amounts for the local day, the week (Monday
  start) or the calendar month.
- Every source counts: `alipay-notif`, `alipay` CSV and manual entries.
  Income does not count.
- `budgetStatus(spent, limit)` returns
  `{ pct, state: 'ok'|'warn'|'over', remaining }`, where `warn` means at
  least 75% and `over` means at least 100%.

### 6. Home: daily meter

There is a new card in `HomeView`, near the top. It loads `KEYS.FIN_DATA`
in the existing `refresh()` call.

```
 Today's spending
 ┌──────────────────────────────┐
 │████████████░░░░░░░░░░░░░░░░░░│  ¥86 / ¥150
 └──────────────────────────────┘
 ¥64 left · last: ¥29.46 at 11:53
```

- The fill animates width on change. That is the "fills with each purchase"
  feel, and it plays on open when new captures were drained.
- Bar colour comes from `budgetStatus`, using theme tokens from `theme.js`
  (the existing green, amber and red). When over, the bar is full, red, and
  reads "¥20 over".
- With `dailyBudget` unset, the card shows "Set a daily budget →", which
  opens Finance settings.
- On Android with notification access off, there is a small hint line:
  "Turn on Alipay auto-capture →", which calls `openSettings()`.
- Tapping the card navigates to Finance.

### 7. Finance tab

- **Settings:** inputs for the daily, weekly and monthly budget, an Alipay
  auto-capture status with an enable button, and the capture log.
- **Budgets tab:** two new rows above the per-category list, "This week" and
  "This month". They use the same bar component and the same thresholds.
- **Notifications:** optionally, reuse `checkBudgetAlerts`' persisted-dedup
  pattern to fire one local notification when the daily budget crosses 75%
  and one when it crosses 100%, keyed by date. This is the builder's call
  whether to include it; it's cheap given the existing pattern.

## Constraints

- Capacitor 6, React (Vite), plain JS. FIN_DATA is a single JSON blob via
  `storage.js`, which is encrypted SQLite on Android.
- The native side must write to its own queue, not to the SQLite DB. It runs
  while the WebView and the PIN-locked DB are unavailable.
- `isAndroid()` gates everything native. Web and Electron behave as if
  capture doesn't exist.
- Backups (`backup.js`) and Drive sync already carry FIN_DATA, so the new
  fields travel with them and need no extra work.

## Builder's calls (made in this doc, the user can override)

- Thresholds: 75% warn, 100% over. Week starts Monday. Reset at local
  midnight.
- Category for live captures defaults to `other`.
- Reconciliation window ±10 min, exact amount.
- Parsing in JS, not Java. Raw queue with drain/ack.
- Add `vitest` as a dev dependency for unit tests of the parser,
  reconciliation and period math. The project has no test runner today.

## Left to the builder

- Extra regexes for any other Alipay phrasings that show up in the capture
  log (the main payment format is already confirmed above).
- Queue storage choice (file or SharedPreferences).
- Meter styling details, within the existing Home card look.
- Whether to ship the daily-threshold local notifications.
