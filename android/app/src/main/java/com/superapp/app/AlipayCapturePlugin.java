package com.superapp.app;

import android.content.Intent;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.HashSet;
import java.util.Set;

/** JS bridge for Alipay live capture — see src/sections/finance/alipayCapture.js. */
@CapacitorPlugin(name = "AlipayCapture")
public class AlipayCapturePlugin extends Plugin {

    @PluginMethod
    public void isEnabled(PluginCall call) {
        boolean on = NotificationManagerCompat.getEnabledListenerPackages(getContext())
                .contains(getContext().getPackageName());
        JSObject ret = new JSObject();
        ret.put("enabled", on);
        call.resolve(ret);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    @PluginMethod
    public void drain(PluginCall call) {
        try {
            JSObject ret = new JSObject();
            ret.put("records", new JSArray(CaptureQueue.all(getContext()).toString()));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("drain failed", e);
        }
    }

    @PluginMethod
    public void ack(PluginCall call) {
        try {
            JSArray keys = call.getArray("keys", new JSArray());
            Set<String> set = new HashSet<>();
            for (int i = 0; i < keys.length(); i++) set.add(keys.getString(i));
            CaptureQueue.remove(getContext(), set);
            call.resolve();
        } catch (Exception e) {
            call.reject("ack failed", e);
        }
    }

    @PluginMethod
    public void setWatchedApps(PluginCall call) {
        JSArray apps = call.getArray("apps", new JSArray());
        CaptureQueue.prefs(getContext()).edit().putString(CaptureQueue.KEY_WATCHED, apps.toString()).apply();
        call.resolve();
    }

    @PluginMethod
    public void setPromptEnabled(PluginCall call) {
        Boolean on = call.getBoolean("enabled", true);
        CaptureQueue.prefs(getContext()).edit().putBoolean(CaptureQueue.KEY_PROMPT, on == null || on).apply();
        call.resolve();
    }
}
