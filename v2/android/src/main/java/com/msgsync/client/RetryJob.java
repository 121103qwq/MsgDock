package com.msgsync.client;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.os.Handler;
import android.os.Looper;

public final class RetryJob extends JobService {
    private final Handler main = new Handler(Looper.getMainLooper());
    private JobParameters active;
    private final Runnable timeout = ()->finish(true);
    @Override public boolean onStartJob(JobParameters params) {
        SyncApp app=(SyncApp)getApplication();
        app.job=this;
        active=params;
        main.postDelayed(timeout,45000);
        app.retry();
        return true;
    }
    void finish(boolean again) {
        if (active==null) return;
        main.removeCallbacks(timeout);
        SyncApp app=(SyncApp)getApplication();
        if (app.job==this) app.job=null;
        JobParameters params=active;
        active=null;
        jobFinished(params,again);
        app.releaseIfIdle();
    }
    @Override public boolean onStopJob(JobParameters params) {
        SyncApp app=(SyncApp)getApplication();
        main.removeCallbacks(timeout);
        if (app.job==this) app.job=null;
        active=null;
        app.releaseIfIdle();
        return true;
    }
}
