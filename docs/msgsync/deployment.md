# MsgSync 发布与回滚

[验证范围](validation.md) · [本地环境](../../v2/README.md) · [版本说明](release-2.0.0.md)

## 不变项

- 新站 `msgsync.top` 单独绑定 `msgsync-v2`，使用同名独立 D1、SQLite Durable Objects 的 `Room` 类及每小时第 23 分钟的清理任务。旧站 `msgdock.dpdns.org` 和旧 Worker 独立保留，无数据库迁移或账号互通。
- 线上 `PEPPER` 通过 Worker Secret 提供，不得写进仓库、客户端或构建日志。保留既有值和受保护的离线备份。换值将使已有验证材料不可用。另建测试环境时需使用独立的 D1、密钥、Worker 名、绑定与域名。
- Android 的应用 ID 是 `com.msgsync.client`，版本 `2.0.0`，versionCode 为 20。签名证书 SHA-256 为 `b0d5d0ebb5e859c4204747f95240e498775ebe7229d703928bbf2fb47bbc9e52`。只用现有签名库升级。发布脚本使用当前 Windows 账号的 DPAPI 保护本机签名口令。恢复时需要签名库和能解密口令的环境，切勿在已发布的应用上重新初始化。
- Windows 为自包含 x64 GUI 单文件，依赖 WebView2。未做 Authenticode 签名。包、校验清单放 GitHub Release，不进源码。

## 发布顺序

1. 在独立分支核对版本、锁文件、签名身份和变更范围。按[开发说明](../../v2/README.md)执行测试。确认 `v2/migrations` 的顺序，生产 D1 只应用尚未执行且可向后兼容的迁移。核实可恢复点，不覆盖旧库。
2. 从仓库根目录用 PowerShell 7 运行 `.\v2\tools\Build-Clients.ps1`，校验 `build/msgsync/release` 中的 APK、EXE 和校验清单。构建时不在终端打印签名口令。
3. 发布前先记录 `wrangler deployments list`、域名指向及旧站版本。仅需预览时在 `v2` 运行 `node tools/staging.mjs`，上传时指定 `--assets build/preview`，下载区会显示核验中。
4. 核对远端提交后从该提交创建带版本标签的 Release 草稿，上传上述三项。逐一比对字节数和 SHA-256，再正式发布。运行 `.\v2\tools\Test-Downloads.ps1 -DirectRelease`，确认匿名 HTTPS 下载、清单、APK 签名和 EXE 版本均正确。
5. 在 `v2` 下执行 `npm exec wrangler -- versions upload --minify --keep-vars`，核对上传版本及绑定。用 `npm exec wrangler -- versions deploy "版本ID@100%" -y` 切换版本。版本切换不负责创建域名、迁移或 cron，分别核查已有配置。回到根目录执行 `.\v2\tools\Test-Downloads.ps1`，直接从官网提取链接并重新下载验证。
6. 检查 `/health`、首页、`/inbox`、旧站和匿名下载。在获准的环境用虚构数据验证收发、断网补齐、退出与清理。记录新旧版本和验证时间。

## 回退次序

仅 2.0.0 初次发布使用以下核验过的无下载入口版本。以后发布要使用届时留存的最近兼容版本。先在 `v2` 查看版本和绑定，确认事故范围，再执行回退。

```powershell
npm exec wrangler -- deployments list
npm exec wrangler -- versions view 6fc858f7-34c3-4423-af1e-3a5099ffc7cc
npm exec wrangler -- rollback 6fc858f7-34c3-4423-af1e-3a5099ffc7cc -y --message "withdraw downloads"
```

此操作可撤下官网安装入口并恢复上一份 Worker 与网页，不撤销已下载的客户端，也不会自动撤回 GitHub 的发行版本。若二进制有问题，应另行标记受影响版本并修订发行说明，使用更高版本号修复，避免覆盖同名文件。首版客户端没有可降级的同包名旧版本。需要暂停时先关闭同步或退出，新旧应用可并存。

回退后复查域名、API、实时收件、旧站和下载区，保留数据库、设备记录与密钥。涉及数据恢复时先隔离副本验证，单独决定恢复点和可能丢失的记录。不自动重置数据库。首次绑定的本地恢复脚本仅用于经确认撤销新域名，依赖部署当天本地留存的原始记录，不属于常规回滚步骤。
