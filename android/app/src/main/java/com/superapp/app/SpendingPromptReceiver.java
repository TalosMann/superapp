package com.superapp.app;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import org.json.JSONObject;

/** Records a one-tap prompt answer as a `tag` queue record and dismisses the prompt. */
public class SpendingPromptReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        String alipayKey = intent.getStringExtra("alipayKey");
        String categoryId = intent.getStringExtra("categoryId");
        int notifId = intent.getIntExtra("notifId", 0);
        if (alipayKey == null || categoryId == null) return;
        try {
            JSONObject rec = new JSONObject()
                    .put("kind", "tag").put("key", "tag|" + alipayKey)
                    .put("alipayKey", alipayKey).put("categoryId", categoryId);
            CaptureQueue.add(ctx, rec);
        } catch (Exception e) {
            android.util.Log.e("AlipayCapture", "prompt tag failed", e);
        }
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(notifId);
    }
}
