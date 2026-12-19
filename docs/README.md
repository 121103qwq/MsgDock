# MsgDock Web 设计交接

请从 **`codex/msgdock-web-silver`** 分支的 [web-ui/index.html](../web-ui/index.html) 开始。此快照包含已选定的「05 · 银盐」产品首页、现有账号页面和 Web 回归测试。全站玻璃控件改版、Stitch 试稿和 Android 预览尚未纳入。

**新域名 `msgsync.top` 已预留，本次仅记录，未上线。** 现有站点为 [msgdock.dpdns.org](https://msgdock.dpdns.org/)。本次保留现有 Worker 路由、客户端地址和同源 API。预览时使用模拟数据。

## 页面和代码入口

当前 Web 使用原生 HTML、CSS、JavaScript 和内联 SVG，无前端框架或独立的前端构建步骤。页面、样式与脚本集中在同一个文件中。首页使用 MessageDock 展示名，账号页沿用 MsgDock。

| 路径 | 代码入口 | 交互与数据 |
| --- | --- | --- |
| `/` | `#home`、`showHome()`、`startFlow()`、`demoStep()` | 银盐配色，流动文字、暂停、示例验证码复制与模拟粘贴、隐私说明和下载。首页不请求登录状态或短信 |
| `/login`、`/register` | `authView()`、表单提交事件 | 登录、注册、错误提示 |
| `/inbox` | `inboxView()`、`loadMessages()` | 首次加载、空列表、增量补齐、展开正文、复制、离线和会话过期 |
| `/devices` | `devicesView()`、`loadDevices()` | 列出设备、确认移除 |
| `/settings` | `settingsView()` | 当前账号、同步方式和序号 |

账号页由 `bootstrap()` 初始化，`renderRoute()` 和 `shell()` 负责路由和导航。浏览器通过 HttpOnly Cookie 访问同源 [账号 API](../cloudflare/src/account.ts)，不读取设备令牌。收件箱使用 `/api/v1/messages` 按序号分页，页面隐藏或离线时暂停新轮询。改版时保留账号隔离、键盘操作和减少动态效果设置。

账号同步通过 HTTPS 上传，D1 保存服务端可读的短信正文。旧版 `/v1/*` 云配对使用端到端加密。两者分开说明。新版账号加密、WebSocket 和新框架仍处于讨论阶段。

## Web 回归

在仓库根目录用 Git Bash 运行以下命令。Windows 下载版为 0.7.6，当前分支含 0.7.7 候选源码。

```bash
MSGDOCK_WINDOWS_DOWNLOAD_VERSION=0.7.6 node --test tools/test-web-ui.mjs
```

[测试](../tools/test-web-ui.mjs)使用模拟 DOM 和网络。更多细节见 [Web 说明](../web-ui/README.md) 和 [Worker 入口](../cloudflare/src/index.ts)。
