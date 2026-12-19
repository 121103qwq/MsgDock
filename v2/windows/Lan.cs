using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using System.Collections.Concurrent;
using System.Buffers.Binary;

namespace MsgSync;

internal sealed class Lan(Action<JsonObject> deliver) : IDisposable
{
    private const int TcpPort=58125, UdpPort=58126, Max=96*1024;
    private volatile Dictionary<string,byte[]> keys=new();
    private long expiry;
    private TcpListener? listener;
    private UdpClient? responder;
    private CancellationTokenSource? cancellation;
    private readonly SemaphoreSlim slots=new(6);
    private readonly ConcurrentDictionary<string,TaskCompletionSource<bool>> pending=new();
    private bool Enabled => keys.Count>0 && Json.Now<Interlocked.Read(ref expiry);
    private static bool Local(IPAddress addr)
    {
#if DEBUG
        if (Program.Test) return addr.Equals(IPAddress.Loopback);
#endif
        if(addr.AddressFamily!=AddressFamily.InterNetwork) return false;
        byte[] ip=addr.GetAddressBytes();
        return ip[0]==10 || (ip[0]==172 && ip[1]>=16 && ip[1]<=31) || (ip[0]==192 && ip[1]==168);
    }
    private static IEnumerable<IPAddress> Broadcasts()
    {
#if DEBUG
        if (Program.Test) {yield return IPAddress.Loopback;yield break;}
#endif
        foreach (var nic in NetworkInterface.GetAllNetworkInterfaces()) {
            if(nic.OperationalStatus!=OperationalStatus.Up ||
               nic.NetworkInterfaceType is not (NetworkInterfaceType.Ethernet or NetworkInterfaceType.Wireless80211))continue;
            foreach(var item in nic.GetIPProperties().UnicastAddresses)
            {
                if(!Local(item.Address) || item.IPv4Mask==null) continue;
                var addr=item.Address.GetAddressBytes();
                var mask=item.IPv4Mask.GetAddressBytes();
                for(int i=0;i<4;i++) addr[i]=(byte)(addr[i] | ~mask[i]);
                yield return new IPAddress(addr);
            }
        }
    }
    internal static string Encode(byte[] b)=>Convert.ToBase64String(b).TrimEnd('=').Replace('+','-').Replace('/','_');
    private static byte[] Decode(string v)=>Convert.FromBase64String(v.Replace('-','+').Replace('_','/')+"=");
    internal static string Tag(byte[] key,string str) => Encode(HMACSHA256.HashData(key,Encoding.UTF8.GetBytes("MsgSync2 "+str)));
    private static bool Equal(string a,string b)=>CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(a),Encoding.UTF8.GetBytes(b));
    private static string Hash(string body)=>Encode(SHA256.HashData(Encoding.UTF8.GetBytes(body)));
    public bool Configure(JsonObject config)
    {
        var peers=config["keys"]!.AsObject().ToDictionary(pair=>pair.Key,pair=>Decode(pair.Value!.ToString()));
        Interlocked.Exchange(ref expiry,config.Number("expires"));
        keys=peers;
        if(!Enabled) {Stop();return true;}
        if(listener!=null) return true;
        try {
            cancellation=new CancellationTokenSource();
            IPAddress bind=IPAddress.Any;
#if DEBUG
            if (Program.Test) bind=IPAddress.Loopback;
#endif
            listener=new TcpListener(bind,TcpPort);
            listener.Start(6);
            responder=new UdpClient(new IPEndPoint(bind,UdpPort));
            _=Discover(responder,cancellation.Token);
            _=Listen(listener,cancellation.Token);
            return true;
        } catch(SocketException) {Stop();return false;}
    }
    private async Task Discover(UdpClient socket,CancellationToken ct)
    {
        while(!ct.IsCancellationRequested) try {
            var r=await socket.ReceiveAsync(ct).ConfigureAwait(false);
            if(!Enabled || !Local(r.RemoteEndPoint.Address) || r.Buffer.Length!=70) continue;
            string[] parts=Encoding.ASCII.GetString(r.Buffer).Split(' ');
            if(parts.Length!=3 || parts[0]!="MS2" || parts[1].Length!=22) continue;
            foreach (byte[] key in keys.Values)
            {
                if(!Equal(parts[2],Tag(key,"find "+parts[1]))) continue;
                var reply=Encoding.ASCII.GetBytes("MS2 "+parts[1]+" "+Tag(key,"here "+parts[1]));
                await socket.SendAsync(reply,r.RemoteEndPoint,ct).ConfigureAwait(false);
                break;
            }
        } catch(SocketException) {if (!ct.IsCancellationRequested) await Task.Delay(300).ConfigureAwait(false);}
          catch(OperationCanceledException) {break;} catch(ObjectDisposedException) {break;}
    }
    private async Task Listen(TcpListener server,CancellationToken ct)
    {
        while(!ct.IsCancellationRequested) try {
            var client=await server.AcceptTcpClientAsync(ct).ConfigureAwait(false);
            if(!Enabled || client.Client.RemoteEndPoint is not IPEndPoint ip || !Local(ip.Address) || !slots.Wait(0))
                client.Dispose();
            else _=Receive(client,ct);
        } catch(SocketException) {break;} catch(OperationCanceledException) {break;} catch(ObjectDisposedException) {break;}
    }
    private static async Task<JsonObject> Read(NetworkStream stream,int max,CancellationToken ct)
    {
        var header=new byte[4];
        await stream.ReadExactlyAsync(header,ct).ConfigureAwait(false);
        int n=BinaryPrimitives.ReadInt32BigEndian(header);
        if(n<=0||n>max) throw new InvalidDataException();
        byte[] data=new byte[n];
        await stream.ReadExactlyAsync(data,ct).ConfigureAwait(false);
        return JsonNode.Parse(data)!.AsObject();
    }
    private static async Task Write(NetworkStream stream,JsonObject frame,CancellationToken ct)
    {
        byte[] data=System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(frame,Json.Options);
        if(data.Length>Max) throw new InvalidDataException();
        var header=new byte[4];
        BinaryPrimitives.WriteInt32BigEndian(header,data.Length);
        await stream.WriteAsync(header,ct).ConfigureAwait(false);
        await stream.WriteAsync(data,ct).ConfigureAwait(false);
    }
    private async Task Receive(TcpClient client,CancellationToken token)
    {
        string receipt=Guid.NewGuid().ToString();
        using var ct=CancellationTokenSource.CreateLinkedTokenSource(token);
        ct.CancelAfter(8000);
        try
        {
            var stream=client.GetStream();
            var frame=await Read(stream,Max,ct.Token).ConfigureAwait(false);
            string body=frame.Text("body"),nonce=frame.Text("nonce");
            if(nonce.Length!=22 || !Enabled) return;
            var msg=JsonNode.Parse(body)!.AsObject();
            string from=msg["source"].Text("id"),claim=nonce+" "+Hash(body);
            if(!keys.TryGetValue(from,out var key) || !Equal(frame.Text("mac"),Tag(key,"send "+claim))) return;
            var tcs=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            pending[receipt]=tcs;
            msg["receipt"]=receipt;
            deliver(msg);
            if(await tcs.Task.WaitAsync(ct.Token).ConfigureAwait(false) && Enabled && keys.ContainsKey(from))
                await Write(stream,new JsonObject{["ack"]=Tag(key,"ack "+claim)},ct.Token).ConfigureAwait(false);
        } catch { /* No confirmation if decoding or delivery failed. */ }
        finally {pending.TryRemove(receipt,out _);client.Dispose();slots.Release();}
    }
    public void Ack(string receipt) {if(pending.TryGetValue(receipt,out var tcs)) tcs.TrySetResult(true);}
    public async Task<bool> Send(JsonObject data)
    {
        if(!Enabled || cancellation==null || data["targets"] is not JsonArray ids || ids.Count is 0 or >32) return false;
        var message=new JsonObject {["source"]=data["source"]?.DeepClone(),["packet"]=data["packet"]?.DeepClone()};
        string body=message.ToJsonString(Json.Options);
        var token=cancellation.Token;
        var responses=await Task.WhenAll(ids.Select(id=>Transmit(id!.ToString(),body,token)));
        return responses.All(success=>success);
    }
    private async Task<bool> Transmit(string id,string body,CancellationToken token)
    {
        if(!keys.TryGetValue(id,out var key))return false;
        try {
            using var ct=CancellationTokenSource.CreateLinkedTokenSource(token);
            ct.CancelAfter(1300);
            using var udp=new UdpClient(AddressFamily.InterNetwork){EnableBroadcast=true};
            string nonce=Encode(RandomNumberGenerator.GetBytes(16));
            var data=Encoding.ASCII.GetBytes("MS2 "+nonce+" "+Tag(key,"find "+nonce));
            foreach(var ip in Broadcasts())
                await udp.SendAsync(data,new IPEndPoint(ip,UdpPort),ct.Token).ConfigureAwait(false);
            while(true)
            {
                var res=await udp.ReceiveAsync(ct.Token).ConfigureAwait(false);
                if(!Local(res.RemoteEndPoint.Address) || res.RemoteEndPoint.Port!=UdpPort || !Enabled || !keys.ContainsKey(id))continue;
                if(!Equal(Encoding.ASCII.GetString(res.Buffer),"MS2 "+nonce+" "+Tag(key,"here "+nonce)))continue;
                ct.CancelAfter(9000);
                using var client=new TcpClient();
                await client.ConnectAsync(res.RemoteEndPoint.Address,TcpPort,ct.Token).ConfigureAwait(false);
                var stream=client.GetStream();
                string claim=nonce+" "+Hash(body);
                await Write(stream,new JsonObject{["nonce"]=nonce,["body"]=body,["mac"]=Tag(key,"send "+claim)},ct.Token).ConfigureAwait(false);
                var answer=await Read(stream,128,ct.Token).ConfigureAwait(false);
                return Equal(answer.Text("ack"),Tag(key,"ack "+claim));
            }
        } catch {return false;}
    }
    public void Stop()
    {
        keys=new();
        Interlocked.Exchange(ref expiry,0);
        cancellation?.Cancel();
        listener?.Stop();listener=null;
        responder?.Dispose();responder=null;
        cancellation?.Dispose();cancellation=null;
        foreach(var tcs in pending.Values)tcs.TrySetResult(false);
    }
    public void Dispose()=>Stop();
}
