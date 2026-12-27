# 认证、配置与账户资料

依据为工作区代码与官方浏览器源码。位置简写均相对各自仓库根目录。`B` 表示 `apps/browser/src`，`C` 表示 `libs/common/src`，`A` 表示 `libs/auth/src`，`R` 表示锁定 SDK 的 `crates`。`API` 表示 `C/services/api.service.ts`，`P` 表示 `A/common/login-strategies/password-login.strategy.ts`，`L` 表示 `A/common/login-strategies/login.strategy.ts`，`G` 表示轻量版 `auth/password-grant.js`，`F` 表示 `platform/server-features.js`，`K` 表示 `platform/config-cache.js`，`T` 表示 `platform/transport.js`。旧行号均以轻量版 `90433cad` 为准。

轻量版以 `90433cad63deb0c13257da053c2c1fbe3b3dc84d` 的未提交工作树为准，Manifest 为 `0.2.7`。官方为 `f929ca141895977d6a8eb55a95faa94326cea754`、`2026.12.0`。`@bitwarden/sdk-internal` 锁定 `0.2.0-main.1389`，官方工作区安装 `0.2.0-main.1303`，运行时与对照工具均使用锁定包。Lite `platform/sdk.js:4-36` 静态导入 `vendor/bitwarden-sdk/index.js`，按 SIMD 能力选择包内对应 WASM，异步编译实例化。Node 离线测试从本地文件读取，扩展只从自身资源 URL 加载，均不联系包注册服务。

本组 **5 个 API 请求模板、23 个业务分支**。当前 15 个语义一致，8 个存在协议差异，完全一致、额外调用、确认缺失、仅 Vaultwarden 兼容及无法归类均为 0。A23 保留反例编号，双方均不发送第三次请求。旧 `GET /accounts/profile`、连接器导航和裁剪功能单列。按实际活动账户、有效配置与相同输入比较。共享判断归于首次发生的分支，例如主体保护归 A07，后续验证同样受保护。A05–A08、A11、A13、A14、A16 的差异有明确的异常值、身份或信任边界触发条件，不表示常规表单不同。

## 分支清单

`静` 为两侧静态调用链，`对` 为 `test/audit/reference.mjs` 对照请求，`策` 为 `test/audit/auth-strategy.mjs` 执行官方 TS 模型、登录策略或连接器，`锁` 为 `test/audit/auth.mjs` 执行锁定 WASM，`模` 为轻量版 Mock Fetch，`铬` 为 Chromium 运行轻量版扩展并拦截合成响应。每条同时有静态依据。“语义一致”全称为“协议语义一致，但存在无实质影响的实现差异”。表中“对”只代表测试脚本实际调用的层级，分支所需的完整入口由紧随其后的调用链补足。

| 编号 | 业务场景 | 服务类型 | Method | 路径 | 官方实现位置 | 轻量版实现位置 | 一致性结论 | 验证方式 |
|---|---|---|---|---|---|---|---|---|
| A01 | 登录前、锁定同步后的匿名配置 | API | GET | /config | C/platform/services/config/config-api.service.ts:13-14 | K:24-51，auth/prelogin.js:37-39，vault/sync.js:181-183 | 语义一致 | 静、对、模、铬 |
| A02 | 同步后、切换活动账户的已解锁配置 | API | GET | /config | B/background/runtime.background.ts:515-518 | vault/sync.js:189-197，popup/vault-sync.js:29-39，F:17-83 | 语义一致 | 静、对、模 |
| A03 | 临时分享资格，列表、打开与提交 | API | GET | /config | libs/tools/share/src/services/share-link.service.ts:230-256 | popup/item-share.js:43-49,71,105,129，F:22-90 | 语义一致 | 静、对、模、铬 |
| A04 | SSH 编辑与 JSON 导入的密钥类型开关 | API | GET | /config | libs/vault/src/services/default-ssh-import-prompt.service.ts:78-108 | popup/typed-editor.js:114-115，popup/ssh-import.js:58-65，transfer/import-view.js:93-98，F:85-90 | 语义一致 | 静、对、模、铬 |
| A05 | 密码预登录，SDK 开关关 | Identity | POST | /accounts/prelogin/password | C/auth/password-prelogin/password-prelogin-api.service.ts:15-26 | auth/prelogin.js:11-23,25-39,48-63，T:33-51 | 存在协议差异 | 静、对、模、铬、策 |
| A06 | 密码预登录，SDK 开关开 | Identity | POST | /accounts/prelogin/password | R/bitwarden-api-identity/src/apis/accounts_api.rs:101-117 | auth/prelogin.js:37-47,54-63，platform/sdk.js:39-65 | 存在协议差异 | 静、对、模、锁、铬 |
| A07 | 普通密码首次提交 | Identity | POST | /connect/token | P:88-126，L:111-126，API:151-210 | G:29-79,129-158，popup/accounts.js:100-111,178-186 | 存在协议差异 | 静、对、模、铬、策 |
| A08 | 自动带记住令牌 5 | Identity | POST | /connect/token | L:157-176 | popup/login.js:153-164,199-202,225-231，G:68-78 | 存在协议差异 | 静、对、模 |
| A09 | 验证器 0 | Identity | POST | /connect/token | L:101-126，A/angular/two-factor-auth/two-factor-auth.component.ts:287-342 | auth/login-verification.js:4-7，G:68-78，popup/login.js:17-26,143-149 | 语义一致 | 静、对、模 |
| A10 | 邮件码 1 | Identity | POST | /connect/token | 同 A09 | G:68-78，popup/login.js:17-26,143-149 | 语义一致 | 静、对、模、策 |
| A11 | 个人 Duo 2 | Identity | POST | /connect/token | 同 A09，B/auth/services/extension-two-factor-auth-duo-component.service.ts:57-61 | auth/login-verification.js:11-27,63-70，G:68-78 | 存在协议差异 | 静、对、铬 |
| A12 | YubiKey OTP 3 | Identity | POST | /connect/token | 同 A09 | popup/login.js:72-80,143-149，G:68-78 | 语义一致 | 静、对、铬 |
| A13 | 组织 Duo 6 | Identity | POST | /connect/token | 同 A11 | auth/login-verification.js:4-8,11-27,63-70，G:68-78 | 存在协议差异 | 静、对、铬 |
| A14 | WebAuthn 7 | Identity | POST | /connect/token | 同 A09，A/angular/two-factor-auth/child-components/two-factor-auth-webauthn/two-factor-auth-webauthn.component.ts:94-105 | auth/login-verification.js:49-62，G:68-78 | 存在协议差异 | 静、对、铬 |
| A15 | 新设备 OTP | Identity | POST | /connect/token | P:271-278 | G:78,117-120，popup/login.js:17-26,143-149 | 语义一致 | 静、对、模、策 |
| A16 | 记住令牌同时遇到新设备挑战 | Identity | POST | /connect/token | P:105-120,271-278，L:157-176 | popup/login.js:161-169,183-190，G:68-78,89-99 | 存在协议差异 | 静、模 |
| A17 | 常规到期前刷新 | Identity | POST | /connect/token | API:1110-1115,1306-1389 | auth/session.js:12-57，auth/account-state.js:49-119 | 语义一致 | 静、对、模 |
| A18 | 完整同步强制刷新 | Identity | POST | /connect/token | C/platform/sync/default-sync.service.ts:209-224 | vault/sync.js:104-124，auth/session.js:27-57 | 语义一致 | 静、对、模 |
| A19 | TS 首次 401 后重建时恰需刷新 | Identity | POST | /connect/token | API:1466-1488,1595-1598 | auth/session.js:53-56,100-120 | 语义一致 | 静、对、模 |
| A20 | 首次选择邮件自动发送 | API | POST | /two-factor/send-email-login | A/angular/two-factor-auth/child-components/two-factor-auth-email/two-factor-auth-email.component.ts:76-100,121-166 | popup/login.js:35-37,121-125,214-215，G:101-115 | 语义一致 | 静、对、模 |
| A21 | 手动重发邮件 | API | POST | /two-factor/send-email-login | 同 A20 的 sendEmail | popup/login.js:39-44,121-125，G:101-115 | 语义一致 | 静、对、模 |
| A22 | 手动重发新设备 OTP | API | POST | /accounts/resend-new-device-otp | A/angular/new-device-verification/new-device-verification.component.ts:111-135 | popup/login.js:39-43，G:101-104,117-120 | 语义一致 | 静、对、模 |
| A23 | 设备与 2FA 交叉挑战，拒绝再次提交 | Identity | POST | /connect/token | A/common/services/login-strategies/login-strategy.service.ts:209-220,257-261,273-285 | G:81-128，popup/login.js:193-215 | 语义一致 | 静、模、策 |

## 公共对照表

### 最终应用头及网络设置

