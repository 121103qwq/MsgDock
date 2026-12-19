package com.msgsync.client;

import android.app.Application;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.BroadcastReceiver.PendingResult;
import android.content.ComponentName;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Handler;
import android.os.Looper;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public final class SyncApp extends Application {
    private static final int RETRY = 31418;
    final ExecutorService io = Executors.newSingleThreadExecutor();
    final Handler main = new Handler(Looper.getMainLooper());
    private final Set<PendingResult> broadcasts = new LinkedHashSet<>();
    private final Runnable release = this::releaseNow;
    private void releaseNow() {
        if (home != null || job != null || regular || shell==null) return;
        shell.dispose();
        shell=null;
    }
    private final ConnectivityManager.NetworkCallback network = new ConnectivityManager.NetworkCallback() {
        @Override public void onAvailable(Network n) {
            main.post(()->{ if (shell!=null && (regular || home!=null)) shell.event("network",true); });
        }
    };
    volatile Home home;
    private Shell shell;
    private boolean regular, alive;
    RetryJob job;
    Vault vault;
    Alerts alerts;
    JobScheduler scheduler;
    @Override public void onCreate() {
        super.onCreate();
        vault=new Vault(this);
        alerts=new Alerts(this);
        scheduler=getSystemService(JobScheduler.class);
        getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(network);
    }
    Shell shell() {
        main.removeCallbacks(release);
        if (shell==null) shell=new Shell(this);
        return shell;
    }
    void reset(Shell previous) {
        if (shell!=previous) return;
        previous.dispose();
        shell=null;
        if (home!=null) home.recreate();
        else if (regular) main.postDelayed(this::retry,4000);
    }
    void releaseIfIdle() {
        main.removeCallbacks(release);
        if (home==null && !regular && job==null) main.postDelayed(release,2400);
    }
    void background(Home owner) {
        if (home!=owner) return;
        home=null;
        if (shell!=null) shell.event("sleep",true);
        checkQueue(true);
    }
    void resumeWork(boolean fromBoot) {
        io.execute(()->{
            try {
                JSONObject s=vault.session();
                boolean start=regular(s);
                boolean waiting=vault.queued();
                main.post(()->{
                    stateChanged(start);
                    if (start) shell();
                    if (fromBoot && waiting) schedule();
                });
            } catch(Exception ex) { failure(); }
        });
    }
    boolean regular(JSONObject s) {
        return s!=null && s.optLong("expires")>System.currentTimeMillis()
            && !s.optJSONObject("settings").optBoolean("ultra");
    }
    void stateChanged(boolean enabled) {
        regular=enabled;
        Intent service=new Intent(this,KeepAlive.class);
        if (!enabled) {
            if (alive || home==null) stopService(service);
            alive=false;
        } else if (!alive) {
            try {
                startForegroundService(service);
                alive=true;
            } catch (RuntimeException denied) {
                alive=false;
                // Some vendors disallow background starts. Outgoing work still has a network job.
            }
        }
    }
    void logout() {
        stateChanged(false);
        alerts.clear();
        scheduler.cancel(RETRY);
        finishBroadcasts();
        if (job!=null) job.finish(false);
        releaseIfIdle();
    }
    private void schedule() {
        if (job!=null || scheduler.getPendingJob(RETRY)!=null) return;
        JobInfo info=new JobInfo.Builder(RETRY,new ComponentName(this,RetryJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true)
            .setMinimumLatency(regular?20000:90000)
            .setBackoffCriteria(regular?30000:180000,JobInfo.BACKOFF_POLICY_EXPONENTIAL).build();
        scheduler.schedule(info);
    }
    void retry() {
        main.removeCallbacks(release);
        shell().event("queued",true);
        shell().event("network",true);
    }
    private void done(PendingResult token) {
        if (token!=null && broadcasts.remove(token)) token.finish();
    }
    private void finishBroadcasts() {
        for (PendingResult token:broadcasts) token.finish();
        broadcasts.clear();
    }
    void failure() {
        main.post(()->{ if (shell!=null) shell.event("storage",false); });
    }
    void capture(String kind,String pkg,boolean smsApp,boolean remove,Callable<JSONObject> read,PendingResult token) {
        if (token!=null) {
            broadcasts.add(token);
            main.postDelayed(()->done(token),7600);
        }
        io.execute(()->{
            boolean queued=false;
            try {
                JSONObject s=vault.session();
                if (CapturePolicy.accepts(s,kind,pkg,smsApp,remove,System.currentTimeMillis())) {
                    JSONObject item=read.call();
                    if (item!=null) {
                        vault.enqueue(item);
                        queued=true;
                    }
                }
            } catch(Exception ex) { failure(); }
            if (!queued) main.post(()->done(token));
            else main.post(()->{
                schedule();
                shell().event("queued",true);
                if (home==null && !regular) {
                    main.removeCallbacks(release);
                    main.postDelayed(release,30000);
                }
            });
        });
    }
    void checkQueue(boolean leave) {
        io.execute(()->{
            try {
                boolean waiting=vault.queued();
                main.post(()->{
                    if (waiting) schedule();
                    else if (job==null && scheduler.getPendingJob(RETRY)!=null) scheduler.cancel(RETRY);
                    if (!leave || !waiting) {
                        finishBroadcasts();
                        if (job!=null) job.finish(waiting);
                        releaseIfIdle();
                    } else if (home==null && !regular) {
                        main.removeCallbacks(release);
                        main.postDelayed(release,30000);
                    }
                });
            } catch(Exception ex) { failure(); }
        });
    }
}
