package com.superapp.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import androidx.core.app.NotificationCompat;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Listens for Alipay payment notifications (交易提醒 · 你有一笔29.46元的支出…)
 * and posts from a small list of companion apps (美团, 滴滴, 淘宝…).
 *
 * - Alipay: queues the raw title/text; parsing is done in JS (alipayCapture.js).
 * - Companion apps: queues ONLY { pkg, postedAt } — never their content.
 * - If a payment has no companion post within [-5 min, +2 min], posts a
 *   one-tap "what was it?" prompt two minutes after the payment.
 */
public class AlipayNotificationListener extends NotificationListenerService {
    static final String ALIPAY_PKG = "com.eg.android.AlipayGphone";
    static final String CHANNEL_ID = "spending_prompts";
    static final long WINDOW_BEFORE_MS = 5 * 60_000L;
    static final long WINDOW_AFTER_MS = 2 * 60_000L;
    static final long PROMPT_DELAY_MS = 2 * 60_000L;
    private static final Pattern AMOUNT_RE = Pattern.compile("一笔([\\d,，.]+)元的(支出|收入)");

    private final Handler handler = new Handler(Looper.getMainLooper());
    // Companion post times seen by this process; the queue may already have
    // been drained/acked, so the prompt check consults both.
    private final List<Long> recentAppPosts = new ArrayList<>();
    private final Map<String, Long> lastPostByPkg = new HashMap<>();

    @Override
    public void onListenerDisconnected() {
        // Access revoked / service unbound: don't post prompts from a dead listener.
        handler.removeCallbacksAndMessages(null);
        super.onListenerDisconnected();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            Notification n = sbn.getNotification();
            if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
            String pkg = sbn.getPackageName();
            long postedAt = sbn.getPostTime();

            if (ALIPAY_PKG.equals(pkg)) {
                Bundle ex = n.extras;
                String title = str(ex, Notification.EXTRA_TITLE);
                String text = str(ex, Notification.EXTRA_TEXT);
                String bigText = str(ex, Notification.EXTRA_BIG_TEXT);
                String key = QueuePolicy.alipayKey(sbn.getKey(), n.when, postedAt);
                JSONObject rec = new JSONObject()
                        .put("kind", "alipay").put("key", key).put("postedAt", postedAt)
                        .put("title", title).put("text", text).put("bigText", bigText);
                boolean added = CaptureQueue.add(this, rec);
                String amount = parseExpenseAmount(title + " " + text + " " + bigText);
                if (added && amount != null && promptEnabled(this)) {
                    handler.postDelayed(() -> maybePrompt(key, postedAt, amount), PROMPT_DELAY_MS);
                }
            } else if (isWatched(this, pkg) && !QueuePolicy.isIgnorableCompanion(n.flags)) {
                Long last = lastPostByPkg.get(pkg);
                if (QueuePolicy.shouldCoalesce(last, postedAt)) return;
                lastPostByPkg.put(pkg, postedAt);
                JSONObject rec = new JSONObject()
                        .put("kind", "app").put("key", pkg + "|" + postedAt)
                        .put("pkg", pkg).put("postedAt", postedAt);
                CaptureQueue.add(this, rec);
                synchronized (recentAppPosts) {
                    recentAppPosts.add(postedAt);
                    long cutoff = System.currentTimeMillis() - 15 * 60_000L;
                    for (Iterator<Long> it = recentAppPosts.iterator(); it.hasNext(); ) {
                        if (it.next() < cutoff) it.remove();
                    }
                }
            }
        } catch (Exception e) {
            android.util.Log.e("AlipayCapture", "onNotificationPosted failed", e);
        }
    }

    private void maybePrompt(String alipayKey, long paidAt, String amount) {
        if (hasCompanionPost(paidAt)) return;
        postPrompt(this, alipayKey, amount);
    }

    private boolean hasCompanionPost(long paidAt) {
        long lo = paidAt - WINDOW_BEFORE_MS, hi = paidAt + WINDOW_AFTER_MS;
        synchronized (recentAppPosts) {
            for (long t : recentAppPosts) if (t >= lo && t <= hi) return true;
        }
        JSONArray q = CaptureQueue.all(this);
        for (int i = 0; i < q.length(); i++) {
            JSONObject r = q.optJSONObject(i);
            if (r == null || !"app".equals(r.optString("kind"))) continue;
            long t = r.optLong("postedAt");
            if (t >= lo && t <= hi) return true;
        }
        return false;
    }

    static String parseExpenseAmount(String hay) {
        Matcher m = AMOUNT_RE.matcher(hay);
        if (!m.find() || !"支出".equals(m.group(2))) return null;
        return m.group(1).replace(",", "").replace("，", "");
    }

    static boolean promptEnabled(Context ctx) {
        return CaptureQueue.prefs(ctx).getBoolean(CaptureQueue.KEY_PROMPT, true);
    }

    static boolean isWatched(Context ctx, String pkg) {
        try {
            JSONArray apps = new JSONArray(CaptureQueue.prefs(ctx).getString(CaptureQueue.KEY_WATCHED, "[]"));
            for (int i = 0; i < apps.length(); i++) {
                JSONObject a = apps.optJSONObject(i);
                if (a != null && pkg.equals(a.optString("pkg"))) return true;
            }
        } catch (JSONException ignored) {}
        return false;
    }

    private static String str(Bundle ex, String k) {
        if (ex == null) return "";
        CharSequence cs = ex.getCharSequence(k);
        return cs == null ? "" : cs.toString();
    }

    // ── One-tap prompt ──────────────────────────────────────────────────────

    static void postPrompt(Context ctx, String alipayKey, String amount) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL_ID, "Spending prompts", NotificationManager.IMPORTANCE_LOW));
        }
        int notifId = alipayKey.hashCode();
        int immutable = Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0;

        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        PendingIntent content = launch == null ? null
                : PendingIntent.getActivity(ctx, notifId, launch, immutable | PendingIntent.FLAG_UPDATE_CURRENT);

        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_spending)
                .setContentTitle("¥" + amount + " — what was it?")
                .setContentText("Tap a category, or open Superapp to choose another")
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setAutoCancel(true);
        if (content != null) b.setContentIntent(content);

        String[][] actions = { { "food", "Food" }, { "transport", "Transport" }, { "shopping", "Shopping" } };
        for (int i = 0; i < actions.length; i++) {
            Intent tap = new Intent(ctx, SpendingPromptReceiver.class)
                    .putExtra("alipayKey", alipayKey)
                    .putExtra("categoryId", actions[i][0])
                    .putExtra("notifId", notifId);
            PendingIntent pi = PendingIntent.getBroadcast(ctx, notifId * 31 + i, tap, immutable | PendingIntent.FLAG_UPDATE_CURRENT);
            b.addAction(0, actions[i][1], pi);
        }
        nm.notify(notifId, b.build());
    }
}