`B/background/main.background.ts:832,844-858,986-998,1028-1037` 组装 App ID、SDK、ApiService 和配置服务。TS 证据为 API:160-184,1121-1138,1178-1187,1340-1363,1546-1620,1693-1707，SDK 为 `C/platform/services/sdk/default-sdk.service.ts:90-102,344-359` 与 `R/bitwarden-core/src/client/builder.rs:250-300`。轻量版为 `platform/environment.js:3-41`、T:3-51、`platform/sdk.js:39-65`、`auth/session.js:100-120`。以下按请求类型给出双方共同设置和例外，名称大小写及顺序不计错。

| 请求头或选项 | 匿名配置 / TS 预登录 | 已登录配置 | 密码和刷新 | 两类发信 | SDK 预登录 |
|---|---|---|---|---|---|
| Authorization | 无 | Bearer + 当前账户 access token | 无 | 无 | 无 |
| Content-Type | GET 无，POST `application/json; charset=utf-8` | 无 | `application/x-www-form-urlencoded; charset=utf-8` | `application/json; charset=utf-8` | `application/json` |
| Accept | application/json | application/json | application/json | 应用不设 | 应用不设 |
| Device-Type | 浏览器枚举十进制字符串 | 同左 | 同左 | 同左 | SDK 枚举转十进制字符串，DuckDuckGo 27 回退 21，Lite 同样处理 |
| Device-Identifier | App ID | 无 | 无，密码登录在表单内 | App ID | App ID |
| Bitwarden-Client-Name | browser | browser | browser | browser | browser，DuckDuckGo 的 SDK 回退分支省略 |
| Bitwarden-Client-Version | 官方应用版本、Lite 的 protocolVersion | 同左 | 同左 | 同左 | 同左 |
| Bitwarden-Package-Type | 浏览器名 + 空格 + Extension | 同左 | 同左 | 同左 | 无，此处 SDK 设置未传包类型 |
| Auth-Email | 无 | 无 | 无 | 无 | 无 |
| Cache-Control / Pragma | GET 为 no-store / no-cache，POST 应用不设 | no-store / no-cache | 应用不设 | 应用不设 | 应用不设 |
| Is-Prerelease | 仅官方 TS send 预发布构建可设 1 | 同左 | 无 | 同左仅预发布 | 无 |
| User-Agent | TS 浏览器常规路径未注入 customUserAgent | 同左 | 同左 | 同左 | SDK 与 Lite 尝试使用宿主 UA，最终由浏览器决定 |
| credentials / cache | include / no-store | 同左 | 同左 | 同左 | Fetch 默认 same-origin / default |
| mode / redirect / referrer / referrerPolicy | 默认 cors / follow / about:client / 空策略 | 同左 | 同左 | 同左 | 同左 |

轻量版实际 manifest 版本 0.2.7，协议常量 2026.12.0 与本次官方源码应用版本碰巧相同，不能据此证明产品身份相同。产品版本治理与各浏览器枚举见总报告。App ID 官方 `C/platform/services/app-id.service.ts:6-33`、`C/platform/misc/utils.ts:428-434` 读取全局存储，缺失则通过 `Math.random` 构造 UUIDv4 形状并持久化。Lite `popup/login.js:65-67,165-168` 和 `auth/account-state.js:90-91,137-144` 调用 `ensureDeviceId`，在 Web Lock 内用 `crypto.randomUUID` 补建本地 `deviceId`，同一安装跨账户复用，包含缺少标识的已登录旧会话。独立测试直接调函数未传设备 ID 时，Lite 会省略头，真实登录入口先确保 ID。双方均不主动设置 Cookie、Origin 或 Referer。浏览器可自行设置 Cookie、Origin、Referer、Accept 默认值、Fetch Metadata、缓存标头和长度，真实网络值取决于宿主、扩展权限与服务端，未进行真实抓包。未见这些调用自行设置超时、AbortSignal、取消或退避，唯配置 800 ms 仅限制调用者等待时间。

### 最终响应状态矩阵

记录 Fetch 交给应用的最后一跳。合成返回码用于分支验证，**实际返回码见总览的自托管样本，其余服务器和线上重定向链未验证**。不使用 `response.ok` 代替状态判断。TS 与 SDK 规则分别来自 API:186-210,1365-1390,1466-1513,1632-1679 及 `R/bitwarden-api-base/src/request.rs:6-50`、`util.rs:33-41`。对应 Lite 为 T:38-51、K:33-51、`auth/prelogin.js:37-63`、`platform/sdk.js:59-65`、G:21-46,81-158、`auth/session.js:12-25,114-142`。

| 最终码 | TS 配置 / TS 预登录 | SDK 预登录 | 密码 grant | 刷新 grant | 发信与重发 |
|---|---|---|---|---|---|
| 200 | 解析指定类型，配置可为空，预登录须有效 | JSON+模型 | 唯一可成功，检查 MIME+模型 | 唯一可成功，直接 JSON | 成功不读 body |
| 201 | 同 200 | 同 200 | 失败 | 失败 | 成功不读 body |
| 202、203、206 | 失败 | 同 200 | 失败 | 失败 | 失败 |
| 204 | 无返回值，配置默认，预登录失败 | 空体失败 | 失败 | 失败 | 成功不读 body |
| 205 | 失败 | 空体失败 | 失败 | 失败 | 失败 |
| 301、302、303、307、308 | 若直接交付则失败 | 若直接交付且含有效 JSON 和模型，状态层放行 | 失败 | 失败 | 失败 |
| 400 | 失败 | 失败 | 仅符合模型时进入 2FA、设备或 SSO 挑战 | JSON `invalid_grant` 触发失效，其他失败 | 失败 |
| 401 | 仅已认证配置重建一次，末次仍 401 则失效 | 失败，无重放 | 失败 | 失败，不自动按 invalid_grant 处理 | 失败，无重放 |
| 403 | 仅已认证配置失效，不重放 | 失败 | 失败 | 失败 | 失败 |
| 404、409、412、413、415、422 | 失败 | 失败 | 失败 | 失败 | 失败 |
| 429 | 失败，TS ErrorResponse 特殊消息 | 失败 | 失败，限流提示 | 失败 | 失败 |
| 500、502、503、504 | 失败 | 失败 | 失败 | 失败 | 失败 |

未列 TS send 码除 200、201、204 均失败。TS 的匿名配置失败被配置服务吸收。SDK 只按 4xx/5xx 排除，成功还需内容通过解码。TS 成功 JSON 检测区分大小写、包含 `application/json`，CSV、octet-stream 另解成文本或文件对象，均不能提供有效 KDF。密码 grant 还接受含 `application/problem+json`，一般 `application/*+json` 不接受。SDK 仅检查以 `application` 开头且含 `json`，无 MIME 按 octet-stream 处理。密码和刷新遇到标称 JSON 的空体或坏 JSON 可能在状态错误分派前先抛解析异常，204 若无 JSON 头则走普通失败。TS 错误处理会区分 Problem Details、普通 ErrorResponse、text/plain，见 `C/models/response/error.response.ts:10-30`。Lite 预登录和邮件折叠失败，刷新仅识别特定 JSON 错误，未逐字段复刻 TS 错误对象。未发现这些入口读取 Retry-After 安排重试。离线直接构造 3xx 不模拟浏览器跟随时的改写或剥头。


## 逐端点核对

API 与 Identity 均取总报告中的环境基址。Lite `platform/environment.js:17-42` 仅对根路径 `https://vault.bitwarden.com`、`.eu`、`vault.bitwarden-gov.com` 切换到同区 api / identity 子域。自托管基址保留端口和子路径并拼接 `/api` 或 `/identity`，远端强制 HTTPS。涉及链接的 Web Vault 使用所选服务器根或子路径。下表各路径均无版本段、查询、动态 ID 或末尾斜杠。各项“同”以已列出的环境、产品身份及支持浏览器为限。

### GET /config

