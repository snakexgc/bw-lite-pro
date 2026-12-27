# 公共层取证与逐头、逐码对照

[总览](README.md) · [认证](auth.md) · [同步](sync.md) · [保险库](vault.md) · [Send](send.md)

下列矩阵是每个端点明细的组成部分。T 为浏览器 TypeScript ApiService.send，I 为该服务的 Identity 专用请求，J / E 分别为锁定 SDK 的 JSON / 空返回 API。业务表明确的专用路径优先，尤其 Azure、RP 和导航。行号指审计时工作树。O 相对 clients，C 相对 O/libs/common/src，R 相对 SDK 源码的 crates，L 相对 bw-lite-pro。行号后的范围包含相应函数或调用点。

## 1. 从浏览器到 Fetch

- O/apps/browser/src/background/main.background.ts:832–859,986–997,1349–1378,1999 注册浏览器平台服务、ApiService 与同步服务。T 经 C/services/api.service.ts:1435–1514 → :1516–1529,1546–1619 构造 Request → :1122–1139,1178–1188 覆盖平台头、执行中间件链、nativeFetch。浏览器路径未找到注册修改这些调用的 addMiddleware。I 见 :151–211,1306–1391，不能直接套用 T。L/platform/transport.js:7–16,33–52，L/auth/session.js:27–149。
- O/apps/browser/config/base.json:4，O/apps/browser/src/platform/services/sdk/browser-sdk-load.service.ts:12–35 → C/platform/services/sdk/wasm-simd.ts:30–52 选择浏览器 SIMD 或 MVP。商业打包 O/bitwarden_license/bit-browser/webpack.config.js:23–64 别名替换。C/platform/services/sdk/default-sdk.service.ts:67–79,90–104,211–254,297–304,350–359 与 default-sdk-client-factory.ts:14–18 区分未登录和用户实例。令牌由客户端提供。包 index.js:1–9 → bitwarden_wasm_internal_bg.js（普通版 :11072–11077,11578 附近的 fetch / Request 绑定）。
- R/bitwarden-wasm-internal/src/client.rs:31–54、R/bitwarden-wasm-internal/src/platform/token_provider.rs:37 起 → R/bitwarden-core/src/client/builder.rs:133–198,249–299、R/bitwarden-core/src/client/client_settings.rs:75–99,111–145 与 R/bitwarden-core/src/auth/auth_tokens.rs:83–107 → 各生成 API → R/bitwarden-api-base/src/client.rs:37–49, request.rs:6–70, util.rs:35 附近。Cargo.lock:5406–5408 锁 reqwest 0.13.5。WASM 走 Fetch。原生目标的超时不适用于此分支。Lite 的真实 SDK 通道见 L/platform/sdk.js:1–80、L/auth/session.js:61–99、send/operations.js:157–164、send/upload.js:43–51。其余 J/E 通过 L/platform/transport.js:19–31、L/auth/session.js:100–149 适配。TS 预登录由 post 读取。详见 [运行时 SDK](sdk.md)。
- 注册库方法本身不能证明调用。各业务章单列入口、开关和未接通路径。下列结论只继承到已接通的请求。没有用其他端的 API 列表作浏览器基线。

## 2. 环境与 URL

C/platform/services/default-environment.service.ts:88–131,340–350,405–423,441–459,476–490（即 clients/libs/common/src 下的该文件）。L/platform/environment.js:17–41、L/auth/session.js:86–94。比较相同站点配置，端点表的路径均相对服务根。未写版本段的路径不加版本、不加尾斜杠，保持原有小写、连字符和下划线。

|配置|官方 API / Identity / Web Vault|轻量版|结论|
|---|---|---|---|
|US|https://api.bitwarden.com · https://identity.bitwarden.com · https://vault.bitwarden.com|对应根 vault 主机匹配|相同|
|EU|https://api.bitwarden.eu · https://identity.bitwarden.eu · https://vault.bitwarden.eu|同规则|相同|
|Gov|https://api.bitwarden-gov.com · https://identity.bitwarden-gov.com · https://vault.bitwarden-gov.com|同规则|相同|
|自托管 https://example.test:9443/团队/bw/|单根下 /api、/identity，允许独立服务设置|URL 标准化后保留 :9443 和 /%E5%9B%A2%E9%98%9F/bw，去末尾斜杠，追加上述服务后缀|单根相符。没有分别配置的入口|
|无 scheme、非默认端口、带子路径的云主机|环境可补 https、选择预置区域或自定义服务|需绝对地址。规范化后仅精确云根匹配，非默认端口、子目录视为自托管|条件不同|
|HTTP|T / I 非 dev 的 fetch 拒绝非 https。J/E 不经过此守卫|只允许明确回环，拒绝远程明文、用户名密码、查询、片段、反斜线与控制字符|不同。未推断所有 SDK 入口都能配置 HTTP|

