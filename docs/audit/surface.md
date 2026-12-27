# 运行时网络出口、导航及排除清单

[总览](README.md) · [完整端点表](endpoints.md) · [登录导航 AN1–AN6](auth.md) · [公共层](transport.md)

## 全量扫描

从 `manifest.json:15–90` 的弹窗、service worker、内容脚本、权限及 CSP 进入。按 `pack.sh:20–32`、`pack-chrome.ps1:24` 读取的 `package-files.txt:1–27` 递归扫描工作树，包含未提交的新文件及 vendor。目录外的测试、打包脚本、未被清单选中的其他依赖和旧构建产物不计入运行时。

执行 `node test/audit/inventory.mjs ../clients` 得到 **196 个打包输入文件**，其中 JS 152、JSON 4、HTML 1、CSS 8、PNG 9、SVG 11、扩展名为 .LICENSE 的文件 5、WASM 2、无扩展名文件 4。AST 扫描记录函数、方法、字面量下标、构造器、链接及导航位置。再按调用者核查简写属性、拼接地址、条件路由、页面桥接、动态导入和 WASM 绑定。下表计数为调用点，同一次请求会跨越多层，不能将各行相加当作端点数或发包数。

|命中|位置|追溯结果|
|---|---|---|
|直接 Fetch 6 处|platform/transport.js:15,23，passkeys/related-origins.js:14，platform/sdk.js:25，vendor/bitwarden-sdk/bitwarden_wasm_internal_bg.js:11073,11077|前 3 处为通用请求、仿 SDK 的 JS 请求和 WebAuthn RP 查询。第 4 处仅从扩展包加载 WASM。末 2 处是 SDK 绑定中的对象方法和全局 Fetch 调用，按具体业务计入下表|
|post 4 处|auth/password-grant.js:22,79，auth/prelogin.js:49，auth/session.js:15|两种验证码发信共用第 1 处，分派见 auth/password-grant.js:103,112–120。其余为密码及验证授权、TS 预登录、刷新。platform/transport.js:33–50 统一交给 vaultFetch|
|vaultFetch 3 处|auth/session.js:111，platform/config-cache.js:41，platform/transport.js:41|已登录 TS API、匿名配置、上行 post 共用入口|
|sdkFetch 2 处|auth/session.js:111，send/upload.js:20|JS 模拟 SDK 的认证 API 及外部存储 PUT。后者由服务端地址授权，不带 Bearer。真实 WASM 请求走生成绑定|
|api 13 处|platform/server-features.js:18，vault/cipher-request.js:72，vault/login-options.js:58,134，vault/login-writer.js:89，vault/sync.js:106,123，transfer/import.js:127，send/operations.js:40,101,102,140,151|分别覆盖认证配置、条目写入及共享、局部属性和集合、回收站、修订时间及同步、导入、Send 详情与预留及创建和修改、移除验证。路径、方法和授权分支见各业务表。platform/bitwarden.js 只聚合导出|
|sdkPasswordPrelogin 1 处，sdkOperation 3 处|auth/prelogin.js:43，auth/session.js:95，send/operations.js:159，send/upload.js:43|匿名预登录与认证操作分开。最后一个调用点按请求方法在直传与续签之间分派。详见 SDK 表|
|navigation 13 处|auth/login-verification.js:83,100,115,127,149，popup/browser-autofill-settings.js:39，popup/passkeys.js:30,46，popup/send.js:71,72，popup/view-session.js:44,45，background/passkeys.js:154|验证连接器、帮助或设置可产生外部导航。其余为 about:blank、扩展页、激活、聚焦或调整窗口大小。platform/extension.js:1–3 从 manifest 取得本地弹窗 URL|
|link 5 处，assign link 2 处|popup/browser-autofill-settings.js:37，autofill/content/inpage.js:47，autofill/inject.js:15,23，transfer/export-view.js:10，popup/login.js:88,196|设置链接、3 个页面地址快照、Blob 下载、恢复与登录受限时的两个链接。另手查简写 href 属性 popup/account-views.js:36–37、popup/vault-rows.js:62–66。导航细分见 AN 和 N|
|open 3 处|popup/item-share.js:87，popup/navigation.js:56，vault/catalog-view.js:15|局部回调分别显示分享面板、切换视图、打开条目。均未调用 window.open|
|Worker 2 处，download 1 处|popup/search-field.js:75，popup/ssh-import.js:6，transfer/export-view.js:53 → transfer/export-view.js:9–14|搜索与导入使用本地模块 Worker。导出将内存文本转为 Blob 后下载并撤销地址，无外部文件 GET|
|asset or homepage 1 处|manifest.json:7|GitHub 项目主页仅为管理元数据。popup/index.html:6–15 引用本地样式和脚本。未发现远程动态导入、图标、脚本、样式或 iframe 加载|

