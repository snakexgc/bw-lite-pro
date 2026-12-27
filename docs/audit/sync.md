# 修订日期、首次同步、手动及后台同步

[总览](README.md) · [公共传输、逐头与逐码矩阵](transport.md) · [认证](auth.md) · [条目和导入](vault.md) · [Send](send.md)

两个 API 模板，以下 Y01–Y30 记录请求或决定是否请求的分支。登录方式共享一次成功处理，分别列明入口。请求失败、缓存以及业务后续单列。账号级触发数按一个场景计，多账户不乘以账户数。V128/V129 原有的写入前请求已移除。A02 等配置调用、S42 待删行为同理。

## 浏览器入口与证据定位

B 相对 apps/browser/src，C 相对 libs/common/src，O 相对 clients，L 相对 bw-lite-pro。未加前缀的 JS 路径均为 Lite。

|代号|实际路径与功能|
|---|---|
|登录|B/popup/app-routing.module.ts:404,560 → O/libs/auth/src/angular/login/login.component.ts:468、two-factor-auth/two-factor-auth.component.ts:452、new-device-verification/new-device-verification.component.ts:157 → O/libs/angular/src/services/jslib-services.module.ts:2080–2081 → O/libs/auth/src/common/services/login-success-handler/default-login-success-handler.service.ts:19–27 强制同步并跳过显式刷新|
|前台|B/vault/popup/settings/vault-settings.component.ts:112–117、B/popup/services/services.module.ts:458–459 → B/platform/sync/foreground-sync.service.ts:72–113 → 同目录 sync-service.listener.ts:35–58。requestId 匹配和 30 秒等待用于消息，concatMap 逐条执行|
|后台|B/background/main.background.ts:797–798,1349–1378,1999,2022–2030,2111–2122,2313–2325 → O/libs/platform/src/background-sync/background-sync.service.ts:7,27–43。启动约 500 ms、5 分钟调度、6 小时门槛、切换至解锁账户时另查|
|F2|B/background/main.background.ts:1573–1585 → C/platform/services/fido2/fido2-authenticator.service.ts:139–151,287–301,364–386。创建早于 30 分钟阈值或无上次同步，读取无匹配或任何候选带正计数|
|导入|O/libs/importer/src/components/import.component.ts:804–833,840–885 成功后 fullSync(true)。I/sdk/sdk-importers.ts:9–13 仅注册 keepasskdbx，I 为 O/libs/importer/src。本次四类输入均走 TS 导入，此处不等待 fullSync 返回|
|D|C/platform/sync/default-sync.service.ts:127–193,196–236,238–280,282–333,351–358,493–520 的 fullSync、needsSyncing、fetchSyncResponse、processSyncResponse。后台直接重叠调用按用户共享 refresh、sync、processing，资格检查仍在共享前|
|API|C/services/api.service.ts:213–224,284–286,603–608,1435–1514。B/platform/services/platform-utils/browser-platform-utils.service.ts:208–210 支持 autofill|
|模型|C/platform/sync/sync.response.ts:11–69、C/models/response/profile.response.ts:48–96、C/models/response/base.response.ts:10–43。D:493–505 经 SDK 处理同步的密码学状态，见 SDK crates/bitwarden-crypto-sync-handler/src/crypto_sync_handler.rs:341–342。实际 HTTP 由 T 发出|
|完成|C/platform/sync/core-sync.service.ts:289–293 → B/background/runtime.background.ts:515–519 → C/platform/services/config/default-config.service.ts:42–46,129–187,247–253,273–295。成功后检查配置，解锁用用户、锁定用全局配置|
|P|L/popup/vault-sync.js:23–40,42–60,71–95，popup/bootstrap.js:29–32 读取 activeAccountId，登录时写入，设置页可指定活动账户|
|Y|L/vault/sync.js:16–46,48–124,125–178,181–212 → platform/bitwarden.js → auth/session.js:12–58,86–147 → platform/transport.js:7–16|
|本地|L/vault/sync-response.js:22–53、vault/profile.js:8–27、vault/sync-snapshot.js:11–42、vault/cache.js:57–69。配置 platform/server-features.js:17–90|