- A01–A04 用于登录前判断 SDK 路径、已解锁账户预热、分享与 SSH 门控。登录页面的预登录链见下节。
- 官方由 `B/background/runtime.background.ts:515-518` 接收同步完成消息，`C/platform/sync/default-sync.service.ts:154-181` 发出同步结果。`C/platform/services/config/default-config.service.ts:42-60,118-187,205-233,247-254,273-319` 按活动账户与解锁状态选择来源。`C/platform/services/config/config-api.service.ts:9-19` → API:1466-1513,1546-1620。分享链见 profile 节。SSH 入口为 `B/vault/popup/components/vault/add-edit/add-edit.component.html:19` → `libs/vault/src/cipher-form/components/cipher-form.component.html:31` → `libs/vault/src/cipher-form/components/sshkey-section/sshkey-section.component.ts:112` → `B/popup/services/services.module.ts:893-894` 注入的 `libs/vault/src/services/default-ssh-import-prompt.service.ts:78-86`。
- 轻量版 `popup/login.js:54-69,183-190` → G:51-56 → `auth/prelogin.js:37-39` → K:33-51 → T:7-15。`vault/sync.js:181-183,189-197` 锁定且暂存成功后用匿名配置，解锁时使用活动账户配置。`popup/vault-sync.js:29-39` 切换时即便无需下载也检查配置。`popup/item-share.js:43-49,63-71,105,129`、`popup/typed-editor.js:115` → F:17-90 → `auth/session.js:86-142`。合并列表可读取非活动账户自己的有效缓存，但不触发其令牌刷新或 `/config`。
- A04 的两个入口共用一个认证请求模板。`popup/ssh-import.js:56-65` → `vault/ssh-import-worker.js:1-7` → `platform/sdk.js:67-78` 用锁定 SDK 解析成功后，编辑器按 ECDSA 三种曲线或 `ssh-mldsa44-ed25519`、`ssh-mldsa87-p384` 分别读 `ssh-ecdsa` 和 `post-quantum-ssh-keys`。官方对应 `default-ssh-import-prompt.service.ts:22-28,78-108`。文件导入在解析前读 ECDSA 开关，包含 Ed25519 和无效密钥，见 `transfer/import-view.js:93-98` → `transfer/file-reader.js:23-36,80-88`。`test/test-vault-transfer.mjs:30-40` 验证求值时机，`test/test-typed-items-browser.mjs:266-291` 在 Chromium 用合成数据验证三种算法各开关两态，每次冷缓存只发一次认证配置。
- 文件导入证据为 `B/popup/app-routing.module.ts:316-360` → `B/tools/popup/settings/import/import-browser-v2.component.ts:29-36` 或 `import-destination-browser.component.ts:17-20`。以 `libs/importer/src/` 为根，旧流程经 `components/import.component.ts:681-708` → `services/import.service.ts:264-278,445-447` → `importers/bitwarden/bitwarden-password-protected-importer.ts:67,93` → `bitwarden-encrypted-json-importer.ts:68,124`。升级流程经 `components/import-upgrade-providers.ts:31-36`、`components/import-destination/import-destination.component.ts:626-634` → `services/import-upgrade.service.ts:112-128` → `importers/bitwarden-upgrade/upgrade-bitwarden-password-protected-importer.ts:71,90` → `upgrade-bitwarden-encrypted-json-importer.ts:72,129`。两路都进入 `importers/bitwarden/bitwarden-json-importer.ts:74,112-114` → `C/vault/services/ssh-key-importer.ts:32-49`。读取标志与实际发出 HTTP 请求是不同步骤。
- 两种授权均有静态调用和公共网络层双端对照。另测账户切换、同域不同账户、存储覆盖、800 ms 慢响应、断网回退和删除竞态，Chromium 验证实际使用开关。A01–A04 按活动账户和支持的开关语义一致。非活动账户、开发者覆盖、企业引导服务与云区域显示的边界如下。

| 核对项目 | 官方实现 | 轻量版实现 | 是否一致 | 差异说明 |
|---|---|---|---|---|
| 请求方式 | GET | GET | 同 | 无写入 |
| 请求地址 | API /config | API /config | 同 | 见环境限制 |
| Query 参数 | 无 | 无 | 同 | 无时间戳 |
| 请求头 | TS GET，匿名有 Device-Identifier | 同 | 同 | 见公共表 |
| 认证方式 | 活动账户解锁用 Bearer，其他用全局 | 登录前匿名，按所选账户已解锁请求 | 部分 | 多账户同时解锁的触发集合可不同 |
| 数据载体 | 空 | 空 | 同 | 无 Content-Type |
| 数据字段 | 无 | 无 | 同 | 无 |
| 序列化方式 | 无 | 无 | 同 | 无 |
| 成功返回码 | 200、201，204 可得到默认模型 | 同 | 同 | 201 修复后覆盖 |
| 错误返回码 | 其余失败，认证 401 重建一次、最终 401 或 403 失效 | 同状态规则 | 同 | 不能用缓存代替认证 |
| 响应解析 | ServerConfigResponse → ServerConfigData | 读取实际使用的四个标志 | 语义同 | 其他字段见下表 |
| 重试机制 | 有响应体的认证请求 401 重建一次，失败或慢请求可返回旧配置 | 同，优先旧用户配置，否则同 API URL 匿名配置 | 同 | 失败不续期，不放宽账户资格检查 |
| 网络配置 | TS，800 ms 先返回回退值，保留在途请求 | 同样超时，不中止请求 | 同 | 非网络超时 |
| 后续操作 | 全局按 API URL 或按 userId，超过 1 小时更新，RxJS 共享 | 匿名按 API URL，登录后按 id、服务器与密钥包装，超过 1 小时更新 | 语义同 | 同上下文共享在途结果，账户配置另用 Web Lock，跨窗口匿名冷启动未证实次数相同 |

| 响应字段 | 官方读取 | 轻量版读取 |
|---|---|---|
| FeatureStates | `C/platform/models/response/server-config.response.ts:15-31`、`C/platform/models/data/server-config.data.ts:23-37`，缺失或 null 使用默认值。`C/enums/feature-flag.enum.ts:150-155,184,238-246`，支持覆盖 | K:6-14、T:56-63。匿名读取 `pm-27060-password-prelogin-from-sdk` 的真值。匿名与用户均存 `pm-34203-temporary-item-sharing`、`ssh-ecdsa`、`post-quantum-ssh-keys`，仅布尔 true 启用。未实现本地覆盖。非布尔异常值按禁用，官方 SSH 编辑器判断真值，文件导入严格布尔 |
| Environment.CloudRegion | 可更新所在区域 | 依据用户选择，忽略响应区域 |
| Version、GitHash、Server、Settings、Push、Communication.Bootstrap | 模型字段见上文件 35-148，renewConfig 解析引导 | 不消费。未验证企业登录引导服务 |
| 时间 | 客户端 ISO UTC，读取时比较毫秒 | 当前毫秒加 3600000 存过期点。失败不延长 |

### POST /accounts/prelogin/password

- A05、A06 用于首次密码登录。官方 `B/popup/app-routing.module.ts:560` → `A/angular/login/login.component.html:8-18`、`login.component.ts:628-646,830-835` 可在邮箱步骤预取。`A/common/services/login-strategies/login-strategy.service.ts:164-200,209-292` → P:88-126,151-170，未预取时取数，派生后清理。`C/auth/password-prelogin/default-password-prelogin.service.ts:27-57,65-93` 对标准化邮箱单项共享，失败清理，单次读取开关。`C/enums/feature-flag.enum.ts:22,184` 默认关闭。
- 关时 `C/auth/password-prelogin/password-prelogin-api.service.ts:15-26` → API.send，`password-prelogin.request.ts:1-7`、`password-prelogin.response.ts:13-20` → `C/key-management/models/response/kdf-config.response.ts:12-44`。开时 `C/platform/services/sdk/default-sdk.service.ts:90-102,344-359` → `package/bitwarden_wasm_internal_bg.js:3860-3864` → `R/bitwarden-auth/src/login/login_via_password/password_prelogin.rs:36-51` → `R/bitwarden-api-identity/src/apis/accounts_api.rs:101-117` → `R/bitwarden-api-identity/src/models/password_prelogin_request_model.rs:15-23`、`password_prelogin_response_model.rs:15-49`、`kdf_settings.rs:15-33` → `R/bitwarden-auth/src/login/login_via_password/password_prelogin_response.rs:23-52`。两者在 `C/auth/password-prelogin/password-prelogin.model.ts:29-51` 转换、校验。
- 轻量版 `popup/login.js:54-69,97-104,183-190` → G:51-65 → `auth/prelogin.js:25-63`。A05 → T:33-51，A06 → `platform/sdk.js:39-65` → `vendor/bitwarden-sdk/bitwarden_wasm_internal_bg.js:3860-3864`，实际运行锁定版 `PasswordManagerClient.auth().login().get_password_prelogin(email)`，无 access token，结束释放实例。双方常规请求、盐及有效 KDF 对齐。差异是下列异常数值保护。

| 核对项目 | 官方实现 | 轻量版实现 | 是否一致 | 差异说明 |
|---|---|---|---|---|
| 请求方式 | POST | POST | 同 | 两分支相同 |
| 请求地址 | Identity /accounts/prelogin/password | 同 | 同 | 不向 API 发 |
| Query 参数 | 无 | 无 | 同 | 无 |
| 请求头 | TS 或 SDK | 对应两套 | 同 | Accept、charset、包标头见公共表 |
| 认证方式 | 匿名设备 ID | 同 | 同 | 无 Bearer |
| 数据载体 | JSON | JSON | 同 | 无 multipart |
| 数据字段 | email，字符串 | 同 | 同 | trim 后小写 |
| 序列化方式 | TS JSON.stringify 或 Rust serde_json | TS 同，SDK 调用同版生成客户端 | 同 | 最终 UTF-8 `{"email":"case+test@example.test"}`，加号不转义 |
| 成功返回码 | TS 200/201 需模型，SDK 非 4xx/5xx 需模型 | 同 | 同 | TS 204 无 KDF，实际失败 |
| 错误返回码 | 见状态矩阵 | 同样失败 | 部分 | 错误对象不同 |
| 响应解析 | 两路需要 KdfSettings | 同，另有异常值保护 | 部分 | SDK 解码后才做保护，见字段表 |
| 重试机制 | 无自动降级，失败后新尝试 | 同 | 同 | 不在 SDK 出错时改发 TS |
| 网络配置 | TS include 或 SDK 默认 | 按开关区分 | 同 | 均未设置超时 |
| 后续操作 | 邮箱步骤进入密码页时预取，派生后清除，挑战复用 | 同页邮箱 Enter 显式预取，或提交时首次读取。规范化邮箱、服务器和设备均匹配才复用，挑战在闭包中复用 | 部分 | 不跨服务器共享缓存，不因输入或离开焦点发送请求 |

