package com.msgsync.client;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import org.json.JSONObject;

final class Alerts {
    static final int BACKGROUND_ID = 221;
    private static final String SYNC="connection", MESSAGE="inbox";
    private final Context app;
    private final NotificationManager manager;
    Alerts(Context context) {
        app = context;
        manager = context.getSystemService(NotificationManager.class);
        NotificationChannel bg = new NotificationChannel(SYNC,"后台同步",NotificationManager.IMPORTANCE_LOW);
        bg.setShowBadge(false);
        manager.createNotificationChannel(bg);
        manager.createNotificationChannel(new NotificationChannel(MESSAGE,"新消息",NotificationManager.IMPORTANCE_HIGH));
    }
    private Notification.Builder base(String channel) {
        PendingIntent open = PendingIntent.getActivity(app,0,new Intent(app,Home.class)
                .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Builder(app,channel).setContentIntent(open)
                .setSmallIcon(R.drawable.notification).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setLocalOnly(true).setOnlyAlertOnce(true);
    }
    boolean enabled() {
        return manager.areNotificationsEnabled() && (Build.VERSION.SDK_INT<33 ||
            app.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)==PackageManager.PERMISSION_GRANTED)
            && manager.getNotificationChannel(MESSAGE).getImportance()!=NotificationManager.IMPORTANCE_NONE;
    }
    Notification foreground() {
        return base(SYNC).setContentTitle("MsgSync").setContentText("已开启后台同步")
            .setCategory(Notification.CATEGORY_SERVICE).setOngoing(true).build();
    }
    void show(JSONObject e) throws Exception {
        String id = e.getString("from")+":"+e.getString("item");
        if ("remove".equals(e.optString("op"))) { manager.cancel(id,1); return; }
        if (!enabled()) return;
        String preview=e.optString("preview","hidden");
        String title = CapturePolicy.previewTitle(e,preview);
        if (title.isEmpty()) title=e.optString("appLabel","MsgSync");
        String body = "full".equals(preview)?e.optString("body",""):"收到一条消息";
        Notification n=base(MESSAGE).setContentTitle(title).setContentText(body).setAutoCancel(true)
            .setStyle(new Notification.BigTextStyle().bigText(body)).setCategory(Notification.CATEGORY_MESSAGE)
            .setWhen(e.getLong("at")).build();
        try {manager.notify(id,1,n);} catch (SecurityException ignored) { /* Permission was just revoked. */ }
    }
    void clear() { manager.cancelAll(); }
}
