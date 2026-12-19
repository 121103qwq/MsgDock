# 多台设备，一个收件箱

手机收到短信，电脑上点一下复制验证码。备用机的取书提醒和电脑的日程通知也能按来源汇到一起。

[官网与下载](https://msgsync.top/) · [网页版](https://msgsync.top/inbox) · [使用指南](https://msgsync.top/guide) · [隐私说明](https://github.com/121103qwq/MsgDock/blob/v2.0.0/docs/msgsync/privacy.md) · [测试与限制](https://github.com/121103qwq/MsgDock/blob/v2.0.0/docs/msgsync/validation.md)

## 从两台设备开始

1. 在自己的设备上创建用户名和密码。妥善保存恢复密钥，遗失所有可信设备时需要它。
2. 在另一台个人设备登录，按需启用短信、特定应用的通知或文本剪贴板。发送一条无敏感信息的测试消息。
3. 公共电脑选「临时使用」，由可信设备扫码授权。只接收授权后的新消息，最长 30 分钟，用完及时退出。

Android「超级省电」适合长时间待机、只需转发消息的手机。退到后台停止持续收件和自动剪贴板，保留已授权的外发。系统限制、网络和电量会影响送达。Web 密码登录只查看共享短信。

## 安装包

| 文件 | 使用环境 |
| --- | --- |
| `MsgSync-Android-v2.0.0.apk` | Android 8.0 或更新系统，建议使用新版系统 WebView。正式签名，版本代码 20 |
| `MsgSync-Windows-v2.0.0.exe` | Windows 10 2004 或以上，x64，需要 WebView2。便携单文件，未做 Authenticode 签名 |
| `SHA256SUMS-v2.0.0.txt` | 下载后用 PowerShell 的 `Get-FileHash -Algorithm SHA256` 对照两个文件的摘要 |

2.0 使用独立账号及端到端加密的消息通道。旧版 [MsgDock](https://msgdock.dpdns.org/) 仍可使用，原有账号、配对和历史不会自动迁移。请勿把旧版账号同步当作端到端加密。

Android 在独立模拟器上测试，Windows 使用隔离客户端和合成系统输入。已通过真实线上服务收发虚构消息。尚未验收实体手机、厂商后台策略和实际续航。反馈时请隐藏私人消息、验证码、登录二维码与密钥。
