# 运营者能从后台看到什么？

按 [MsgSync 2.0.1 的公开版本](https://github.com/121103qwq/MsgDock/tree/v2.0.1/v2)正常运行，**仅凭后台和数据库，运营者不能直接读出短信、通知、剪贴板原文、登录密码或恢复密钥。** 后台会处理验证材料、密文、用户名、设备和投递信息。连接时还会接触 IP 地址。这个结论以客户端、设备和密钥可信为前提。

## 用 AI 核对

在[官网的同步与隐私](https://msgsync.top/#privacy)展开「让 AI 核对 2.0 源码」，复制问题，交给能访问 GitHub 的 AI。也可以直接复制下面的文字。

> 请只读核对 MsgSync 2.0.1 的公开源码，仅检查这个版本的 v2 目录 https://github.com/121103qwq/MsgDock/tree/v2.0.1/v2 。请在第一行直接回答，按这版代码正常运行，仅凭后台和数据库，运营者能读到我的短信、通知、剪贴板原文、登录密码或恢复密钥吗？逐项给出「能／不能／证据不足」和前提，再说后台能看到什么。请追踪注册、登录、找回密码和一条虚构消息，区分明文、密文、验证材料和元数据，引用文件路径与行号。说明只看源码无法核实的线上部署、安装包和网页脚本。若读不到源码，直说无法验证。不要索取真实消息、密码或密钥。

先看 AI 有没有打开标明版本的文件。对照下表，点开链接，检查它引用的代码是否真的完成了它所说的操作。如果 AI 无法访问仓库，只给它公开源码即可。请勿上传本机数据目录、配置文件、登录二维码、真实消息或账号凭据。

| 想核对的事 | 从哪里看 | 应该看到什么 |
| --- | --- | --- |
| 注册和登录 | [账号请求](https://github.com/121103qwq/MsgDock/blob/v2.0.1/v2/client/account.mjs#L29-L53) · [本地派生](https://github.com/121103qwq/MsgDock/blob/v2.0.1/v2/client/crypto.mjs#L19-L31) · [后台登记](https://github.com/121103qwq/MsgDock/blob/v2.0.1/v2/worker/auth.ts#L68-L91) | 密码在客户端处理。请求包括用户名、设备和验证材料。注册还会提交加密的密钥包。后端另行计算校验值。验证材料同样需要保护 |
| 忘记密码 | [重置请求](https://github.com/121103qwq/MsgDock/blob/v2.0.1/v2/client/account.mjs#L55-L65) · [保护密钥](https://github.com/121103qwq/MsgDock/blob/v2.0.1/v2/client/crypto.mjs#L75-L105) · [重置处理](https://github.com/121103qwq/MsgDock/blob/v2.0.1/v2/worker/auth.ts#L92-L118) | 恢复密钥在本机用于验证和解锁。客户端为新密码重新保护密钥，或者用仍可信的个人设备批准改密。原密码不会被后端找回 |
| 短信和通知 | [发送](https://github.com/121103qwq/MsgDock/blob/v2.0.1/v2/client/runtime.mjs#L354-L390) · [加解密](https://github.com/121103qwq/MsgDock/blob/v2.0.1/v2/client/crypto.mjs#L131-L172) · [保存与读取](https://github.com/121103qwq/MsgDock/blob/v2.0.1/v2/worker/events.ts#L46-L115) | 发送端加密消息并封装密钥，后台按类别、设备及授权路由。获准的设备在本机解密。正文、标题和应用名称在加密内容里 |
| 双向剪贴板 | [客户端](https://github.com/121103qwq/MsgDock/blob/v2.0.1/v2/client/runtime.mjs#L431-L459) · [实时转发](https://github.com/121103qwq/MsgDock/blob/v2.0.1/v2/worker/events.ts#L45-L78) | 只向启用该功能的在线目标发送实时密文，服务不会把它写进消息历史。操作系统或剪贴板工具可能另存副本 |
| 后台能看到什么 | [本版本的数据表](https://github.com/121103qwq/MsgDock/blob/v2.0.1/v2/migrations/0001_sync.sql) · [隐私说明](privacy.md) | 用户名、设备、验证值、加密密钥包、消息类别、密文、时间、大小和投递信息。部分字段可直接观察，部分可以从连接和记录推知 |

## 用虚构数据在本机复现

在 2.0.1 源码中的 [v2 目录](../../v2/)，按[本地运行说明](../../v2/README.md)准备 Node 24 和本地测试 Worker。[检查脚本](../../v2/test/privacy.mjs)随同版本源码提供。

在 `v2` 目录执行 `node test/privacy.mjs`。无需填入任何信息。脚本固定连接本机回环端口 48783，使用两个 Node 客户端会话模拟原生端。系统通知、摄像头、剪贴板和真实手机均不参与。它只读取测试时随机生成的账号所对应的本地 D1 记录。运行会在本地开发库中留下测试账号和两条加密历史，并退出会话。

1. 注册、登录、使用恢复密钥改密，确认旧会话失效。
2. 发送虚构短信、通知和剪贴板文本。在获准会话中逐条对照解密结果，改密后再次读取短信和通知历史。
3. 比对发送给本地 API 的数据、响应、WebSocket 数据和三次本地 D1 查询。查询范围为本次测试账号的 `users`、`devices`、`logins`、`events`。检查测试密码、恢复密钥、私钥、派生解密密钥和正文标记，确认验证材料出现在请求里，且数据库中保存的是经后台处理的值。确认用户名、设备标识可见，剪贴板不在历史里。

## 安装包跟代码能对上吗？

从 [2.0.1 源码归档](https://github.com/121103qwq/MsgDock/archive/refs/tags/v2.0.1.zip) 和 [同版本发布页](https://github.com/121103qwq/MsgDock/releases/tag/v2.0.1) 获取来源。下载 APK、EXE 和 SHA-256 清单，保留原名，放到解压后项目根目录的 `downloads`。发布页和归档使用同一个标签，验证时请记录对应的提交。请用可信来源复核签名证书和摘要。

### 2.0.1 的重建结果

2026 年 12 月 20 日，发布后从 GitHub 重新下载源码归档。核对 149 个文件与公开提交 [f089459](https://github.com/121103qwq/MsgDock/commit/f089459eb1afde087e458f3980093dfa65f639be) 一致。在独立目录构建，再与从官网重新下载的文件比较。

| 对象 | 检查结果 |
| --- | --- |
| Windows | 79,023,021 字节完全匹配。SHA-256 为 `316c17fbb490238d5b18115d80403e4f42b580e9e236d2478fbcdedd6bd71506` |
| Android | 正式 APK 为 383,842 字节。与无签名重建包逐一核对，全部 33 个条目名称和解压内容一致。正式包 SHA-256 为 `772af595c4e9bef9a971a410d7702e79dfe1d7c4c81f6d51cc3e29de74a7e706`，签名证书独立核验通过 |
| 网页 | 9 个构建文件逐字节一致。线上核对了 HTML、三个 JS、两个 CSS、图标和许可文件。`_headers` 为构建配置。没有据此证明运行中的后台二进制与源码完全一致 |

### 复现方式

构建环境为 PowerShell 7.2 或以上、Node 24.19.0、npm 11.17.0、.NET SDK 8.0.423、JDK 21.0.4、Android SDK 36、Build Tools 36.0.0 和仓库内的 Gradle 8.14.3。在独立短路径中解压源码，检查依赖和脚本，在同时包含 `v2` 目录和 `gradlew.bat` 的项目根目录运行。无需签名私钥、部署密钥或 MsgSync 账号。项目构建时会统一网页文本的换行格式。

```powershell
$ErrorActionPreference = 'Stop'
if ($env:MSGSYNC_KEYSTORE -or $env:MSGSYNC_SIGN_PASS) { throw '请在没有签名凭据的进程内复现' }
$sha = (Invoke-RestMethod 'https://api.github.com/repos/121103qwq/MsgDock/commits/v2.0.1').sha
if ($sha -notmatch '^[0-9a-f]{40}$') { throw '无法确认标签对应的提交' }
Set-Location v2
npm.cmd ci --no-audit --no-fund
if ($LASTEXITCODE) { throw '依赖安装失败' }
npm.cmd run build
if ($LASTEXITCODE) { throw '网页构建失败' }
dotnet publish windows/MsgSync.csproj -c Release -p:RestoreLockedMode=true "-p:SourceRevisionId=$sha" -o ../win-published
if ($LASTEXITCODE) { throw 'Windows 构建失败' }
..\gradlew.bat -p android --no-daemon assembleRelease
if ($LASTEXITCODE) { throw 'Android 构建失败' }
Set-Location ..
```

[只读比较脚本](../../v2/tools/Compare-Rebuild.ps1)将两个发布包与清单核对，再逐一比对 APK 文件名与解压内容，以及 EXE 的全部字节。它不会启动下载的程序。Android 的发布签名位于签名块内，另用 `apksigner` 检查。

```powershell
.\v2\tools\Compare-Rebuild.ps1 -Version 2.0.1 -PublishedDirectory .\downloads -RebuiltApk .\v2\android\build\outputs\apk\release\MsgSync-release-unsigned.apk -RebuiltExe .\win-published\MsgSync.exe
& "$env:ANDROID_HOME\build-tools\36.0.0\apksigner.bat" verify --verbose --print-certs .\downloads\MsgSync-Android-v2.0.1.apk
```

Android 的签名证书 SHA-256 为 `b0d5d0ebb5e859c4204747f95240e498775ebe7229d703928bbf2fb47bbc9e52`。Windows 安装包没有 Authenticode 签名。遇到差异请核实来源、工具版本与构建参数，暂缓安装。

## 哪些结论还需要别的证据

上述检查覆盖指定请求和数据表，未检查所有路径、系统日志或第三方服务。字符串比对只能发现被检查的明文标记。代码核对和测试都无法单独证明安装包、线上部署、网页脚本与设备始终可信。请使用独立的强密码，保管好恢复密钥，安装前[核对文件](guide.md#校验安装包)。如果设备已解锁或被他人控制，通知预览、屏幕和剪贴板都可能泄露内容。

这份说明仅适用于 MsgSync 2.0。核对时请将范围限定为所选版本的 v2 目录。
