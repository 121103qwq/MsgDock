package com.msgsync.client;

import static org.junit.Assert.*;

import android.content.Context;
import android.content.ContextWrapper;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.InputStreamReader;
import java.io.BufferedReader;
import java.net.URL;
import java.nio.file.Files;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Assume;
import org.junit.Test;

public final class PlatformTest {
    @Test public void encryptedFileSurvivesReopenAndRejectsTampering() throws Exception {
        Context base=InstrumentationRegistry.getInstrumentation().getTargetContext();
        File folder=Files.createTempDirectory(base.getCacheDir().toPath(),"keystore-test").toFile();
        Context context=new ContextWrapper(base) {
            @Override public File getNoBackupFilesDir() {return folder;}
        };
        Vault v=new Vault(context);
        JSONObject markers=new JSONObject().put("items",new JSONArray()).put("sent",new JSONArray());
        JSONObject x=new JSONObject().put("token",UUID.randomUUID().toString())
            .put("local",new JSONObject().put("info",new JSONObject().put("role","owner").put("id","phone")))
            .put("settings",new JSONObject().put("targets",new JSONArray().put("pc")).put("lanOnly",true))
            .put("user",new JSONObject().put("profile",new JSONObject().put("uid","sample").put("epoch","001")))
            .put("ledger",markers);
        v.save(x);
        assertEquals(x.toString(),new Vault(context).session().toString());
        v.enqueue(new JSONObject().put("id","draft"));
        JSONObject draft=new Vault(context).pending().getJSONObject(0);
        assertTrue(draft.getBoolean("lanOnly"));
        assertEquals("pc",draft.getJSONArray("targets").getString(0));
        v.ack(new JSONArray().put("draft"));
        markers.put("outbox",new JSONArray().put(draft));
        assertFalse(v.queued());
        x.getJSONObject("settings").put("lan",true);
        assertTrue(v.queued());
        File file=new File(folder,"session.dat");
        byte[] data=Files.readAllBytes(file.toPath());
        assertFalse(new String(data,StandardCharsets.UTF_8).contains(x.getString("token")));
        data[data.length-1]^=1;
        Files.write(file.toPath(),data);
        assertThrows(javax.crypto.AEADBadTagException.class,()->new Vault(context).session());
        v.save(x);
        v.clear();
        assertNull(new Vault(context).session());
        assertTrue(new Vault(context).history("sample/001").has("items"));
        x.getJSONObject("local").getJSONObject("info").put("role","guest");
        assertThrows(SecurityException.class,()->v.save(x));
    }
    @Test public void liveServiceReturnsHealthyOverTls() throws Exception {
        Assume.assumeTrue("yes".equals(InstrumentationRegistry.getArguments().getString("online")));
        HttpsURLConnection c=(HttpsURLConnection)new URL("https://msgsync.top/health").openConnection();
        c.setConnectTimeout(12000);
        c.setReadTimeout(12000);
        c.setInstanceFollowRedirects(false);
        try {
            assertEquals(200,c.getResponseCode());
            try(BufferedReader r=new BufferedReader(new InputStreamReader(c.getInputStream(),StandardCharsets.UTF_8))) {
                JSONObject body=new JSONObject(r.readLine());
                assertEquals("MsgSync",body.getString("name"));
                assertTrue(body.getBoolean("ready"));
            }
        } finally {c.disconnect();}
    }
}
