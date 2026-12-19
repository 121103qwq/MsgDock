using Windows.UI.Notifications.Management;
using Windows.UI.Notifications;
using Microsoft.Toolkit.Uwp.Notifications;
using System.Text.Json.Nodes;

namespace MsgSync;

internal record Notice(string App,string Name,string Title,string Body,long At,string Key)
{
    public JsonObject Event(bool removed) => new() {
        ["id"]=Guid.NewGuid().ToString(),["kind"]="notice",["key"]=Key,["app"]=App,
        ["appLabel"]=Name,["title"]=removed?"":Title,["body"]=removed?"":Body,
        ["op"]=removed?"remove":"upsert",["at"]=removed?Json.Now:At
    };
    private static bool OwnFile(string text)
    {
        var file=Path.GetFileName(text);
        return file.Equals("MsgSync.exe",StringComparison.OrdinalIgnoreCase)
            || file.StartsWith("MsgSync-Windows-v",StringComparison.OrdinalIgnoreCase)
            || file.Equals(Path.GetFileName(Environment.ProcessPath),StringComparison.OrdinalIgnoreCase);
    }
    public static bool Own(string id,string name) => name.Equals("MsgSync",StringComparison.OrdinalIgnoreCase)
        || id.StartsWith("MsgSync.",StringComparison.OrdinalIgnoreCase)
        || OwnFile(id) || OwnFile(name);
    public bool Changed(Notice before) => Body!=before.Body || Title!=before.Title;
}

