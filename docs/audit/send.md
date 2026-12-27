# Send 所有者端及外部文件上传审计

本节对照轻量版 `90433cad63deb0c13257da053c2c1fbe3b3dc84d`（0.2.7）、官方 `f929ca141895977d6a8eb55a95faa94326cea754`（2026.12.0）和锁定的 `@bitwarden/sdk-internal@0.2.0-main.1389`，其 VERSION 为 `e5d44db24d3a9f49ada86a60b374036a38903b76`。原安装 main.1303 未作为依据。表中轻量版行号指本次修改后的文件，问题表的“原”指上述轻量版提交。复核重新检查浏览器、公共服务和锁定 SDK 实现。历史报告只用于匹配原编号。

**9 种实际 HTTP 模板，47 个业务/执行分支。** 结论按修复后分类。同一分支的各状态码在下面矩阵逐个核对，未把状态码排列组合重复计数。语义一致表示在表中列明的条件下没有观察到实质差异，对异常响应、取消及额外选项另分支判定。未获得各浏览器全部最终网络报文，因此没有将任一分支宣称为完全一致。

| 完全一致 | 协议语义一致，但存在无实质影响的实现差异 | 存在协议差异 | 轻量化扩展额外调用 | 相同业务流程中缺少必要调用 | 主动裁剪的功能 | 仅用于 Vaultwarden 兼容的差异 | 缺少证据，无法确认 |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | 43 | 2 | 0 | 0 | 2 | 0 | 0 |

本轮保留 S01–S47 全部编号。S05、S32 对应的额外请求已删除，这两行记作双方均不发请求。S31 的取消次序、S33–S39 的状态更新与读取、S43–S45 的日期输入已按浏览器执行流程修复。S26、S27、S30、S42 仍按上轮已验证的流程复测。S46 与 S47 仅在异常地址下保留限制，详见 SEND-08 和 SEND-10。S40、S41 仍属裁剪。

## 证据索引与实际调用链