“对”表示 test/audit/reference.mjs 含同类 Request 或流程断言，未覆盖整条 UI。“模”指 test/audit/session.mjs 、test/popup/storage.mjs、test/popup/writes.mjs、test/popup/passkeys.mjs 或 test/test-sync-scheduler.mjs 等 Lite 离线测试。“铬”为打包或隔离 Chromium，Send 刷新见 test/audit/send-popup.mjs。“静”指实际代码。语义和差异分别为“协议语义一致，但存在无实质影响的实现差异”和“存在协议差异”。额外、缺少、裁剪、缺证与总表对应。分支条件外的异常在独立行评定。

## 业务分支明细

|编号|业务场景|服务类型|Method|路径|官方实现位置|轻量版实现位置|一致性结论|验证方式|
|---|---|---|---|---|---|---|---|---|
|Y01|直接密码登录成功|API|GET|/sync|登录:468 → D:127–175|popup/login.js:228–234 → P:71–84 → Y:114–124|语义一致|静、对、模|
|Y02|两步验证后成功|API|GET|/sync|登录:452 → D:209–235|popup/login.js:182–234 → Y:114–124|语义一致|静、对、模|
|Y03|新设备验证后成功|API|GET|/sync|登录:157 → D:209–235|popup/login.js:182–234 → Y:114–124|语义一致|静、对|
|Y04|已登录无上次同步或时间为零|API|GET|/sync|D:265–268,215–222|P:42–53 → Y:103–124|语义一致|静、对、模|
|Y05|单账户手动强制同步|API|GET|/sync|前台:117 → D:260–263|popup/vault-list.js:32–52 → P:86–95|语义一致|静、对、模|
|Y06|手动同步不并发其他账户|API|GET|/sync|前台:117，D:136 当前用户|P:23–40,86–95，popup/accounts.js:122–159|语义一致|静、模|
|Y07|正常周期，已有本地索引且到期|API|GET|/accounts/revision-date|后台:2313–2325 → D:265–276|background/sync.js:4–24 → Y:89–106|语义一致|静、对、模|
|Y08|非活动账户到期，不查修订|API|GET|/accounts/revision-date|D:136，后台:2313–2325|background/sync.js:4–10|语义一致|静、模|
|Y09|非活动账户到期，不拉全量|API|GET|/sync|D:136,164–175|background/sync.js:4–10 → Y:114–124|语义一致|静、模|
|Y10|打开已缓存弹窗不额外调度|API|GET|/accounts/revision-date|后台:2022–2030,2111–2122|popup/bootstrap.js:76–85，popup/account-views.js:41–56 → P:42–60|语义一致|静、模|
|Y11|修订日期未变或相等|API|GET|/accounts/revision-date|D:157–161,276–278|Y:103–113,158–165|语义一致|静、对、模|
|Y12|修订日期变新或不可解析|API|GET|/sync|D:164–175,270–279|Y:103–124|语义一致|静、对、模|
|Y13|负修订日期|API|GET|/accounts/revision-date|D:270–278 登出回调后仍比较|Y:106–112|语义一致|静、模|
|Y14|修订读取请求失败|API|GET|/accounts/revision-date|D:147–162|Y:105–107|语义一致|静、对、模|
|Y15|旧 schema 或无索引不强制全量|API|GET|/sync|D:265–279 仅检查 lastSync 是否为空或零|P:42–60 → Y:89–124|语义一致|静、模|
|Y16|锁定时收到有效全量响应|API|GET|/sync|D:138–142,238–257 → 完成|Y:140–158,181–183|存在协议差异|静、模|
|Y17|暂存可用后解锁|API|GET|/sync|D:238–257 无此延期应用机制|P:42–53 → Y:94–101,166–178,189–197|存在协议差异|静、模|
|Y18|锁定暂存超限后解锁，不重复下载|API|GET|/sync|D:238–257|Y:16–46,88–100,154–161|语义一致|静、模|
|Y19|同步中同主体轮换或其他代际变化|API|GET|/sync|D:164–193,209–235|Y:127–144|存在协议差异|静、模|
|Y20|后台直接调用与前台请求重叠|API|GET|/sync|前台:35–58，D:164–193|Y:48–88,114–123,169–177,201–211|存在协议差异|静、模、铬|
|Y21|导入成功后刷新|API|GET|/sync|导入:804–830|transfer/import-view.js:152–160 → popup/settings.js:172|语义一致|静、模|
|Y22|生成器缺策略时补齐（已撤除自动补查）|API|GET|/sync|D:255–256 同步写入策略|popup/generator.js:26–31|语义一致|静、铬（缺失缓存）|
|Y23|Send 缺策略（已撤除自动补查）|API|GET|/sync|D:253–256，Send 章 B|popup/send.js:45–51,76–82|语义一致|静、铬（缺失缓存）|
|Y24|Send 本地列表缺失（已撤除自动补查）|API|GET|/sync|D:253，Send 章 B|send/view.js:88–102 → popup/send.js:76–82|语义一致|静、铬（缺失缓存）|
|Y25|Send 刷新列表仅读本地|API|GET|/sync|D:253，Send 章 B|send/view.js:88–102 → popup/send.js:76–82|语义一致|静、铬|
|Y26|导入前缺本地快照（已撤除自动补查）|API|GET|/sync|导入:804–885|popup/settings.js:173–178，transfer/import-view.js:15–30,93–99|语义一致|静、铬（缺失缓存）|
|Y27|导出前缺本地快照（已撤除自动补查）|API|GET|/sync|D:238–257 本地供数|popup/settings.js:173–178，transfer/export-view.js:51|语义一致|静、铬（缺失及完整缓存）|
|Y28|Passkey 创建超过 30 分钟，含无排除列表|API|GET|/accounts/revision-date|F2:139–151|background/passkeys.js:138 → popup/navigation.js:70–96|语义一致|静、模|
|Y29|Passkey 查找无本地命中|API|GET|/accounts/revision-date|F2:287–301|popup/navigation.js:70–96|语义一致|静、模|
|Y30|Passkey 候选含正计数|API|GET|/accounts/revision-date|F2:291–299|popup/navigation.js:70–96，popup/passkeys.js:104–126，vault/login-reader.js:68–71|语义一致|静、模|