internal sealed class InboxWatch : IDisposable
{
    private readonly MainWindow ui;
    private readonly Vault vault;
    private readonly System.Windows.Forms.Timer poll=new() {Interval=5000};
    private readonly Dictionary<string,string> names=new();
    private Dictionary<string,Notice> shown=new();
    private bool busy,again,subscribed,running;
    private long since;
    private string fingerprint="";
    private UserNotificationListener? listener;
    public string Hint {get;private set;}="";
    public InboxWatch(MainWindow main,Vault storage)
    {
        ui=main;
        vault=storage;
        poll.Tick+=(_,_)=>Refresh();
        if (Program.Test) return;
        try {listener=UserNotificationListener.Current;}
        catch {Hint="此 Windows 环境不支持通知读取。收件功能仍可使用。";}
    }
    public bool Allowed
    {
        get {
            if (Program.Test) return true;
            try {return listener?.GetAccessStatus()==UserNotificationListenerAccessStatus.Allowed;}
            catch {return false;}
        }
    }
    public async Task<bool> RequestAsync()
    {
        if (Program.Test || Allowed) return true;
        if (listener==null) return false;
        try {
            if (await listener.RequestAccessAsync()==UserNotificationListenerAccessStatus.Allowed) {
                Hint="";
                return true;
            }
            Hint="请到 Windows 设置的「隐私和安全性 → 通知」里允许访问。";
        } catch {Hint="系统没有授予通知使用权。请检查 Windows 通知隐私设置。";}
        return false;
    }
    private void Changed(UserNotificationListener l,UserNotificationChangedEventArgs args) => ui.UI(Refresh);
    public void Configure(JsonObject? s)
    {
        bool enabled=s?["settings"].Flag("notices")==true && s.Number("expires")>Json.Now;
        string now=enabled?s?["local"]?["info"].Text("id")+"|"+s?["settings"]?["apps"]?.ToJsonString():"";
        if (fingerprint==now && running==enabled) return;
        bool resume=!running && enabled;
        fingerprint=now;
        running=enabled;
        since=Json.Now;
        if (!enabled) {Stop();return;}
        if (resume && s?["ledger"]?["instances"] is JsonObject entries)
        {
            foreach((var id,var node) in entries)
                if (id.StartsWith("k:") && Vault.Allows(s,node.Text("app")))
                    shown[id[2..]]=new Notice(node.Text("app"),node.Text("appLabel"),node.Text("title"),
                        node.Text("body"),node.Number("at"),id[2..]);
        }
        if (listener==null || !Allowed) return;
        if (!subscribed) {
            try {listener.NotificationChanged+=Changed; subscribed=true;}
            catch {subscribed=false;}
        }
        // Some unpackaged Windows versions support reading, but not the change event.
        poll.Interval=subscribed?60000:5000;
        poll.Start();
        Refresh();
    }
    public async Task<object[]> Apps()
    {
#if DEBUG
        if (Program.Test) return [new {id="demo.school",name="青禾书店"},new {id="demo.rail",name="山野行"}];
#endif
        if (listener!=null && Allowed) {
            try {
                foreach(var n in await listener.GetNotificationsAsync(NotificationKinds.Toast)) {
                    try {
                        var id=n.AppInfo.AppUserModelId;
                        string name=n.AppInfo.DisplayInfo.DisplayName;
                        if (!string.IsNullOrWhiteSpace(id) && !Notice.Own(id,name)) names[id]=name;
                    } catch { /* Windows may remove a notification while enumerating. */ }
                }
            } catch {Hint="暂时读不到系统通知，请重新授权。";}
        }
        return names.Select(pair=>new {id=pair.Key,name=pair.Value}).OrderBy(x=>x.name).ToArray<object>();
    }
    private async void Refresh()
    {
        if (!running || listener==null) return;
        if (busy) {again=true; return;}
        busy=true;
        try {
            if (!Allowed) { Stop();ui.PublishCaps();return; }
            var session=vault.Session;
            if(session==null || session.Number("expires")<=Json.Now) {Stop();return;}
            string start=fingerprint;
            var current=new Dictionary<string,Notice>();
            foreach (var n in await listener.GetNotificationsAsync(NotificationKinds.Toast)) {
                try {
                    string id=n.AppInfo.AppUserModelId;
                    string name=n.AppInfo.DisplayInfo.DisplayName;
                    if (string.IsNullOrEmpty(id) || Notice.Own(id,name)) continue;
                    names[id]=name;
                    if (!Vault.Allows(session,id)) continue;
                    string key=id+"/"+n.Id;
                    long created=n.CreationTime.ToUnixTimeMilliseconds();
                    if (created<since && !shown.ContainsKey(key)) continue;
                    var text=n.Notification.Visual.GetBinding(KnownNotificationBindings.ToastGeneric)?.GetTextElements();
                    if (text==null || text.Count==0) continue;
                    string title=Json.Short(text[0].Text??name,256);
                    string body=Json.Short(string.Join("\n",text.Skip(1).Select(x=>x.Text)),8000);
                    current[key]=new Notice(id,name,title,body,created,key);
                } catch { /* Incomplete system notifications can disappear before reading. */ }
            }
            if (!running || start!=fingerprint || !Allowed) return;
            var changes=Difference(shown,current);
            if (changes.Count!=0 && await Task.Run(()=>vault.Enqueue(session,changes))) ui.Event("queued",true);
            if (fingerprint==start) shown=current;
        } catch {Hint="无法读取部分通知，收件仍可用。"; ui.PublishCaps();}
        finally {
            busy=false;
            if (again) {again=false;ui.UI(Refresh);}
        }
    }
    internal static List<JsonObject> Difference(Dictionary<string,Notice> old,Dictionary<string,Notice> current)
    {
        List<JsonObject> records=[];
        foreach (var (key,before) in old) if (!current.ContainsKey(key)) records.Add(before.Event(true));
        foreach (var (key,item) in current)
            if (!old.TryGetValue(key,out var before) || item.Changed(before)) records.Add(item.Event(false));
        return records;
    }
    private void Stop()
    {
        poll.Stop();
        if (listener!=null && subscribed) try {listener.NotificationChanged-=Changed;} catch {}
        subscribed=false;
        running=false;
        fingerprint="";
        names.Clear();shown.Clear();
    }
    public void Dispose() {Stop();poll.Dispose();}
}

