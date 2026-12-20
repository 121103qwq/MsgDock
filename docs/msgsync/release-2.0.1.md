# 几台手机，一个收件箱

住校时，常用号码所在的手机要上交？提前在每台要上交的安卓手机上打开同步，保持联网和后台运行。新短信和选定应用的通知可以在手边的安卓手机或 Windows 电脑上一起看。

MsgSync 2.0.1 的收件箱更紧凑。正文仍用 15 像素，手机把来源和时间放到同一行，电脑按列对齐。想多读几行预览，在「设置 → 消息密度」切换到「舒展」。

[打开收件箱](https://msgsync.top/inbox) · [使用指南](https://msgsync.top/guide) · [隐私说明](https://msgsync.top/privacy) · [本版源码](https://github.com/121103qwq/MsgDock/tree/v2.0.1/v2) · [验证记录](https://github.com/121103qwq/MsgDock/blob/v2.0.1/docs/msgsync/validation.md)

## 日常操作

- 切换页面后，悬浮导航和选中高光仍然可见。开启减少动态效果时保留静态外观。
- 在搜索框输入设备名，或用 `Ctrl + K` 和 `/` 快速搜索。展开收件后可加星，点搜索框旁的星形按钮集中查看。星标只留在本机，网页刷新后清除。
- 在「筛选 → 取件/取餐」查找快递或餐饮消息。点号码可以复制，保留取件码里的短横线。此功能不会自动覆盖剪贴板。
- 官网、客户端指南和 AI 核对提示词统一说明本版的隐私范围，源码链接固定到本次发布。

## 安装与升级

| 文件 | 使用说明 |
| --- | --- |
| `MsgSync-Android-v2.0.1.apk` | Android 8.0 及以上，建议更新系统 WebView。沿用 MsgSync 签名，版本代码 21，可直接覆盖升级 |
| `MsgSync-Windows-v2.0.1.exe` | Windows 10 2004 及以上 x64，需要 WebView2。请从托盘退出后再更换文件。单文件便携版，未做 Authenticode 签名 |
| `SHA256SUMS-v2.0.1.txt` | 下载后用 PowerShell 的 `Get-FileHash -Algorithm SHA256` 对照安装包摘要 |

Android 测试使用独立模拟器，实际耗电和后台送达仍受机型与系统设置影响。