Y28–30 中若无上次同步则转 Y04，若更新则进 Y12。正常零计数命中不额外同步。主动选择与直接确认还受 background/passkeys.js:8–39,112–138 的约束。计数器 PUT、创建、组织权限和 RP 检查见 V 表。Y22–24、Y26–27 现均为零隐式请求。原请求目标列予以保留，便于核对先前编号。Y25 的刷新和重试只读取缓存。

### GET /accounts/revision-date

- 业务及触发见 Y07–Y14、Y28–Y30。官方 前台 / 后台 / F2 → D:260–280 → API:284–286 → T。Lite 对应入口 → Y:103–113 → T。
- 已对照 Request、模拟返回与条件序列。**协议语义一致**。错误时不再降级到全量，也不向默认调用者抛修订异常。

|核对项目|官方实现|轻量版实现|是否一致|差异说明|
|---|---|---|---|---|
|请求方式|GET|GET|是|无条件请求头校验器|
|请求地址|API + /accounts/revision-date|同|是|公共环境限制见 T05|
|Query 参数|无|无|是|不传客户端时间|
|请求头|T+ GET，Accept JSON，两个缓存头，无 Device-Identifier|同|条件一致|逐头见公共表|
|认证方式|用户 Bearer，按需刷新|同，account 记录|条件一致|T01–02|
|数据载体|空|空|是|无 Content-Type|
|数据字段|无|无|是|无时间入参|
|序列化方式|URL + headers|同|是|无 JSON、表单或二进制|
|成功返回码|200/201 依 MIME，204 得 undefined|同|是|不能等价于修订日期有效|
|错误返回码|T+，202 拒绝，401 重建一次，最终 401/403 触发登出|同范围，限定账户和代际|部分|错误对象、冒泡不同|
|响应解析|声明 number，实际直接比较并用 new Date(value)|当前同算法，取 getTime|部分|负值先失效并停止|
|重试机制|请求失败不降级到全量|同|是|非 401 不自动重试|
|网络配置|T|T|是|消息超时另计|
|后续操作|未变写本轮开始时间，变新则 refresh → sync|同正常序列|部分|锁定时比较最近暂存时间；账户移除后不写时钟|