### SDK 的 JS 与 WASM 调用边界

`platform/sdk.js:7–37` 根据 SIMD 探测选择包内普通版或 MVP 版，缓存初始化 Promise。对两个文件分别执行 `WebAssembly.Module.imports`，**每个均有 349 个导入项**，来源均为 `./bitwarden_wasm_internal_bg.js`。其中两个 Fetch 入口对应下文所称的 G，即 `vendor/bitwarden-sdk/bitwarden_wasm_internal_bg.js:11072–11079`。G:11578 构造 Request。这里记录生成代码中的可用桥接函数，不据此推断每次请求会调用两次 Fetch。

|实际 SDK 方法|轻量版调用链|生成绑定位置|外部请求|
|---|---|---|---|
|get_password_prelogin|auth/prelogin.js:37–49 → platform/sdk.js:62|G:3860–3863|匿名配置打开 SDK 分支时，Identity POST `/accounts/prelogin/password`|
|soft_delete|vault/login-writer.js:89 → auth/session.js:95,97|G:1156–1157|API PUT `/ciphers/{id}/delete`，不经过后续 JS sdkFetch|
|delete|send/operations.js:159,161|G:7277–7278|API DELETE `/sends/{id}`，包括已预留的文件上传失败或取消时清理|
|renew_file_upload_url|send/upload.js:25–34 → send/upload.js:43,46|G:7376–7379|外部上传需续签时 API GET `/sends/{id}/file/{fileId}`|
|upload_send_file|send/upload.js:52–53 → send/upload.js:43,48|G:7413–7432|仅 Direct，API POST `/sends/{id}/file/{fileId}`，multipart 上传|
|import_ssh_key|vault/ssh-import-worker.js:3–7 或 transfer/file-reader.js:28 → platform/sdk.js:67–80|G:8800–8814|本地解析，无 HTTP。popup/ssh-import.js:58–64 另按算法检查功能开关，配置请求计在上表|

`platform/sdk.js:39–56` 为单次操作创建客户端并绑定环境及 Token 提供器。认证操作还经过 `auth/session.js:61–84` 注册仓库和检查会话。仅发现以上 5 个联网 SDK 方法。生成代码中其他同名方法或服务未据此计入。对 SDK 状态、失败响应脱敏、子路径与文件请求的动态覆盖见 `test/audit/send-errors.mjs` 和 `test/audit-send-sdk.mjs`。

### RP 查询与浏览器桥接

- `background/messages.js:34–39` → `background/passkeys.js:95–116` 校验来源、RP、权限和状态。仅在主机不等于 RP 且不以点加 RP 结尾时才进入关联来源校验。条件式发现和选择可在同一仪式中复用结果，`background/passkeys.js:12–31` 同时核对挑战、文档、标签页、框架、账户状态版本等，最多保存 32 条，选择后取走。无仪式标识或无匹配项时直接查询。
- `passkeys/related-origins.js:4–19` 对 `https://{rpId}/.well-known/webauthn` 发起 GET，credentials 为 omit，referrerPolicy 为 no-referrer，不附加 Vault 请求头。超时 5 秒，使用 AbortSignal.timeout 或 AbortController。要求 response.ok 且 Content-Type 含 application/json。解析后的 origins 由 `platform/domains.js:52–66` 判断，异常返回 false。
- Firefox 打包步骤 `pack.sh:31` 添加 webRequest。`background/messages.js:16` 与 `passkeys/policy.js:27–39` 监听已发生的主框架响应，不另行发包。页面定位、扩展消息与表单填充不计为向网站后端主动提交，见 `autofill/content/kee-capture.js:80`、`autofill/inject.js:15,23,59–65`。登录临时页使用 `auth/login-verification.js:112–149` 的扩展内通道。
- 全打包集合未找到其他运行时 XMLHttpRequest、WebSocket、EventSource、sendBeacon、WebTransport、原生消息转发 HTTP 或后台推送注册。现行源码未发现 `/accounts/profile`、`/devices/knowndevice`、`/collections_v2` 请求。集合写入分支由 `vault/login-options.js:132–135` 选择 shared-folders-admin 或 shared-folders_v2。静态扫描无法证明任意环境和动态值下都不存在其他行为。