| 字段 / 边界 | 官方 | 轻量版 |
|---|---|---|
| KdfSettings.KdfType、Iterations | 0 为 PBKDF2-SHA256，1 为 Argon2id。TS 校验见 `libs/legacy-crypto/src/models/kdf-config.ts:17-20,46-50,72-80,126-146`。SDK enum 为整数，Iterations 为 i32 | 只允许 0/1，安全整数，最低迭代 5000 / 2，SDK 要求 i32，负值仍拒绝。Rust `R/bitwarden-auth/src/login/login_via_password/password_prelogin_response.rs:29-43` 会将 i32 转 u32 后取非零值，合成负数在模型阶段有差异 |
| Memory、Parallelism | Argon2id 必填，最低 16 MiB、1。PBKDF2 不使用 | 同，SDK 可选项若非空要求 i32 |
| 顶层 Kdf、KdfIterations、KdfMemory、KdfParallelism | TS 不作为嵌套缺项替代，SDK 可解码但不能替代必需模型 | 同。自托管也要求完整嵌套，不再读取扁平模型 |
| 大小写和空值 | TS BaseResponse，SDK camelCase 和 PascalCase，双别名会报错 | T:56-63 区分 null 和缺失，SDK 直接用锁定版反序列化，不再先做 JS JSON 解码 |
| Salt | TS 明确忽略响应，使用规范邮箱，见 `C/key-management/master-password/services/master-password.service.ts:129-131`。SDK 读取字符串，缺失或 null 回退邮箱 | 同。自定义字符串包括空字符串不会由 `??` 替换 |
| 最终派生输入 | `libs/legacy-crypto/src/services/legacy-compat-key.service.ts:89-106,131-147` 对盐再 trim 和小写。解锁见 `R/bitwarden-core/src/key_management/master_password.rs:77-86` → `R/bitwarden-crypto/src/keys/master_key.rs:73-75` → `R/bitwarden-crypto/src/keys/kdf.rs:97-102` | 新收到的盐规范化后保存，既有本地解锁记录保留原值。未逐码点验证 JS 与 Rust 的 Unicode 大小写映射 |

A05 在 TS 模型接受 `5000.5` 时提前拒绝，A06 使用锁定 SDK 相同解码，遇 `-1` 转 u32 后超出有符号上限时仍在派生前拒绝。两项仅在模型阶段验证，均未运行异常派生。A06 不再用手写 JS 模拟 WASM 请求、响应或类型检查。

### POST /connect/token（密码、两步与新设备）

- A07–A16、A23 在用户首次提交或收到挑战后继续。官方 `B/popup/app-routing.module.ts:560,724,216-219` → `A/angular/login/login.component.ts:334-373,893-896` → `A/common/models/domain/login-credentials.ts:14-25` → `A/common/services/login-strategies/login-strategy.service.ts:164-200,209-292,324-330` → P:88-126,271-278 → L:101-126,142-176 → `C/auth/models/request/identity-token/device.request.ts:14-18`、`token.request.ts:25-52`、`password-token.request.ts:18-29` → API:151-210,1681-1687。
- 2FA 经 `A/angular/two-factor-auth/two-factor-auth.component.ts:195-210,247-266,287-342` → L:101-105。类型见 `C/auth/enums/two-factor-provider-type.ts:1-11`，优先级见 `C/auth/two-factor/services/default-two-factor.service.ts:133-157`、`C/auth/two-factor/abstractions/two-factor.service.ts:98-148`。新设备经 `A/angular/new-device-verification/new-device-verification.component.ts:141-170` → P:271-278。
- 轻量版 `popup/login.js:17-26,72-111,128-242,256-267` → `auth/login-verification.js:4-27,49-106` → G:51-158 → T:33-51。九组密码表单按相同输入对照 TS 请求。`test/audit/auth-strategy.mjs:110-176,197-219` 成对比较原始表单、策略和身份模型。A09、A10、A12、A15、A23 对于相同用户操作语义一致。A07 只在用户主体或异常参数保护时阻断，A08、A16 保留记住设备的信任边界，A11、A13、A14 在外部验证输入不受信时不提交。

| 核对项目 | 官方实现 | 轻量版实现 | 是否一致 | 差异说明 |
|---|---|---|---|---|
| 请求方式 | POST | POST | 同 | 首次、挑战共用 |
| 请求地址 | Identity /connect/token | 同 | 同 | 无版本段 |
| Query 参数 | 无 | 无 | 同 | 敏感字段不在 URL |
| 请求头 | TS form | TS form | 同 | 无 Auth-Email |
| 认证方式 | 密码认证值，可有二次验证 | 同 | 同 | 无 Bearer |
| 数据载体 | x-www-form-urlencoded | 同 | 同 | UTF-8 |
| 数据字段 | 见下表 | 同一有效输入字段相同 | 部分 | A08、A16 的信任选择可能影响 provider 5 是否发送 |
| 序列化方式 | Object.keys + encodeURIComponent | URLSearchParams 只存值，再逐项 encodeURIComponent | 同 | 非 `URLSearchParams.toString()` |
| 成功返回码 | 仅 200 及模型通过 | 仅 200，按所需字段验证 | 部分 | 模型宽严见下 |
| 错误返回码 | 400 三种挑战，其余错误 | 同状态与模型优先级 | 同 | 无自托管特例 |
| 响应解析 | application/json 或 application/problem+json | 同 MIME，消费所需字段并验证 JWT 主体 | 部分 | 错误消息和账户冲突保护不同 |
| 重试机制 | 不自动重发，API 的 ErrorResponse 可再试，同类挑战保留，不同类挑战或客户端异常清理 | 同类保留手动重试。200 非 JSON 或 null 也允许重试。交叉挑战、断网或解析异常阻止复用 | 语义同 | 切换验证器重置记住选项。用户粘贴非空值自动提交 |
| 网络配置 | TS，挑战会话 5 分钟 | TS，首次挑战起计 5 分钟 | 部分 | 应用计时不取消 Fetch |
| 后续操作 | 解锁、保存账户、强制同步跳过主动刷新 | 正常登录同序，失败时可能保留旧快照 | 部分 | 重置、SSO、迁移裁剪 |

#### 最终表单及授权参数

下表按编码顺序列出。值先转字符串再按 UTF-8 百分号编码，空格 `%20`，字面加号 `%2B`，斜杠 `%2F`，等号 `%3D`，Duo 分隔符 `%7C`。`&` 连接字段。支持路径没有 null、undefined、空数组、重复键和 JSON 外壳。缺少可选项时连字段名一起省略。

| 字段 | 官方 | 轻量版 |
|---|---|---|
| scope | 固定 `api%20offline_access` | 同 |
| client_id | platformUtils 的 browser | browser |
| deviceType | 浏览器枚举值 | 字符串化数字，Firefox 3、Chrome 2、Edge 5、Opera 4、Vivaldi 19、Safari 20、DuckDuckGo 27 |
| deviceIdentifier | 安装级 App ID | 首次生成并持久化的设备 UUID |
| deviceName | `B/platform/services/platform-utils/browser-platform-utils.service.ts:25-62` 对应小写名 | browserDevice().name 小写 |
| devicePushToken、authRequest | 浏览器密码流程均无 | 无 |
| twoFactorToken | 仅有非空验证值且 provider 非 null 时出现 | 字段为空则整组不发。手动输入的两步验证码去外部空格，保留前导零 |
| twoFactorProvider | 0 验证器、1 邮件、2 Duo、3 YubiKey、5 Remember、6 组织 Duo、7 WebAuthn | 同数字字符串，`"0"` 为真值。无历史选择时默认优先 6、7、3、2、0、1，排除本端不可用项 |
| twoFactorRemember | 三项一起出现，记住时 1，其他 0，provider 5 强制 0 | 同。WebAuthn 的选择来自连接器 |
| grant_type | password | 同 |
| username | 密码凭证中的邮箱 | 保留大小写，去首尾空白，区别于规范化预登录 |
| password | 主密钥经 PBKDF2-SHA256 以主密码字节为盐、1 次，32 字节标准 Base64 | 同。见 `platform/crypto.js:32-54`，离线对照复用同一合成散列，未双跑真实派生 |
| newDeviceOtp | 有值时附加到缓存请求，可能同时带 provider 5 | 同，手输取控件原值，粘贴去两端空白。历史令牌已变即中止本次挑战 |
| Duo / WebAuthn 的 token 内容 | Duo 为 code 拼竖线和 state，WebAuthn 为连接器返回的断言字符串 | 同值载体，附加来源、状态及挑战检查。见导航节 |

#### 响应模型与业务状态

