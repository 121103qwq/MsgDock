package com.msgsync.client;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Set;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONObject;

/** All access is serialized on SyncApp.io. GCM binds every file to its purpose and profile. */
final class Vault {
    private static final String KEY = "MsgSync/2/store";
    private final File root;
    private SecretKey key;
    private boolean read;
    private JSONObject current;

    Vault(Context context) { root = context.getNoBackupFilesDir(); }
    private SecretKey key() throws Exception {
        if (key != null) return key;
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEY)) return key = (SecretKey)ks.getKey(KEY, null);
        KeyGenerator gen = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(KEY,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return key = gen.generateKey();
    }
    private AtomicFile file(String name) { return new AtomicFile(new File(root,name+".dat")); }
    private String get(String name, String empty) throws Exception {
        AtomicFile f = file(name);
        if (!f.getBaseFile().exists() && !new File(f.getBaseFile()+".bak").exists()) return empty;
        byte[] b = f.readFully();
        if (b.length < 28) throw new java.io.IOException("storage");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,b,0,12));
        cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(b,12,b.length-12),StandardCharsets.UTF_8);
    }
    private void put(String name, Object value) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,key());
        cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
        byte[] body = cipher.doFinal(value.toString().getBytes(StandardCharsets.UTF_8));
        AtomicFile f = file(name);
        FileOutputStream out = f.startWrite();
        try {
            out.write(cipher.getIV());
            out.write(body);
            out.getFD().sync();
            f.finishWrite(out);
        } catch(Exception ex) {
            f.failWrite(out);
            throw ex;
        }
    }
    private String historyId(String profile) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(profile.getBytes(StandardCharsets.UTF_8));
        return "history-"+android.util.Base64.encodeToString(digest,11);
    }
    private String scope(JSONObject s) throws Exception {
        JSONObject p = s.getJSONObject("user").getJSONObject("profile");
        return p.getString("uid")+"/"+p.getString("epoch");
    }
    JSONObject history(String profile) throws Exception {
        return new JSONObject(get(historyId(profile),"{}"));
    }
    JSONObject session() throws Exception {
        if (!read) {
            JSONObject value = new JSONObject(get("session","{}"));
            current = value.has("token") ? value : null;
            read = true;
        }
        return current;
    }
    void save(JSONObject s) throws Exception {
        JSONObject info = s.getJSONObject("local").getJSONObject("info");
        if ("guest".equals(info.getString("role")) || !s.has("token")) throw new SecurityException("guest");
        put("session",s);
        current = s;
        read = true;
    }
    void clear() throws Exception {
        JSONObject s = session();
        if (s != null) {
            JSONObject l = s.getJSONObject("ledger");
            put(historyId(scope(s)),new JSONObject().put("items",l.getJSONArray("items")).put("sent",l.getJSONArray("sent")));
        }
        put("session",new JSONObject());
        current = null;
        read = true;
        put("queue",new JSONArray());
    }
    JSONArray pending() throws Exception { return new JSONArray(get("queue","[]")); }
    boolean queued() throws Exception {
        JSONObject s = session();
        if (s == null) return false;
        if (pending().length() > 0) return true;
        JSONArray out = s.getJSONObject("ledger").getJSONArray("outbox");
        JSONObject flags=s.getJSONObject("settings");
        for (int i=0; i<out.length(); i++) {
            JSONObject row=out.getJSONObject(i);
            boolean enabled=row.optBoolean("lanOnly")
                ? flags.optBoolean("lan")&&!flags.optBoolean("ultra") : !flags.optBoolean("lanOnly");
            if (enabled && row.optString("error","").isEmpty()) return true;
        }
        return false;
    }
    void enqueue(JSONObject raw) throws Exception {
        JSONObject s = session();
        if (s == null) return;
        JSONObject settings=s.getJSONObject("settings");
        raw.put("lanOnly",settings.optBoolean("lanOnly"))
           .put("targets",settings.getJSONArray("targets"))
           .put("account",s.getJSONObject("user").getJSONObject("profile").getString("uid"))
           .put("device",s.getJSONObject("local").getJSONObject("info").getString("id"));
        JSONArray list = pending();
        list.put(raw);
        put("queue",list);
    }
    void ack(JSONArray ids) throws Exception {
        Set<String> done = new HashSet<>();
        for (int i = 0; i < ids.length(); i++) done.add(ids.getString(i));
        JSONArray list = pending(), rest = new JSONArray();
        for (int i=0; i<list.length(); i++) {
            JSONObject item = list.getJSONObject(i);
            if (!done.contains(item.getString("id"))) rest.put(item);
        }
        put("queue",rest);
    }
}
