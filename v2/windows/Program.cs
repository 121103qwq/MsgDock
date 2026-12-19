using System.Text.Json.Nodes;
using System.Text.Json;
using System.Security.Cryptography;
using System.Text;

namespace MsgSync;

internal static class Program
{
    internal static bool Test { get; private set; }
    internal static string Endpoint { get; private set; } = "https://msgsync.top";
    internal static string Folder { get; private set; } = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"MsgSync","2");
    internal static string? TestId { get; private set; }
    internal static bool Startup { get; private set; }
    [STAThread]
    private static void Main(string[] args)
    {
#if DEBUG
        if (args.Contains("--test-native"))
        {
            NativeChecks.Run();
            return;
        }
        if (args.Contains("--isolated") && Guid.TryParse(Environment.GetEnvironmentVariable("MSGSYNC_QA_ID"),out var run))
        {
            Test=true;
            TestId=run.ToString();
            Endpoint="http://127.0.0.1:48783";
            Folder=Path.Combine(Path.GetTempPath(),"MsgSync-qa",TestId);
        }
#endif
        Startup=args.Contains("--startup");
        string identity=@"Local\MsgSync.Client.2"+TestId;
        using Mutex gate=new(true,identity,out bool primary);
        using EventWaitHandle show=new(false,EventResetMode.AutoReset,identity+".Show");
        if (!primary) {show.Set();return;}
        Directory.CreateDirectory(Folder);
        ApplicationConfiguration.Initialize();
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        using var window=new MainWindow();
        var wait=ThreadPool.RegisterWaitForSingleObject(show,(_,_)=>window.UI(window.Reveal),null,-1,false);
        try {Application.Run(window);}
        finally {wait.Unregister(null);}
    }
}

internal static class Json
{
    public static readonly JsonSerializerOptions Options=new() {
        Encoder=System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };
    public static string Text(this JsonNode? n,string key,string fallback="") => n?[key]?.GetValue<string>()??fallback;
    public static bool Flag(this JsonNode? n,string key) => n?[key]?.GetValue<bool>()??false;
    public static long Number(this JsonNode? n,string key) => n?[key]?.GetValue<long>()??0;
    public static string Hash(string text) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(text)));
    public static long Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    public static string Short(string s,int n) => s.Length<=n?s:s[..(char.IsHighSurrogate(s[n-1])?n-1:n)];
}
