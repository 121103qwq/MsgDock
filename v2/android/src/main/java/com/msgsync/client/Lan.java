package com.msgsync.client;

import android.util.Base64;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONArray;
import org.json.JSONObject;

/** Only opted-in devices with a fresh directory participate. No device names or IDs in discovery. */
final class Lan {
    private static final int TCP=58125, UDP=58126, MAX=96*1024;
    private static final int B64=Base64.NO_WRAP|Base64.NO_PADDING|Base64.URL_SAFE;
    private final ExecutorService pool=Executors.newCachedThreadPool();
    private final Semaphore slots=new Semaphore(6);
    private final Map<String,CompletableFuture<Boolean>> pending=new ConcurrentHashMap<>();
    private final Consumer<JSONObject> deliver;
    private final SecureRandom rng=new SecureRandom();
    private volatile Map<String,byte[]> peers=Collections.emptyMap();
    private volatile long expiry;
    private volatile ServerSocket listener;
    private volatile DatagramSocket udp;
    Lan(Consumer<JSONObject> deliver) { this.deliver=deliver; }
    private boolean active() {return !peers.isEmpty() && System.currentTimeMillis()<expiry;}
    private static boolean local(InetAddress ip) {
        return ip instanceof Inet4Address && ip.isSiteLocalAddress() && !ip.isLoopbackAddress();
    }
    private static String enc(byte[] data) {return Base64.encodeToString(data,B64);}
    private static String hash(String value) throws Exception {
        return enc(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
    }
    private static String tag(byte[] key,String value) throws Exception {
        Mac mac=Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key,"HmacSHA256"));
        return enc(mac.doFinal(("MsgSync2 "+value).getBytes(StandardCharsets.UTF_8)));
    }
    private static boolean equal(String a,String b) {
        return MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8),b.getBytes(StandardCharsets.UTF_8));
    }
    private static List<InetAddress> destinations() throws Exception {
        // AVD networking has a host alias, but no broadcast path to the host.
        // Release discovery always uses the private interfaces below.
        if (BuildConfig.DEBUG && android.os.Build.PRODUCT.equals("sdk_gphone64_x86_64"))
            return Collections.singletonList(InetAddress.getByName("10.0.2.2"));
        List<InetAddress> list=new ArrayList<>();
        for (NetworkInterface n:Collections.list(NetworkInterface.getNetworkInterfaces())) {
            if (!n.isUp() || n.isLoopback() || n.isPointToPoint() || (!n.getName().startsWith("wlan") && !n.getName().startsWith("eth"))) continue;
            for (InterfaceAddress addr:n.getInterfaceAddresses())
                if (local(addr.getAddress()) && addr.getBroadcast()!=null) list.add(addr.getBroadcast());
        }
        return list;
    }
    synchronized boolean configure(JSONObject data) throws Exception {
        Map<String,byte[]> fresh=new HashMap<>();
        JSONObject keys=data.getJSONObject("keys");
        for (java.util.Iterator<String> it=keys.keys();it.hasNext();) {
            String id=it.next();
            fresh.put(id,Base64.decode(keys.getString(id),B64));
        }
        expiry=data.getLong("expires");
        peers=fresh;
        if (!active()) {stop(); return true;}
        if (listener!=null && !listener.isClosed() && udp!=null && !udp.isClosed()) return true;
        try {
            ServerSocket t=new ServerSocket();
            listener=t;
            t.setReuseAddress(true);
            t.bind(new InetSocketAddress(TCP),6);
            DatagramSocket d=new DatagramSocket(UDP);
            udp=d;
            pool.execute(()->discover(d));
            pool.execute(()->listen(t));
            return true;
        } catch(IOException|SecurityException err) { stop(); return false; }
    }
    synchronized void stop() {
        peers=Collections.emptyMap();
        expiry=0;
        if (udp!=null) udp.close();
        if (listener!=null) try {listener.close();}catch(IOException ignored){}
        for (CompletableFuture<Boolean> f:pending.values()) f.complete(false);
    }
    void close() {stop();pool.shutdownNow();}
    private static void post(DatagramSocket s,InetAddress ip,int port,String data) throws IOException {
        byte[] b=data.getBytes(StandardCharsets.US_ASCII);
        s.send(new DatagramPacket(b,b.length,ip,port));
    }
    private void discover(DatagramSocket d) {
        byte[] buf=new byte[128];
        DatagramPacket p=new DatagramPacket(buf,buf.length);
        while (!d.isClosed()) {
            try {
                p.setLength(buf.length);
                d.receive(p);
                if (!active() || !local(p.getAddress()) || p.getLength()!=70) continue;
                String[] parts=new String(buf,0,p.getLength(),StandardCharsets.US_ASCII).split(" ");
                if (parts.length!=3 || !parts[0].equals("MS2") || parts[1].length()!=22) continue;
                for (byte[] key:peers.values()) if (equal(parts[2],tag(key,"find "+parts[1]))) {
                    post(d,p.getAddress(),p.getPort(),"MS2 "+parts[1]+" "+tag(key,"here "+parts[1]));
                    break;
                }
            } catch(Exception ignored) { if (d.isClosed()) return; }
        }
    }
    private void listen(ServerSocket t) {
        while (!t.isClosed()) {
            try {
                Socket client=t.accept();
                if (!active() || !local(client.getInetAddress()) || !slots.tryAcquire()) {client.close(); continue;}
                pool.execute(()->{ try(client) { receive(client); } catch(Exception ignored) {} finally {slots.release();} });
            } catch(IOException ex) {return;}
        }
    }
    private static void write(Socket c,String data) throws Exception {
        byte[] bytes=data.getBytes(StandardCharsets.UTF_8);
        if (bytes.length>MAX) throw new IOException();
        DataOutputStream out=new DataOutputStream(c.getOutputStream());
        out.writeInt(bytes.length);
        out.write(bytes);
        out.flush();
    }
    private static String read(Socket c,int max) throws Exception {
        DataInputStream in=new DataInputStream(c.getInputStream());
        int n=in.readInt();
        if (n<=0 || n>max) throw new IOException();
        byte[] bytes=new byte[n];
        in.readFully(bytes);
        return new String(bytes,StandardCharsets.UTF_8);
    }
    private void receive(Socket c) throws Exception {
        c.setSoTimeout(3500);
        JSONObject frame=new JSONObject(read(c,MAX));
        String body=frame.getString("body"),nonce=frame.getString("nonce");
        if (nonce.length()!=22 || !active()) return;
        JSONObject msg=new JSONObject(body);
        String from=msg.getJSONObject("source").getString("id");
        byte[] key=peers.get(from);
        String claim=nonce+" "+hash(body);
        if (key==null || !equal(frame.getString("mac"),tag(key,"send "+claim))) return;
        String receipt=UUID.randomUUID().toString();
        CompletableFuture<Boolean> f=new CompletableFuture<>();
        pending.put(receipt,f);
        try {
            deliver.accept(msg.put("receipt",receipt));
            if (f.get(6,TimeUnit.SECONDS) && active() && peers.containsKey(from))
                write(c,new JSONObject().put("ack",tag(key,"ack "+claim)).toString());
        } finally {pending.remove(receipt);}
    }
    void ack(String receipt) {
        CompletableFuture<Boolean> f=pending.get(receipt);
        if (f!=null) f.complete(true);
    }
    void send(JSONObject data,Consumer<Boolean> cb) throws Exception {
        JSONArray ids=data.getJSONArray("targets");
        if (!active() || ids.length()==0 || ids.length()>32) {cb.accept(false);return;}
        String body=new JSONObject().put("packet",data.getJSONObject("packet")).put("source",data.getJSONObject("source")).toString();
        List<CompletableFuture<Boolean>> tasks=new ArrayList<>();
        for (int i=0;i<ids.length();i++) {
            String id=ids.getString(i);
            if (!peers.containsKey(id)) {tasks.add(CompletableFuture.completedFuture(false));continue;}
            tasks.add(CompletableFuture.supplyAsync(()->transmit(id,body),pool));
        }
        CompletableFuture.allOf(tasks.toArray(new CompletableFuture<?>[0])).whenComplete((v,e)->
            cb.accept(e==null && tasks.stream().allMatch(f->f.getNow(false))));
    }
    private boolean transmit(String id,String body) {
        byte[] key=peers.get(id);
        if (key==null || !active()) return false;
        try(DatagramSocket d=new DatagramSocket()) {
            d.setBroadcast(true);
            d.setSoTimeout(1000);
            byte[] random=new byte[16];rng.nextBytes(random);
            String nonce=enc(random),payload="MS2 "+nonce+" "+tag(key,"find "+nonce);
            for (InetAddress ip:destinations()) post(d,ip,UDP,payload);
            long end=android.os.SystemClock.elapsedRealtime()+1200;
            byte[] buf=new byte[128];
            while (android.os.SystemClock.elapsedRealtime()<end) {
                DatagramPacket p=new DatagramPacket(buf,buf.length);
                d.receive(p);
                if (p.getPort()!=UDP || !local(p.getAddress()) || !active() || !peers.containsKey(id)) continue;
                if (!equal(new String(buf,0,p.getLength(),StandardCharsets.US_ASCII),"MS2 "+nonce+" "+tag(key,"here "+nonce))) continue;
                String claim=nonce+" "+hash(body);
                try (Socket c=new Socket()) {
                    c.connect(new InetSocketAddress(p.getAddress(),TCP),1200);
                    c.setSoTimeout(7500);
                    write(c,new JSONObject().put("body",body).put("nonce",nonce).put("mac",tag(key,"send "+claim)).toString());
                    return equal(new JSONObject(read(c,128)).getString("ack"),tag(key,"ack "+claim));
                }
            }
        } catch(Exception ignored) {}
        return false;
    }
}
