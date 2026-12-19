#if DEBUG
using System.Text;
using System.Text.Json.Nodes;

namespace MsgSync;

// Only available in Debug, on a temporary profile, for tests owned by this project.
internal sealed partial class MainWindow
{
    private string TestClip="";
    private int testAlertCount;
    private string alertXml="";
    internal void TestAlert(string xml) {testAlertCount++;alertXml=xml;}
    private async Task<object> TestCommand(JsonObject req)
    {
        switch (req.Text("op"))
        {
            case "account":return new {name=Environment.GetEnvironmentVariable("MSGSYNC_QA_NAME"),
                password=Environment.GetEnvironmentVariable("MSGSYNC_QA_SECRET"),
                mode=Environment.GetEnvironmentVariable("MSGSYNC_QA_MODE")};
            case "mark":
                string label=req.Text("name");
                if (!System.Text.RegularExpressions.Regex.IsMatch(label,"^[a-z0-9-]{1,48}$"))return false;
                if (req.Flag("capture")) {
                    await using var image=File.Create(Path.Combine(Program.Folder,label+".png"));
                    await browser.CoreWebView2.CapturePreviewAsync(Microsoft.Web.WebView2.Core.CoreWebView2CapturePreviewImageFormat.Png,image);
                }
                File.AppendAllText(Path.Combine(Program.Folder,"run.txt"),label+Environment.NewLine);
                return true;
            case "incoming":
                var item=new Notice("demo.school","青禾书店",req.Text("title"),req.Text("body"),Json.Now,req.Text("key"));
                var state=vault.Session;
                if(state==null) return false;
                var accepted=await Storage(()=>vault.Enqueue(state,[item.Event(req.Flag("remove"))]));
                if (accepted) Event("queued",true);
                return accepted;
            case "copy":Event("clip",req.Text("body"));return true;
            case "status":return new {alerts=testAlertCount,preview=alertXml,clip=TestClip,saved=vault.Session!=null,queue=vault.Pending().Count};
            case "quit":UI(()=>{exiting=true;Close();});return true;
            default:return false;
        }
    }
}

internal static class NativeChecks
{
    private static void Check(bool ok,string name) {if(!ok)throw new Exception(name);}
    internal static void Run()
    {
        string dir=Path.Combine(Path.GetTempPath(),"MsgSync-qa","native-"+Guid.NewGuid());
        Directory.CreateDirectory(dir);
        string report=Environment.GetEnvironmentVariable("MSGSYNC_RESULT")??Path.Combine(dir,"result");
        try {
            var store=new Vault(dir);
            var s=JsonNode.Parse("""
            {"token":"temporary-qa-token","expires":9999999999999,
             "local":{"info":{"role":"owner","id":"machine","scope":"both"}},"user":{"profile":{"uid":"qa","epoch":"e"}},
             "settings":{"notices":true,"apps":["demo.school"],"lanOnly":true,"targets":["phone"]},"ledger":{"items":[{"body":"fiction-482619"}],"sent":[]}}
            """)!.AsObject();
            store.Save(s);
            var resumed=new Vault(dir).Session;
            Check(resumed.Text("token")=="temporary-qa-token","DPAPI restore");
            Check(Vault.Allows(s,"demo.school")&&!Vault.Allows(s,"another.app"),"origin filter");
            Check(Notice.Own("app","MsgSync"),"own notifications");
            Check(Notice.Own(@"C:\Downloads\MsgSync-Windows-v2.0.0.exe","MsgSync Windows")
               && !Notice.Own("demo.school","Study"),"download filename");
            var n=new Notice("demo.school","青禾书店","取书提醒","fiction-482619",Json.Now,"one");
            var known=new Dictionary<string,Notice>{{"one",n}};
            var update=new Dictionary<string,Notice>{{"one",n with{Body="fiction-482613"}}};
            Check(InboxWatch.Difference(known,known).Count==0,"dedup");
            Check(InboxWatch.Difference(known,update).Single().Text("body")=="fiction-482613","update");
            Check(InboxWatch.Difference(known,[]).Single().Text("op")=="remove","remove");
            Check(store.Enqueue(s,InboxWatch.Difference([],known)),"persist queue");
            var pending=new Vault(dir).Pending();
            Check(pending.Count==1 && pending[0].Text("account")=="qa","queue identity");
            Check(pending[0].Flag("lanOnly") && pending[0]?["targets"]?[0]?.ToString()=="phone","private route");
            store.Acknowledge(new JsonArray(pending[0].Text("id")));
            Check(store.Pending().Count==0,"persist ack");
            var notice=n.Event(false);notice["preview"]="hidden";notice["otp"]="482619";notice["from"]="qa";notice["item"]="one";
            string xml=Alerts.Build(notice).GetToastContent().GetContent();
            Check(!xml.Contains("482619") && !xml.Contains("取书") && xml.Contains("复制验证码") && xml.Contains("复制全文"),"private toast");
            notice["preview"]="sender";
            string sourceXml=Alerts.Build(notice).GetToastContent().GetContent();
            Check(!sourceXml.Contains("482619") && !sourceXml.Contains("取书") && sourceXml.Contains("青禾书店")
                && sourceXml.Contains("silent="),"sender-only toast hides notification title and body");
            Check(Alerts.Tag(notice).Length==16,"tag size");
            store.Clear();
            Check(new Vault(dir).Session==null && store.History("qa/e")?["items"]?[0].Text("body")=="fiction-482619"
               && store.History("other/e")==null,"logout history scope");
            s["local"]!["info"]!["role"]="guest";
            try {store.Save(s);throw new Exception("guest saved");} catch (InvalidDataException) {}
            foreach(string path in Directory.GetFiles(dir,"*.bin"))
            {
                var data=File.ReadAllBytes(path);
                Check(!Encoding.UTF8.GetString(data).Contains("fiction-") && !Encoding.UTF8.GetString(data).Contains("temporary-qa-token"),"disk protection");
            }
            File.WriteAllText(report,"PASS Windows DPAPI, queue ACK, profile isolation, no guest write, app filter, update/remove, private Toast XML.");
        } catch(Exception ex) {
            File.WriteAllText(report,ex.GetType().Name+" "+ex.Message);
            Environment.ExitCode=1;
        }
    }
}
#endif
