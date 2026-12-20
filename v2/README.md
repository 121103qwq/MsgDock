# MsgSync 2.0.1

[使用指南](../docs/msgsync/guide.md) · [技术设计](../DESIGN.md) · [验证记录](../docs/msgsync/validation.md) · [核对隐私](../docs/msgsync/verify.md) · [发布和回滚](../docs/msgsync/deployment.md)

Android、Windows 和 Web 共享 `client/` 的 React 界面、Web Crypto 加密和消息账本。原生端只加载本地打包的应用资源，系统通知、剪贴板、权限、存储和直连由各自的宿主负责。`worker/` 提供账号、设备、授权和密文转发。2.0 只用 `/api/v2/` 和 `/ws`。从 [2.0.1 源码](https://github.com/121103qwq/MsgDock/tree/v2.0.1/v2)核对正式版。

## 在本地运行

以下示例使用 PowerShell 7，在仓库根目录开始。建议使用 Node 24。Android 需要 JDK 17 或 21、Android SDK 36、Build Tools 36.0.0 以及仓库自带的 Gradle Wrapper。Windows 需要 .NET 8 SDK、x64、Edge 和 WebView2。

```powershell
Set-Location v2
npm ci
npm run build
npm run typecheck
npm test
npm exec wrangler -- versions upload --minify --dry-run
```

仅本地调试时，为当前工作区生成一次专用随机值。下列命令不会覆盖已有文件。请保留它，否则已有本地账号需要重新创建。单元与 Worker 集成测试使用独立的测试环境。

```powershell
if (!(Test-Path -LiteralPath '.dev.vars')) {
  node -e "const c=require('node:crypto'),fs=require('node:fs');fs.writeFileSync('.dev.vars','PEPPER='+c.randomBytes(32).toString('hex')+'\n',{flag:'wx'})"
}
npm exec wrangler -- d1 migrations apply msgsync-v2 --local
npm exec wrangler -- dev --local --ip 127.0.0.1 --port 48783
```

打开 [本地首页](http://127.0.0.1:48783/) 或 [收件箱](http://127.0.0.1:48783/inbox)。本地测试默认使用虚构消息。D1 配置指向项目的线上数据库，开发时必须保留 `--local`，不可将联调数据写入生产。

另开终端，从仓库根目录运行。修改网页源码后请先在 `v2` 目录运行 `npm run build`，再构建原生端。`dist/` 和 `build/` 只存放生成结果。Windows 的测试入口仅在 Debug 构建中编译。

```powershell
Set-Location v2
node test/browser.mjs
node test/inbox-layout.mjs
node test/inbox-layout.mjs --no-gl
node test/accounts.mjs
node test/privacy.mjs
node test/qr-ui.mjs
node test/capacity.mjs
dotnet restore windows/MsgSync.csproj --locked-mode
dotnet build windows/MsgSync.csproj --no-restore
node test/windows.mjs
..\gradlew.bat -p android --no-daemon testDebugUnitTest lintDebug assembleDebug assembleDebugAndroidTest
```

Windows 上若 Gradle 报 `Unable to establish loopback connection`，在当前进程使用短临时目录后再运行。完成后恢复原值，不更改系统网络。

```powershell
$old = $env:JAVA_TOOL_OPTIONS
try {
  $env:JAVA_TOOL_OPTIONS='-Djdk.net.unixdomain.tmpdir=C:\Windows\Temp -Djava.net.preferIPv4Stack=true'
  ..\gradlew.bat -p android --no-daemon testDebugUnitTest lintDebug assembleDebug
} finally {
  $env:JAVA_TOOL_OPTIONS=$old
}
```

## 受控联测

`test/emulator.mjs` 仅接受 `emulator-5578` 上名为 `MsgSyncTest34` 的专用 Android 14 模拟器。测试会接收模拟短信、修改测试账号并截取应用画面。只可使用空白测试设备。先在已获安装授权的模拟器安装 Debug APK、androidTest APK，反向转发 48783 至本地服务，允许测试应用接收短信和通知。测试脚本不从手机列表自动选设备。各模式串行运行。

| 参数 | 验证内容 |
| --- | --- |
| `--inbox` | 使用 20 条虚构短信验证三端收件，隔离剪贴板、星标、本机历史和 Android 重启后的密度设置 |
| `--cross` | 实际 Android WebView 和 Windows 隔离客户端、Edge。Windows 通知与剪贴板使用合成输入，Android 检查系统粘贴 |
| `--signals` | androidTest 的 Fixture 应用发送虚构系统通知。测试暂时授予模拟器中的通知访问权，结束时按初始状态撤回 |
| `--lan` | Android Debug x86_64 使用模拟器主机地址，Windows Debug 隔离模式只绑定回环。经过实际协议栈检查回执与双路去重 |
| `--power` | 两段至少 90 秒的熄屏观察，记录本机进程 CPU 时钟滴答和连接状态，不测电池容量 |
| `--film` | 虚构内容的访客、扫码、熄屏转发、离线恢复和局部屏幕录制 |

Windows 独立存储和 Toast 内容测试使用 Debug 程序的 `--test-native` 入口，结果写往 `MSGSYNC_RESULT` 指定的文件。`test/online.mjs` 需显式 `--online`，会创建独立线上测试账号。执行前应确定有权限清理本轮数据，按本轮输出的随机用户名和用户 ID 双重限定范围。不要在 CI 自动调用线上脚本，不要发布含账号信息的日志或原始录屏。

## 依赖与授权

界面复用 [Liquid Glass UI](https://github.com/bilalgursen/liquid-glass) 和项目提供的 [MIT 许可](components/LIQUID-GLASS-LICENSE)。构建时按 esbuild 实际打包的依赖收集许可证，输出 `dist/licenses.txt` 并随两端安装包和[网站](https://msgsync.top/licenses.txt)分发。参见 [AndroidX](https://developer.android.com/jetpack/androidx)、[WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) 和 [Windows Community Toolkit](https://github.com/CommunityToolkit/WindowsCommunityToolkit)。应用运行时不从第三方 CDN 拉取界面脚本。