internal sealed class Alerts
{
    private readonly MainWindow ui;
    private readonly Vault vault;
    private long lastBanner;
    public bool Supported {get;private set;}=true;
    public Alerts(MainWindow main,Vault storage)
    {
        ui=main; vault=storage;
        if (Program.Test) return;
        try {
            ToastNotificationManagerCompat.OnActivated+=args=>ui.UI(()=>Activate(args.Argument));
            Supported=ToastNotificationManagerCompat.CreateToastNotifier().Setting==NotificationSetting.Enabled;
        } catch { Supported=false; }
    }
    internal static string Tag(JsonNode e) => Json.Hash(e.Text("from")+":"+e.Text("item"))[..16];
    private void Activate(string argument)
    {
        try {
            var args=ToastArguments.Parse(argument);
            string op=args.Get("action"),id=args.Get("item");
            var s=vault.Session;
            if (s!=null && s.Number("expires")>Json.Now && op is "otp" or "body" && s["ledger"]?["items"] is JsonArray rows)
            {
                var e=rows.FirstOrDefault(x=>x.Text("id")==id);
                if(e!=null && (op=="body" || Json.Now-e.Number("at")<120000))
                {
                    string value=op=="body"?e.Text("body"):Otp(e.Text("body"));
                    if (!string.IsNullOrEmpty(value)) {ui.PutClipboard(value);return;}
                }
            }
        } catch {}
        ui.Reveal();
    }
    private static string Otp(string text)
    {
        const string clue=@"(?:验证码|校验码|动态码|动态密码|安全码|登录码|一次性密码|verification\s+code|one[- ]time\s+(?:code|password)|\bOTP\b|security code|login code)";
        var m=System.Text.RegularExpressions.Regex.Match(text,clue+@"[^\d\n]{0,18}([0-9]{4,8})(?!\d)|(?:^|\D)([0-9]{4,8})[^\d\n]{0,18}"+clue,System.Text.RegularExpressions.RegexOptions.IgnoreCase,TimeSpan.FromMilliseconds(100));
        return m.Groups[1].Value+m.Groups[2].Value;
    }
    internal static ToastContentBuilder Build(JsonObject e)
    {
        string id=e.Text("id"),preview=e.Text("preview"),otp=e.Text("otp");
        string title=preview=="hidden"?"MsgSync":
            preview!="full"&&e.Text("kind")=="notice"?e.Text("appLabel"):e.Text("title");
        string body=preview=="full"?Json.Short(e.Text("body"),280):"收到一条消息";
        var t=new ToastContentBuilder().AddArgument("item",id).AddText(title.Length>0?title:"MsgSync").AddText(body)
            .AddAudio(new ToastAudio { Silent=true });
        if (otp.Length>0) t.AddButton(new ToastButton().SetContent("复制验证码").AddArgument("action","otp"));
        if (e.Text("body").Length>0) t.AddButton(new ToastButton().SetContent("复制全文").AddArgument("action","body"));
        return t;
    }
    public void Notify(JsonObject e)
    {
        try {
            if (e.Text("op")=="remove") {
                if (!Program.Test) ToastNotificationManagerCompat.History.Remove(Tag(e));
                return;
            }
            if (e.Flag("auto") && e.Text("otp").Length>0 && Json.Now-e.Number("at")<120000) ui.PutClipboard(e.Text("otp"));
            var toast=Build(e);
#if DEBUG
            if (Program.Test) {ui.TestAlert(toast.GetToastContent().GetContent()); return;}
#endif
            if (Supported) toast.Show(t=>{
                t.Tag=Tag(e);
                t.ExpirationTime=DateTimeOffset.Now.AddMinutes(15);
                long now=Environment.TickCount64;
                t.SuppressPopup=lastBanner!=0 && now-lastBanner<10000;
                if(!t.SuppressPopup)lastBanner=now;
            });
        } catch { Supported=false; ui.PublishCaps(); }
    }
    public void Clear() { if (!Program.Test) try {ToastNotificationManagerCompat.History.Clear();}catch{} }
}