## 用户导航补表

AN1–AN6 在认证章逐项列出。登录页的入口在 `popup/login.js:33–34,87–88,170–178,193–198`，连接器 URL 构造与跳转在 `auth/login-verification.js:30–46,81–106`。以下是其他用户触发的外部页面入口。GET 表示正常文档导航的初始方法。浏览器独立管理 Cookie、缓存、重定向、Origin 和 Referer。应用不组装认证头，不设置 Fetch 的 credentials、mode、timeout，不检查响应码、JSON 或错误 MIME，不自动重放。新标签页创建错误与目的站 HTTP 错误不同。URL 的 # 片段不随请求发送。此处未访问目的站或抓取页面后续请求。

|编号|业务场景|服务类型|Method|路径|官方实现位置|轻量版实现位置|一致性结论|验证方式|
|---|---|---|---|---|---|---|---|---|
|N01|解锁要求改密时的链接|Web Vault|GET|环境根|B/popup/app-routing.module.ts:737–750，C/platform/sync/default-sync.service.ts:319,351–358|popup/account-views.js:33–41|主动裁剪的功能|静态|
|N02|原 Send 管理页按钮，已移除|Web Vault|GET|原环境根 + #/sends|B/tools/popup/send-v2/add-edit/send-add-edit.component.html:32–74 未见同按钮|send/form.js:128–142，popup/send.js:106–119|语义一致|静态、扫描|
|N03|Firefox 关闭内置自动填充帮助|帮助站点|GET|bitwarden.com/help/disable-browser-autofill/|B/autofill/popup/settings/autofill.component.ts:229,543–566，C/autofill/constants/index.ts:129–136|popup/browser-autofill-settings.js:34–40，autofill/browser-settings.js:99|协议语义一致，但存在无实质影响的实现差异|静态|
|N04|已存 HTTP(S) 地址|用户网站|GET|已存 URL|B/vault/popup/services/vault-popup-list-table.service.ts:351–370|popup/vault-rows.js:41–66|存在协议差异|静态|
|N05|已存地址无协议|用户网站|GET|动态补协议|C/vault/models/view/login-uri.view.ts:94–113|popup/vault-rows.js:41–66|存在协议差异|静态|

B 为 apps/browser/src，C 为 libs/common/src。Send 复制链接不请求接收页面。Chrome、Edge、Opera、Vivaldi 等内部设置地址不产生 HTTP 请求。N03 专指 Firefox，官方对 Unknown 也使用帮助页，Lite 未识别时选 Chrome 内部设置页，见 `autofill/browser-settings.js:98–105`。第三方 Duo 目标来自挑战，连接器的初始导航和编码见 AN2/AN3。

|问题与等级|官方证据及行为|Lite 证据、原因和影响|处置与回归|
|---|---|---|---|
|N01 P2|同步设置强制改密状态，扩展路由进入 ChangePasswordComponent，另见 AN6|popup/account-views.js:33–41 仅提供新窗口网页入口，无法原地继续|保留指引。测多账号仅显示受影响项|
|N02 INFO|Send 表单展示编辑和删除按钮，未发现对应管理页入口|send/form.js:128–142 已移除单独开启管理页按钮，popup/send.js:106–119 不再创建该外部标签|test/audit/inventory.mjs 检查导航出口。复制访客链接仍保留|
|N03 INFO|B/autofill/popup/settings/autofill.component.html:90–91,123–124 → 上表选常量，确认后新建页|Lite 多 #manually-from-your-browser-settings，直接新建页|目标请求相同，交互提示和滚动位置不同。测取消和 Firefox 目标|
|N04/N05 P2|B/vault/popup/components/vault/vault-popup-list-table/vault-popup-list-table.component.html:215 → 同名 TS:805–806 → 上表服务 → C/vault/utils/cipher-view-like-utils.ts:266–273 取首个可打开地址。LoginUriView:94–113 对合格无协议域名补 http|Lite 展示每个可点击地址，拒绝正则及非 Web scheme，裸域名补 https，新标签 noopener noreferrer。目标候选或协议可不同|建议保留 HTTPS 默认和无来源信息。测多个 URI、端口、裸域、正则和显式 HTTP。未据此降级连接|
