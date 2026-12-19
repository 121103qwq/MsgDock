package com.msgsync.client;

import android.app.Service;
import android.content.Intent;
import android.os.IBinder;

/** Foreground lifetime applies to regular mode only. */
public final class KeepAlive extends Service {
    @Override public void onCreate() {
        super.onCreate();
        SyncApp app = (SyncApp)getApplication();
        startForeground(Alerts.BACKGROUND_ID,app.alerts.foreground());
        app.resumeWork(false);
    }
    @Override public int onStartCommand(Intent intent,int flags,int id) { return START_STICKY; }
    @Override public IBinder onBind(Intent intent) { return null; }
}
