package com.superapp.app;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * Persistent queue of raw capture records (Alipay notifications, companion-app
 * post times, prompt answers), drained by the JS side via AlipayCapturePlugin.
 *
 * Lives in SharedPreferences rather than the app's SQLite DB on purpose: the
 * listener runs while the WebView is closed and the PIN-locked, encrypted DB is
 * unavailable. Records are only removed when JS acks them after saving.
 */
public final class CaptureQueue {
    static final String PREFS = "superapp_capture";
    static final String KEY_QUEUE = "queue";
    static final String KEY_WATCHED = "watchedApps";
    static final String KEY_PROMPT = "promptEnabled";
    private static final int MAX_RECORDS = 500;

    private CaptureQueue() {}

    static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Appends unless a record with the same key exists. Returns true if added. */
    public static synchronized boolean add(Context ctx, JSONObject record) {
        JSONArray arr = all(ctx);
        String key = record.optString("key");
        for (int i = 0; i < arr.length(); i++) {
            JSONObject r = arr.optJSONObject(i);
            if (r != null && key.equals(r.optString("key"))) return false;
        }
        arr.put(record);
        // Cap so a never-opened app can't grow the prefs file forever. Only
        // companion-app hints are evicted; payments and prompt answers never.
        if (arr.length() > MAX_RECORDS) {
            List<String> kinds = new ArrayList<>();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject r = arr.optJSONObject(i);
                kinds.add(r == null ? "app" : r.optString("kind"));
            }
            JSONArray trimmed = new JSONArray();
            for (int i : QueuePolicy.indicesToKeep(kinds, MAX_RECORDS)) trimmed.put(arr.opt(i));
            arr = trimmed;
        }
        prefs(ctx).edit().putString(KEY_QUEUE, arr.toString()).commit();
        return true;
    }

    public static synchronized JSONArray all(Context ctx) {
        try {
            return new JSONArray(prefs(ctx).getString(KEY_QUEUE, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    public static synchronized void remove(Context ctx, Set<String> keys) {
        JSONArray arr = all(ctx);
        JSONArray kept = new JSONArray();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject r = arr.optJSONObject(i);
            if (r != null && !keys.contains(r.optString("key"))) kept.put(r);
        }
        prefs(ctx).edit().putString(KEY_QUEUE, kept.toString()).commit();
    }
}
