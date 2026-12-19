using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace MsgSync;

// Windows' current user is the only DPAPI principal used here. A rename publishes a completed snapshot.
internal sealed class Vault(string root)
{
    private readonly object sync = new();
    private JsonObject? current;
    private bool loaded;
    private string FileName(string scope) => Path.Combine(root,scope+".bin");
    private static byte[] Entropy(string scope)=>Encoding.UTF8.GetBytes("MsgSync.2/"+scope);
    private JsonNode? Read(string scope)
    {
        string file=FileName(scope);
        if (!File.Exists(file)) return null;
        var cipher=File.ReadAllBytes(file);
        byte[] clear=ProtectedData.Unprotect(cipher,Entropy(scope),DataProtectionScope.CurrentUser);
        try {return JsonNode.Parse(clear);}
        finally {CryptographicOperations.ZeroMemory(clear);}
    }
    private void Write(string scope,JsonNode value)
    {
        Directory.CreateDirectory(root);
        var file=FileName(scope);
        var bytes=JsonSerializer.SerializeToUtf8Bytes(value,Json.Options);
        try
        {
            byte[] data=ProtectedData.Protect(bytes,Entropy(scope),DataProtectionScope.CurrentUser);
            using (var fs=new FileStream(file+".part",FileMode.Create,FileAccess.Write,FileShare.None,4096,FileOptions.WriteThrough))
            {
                fs.Write(data);
                fs.Flush(true);
            }
            File.Move(file+".part",file,true);
        }
        finally {CryptographicOperations.ZeroMemory(bytes);}
    }
    private static string Profile(JsonNode s)
    {
        var p=s["user"]?["profile"];
        return p.Text("uid")+"/"+p.Text("epoch");
    }
    internal JsonObject? Session
    {
        get
        {
            lock (sync)
            {
                if (!loaded)
                {
                    current=Read("session")?.AsObject();
                    if (current.Text("token").Length==0) current=null;
                    loaded=true;
                }
                return current;
            }
        }
    }
    internal JsonNode? History(string profile)
    {
        lock (sync) return Read("history-"+Json.Hash(profile));
    }
    internal void Save(JsonObject state)
    {
        if (state["local"]?["info"].Text("role") is not ("owner" or "linked") ||
            string.IsNullOrEmpty(state.Text("token"))) throw new InvalidDataException();
        lock (sync)
        {
            Write("session",state);
            current=state;
            loaded=true;
        }
    }
    internal void Clear()
    {
        lock (sync)
        {
            if (Session is {} s)
                Write("history-"+Json.Hash(Profile(s)),new JsonObject {
                    ["items"]=s["ledger"]?["items"]?.DeepClone(), ["sent"]=s["ledger"]?["sent"]?.DeepClone()
                });
            Write("session",new JsonObject());
            current=null;
            loaded=true;
            Write("queue",new JsonArray());
        }
    }
    internal JsonArray Pending()
    {
        lock (sync) return Read("queue")?.AsArray()??new JsonArray();
    }
    internal void Acknowledge(JsonArray ids)
    {
        lock (sync)
        {
            var ack=ids.Select(x=>x?.ToString()).ToHashSet();
            var list=Pending();
            for (int i=list.Count-1; i>=0; i--)
                if (ack.Contains(list[i].Text("id"))) list.RemoveAt(i);
            Write("queue",list);
        }
    }
    internal static bool Allows(JsonObject? s,string app)
    {
        if (s==null || s.Number("expires")<=Json.Now || string.IsNullOrEmpty(app)) return false;
        var info=s["local"]?["info"];
        var settings=s["settings"];
        return info.Text("role") is "owner" or "linked" && info.Text("scope") is "both" or "notice"
            && settings.Flag("notices") && settings?["apps"]?.AsArray().Any(x=>x?.ToString()==app)==true;
    }
    internal bool Enqueue(JsonObject s,IEnumerable<JsonObject> notices)
    {
        lock (sync)
        {
            var active=Session;
            if (active==null || s["local"]?["info"].Text("id")!=active["local"]?["info"].Text("id")) return false;
            JsonArray? queue=null;
            foreach(var notice in notices)
            {
                if (!Allows(active,notice.Text("app"))) continue;
                notice["account"]=active["user"]?["profile"].Text("uid");
                notice["device"]=active["local"]?["info"].Text("id");
                notice["lanOnly"]=active["settings"].Flag("lanOnly");
                notice["targets"]=active["settings"]?["targets"]?.DeepClone()??new JsonArray();
                (queue??=Pending()).Add(notice);
            }
            if (queue==null) return false;
            Write("queue",queue);
            return true;
        }
    }
}
