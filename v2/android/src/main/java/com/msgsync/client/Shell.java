package com.msgsync.client;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.NotificationManager;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.MutableContextWrapper;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.PersistableBundle;
import android.os.PowerManager;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.Map;
import java.util.TreeMap;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** No downloaded pages can execute in this WebView, including after a network error. */
final class Shell {
    private static final String ORIGIN=BuildConfig.ORIGIN;
    final MutableContextWrapper context;
    final WebView view;
    private final SyncApp app;
    private JavaScriptReplyProxy proxy;
    private volatile boolean closed;
    private final Lan lan;
    @SuppressLint("SetJavaScriptEnabled")
    Shell(SyncApp app) {
        this.app=app;
        context=new MutableContextWrapper(app);
        view=new WebView(context);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        WebSettings opts=view.getSettings();
        opts.setJavaScriptEnabled(true);
        opts.setDomStorageEnabled(false);
        opts.setAllowContentAccess(false);
        opts.setAllowFileAccess(false);
        opts.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        opts.setCacheMode(WebSettings.LOAD_NO_CACHE);
        opts.setJavaScriptCanOpenWindowsAutomatically(false);
        opts.setMediaPlaybackRequiresUserGesture(false);
        opts.setSaveFormData(false);
        view.setImportantForAutofill(WebView.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        CookieManager.getInstance().setAcceptCookie(false);
        view.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r) {
                Uri u=r.getUrl();
                if (!trusted(u)) return blocked();
                String path=u.getEncodedPath();
                if (path==null) return blocked();
                if (path.startsWith("/api/v2/") && !r.isForMainFrame()) return null;
                if (!"GET".equals(r.getMethod())) return blocked();
                String asset = r.isForMainFrame() ? "index.html" : switch (path) {
                    case "/app.js","/entry.js","/app.css","/home.css","/icon.svg" -> path.substring(1);
                    default -> "";
                };
                if (asset.isEmpty()) return blocked();
                String type=asset.endsWith(".js")?"application/javascript":asset.endsWith(".svg")?"image/svg+xml":
                    asset.endsWith(".css")?"text/css":"text/html";
                try {
                    return new WebResourceResponse(type,"utf-8",200,"OK",
                        Collections.singletonMap("Cache-Control","no-store"),app.getAssets().open(asset));
                } catch(IOException ex) {return blocked();}
            }
            @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail d) {
                app.main.post(()->app.reset(Shell.this));
                return true;
            }
        });
        view.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest request) {
                String[] res=request.getResources();
                if (app.home!=null && trusted(request.getOrigin()) && res.length==1 &&
                   PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res[0]) && granted(Manifest.permission.CAMERA))
                    request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                else request.deny();
            }
        });
        lan=new Lan(packet->app.main.post(()->event("lan",packet)));
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            view.loadDataWithBaseURL(null,"<meta charset=utf-8><p>请更新 Android 系统 WebView 后重新打开 MsgSync。</p>","text/html","UTF-8",null);
            return;
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))
          WebViewCompat.addWebMessageListener(view,"MsgSyncHost",Collections.singleton(ORIGIN),
            (v,msg,origin,main,reply)->{
                if (closed || !main || !trusted(origin)) return;
                proxy=reply;
                String input=msg.getData();
                if (input!=null) app.io.execute(()->dispatch(input,reply));
            });
        view.loadUrl(ORIGIN+"/");
    }
    private static boolean trusted(Uri u) {
        return u!=null && u.getUserInfo()==null && ORIGIN.equals(u.getScheme()+"://"+u.getEncodedAuthority());
    }
    private static WebResourceResponse blocked() {
        return new WebResourceResponse("text/plain","utf-8",403,"Forbidden",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
    }
    void dispose() {
        if (closed) return;
        closed=true;
        lan.close();
        proxy=null;
        if (view.getParent() instanceof ViewGroup group) group.removeView(view);
        view.destroy();
    }
    void event(String name,Object value) {
        if (proxy==null || closed) return;
        try { if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))
            proxy.postMessage(new JSONObject().put("event",name).put("value",value).toString()); }
        catch (JSONException|IllegalStateException ignored) { /* Renderer ended. Persistent work is retried. */ }
    }
    private void reply(JavaScriptReplyProxy to,int id,Object value,String error) {
        try {
            String data=new JSONObject().put("id",id).put("value",value==null?JSONObject.NULL:value).put("error",error).toString();
            app.main.post(()->{
                if (!closed && proxy==to) {
                    try { if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) to.postMessage(data); }
                    catch (IllegalStateException ignored) {}
                }
            });
        } catch(JSONException ignored) {}
    }
    private boolean granted(String permission) {return app.checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED;}
    private boolean listenerEnabled() {
        ComponentName own=new ComponentName(app,Listener.class);
        if (Build.VERSION.SDK_INT>=27)
            return app.getSystemService(NotificationManager.class).isNotificationListenerAccessGranted(own);
        String list=android.provider.Settings.Secure.getString(app.getContentResolver(),"enabled_notification_listeners");
        if (list!=null) for (String name:list.split(":")) if (own.equals(ComponentName.unflattenFromString(name))) return true;
        return false;
    }
    JSONObject caps() {
        JSONObject state=new JSONObject();
        try {
            state.put("vendor",Build.MANUFACTURER).put("sms",granted(Manifest.permission.RECEIVE_SMS))
                .put("notify",app.alerts.enabled())
                .put("notices",listenerEnabled())
                .put("unrestricted",app.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(app.getPackageName()));
        } catch(JSONException ignored) {}
        return state;
    }
    private JSONArray apps() throws JSONException {
        JSONArray list=new JSONArray();
        PackageManager pm=app.getPackageManager();
        Map<String,String> names=new TreeMap<>();
        for (ResolveInfo r:pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),0)) {
            String id=r.activityInfo.packageName;
            if (!id.equals("com.msgsync.client")&&!id.equals("com.msgsync.client.debug"))
                names.put(id,r.loadLabel(pm).toString());
        }
        for (String id:names.keySet()) list.put(new JSONObject().put("id",id).put("name",names.get(id)));
        return list;
    }
    private void dispatch(String input,JavaScriptReplyProxy reply) {
        if (closed) return;
        int parsed;
        JSONObject msg;
        try {msg=new JSONObject(input); parsed=msg.getInt("id");}
        catch(JSONException ex) { return; }
        final int id=parsed;
        String action=msg.optString("action");
        try {
            Object result=true;
            switch(action) {
                case "init" -> result=new JSONObject().put("caps",caps()).put("asleep",app.home==null).put("session",app.vault.session());
                case "caps" -> result=caps();
                case "apps" -> result=apps();
                case "history" -> result=app.vault.history(msg.getString("data"));
                case "save" -> {
                    JSONObject s=msg.getJSONObject("data");
                    app.vault.save(s);
                    boolean regular=app.regular(s);
                    app.main.post(()->app.stateChanged(regular));
                }
                case "pending" -> result=app.vault.pending();
                case "ack" -> app.vault.ack(msg.getJSONArray("data"));
                case "notify" -> app.alerts.show(msg.getJSONObject("data"));
                case "clear" -> { app.vault.clear(); lan.stop(); app.main.post(app::logout); }
                case "idle" -> app.checkQueue(false);
                case "lanConfig" -> result=lan.configure(msg.getJSONObject("data"));
                case "lanAck" -> lan.ack(msg.getString("data"));
                case "lan" -> { lan.send(msg.getJSONObject("data"),ok->reply(reply,id,ok,null)); return; }
                case "copy","clip","permission","minimize" -> {
                    app.main.post(()->interact(reply,id,action,msg.optString("data")));
                    return;
                }
                default -> { reply(reply,id,null,"unknown_action"); return; }
            }
            reply(reply,id,result,null);
        } catch(Exception failure) {reply(reply,id,null,"storage_failure");}
    }
    private void interact(JavaScriptReplyProxy to,int id,String action,String data) {
        try {
            Home home=app.home;
            switch(action) {
                case "permission" -> {
                    if (home==null) { reply(to,id,false,null); return; }
                    home.permission(data,ok->reply(to,id,ok,null));
                    return;
                }
                case "minimize" -> {if(home!=null) home.moveTaskToBack(true);}
                case "copy","clip" -> {
                    ClipData clip=ClipData.newPlainText("MsgSync",data);
                    PersistableBundle extra=new PersistableBundle();
                    extra.putBoolean("android.content.extra.IS_SENSITIVE",true);
                    clip.getDescription().setExtras(extra);
                    app.getSystemService(ClipboardManager.class).setPrimaryClip(clip);
                }
            }
            reply(to,id,true,null);
        } catch(RuntimeException ex) { reply(to,id,null,"permission_denied"); }
    }
}
