package com.msgsync.client;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Telephony;
import android.telephony.SmsMessage;
import java.util.UUID;
import org.json.JSONObject;

public final class Sms extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) return;
        SyncApp app = (SyncApp)context.getApplicationContext();
        long received = System.currentTimeMillis();
        PendingResult token = goAsync();
        app.capture("sms","",false,false,() -> {
            SmsMessage[] parts = Telephony.Sms.Intents.getMessagesFromIntent(intent);
            if (parts == null || parts.length == 0 || parts[0] == null) return null;
            StringBuilder body = new StringBuilder();
            for (SmsMessage part:parts)
                if (part != null && part.getDisplayMessageBody() != null) body.append(part.getDisplayMessageBody());
            if (body.length()==0) return null;
            String title = CapturePolicy.limit(parts[0].getDisplayOriginatingAddress(),256);
            return new JSONObject().put("id",UUID.randomUUID().toString()).put("at",received)
                .put("title",title.isEmpty()?"短信":title).put("body",CapturePolicy.limit(body,8000))
                .put("kind","sms").put("app","短信");
        },token);
    }
}
