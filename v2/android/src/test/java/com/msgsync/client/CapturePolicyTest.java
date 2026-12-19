package com.msgsync.client;

import static org.junit.Assert.*;
import org.json.JSONObject;
import org.junit.Test;

public final class CapturePolicyTest {
    private JSONObject personal() throws Exception {
        return new JSONObject("{expires:10000,local:{info:{role:'owner',scope:'both'}},settings:{sms:true,notices:true,apps:['demo','com.msgsync.client']}}");
    }
    @Test public void sourceOnlyDoesNotRevealPrivateTitles() throws Exception {
        JSONObject event=new JSONObject().put("kind","notice").put("appLabel","Reading")
            .put("title","Verification code 482619");
        assertEquals("MsgSync",CapturePolicy.previewTitle(event,"hidden"));
        assertEquals("Reading",CapturePolicy.previewTitle(event,"sender"));
        assertEquals("Verification code 482619",CapturePolicy.previewTitle(event,"full"));
        event.put("kind","sms").put("title","Library");
        assertEquals("Library",CapturePolicy.previewTitle(event,"sender"));
    }
    @Test public void independentPermissions() throws Exception {
        JSONObject state=personal();
        assertTrue(CapturePolicy.accepts(state,"sms","",false,false,100));
        assertTrue(CapturePolicy.accepts(state,"notice","demo",false,false,100));
        assertFalse(CapturePolicy.accepts(state,"notice","demo",true,false,100));
        state.getJSONObject("settings").put("sms",false);
        assertTrue(CapturePolicy.accepts(state,"notice","demo",true,false,100));
        assertFalse(CapturePolicy.accepts(state,"sms","",false,false,100));
        state.getJSONObject("settings").put("notices",false).put("sms",true).put("ultra",true);
        assertTrue(CapturePolicy.accepts(state,"sms","",false,false,100));
        assertFalse(CapturePolicy.accepts(state,"notice","demo",false,false,100));
    }
    @Test public void neverMirrorOrOverreach() throws Exception {
        JSONObject state=personal();
        assertFalse(CapturePolicy.accepts(state,"notice","com.msgsync.client",false,false,100));
        assertFalse(CapturePolicy.accepts(state,"notice","other",false,false,100));
        assertFalse(CapturePolicy.accepts(null,"sms","",false,false,100));
        assertFalse(CapturePolicy.accepts(state,"sms","",false,false,10000));
        JSONObject d=state.getJSONObject("local").getJSONObject("info");
        d.put("role","guest");
        assertFalse(CapturePolicy.accepts(state,"sms","",false,false,100));
        d.put("role","linked").put("scope","notice");
        assertFalse(CapturePolicy.accepts(state,"sms","",false,false,100));
        assertTrue(CapturePolicy.accepts(state,"notice","demo",false,true,100));
    }
    @Test public void truncateSurrogatePair() {
        assertEquals("取件",CapturePolicy.limit("取件📦到店",3));
        assertEquals("",CapturePolicy.limit(null,256));
    }
}