T 的 buildSafeApiRequestUrl 拆查询、查遍历标记、解码后规范化路径，见 C/platform/misc/utils.ts:27–48,716–779。Lite 的 API 包装校验 origin 和 pathname 前缀，限定以单斜杠开始，另在各调用点约束 ID。两者对异常层叠编码的拒绝集合不能视作相同。业务固定 GET 不自动附加参数。SDK 文件 ID 和存储签名的编码另见 Send。不要解码后重组签名查询。浏览器自身可规范化主机大小写、默认端口、Unicode 和路径。导航的 # 片段不会成为 HTTP 请求目标。

## 3. 请求头与请求选项

“有”指应用主动设置，不据此断言服务端必填。值由应用逻辑决定，浏览器保留最终控制权。同名头不比较大小写、无语义的顺序和边界随机值。

|头或选项|官方 T / I|官方 J / E|轻量版修后及差异|
|---|---|---|---|
|Authorization|仅已认证 T，Bearer + 空格 + 当前 access，I 无|生成操作要求认证时令牌提供者注入，匿名无|同分支。外部存储与 RP 不经用户 API 层|
|Content-Type|对象 application/json; charset=utf-8，I 表单 application/x-www-form-urlencoded; charset=utf-8，空体不加|JSON 为 application/json，multipart 自动边界，文件见专表|L/auth/session.js:100–111，transport.js:33–41 相同类型|
|Accept|T 有返回体才设 application/json，I 独立处理见认证|不主动要求 JSON|对齐。有些空请求最终可见浏览器 */*|
|Device-Type|枚举的十进制文本，I 同平台|SDK 映射|L/platform/environment.js:5–15，transport.js:22–29，见下|
|Device-Identifier|匿名 T 用全局 appId，已登录 T 无。I 密码登录的设备在表单内，刷新无设备字段|构造设置提供则有，含登录后的操作|登录或已认证会话缺值时加锁补建同一安装 ID，独立调用未提供时不发|
|Bitwarden-Client-Name|browser|正常扩展 browser，回退为 SDK 时无|同。O/libs/client-type/src/index.ts:3–6|
|Bitwarden-Client-Version|manifest 所取版本，此树 2026.12.0|由 SDK 设置传入|原仓库 L/platform/environment.js:3 常量亦为 2026.12.0，Lite 自身 0.2.7。取值规则不同|
|Bitwarden-Package-Type|平台名 + 空格 + Extension|未注入 package|相同，未知 UA 除外|
|Auth-Email|密码 grant、普通 T 及刷新均无|无|无。邮箱在相应表单或 JSON 内|
|Is-Prerelease|T 的 prereleaseBuild 为真设 1，O/apps/browser/config/beta.json:3。I 独立构建|无|无，稳定构建相同|
|Cache-Control / Pragma|GET 明设 no-store / no-cache，非 GET 无此公共头|无此公共头|同。浏览器仍可自行加头|
|User-Agent|浏览器未传 customUserAgent|来自 navigator.userAgent|Lite SDK 分支现亦请求设此头，是否采用由浏览器控制|
|Cookie|应用不构造，credentials include|应用不构造，默认 same-origin|同选项。不能据此认定一定无 Cookie|
|Origin / Referer / Host / Content-Length / Accept-Encoding / Sec-Fetch-*|浏览器决定|浏览器决定|无应用伪造。RP 有单独 no-referrer|
|mode / redirect / referrer / referrerPolicy|默认 cors / follow / about:client / 空策略|捕获的 Request 同左|同，独立导航不套用本表|
|cache / credentials|no-store / include，C/services/api.service.ts:1561–1569,1693–1697|default / same-origin|同|
|超时、取消、CORS|公共层未显式配置 HTTP 截止时间，失败冒泡|WASM 路径无原生客户端超时保证|公共层无主动定时中止，配置等待和弹窗超时不等于取消请求。扩展 host 权限、浏览器网络策略和服务端响应共同影响跨域结果|

O/apps/browser/src/platform/services/platform-utils/browser-platform-utils.service.ts:25–54,60–137,195–197,208–210,223,337–356，C/enums/device-type.enum.ts:3–32、C/platform/abstractions/sdk/sdk.service.ts:53–107。按特异性依次识别 Firefox 3、DuckDuckGo 27、Opera 4、Edge 5、Vivaldi 19、Chrome 2、Safari 20。DuckDuckGo 在此版本 SDK 无对应映射，回退 21 且省略名称。七组合成 UA 见 test/audit/reference.mjs:67–77,142–152。没有在七种实机上逐一抓包。

设备 ID 是安装级状态，跨账户复用。C/platform/services/app-id.service.ts:6–30，C/platform/misc/utils.ts:428–433 的 UUID 生成与 L/popup/login.js:66,167 → L/auth/account-state.js:137–145 的 crypto.randomUUID 来源不同。不能为匹配随机值削弱随机源。L/auth/account-state.js:90–91 单次会话缓存读取。

T 使用 JSON.stringify，undefined 对象成员缺失，null 保留，数组顺序保留，时间和默认值取决于模型。I 使用 encodeURIComponent 逐对拼接，空格 %20，字面 + 为 %2B，UTF-8 百分号编码。J 是生成模型 serde 序列化，Lite 的非 WASM 分支手动组装 JSON，逐字段见各章。multipart 不手写 boundary。只比较解析后的部件和原始负载语义。

## 4. 逐状态码矩阵

T+ 指登录且 hasResponse，T0 指无响应模型或匿名（匿名有响应仍按 MIME 解码）。T 成功值只在 hasResponse 时读取。J 必须通过 MIME、JSON 和目标类型三关，E 忽略成功体。I 的 400 挑战等按认证专表。下表是客户端**收到该状态时**的逻辑。所有模拟状态由测试给定，未用生产服务器观察实际返回分布。SDK 表仅针对生成 API，不套用到 Azure。

|传给调用者的 status|官方 T|Lite T|官方 J / E|Lite J / E|
|---|---|---|---|---|
|200|成功，按 MIME|同|解码 / 成功|同入口，模型详见分章|
|201|同 200|同|解码 / 成功|同|
|202|拒绝|拒绝|解码 / 成功|同|
|204|返回 undefined|同|空体解码失败 / 成功|同|
|301|若直接可见拒绝|同|解码 / 成功|同|
|302|若直接可见拒绝|同|解码 / 成功|同|
|303|若直接可见拒绝|同|解码 / 成功|同|
|307|若直接可见拒绝|同|解码 / 成功|同|
|308|若直接可见拒绝|同|解码 / 成功|同|
|400|错误模型|按业务取有限字段|拒绝|拒绝，错误模型有差异|
|401|仅 T+ 重建一次，最终登录态失败触发登出|仅 T+ 一次，按代际清除|拒绝，不经 T 重试|同，不经 T 登出|
|403|已登录触发登出，无重试|按代际清除|拒绝|拒绝|
|404|拒绝|拒绝|拒绝|拒绝|
|409|拒绝|拒绝，Cipher 可识别冲突|拒绝|拒绝，见保险库|
|412|拒绝|拒绝|拒绝|拒绝|
|413|拒绝|拒绝|拒绝|拒绝|
|415|拒绝|拒绝|拒绝|拒绝|
|422|拒绝|拒绝|拒绝|拒绝|
|429|限速错误，无自动等待|拒绝|拒绝|拒绝|
|500|拒绝|拒绝|拒绝|拒绝|
|502|拒绝|拒绝|拒绝|拒绝|
|503|拒绝|拒绝|拒绝|拒绝|
|504|拒绝|拒绝|拒绝|拒绝|
|其余实际 HTTP 状态|200/201/204 之外拒绝|同|400–599 拒绝，其余解码 / 成功|同范围，匿名 post 走 <400|
|网络断开 / Fetch 抛错|中断|中断|失败|失败|

T 见 C/services/api.service.ts:1466–1514,1632–1713 和 C/models/response/error.response.ts:10–30。T 不使用 response.ok 判整段 2xx。J/E 见 R/bitwarden-api-base/src/request.rs:18–70。Lite 见 L/auth/session.js:114–149、L/platform/transport.js:42–51。SDK 与 T 的判定不能互换。以上无通用 Retry-After 调度或 5xx 自动重放，业务续签、待删队列和重新同步分章列明。

|响应 Content-Type / 内容|T 200/201 有模型|J|E|
|---|---|---|---|
|application/json，含 charset|区分大小写的子串，response.json()|以 application 开始且含 json，读 bytes 后 serde|成功不读|
|application/problem+json 或 application/vnd.x+json|成功路径通常 undefined。错误路径前者有专门模型|可进入解码，不代表类型通过|同上|
|text/plain，缺头或大小写不符|undefined|拒绝，缺头按 octet-stream|同上|
|text/csv|文本|拒绝|同上|
|application/octet-stream|Blob + Content-Disposition 的 filename，默认 download|拒绝|同上|
|空 JSON、截断、格式错|抛解析错|失败|同上|
|同名字段多种拼写|C/models/response/base.response.ts:10–43 逐项回退，显式 null 优先|serde 逐模型别名、类型和必填项|无模型|

Lite T 加回 CSV、二进制分支及文件名算法。L/platform/transport.js:55–63 按原名、首字母切换、小写、大写处理缺失。L/vault/sync-response.js:22–53 另有递归标准化，冲突会失败。J 的 JS JSON 解析无法完全重现 serde 对数值范围、重复键和字节编码的检查。T 的 text/plain 错误可转 Message，Problem Details 可构造专门对象。Lite 多数只留方法、路径和状态，L/platform/http-errors.js:1–31 的 JSON 错误读取另限 256 KiB。该差异适用于所有相关行。

## 5. 令牌、并发与重定向

C/services/api.service.ts:213–224,1110–1116,1306–1391，C/auth/services/token.service.ts:171–214,979–1031，C/auth/jwt/decode-jwt-token-to-json.utility.ts:3–29。已登录 T 与 SDK 的令牌提供者均走当前用户 access 检查。接近到期按剩余秒四舍五入 <300，普通 401 重建请求时重新取令牌，不保证调用刷新。刷新成功只认 200。400 且 error 为 invalid_grant 才走刷新失效分支。其他网络或 5xx 错误不应自动注销。官方每用户共享进行中的刷新。

L/auth/session.js:12–57,100–120 与 L/auth/account-state.js:34–48,49–120。按登录记录 ID 加锁，比较服务器、protectedKey、access 与 refresh，其他上下文已轮换则复用，刷新结果 sub 不符拒写。首发和 T+ 的 401 重建均重新读取当前账户。显式刷新后独立复核 300 秒。相同上下文、存储、账户和凭据代际共享成功及失败，跨窗口的 Web Lock 只串行化请求，失败后另一窗口仍可能重试。US、EU、Gov 与自托管统一。JWT 必须带非空字符串 sub，缺数字 exp 视为到期。缺 refresh 且需要刷新时停止。没有 client_id 时表单按官方的 encodeURIComponent 产生字符串 undefined。过期判定不再回退本地 expires。SDK 401 不在此层重发。TS 写入 hasResponse 若第一次实际已落库却返回 401，两边都可能再次提交。没有额外幂等键。离线断连无法确定服务器是否已提交。

test/audit/loopback.mjs 用独立 Chromium 扩展上下文、两个临时回环端口、合成 Cookie 捕获 25 个 HTTP 到达事件。T GET 实见 no-store、no-cache、Accept JSON、无 Origin/Referer。真实 WASM soft_delete 与 JS 适配的 PUT 比较了方法、是否有正文、缓存头、Accept、Cookie、Bearer、设备标识、Origin、Referer、UA 与模式，所测项相同。两次 PUT 实见 Origin、无 Referer、Accept */*。**该环境中 include 和默认 same-origin 都观察到了 Cookie**，显式 omit 对照没有。该结果限此扩展权限、浏览器和回环配置。外部无 Bearer 不等于无站点 Cookie。参阅 [Chrome 扩展与 Cookie](https://developer.chrome.com/docs/extensions/develop/concepts/storage-and-cookies)。

301、302、303 的 POST 重定向在本次回环中变为无体 GET，307、308 保留 POST 及请求体。换端口后 Authorization 消失，同端口保留。这是浏览器 follow 的实测，与 Mock 直接返回 3xx 分列。不能保证凭据型表单不会随保留请求体的重定向转发。未在外站测试或证实泄露。参阅 [Fetch 的 HTTP 重定向步骤](https://fetch.spec.whatwg.org/#http-redirect-fetch)。未扩展到真实第三方 Cookie、CORS 预检、跨站分区、Firefox 或 Safari。

## 6. 公共差异登记

下表位置按本章路径前缀。修后仍保留的条件明确列出。P 级是影响上界。

|编号 / 级别 / 端点|触发及原因|官方实际行为及位置|Lite 实际行为及位置|影响、处置与回归|
|---|---|---|---|---|
|T01 P1 全部已登录 T+|首发或等待 401 时另一上下文刷新，原逻辑持旧值|C/services/api.service.ts:1471–1487,1595–1598 重读|L/auth/session.js:53–57,114–120，auth/account-state.js:93–117 已重读并限定清理代际|避免用旧值重试而清除有效会话。测中途轮换、第二次 401、403|
|T02 P1 刷新及所有认证调用|到期边界、无 exp、非 ASCII sub、跨账户响应|C/auth/services/token.service.ts:171–214,979–1031 解码、按用户记录|L/auth/session.js:12–27,44–57 已按 UTF-8、秒边界，另拒绝 sub 变化|避免错写。保留拒写，回归 299/300 秒、错误主体、并发轮换|
|T03 P2 J/E 与预登录|DuckDuckGo 与 SDK UA 设置曾套用 T|C/platform/abstractions/sdk/sdk.service.ts:53–107，R/bitwarden-core/src/client/client_settings.rs:75–145|L/platform/transport.js:19–31 已对齐 21、名称及 UA|可能影响定向配置。七种 UA 比对，再补实机|
|T04 P2 T+/J 响应|MIME、JSON 别名、错误模型|C/services/api.service.ts:1492–1514,1632–1679，R/bitwarden-api-base/src/request.rs:18–70|L/auth/session.js:120–149，platform/http-errors.js:1–31，platform/transport.js:55–63。已补二进制、CSV 和部分别名，仍精简错误|可能失去字段或错误提示。建议按模型增加有界错误映射，回归 429、problem+json、超限与冲突|
|T05 P2 全部服务|分离域名、回环 HTTP、特殊路径|C/platform/services/default-environment.service.ts:405–490，C/services/api.service.ts:1122–1125,1516–1529|L/platform/environment.js:17–41，auth/session.js:86–94 只收单根，回环例外|部分部署不可用。保留安全校验，若支持分离服务要显式绑定来源。测端口、Unicode、子目录与非法路径|
|T06 P3 平台头|固定版本、未知浏览器和 beta|O/apps/browser/src/platform/services/platform-utils/browser-platform-utils.service.ts:25–54,195–197,337–356，C/services/api.service.ts:1583–1585|L/platform/environment.js:3–15，transport.js:7–31 常量、未知默认 Chrome、无 beta 头|当前正常稳定版取值相同，后续可能误导版本统计与功能选择。单独维护真实产品标识和可追溯兼容策略，勿伪造官方身份。测试版本漂移及未知 UA|
|T07 P2 已登录 J/E|旧存储丢失安装 ID|C/platform/services/app-id.service.ts:6–30 缺值生成|原只读，现 L/auth/account-state.js:90–91,137–145 与 popup/login.js:66,167 共享带锁补建|已修旧会话缺设备头，不轮换已有 ID。test/audit/session.mjs:33–35 测缺 ID 双会话|
|T08 INFO T/J/E|Cookie 与跨源重定向|C/services/api.service.ts:1561–1569,1693–1697，R/bitwarden-api-base/src/client.rs:37–49 使用 Fetch|L/platform/transport.js:7–31 同配置|共享风险。回归见 loopback.mjs。若只允许固定目标，另行评估拒绝重定向与存储兼容性|
