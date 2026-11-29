package com.superapp.app;

import android.app.Notification;

import java.util.ArrayList;
import java.util.List;

/**
 * Pure decision rules for the capture queue (unit-tested in QueuePolicyTest).
 *
 * The queue must never lose an Alipay payment or a prompt answer. Companion-app
 * records are only hints, so they are the ones throttled and evicted:
 * navigation/ride apps (高德, 滴滴) re-post ongoing notifications constantly and
 * would otherwise flood the queue while Superapp isn't opened.
 */
final class QueuePolicy {
    static final long COALESCE_MS = 60_000L;

    private QueuePolicy() {}

    /** Ongoing/foreground-service notifications (navigation, trip progress) say nothing about a purchase. */
    static boolean isIgnorableCompanion(int flags) {
        return (flags & (Notification.FLAG_ONGOING_EVENT | Notification.FLAG_FOREGROUND_SERVICE)) != 0;
    }

    /** True when the same companion package already posted within the last 60 s. */
    static boolean shouldCoalesce(Long lastPostedAt, long postedAt) {
        return lastPostedAt != null && postedAt - lastPostedAt < COALESCE_MS;
    }

    /**
     * Indices (ascending, oldest first) to keep when the queue exceeds `max`.
     * Drops the oldest `app` records first; `alipay` and `tag` records are always
     * kept, even if that leaves the queue above the cap.
     */
    static List<Integer> indicesToKeep(List<String> kinds, int max) {
        int excess = kinds.size() - max;
        List<Integer> keep = new ArrayList<>();
        for (int i = 0; i < kinds.size(); i++) {
            if (excess > 0 && "app".equals(kinds.get(i))) { excess--; continue; }
            keep.add(i);
        }
        return keep;
    }

    /**
     * Dedupe key for an Alipay notification. Uses Notification.when (kept across
     * updates of the same notification) so an update/repost isn't counted as a
     * second payment; falls back to postTime when `when` is unset.
     */
    static String alipayKey(String sbnKey, long when, long postTime) {
        return sbnKey + "|" + (when > 0 ? when : postTime);
    }
}
