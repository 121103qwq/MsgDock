using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace MsgSync;

internal sealed partial class MainWindow : Form
{
    private readonly Vault vault=new(Program.Folder);
    private readonly WebView2 browser=new() {Dock=DockStyle.Fill,DefaultBackgroundColor=Color.White};
    private readonly NotifyIcon tray=new();
    private readonly InboxWatch watch;
    private readonly Alerts alerts;
    private readonly Lan lan;
    private readonly SemaphoreSlim disk=new(1,1);
    private readonly System.Windows.Forms.Timer resume=new() {Interval=700};
    private bool exiting,ready,hidden;
    private bool clipboardEnabled;
    private bool starting=true;
    internal MainWindow()
    {
        Text="MsgSync";
        Icon=Icon.ExtractAssociatedIcon(Environment.ProcessPath!);
        var area=Screen.PrimaryScreen?.WorkingArea??new Rectangle(0,0,1366,768);
        float scale=DeviceDpi/96f;
        ClientSize=new Size(Math.Min((int)(1080*scale),(int)(area.Width*.91)),
            Math.Min((int)(780*scale),(int)(area.Height*.88)));
        MinimumSize=new Size((int)(420*scale),Math.Min((int)(540*scale),area.Height-70));
        StartPosition=FormStartPosition.CenterScreen;
        AutoScaleMode=AutoScaleMode.Dpi;
        Controls.Add(browser);
        if (Program.Test || Program.Startup) {ShowInTaskbar=false;Opacity=0;}
        if (!Program.Test)
        {
            tray.Icon=Icon;
            tray.Text="MsgSync";
            var menu=new ContextMenuStrip();
            menu.Items.Add("打开收件箱",null,(_,_)=>Reveal());
            menu.Items.Add("退出 MsgSync",null,(_,_)=>{exiting=true;Close();});
            tray.ContextMenuStrip=menu;
            tray.DoubleClick+=(_,_)=>Reveal();
            tray.Visible=true;
        }
        watch=new InboxWatch(this,vault);
        alerts=new Alerts(this,vault);
        lan=new Lan(message=>UI(()=>Event("lan",message)));
        Load+=async (_,_)=>await Initialize();
        Shown+=(_,_)=>{ if (Program.Startup && !Program.Test) Minimize(); };
        FormClosing+=(_,e)=>{
            if (!exiting && e.CloseReason==CloseReason.UserClosing && !Program.Test) {
                e.Cancel=true;
                Minimize();
            }
        };
        FormClosed+=(_,_)=>{
            ready=false;
            SystemEvents.PowerModeChanged-=Power;
            System.Net.NetworkInformation.NetworkChange.NetworkAvailabilityChanged-=Network;
            watch.Dispose();lan.Dispose();resume.Dispose();
            if (clipboardEnabled) RemoveClipboardFormatListener(Handle);
            tray.Visible=false;tray.Dispose();
            browser.Dispose();
        };
        SystemEvents.PowerModeChanged+=Power;
        System.Net.NetworkInformation.NetworkChange.NetworkAvailabilityChanged+=Network;
        resume.Tick+=(_,_)=>{resume.Stop();Event("network",true);};
    }
    protected override bool ShowWithoutActivation => Program.Test || (starting&&Program.Startup);
    internal void UI(Action action)
    {
        if (!IsHandleCreated || IsDisposed || Disposing) return;
        try {BeginInvoke(action);} catch(InvalidOperationException) {}
    }
    private void Network(object? sender,System.Net.NetworkInformation.NetworkAvailabilityEventArgs args)
    {
        if (args.IsAvailable) UI(()=>{resume.Stop();resume.Start();});
    }
    private void Power(object sender,PowerModeChangedEventArgs e)
    {
        if (e.Mode==PowerModes.Resume) UI(()=>{resume.Stop();resume.Start();});
    }
    internal void Reveal()
    {
        if (Program.Test) return;
        ShowInTaskbar=true;Opacity=1;
        Show();
        if (WindowState==FormWindowState.Minimized) WindowState=FormWindowState.Normal;
        Activate();
        if (hidden) Event("wake",true);
        hidden=false;
        PublishCaps();
    }
    private void Minimize()
    {
        hidden=true;
        Hide();
        Event("sleep",true);
    }
    private static bool Trusted(string url) => Uri.TryCreate(url,UriKind.Absolute,out var uri)
        && uri.UserInfo.Length==0 && uri.GetLeftPart(UriPartial.Authority)==Program.Endpoint;
    private static readonly HashSet<string> Assets=["/app.js","/entry.js","/app.css","/home.css","/icon.svg"];
    private static void Resource(object? sender,CoreWebView2WebResourceRequestedEventArgs e)
    {
        var web=(CoreWebView2)sender!;
        var r=e.Request;
        if (Trusted(r.Uri))
        {
            string path=new Uri(r.Uri).AbsolutePath;
            if ((path.StartsWith("/api/v2/",StringComparison.Ordinal) && e.ResourceContext is
                  CoreWebView2WebResourceContext.Fetch or CoreWebView2WebResourceContext.XmlHttpRequest)
                || (path=="/ws" && e.ResourceContext==CoreWebView2WebResourceContext.Websocket)) return;
            string? item=e.ResourceContext==CoreWebView2WebResourceContext.Document?"index.html":
                Assets.Contains(path)?path.TrimStart('/'):null;
            if (item!=null && r.Method=="GET")
            {
                string mime=Path.GetExtension(item) switch {
                    ".js"=>"application/javascript",".svg"=>"image/svg+xml",".css"=>"text/css",_=>"text/html"
                };
#if DEBUG
                if (Program.Test && item=="app.js") item="test.js";
#endif
                var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("MsgSync.ui."+item);
                if (stream!=null)
                {
                    e.Response=web.Environment.CreateWebResourceResponse(stream,200,"OK",
                        "Content-Type: "+mime+"; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff");
                    return;
                }
            }
        }
        e.Response=web.Environment.CreateWebResourceResponse(new MemoryStream(),403,"Forbidden","Cache-Control: no-store");
    }
    private async Task Initialize()
    {
        try
        {
            var options=new CoreWebView2EnvironmentOptions();
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Program.Folder,"WebView"),options);
            var ctl=env.CreateCoreWebView2ControllerOptions();
            ctl.IsInPrivateModeEnabled=true;
            await browser.EnsureCoreWebView2Async(env,ctl);
            var core=browser.CoreWebView2;
            core.Settings.AreDevToolsEnabled=false;
            core.Settings.AreDefaultContextMenusEnabled=false;
            core.Settings.IsStatusBarEnabled=false;
            core.Settings.AreHostObjectsAllowed=false;
            core.Settings.IsPasswordAutosaveEnabled=false;
            core.Settings.IsGeneralAutofillEnabled=false;
            core.Settings.IsWebMessageEnabled=true;
            core.Settings.IsBuiltInErrorPageEnabled=false;
            core.NewWindowRequested+=(_,e)=>e.Handled=true;
            core.DownloadStarting+=(_,e)=>e.Cancel=true;
            core.NavigationStarting+=(_,e)=>{
                e.Cancel=!Trusted(e.Uri)||e.IsRedirected;
                if (!e.Cancel) ready=false;
            };
            core.FrameNavigationStarting+=(_,e)=>e.Cancel=true;
            core.PermissionRequested+=(_,e)=>{
                e.SavesInProfile=false;
                e.State=Trusted(e.Uri) && e.PermissionKind==CoreWebView2PermissionKind.Camera && !hidden &&
                    !Program.Test ? CoreWebView2PermissionState.Default:CoreWebView2PermissionState.Deny;
            };
            core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All,CoreWebView2WebResourceRequestSourceKinds.All);
            core.WebResourceRequested+=Resource;
            core.WebMessageReceived+=Message;
            core.ProcessFailed+=(_,e)=>{
                if(e.ProcessFailedKind==CoreWebView2ProcessFailedKind.RenderProcessExited)
                    UI(()=>core.Navigate(Program.Endpoint+"/"));
            };
            core.Navigate(Program.Endpoint+"/");
            starting=false;
        }
        catch (Exception err)
        {
#if DEBUG
            if(Program.Test)
            {
                File.WriteAllText(Path.Combine(Program.Folder,"startup.error"),err.GetType().Name+" "+err.HResult);
                exiting=true;Close();return;
            }
#endif
            browser.Hide();
            Controls.Add(new Label {Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleCenter,
                Text="无法启动 MsgSync 界面。\n请检查 Microsoft Edge WebView2 运行时和本机存储空间。\n错误代码 "+err.HResult.ToString("X")});
        }
    }
    private void Post(object value)
    {
        if (!ready || IsDisposed || browser.IsDisposed || browser.CoreWebView2==null || !Trusted(browser.CoreWebView2.Source)) return;
        try { browser.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(value,Json.Options)); }
        catch(InvalidOperationException) {}
    }
    internal void Event(string name,object? value) => Post(new {@event=name,value});
    internal void PublishCaps() => Event("caps",Capabilities());
    private object Capabilities() => new {notices=watch.Allowed,listenerHint=watch.Hint,notify=alerts.Supported,sms=false,vendor=""};
    private async Task<T> Storage<T>(Func<T> op)
    {
        await disk.WaitAsync();
        try {return await Task.Run(op);} finally {disk.Release();}
    }
    private async void Message(object? sender,CoreWebView2WebMessageReceivedEventArgs args)
    {
        if(!Trusted(args.Source)) return;
        int id=0;
        try {
            var msg=JsonNode.Parse(args.WebMessageAsJson)!.AsObject();
            id=msg["id"]!.GetValue<int>();
            var data=msg["data"];
            object? value=true;
            switch(msg.Text("action"))
            {
                case "init":
                    ready=true;
                    var saved=await Storage(()=>vault.Session);
                    value=new {caps=Capabilities(),asleep=hidden,session=saved};
                    break;
                case "caps": value=Capabilities();break;
                case "apps": value=await watch.Apps();break;
                case "permission":
                    if(data?.ToString()=="notices") value=await watch.RequestAsync();
                    else if(data?.ToString()=="notify") {value=alerts.Supported; if (!Program.Test&&!alerts.Supported) Open("ms-settings:notifications");}
                    break;
                case "minimize":Minimize();break;
                case "clear":
                    Configure(null);alerts.Clear();lan.Stop();
                    if (!Program.Test && vault.Session?["settings"].Flag("autoStart")==true)
                    {
                        try {SetAutorun(false);}
                        catch (Exception error) when(error is UnauthorizedAccessException or IOException or System.Security.SecurityException)
                        { /* Local logout must complete even when Windows blocks registry changes. */ }
                    }
                    await Storage(()=>{vault.Clear();return true;});
                    break;
                case "save":
                    var state=data!.AsObject();
                    await Storage(()=>{vault.Save(state);return true;});
                    Configure(state);
                    break;
                case "history":value=await Storage(()=>vault.History(data!.ToString()));break;
                case "pending":value=await Storage(vault.Pending);break;
                case "ack":await Storage(()=>{vault.Acknowledge(data!.AsArray());return true;});break;
                case "idle":break;
                case "lanConfig":value=lan.Configure(data!.AsObject());break;
                case "lan":value=await lan.Send(data!.AsObject());break;
                case "lanAck":lan.Ack(data!.ToString());break;
                case "copy":case "clip":PutClipboard(data!.ToString());break;
                case "notify":alerts.Notify(data!.AsObject());break;
                case "autorun":if(!Program.Test) SetAutorun(data!.GetValue<bool>());break;
#if DEBUG
                case "qa" when Program.Test:value=await TestCommand(data!.AsObject());break;
#endif
                default:Post(new {id,error="unknown_action"});return;
            }
            Post(new {id,value});
        } catch(Exception e)
        {
            Post(new {id,error=e is UnauthorizedAccessException?"permission_denied":"storage_failure"});
        }
    }
    private static void Open(string uri) => Process.Start(new ProcessStartInfo(uri){UseShellExecute=true});
    private static void SetAutorun(bool enabled)
    {
        using var key=Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run",true);
        string command=$"\"{Environment.ProcessPath}\" --startup";
        if (enabled) key.SetValue("MsgSync",command,RegistryValueKind.String);
        else if (string.Equals(key.GetValue("MsgSync") as string,command,StringComparison.OrdinalIgnoreCase))
            key.DeleteValue("MsgSync",false);
    }
    private void Configure(JsonObject? s)
    {
        watch.Configure(s);
        bool enabled=s?["settings"].Flag("clip")==true && !s["settings"].Flag("lanOnly")
            && !s["settings"].Flag("ultra") && s.Number("expires")>Json.Now;
        if (clipboardEnabled==enabled || Program.Test) return;
        if (enabled) clipboardEnabled=AddClipboardFormatListener(Handle);
        else {RemoveClipboardFormatListener(Handle); clipboardEnabled=false;}
    }
    [DllImport("user32")] private static extern bool AddClipboardFormatListener(IntPtr hWnd);
    [DllImport("user32")] private static extern bool RemoveClipboardFormatListener(IntPtr hWnd);
    [DllImport("user32")] private static extern uint GetClipboardSequenceNumber();
    private uint ownSequence;
    internal void PutClipboard(string text)
    {
#if DEBUG
        if (Program.Test) {TestClip=text;return;}
#endif
        if (text.Length==0 || text.Length>20000) return;
        var data=new DataObject();
        data.SetText(text,TextDataFormat.UnicodeText);
        data.SetData("ExcludeClipboardContentFromMonitorProcessing",new MemoryStream([1,0,0,0]));
        data.SetData("MsgSync.Local",new MemoryStream([1]));
        Clipboard.SetDataObject(data,true,4,35);
        ownSequence=GetClipboardSequenceNumber();
    }
    protected override void WndProc(ref Message m)
    {
        base.WndProc(ref m);
        if (m.Msg!=0x031D || !clipboardEnabled || GetClipboardSequenceNumber()==ownSequence) return;
        try
        {
            var data=Clipboard.GetDataObject();
            if (data==null || data.GetDataPresent("MsgSync.Local") || data.GetDataPresent("ExcludeClipboardContentFromMonitorProcessing")
                || data.GetDataPresent("CanIncludeInClipboardHistory") || data.GetDataPresent("CanUploadToCloudClipboard")
                || !data.GetDataPresent(DataFormats.UnicodeText,false)) return;
            if (data.GetData(DataFormats.UnicodeText,false) is string text && text.Length is >0 and <=4096) Event("clip",text);
        } catch (ExternalException) { /* Never block other clipboard users. */ }
    }
}
