package com.msgsync.client;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.os.Bundle;

// Only installed with the instrumentation APK. Never accepts arbitrary notification text.
public final class Fixture extends Activity {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        try {
            String task=getIntent().getStringExtra("fixture");
            NotificationManager manager=getSystemService(NotificationManager.class);
            if ("remove".equals(task)) manager.cancel(710);
            if ("post".equals(task) || "update".equals(task) || "private".equals(task)) {
                manager.createNotificationChannel(new NotificationChannel("test","演示",NotificationManager.IMPORTANCE_LOW));
                String body="post".equals(task)?"图书馆已保留你的预约。":
                    "update".equals(task)?"预约取书时间改到周六。":"私密测试，不应被转发。";
                manager.notify(710,new Notification.Builder(this,"test")
                    .setContentTitle("青禾书店").setContentText(body)
                    .setVisibility("private".equals(task)?Notification.VISIBILITY_SECRET:Notification.VISIBILITY_PRIVATE)
                    .setSmallIcon(android.R.drawable.ic_dialog_info).setOnlyAlertOnce(true).build());
            }
        } finally { finish(); }
    }
}