| 返回条件或字段 | 官方 | 轻量版 |
|---|---|---|
| 200 必需项 | `C/auth/models/response/identity-token.response.ts:51-113` 取字符串 access_token、token_type 及 Kdf 0/1。L:186-277 解码 JWT、按 sub 设用户与环境 | G:11-19,29-46,132-141 需非空 access 与字符串 token_type、Kdf 0/1、非空迭代（Argon2id 还须非空内存与并行度），对应 `libs/legacy-crypto/src/models/kdf-config.ts:22-24,81-89`。所有环境要求 JWT.sub 为非空字符串。`popup/accounts.js:100-111,160-163,178-186` 对照旧主体及锁内最新主体，不相同则不写入，不触发同步 |
| expires_in、refresh_token | 数字秒和字符串，类型错误忽略 | 同，秒换算绝对毫秒。T:56-63 先原名、翻转首字母、全小写、全大写，null 不再回退 |
| Key、PrivateKey、AccountKeys | P:142-144 与 L:246-267,285 起，缺顶层 Key 返回需迁移标记 | G:29-46 要求顶层 Key 和内层包装密钥，解密与密钥格式验证失败不保存。迁移流程裁剪，其余账户密钥经同步处理 |
| UserDecryptionOptions.MasterPasswordUnlock | L:207-219 → `A/common/models/domain/user-decryption-options.ts:173-212`。`C/key-management/master-password/models/response/master-password-unlock.response.ts:14-34` 读 Salt 字符串、Kdf 模型及 MasterKeyEncryptedUserKey 字符串。`libs/unlock/src/default-unlock.service.ts:100-109,288-293` 解锁时要求对应数据 | G:29-46,137-156 在存储前一次性要求完整内层模型，迭代等参数须为正整数。所有环境都不再接受 `MasterKeyWrappedUserKey` 单独替代标准字段，亦不再缺失整层时用预登录参数补全 |
| TwoFactorToken | L:259-264 按 JWT 邮箱保存服务器返回的非 null 值，L:338-359 再挑战清除。`C/auth/services/token.service.ts:922-947` 全局邮箱键 | G:138-155、`popup/login.js:153-164,199-202,225-231` 读取精确 JWT 邮箱，旧记录无邮箱时读原存储邮箱。还要求服务器和账户匹配且曾明确记住。挑战清除旧值，新设备挑战保留，临时轮换或撤销后不会把另一个令牌放入旧挑战 |
| ForcePasswordReset、MasterPasswordPolicy | P:173-242、L:269-276，登录后可进入改密 | G:134-136 阻止进入，提供 Web Vault 入口 |
| 400 首先 | API:194-199 精确 TwoFactorProviders2 非空，按映射取各方法元数据 | G:105-115 同，拒绝旧数组或替代键。`auth/login-verification.js:11-27` Duo 需受信 AuthUrl，WebAuthn 需 challenge 与 allowCredentials |
| 400 其次 | API:200-204 精确 ErrorModel.Message 等于 `new device verification required` | G:117-120 同，所有环境均不接受替代键、错误大小写、附加标点或空白 |
| 400 再次 | API:205-206 SsoOrganizationIdentifier，`A/angular/login/login.component.ts:437-482` 进入 SSO 路由 | G:122-124 同名字段判定，转到手动 Web Vault 操作 |
| 其他或缺字段 | ErrorResponse 或模型异常 | 本地错误或服务端文本。未自行重复提交密码 |
| 连续挑战 A23 | L:337-349、389-394 分开设置两类挑战。新设备页 152-154 虽可跳到 /2fa，`A/common/services/login-strategies/login-strategy.service.ts:209-233,242-292` 已清缓存，下一次提交在联网前失败。反向切换同理 | G:83-128、`popup/login.js:193-215` 当次显示会话过期，停用旧挑战和重发。设备码后若再次要求两步，清除旧记住令牌。`test/auth-protocol.mjs:201-217`、`test/audit/auth-strategy.mjs:110-176` 确认两种顺序均无第三次 token。官方跳页与 Lite 提示先后有别。真实服务器是否会串联两种挑战未验证 |

官方 `A/common/services/login-strategies/default-login-strategy-session-timeout.service.ts:14,52-62` 的会话计时与 Lite `popup/login.js:108-118,130,169,209-211` 均为五分钟。官方 `A/common/services/login-success-handler/default-login-success-handler.service.ts:19-26` 登录后全量同步，之后检查是否需要重建非对称密钥与迁移。`libs/key-management/src/user-asymmetric-key-regeneration/services/default-user-asymmetric-key-regeneration.service.ts:25-40`、`C/key-management/encrypted-migrator/default-encrypted-migrator.ts:61-100` 属于条件功能，Lite 未实现这类写入，没有把它们当作每次登录必发。Lite `popup/login.js:222-245` 登录后强制同步失败会尝试读缓存，提示同步错误。

### POST /connect/token（刷新）

- A17 为认证调用前，A18 为需拉取完整同步时，A19 为 TS 有返回体请求首个 401 引发重建时。官方 API:213-224,1110-1115,1306-1390,1466-1488,1595-1598,1658-1679，`C/platform/sync/default-sync.service.ts:209-224`，`C/auth/services/token.service.ts:171-215,1012-1030`，`C/auth/models/response/refresh-token.response.ts:9-31`。
- 轻量版 `vault/sync.js:104-124` → `auth/session.js:12-57,100-120` → `auth/account-state.js:49-119` → T:33-51 → G:11-19，JWT 用 `auth/token-claims.js:1-11` 解码。TS 双端传输状态、会话 Mock 和同步场景测试。三分支在当前用户、有效会话与同一并发上下文下语义一致。下表同时列出错误主体、跨上下文竞态和撤销的处理边界。

| 核对项目 | 官方实现 | 轻量版实现 | 是否一致 | 差异说明 |
|---|---|---|---|---|
| 请求方式 | POST | POST | 同 | 独立于密码 grant |
| 请求地址 | 当前用户 Identity /connect/token | 账户服务器 Identity /connect/token | 同 | 与匿名登录分开选环境 |
| Query 参数 | 无 | 无 | 同 | 无 |
| 请求头 | TS form | 同 | 同 | 无 Authorization 和设备 ID |
| 认证方式 | 刷新令牌 | 同 | 同 | 无凭据时停止，API key 未实现 |
| 数据载体 | x-www-form-urlencoded | 同 | 同 | 无 scope |
| 数据字段 | grant_type、client_id、refresh_token | 同 | 同 | 不附带设备和 scope |
| 序列化方式 | 逐字段 encodeURIComponent | 同 | 同 | 空格 %20 |
| 成功返回码 | 200 直接 json() | 同 | 同 | 即便 text/plain 也尝试 JSON |
| 错误返回码 | 400 + JSON invalid_grant 登出，其余拒绝 | 同条件，匹配原账户和令牌再移除 | 部分 | 非 JSON 普通错误折叠 |
| 响应解析 | RefreshTokenResponse，按新 JWT.sub 选择用户 | G:11-19，已有主体须一致 | 部分 | 身份不符拒绝，确保旧窗口不能覆盖新账户 |
| 重试机制 | API:1306-1316 每 userId 共享在途 Promise 与结果 | `auth/account-state.js:49-54,75-112` 同一存储上下文、账户、服务器、包装密钥和令牌共享成功与失败。不同上下文通过 Web Lock 串行并复查存储 | 部分 | 不同上下文若前次失败或结果未变化，后续仍可能再发 |
| 网络配置 | TS form | 同 | 同 | 无退避 |
| 后续操作 | 保存并继续原请求 | 校验相同账户和令牌，写入并继续 | 部分 | 锁定、移除、重新登录时可拒绝晚到结果 |

| 字段或条件 | 官方 | 轻量版 |
|---|---|---|
| grant_type | refresh_token | 同 |
| client_id | 原 JWT 的 client_id | 同，缺失按 API:1681–1686 的 encodeURIComponent(undefined) 生成字符串 undefined，不再按自托管环境填充 browser |
| refresh_token | 用户存储的非空字符串 | 同，未返回新值时沿用旧值。官方 token.service.ts:207-214 也只在新值为真时写入 |
| access_token、token_type、expires_in | 必需字符串、必需字符串、可选数值秒 | 同名和类型，见密码表。旧 JWT 有 sub 时拒绝账户变化 |
| 可用时间 | exp 转 UTC 秒差，Math.round 后小于 300 才刷新，无 exp 则 0 秒 | 同。`auth/session.js:44-56` 要求当前非空 JWT.sub，exp 缺失或非数字时刷新，不读取本地 expires 作为替代 |
| 401 | 仅 TS 有返回值且认证时重建一次，重建过程中重新判定刷新 | 同，重查存储。未接近过期可用同一令牌重试，SDK 和无返回值请求不走此逻辑 |
| 首登、手动与背景同步 | 首登跳过强制刷新。需刷新同步时无进行中 sync 才先刷新，再请求 /sync | 同一主路径。强制刷新后重新判断，若新的令牌仍临期则还会常规刷新一次。修订日期请求本身亦可先触发临期刷新，完整同步可再触发强制刷新 |
| 无刷新凭据 | API:1324-1332 可走 API key，均无则回调并抛错 | 无 API key 功能。三云及自托管均在需要刷新时直接报 sessionExpired，阻止发起业务请求。现有令牌尚未到刷新时限则照常发送，最终 401/403 是否清理取决于 TS/SDK 分支 |