|响应或状态|双方 HTTP 解码结果|业务后续|
|---|---|---|
|200/201，JSON 毫秒数或可解析日期字符串|原始值|小于等于上次时间则不发全量，否则进入 Y12|
|200/201，JSON null|原始 null|new Date(null) 为纪元，已有正时间则跳过|
|负值|小于零|官方 accountDeleted 回调后继续代码，Lite 删除匹配代际后返回。对于已有正时间，双方不再请求全量|
|204、200 text/plain 或 problem+json|undefined|无效日期比较为假，进入全量|
|200 JSON 空体或截断|异常|不推进 lastSync，不因解析失败发全量|
|200 CSV 或 octet-stream|文本或 {blob,fileName}|继续 JS 日期转换，不能按 JSON 成功推断|
|其他状态、网络错误|套用公共逐码矩阵 T+|D:147–162 默认返回 false，可选择抛错。Lite 返回 undefined，均不更新 lastSync 或降级到全量|

### GET /sync

- 登录、前后台、导入与按需补齐见 Y 表。官方 D:209–235 → API:603–608 → T → 模型 → D:238–257。Lite P / background/sync.js → Y:48–212 → 本地。V128/V129 已改为验证本地安全版本，见保险库章。
- 已用实际 TS getSync、离线 fullSync 调度、Lite 模拟和浏览器夹具。**存在协议差异**。

|核对项目|官方实现|轻量版实现|是否一致|差异说明|
|---|---|---|---|---|
|请求方式|GET|GET|是|不发增量请求体|
|请求地址|API + /sync|同|是|环境限制同上|
|Query 参数|浏览器 supportsAutofill 为真，无参数|无|是|公共服务的 excludeDomains=true 分支不适用|
|请求头|T+ GET，含两个缓存头、Accept JSON、平台头|同|条件一致|T05–07|
|认证方式|常规全量先显式刷新，首次跳过显式刷新，取 Bearer 仍检查过期|Y:114–124 同，已取消自托管例外|是|正常流程见 A17–19|
|数据载体|空|空|是|无 MIME|
|数据字段|无|无|是|无时间、账户 ID 或游标|
|序列化方式|Request 无 body|同|是|无自定义查询编码|
|成功返回码|200/201 按 MIME，204 传空给模型|同传输，Y:140–145 拒绝不完整快照|部分|HTTP 层接受不能证明同步成功|
|错误返回码|T+ 逐码表，拒绝 202，最终 401/403 登出|同范围|部分|错误模型及目标账户限定|
|响应解析|SyncResponse 各模型、SDK 同步状态处理|vaultResponse 与本地检查|否|见字段表|
|重试机制|后台同用户共享进行中请求，弹窗消息串行|前台按账号串行。复用重叠的后台提交，在已有解锁代际下共享失败信号|部分|首次无代际、锁定、存储失败或修订检查时点不同，见 YF04|
|网络配置|T，无 HTTP 30 秒中止|T|部分|Lite 无前台消息等待超时|
|后续操作|先检查密码学状态后逐项落库，触发配置与待删处理|验证后解锁时更新快照、预热配置，锁定时暂存|否|以下明细|

