package com.msgsync.client;

import android.app.Notification;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.provider.Telephony;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.os.Bundle;
import java.util.UUID;
import org.json.JSONObject;

public final class Listener extends NotificationListenerService {
    @Override public void onNotificationPosted(StatusBarNotification sbn) { collect(sbn,false); }
    @Override public void onNotificationRemoved(StatusBarNotification sbn) { collect(sbn,true); }
    private void collect(StatusBarNotification sbn, boolean remove) {
        String pkg=sbn.getPackageName();
        if (pkg==null || pkg.equals(getPackageName()) || sbn.getNotification()==null) return;
        Notification n=sbn.getNotification();
        if (!remove && ((n.flags & (Notification.FLAG_GROUP_SUMMARY|Notification.FLAG_FOREGROUND_SERVICE))!=0
             || n.visibility==Notification.VISIBILITY_SECRET)) return;
        boolean smsApp = pkg.equals(Telephony.Sms.getDefaultSmsPackage(this));
        long at = System.currentTimeMillis();
        SyncApp app = (SyncApp)getApplication();
        app.capture("notice",pkg,smsApp,remove,()->{
            JSONObject ev = new JSONObject().put("id",UUID.randomUUID().toString()).put("kind","notice")
                .put("app",pkg).put("smsApp",smsApp).put("key",sbn.getKey()).put("at",at)
                .put("op",remove?"remove":"upsert");
            if (remove) return ev;
            String appLabel=pkg;
            try {
                PackageManager pm=getPackageManager();
                ApplicationInfo info=pm.getApplicationInfo(pkg,0);
                appLabel=CapturePolicy.limit(pm.getApplicationLabel(info),120);
            } catch (PackageManager.NameNotFoundException ignored) {}
            Bundle extras=n.extras;
            if (extras==null) return null;
            String title=CapturePolicy.limit(extras.getCharSequence(Notification.EXTRA_TITLE),256);
            String body=CapturePolicy.limit(extras.getCharSequence(Notification.EXTRA_BIG_TEXT),8000);
            if (body.isEmpty()) body=CapturePolicy.limit(extras.getCharSequence(Notification.EXTRA_TEXT),8000);
            if (body.isEmpty() && title.isEmpty()) return null;
            return ev.put("title",title.isEmpty()?appLabel:title).put("appLabel",appLabel).put("body",body);
        },null);
    }
}