### POST /two-factor/send-email-login

- A20 为首次进入邮件验证且本挑战尚未成功发送，A21 由点击重发触发。官方 `B/popup/app-routing.module.ts:724` → `A/angular/two-factor-auth/child-components/two-factor-auth-email/two-factor-auth-email.component.ts:76-100,121-166` → `C/auth/two-factor/request/two-factor-email-login.request.ts:5-10`、`C/auth/models/request/secret-verification.request.ts:3-7` → `C/auth/two-factor/services/default-two-factor.service.ts:300-301`、`default-two-factor-api.service.ts:110-111` → API.send。
- 轻量版 `popup/login.js:35-44,121-139,209-215` → G:101-115,21-24 → T:33-51。静态、公共请求层固定输入双端对照、Lite 挑战生成与 26 种状态及断网 Mock。两分支协议语义一致，未验证真实邮件投递。

| 核对项目 | 官方实现 | 轻量版实现 | 是否一致 | 差异说明 |
|---|---|---|---|---|
| 请求方式 | POST | POST | 同 | 自动和手动同一请求 |
| 请求地址 | API /two-factor/send-email-login | 同 | 同 | 无 Identity 前缀 |
| Query 参数 | 无 | 无 | 同 | 无 |
| 请求头 | TS 匿名，不主动设 Accept | 同 | 同 | 设备头保留 |
| 认证方式 | 哈希、设备，无 Bearer | 同 | 同 | 密码登录路径 |
| 数据载体 | JSON | JSON | 同 | UTF-8 |
| 数据字段 | 六个字符串 | 同 | 同 | 见下 |
| 序列化方式 | JSON.stringify | 同 | 语义同 | 属性顺序不作为错误 |
| 成功返回码 | 200、201、204 | 同 | 同 | 包括空体 |
| 错误返回码 | 其他失败 | 同 | 同 | 不自动重发 |
| 响应解析 | 成功忽略正文，失败生成错误 | 成功忽略正文，失败提示发信错误 | 语义同 | 失败信息粒度不同 |
| 重试机制 | 成功后记已发，手动可再发，emailPromise 防重 | 同，控件互斥 | 语义同 | 重开窗口的缓存寿命未作双端实测 |
| 网络配置 | TS | 同 | 同 | 见公共表 |
| 后续操作 | 等待用户提交 provider 1 | 同 | 同 | 失败不记已发 |

### POST /accounts/resend-new-device-otp

- A22 仅由新设备挑战后的重发操作触发。官方 `B/popup/app-routing.module.ts:216-219` → `A/angular/new-device-verification/new-device-verification.component.ts:111-135` → API.send。首次设备挑战不由该页主动调用此端点。
- 轻量版 `popup/login.js:39-44,93-94,128-139` → G:101-104,117-120,21-24 → T:33-51。静态、公共请求层固定输入对照、Lite 26 种状态与断网 Mock。协议语义一致。

| 核对项目 | 官方实现 | 轻量版实现 | 是否一致 | 差异说明 |
|---|---|---|---|---|
| 请求方式 | POST | POST | 同 | 手动 |
| 请求地址 | API /accounts/resend-new-device-otp | 同 | 同 | 非 Identity |
| Query 参数 | 无 | 无 | 同 | 无 |
| 请求头 | TS 匿名，无显式 Accept | 同 | 同 | 有设备头 |
| 认证方式 | 邮箱和哈希，无 Bearer | 同 | 同 | 无 OTP |
| 数据载体 | JSON | 同 | 同 | UTF-8 |
| 数据字段 | 两个字符串 | 同 | 同 | 见下 |
| 序列化方式 | JSON.stringify | 同 | 同 | 不补空字段 |
| 成功返回码 | 200、201、204 | 同 | 同 | 无内容也成功 |
| 错误返回码 | 其余失败 | 同 | 同 | 无重放 |
| 响应解析 | 成功忽略正文，失败记录错误 | 成功忽略正文，失败显示错误 | 语义同 | 失败信息粒度不同 |
| 重试机制 | 操作中禁用 | 表单互斥 | 语义同 | 手动可再发 |
| 网络配置 | TS | 同 | 同 | 见公共表 |
| 后续操作 | 等待提交 newDeviceOtp | 同，清输入框 | 语义同 | UI 差别 |

| JSON 字段 | A20/A21 两侧密码流程 | A22 两侧 |
|---|---|---|
| email | 登录时的邮箱字符串，保留大小写 | 同 |
| masterPasswordHash | 与密码表单相同标准 Base64，JSON 不百分号编码 | 同 |
| deviceIdentifier | 安装级 ID | 省略 |
| ssoEmail2FaSessionToken | 空字符串 | 省略 |
| authRequestAccessCode | 空字符串 | 省略 |
| authRequestId | 空字符串 | 省略 |
| otp | 未赋值，序列化省略 | 省略 |

### GET /accounts/profile（基线调用，已移除）

此处只判断**浏览器临时分享**。API:256-258 和 `R/bitwarden-api-api/src/apis/accounts_api.rs:282-284` 的方法定义不能证明浏览器走此路径。浏览器 `B/vault/popup/components/vault/view/view.component.html:27-32` 与 `B/vault/popup/components/vault/item-more-options/item-more-options.component.html:55` → `libs/tools/share/src/components/share-button/share-button.component.ts` 和 `libs/tools/share/src/components/share-link-menu-item/share-link-menu-item.directive.ts:59-78` → `libs/tools/share/src/services/share-link.service.ts:230-256` → `C/billing/services/account/billing-account-profile-state.service.ts:43-60,92-112`。`C/platform/sync/default-sync.service.ts:311-316,335-349` 写入同步资料。未发现由这条链引发的即时资料请求。

| 编号 | 业务场景 | 服务类型 | Method | 路径 | 官方实现位置 | 轻量版实现位置 | 一致性结论 | 验证方式 |
|---|---|---|---|---|---|---|---|---|
| AX1 | 列表资格 | API | GET | /accounts/profile | share-link.service.ts:230-256 | 旧 popup/item-share.js:44-64,89 | 轻量化扩展额外调用，已移除 | 静、铬 |
| AX2 | 打开分享 | API | GET | /accounts/profile | 同上 | 旧 popup/item-share.js:123 | 轻量化扩展额外调用，已移除 | 静、铬 |
| AX3 | 提交前 | API | GET | /accounts/profile | 同上 | 旧 popup/item-share.js:148-150 | 轻量化扩展额外调用，已移除 | 静、铬 |

| 核对项目 | 官方实现 | 轻量版实现 | 是否一致 | 差异说明 |
|---|---|---|---|---|
| 请求方式 | 此链不发 | 旧 GET | 否 | 下列旧行为均已移除 |
| 请求地址 | 无 | API /accounts/profile | 否 | 与 config 并发或复用旧检查 |
| Query 参数 | 无 | 无 | 不适用 | 无 |
| 请求头 | 无 | TS 认证 GET | 否 | 含 Accept |
| 认证方式 | 无 | Bearer | 否 | 增加失效判断机会 |
| 数据载体 | 无 | 空 | 不适用 | 无 |
| 数据字段 | 无 | 无 | 不适用 | 无 |
| 序列化方式 | 无 | 无 | 不适用 | 无 |
| 成功返回码 | 不适用 | 旧 TS 200/201，204 无值 | 否 | 无法确认时阻止 |
| 错误返回码 | 不适用 | 其他失败 | 否 | 可能阻断分享 |
| 响应解析 | 本地同步状态 | 旧 `vault/item-share.js:12-26` 读 Premium、PremiumFromOrganization 和 access.premium | 否 | 漏试用，旧 JWT 可否决 |
| 重试机制 | 不适用 | 旧 401 可重建一次 | 否 | 多余网络调用 |
| 网络配置 | 不适用 | TS | 否 | 旧 `platform/server-features.js:8-19` |
| 后续操作 | 使用个人、组织、有效试用资格 | 现 `vault/sync-snapshot.js:35-36`、`send/policy.js:5-25`、`vault/item-share.js:6-18`、`popup/item-share.js:43-75,100-140` 读取最新本地策略 | 语义同 | 缺策略拒绝，需先同步。未实现官方实时推送，订阅变化可滞后 |

## 导航、验证器和裁剪项

表内为导航行为，单列，不混入 API 数量。Web Vault 目标取用户环境。均为打开页面，无扩展自设 Bearer、请求体、Fetch 状态判断、错误解码、超时重试。页面 Cookie、重定向与缓存由浏览器处理，第三方页面内部再发的请求未跟踪。Lite `auth/login-verification.js:81-107,112-152` 的挑战超时关闭标签页，工具栏转到本地扩展页使用私有 Port，15 秒交接时限，URL 仅带随机交接标识。`auth/login-connector.js:1-17` 通过运行时消息转交结果。