|响应字段 / 条件|官方读取与应用|Lite 读取与应用|判定|
|---|---|---|---|
|profile / id|模型:25–28 可空，D:247 实际需要 profile.id|Y:140–145 需要对象，已知 sub 时校验 id|更严格，拒绝异账户结果|
|profile.securityStamp|D:282–289 有旧值且不同则登出|Y:125–147,185–188 保存摘要，缺失拒绝覆盖，明确变化才失效|缺失路径不同|
|profile.forcePasswordReset|D:319,351–358 设强制改密原因|Y:146,185–188 移除会话并报告需要改密|功能不同|
|profile.accountKeys / privateKey / organizations(New) / providerOrganizations / providers|D:292–301,321–332 密钥、组织、供应商状态|本地 snapshot:15–24 保留解密、权限、校验所需子集|不等同全量模型|
|profile.premium、premiumFromOrganization、premiumTrialEndDate|D:311–316 更新权益|vault/sync-snapshot.js:35–39 → send/policy.js，供分享使用|详见 A、S|
|userDecryption.userKeyId、签名状态|模型:65–68，D:245–247,493–505 先运行 SDK handler|vault/profile.js:8–27，snapshot:15–16 校验 ID、签名状态和防降级|验证规则不完全等价|
|folders[] / collections[]|模型:30–38 分别 map，D:250–251|loginOptions、transferMetadata，保留本地需要的密文与权限|子集|
|ciphers[]|模型:15,40–43 未给则默认 []|Y:140–145 必须数组，snapshot:24–42 按 id 替换并清理陈旧项|防止缺字段被当作清空|
|sends[]|模型:60–63，D:253–254 写入并试待删|snapshot:39 缺值回退 []，按需解析，未建跨会话删除队列|S42 已对照前后台独立实例|
|domains.equivalentDomains / globalEquivalentDomains|模型:45–48，D:255|snapshot:29–30 过滤 excluded，组合等价域|本地投影|
|policies[] / policiesNew[]|模型:50–58、D:256|snapshot:17–18,33–37，取适用策略|子集|
|204、非预期 MIME、缺 profile、空体、JSON 错|公共矩阵，模型构造或处理失败可能被 D:178–184 捕获|无有效快照时拒绝，不因缺字段清除原账户|异常呈现不同|
|同键多种大小写|BaseResponse 按优先级读取|vault/sync-response.js:38–52 冲突拒绝|保留保护|

字段分支以 SDK/TS 类型及代码消费为依据。应用响应时不保证各底层存储写入具备跨存储事务。空数组仍是有效空快照，无法在本地辨别服务端是否误发。锁定期间暂存的是服务器同步响应，含密文和服务端可读元数据，未解密成明文保险库。


## 差异登记与回归

|编号 / 级别 / 端点|条件、官方行为与证据|Lite 实现、位置及原因|影响、处置和回归|
|---|---|---|---|
|YF01 P1 修订日期，已修|D:147–162,260–279 比较日期，负值注销，失败不降级|Y:103–113 以日期比较，默认失败停止。负值只移除匹配代际|不多发 GET。test/audit/session.mjs、test/popup/writes.mjs:46–91 覆盖负值、ISO、相等、错误与并发|
|YF02 P1 全量，保留检查|模型:11–43，D:245–249,282–289 默认缺失 ciphers 为空数组|Y:125–147 先核对主体、数组和安全戳。无法确认完整性则保留原缓存|空壳响应不应清空本地资料。test/audit/session.mjs 覆盖 204、缺项、错误主体、截断；继续测试空数组与明确戳变化|
|YF03 P2 两个 GET，已修|后台:2022–2030,2111–2122,2313–2325、前台:117、D:136 只使用活动账户|background/sync.js:4–24 启动延迟 500 ms，5 分钟周期，6 小时门槛。P:23–53,86–95 读取活动账户，失效回退首个可用账户。popup/vault-list.js:32–52 在设置页提供选择器|已移除并发全账户和打开弹窗额外刷新。其他账户保留离线列表。test/popup/storage.mjs:40–55、test/audit/active-sync.mjs 和 test/audit/send-popup.mjs 覆盖两账户、切换和锁定时后台同步|
|YF04 P2 全量，Y19、Y20|D:145–193,209–235 每次先核对修订需求，按用户共享刷新、响应和处理，前台:35–58 串行|Y:48–88,103–123,127–145,169–180,201–211，前台队列与全量同步锁分开。同一解锁代际下，重叠调用复用后台成功提交或失败记录。并发写入改变代际后丢弃旧响应|无代际、锁定或会话写入失败时不能共享失败。先前台后后台的修订探测也可能因排队跳过。保留跨代际保护。测试见下文|
|YF05 P2 全量和配置，Y16、Y17|D:238–257、完成:515–519 在锁定时处理并检查全局配置|Y:16–46,89–103,150–164,181–197 锁定无解密密钥，先存服务端响应并预热匿名配置，解锁后再验证及写本地索引。配额不足用随机 64 字节会话密钥加密封存，磁盘不保存该密钥|策略或列表的可见时间不同。暂存损坏不会立刻重发，浏览器重启可能失去暂存。需下一次有效同步。建议保留密钥隔离。test/test-sync-scheduler.mjs 测超限、定时再查修订、解锁零重复下载|
|YF06 P2 修订日期，已修|F2:139–151,287–301 过期、无候选或非零计数时同步|background/passkeys.js:138、popup/navigation.js:70–96 根据活动或已选账户预查，popup/passkeys.js:108–126 选择其他候选时保护计数器|test/popup/passkeys.mjs:174–223 覆盖零计数、正计数、混合、条件式直达、30 分钟门槛和写入失败。跨账户选择属于合并 UI 扩展|
|YF07 P2 全量，主动裁剪|D:319,351–358 设置强制改密原因|Y:146,185–188 未承接改密 UI，结束会话|需在支持的客户端完成改密。继续拒绝绕过策略，测会话清理|
|YF08 P3 全量，已修|导入:804–885、D:250–256 导入成功触发同步，列表走本地|transfer/import-view.js:142–165 成功先锁定已提交状态，异步强制同步。popup/send.js:76–82 手动列表刷新不请求全量|test/test-vault-transfer-browser.mjs:121–134 检查失败无后续、成功一次 GET。test/test-send-browser.mjs、test/audit/send-popup.mjs 测刷新及策略变化|
|YF09 P2 全量，共用响应边界|D:245–256、模型:11–69，官方用 SDK 处理密钥状态|Y:125–178、vault/sync-snapshot.js:11–42、vault/sync-response.js 保留解密、权限、策略所需字段|异常类型和重名字段的处理不同。继续补齐已消费的模型，保留身份和防降级检查，测重复键和无效密钥|

