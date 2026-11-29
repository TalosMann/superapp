package com.superapp.app;

import static org.junit.Assert.*;

import android.app.Notification;

import org.junit.Test;

import java.util.Arrays;
import java.util.List;

public class QueuePolicyTest {

    @Test
    public void ongoingAndForegroundCompanionNotificationsAreIgnored() {
        assertTrue(QueuePolicy.isIgnorableCompanion(Notification.FLAG_ONGOING_EVENT));
        assertTrue(QueuePolicy.isIgnorableCompanion(Notification.FLAG_FOREGROUND_SERVICE));
        assertFalse(QueuePolicy.isIgnorableCompanion(Notification.FLAG_AUTO_CANCEL));
        assertFalse(QueuePolicy.isIgnorableCompanion(0));
    }

    @Test
    public void companionPostsCoalesceWithin60Seconds() {
        assertFalse(QueuePolicy.shouldCoalesce(null, 1_000_000L));
        assertTrue(QueuePolicy.shouldCoalesce(1_000_000L, 1_059_999L));
        assertFalse(QueuePolicy.shouldCoalesce(1_000_000L, 1_060_000L));
    }

    @Test
    public void trimEvictsOldestAppRecordsFirstAndNeverPayments() {
        // oldest -> newest
        List<String> kinds = Arrays.asList("alipay", "app", "app", "tag", "app", "alipay");
        assertEquals(Arrays.asList(0, 3, 4, 5), QueuePolicy.indicesToKeep(kinds, 4));
    }

    @Test
    public void trimKeepsAllPaymentsEvenOverTheCap() {
        List<String> kinds = Arrays.asList("alipay", "app", "alipay", "tag");
        assertEquals(Arrays.asList(0, 2, 3), QueuePolicy.indicesToKeep(kinds, 2));
    }

    @Test
    public void trimIsNoOpUnderCap() {
        List<String> kinds = Arrays.asList("alipay", "app");
        assertEquals(Arrays.asList(0, 1), QueuePolicy.indicesToKeep(kinds, 5));
    }

    @Test
    public void alipayKeyUsesNotificationWhenSoUpdatesDedupe() {
        assertEquals("0|com.eg|1|null|1|1700000000000",
                QueuePolicy.alipayKey("0|com.eg|1|null|1", 1_700_000_000_000L, 1_700_000_005_000L));
        assertEquals("k|1700000005000", QueuePolicy.alipayKey("k", 0L, 1_700_000_005_000L));
    }
}