| 编号 | 业务场景 | 服务类型 | Method | 路径 | 官方实现位置 | 轻量版实现位置 | 一致性结论 | 验证方式 |
|---|---|---|---|---|---|---|---|---|
| AN1 | WebAuthn 两步 | Web Vault | GET | /webauthn-fallback-connector.html | C/auth/webauthn-iframe.ts:24-47,67-73 | auth/login-verification.js:30-39,49-62,154-164 | 存在协议差异 | 静、策、铬 |
| AN2 | Duo 个人 | Web Vault | GET | /duo-redirect-connector.html | B/auth/services/extension-two-factor-auth-duo-component.service.ts:34-84 | auth/login-verification.js:11-17,41-46,63-70 | 存在协议差异 | 静、策、铬 |
| AN3 | Duo 组织 | Web Vault | GET | /duo-redirect-connector.html | 同 AN2 | 同 AN2 | 存在协议差异 | 静、策、铬 |
| AN4 | 恢复码 | Web Vault | GET | /#/recover-2fa | A/angular/two-factor-auth/two-factor-auth.component.ts:612-616 | popup/login.js:34,87-88 | 语义一致 | 静 |
| AN5 | 组织 SSO 指引 | Web Vault | GET | / | B/auth/popup/login/extension-login-component.service.ts:54-70 | popup/login.js:33,193-198 | 主动裁剪的功能 | 静 |
| AN6 | 强制改密指引 | Web Vault | GET | / | A/angular/new-device-verification/new-device-verification.component.ts:166-172 | 同 AN5 | 主动裁剪的功能 | 静 |

- AN1 由 `B/popup/services/services.module.ts:723-729` 注入 `B/auth/services/extension-two-factor-auth-webauthn-component.service.ts:16-18`，`A/angular/two-factor-auth/child-components/two-factor-auth-webauthn/two-factor-auth-webauthn.component.ts:81-114,147-160` 走新标签页。双方 `data` 取挑战 JSON 的 UTF-8 标准 Base64，再以 URLSearchParams 编码。`parent`、`btnText`、`btnAwaitingInteractionText` 先 encodeURIComponent 再加入，`v=1`。官方 `B/platform/services/i18n.service.ts:19-84`、`C/platform/services/i18n.service.ts:36-39`、`C/platform/services/translation.service.ts:91-116` 解析语言。Lite `auth/login-verification.js:38,81-82,154-164` 已对齐未设自定义语言时的完整语言、前两字符、英文回退顺序。自定义语言覆盖与按钮文案仍可能不同。Lite 还核对原始查询、标签、主框架、来源、断言类型及 challenge。
- AN2、AN3 从 `A/angular/two-factor-auth/child-components/two-factor-auth-duo/two-factor-auth-duo.component.ts:74-101` 进入。`duoFramelessUrl` 是服务端 AuthUrl，`handOffMessage` 为 title、message、isCountdown=false 的 JSON，各自 encodeURIComponent。浏览器官方验证已知来源，Lite 还限定 HTTPS、标准端口、两类 Duo 域名、授权路径和返回状态。Duo 地址作为参数传入连接器，不在扩展里直接 Fetch。
- AN4 浏览器请求不传井号后片段。AN4–AN6 Lite 仅点击后新开页面，rel=noreferrer。AN5、AN6 官方分别有独立 SSO 和改密流程，Lite 仅指向首页，无自动追加账号资料。
- 另有官方邮箱步骤 `A/angular/login/login.component.ts:595-598,758-766` → `C/auth/services/devices-api.service.implementation.ts:14-28` 的匿名 API GET `/devices/knowndevice`，无查询、正文或 Bearer，在 TS GET 上追加 X-Device-Identifier 与 X-Request-Email（UTF-8 Base64URL）。返回布尔，失败可继续。`login.component.html:120` 供“用其他设备登录”选项，Lite 主动裁剪，和新设备 OTP 是不同用途。


## 差异、修复及回归建议

优先级针对触发后的潜在影响，未在生产账户验证发生率。表内“旧”为修复前的源码行号。没有将自托管视为一种旧协议。界限保护按可能改变的请求或者业务结果记录。未发现可凭本专项证据定为 P0 的问题。

