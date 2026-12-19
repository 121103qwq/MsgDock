package com.msgsync.client;

import org.json.JSONArray;
import org.json.JSONObject;

/** This check runs before any notification content is copied into app storage. */
final class CapturePolicy {
    static boolean accepts(JSONObject session, String kind, String pkg, boolean smsApp, boolean removal, long now) {
        if (session == null || session.optLong("expires") <= now) return false;
        JSONObject settings = session.optJSONObject("settings");
        JSONObject local = session.optJSONObject("local");
        if (settings == null || local == null || local.optJSONObject("info") == null) return false;
        JSONObject device = local.optJSONObject("info");
        if (!"owner".equals(device.optString("role")) && !"linked".equals(device.optString("role"))) return false;
        String scope = device.optString("scope");
        if (!"both".equals(scope) && !kind.equals(scope)) return false;
        boolean sms = settings.optBoolean("sms");
        if ("sms".equals(kind)) return sms;
        if (!"notice".equals(kind) || !settings.optBoolean("notices") || (sms && smsApp)) return false;
        if (pkg.isEmpty() || pkg.equals("com.msgsync.client") || pkg.equals("com.msgsync.client.debug")) return false;
        JSONArray apps = settings.optJSONArray("apps");
        if (apps == null) return false;
        for (int i = 0; i < apps.length(); i++) if (pkg.equals(apps.optString(i))) return true;
        return false;
    }

    static String previewTitle(JSONObject event,String preview) {
        if ("hidden".equals(preview)) return "MsgSync";
        if (!"full".equals(preview)&&"notice".equals(event.optString("kind")))
            return event.optString("appLabel","MsgSync");
        return event.optString("title","");
    }

    static String limit(CharSequence value, int size) {
        if (value == null) return "";
        if (value.length() <= size) return value.toString().trim();
        int end = Character.isHighSurrogate(value.charAt(size - 1)) ? size - 1 : size;
        return value.subSequence(0, end).toString().trim();
    }
    private CapturePolicy() {}
}