### 与登录同步相邻的可选账户维护

登录处理器 :21–25 后续可能调用 O/libs/key-management/src/user-asymmetric-key-regeneration/services/default-user-asymmetric-key-regeneration.service.ts:25–42,57–89 → SDK crates/bitwarden-user-crypto-management/src/public_key_encryption_key_pair_regeneration/regenerate.rs:51。C/key-management/encrypted-migrator/default-encrypted-migrator.ts:62–107,112–153 注册有条件迁移，参照同目录 migrations 下的 user-key-id-backfill-migration.ts:57,90、minimum-kdf-migration.ts:41,61、v2-key-rotation-migration.ts:41,58,121,138，以及 O/libs/user-crypto-management/src/user-key-rotation.service.ts:71。迁移可能再次同步。

生成客户端 SDK crates/bitwarden-api-api/src/apis/accounts_key_management_api.rs:113,175,187,199 和 accounts_api.rs:373 包含相应操作，例如 POST /accounts/key-management/regenerate-keys、/accounts/key-management/user-key-id、/accounts/key-management/rotate-user-keys。仅在满足对应账号状态及开关时才可能发生。没有证据证明每个用户都要调用。Lite 未实现这些账户维护功能，不把它们计作普通同步漏发，也未引入自动轮换或迁移写入。实际账号是否触发及每一变体的服务器结果未验证。

## 交错执行的补测

`vault/sync.js:48–88,114–123,201–211` 在排队前读取本账户的成功与失败记录。后台或前台全量刷新、拉取或应用失败时，再次核对账户、令牌、解锁密钥和代际，只向会话区域记录随机 ID、代际和调度来源。不保存异常、响应或认证数据。排队者看到本次等待期间的失败后结束，不额外刷新。下一次手动操作仍可立即重试。单独的修订查询失败不阻断强制同步。

`test/test-sync-scheduler.mjs:66–122` 模拟双向交错的网络中断、成功复用、修订探测失败和后续重试。`test/audit/sync-overlap.mjs:1–79` 在打包 Chromium 扩展中用独立的 MV3 后台和弹窗、真实 Web Locks 与合成 Fetch 验证后台 503。后台共发修订、刷新、全量各一次。第一个前台调用取得共享失败，第二个显式调用另发一次刷新和全量。两个上下文均没有连接真实账户。

Y20 仍保留差异。官方在 `needsSyncing` 后进入共享 Promise，Lite 在核对本轮修订需求前就持有同步锁。例如前台刚完成后，排队的后台可能因最后同步时间更新而省掉原本并发的修订查询。跨上下文共享失败还依赖已解锁、存在代际且 session 写入成功。统一到后台执行需保留账户切换和本地并发写入的隔离。