| 编号 / 级别 | 涉及分支及触发条件 | 官方行为和证据 | 轻量版行为、原因和影响 | 本次处理与回归 |
|---|---|---|---|---|
| AU01 P1 | A01、A05、A06，配置返回 201、204 或非预期 MIME | API:1492-1514，server-config.response.ts:15-31，201 可解析，204 默认 | 旧 auth/prelogin.js:28 只认 200 JSON，选错预登录路径可能派生失败 | 已修 K:33-51。测 201 SDK、204 TS、过期状态遇断网 |
| AU02 P1 | A06、A07，自定义盐带空格或大小写，内层包装字段冲突 | legacy-compat-key.service.ts:89-106 规范盐，master-password-unlock.response.ts:17-33 读标准字段 | 旧 auth/prelogin.js:49 原样使用，旧 G:85 优先兼容字段，可能认证或解锁失败 | 已修 auth/prelogin.js:11-23,41-47、G:29-46,137-154。测混合大小写盐与嵌套包装，旧缓存不直接改写 |
| AU03 P2 | A05、A06，扁平或异常数值 | password-prelogin.response.ts:13-20、Rust password_prelogin_response.rs:23-52 需要嵌套 | 旧 auth/prelogin.js:61-63 混用字段可能接受 SDK 拒绝的参数 | 已改 `auth/prelogin.js:37-63`、`platform/sdk.js:39-65`，所有环境要求嵌套。保留拒绝小数迭代和负数转无符号后的异常大值，避免危险派生。测重复别名、全大写、i32 越界和缺项 |
| AU04 P2 | A07–A16、A20–A22，大小写邮箱 | P:105-109、password-token.request.ts:18-29、login-strategy.service.ts:119-138 沿用输入 | 旧 G:25-28、popup/login.js:212 强制小写，username 与重发邮箱值不同 | 已修 G:51-65、popup/login.js:151-164,183-190。测大小写、加号及 Unicode 的最终字节 |
| AU05 P1 | A05–A19，错误 MIME 或 200 text/plain 刷新、响应大小写 | API:186-210,1365-1368,1492-1514,1658-1679 三种解析路径 | 旧 T:39-45 共享忽略大小写的正则，旧 G:10-15、auth/session.js:19 仅读精确小写，可能误拒刷新或误接收预登录 | 已拆分 T:42-63、G:11-19、auth/session.js:12-25。测四类 MIME、空体、Problem Details、大小写和 null 优先级 |
| AU06 P1 | A17–A19，过期边界、401 期间其他窗口刷新或账户变化 | token.service.ts:1012-1030 舍入，API:1471-1488 重建，1369-1387 按新 JWT 身份保存 | 旧 auth/session.js:15-24,51-53,70-73 比毫秒、复用旧会话，可能误刷或重复失效 | 已修 auth/session.js:12-57,114-120、auth/account-state.js:75-119。测 300 秒下 499/500/501 ms、跨窗口轮换、变更 sub 拒绝 |
| AU07 P2 | A02–A04，账户切换、跨窗口打开、配置慢或失败 | runtime.background.ts:515-518、default-config.service.ts:129-187,247-254,273-319 活动账户预热和回退 | 旧 F:8-19、popup/item-share.js:44-64 分离缓存并缺少预热，可能多发或阻塞 | 已改 `vault/sync.js:181-197`、`popup/vault-sync.js:29-39`、F:22-90。优先旧账户值，无记录才用同 URL 匿名值。测同服务器双账号、未激活不请求、密钥包装变化、慢响应、删除竞态 |
| AU08 P2 | AX1–3，分享资格、试用或旧 JWT | share-link.service.ts:230-256，billing-account-profile-state.service.ts:43-60,92-112 用同步资料 | 旧 vault/item-share.js:12-26、popup/item-share.js:54-57,148-150 额外 GET 和旧声明否决，可能多发并误拒 | 已移除，改 send/policy.js:5-25、popup/item-share.js:43-75,100-140。测 0 次 profile、组织、试用到期和旧 JWT |
| AU09 P2 | A07–A16，非标准响应、旧挑战或缺少内层参数 | API:193-210、identity-token.response.ts:51-113、master-password-unlock.response.ts:14-34、L:186-267 要求标准字段 | 上轮自托管可误认旧挑战或采用备用包装字段，导致后续误提交或解锁失败 | 已改 G:29-46,105-141。各环境不再特判，400 逐字段精确匹配，200 不拼接残缺参数。`test/auth-protocol.mjs:218-234` 及 `test/audit/auth-strategy.mjs:197-219` 覆盖三云、自托管、错误文案及模型。继续拒绝异常 KDF，身份保护见 AU18 |
| AU10 P2 | A08、A16，多环境、令牌撤销、轮换或未请求的记住令牌 | token.service.ts:922-947、L:259-264 按 JWT 邮箱读写 | `popup/login.js:153-164,199-202,225-231`、G:89-99,138-155 额外按服务器隔离并要求用户选择，已撤销或轮换的记住令牌不在旧挑战继续使用，可能需要重新验证 | 保留隔离，避免跨服务器转交凭据。回归相同邮箱异域、重新挑战、设备 OTP 与 provider 5 并存及令牌撤销 |
| AU11 P2 | A17–A19，缺少刷新凭据、令牌不完整或并发失败 | API:1306-1333,1350-1357 按用户共享，依据 JWT.client_id | `auth/session.js:12-57` 统一按 exp 判定，缺 refresh 且需刷新时阻止业务请求。`auth/account-state.js:49-119` 同存储上下文共享在途结果 | 已取消自托管 client_id、expires 回退，保留跨窗口写保护。不同窗口先后失败时可能再次刷新，建议追加跨窗口故障注入。`test/audit/session.mjs:39-72,111-151` 测四类环境、临期边界、并发、401 和用户变化 |
| AU12 P2 | A23，设备 OTP 与两步挑战串联 | login-strategy.service.ts:209-233,242-292 只保留同类挑战，缓存清理后无法再发 | 修复前可多一次请求。现 G:83-128、`popup/login.js:193-215` 在交叉挑战时阻止继续和重发 | 已修。测 `test/auth-protocol.mjs:201-217`、`test/audit/auth-strategy.mjs:110-176` 两种顺序、断网、JSON 失败、超时和普通错码 |
| AU13 P2 | AN1–3，浏览器语言不同、定制 Duo 域、来源或状态不符 | webauthn-iframe.ts:24-47、extension-two-factor-auth-duo-component.service.ts:34-84 用翻译语言和已知来源 | auth/login-verification.js:11-27,30-70,81-82,154-164 已对齐默认语言，按钮文案、用户自选语言及来源校验仍可能不同，部分方法可能不可用 | 保留校验。测虚拟认证器、错误 tab、host、state、challenge，受信自定义域另行评估 |
| AU14 P3 | A01–A06，预取时刻及缓存过期 | login.component.ts:628-646,830-835、default-config.service.ts:150-158,247-254,283-318 邮箱步骤预取，失败保留旧值或全局回退 | 原在提交密码时才读取且匿名按设备分组，可能延后或多发 | 已改 `popup/login.js:54-69,97-104,183-190`、`auth/prelogin.js:25-39`、K:16-51。Enter 进入密码步骤预取，直接提交走一次调用。测试切换服务、跨设备同域、1h 边界及 800 ms 慢响应 |
| AU15 INFO | A20–A22，发信错误及控件防重 | two-factor-auth-email.component.ts:121-166、new-device-verification.component.ts:111-135 捕获错误 | G:21-24、popup/login.js:121-139 抛本地错误并显示，失败不标记成功 | 保留。测 429、坏 JSON、断网后手动重发，无定时重试 |
| AU16 P2 | A09–A14，用户切换提供者 | `A/angular/two-factor-auth/two-factor-auth.component.ts:356-378` 清除验证值和记住选项 | 原选择被带入新提供者，可能多发 `twoFactorRemember=1`。`popup/login.js:72-80,143-149` 现在同时重置 | 已修，回归 `test/locales-browser/verification.mjs:44-54` 检查切换后未选中 |
| AU17 P3 | A09、A10、A15，用户粘贴验证码 | `A/angular/new-device-verification/new-device-verification.component.ts:141-150,190-198`、`two-factor-auth-email.component.ts:111-119`、`two-factor-auth-authenticator.component.ts:50-57` 去空白并提交 | 原需点击或回车，可能少一次 token。`popup/login.js:17-26,143-149` 已对齐用户粘贴非空值，不限六位或纯数字，手输仍保留设备码原值 | `test/popup/authentication.mjs:35-48` 以模拟事件验证提交计数、空值和首尾空白，不对真实剪贴板作读写。程序伪造事件不触发表单 |
| AU18 P1 | A07，登录响应与已有主体不符，所有验证成功路径共用 | `C/auth/services/token.service.ts:171-196,979-993,1048-1060`、`C/auth/jwt/decode-jwt-token-to-json.utility.ts:3-31` 要求非空字符串 sub，L:186-207 依据 sub 添加账户 | Lite 按服务器与邮箱更新账户，若主体不同可能覆盖其他用户。G:137-141、`auth/token-claims.js:3-11`、`popup/accounts.js:100-111,160-163,178-186` 在保存前及锁内核对身份，拒绝时清空临时密钥，不写账户、不发同步 | 继续阻断主体冲突。`test/popup/authentication.mjs:90-139` 覆盖三云及自托管主体缺失、类型错误、变化、等待期间被更换和相同用户更新。此检查不代表签名验证 |
| AU19 P2 | A04，导入混合算法 SSH 私钥 | `libs/vault/src/services/default-ssh-import-prompt.service.ts:22-28,93-108` 按解析出的算法检查 `post-quantum-ssh-keys` | 旧 `popup/ssh-import.js:60` 只检查 ECDSA。接入锁定版解析器后，新算法可少一次配置读取并跳过开关 | 已改 `popup/ssh-import.js:58-65`、`popup/typed-editor.js:114-115`、K:7-14。`test/test-typed-items-browser.mjs:266-291` 测两种混合算法与普通 ECDSA 互斥开关及请求次数 |

## 验证范围与结论

- `test/test.mjs:5` → `test/session.mjs:62` 引入 `test/auth-protocol.mjs`。`node test/session.mjs` 与 `node test/test.mjs` 均通过。专项 24-61 行测匿名顺序、头、编码及记住令牌与设备组合，62-94 行测两类发信各 26 个状态及一次断网，95-133 行测 MIME、别名与 KDF，134-199 行测活动账户、缓存和降级，201-234 行测交叉挑战及三云和自托管异常响应，235-263 行测缓存恰满一小时、超出一毫秒、跨服务隔离及令牌变更。`test/audit/session.mjs:30-151` 补充时间、身份、并发和同步顺序。
- `node test/audit/auth-strategy.mjs <clients>` 通过。用本地 TypeScript 与 RxJS 执行官方 `DefaultPasswordPreloginService`、`PasswordLoginStrategy`、`LoginStrategyService`、`ApiService.postIdentityToken` 的相关实际方法，存储、身份输入和网络为隔离替身。8 组预登录对照含一个预期差异，TS 模型允许小数迭代，Lite 拒绝。13 组策略序列比较首次及再次表单、能否继续、请求次数。额外覆盖 `200 text/plain`、`200` 正文为 JSON null、无 JSON 头的 204 及 `200 {}`。前三类为可继续的 HTTP 错误，最后一类为清除会话的模型异常。9 组 Identity 模型用例覆盖完整和缺损 KDF、包装密钥、盐。官方侧执行 `ApiService.postIdentityToken` 至 `UserDecryptionOptions.fromIdentityTokenResponse`，未接入真实 JWT 和解锁服务。3 组连接器 URL 使用相同合成译文、父页、语言和参数，生成结果相同。第 224–231 行通过官方浏览器语言服务验证 62 种已支持语言与 7 种边界输入的 locale。未把相同译文输入的结果当作不同宿主语言环境下一致。
- `node test/audit/auth.mjs <sdk-package> simd` 和 `mvp` 分别通过 13 组双端模型用例，其中一组预期差异为异常负数。`test/audit/auth.mjs:16-53,69-85` 对照锁定包和扩展运行时的真实 WASM。测试 MVP 时只让能力探针报告不支持 SIMD，再核对编译输入哈希、URL、方法、请求头、Fetch 设置、序列化字节与解码结果。未用异常参数派生。`node test/test-login-verification-browser.mjs` 在临时 Chromium 使用拦截响应与虚拟认证器，验证 Enter 预取后的单次 WASM 请求、YubiKey、个人及组织 Duo、WebAuthn 和改密指引。`node test/test-locales-browser.mjs`、`node test/test-item-share-browser.mjs`、`node test/test-typed-items-browser.mjs` 均通过。未验证真实硬件、外部身份服务、浏览器实际 Cookie 或真实服务器连续挑战。
- `test/audit/reference.mjs:140-209` 用锁定 SDK 和 TS 公共服务对照请求。SDK 预登录对侧为 Lite post 加必要字段判断，TS 预登录、配置及发信对照固定输入，密码表单九种路径比较真实模型最终请求、统一返回合成 400。官方端未完整运行 Angular 登录及真实密钥迁移。总运行结果见主报告。
- 5 个请求模板的正常数据路径已对齐。A23 的额外调用及旧分享资料请求已移除。A01–A04 按活动账户读取并回退，A17–A19 使用统一刷新条件。A05–A08、A11、A13、A14、A16 仍有异常 KDF、主体、记住令牌和连接器来源保护，不建议撤销这些检查。原有自托管扁平预登录、旧挑战、包装字段别名、非 JWT 和刷新回退已移除，依赖它们的旧服务可能无法登录或续期。未确认正常密码登录缺少必发请求。SSO、改密、无密码登录、密钥迁移和订阅推送单独记录。本专项仅用合成数据，实站结果见总报告。
