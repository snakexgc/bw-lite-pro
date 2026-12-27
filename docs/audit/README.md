# bw lite+ 与 Bitwarden 官方浏览器扩展的 API 一致性审计

2026-12-23 · **尚未完全对齐。** 27 个运行时 HTTP 请求模板都找到了对应的官方浏览器调用链。229 个业务分支中有 192 个协议语义一致，35 个在特定条件下有差异，另有 2 个推送分支属于功能裁剪。原列出的 15 个额外 API 调用分支已经全部消除。剩余例外按触发条件分组列在第 4 节。测试通过包含对已知差异的精确复现。

**专用账户复核**　[最终包实测](live.md) 验证了登录、邮箱验证码、刷新、同步及临时读写。文件 Send 预留收到 400，错误信息提及 Premium。修复了文件预留错误提示和同一账户的部分重叠同步重试。未改变服务端权限，未宣称文件上传已通过。

[229 行端点总表](endpoints.md) · [185 项复核及剩余原因](recheck.md) · [运行时 SDK](sdk.md) · [HTTP 和状态码矩阵](transport.md) · [运行时扫描与导航](surface.md) · [测试站点记录](live.md)

## 1. 版本和范围

|项目|版本或结论|依据|
|---|---|---|
|Lite 基线|main，0.2.7，MV3，`90433cad63deb0c13257da053c2c1fbe3b3dc84d`|bw-lite-pro，manifest.json:2,5。本次修改未提交|
|官方本地基线|main，2026.12.0，`f929ca141895977d6a8eb55a95faa94326cea754`|../clients，apps/browser/package.json:3,7–18 与 apps/browser/src/manifest.json:2,5。模板为 MV2，Chrome 构建指定 MV3|
|普通 SDK|锁 `0.2.0-main.1389`，已安装 `0.2.0-main.1303`，**不一致**|package-lock.json:5129–5133、node_modules/@bitwarden/sdk-internal/package.json|
|商业 SDK|锁 `0.2.0-main.1389`，已安装 `0.2.0-main.1303`，**不一致**|package-lock.json:4993–4997、node_modules/@bitwarden/commercial-sdk-internal/package.json。商业编译替换见 bitwarden_license/bit-browser/webpack.config.js:23–64|
|实际分析 SDK|两个 1389 包均按锁文件 resolved 获取，逐个校验 tarball SHA-512 integrity 通过。两组 JS 和四份 WASM 单独固定 SHA-256|[普通包元数据](https://registry.npmjs.org/@bitwarden%2fsdk-internal/0.2.0-main.1389)、[商业包元数据](https://registry.npmjs.org/@bitwarden%2fcommercial-sdk-internal/0.2.0-main.1389)，test/audit/sdk.mjs:8–36|
|SDK 源码|两个 npm gitHead 均为 [e5d44db24d3a9f49ada86a60b374036a38903b76](https://github.com/bitwarden/sdk-internal/tree/e5d44db24d3a9f49ada86a60b374036a38903b76)，普通包 VERSION 同值，商业包无 VERSION 文件|已取得该提交的 Rust、生成客户端和测试向量。普通已安装包 VERSION 为 f2fc73b5088f9eb6a954d6993b72197b11f5c7a8，未用作行为基准。未从源码重建 WASM 证明可复现构建|
|独立端点|本轮前后均为 **27**|按服务、HTTP 方法、路径去重，含 23 个 API、2 个 Identity、1 个外部 RP、1 个动态存储。多云、自托管、动态 ID 与续签值不增加模板|
|Lite 运行时 SDK|标准包 0.2.0-main.1389，Chromium 实例版本含 e5d44db|platform/sdk.js、vendor/bitwarden-sdk。接入 5 个网络操作和 SSH 导入、生成。商业版只作对照|
|原问题进度|170 个差异中 135 个现为语义一致，35 个保留；15 个额外调用均已消除|[逐项复核](recheck.md) 同时保留中间一轮的 166 个差异、7 个额外调用。S42 另由独立实例对照补证|

审计对象是上列两份本地源码与当前未提交的 Lite 工作树。官方仓库工作区保持干净。未将本地版本推定为互联网上最新发布。扫描从打包清单、运行时入口和实际调用者展开，旧报告只用于追踪编号。官方方法只有在浏览器入口确实到达时才作为同类证据。没有用服务端是否兼容、公共库孤立方法或其他平台的行为判定一致。

|模块|分支|完全一致|语义一致|协议差异|额外调用|缺少必要调用|主动裁剪|仅 Vaultwarden|缺证|
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|[认证与配置](auth.md)|23|0|15|8|0|0|0|0|0|
|[同步与调度](sync.md)|30|0|26|4|0|0|0|0|0|
|[保险库、组织、导入、Passkey](vault.md)|129|0|108|21|0|0|0|0|0|
|[Send、项目分享与存储](send.md)|47|0|43|2|0|0|2|0|0|
|**合计**|229|0|192|35|0|0|2|0|0|

按业务场景计数。同一原因可能影响多个分支。**35 是涉及差异的分支数，涉及 8 个模板。** 例如同一类导入位置错误涉及 4 种输入、2 个密钥版本和 2 种目标选择。官方默认程序没有执行的路径也可能有保留编号，用于验证双方均不请求。旧 /accounts/profile 的 3 个触发点和 11 个用户导航场景单列，不计入 229。N02 的 Send 管理页额外导航已撤除。

“协议语义一致”只针对行内定义的触发条件、有效载荷、请求序列和已验证的结果，共用安全保护和异常边界见各专项。对共用主体冲突等条件只在首次判断位置计一次。0 个整行缺证表示已有可分类的依据，未实测的浏览器、部署、企业策略与错误组合仍明确保留。没有认定任何端点在所有情形完全一致。

## 2. 全部模板与分支对照

包含 Identity 2 个、API 23 个、外部 RP 1 个和动态存储 1 个。编号对应的详细服务、方法、分支、官方位置、Lite 位置、验证方式见[完整九列表](endpoints.md)。同一动态 URL 的首次上传与续签重试按同一模板、不同分支记录。路径均相对服务根。外部存储 URL 只展示占位符。

|服务、方法和相对路径|分支|语义一致|差异|额外|裁剪|差异编号|
|---|---:|---:|---:|---:|---:|---|
|`API GET /config`|4|4|0|0|0|—|
|`Identity POST /accounts/prelogin/password`|2|0|2|0|0|A05、A06|
|`Identity POST /connect/token`|14|8|6|0|0|A07、A08、A11、A13、A14、A16|
|`API POST /two-factor/send-email-login`|2|2|0|0|0|—|
|`API POST /accounts/resend-new-device-otp`|1|1|0|0|0|—|
|`API GET /sync`|23|19|4|0|0|Y16、Y17、Y19、Y20|
|`API GET /accounts/revision-date`|9|9|0|0|0|—|
|`API POST /ciphers`|20|18|2|0|0|V96、V97|
|`API PUT /ciphers/{id}`|41|41|0|0|0|—|
|`API POST /ciphers/create`|9|9|0|0|0|—|
|`API PUT /ciphers/{id}/share`|17|17|0|0|0|—|
|`API PUT /ciphers/{id}/shared-folders_v2`|6|6|0|0|0|—|
|`API PUT /ciphers/{id}/admin`|3|3|0|0|0|—|
|`API PUT /ciphers/{id}/shared-folders-admin`|4|4|0|0|0|—|
|`API PUT /ciphers/{id}/partial`|4|4|0|0|0|—|
|`API PUT /ciphers/{id}/delete`|4|4|0|0|0|—|
|`外部 RP GET /.well-known/webauthn`|3|0|3|0|0|V109、V110、V111|
|`API POST /ciphers/import`|16|0|16|0|0|V112、V113、V114、V115、V116、V117、V118、V119、V120、V121、V122、V123、V124、V125、V126、V127|
|`API POST /sends`|8|8|0|0|0|—|
|`API POST /sends/file/v2`|4|4|0|0|0|—|
|`API POST /sends/{id}/file/{fileId}`|2|1|1|0|0|S47|
|`存储 PUT {url}`|4|3|1|0|0|S46|
|`API GET /sends/{id}/file/{fileId}`|2|2|0|0|0|—|
|`API PUT /sends/{id}`|10|10|0|0|0|—|
|`API PUT /sends/{id}/remove-password`|2|2|0|0|0|—|
|`API DELETE /sends/{id}`|6|6|0|0|0|—|
|`API GET /sends/{id}`|9|7|0|0|2|—|

## 3. 逐端点核对及本轮改动

1. [公共 HTTP 传输](transport.md) 和 [SDK 装载及版本证据](sdk.md) 描述 US、EU、Gov、自托管子路径、逐请求头、Fetch 选项、状态码、MIME、缓存、Cookie 与重定向。SDK 和 TS 响应判定分开。
2. [认证与配置](auth.md) 描述实际登录、预取与提交、两步和设备挑战、发信与重发、刷新、账户隔离。三云及自托管统一使用 JWT，移除自托管扁平 KDF、到期时间及 client_id 备用分支。已移除 /accounts/profile 补查。
3. [修订日期和同步](sync.md) 描述首次、手动、周期、账户切换、锁定与 Passkey 触发。保留合并视图，但一次只同步活动账户，可在设置的保险库选项切换。移除弹窗重复调度、缺数据自动全量和 Send 列表刷新时的隐式同步。锁定缓存超限时加密暂存，解锁不再重复下载。
4. [条目、组织、导入和 Passkey](vault.md) 描述个人结构化与 Blob、组织转移、集合两步写入、部分更新、软删除、导入、RP 和计数器。取消写前额外同步及独立集合补交。首笔成功、第二笔失败的情况仍须告诉用户，避免重复创建。
5. [Send 和项目分享](send.md) 描述预留、直传、动态地址、续签、写后回读、验证移除及回滚。已移除额外独立副本、非官方条件导致的清理和管理页跳转。外部存储不继承保险库 Bearer，错误中不回传签名地址。
6. [扫描和导航](surface.md) 包含 196 个打包文件、152 个 JS、2 个 WASM，6 个 Fetch 位置中有 1 个本地装载、2 个 WASM 绑定。方法入口和绑定不能叠加计数。额外附上[在线记录边界](live.md)。

## 4. 仍有差异的情况与处置

下表按直接触发原因合并。详表包含官方与 Lite 的准确位置、严重程度、影响、建议和回归项目。涉及同一模块的其他历史缺陷和已修项见 [T01–08](transport.md)、[AU01–19](auth.md)、[YF01–09](sync.md)、[VI-01–14](vault.md)、[Send 问题表](send.md) 与[导航](surface.md)。

|分支|级别及证据|官方与 Lite 的分歧|处置与回归|
|---|---|---|---|
|A05、A06|P2 · AU03|TS 可把部分小数继续传递，Rust 某些负值会转为异常大的无符号数。Lite 在实际派生前拒绝|保留派生保护；测小数、负值、超范围和有效的最小参数|
|A07|P1 · AU18|官方按 sub 添加账户。Lite 同服务器同邮箱有既有记录时还校验主体，冲突不覆盖账户、不发同步|保留。测多账户、同邮箱重建用户、响应返回前切换会话|
|A08、A16|P2 · AU10|记住令牌额外绑定服务器、用户选择及当前有效代际。旧令牌撤销或轮换时后续挑战可能少带参数|避免跨域转发凭据。测相同邮箱不同服务器及轮换|
|A11、A13、A14|P2 · AU13|正常挑战提交已对照；额外验证连接器来源、窗口或挑战上下文，某些定制回调会被拒绝|保留来源校验；实测受信 Duo 和硬件 WebAuthn 仍缺证据|
|Y16、Y17|P2 · YF05|官方锁定时处理快照。Lite 无用户密钥时延后建立本地索引，解锁时应用|保留密钥隔离；测试已覆盖配额不足。浏览器重启丢失会话密钥仍须在后续正常同步恢复|
|Y19、Y20|P2 · YF04|已解锁的同代际重叠请求复用后台成功结果或失败信号。锁定、无代际、会话存储不可用和修订检查时序仍可能不同|保留冲突淘汰。Chromium 实测后台 503 后第一个弹窗请求不重试，下一次显式重试正常发出|
|V96、V97|P2 · VI-07|官方新登录使用帧地址。Lite 去掉用户信息、查询和片段，避免敏感回调进入可读摘要|保留。测认证回跳和带查询的子路径|
|V109–111|P2 · VI-07|正常相关来源 GET 已对照。IP、公共后缀等不支持的 RP 被提前拒绝|保留来源边界；测试有效跨源、错误 MIME、超时、条件式选择|
|V112–127|P1 · VI-10|策略过滤后官方仍可提交旧文件夹序号。Lite 重排关系。16 组正常载荷匹配，另 16 组策略输入均复现差异|保留重排，避免条目错放。仅验证客户端发包，未推定真实服务器会如何处理|
|S46|P2 · SEND-10|官方对非 HTTPS 存储地址会尝试 PUT，Lite 跳过该次 PUT 并尝试安全续签。含用户信息的地址已验证同样续签|不降级连接；测重签成功、失败和地址脱敏|
|S47|P2 · SEND-08|空、点段文件 ID 能把路径规范化到另一资源，Lite 在发送前拦截|保留目标校验；测空串、点段和正常特殊字符|

### 额外调用、缺失与裁剪的界限

- 原 15 个额外调用分支是 A23、Y06、Y08、Y09、Y18、Y22–27、V128、V129、S05、S32。当前这些场景没有额外调用。未再发现已支持的正常业务流程缺少必要 API 请求。该结论不排除上表列出的防护拒绝和并发失败边界。
- S40、S41 是创建和更新推送后补查，Lite 未实现完整推送通道。S42 已实际验证前后台独立实例不会跨实例自动重发 DELETE。可选密钥迁移、重置密码、SSO 等未实现功能与同一场景中的漏发分开。
- 仍有跨端点共用的差异。T04 的错误详情受限、T05 的单根 URL 和远程 HTTPS 限制、T06 的版本来源及平台识别、AU11 的跨上下文失败时序以及 YF09 的同步模型保护，均未按被引用次数重复计数。AN1–3 及 N04、N05 属于用户导航，尤其裸域名默认用 HTTPS 和用户可选择多个地址的设计仍不同。

## 5. 验证结果和限制

|验证|结果和适用范围|
|---|---|
|node test/test.mjs|退出 0。包括 token 边界、跨账户隔离、软删除、并发、锁定、活动账户、上传、断网、错误脱敏、SSH 和导入。原有测试预期按官方源码更新|
|SDK 归档和装载|runtime-sdk.mjs 两个归档与锁匹配；test/test-sdk-browser.mjs 用新扩展配置分别确认 SIMD 与 MVP 的实际版本、单次装载、匿名与认证请求、204、403|
|四种 SDK 组合|每组 test/audit/reference.mjs 189 对和 4 条官方同步序列；test/audit/auth.mjs 13 对含 1 个预期拒绝差异；test/audit-vault.mjs 覆盖 241 对请求、31 组响应模型、90 组状态和传输、35 组 RP；test/audit/import.mjs 16 组正常与 16 组受限类型对照|
|认证 TS|auth-strategy.mjs 8 组预登录，含 1 个预期小数差异；另有 13 组策略序列、3 组连接器 URL、9 组身份模型与 69 种语言|
|Send 与文件|test/audit-send-sdk.mjs 比对创建与操作、33 组回读、16 组验证移除、5 组取消或回滚、6 组上传和 23 个删除状态等；send-errors.mjs 共 75 个错误/中断样例。补充文件预留 400 的官方服务对照和 9 组 Lite 错误提示用例。send-form.mjs 四时区分别 12 组|
|真实浏览器及本机回环|Chromium 159.0.8154.6。打包后运行 SDK、导入导出、目录、编辑、登录验证和分享。另测两账户 Send、生成器及本地化。loopback.mjs 两个临时端口、25 次到达，10 组重定向和真实 WASM PUT 与适配请求的已采集项一致|
|专用测试站点|最终构建 4f97feff 在 Chromium 实测 37 次 HTTP 响应，35 个 200，2 个 400。邮箱两步验证、刷新、同步、两种 Cipher 和文本 Send 的读写清理通过。文件预留返回与 Premium 相关的 400，已验证提示，未能实测上传。辅助回读与清理次数单列于[实测报告](live.md)|

以上通过表示断言成立，包含预期差异。已用真实 TS 模块、生成的 WASM 及 Mock Fetch 比较最终目标、应用头、载荷、返回码、指定响应与调用序列。未安装运行完整官方签名包与 Lite 并排抓包。未在真实 US、EU、Gov 云、生产组织、Azure、外部身份提供商、硬件验证器和所有浏览器上验证，未确认任意服务器实际会返回的状态码，也未从 Rust 重建 WASM 做可复现构建。SDK 接入范围和发行许可说明见[专项](sdk.md)。

### 复跑方法

测试环境 Node.js 24.18.0，PowerShell。默认离线套件不要求官方仓库。额外对照需要官方目录现有 TypeScript、RxJS、esbuild 和已校验的两个 npm 包，浏览器测试需 Playwright Chromium。下列目录为本机审计临时副本，不在扩展包内。清理临时目录后，可按锁文件两条 resolved 分别下载，核对 integrity 后解压到相应 package，将上述 SDK Git 提交源树解压到 sdk。不要替换 clients/node_modules 中的版本来复跑。

```powershell
# 从 bw-lite-pro 仓库根目录运行，假设 Bitwarden clients 在同级目录
$env:CLIENTS_ROOT = (Resolve-Path '../clients').Path
$env:SDK_ROOT = Join-Path $env:TEMP 'bw-pro-audit-1389'
node test/test.mjs
node test/audit/runtime-sdk.mjs $env:CLIENTS_ROOT $env:SDK_ROOT
node test/audit/send-popup.mjs
node test/audit/inventory.mjs $env:CLIENTS_ROOT
node test/audit/loopback.mjs
node test/audit/sync-overlap.mjs "$PWD/dist/bw-lite-pro-0.2.7-sdk-1389-audit-4f97feff"
node test/audit/auth-strategy.mjs $env:CLIENTS_ROOT
node test/test-generator-browser.mjs
$oldTimeZone = $env:TZ
try {
  foreach ($zone in 'UTC','America/New_York','Asia/Shanghai','Asia/Kathmandu') {
    $env:TZ = $zone
    node test/audit/send-form.mjs
    if ($LASTEXITCODE) { throw 'Send form comparison failed' }
  }
} finally { $env:TZ = $oldTimeZone }
foreach ($name in 'sdk','login-verification','item-share','typed-items','vault-transfer','catalog') {
  node "test/test-$name-browser.mjs" "$PWD/dist/bw-lite-pro-0.2.7-sdk-1389-audit-4f97feff"
  if ($LASTEXITCODE) { throw "Browser fixture $name failed" }
}
foreach ($folder in 'package','commercial/package') {
  $env:SDK_PACKAGE = Join-Path $env:SDK_ROOT $folder
  foreach ($variant in 'simd','mvp') {
    $env:SDK_VARIANT = $variant
    node test/audit/reference.mjs $env:CLIENTS_ROOT $env:SDK_PACKAGE $variant
    if ($LASTEXITCODE) { throw 'Reference comparison failed' }
    node test/audit/auth.mjs $env:SDK_PACKAGE $variant
    if ($LASTEXITCODE) { throw 'Auth comparison failed' }
    node test/audit-vault.mjs
    if ($LASTEXITCODE) { throw 'Vault comparison failed' }
    node test/audit/import.mjs
    if ($LASTEXITCODE) { throw 'Import comparison failed' }
    node test/audit-send-sdk.mjs $env:SDK_PACKAGE
    if ($LASTEXITCODE) { throw 'Send comparison failed' }
  }
}
```

## 6. 最终判断

**端点模板及正常路径已经对照，仍达不到所有条件完全一致。** 正常测试数据下没有复现需要关闭凭据隔离或放松目标校验才能解决的请求故障。若以零差异为验收门槛，当前不能通过。同账户已有解锁代际下的同步重叠失败已可复用，仍须处理跨窗口独立刷新、首次无代际和存储受限时的时序、其他错误模型与锁定状态。对于可能泄露凭据、误归档或请求错误目标的行为，建议保留保护，逐项跟踪上游变化。

本次在 Lite 工作区直接修改，未提交、推送、签名或上架。测试包有独立文件名，SDK 使用标准版 GPL-3.0 文件并保留来源，商业构建仅作对照。