下文表格使用以下文件缩写，行号可直接定位。官方 TS 路径相对 `clients/`，轻量版路径相对 `bw-lite-pro/`。[锁定 SDK Rust 根目录](https://github.com/bitwarden/sdk-internal/tree/e5d44db24d3a9f49ada86a60b374036a38903b76/crates) 下的路径以 `crates/` 开始。WASM 行号取 npm 包根目录的 `bitwarden_wasm_internal_bg.js`。

| 代号 | 入口和链路 |
|---|---|
| B | `apps/browser/config/base.json:4` 启用 SDK。浏览器路由 `apps/browser/src/popup/app-routing.module.ts:451-470,878-879`，下接 `apps/browser/src/tools/popup/send-v2/add-edit/send-add-edit.component.html:20-30,49`、`libs/tools/send/send-ui/src/send-form/components/send-form.component.ts:185-190`、`libs/tools/send/send-ui/src/send-form/send-form.module.ts:15-16`、`libs/tools/send/send-ui/src/send-form/services/default-send-form.service.ts:77-157,209-239`。新建、编辑走 `saveView`。|
| C | `apps/browser/src/tools/popup/send-v2/add-edit/send-add-edit.component.ts:298-333,394-423` 仅给受策略停用且允许复制的文本展示复制入口，新副本 `mode=add`。同文件 196 用户删除。|
| T | `apps/browser/src/tools/popup/send-v2/send-v2.component.html:22` → `libs/tools/send/send-ui/src/send-table-v2/send-table-v2.component.ts:274-324` 从列表解除认证和删除。|
| I | `apps/browser/src/tools/popup/share/share-item.component.ts:53-56` → `libs/tools/share/src/components/share-item-form/share-item-form.component.ts:295-297,329-333` → `libs/tools/share/src/services/share-link.service.ts:100-170,175-193,220-225,228-306`。资格由 `PM34203TemporaryItemSharing`、Premium、策略、访问权和来源状态共同决定。提交前去掉附件、通行密钥、口令历史、原项目密钥和再次验证要求。|
| A | `libs/common/src/tools/send/services/send-api.service.ts`。Angular 具体服务及抽象映射见 `libs/angular/src/services/jslib-services.module.ts:1046-1060`。A:114-128 选择 SDK 的创建、编辑、文件两步流程。A:130-169 删除和解除，A:213-239 选择 create/edit，A:246-257 写后刷新降级，A:263-357 文件、取消与回滚，A:361-365 用 TS API 回读，A:368-493 构建 WASM 参数。|
| W | JS 胶水 5196-5199、7199、7220、7278、7288、7318、7365、7379、7388、7432 → `crates/bitwarden-wasm-internal/src/client.rs:169-170` → `crates/bitwarden-send/src/` 下同名 `.rs` 文件，下文省略该目录。最终由 WASM 的 Fetch 绑定 11072-11077 送出。|
| G | `crates/bitwarden-api-api/src/apis/sends_api.rs`。请求模型、响应模型在同目录上级的 `models/`。直接上传由 `create_file_send.rs:227-259` 自行组 multipart，G:158-178 的空表单生成函数未被该链调用。Azure PUT 同样由 SDK 自建。|
| J / E | SDK JSON 返回或忽略成功响应体两类处理器，分别是 `crates/bitwarden-api-base/src/request.rs:19-50,54-70`，MIME 见 `crates/bitwarden-api-base/src/util.rs:33-43`。认证的 `AuthRequired::Bearer` 在 G 或直接上传的构建器上指定。|
| R | TS 回读走 `libs/common/src/services/api.service.ts:1118-1140,1450-1515,1550-1649`、`libs/common/src/models/response/base.response.ts:10-43`、`libs/common/src/tools/send/models/response/send.response.ts:30-65`、`libs/common/src/tools/send/models/data/send.data.ts:31-69`、`libs/common/src/tools/send/models/api/send-item.api.ts:13-18`、`libs/common/src/tools/send/models/api/send-item-metadata.api.ts:18-26`。|
| L | `popup/send.js:14-23,37-58,76-118` → `send/operations.js`（O）→ `auth/session.js:27-149` → `platform/transport.js:7-31`。直传、续签和删除经 `auth/session.js:61-84` 的 sdkOperation → `platform/sdk.js:14-56` 加载扩展内置的 1389 浏览器 WASM。外部 Azure PUT 仍由 `send/upload.js`（U）调 sdkFetch，设备标识和受信目标单独处理。P 为 `send/payload.js`，M 为 `send/model.js`，D 为 `send/response.js`，F 为 `send/form.js`，I-Lite 为 `popup/item-share.js`。|
| 验证 | 静为双方源码，W测为锁定浏览器 WASM 和 Lite 的合成对照，L测为 Lite 本地离线用例。T测再执行官方 SendApiService、ApiService、SendResponse、SendData、SendService 与 SDK，对比完整 GET 和后续操作。账户、平台、存储和 Fetch 均为合成依赖。|

## 全部分支清单

“语义”对应第二类，“差异”对应第三类，“裁剪”对应第六类。S05、S32 为核对旧编号保留潜在方法与路径，其调用次数均已归零。API 为已登录所有者场景，外部存储仅用 SAS 授权。

| 编号 | 业务场景 | 服务类型 | Method | 路径 | 官方实现位置 | 轻量版实现位置 | 一致性结论 | 验证方式 |
|---|---|---|---|---|---|---|---|---|
| S01 | 文本，无访问验证 | API | POST | `/sends` | B → A:227 → create.rs:126-143 → G:134 | L → O:93-106 → P:40-50 | 语义 | 静、W测、T测 |
| S02 | 文本，新密码 | API | POST | `/sends` | A:478-490 → send.rs:270-278 | P:47、M:25-27 | 语义 | 静、W测、L测 |
| S03 | 文本，邮箱验证 | API | POST | `/sends` | A:478-490 → send.rs:278-284 | P:33-35,48 | 语义 | 静、W测、L测 |
| S04 | 按策略重建停用副本 | API | POST | `/sends` | C → B → A:227 | F:25-33,134-136 → O:12-18 | 语义 | 静、L测 |
| S05 | 未停用文本另建独立链接，双方均无此请求 | API | POST | `/sends` | C:298-333 | F:134-136、L:93-104、O:12-18 | 语义 | 静、L测 |
| S06 | 项目快照，一次访问 | API | POST | `/sends` | I:106-161 → A:443-464 | I-Lite:129-150 → P:51-62 | 语义 | 静、W测、T测 |
| S07 | 项目快照，不限次数 | API | POST | `/sends` | I:106-161 → A:443-464 | I-Lite:129-150 → P:51-62 | 语义 | 静 |
| S08 | 文件预留，无验证 | API | POST | `/sends/file/v2` | B → A:297 → create_file_send.rs:132-189 → G:146 | O:101、P:67-72 | 语义 | 静、W测、L测、T测 |
| S09 | 文件预留，密码 | API | POST | `/sends/file/v2` | A:297,478-490 → create.rs:91-116 | P:47,67-72 | 语义 | 静 |
| S10 | 文件预留，邮箱 | API | POST | `/sends/file/v2` | A:297,478-490 → create.rs:91-116 | P:48,67-72 | 语义 | 静 |
| S11 | Direct 直传 | API | POST | `/sends/{id}/file/{fileId}` | A:317 → create_file_send.rs:214-259 | O:110 → U:37-53 | 语义 | 静、W测、L测、T测 |
| S12 | 首次 SAS 上传，有 sv | 存储 | PUT | `{url}` | create_file_send.rs:264-314 | U:5-27 | 语义 | 静、W测、L测 |
| S13 | 首次 SAS 上传，无 sv | 存储 | PUT | `{url}` | create_file_send.rs:302-308 | U:14-22 | 语义 | 静、W测 |
| S14 | 首次 PUT 返回 4xx/5xx 续签 | API | GET | `/sends/{id}/file/{fileId}` | create_file_send.rs:271-278,320-333 → G:224 | U:22-34,41-46,55 | 语义 | 静、W测、L测 |
| S15 | 首次 PUT 断网续签 | API | GET | `/sends/{id}/file/{fileId}` | create_file_send.rs:271-278,320-333 | U:25-34,41-46,55 | 语义 | 静、W测 |
| S16 | 续签后上传相同字节 | 存储 | PUT | `{renewedUrl}` | create_file_send.rs:276-277 | U:5-34 | 语义 | 静、W测、L测 |
| S17 | 文本编辑，无验证 | API | PUT | `/sends/{id}` | A:229,407-415 → edit.rs:183-229 → G:180 | O:133-145 → P:40-50 | 语义 | 静、T测 |
| S18 | 文本编辑，新增密码 | API | PUT | `/sends/{id}` | A:407-415 → edit.rs:141-147 | P:30-32,47 | 语义 | 静 |
| S19 | 文本编辑，保留密码 | API | PUT | `/sends/{id}` | A:407-415 → edit.rs:146 | P:30-32,47 | 语义 | 静、W测、L测 |
| S20 | 文本编辑，指定邮箱 | API | PUT | `/sends/{id}` | A:407-415 → edit.rs:141-147 | P:33-35,48 | 语义 | 静、W测、L测 |
| S21 | 文件编辑，无验证 | API | PUT | `/sends/{id}` | A:430-442 → edit.rs:149-173 | O:133-145 → P:63-66 | 语义 | 静、L测、T测 |
| S22 | 文件编辑，新增密码 | API | PUT | `/sends/{id}` | A:407-415,430-442 | P:47,63-66 | 语义 | 静 |
| S23 | 文件编辑，保留密码 | API | PUT | `/sends/{id}` | A:407-415,430-442 | P:30-32,47,63-66 | 语义 | 静 |
| S24 | 文件编辑，指定邮箱 | API | PUT | `/sends/{id}` | A:407-415,430-442 | P:48,63-66 | 语义 | 静 |
| S25 | 项目快照编辑，邮箱 | API | PUT | `/sends/{id}` | A:443-464 → send.rs:601-611 | P:51-62 | 语义 | 静、W测、L测、T测 |
| S26 | 解除密码 | API | PUT | `/sends/{id}/remove-password` | T → A:151-169 → remove_password.rs:25-40 → G:207 | O:147-155 | 语义 | 静、W测、T测 |
| S27 | 解除邮箱验证 | API | PUT | `/sends/{id}/remove-password` | T → A:151-169 → G:207 | O:147-155 | 语义 | 静、W测、L测、T测 |
| S28 | 用户删除 | API | DELETE | `/sends/{id}` | C:196 或 T:324 → A:130-148 → delete.rs:27-42 → G:104 | L:114-117 → O:157-164 | 语义 | 静、W测、L测 |
| S29 | 撤销项目链接 | API | DELETE | `/sends/{id}` | I:220-225 → A:130-148 | I-Lite:161-174 → O:157-164 | 语义 | 静、L测 |
| S30 | 上传失败清理 | API | DELETE | `/sends/{id}` | A:325-328,352-357 | O:106-122 | 语义 | 静、L测、T测 |
| S31 | 取消或锁定清理 | API | DELETE | `/sends/{id}` | A:271-273,330-334 | L:93-104 → U:37-56 → O:106-122 | 语义 | 静、L测、T测 |
| S32 | 仅因保护或快照不符清理，双方均不发送 | API | DELETE | `/sends/{id}` | A:114-128,246-257 | O:51-65,106-130 | 语义 | 静、L测 |
| S33 | 文本创建后回读，含复制 | API | GET | `/sends/{id}` | A:127,246-257,361-365 → R | O:22-65,124-130 | 语义 | 静、L测、T测 |
| S34 | 文件成功上传后回读 | API | GET | `/sends/{id}` | A:127,336,361-365 → R | O:22-65,106-125 | 语义 | 静、L测、T测 |
| S35 | 项目链接生成后回读 | API | GET | `/sends/{id}` | I:160-170 → A:246-257 | O:22-65,124-130 | 语义 | 静、L测、T测 |
| S36 | 文本编辑后回读 | API | GET | `/sends/{id}` | A:125-127,246-257 → R | O:22-65,140-144 | 语义 | 静、L测、T测 |
| S37 | 文件编辑后回读 | API | GET | `/sends/{id}` | 同 S36 | O:22-65,140-144 | 语义 | 静、L测、T测 |
| S38 | 快照编辑后回读 | API | GET | `/sends/{id}` | 同 S36 | O:22-65,140-144 | 语义 | 静、L测、T测 |
| S39 | 解除验证后强制回读 | API | GET | `/sends/{id}` | A:168,361-365 → R | O:22-50,151-155 | 语义 | 静、L测、T测 |
| S40 | 创建推送，本地无记录 | API | GET | `/sends/{id}` | 下文通知链 → fetch.rs:22-33 → G:115 | 无推送订阅 | 裁剪 | 静 |
| S41 | 更新推送，本地较旧 | API | GET | `/sends/{id}` | 同 S40 | 无推送订阅 | 裁剪 | 静 |
| S42 | 前台删除失败，后台同步检查独立队列，未发第二次 DELETE | API | DELETE | `/sends/{id}` | delete.rs:63-99 与下文跨实例分析 | O:157-164 无跨实例重发 | 语义 | 静、W测、T测 |
| S43 | 文本仅选择删除时间，过期时间随之确定 | API | POST | `/sends` | 下文表单日期链 | F:42-58,84-92,103-107 | 语义 | 静、L测 |
| S44 | 文件仅选择删除时间，过期时间随之确定 | API | POST | `/sends/file/v2` | 同 S43 | F:42-58,84-92,103-107 | 语义 | 静、L测 |
| S45 | 编辑时过期时间跟随删除时间 | API | PUT | `/sends/{id}` | 同 S43 | F:13-16,42-58,84-92 | 语义 | 静、L测 |
| S46 | 存储 URL 为非 HTTPS 或有用户信息 | 存储 | PUT | `{url}` | create_file_send.rs:271-308 | U:5-12,25-34 | 差异 | 静、W测、L测 |
| S47 | 文件 ID 为点段或空串，直传被拦截 | API | POST | `/sends/{id}/file/{fileId}` | create_file_send.rs:236-245 | U:37-48 | 差异 | 静、W测、L测 |

### 非请求动作及旁路

- 普通列表和详情取本地状态。官方 `apps/browser/src/tools/popup/send-v2/send-v2.component.ts:48,83-86`、`libs/tools/send/send-ui/src/send-form/services/default-send-form-config.service.ts:50`、`libs/common/src/tools/send/services/send.service.ts:38-49,159-222`。Lite 的 L:47-53,76-85、M:85-91,109-133 列表刷新只读当前缓存，缺失时提示到主视图同步。完整同步选择活动账户。同步已经包含 `sends`，双方普通打开不另调 `GET /sends`。S40、S41 另列。
- 项目分享前的配置与资格判定计入认证模块。原 `popup/item-share.js:54-56,147-150` 额外请求 profile，当前 I-Lite:43-72,125-150、`platform/server-features.js:12-43,48-75` 用同步后的配置缓存、对应账号的 Premium 状态。对照 I:228-306。不同策略下的禁用入口会直接阻止请求。未使用真实商业账号。
- 链接生成取 `apps/browser/src/tools/popup/send-v2/send-created/send-created.component.ts:115`、`libs/common/src/platform/services/default-environment.service.ts:86-131,441-459` 对照 M:94-103。US 为 `https://send.bitwarden.com/#`，EU、Gov 和常规自托管为 Web Vault 加 `/#/send/`，拼接 accessId、斜杠和 16 字节随机种子的无填充 Base64URL。仅复制链接，片段不进 HTTP。官方支持单独配置 Send URL，Lite 的单基址模式无该配置。原管理页导航已移除，见 N02。
- A:78-86,503-599 保留了预加密文件的 TS save 入口，B 的表单调用 saveView。A:171-211 有接收、下载 API，未查到 `apps/browser` 通过上述入口调用。生成代码 G:97-102,126-132,158-178,196-205 含 Azure 校验、全量列表、空 multipart、remove-auth，均无当前浏览器 Send 所有者链据此发送的证据。Lite 测试目录的接收和下载行为不计运行时。
- 通知入口 `apps/browser/src/background/main.background.ts:1557,2025` → `libs/common/src/platform/server-notifications/internal/default-server-notifications.service.ts:182-200,264-272` 过滤自身设备和其他账号 → `libs/common/src/platform/sync/core-sync.service.ts:225-277`。创建通知本地缺失、更新通知本地时间更旧时分别触发 S40、S41，删除通知只更新本地。Lite 没有这套实时推送，按范围裁剪处理。

## 请求目标、请求头与网络配置

正式云 API 由 `libs/common/src/platform/services/default-environment.service.ts:86-131,477-490` 和 `platform/environment.js:17-41` 的 urls 决定，US、EU、Gov 分别为 `https://api.bitwarden.com`、`https://api.bitwarden.eu`、`https://api.bitwarden-gov.com`。普通自建使用规范化基址及可选端口、前缀再加 `/api`。以下所有 API 模板均无尾斜杠和 query，无其他 API 版本参数。只有预留显式含 `/v2`。Lite 远程仅允许 HTTPS，回环允许 HTTP。SDK 以服务配置的 apiUrl 为准。自定义 API、身份和 Send 域的独立覆盖能力详见主报告。

SDK 头来源为 `libs/common/src/platform/services/sdk/default-sdk.service.ts:232-236,351-358`、`crates/bitwarden-core/src/client/builder.rs:141-150,249-299`。TS 和 Lite 见 R 和 L。表中 J、E 指 API 请求，Azure 的 E 特意分列。只有显式应用头能由静态配置和 Node Mock 直接证明。

| 请求头或配置 | 官方 SDK J/E | 官方 TS 回读 R | 官方 Azure PUT | Lite 及验证 |
|---|---|---|---|---|
| Authorization | Bearer 加当前用户 access token | 同，401 时可重建 | 未加，授权在 URL | 同。W测检查 API 与存储头，Lite 不把账号 Bearer 交给存储服务 |
| Content-Type | JSON 为 application/json，无 charset。无体不加。直传由 Fetch 生成 multipart/form-data 和 boundary | 无体不加 | application/octet-stream | 同。直传 data 子项 MIME 为 application/octet-stream，filename 取响应中加密名 |
| Accept | 应用未设 | application/json | 应用未设 | 同，浏览器默认值另计 |
| Device-Type | 对应 SDK 浏览器枚举十进制 | 由 TS 设备检测 | 同 SDK | W测 ChromeExtension 2，其他浏览器见主报告，未逐浏览器抓 Send |
| Device-Identifier | appId，有值时 | 已登录请求不加 | 同 SDK | Lite 取账号会话 getDeviceId → 本地 deviceId。跨域存储可获知设备标识 |
| Bitwarden-Client-Name | 常规扩展 browser | browser | 同 SDK | SDK 显式由枚举派生，DuckDuckGo 回退类型省略该头，见 `platform/transport.js:19-30` |
| Bitwarden-Client-Version | 传入的客户端版本 | 平台取值 | 同 SDK | Lite 的 protocolVersion 独立于 manifest。W测输入同一协议版本，只比较透传，版本身份取舍见主报告 |
| Bitwarden-Package-Type | 构造未传，省略 | 平台给出的包类型 | 省略 | Lite 仅 TS 风格请求设置。浏览器品牌细节见主报告 |
| User-Agent | 由 SDK 的 HostPlatformInfo 设置 | 有 customUserAgent 才主动加 | 同 SDK | Lite 的 sdkFetch 透传 navigator.userAgent，浏览器可能重写 |
| Is-Prerelease | 无 | 预发行条件下为 1 | 无 | Lite 未实现 TS 预发行分支 |
| Auth-Email | 无 | 无 | 无 | 同 |
| Cache-Control、Pragma | 不显式设置 | GET 用 no-store、no-cache | 不显式设置 | 同 |
| x-ms-blob-type | 无 | 无 | BlockBlob | 同 |
| x-ms-version | 无 | 无 | 首个小写 sv 值，解码后写入，缺少时不设 | U:14-22 同，W测覆盖有和无 sv |
| x-ms-date、Content-Length、Cookie、Origin、Referer | 未手写 | 未手写 | 未手写 | 由浏览器和环境决定。无 Authorization 不保证无 Cookie，见 `test/audit/loopback.mjs:34-58` 临时扩展测试 |
| credentials、cache | Fetch 默认 same-origin、default | include、no-store | 同 SDK | W测实际 Request 属性与 SDK 一致。主报告回环中观察到默认配置也可能带站点 Cookie，未在真实 Azure 验证 |
| mode、redirect、referrer、referrerPolicy | 默认 cors、follow、about:client、空策略 | 默认 | 默认 | 同。跨域权限与浏览器 CORS、预检、用户 Cookie 策略仍由实际运行环境控制 |
| 超时、信号 | 未见 Send 单请求自定义超时 | 同 | 同 | Lite 无定时重试。官方表单 AbortController 仅在 SDK 调用前后检查，不能中断上传。Lite 在 pagehide 触发 AbortController，文件预留前与上传完成后检查。各 API 分派仍绑定原账户 |

## 返回码和响应解析矩阵

以下逐行均指 **Fetch 最终交付的状态**，本节只列合成响应，另见[自托管测试记录](live.md)。合成 Mock 直接构造 Response，可把 3xx 送入处理器，不执行真实重定向。正常 Fetch 默认 follow，遇到重定向时中间响应可能不交给处理器。W测同一组状态分别注入 SDK 文本创建及 DELETE，未对所有端点做状态码笛卡尔积。其余采用已核实的相同公共处理器和分支源码。

| 状态 | 官方 J 与 Lite SDK JSON | 官方 E 与 Lite 空返回，含 Azure | 官方 R 与 Lite TS 回读 | 后续 |
|---|---|---|---|---|
| 200 | 需 JSON 和有效模型 | 成功 | 按 MIME | 进入下一步 |
| 201 | 同 200 | 成功 | 同 200 | 同上 |
| 202 | 仍需 JSON | 成功 | 拒绝 | R 走降级或报错 |
| 204 | 空体解析失败 | 成功 | 公共层接受但无值 | 缺模型不等价于拿到 Send |
| 301 | 交付时按 J 解析 | 成功 | 拒绝 | 未自写跳转 |
| 302 | 同 301 | 成功 | 拒绝 | W测 Azure 不触发续签 |
| 303 | 同 301 | 成功 | 拒绝 | 同上规则 |
| 307 | 同 301 | 成功 | 拒绝 | 同上规则 |
| 308 | 同 301 | 成功 | 拒绝 | 同上规则 |
| 400 | 拒绝 | 拒绝 | 拒绝 | Lite 项目分享与文件预留识别错误模型，O:73-91,166-178 |
| 401 | 拒绝，无 SDK 写重放 | 拒绝 | 重建请求一次，仍 401 失效处理 | 重建不保证一定刷新 token |
| 403 | 拒绝 | 拒绝 | 拒绝，走失效处理 | Azure 首次失败续签 |
| 404 | 拒绝 | 拒绝 | 拒绝 | 仅 SDK 处理已排队的重删时视为已删除 |
| 409 | 拒绝 | 拒绝 | 拒绝 | 无冲突合并 |
| 412 | 拒绝 | 拒绝 | 拒绝 | 无 If-Match 重试 |
| 413 | 拒绝 | 拒绝 | 拒绝 | 不切换分块 |
| 415 | 拒绝 | 拒绝 | 拒绝 | 不切换格式 |
| 422 | 拒绝 | 拒绝 | 拒绝 | 不重建请求体 |
| 429 | 拒绝 | 拒绝 | 拒绝 | 无 Send 级 Retry-After 退避 |
| 500 | 拒绝 | 拒绝 | 拒绝 | 无常规重试 |
| 502 | 拒绝 | 拒绝 | 拒绝 | 同上 |
| 503 | 拒绝 | 拒绝 | 拒绝 | 同上 |
| 504 | 拒绝 | 拒绝 | 拒绝 | 同上 |

- 首次 Azure PUT 的任意传输或 HTTP 错误均进入 S14/S15，续签失败或第二次 PUT 失败进入 S30。Direct 失败直接进入 S30。Lite 在授权已撤销时停止。首次不安全地址不发 PUT，但允许向原 API 续签一次，再次验证目标。没有延迟或指数退避。
- J 对 MIME 做区分大小写的 `startsWith("application") && includes("json")`，包含 application/problem+json 和带 +json 的应用类型。无 MIME、text/plain、空体、坏 JSON 均失败。Rust 先读 bytes 后 serde_json，Lite 的 JS 写请求用 response.json()，续签使用同一 SDK，无效 UTF-8 的处理未动态对照。E 对非 4xx/5xx 忽略返回体。错误时 SDK 保留状态与响应文本，Lite 通常仅保留方法、路径、状态。没有把服务端原始错误体或签名地址写入日志。J/E 均不靠 response.ok 认定成功。
- R 在 200/201 且 MIME 包含 application/json 时读 JSON，text/csv 取文本，application/octet-stream 取 blob 和 Content-Disposition 文件名，其他类型含 application/problem+json 通常没有可用值。非预期类型或缺失字段时，官方 A:361-365 依次构造 SendResponse、SendData、入库、构造 Send，不对每个字段设强约束。O:22-65 先写入 SDK 变更对应的加密记录。GET 抛错时普通保存查询当前账户缓存，缓存无记录则抛出原错。解除验证不降级。T测 204、text/plain、application/problem+json、application/vendor+json、text/csv、application/octet-stream 到达官方 TS 模型后没有有效 id。沿 `libs/tools/send/send-ui/src/send-form/services/default-send-form.service.ts:131-146` → `libs/common/src/tools/send/models/domain/send.ts:143-164` 实调 SDK 解密均失败。Lite 同样不将成功但不可解密的详情当作网络故障回退。项目分享创建读取初始变更结果，解除验证不依赖详情解密。Lite 不把缺失 id 的模型写进缓存。
- J 返回 SendResponseModel 先匹配 camelCase 与生成的 alias。常规别名首字母大写，尤其注意 `type` 对应生成的 `R#type` 而非 `Type`。材料见 `crates/bitwarden-api-api/src/models/send_response_model.rs:17-149`、`send.rs:802-840,933-1015`。D:15-52 解析 id、type、name、key、accessCount、revisionDate、deletionDate，校验可选 authType、maxAccessCount、disabled、hideEmail、emails、password、notes、expirationDate 及文件、正文、快照字段。缺 authType 时按 password、emails、无验证依次推定。双方接受写响应暂缺 accessId，Lite 只在取得有效值后生成链接。`crates/bitwarden-crypto/src/enc_string/symmetric.rs:110-119` 将未知字符串保留为 Unparseable，`send.rs:659-684` 要求解出种子，允许可选字段暂时无法解密。Lite O:32-45 同样先校验种子、再尝试 GET。TS 详情按字段依次试 PascalCase、camelCase、小写和大写，显式 null 不回退。Lite D:65-92 逐层执行相同查找。Rust 的 UUID 和日期格式与 Lite 的正则及 Date.parse 仍可能有容错差异。

### 响应字段明细

下表适用于 J 和 R。J 各条目在生成模型转换后继续执行 `send.rs:802-839,933-995`，预留还经过 `create_file_send.rs:159-180`。R 详情字段按上文模型索引进入 SendData。Lite 的实际读取在 D:15-92、M:30-77 和 O:22-65。

| 字段 | 官方 J | 官方 R | Lite 与已知差异 |
|---|---|---|---|
| object | 可选字符串 | 忽略 | J 做类型校验，业务不依赖 |
| id、accessId | id 为 UUID，实际写入仓库要求 id。accessId 可选字符串 | 按原响应赋值 | J 要求标准连字符 UUID，允许缺失 accessId 后回读，显示链接要求有效 accessId |
| type、authType | type 必有，authType 可由其余字段推断，枚举 0、1、2 | 取字段值 | J 同，R 未知保护类型设只读 |
| name、key、notes | 必填前两项，notes 可选，转 EncString | 传入领域对象 | J 校验字符串，M 再解密。坏密文报错阶段和容错不同 |
| accessCount、maxAccessCount | 前者必有，后者可选，i32 转 u32 | 取原值 | J 校验 i32。异常负数未做无符号转换，R 缺失按 0 和 null 展示 |
| revisionDate、deletionDate、expirationDate | 前两项必有，后者可选，按日期解析 | 取原值 | J 检查可解析，M 至少要求删除时间可解析 |
| disabled、hideEmail、text.hidden | 缺省 false | disabled 与 hideEmail 默认 false | M 布尔化，J 限制非 null 值为 boolean |
| password、emails | 可选字符串 | 取原值 | M 展示时将 emails 按逗号拆分，O 复核时忽略大小写和顺序 |
| text.text、file.fileName、file.id、file.size、file.sizeName | 正文可缺，存在 file 就要加密名，id 和大小字段可选字符串，预留另要求 id | 按 type 只取对应内容 | J 结构同。M 保留源 size 供编辑，单独转换数字供展示 |
| data.data、encryptionVersion、metadata | 密封字符串，默认版本 1，元数据含必填 itemId 与下表日期、名称 | 解析对象，密封内容不展开 | D 校验并补齐版本，M 仅解 V1。错误标签、坏密文无完整等价证明 |
| url、fileUploadType、sendResponse | 预留均必有，续签使用生成响应模型并取 url。Direct=0、Azure=1 | 无 | D:54-61 处理预留，U:41-50 直接调用锁定 SDK 续签 |

## JSON 数据字段及最终序列化

适用于 S01–S10、S17–S25、S43–S45。依据 A:368-493、`create.rs:41-116`、`edit.rs:115-173,183-229`、`send.rs:246-287,311-354,601-653,999-1016`、`crates/bitwarden-api-api/src/models/send_request_model.rs:17-122` 和 `send_{file,text,data,item_metadata}_model.rs`，对照 P:6-75、M:17-31、`platform/crypto.js:104-132`。下表均为编码后 JSON 中的值，不是 WASM 入参对象。“省略”指属性不存在，和 JSON null、空串、空数组区别对待。Rust serde 的 Option::None 和 JS 对象的 undefined 分别省略，各自 JSON 属性顺序不影响语义。

| 字段 | 官方实际发送 | Lite | 适用条件与差异 |
|---|---|---|---|
| type | 数字 0 文本、1 文件、2 项目 | 同 | 必发 |
| authType | 数字 0 邮箱、1 密码、2 无 | 同 | 保留密码仍发送原类型 |
| fileLength | JSON 整数，密文字节数 | Blob.size | 仅新文件，编辑省略 |
| name | UTF-8 字符串加密后的 EncString | 同，保留输入两端空格 | 表单必填，Lite 拦全空白 |
| notes | 无值省略，明确空串也加密 | 同，F 区分未填写与清空 | 与快照内的 Cipher notes 独立 |
| key | 随机 16 字节种子由用户密钥封装 | 同，编辑解原种子再封装 | 原 accessId、分享种子均不因编辑轮换 |
| maxAccessCount | 可选数字，WASM u32 转 API i32 | 1–2147483647，空值省略 | 快照一次访问为 1 |
| expirationDate | 可选 RFC3339 UTC 字符串 | 表单与 deletionDate 一同提交 | 整秒无小数，否则使用 JS 毫秒，UTC 后缀 +00:00 |
| deletionDate | 必传 RFC3339 UTC | 同格式 | 创建和编辑使用同一日期。编辑较短的旧期限时要求用户确认延长 |
| text.text | 正文加密字符串，SDK 字段可选 | 表单要求非空 | 仅文本 |
| text.hidden | boolean，默认 false | 同 | 仅文本 |
| file.fileName | 文件名加密字符串 | 同 | 新建及编辑均有 |
| file.id | 文件编辑使用原 id，缺失省略 | 同 | 新建省略 |
| file.size | 保留原字符串，缺失省略 | 同 | 编辑不再补字符串 0 |
| file.sizeName | 展示大小字符串，缺失省略 | 同 | 编辑时可选 |
| data.encryptionVersion | 1 | 同 | 仅项目 |
| data.data | JSON 字符串内含 format_version、wrapped_cek、envelope | `vault/cipher-blob.js:44-69` 重封相同快照 | 没有发送源项目、解密密钥或口令历史明文 |
| data.metadata.itemId | 原项目 UUID | 同 | 仅项目 |
| data.metadata.creationDate | 原创建时间 RFC3339 | 同，非法或缺失会省略 | 官方 I:148-158 对缺失来源日期未验证 |
| data.metadata.revisionDate | 原修订时间 RFC3339 | 同上 | 同上 |
| data.metadata.folderName | 可选加密文件夹字符串 | 同 | 仅存在时 |
| data.metadata.organizationName | 可选组织名明文 | 同 | 组织名是协议可见元数据 |
| data.metadata.collectionNames | 可选加密名称数组，按源集合顺序 | 同 | 有集合 ID 但全部未解析时发送 []，无集合时省略，W测验证两者 |
| password | PBKDF2-HMAC-SHA256，UTF-8 密码、16 字节种子、100000 次、32 字节结果标准 Base64 | M:25-27 | 仅新设，不发送明文。edit Preserve 省略 |
| emails | 逗号连接，表单去边界空白和空项，保留顺序 | 同 | 不与 password 同传。官方空列表 Preserve 走 A:407-415，正常邮箱表单要求非空 |
| disabled | boolean，默认 false | 同，允许主动设置 | F:62-72 另给停用开关 |
| hideEmail | boolean，默认 false | 同 | 策略可禁用 |

种子按 `send.rs:492-508`、`crates/bitwarden-crypto/src/keys/shareable_key.rs:15-29` 派生 64 字节共享密钥，HKDF-SHA256 使用 salt `bitwarden-send` 和 info `send`。内容与文件名为类型 2 的 EncString，按 IV、密文、MAC 的标准 Base64 片段拼接。二进制文件按类型字节 2、16 字节 IV、32 字节 MAC、密文排列。项目内容依 `crates/bitwarden-vault/src/cipher/blob/encryption.rs:236-247` 密封 V1，`crates/bitwarden-vault/src/cipher/blob/v1.rs:14-17,45-53` 在 CBOR 中省略空 fields、passwordHistory、uris、fido2Credentials。本次用 V1 用户执行差分，V2 用户包裹行为未在此专项实际连接官方 WASM 验证。

## 分端点逐项核对

以下 J、E、R、G、A、O 等代号对应上方行号和公共逐头、逐状态、逐字段表。表内标记“条件”表示正常输入已对齐，但指定边界或后续操作存在差异。

### POST /sends

- 业务场景和触发条件为 S01–S07、S43，用户提交文本、按策略恢复停用副本或项目分享。
- 官方源码调用链为 B/C/I → A:114-128,213-239 → W:7199 → create.rs:126-143 → G:134-144。
- 轻量版源码调用链为 L:93-104 或 I-Lite:129-150 → O:12-18,93-130 → P:40-62。
- 验证方式为静、W测文本与一次快照、L测复制。
- 最终结论为新建请求和写后读取语义一致。S05、S32 不再发送。

| 核对项目 | 官方实现 | 轻量版实现 | 是否一致 | 差异说明 |
|---|---|---|---|---|
| 请求方式 | POST | POST | 是 | S01–S07、S43 |
| 请求地址 | API + `/sends` | API + `/sends` | 是 | 前缀见请求目标段 |
| Query 参数 | 无 | 无 | 是 | 路径大小写固定 |
| 请求头 | J 见逐头表 | J 见逐头表 | 条件 | 版本与浏览器自动头见公共说明 |
| 认证方式 | 登录，Bearer | 登录，Bearer | 是 | 刷新和多账号隔离由公共层负责 |
| 数据载体 | JSON | JSON | 是 | UTF-8，无 charset |
| 数据字段 | type=0 或 2，正文或项目，按认证模式互斥 | type=0 或 2，正文或项目，按认证模式互斥 | 条件 | 见逐字段表和分支清单 |
| 序列化方式 | JSON 对象，省略缺省项 | JSON 对象，省略缺省项 | 条件 | 日期、缺失值、空串、元数据详见字段表 |
| 成功返回码 | 非 4xx/5xx，必须能解析模型 | 非 4xx/5xx，必须能解析模型 | 是 | HTTP 交付层，含 3xx 详见矩阵 |
| 错误返回码 | 4xx 和 5xx | 4xx 和 5xx | 是 | 状态相同，错误内容及后续处理见矩阵 |
| 响应解析 | J 及 Rust 生成模型 | J + D 及业务校验 | 条件 | 异常模型、别名和降级差异见问题表 |
| 重试机制 | 不自动重放 | 不自动重放 | 是 | 无 Send 级 Retry-After |
| 网络配置 | same-origin、default | same-origin、default | 是 | 默认 cors、follow，无 Send 自定义超时，前后台上下文和取消见上表 |
| 后续操作 | 先入库再回读，快照使用 SDK 创建结果 | 同顺序，快照从写响应生成链接 | 语义 | Lite 保留本地发布前检查。保护失败不自动 DELETE |

### POST /sends/file/v2

- 业务场景和触发条件为 S08–S10、S44，用户新建文件，明文不超过 500 MiB。
- 官方源码调用链为 B → A:263-315 → W:7220 → create_file_send.rs:132-189 → G:146-156。
- 轻量版源码调用链为 L:93-104 → P:67-72 → O:101-110 → D:54-61。
- 验证方式为静、W测无验证文件预留、L测、T测和[专用测试站的预留拒绝](live.md)。
- 最终结论为预留的发包与拒绝行为语义一致。成功后的上传用合成响应验证，生产存储未验证，另见 S46、S47。

| 核对项目 | 官方实现 | 轻量版实现 | 是否一致 | 差异说明 |
|---|---|---|---|---|
| 请求方式 | POST | POST | 是 | S08–S10、S44 |
| 请求地址 | API + `/sends/file/v2` | API + `/sends/file/v2` | 是 | 前缀见请求目标段 |
| Query 参数 | 无 | 无 | 是 | 路径大小写固定 |
| 请求头 | J 见逐头表 | J 见逐头表 | 条件 | 版本与浏览器自动头见公共说明 |
| 认证方式 | 登录，Bearer | 登录，Bearer | 是 | 刷新和多账号隔离由公共层负责 |
| 数据载体 | JSON | JSON | 是 | UTF-8，无 charset |
| 数据字段 | type=1、file.fileName、fileLength，不含文件内容 | type=1、file.fileName、fileLength，不含文件内容 | 条件 | 见逐字段表和分支清单 |
| 序列化方式 | JSON 对象，省略缺省项 | JSON 对象，省略缺省项 | 条件 | 日期、缺失值、空串、元数据详见字段表 |
| 成功返回码 | 非 4xx/5xx，必须能解析模型 | 非 4xx/5xx，必须能解析模型 | 是 | HTTP 交付层，含 3xx 详见矩阵 |
| 错误返回码 | 4xx 和 5xx | 4xx 和 5xx | 是 | 状态相同，错误内容及后续处理见矩阵 |
| 响应解析 | J 及 Rust 生成模型 | J + D 及业务校验 | 条件 | 异常模型、别名和降级差异见问题表 |
| 重试机制 | 不自动重放 | 不自动重放 | 是 | 无 Send 级 Retry-After |
| 网络配置 | same-origin、default | same-origin、default | 是 | 默认 cors、follow，无 Send 自定义超时，前后台上下文和取消见上表 |
| 后续操作 | 要求 url、fileUploadType、sendResponse、file.id 和加密文件名，先更新本地再上传 | 同字段和次序，清理前校验本次预留归属 | 语义 | 缺核心字段不上传，不删除其他记录 |

### POST /sends/{id}/file/{fileId}

- 业务场景和触发条件为 S11、S47，fileUploadType=0。
- 官方源码调用链为 B → A:317-328 → W:7432 → create_file_send.rs:214-259。
- 轻量版源码调用链为 O:110 → U:37-53 → sdkOperation → WASM `upload_send_file`。
- 验证方式为静、W测特殊字符和 202、L测解密二进制。
- 最终结论为直传语义一致，Lite 拦截异常 ID。

| 核对项目 | 官方实现 | 轻量版实现 | 是否一致 | 差异说明 |
|---|---|---|---|---|
| 请求方式 | POST | POST | 是 | S11、S47 |
| 请求地址 | API + `/sends/{id}/file/{fileId}` | API + `/sends/{id}/file/{fileId}` | 条件 | SDK 和 U:41-50 对 fileId 使用 form 编码，空格为 +，斜杠和 Unicode 按 UTF-8 百分号编码。S47 例外 |
| Query 参数 | 无 | 无 | 是 | 路径大小写固定 |
| 请求头 | E 见逐头表 | E 见逐头表 | 条件 | 表单 boundary 由环境生成，文件子项见下 |
| 认证方式 | 登录，Bearer | 登录，Bearer | 是 | 刷新和多账号隔离由公共层负责 |
| 数据载体 | multipart/form-data | multipart/form-data | 是 | 字段 data 为一个加密文件 |
| 数据字段 | data，filename 为响应的加密 fileName，子项为 application/octet-stream | data，filename 为响应的加密 fileName，子项为 application/octet-stream | 是 | 见逐字段表和分支清单 |
| 序列化方式 | FormData，单一文件分段 | FormData，单一文件分段 | 是 | boundary 每次独立，W测比较解析后的文件名、MIME 及长度 |
| 成功返回码 | 非 4xx/5xx | 非 4xx/5xx | 是 | HTTP 交付层，含 3xx 详见矩阵 |
| 错误返回码 | 4xx 和 5xx | 4xx 和 5xx | 是 | 状态相同，错误内容及后续处理见矩阵 |
| 响应解析 | E 忽略成功响应体 | E 忽略成功响应体 | 是 | 不把错误 body 当作成功数据 |
| 重试机制 | 不自动重放 | 不自动重放 | 是 | 不切换 Azure |
| 网络配置 | same-origin、default | same-origin、default | 是 | 默认 cors、follow，无 Send 自定义超时，前后台上下文和取消见上表 |
| 后续操作 | 成功后检查取消并回读，失败删除预留 | 同次序，使用锁定的 SDK | 语义 | 无效的路径段拒绝发送，见 S47 |

### PUT {存储服务返回的 URL}

- 业务场景和触发条件为 S12、S13、S16、S46，fileUploadType=1 首次和续签后上传。
- 官方源码调用链为 B → A:317-328 → W:7432 → create_file_send.rs:264-314。
- 轻量版源码调用链为 O:110 → U:5-34,52-56 → sdkFetch。
- 验证方式为静、W测正常、302、403 和断网、L测二次失败。
- 最终结论为合法地址正常语义一致，保留 Lite HTTPS 防护。

| 核对项目 | 官方实现 | 轻量版实现 | 是否一致 | 差异说明 |
|---|---|---|---|---|
| 请求方式 | PUT | PUT | 是 | S12、S13、S16、S46 |
| 请求地址 | 直接用上游动态地址 | 动态 HTTPS 地址，无 URL 用户名和密码 | 条件 | S46 额外校验 |
| Query 参数 | 完整保留动态签名 query，不自行追加 | 完整保留动态签名 query，不自行追加 | 是 | 不重新拼接。sv 另影响请求头 |
| 请求头 | Azure E 见逐头表 | Azure E 见逐头表 | 条件 | 版本与浏览器自动头见公共说明 |
| 认证方式 | URL 签名，不自行附加 Bearer | URL 签名，不自行附加 Bearer | 是 | 默认凭据行为不排除站点 Cookie |
| 数据载体 | application/octet-stream | application/octet-stream | 是 | Content-Type 显式指定 |
| 数据字段 | 原始加密字节，一次整块 PUT，不用分块清单 | 原始加密字节，一次整块 PUT，不用分块清单 | 是 | 见逐字段表和分支清单 |
| 序列化方式 | Blob 对应字节，非 Base64 | Blob 对应字节，非 Base64 | 是 | 不额外封装 |
| 成功返回码 | 非 4xx/5xx | 非 4xx/5xx | 是 | HTTP 交付层，含 3xx 详见矩阵 |
| 错误返回码 | 4xx 和 5xx | 4xx 和 5xx | 是 | 状态相同，错误内容及后续处理见矩阵 |
| 响应解析 | E 忽略成功响应体 | E 忽略成功响应体 | 是 | 不把错误 body 当作成功数据 |
| 重试机制 | 首次错误续签后重试一次 | 首错续签一次，授权已撤销除外 | 条件 | 无 Send 级 Retry-After |
| 网络配置 | same-origin、default | same-origin、default | 是 | 默认 cors、follow，无 Send 自定义超时，前后台上下文和取消见上表 |
| 后续操作 | 首次异常续签，成功回读，二次失败回滚 | 同，首次目标受阻时仅向原 API 续签一次，二次受阻或授权已失时停止并尝试清理 | 条件 | 禁止向明确不安全的目标转发数据 |

### GET /sends/{id}/file/{fileId}

- 业务场景和触发条件为 S14、S15，首个存储 PUT 失败后，至多一次。
- 官方源码调用链为 create_file_send.rs:271-278,320-333 → G:224-241。
- 轻量版源码调用链为 U:25-34,41-55 → sdkOperation → WASM `renew_file_upload_url`。
- 验证方式为静、W测 403/断网和 Url 别名、L测。
- 最终结论为续签使用与官方相同的 SDK 方法。路径段异常见 S47。

| 核对项目 | 官方实现 | 轻量版实现 | 是否一致 | 差异说明 |
|---|---|---|---|---|
| 请求方式 | GET | GET | 是 | S14、S15 |
| 请求地址 | API + `/sends/{id}/file/{fileId}` | API + `/sends/{id}/file/{fileId}` | 条件 | SDK 和 U:41-50 对 fileId 使用 form 编码，空格为 +，斜杠和 Unicode 按 UTF-8 百分号编码。S47 例外 |
| Query 参数 | 无 | 无 | 是 | 路径大小写固定 |
| 请求头 | J 见逐头表 | J 见逐头表 | 条件 | 版本与浏览器自动头见公共说明 |
| 认证方式 | 登录，Bearer | 登录，Bearer | 是 | 刷新和多账号隔离由公共层负责 |
| 数据载体 | 无体 | 无体 | 是 | 不附加 Body |
| 数据字段 | 无参数体，ID 在路径 | 无参数体，ID 在路径 | 是 | 无 JSON 字段 |
| 序列化方式 | 无 | 无 | 是 | 不额外封装 |
| 成功返回码 | 非 4xx/5xx，必须能解析模型 | 非 4xx/5xx，必须能解析模型 | 是 | HTTP 交付层，含 3xx 详见矩阵 |
| 错误返回码 | 4xx 和 5xx | 4xx 和 5xx | 是 | 状态相同，错误内容及后续处理见矩阵 |
| 响应解析 | J 及 Rust 生成模型 | 同一 SDK | 是 | 缺失 URL 不上传 |
| 重试机制 | 不自动重放 | 不自动重放 | 是 | 不再次续签 |
| 网络配置 | same-origin、default | same-origin、default | 是 | 默认 cors、follow，无 Send 自定义超时，前后台上下文和取消见上表 |
| 后续操作 | 只要求有效 url，再次 PUT | 同，复核账号可用 | 条件 | 无 URL 时不再次上传 |

### PUT /sends/{id}

- 业务场景和触发条件为 S17–S25、S45，用户保存编辑。
- 官方源码调用链为 B → A:229-232,387-415 → W:7288 → edit.rs:183-229 → G:180-194。
- 轻量版源码调用链为 L:105-108 → O:133-145 → P:28-67。
- 验证方式为静、W测密码保留、邮箱及项目编辑、L测文件编辑。
- 最终结论为编辑时统一访问期限与删除时间，语义一致。

| 核对项目 | 官方实现 | 轻量版实现 | 是否一致 | 差异说明 |
|---|---|---|---|---|
| 请求方式 | PUT | PUT | 是 | S17–S25、S45 |
| 请求地址 | API + `/sends/{id}` | API + `/sends/{id}` | 条件 | 正常 id 为 UUID。Lite pathFor 还允许部分兼容标识符，按来源分支验证 |
| Query 参数 | 无 | 无 | 是 | 路径大小写固定 |
| 请求头 | J 见逐头表 | J 见逐头表 | 条件 | 版本与浏览器自动头见公共说明 |
| 认证方式 | 登录，Bearer | 登录，Bearer | 是 | 刷新和多账号隔离由公共层负责 |
| 数据载体 | JSON | JSON | 是 | UTF-8，无 charset |
| 数据字段 | 复用原种子，密码 Preserve 省略证明，文件和项目不重新选原件 | 复用原种子，密码 Preserve 省略证明，文件和项目不重新选原件 | 条件 | 见逐字段表和分支清单 |
| 序列化方式 | JSON 对象，省略缺省项 | JSON 对象，省略缺省项 | 条件 | 日期、缺失值、空串、元数据详见字段表 |
| 成功返回码 | 非 4xx/5xx，必须能解析模型 | 非 4xx/5xx，必须能解析模型 | 是 | HTTP 交付层，含 3xx 详见矩阵 |
| 错误返回码 | 4xx 和 5xx | 4xx 和 5xx | 是 | 状态相同，错误内容及后续处理见矩阵 |
| 响应解析 | J 及 Rust 生成模型 | J + D 及业务校验 | 条件 | 异常模型、别名和降级差异见问题表 |
| 重试机制 | 不自动重放 | 不自动重放 | 是 | 无 Send 级 Retry-After |
| 网络配置 | same-origin、default | same-origin、default | 是 | 默认 cors、follow，无 Send 自定义超时，前后台上下文和取消见上表 |
| 后续操作 | 核对返回 id、写入仓库并回读 | 额外校验 accessId、缓存修订与授权结果 | 条件 | 拒绝已变化的本地记录，防止旧表单覆盖 |

### PUT /sends/{id}/remove-password

- 业务场景和触发条件为 S26、S27，用户确认移除密码或邮箱验证且策略允许。
- 官方源码调用链为 T 或 B → A:151-169 → W:7365 → remove_password.rs:25-40 → G:207-222。
- 轻量版源码调用链为 L:109-113 → O:147-155。
- 验证方式为静、W测、T测和 L测，覆盖移除密码、邮箱及写响应混入其他标识。
- 最终结论为 S26、S27 请求以及 S39 的强制回读一致，GET 抛出错误时不降级。

| 核对项目 | 官方实现 | 轻量版实现 | 是否一致 | 差异说明 |
|---|---|---|---|---|
| 请求方式 | PUT | PUT | 是 | S26、S27 |
| 请求地址 | API + `/sends/{id}/remove-password` | API + `/sends/{id}/remove-password` | 条件 | 正常 id 为 UUID。Lite pathFor 还允许部分兼容标识符，按来源分支验证 |
| Query 参数 | 无 | 无 | 是 | 路径大小写固定 |
| 请求头 | J 见逐头表 | J 见逐头表 | 条件 | 版本与浏览器自动头见公共说明 |
| 认证方式 | 登录，Bearer | 登录，Bearer | 是 | 刷新和多账号隔离由公共层负责 |
| 数据载体 | 无体 | 无体 | 是 | 不附加 Body |
| 数据字段 | 无，不发送 {}、null 或空字符串 | 无，不发送 {}、null 或空字符串 | 是 | 无 JSON 字段 |
| 序列化方式 | 无 | 无 | 是 | 不额外封装 |
| 成功返回码 | 非 4xx/5xx，必须能解析模型 | 非 4xx/5xx，必须能解析模型 | 是 | HTTP 交付层，含 3xx 详见矩阵 |
| 错误返回码 | 4xx 和 5xx | 4xx 和 5xx | 是 | 状态相同，错误内容及后续处理见矩阵 |
| 响应解析 | J 及 Rust 生成模型 | J + D 及业务校验 | 条件 | 异常模型、别名和降级差异见问题表 |
| 重试机制 | 不自动重放 | 不自动重放 | 是 | 无 Send 级 Retry-After |
| 网络配置 | same-origin、default | same-origin、default | 是 | 默认 cors、follow，无 Send 自定义超时，前后台上下文和取消见上表 |
| 后续操作 | 使用原 id 强制回读，无成功返回值 | 同 | 语义 | Lite 不把属于其他记录的响应写入本地 |

### GET /sends/{id}

- 业务场景和触发条件为 S33–S39 写后回读，S40、S41 官方服务器通知。
- 官方源码调用链为 A:361-365 → R，通知则由 W:7318 → fetch.rs:22-33 → G:115-124。
- 轻量版源码调用链为 O:22-65 → L，普通本地打开不请求。
- 验证方式为静、T测和 L测。推送为静态追踪。
- 最终结论为普通创建及编辑、项目分享、解除验证分别按各自的读取和失败逻辑执行。通知已裁剪。

| 核对项目 | 官方实现 | 轻量版实现 | 是否一致 | 差异说明 |
|---|---|---|---|---|
| 请求方式 | GET | GET | 是 | S33–S39 写后回读 |
| 请求地址 | API + `/sends/{id}` | API + `/sends/{id}` | 条件 | 正常 id 为 UUID。Lite pathFor 还允许部分兼容标识符，按来源分支验证 |
| Query 参数 | 无 | 无 | 是 | 路径大小写固定 |
| 请求头 | R 普通回读，J 推送 见逐头表 | 仅 R 回读 | 条件 | 版本与浏览器自动头见公共说明 |
| 认证方式 | 登录，Bearer | 登录，Bearer | 是 | 刷新和多账号隔离由公共层负责 |
| 数据载体 | 无体 | 无体 | 是 | 不附加 Body |
| 数据字段 | 无，仅路径 id | 无，仅路径 id | 是 | 无 JSON 字段 |
| 序列化方式 | 无 | 无 | 是 | 不额外封装 |
| 成功返回码 | 回读 200/201，204 无值，推送按 J | 回读 200/201，204 无值 | 是 | HTTP 交付层，含 3xx 详见矩阵 |
| 错误返回码 | 回读其他状态含 202 | 回读其他状态含 202 | 是 | 状态相同，错误内容及后续处理见矩阵 |
| 响应解析 | R，推送 J | R + sendReadbackResponse + readSend | 条件 | 异常模型、别名和降级差异见问题表 |
| 重试机制 | 回读 401 重建一次 | 回读 401 重建一次 | 是 | 无 Send 级 Retry-After |
| 网络配置 | 回读 include、no-store | 回读 include、no-store | 是 | 默认 cors、follow，无 Send 自定义超时，前后台上下文和取消见上表 |
| 后续操作 | 普通详情请求失败读本地，解除失败上抛，推送只取加密记录 | 写入变更后再更新详情，普通失败查账户缓存，解除失败上抛 | 语义 | 保护本地身份绑定，不存无归属的空记录。通知见 S40–S41 |

### DELETE /sends/{id}

- 业务场景和触发条件为 S28–S32、S42，删除、撤销或创建后清理。
- 官方源码调用链为 T/C/I → A:130-148 或 A:352-357 → W:7278 → delete.rs:27-42 → G:104-113。
- 轻量版源码调用链为 L:114-117 或 I-Lite:173 或 O:113-122 → O:157-164。
- 验证方式为静、W测状态和队列隔离、T测双工厂与回滚、L测失败清理。
- 最终结论为用户删除与上传失败或取消后的回滚语义一致，均调用 SDK。

| 核对项目 | 官方实现 | 轻量版实现 | 是否一致 | 差异说明 |
|---|---|---|---|---|
| 请求方式 | DELETE | DELETE | 是 | S28–S32、S42 |
| 请求地址 | API + `/sends/{id}` | API + `/sends/{id}` | 条件 | 正常 id 为 UUID。Lite pathFor 还允许部分兼容标识符，按来源分支验证 |
| Query 参数 | 无 | 无 | 是 | 路径大小写固定 |
| 请求头 | E 见逐头表 | E 见逐头表 | 条件 | 版本与浏览器自动头见公共说明 |
| 认证方式 | 登录，Bearer | 登录，Bearer | 是 | 刷新和多账号隔离由公共层负责 |
| 数据载体 | 无体 | 无体 | 是 | 不附加 Body |
| 数据字段 | 无，仅路径 id | 无，仅路径 id | 是 | 无 JSON 字段 |
| 序列化方式 | 无 | 无 | 是 | 不额外封装 |
| 成功返回码 | 非 4xx/5xx | 非 4xx/5xx | 是 | HTTP 交付层，含 3xx 详见矩阵 |
| 错误返回码 | 4xx 和 5xx | 4xx 和 5xx | 是 | 状态相同，错误内容及后续处理见矩阵 |
| 响应解析 | E 忽略成功响应体 | E 忽略成功响应体 | 是 | 不把错误 body 当作成功数据 |
| 重试机制 | 当前实例失败入队，后台同步另一实例不可见 | 使用临时 SDK 实例，失败不跨操作重发 | 语义 | S42 比较前台失败与后台同步，独立测试同实例重试作为正对照 |
| 网络配置 | same-origin、default | same-origin、default | 是 | 默认 cors、follow，无 Send 自定义超时，前后台上下文和取消见上表 |
| 后续操作 | 成功删除缓存，失败尝试在同 SDK 内排队，回滚失败记录日志 | 成功由调用者清缓存，清理失败提示用户，未引入持久化自动删除 | 条件 | 官方不同 SDK 实例的队列未共享 |

## 删除、取消与重试边界

- 用户删除及文件上传回滚都进入 `delete.rs:27-61,102-135`。API 删除失败时尝试按 Send UUID 去重排队。入队失败不会替换原始错误。成功则从仓库删除，仓库自己失败不会重新排队。`delete.rs:63-99` 顺序重试，成功和 404 移出队列，其他失败留待以后处理。没有看到 SDK 判断只有某类创建失败才可加入。
- 浏览器前台与后台分别见 `apps/browser/src/popup/services/services.module.ts:459-476,863`、`apps/browser/src/background/main.background.ts:834-845,1349,1378`。前台 `apps/browser/src/platform/sync/foreground-sync.service.ts:75-111` 经 DO_FULL_SYNC → `apps/browser/src/platform/sync/sync-service.listener.ts:35-46` → `libs/common/src/platform/sync/default-sync.service.ts:253-254,511-518`。同步确实会要求 SDK 清理，异常只记录，不阻塞同步。前台 `apps/browser/src/popup/services/services.module.ts:458-459,860-865`、`libs/angular/src/services/jslib-services.module.ts:1999-2012` 将 BrowserForegroundSdkClientFactory 交给单独的 DefaultSdkService，`apps/browser/src/platform/services/sdk/browser-foreground-sdk-client-factory.ts:13-18` 调内层工厂，后台 `apps/browser/src/background/main.background.ts:834-845` 使用另一个 DefaultSdkClientFactory。`libs/common/src/platform/services/sdk/default-sdk-client-factory.ts:14-18` 每次 new 独立客户端。
- `libs/common/src/platform/services/sdk/default-sdk.service.ts:232-242,259-303` 按用户在当前服务中创建、复用并释放实例。相同目录下 `libs/common/src/platform/services/sdk/client-managed-state.ts:18-30` 把 Send 记录仓库注册给 JS，没有注册上述队列。`crates/bitwarden-wasm-internal/src/client.rs:39-49` → `crates/bitwarden-pm/src/lib.rs:109-118,136-148` → `crates/bitwarden-core/src/client/builder.rs:143-146` 默认使用内存数据库，`crates/bitwarden-state/src/registry.rs:42-50,71-74` 对 PersistedValue 使用底层数据库。
- T测用浏览器前台工厂和后台默认工厂各创建一个锁定 WASM 客户端，共用同一个 Send 仓库。实际调用前台 SendApiService.delete，收到合成 503。随后后台 DefaultSyncService.retryPendingSendDeletions 发出 0 条 DELETE。把同步清理方法指向原前台实例连调两次，收到 404 后合计只发 1 条 DELETE。结合内存数据库及 DI 调用链，S42 仅就前台失败、后台清理这一分支判为语义一致。Lite 为每次操作创建并释放临时 SDK 实例，同样不跨操作共享队列。本实验隔离调用服务方法，没有启动完整扩展及跨进程消息通道，其他入口的重试不可外推。

## 差异与整改记录

以下用端点分支号和证据索引定位。P1 表示可能影响核心写入或清理，P2 表示边界不兼容，P3 表示规范细节，INFO 表示产品范围或实现差别。未从本专项证据认定已发生真实损失。S32 已移除额外清理。

| 问题编号 | 级别、范围和触发条件 | 官方行为和证据 | 轻量版行为、原因与证据 | 影响 | 建议和本次处理 | 回归用例 |
|---|---|---|---|---|---|---|
| SEND-01 | P1，S01–S10、S17–S27，多组织类型限制 | `libs/tools/send/send-ui/src/services/send-policy.service.ts:24-29,50-61,152-156` 对非空值限制取交集，空结果停用 | 原 `send/policy.js:9,22-25` 摊平为并集且空集放行。现 18-19,36-39 对每个限制判断 | 可能提交被组织禁止的写入，服务器可拒绝 | 已改，保留缺少限制与显式空数组的区别 | `test/test-send.mjs:39-48` 无交集、空集及部分交集 |
| SEND-02 | P2，J 全部，缺字段、大小写别名及非法类型 | G 的 `crates/bitwarden-api-api/src/models/send_response_model.rs:17-149`、`crates/bitwarden-api-api/src/models/send_file_upload_data_response_model.rs:16-37`、`send.rs:659-684,802-840`、`create_file_send.rs:159-180` | D:15-61、O:22-65,101-111,140-144,151-155 和 U:46 分开处理写响应与 TS 详情 | 过早要求 accessId 或完整可解密的可选字段会漏发 GET | 已允许写响应缺 accessId 及可选密文暂不可读。仍要求可信 ID、合法种子和可用于发布的最终 accessId。续签改用同一 SDK。JS 响应的日期格式和 UUID 边界仍未穷尽 | T测三种新建和编辑缺 accessId、异常文件名由 GET 恢复，W测删除 revisionDate、accessCount 与续签 Url |
| SEND-03 | P2，S33–S39，详情错误 | A:246-257,361-365、I:160-170 和 R。TS 抛错查账户状态，解除失败直抛。普通保存还会解密，项目分享使用初始 SDK 结果 | O:20-65、D:65-92、L:49-53 在 GET 前先写入原账户，GET 失败重新取当前缓存，无缓存则抛出。解除无降级。有效 GET 按字段取值，普通保存解密失败不回退 | 原逻辑可能漏掉并发变更，错误地把成功但无模型的响应当作读取失败 | 已修复请求顺序和降级范围。避免缓存空 id、错误主体，本地复制前仍校验可信身份 | T测 33 组详情和 15 对异常读回，见文末 |
| SEND-04 | P3，S01–S10、S17–S25，日期、名称和空备注 | A:368-397、`create.rs:93-115`、`edit.rs:149-173`、`send.rs:999-1015` 使用可选字段及 RFC3339。表单日期链下见 SEND-05 | 原 P:21-24,40-43,59、F:84 透传日期、剔除空备注、裁剪名称。现 P:21-26,40-45,59-60、F:62-64,86 区分缺值和清空 | 日期文本与密文字段有别，名称可能改变 | 已统一 UTC、零毫秒及空串处理。M:76、F:25-26,63 存在性标志保留已加密的空备注 | W测含 Unicode、空备注、零毫秒，`test/test-send.mjs:340-350` |
| SEND-05 | P2，S43–S45，独立过期时间 | `libs/tools/send/send-ui/src/send-form/components/send-details/send-details.component.ts:240-261,338-350,376-415` 为两字段取同一预设小时数或日期，预设 Date.toString 到秒 | `send/policy.js:5-9`、F:13-16,42-58,84-92,103-107 只选择一个日期，文字、文件及编辑均同步赋值。只读详情显示已有期限 | 原独立期限可能造成链接访问时间不同 | 已移除独立输入。较短的旧期限会随编辑延长时，先在界面请求显式确认，未确认不提交 | `test/audit/send-form.mjs` 在四个时区下验证最终 JSON、旧期限确认和编辑 |
| SEND-06 | P2，S06、S07、S25，快照加密与名称数组 | I:123-158、`send.rs:311-354,601-653,999-1016` 重新密封，区分空集合名数组与省略。SDK `crates/bitwarden-vault/src/cipher/blob/v1.rs:14-17,45-53` 裁空数组 | 原 O:112、P:51-62 直接复用旧加密对象，丢弃空集合名数组。现 O:133-145、P:51-62、M:71-74、`vault/item-share.js:26-33`、`vault/cipher-blob.js:48-59` 从已保存快照重封 | 原行为发送相同数据密文，边界缺字段，可能与接收方模型不匹配 | 已修复。不读取后来更新的源条目，不带通行密钥和口令历史。无效或缺失来源日期的端到端行为仍待验 | W测快照新增和编辑、空数组与缺失，`test/test-send.mjs:270-278`、`test/test-cipher-blob.mjs:14-21` |
| SEND-07 | P2，S21–S24，缺少文件元数据 | A:430-442、`edit.rs:149-173` 可选 id、size、sizeName | 原 P:64-65 把展示用数字 0 转成字符串补值。现 P:63-66、M:76-77 保留原始值并跳过缺项 | 可能覆盖大小信息或把 null 作为显式值 | 已修复，仅更新文件描述，不重新上传 | `test/test-send.mjs:280-294`，建议追加缺 size、前导零与缺 id |
| SEND-08 | P2，S11、S14、S15、S47，文件 ID 含特殊字符、点段或为空 | `create_file_send.rs:236-245`、G:224-241、`crates/bitwarden-api-base/src/util.rs:4-5` 编码后 URL 再规范化 | U:37-56 对正常 ID 直接调用锁定 SDK，真实使用这个路径段时先拦截空、`.` 和 `..`。首次 Azure PUT 不用此路径 | SDK 模拟中空或单点落到 `/sends/{id}/file/`，双点落到 `/sends/{id}/`，均偏离文件目标 | 保留拦截，避免向错误资源 POST。普通特殊字符已由 SDK 编码 | W测 `test/audit-send-sdk.mjs:372-384` 验证异常路径归一化，L测 `test/test-send.mjs:374-389` 直传拦截和 Azure 首传 |
| SEND-09 | P3，S12–S16，Fetch 交付 3xx | `create_file_send.rs:264-314` 和 E 只认 4xx/5xx 为 HTTP 错误 | 原 U:20 使用 response.ok，现 U:22 按状态区间 | 模拟 302 曾触发多一次续签和 PUT | 已修复，浏览器自动跟随重定向仍由环境控制 | W测 302 不续签、403 和离线各续签一次 |
| SEND-10 | P2，S46，非 HTTPS 或含用户信息的存储目标 | `create_file_send.rs:271-308` 尝试一次，失败后续签。模拟中带用户信息的地址被 Request 拦下，普通 HTTP 地址实际到达 Fetch | U:5-12,25-34 拦截后通过原 API 续签一次，重验新地址 | 带用户信息的 URL 同为 GET→PUT。HTTP 下 SDK 可直接 PUT，Lite 不会向该地址发文件 | 只保留非 HTTPS 目标限制，避免向明文通道发送签名查询和密文。建议服务端仅签发 HTTPS 地址 | W测 `test/audit-send-sdk.mjs:385-398` 比较两类模拟地址、请求次数和头，L测 `test/test-send.mjs:389-416` 验证受阻续签 |
| SEND-11 | P1，S30、S31，上传失败、取消 | A:271-273,317-334,352-357 预留前已取消时不发请求，上传失败或结束时已取消才回滚，回滚异常保留原错 | L:93-104、O:93-122、U:37-56 同样检查 AbortSignal，预留成功先缓存，完成上传后检查取消，回滚成功清理缓存。`auth/session.js:27-84` 每次调用核对账户 | 旧流程在预留后取消会跳过上传，回滚失败还会替换原始错误 | 已修复取消次序。账号移除后不借用其他账号发送删除，UI 额外提示清理失败 | T测提交前、预留中和上传中取消，上传失败且清理成功或失败。L测 `test/test-send.mjs:295-339` 移除账号与过期回包 |
| SEND-12 | P2，S32，保护或快照校验失败 | A:114-128,246-257、I:160-170 无该清理 | O:51-65,106-130 先回读，仅文件上传失败或取消可进入回滚 | 原来可能因额外校验而错误撤销已创建记录 | 已删除该额外 DELETE。若访问控制不符，阻止本地自动复制，用户可查看和撤销记录 | `test/test-send.mjs:318-339` 确认缺保护仍回读且不发 DELETE，`test/audit-send-sdk.mjs:312-323` 确认缺标识和断网也不删除 |
| SEND-13 | P2，S26、S27、S39，解除密码或邮箱验证 | A:151-169、`remove_password.rs:25-40` 无体 PUT，按原 id 强制 GET，无返回值。T:300-308 不再解密 | O:22-50,147-155 同样按原 id 回读，不校验 GET 必须返回 authType=2 | 原实现可能漏发 GET 或把官方成功当作失败 | 已修复。GET 请求抛错则不降级，若仅无有效模型不写入匿名记录 | T测两类各 8 例，含缺 accessId、变更 id、401、404、断网、204 和仍有验证 |
| SEND-14 | INFO，S05，未停用文本复制 | C:298-333,394-423 仅允许符合策略条件的停用文本重建 | F:134-136、L:93-104、O:12-18 仅停用文本重建 | 原来可额外 POST 独立链接并 GET | 已删除该入口和调用函数，保留复制当前链接和停用文本恢复 | `test/test-send-browser.mjs:54-79`、`test/audit/send-form.mjs` 校验两种入口 |
| SEND-15 | INFO，S40、S41，其他设备通知 | 通知链和 `fetch.rs:22-33` 有条件单条拉取 | L:47-53,76-85、M:85-91 依赖缓存和同步，未注册通知 | 跨设备可见时间不同 | 按轻量化裁剪保留 | 多设备模拟下核对下一次同步后的列表 |
| SEND-16 | INFO，S42，弹窗删除失败后由后台同步清理 | A:130-148,352-357、`delete.rs:27-99`、工厂与同步链见上节。不同实例不共享该队列 | O:113-122,157-164 临时 SDK 实例单次调用，无跨会话队列 | 对照的前台失败、后台同步分支都不自动重发。失败后原链接可能仍有效 | 保留失败提示，不添加无依据的持久化重试 | T测独立前后台工厂及原实例正对照，W测同一实例失败去重与 404 |
| SEND-17 | INFO，S06、S07，400 错误提示 | J 保留 HTTP 状态和正文，I:160-170 不按这些字符串改请求 | O:73-91 有界读取 ErrorModel 和 Message 并本地分类 | 提示细分，无降级重试或鉴权变化 | 可保留，不把文本匹配当成功 | 空体、未知文本、多大小写别名及非 400 响应 |
| SEND-18 | P3，S08–10，文件预留错误反馈 | A:297–342，SDK create_file_send.rs:137–157，libs/common/src/platform/services/validation.service.ts:12–39,47–72 优先使用 ValidationErrors 后读 Message | O:101,166–178；platform/http-errors.js:1–20。此前只报告 400。现在有界读取 JSON，按同一优先级识别文件和 Premium 相关提示，其他错误只保留状态 | 原提示妨碍判断预留失败发生在哪一步。保留正文脱敏，不推断实际权益 | 已修改提示。创建失败不上传、不 DELETE、不重试。服务器拒绝原因仍需服务端证据 | test/test-send.mjs:442–477、test/audit-send-sdk.mjs:413–430、[测试站点](live.md) |

## 离线验证与可复现范围

已运行 `node test/test-send.mjs` 和 `node test/test-cipher-blob.mjs`，均通过。专项 `test/audit-send-sdk.mjs` 使用 `test/audit/sdk.mjs:20-35` 校验本地解包的版本、JS 和二进制文件哈希。官方对照端分别运行锁定的开源版和商业版浏览器 WASM，各自 SIMD、MVP 四种组合均通过。Lite 侧通过 `platform/sdk.js` 按运行环境加载本地打包版本。以下 PowerShell 中 `$pkg` 是其中一个解包目录，包含 package.json 和 WASM 文件。

```powershell
$env:CLIENTS_ROOT = (Resolve-Path '../clients').Path
node test/audit/send-form.mjs
node test/audit/send-popup.mjs
node test/test-item-share-browser.mjs
$env:SDK_VARIANT = 'simd'
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON test/audit-send-sdk.mjs $pkg
$env:SDK_VARIANT = 'mvp'
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON test/audit-send-sdk.mjs $pkg
```

- Send 专项入口为 `test/audit-send-sdk.mjs:13-122`。使用自托管 HTTPS、8443 端口和子路径，随机合成账号与内存仓库。Fetch 在本地将双方请求还原为 Request，比较最终方法、地址、头、凭据、缓存、重定向、referrer 与 referrerPolicy。文件名用表单核验，boundary、随机密文、模拟修订时间按语义比较。纯 W测仅排除 TS 回读，T测包含所有 GET。
- 123–201 行运行 31 种文本创建响应、两种访问验证创建与编辑及移除、项目一次分享和编辑、空集合名数组与省略。比对 JSON 键集和解密后的值，验证密码证明，用锁定 SDK 打开双方创建的项目。
- 202–213 行比较 6 条上传。372–398 行用截获的 Fetch 验证 S46、S47 的不安全目标，未向其发送真实网络流量。399–413 行比较 23 种删除状态及队列隔离。`test/test-send.mjs:280-294,370-416` 核对密文解密、特殊 ID 的处理及受信续签。
- 设置 CLIENTS_ROOT 后，214–370 行通过 `test/audit/send-browser.mjs` 执行官方 TS 与锁定 WASM。33 种详情响应覆盖 23 个状态、空体、坏 JSON、断网、5 种非预期 MIME 与两种字段冲突，检查 401 重建、401/403 失效回调和最终 SDK 解密结果。另有 6 对常规与 15 对异常详情的创建和编辑、损坏可选文件名、16 次解除验证、5 条取消或回滚和两种工厂的跨实例对照。状态提供器为内存实现。
- `test/audit/send-errors.mjs:19-89` 通过内置浏览器 WASM 逐项模拟 400、401、403、404、409、412、413、415、422、429、500、502、503、504 与断网，共 75 个异常样例。直传、续签、删除与 Cipher 回收站的 `apiFailed` 仅保留请求方法、API 路径和数字状态，断网为 0，预登录统一 `preloginFailed`。另验自托管端口与 Unicode 子路径、带特殊字符的文件 ID、202 和 multipart 文件内容类型。外部存储首次拒绝后续签成功、第二次网络中断的原始错误可包含完整签名，U:5-22 已在解析地址及 Fetch 异常时阻止原文上抛。测试检查传往上层的错误消息、参数与栈均无合成敏感标记。
- 未触达真实 API、Azure、用户账号或实际签名链接。没有动态执行完整官方 Angular 弹窗、跨上下文后台、V2 用户加密、推送服务、全部浏览器隐私模式、数百 MiB 内存上限和所有可选嵌套畸形值。公共认证、设备识别及回环浏览器的结论受主报告验证范围约束。

- `test/audit/send-form.mjs` 使用 jsdom 驱动 Lite 的真实表单和写入模型。12 组覆盖文本、文件、策略期限、联动日期、旧期限延长确认、空备注与恢复入口。按 UTC、America/New_York、Asia/Shanghai、Asia/Kathmandu 四组 TZ 运行。
- `test/audit/send-popup.mjs` 在隔离 Chromium 档案中运行 `test/test-send-browser.mjs`。以两套合成登录令牌与内存记录覆盖配置、登录、主视图强制同步、Send 仅刷新本地、编辑、移除验证、工具栏文件窗口、直传、删除与策略变化。验证手动同步只刷新活动账户。`test/test-item-share-browser.mjs` 独立覆盖项目链接、重新验证、复制和撤销。两套均通过，未运行实际 Vaultwarden 集成环境。

## 专项结论

普通创建、编辑、续签与删除、两种验证移除、取消或失败回滚和写后回读的网络流程均已按表中条件对齐。S05、S32 额外调用已删除。S40、S41 推送按范围裁剪。剩余两个差异都由异常服务响应触发。S46 拒绝非 HTTPS 存储地址，S47 不向会被规范化到错误资源的文件路径发送请求。没有据此声称所有输入下完全一致。真实存储重定向、完整官方浏览器进程及所有畸形响应的组合仍未覆盖。
