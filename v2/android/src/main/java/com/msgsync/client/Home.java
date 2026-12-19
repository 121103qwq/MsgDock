package com.msgsync.client;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.WebView;
import android.widget.FrameLayout;
import java.util.function.Consumer;

public final class Home extends Activity {
    private SyncApp app;
    private Consumer<Boolean> callback;
    private boolean external;
    private FrameLayout root;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        app=(SyncApp)getApplication();
        // Keep messages and recovery screens out of the Android recent-apps thumbnail.
        if (Build.VERSION.SDK_INT>=33) setRecentsScreenshotEnabled(false);
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        root=new FrameLayout(this);
        if (Build.VERSION.SDK_INT>=30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view,insets)->{
                android.graphics.Insets i=insets.getInsets(android.view.WindowInsets.Type.systemBars()
                    |android.view.WindowInsets.Type.displayCutout()|android.view.WindowInsets.Type.ime());
                view.setPadding(i.left,i.top,i.right,i.bottom);
                return insets;
            });
        }
        if (Build.VERSION.SDK_INT>=33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
            android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,()->app.shell().event("back",true));
        setContentView(root);
    }
    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() { app.shell().event("back",true); }
    @Override public void onStart() {
        super.onStart();
        app.home=this;
        Shell s=app.shell();
        WebView view=s.view;
        if (view.getParent()!=root) {
            if (view.getParent() instanceof ViewGroup group) group.removeView(view);
            s.context.setBaseContext(this);
            root.addView(view,new FrameLayout.LayoutParams(-1,-1));
        }
        view.onResume();
        s.event("wake",true);
    }
    @Override public void onResume() {
        super.onResume();
        if (external) finishPermission(true);
        app.shell().event("caps",app.shell().caps());
    }
    @Override public void onStop() {
        if (app.home==this) {
            if (root.getChildCount()>0) {
                root.removeAllViews();
                app.shell().context.setBaseContext(app);
            }
            app.background(this);
        }
        super.onStop();
    }
    @Override public void onDestroy() {
        finishPermission(false);
        super.onDestroy();
    }
    private void finishPermission(boolean granted) {
        Consumer<Boolean> cb=callback;
        callback=null;
        external=false;
        if (cb!=null) cb.accept(granted);
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results) {
        super.onRequestPermissionsResult(code,permissions,results);
        if (code==42) finishPermission(results.length>0 && results[0]==PackageManager.PERMISSION_GRANTED);
    }
    void permission(String type,Consumer<Boolean> cb) {
        if (callback!=null) { cb.accept(false); return; }
        String permission=switch(type) {
            case "camera" -> Manifest.permission.CAMERA;
            case "sms" -> Manifest.permission.RECEIVE_SMS;
            case "notify" -> Build.VERSION.SDK_INT>=33?Manifest.permission.POST_NOTIFICATIONS:null;
            default -> null;
        };
        callback=cb;
        try {
            if (permission!=null && checkSelfPermission(permission)!=PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{permission},42);
                return;
            }
            if ("camera".equals(type)||"sms".equals(type)||("notify".equals(type)&&app.alerts.enabled())) {
                finishPermission(true);
                return;
            }
            Intent i=switch(type) {
                case "notices" -> new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
                case "notify" -> new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName());
                case "power" -> new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                default -> new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName()));
            };
            external=true;
            startActivity(i);
        } catch (RuntimeException ex) { finishPermission(false); }
    }
}
