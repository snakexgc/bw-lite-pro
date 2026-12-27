# 229 个协议分支与双侧实现

[总览](README.md) · [185 项复核](recheck.md) · [公共矩阵](transport.md) · [运行时扫描](surface.md)

代码代号和测试缩写见各组链接。路径相对于服务根，模板不重复计入云区与动态值。A23、Y06、Y08–10、Y18、Y22–27、V94–95、V128–129、S05、S32 按原方法与路径列出零请求决定（Y18 指没有重复请求）以说明已阻止或删除的请求。S40、S41 为主动裁剪。S42 描述跨实例不重发的分支。每个场景只计一次。

“站测”只表示该行至少一种输入在[最终包的专用账户实测](live.md)中到达对应请求，不能外推到同一行所有条件。A07 为首次密码提交收到邮箱挑战，S08 仅实测预留 400，未上传。预登录开关和 Cipher 密钥版本没有作为在线采集字段，未将实际请求归入具体版本行。计数时 API / TS、API / SDK 归入同一 API 服务，动态存储 URL 初次和续签后均记作同一 PUT 模板。

## [认证与配置 · 23 项](auth.md)

|编号|业务场景|服务类型|Method|路径|官方实现位置|轻量版实现位置|一致性结论|验证方式|
|---|---|---|---|---|---|---|---|---|
|A01|登录前、锁定同步后的匿名配置|API|GET|`/config`|C/platform/services/config/config-api.service.ts:13-14|K:24-51，auth/prelogin.js:37-39，vault/sync.js:181-183|协议语义一致，但存在无实质影响的实现差异|静、对、模、铬、[站测](live.md)|
|A02|同步后、切换活动账户的已解锁配置|API|GET|`/config`|B/background/runtime.background.ts:515-518|vault/sync.js:189-197，popup/vault-sync.js:29-39，F:17-83|协议语义一致，但存在无实质影响的实现差异|静、对、模、[站测](live.md)|
|A03|临时分享资格，列表、打开与提交|API|GET|`/config`|libs/tools/share/src/services/share-link.service.ts:230-256|popup/item-share.js:43-49,71,105,129，F:22-90|协议语义一致，但存在无实质影响的实现差异|静、对、模、铬|
|A04|SSH 编辑与 JSON 导入的密钥类型开关|API|GET|`/config`|libs/vault/src/services/default-ssh-import-prompt.service.ts:78-108|popup/typed-editor.js:114-115，popup/ssh-import.js:58-65，transfer/import-view.js:93-98，F:85-90|协议语义一致，但存在无实质影响的实现差异|静、对、模、铬|
|A05|密码预登录，SDK 开关关|Identity|POST|`/accounts/prelogin/password`|C/auth/password-prelogin/password-prelogin-api.service.ts:15-26|auth/prelogin.js:11-23,25-39,48-63，T:33-51|存在协议差异|静、对、模、铬、策|
|A06|密码预登录，SDK 开关开|Identity|POST|`/accounts/prelogin/password`|R/bitwarden-api-identity/src/apis/accounts_api.rs:101-117|auth/prelogin.js:37-47,54-63，platform/sdk.js:39-65|存在协议差异|静、对、模、锁、铬|
|A07|普通密码首次提交|Identity|POST|`/connect/token`|P:88-126，L:111-126，API:151-210|G:29-79,129-158，popup/accounts.js:100-111,178-186|存在协议差异|静、对、模、铬、策、[站测](live.md)|
|A08|自动带记住令牌 5|Identity|POST|`/connect/token`|L:157-176|popup/login.js:153-164,199-202,225-231，G:68-78|存在协议差异|静、对、模|
|A09|验证器 0|Identity|POST|`/connect/token`|L:101-126，A/angular/two-factor-auth/two-factor-auth.component.ts:287-342|auth/login-verification.js:4-7，G:68-78，popup/login.js:17-26,143-149|协议语义一致，但存在无实质影响的实现差异|静、对、模|
|A10|邮件码 1|Identity|POST|`/connect/token`|同 A09|G:68-78，popup/login.js:17-26,143-149|协议语义一致，但存在无实质影响的实现差异|静、对、模、策、[站测](live.md)|
|A11|个人 Duo 2|Identity|POST|`/connect/token`|同 A09，B/auth/services/extension-two-factor-auth-duo-component.service.ts:57-61|auth/login-verification.js:11-27,63-70，G:68-78|存在协议差异|静、对、铬|
|A12|YubiKey OTP 3|Identity|POST|`/connect/token`|同 A09|popup/login.js:72-80,143-149，G:68-78|协议语义一致，但存在无实质影响的实现差异|静、对、铬|
|A13|组织 Duo 6|Identity|POST|`/connect/token`|同 A11|auth/login-verification.js:4-8,11-27,63-70，G:68-78|存在协议差异|静、对、铬|
|A14|WebAuthn 7|Identity|POST|`/connect/token`|同 A09，A/angular/two-factor-auth/child-components/two-factor-auth-webauthn/two-factor-auth-webauthn.component.ts:94-105|auth/login-verification.js:49-62，G:68-78|存在协议差异|静、对、铬|
|A15|新设备 OTP|Identity|POST|`/connect/token`|P:271-278|G:78,117-120，popup/login.js:17-26,143-149|协议语义一致，但存在无实质影响的实现差异|静、对、模、策|
|A16|记住令牌同时遇到新设备挑战|Identity|POST|`/connect/token`|P:105-120,271-278，L:157-176|popup/login.js:161-169,183-190，G:68-78,89-99|存在协议差异|静、模|
|A17|常规到期前刷新|Identity|POST|`/connect/token`|API:1110-1115,1306-1389|auth/session.js:12-57，auth/account-state.js:49-119|协议语义一致，但存在无实质影响的实现差异|静、对、模|
|A18|完整同步强制刷新|Identity|POST|`/connect/token`|C/platform/sync/default-sync.service.ts:209-224|vault/sync.js:104-124，auth/session.js:27-57|协议语义一致，但存在无实质影响的实现差异|静、对、模、[站测](live.md)|
|A19|TS 首次 401 后重建时恰需刷新|Identity|POST|`/connect/token`|API:1466-1488,1595-1598|auth/session.js:53-56,100-120|协议语义一致，但存在无实质影响的实现差异|静、对、模|
|A20|首次选择邮件自动发送|API|POST|`/two-factor/send-email-login`|A/angular/two-factor-auth/child-components/two-factor-auth-email/two-factor-auth-email.component.ts:76-100,121-166|popup/login.js:35-37,121-125,214-215，G:101-115|协议语义一致，但存在无实质影响的实现差异|静、对、模|
|A21|手动重发邮件|API|POST|`/two-factor/send-email-login`|同 A20 的 sendEmail|popup/login.js:39-44,121-125，G:101-115|协议语义一致，但存在无实质影响的实现差异|静、对、模|
|A22|手动重发新设备 OTP|API|POST|`/accounts/resend-new-device-otp`|A/angular/new-device-verification/new-device-verification.component.ts:111-135|popup/login.js:39-43，G:101-104,117-120|协议语义一致，但存在无实质影响的实现差异|静、对、模|
|A23|设备与 2FA 交叉挑战，拒绝再次提交|Identity|POST|`/connect/token`|A/common/services/login-strategies/login-strategy.service.ts:209-220,257-261,273-285|G:81-128，popup/login.js:193-215|协议语义一致，但存在无实质影响的实现差异|静、模、策|

## [同步与调度 · 30 项](sync.md)

|编号|业务场景|服务类型|Method|路径|官方实现位置|轻量版实现位置|一致性结论|验证方式|
|---|---|---|---|---|---|---|---|---|
|Y01|直接密码登录成功|API|GET|`/sync`|登录:468 → D:127–175|popup/login.js:228–234 → P:71–84 → Y:114–124|协议语义一致，但存在无实质影响的实现差异|静、对、模|
|Y02|两步验证后成功|API|GET|`/sync`|登录:452 → D:209–235|popup/login.js:182–234 → Y:114–124|协议语义一致，但存在无实质影响的实现差异|静、对、模、[站测](live.md)|
|Y03|新设备验证后成功|API|GET|`/sync`|登录:157 → D:209–235|popup/login.js:182–234 → Y:114–124|协议语义一致，但存在无实质影响的实现差异|静、对|
|Y04|已登录无上次同步或时间为零|API|GET|`/sync`|D:265–268,215–222|P:42–53 → Y:103–124|协议语义一致，但存在无实质影响的实现差异|静、对、模|
|Y05|单账户手动强制同步|API|GET|`/sync`|前台:117 → D:260–263|popup/vault-list.js:32–52 → P:86–95|协议语义一致，但存在无实质影响的实现差异|静、对、模、[站测](live.md)|
|Y06|手动同步不并发其他账户|API|GET|`/sync`|前台:117，D:136 当前用户|P:23–40,86–95，popup/accounts.js:122–159|协议语义一致，但存在无实质影响的实现差异|静、模|
|Y07|正常周期，已有本地索引且到期|API|GET|`/accounts/revision-date`|后台:2313–2325 → D:265–276|background/sync.js:4–24 → Y:89–106|协议语义一致，但存在无实质影响的实现差异|静、对、模|
|Y08|非活动账户到期，不查修订|API|GET|`/accounts/revision-date`|D:136，后台:2313–2325|background/sync.js:4–10|协议语义一致，但存在无实质影响的实现差异|静、模|
|Y09|非活动账户到期，不拉全量|API|GET|`/sync`|D:136,164–175|background/sync.js:4–10 → Y:114–124|协议语义一致，但存在无实质影响的实现差异|静、模|
|Y10|打开已缓存弹窗不额外调度|API|GET|`/accounts/revision-date`|后台:2022–2030,2111–2122|popup/bootstrap.js:76–85，popup/account-views.js:41–56 → P:42–60|协议语义一致，但存在无实质影响的实现差异|静、模|
|Y11|修订日期未变或相等|API|GET|`/accounts/revision-date`|D:157–161,276–278|Y:103–113,158–165|协议语义一致，但存在无实质影响的实现差异|静、对、模、[站测](live.md)|
|Y12|修订日期变新或不可解析|API|GET|`/sync`|D:164–175,270–279|Y:103–124|协议语义一致，但存在无实质影响的实现差异|静、对、模|
|Y13|负修订日期|API|GET|`/accounts/revision-date`|D:270–278 登出回调后仍比较|Y:106–112|协议语义一致，但存在无实质影响的实现差异|静、模|
|Y14|修订读取请求失败|API|GET|`/accounts/revision-date`|D:147–162|Y:105–107|协议语义一致，但存在无实质影响的实现差异|静、对、模|
|Y15|旧 schema 或无索引不强制全量|API|GET|`/sync`|D:265–279 仅检查 lastSync 是否为空或零|P:42–60 → Y:89–124|协议语义一致，但存在无实质影响的实现差异|静、模|
|Y16|锁定时收到有效全量响应|API|GET|`/sync`|D:138–142,238–257 → 完成|Y:140–158,181–183|存在协议差异|静、模|
|Y17|暂存可用后解锁|API|GET|`/sync`|D:238–257 无此延期应用机制|P:42–53 → Y:94–101,166–178,189–197|存在协议差异|静、模|
|Y18|锁定暂存超限后解锁，不重复下载|API|GET|`/sync`|D:238–257|Y:16–46,88–100,154–161|协议语义一致，但存在无实质影响的实现差异|静、模|
|Y19|同步中同主体轮换或其他代际变化|API|GET|`/sync`|D:164–193,209–235|Y:127–144|存在协议差异|静、模|
|Y20|后台直接调用与前台请求重叠|API|GET|`/sync`|前台:35–58，D:164–193|Y:48–88,114–123,169–177,201–211|存在协议差异|静、模、铬|
|Y21|导入成功后刷新|API|GET|`/sync`|导入:804–830|transfer/import-view.js:152–160 → popup/settings.js:172|协议语义一致，但存在无实质影响的实现差异|静、模|
|Y22|生成器缺策略时补齐（已撤除自动补查）|API|GET|`/sync`|D:255–256 同步写入策略|popup/generator.js:26–31|协议语义一致，但存在无实质影响的实现差异|静、铬（缺失缓存）|
|Y23|Send 缺策略（已撤除自动补查）|API|GET|`/sync`|D:253–256，Send 章 B|popup/send.js:45–51,76–82|协议语义一致，但存在无实质影响的实现差异|静、铬（缺失缓存）|
|Y24|Send 本地列表缺失（已撤除自动补查）|API|GET|`/sync`|D:253，Send 章 B|send/view.js:88–102 → popup/send.js:76–82|协议语义一致，但存在无实质影响的实现差异|静、铬（缺失缓存）|
|Y25|Send 刷新列表仅读本地|API|GET|`/sync`|D:253，Send 章 B|send/view.js:88–102 → popup/send.js:76–82|协议语义一致，但存在无实质影响的实现差异|静、铬|
|Y26|导入前缺本地快照（已撤除自动补查）|API|GET|`/sync`|导入:804–885|popup/settings.js:173–178，transfer/import-view.js:15–30,93–99|协议语义一致，但存在无实质影响的实现差异|静、铬（缺失缓存）|
|Y27|导出前缺本地快照（已撤除自动补查）|API|GET|`/sync`|D:238–257 本地供数|popup/settings.js:173–178，transfer/export-view.js:51|协议语义一致，但存在无实质影响的实现差异|静、铬（缺失及完整缓存）|
|Y28|Passkey 创建超过 30 分钟，含无排除列表|API|GET|`/accounts/revision-date`|F2:139–151|background/passkeys.js:138 → popup/navigation.js:70–96|协议语义一致，但存在无实质影响的实现差异|静、模|
|Y29|Passkey 查找无本地命中|API|GET|`/accounts/revision-date`|F2:287–301|popup/navigation.js:70–96|协议语义一致，但存在无实质影响的实现差异|静、模|
|Y30|Passkey 候选含正计数|API|GET|`/accounts/revision-date`|F2:291–299|popup/navigation.js:70–96，popup/passkeys.js:104–126，vault/login-reader.js:68–71|协议语义一致，但存在无实质影响的实现差异|静、模|

## [保险库、组织、导入、Passkey · 129 项](vault.md)

|编号|业务场景|服务类型|Method|路径|官方实现位置|轻量版实现位置|一致性结论|验证方式|
|---|---|---|---|---|---|---|---|---|
|V01|登录 · 个人新增 V1|API / SDK|POST|`/ciphers`|F1:48–55 → S:45–66 → G:550–554|M:55–72 → L:37–85 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V02|登录 · 个人编辑 V1|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|M:55–72 → L:37–85 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V03|登录 · 个人新增 V2|API / SDK|POST|`/ciphers`|F1:48–55 → S:45–66 → G:550–554|M:55–72 → L:37–85 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V04|登录 · 个人编辑 V2|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|M:55–72 → L:37–85 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V05|登录 · 组织新增|API / SDK|POST|`/ciphers/create`|F1:48–55 → S:45–66 → G:641–650|M:55–72 → L:37–85 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V06|登录 · 组织原位编辑|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|M:55–72 → L:37–85 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V07|登录 · 个人 V1 转组织|API / SDK|PUT|`/ciphers/{id}/share`|F1:69–83 → S:325–347 → G:834–844|M:55–72 → L:37–85 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V08|登录 · 个人 V2 转组织|API / SDK|PUT|`/ciphers/{id}/share`|F1:69–83 → S:325–347 → G:834–844|M:55–72 → L:37–85 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V09|安全笔记 · 个人新增 V1|API / SDK|POST|`/ciphers`|F1:48–55 → S:45–66 → G:550–554|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V10|安全笔记 · 个人编辑 V1|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V11|安全笔记 · 个人新增 V2|API / SDK|POST|`/ciphers`|F1:48–55 → S:45–66 → G:550–554|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V12|安全笔记 · 个人编辑 V2|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V13|安全笔记 · 组织新增|API / SDK|POST|`/ciphers/create`|F1:48–55 → S:45–66 → G:641–650|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V14|安全笔记 · 组织原位编辑|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V15|安全笔记 · 个人 V1 转组织|API / SDK|PUT|`/ciphers/{id}/share`|F1:69–83 → S:325–347 → G:834–844|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V16|安全笔记 · 个人 V2 转组织|API / SDK|PUT|`/ciphers/{id}/share`|F1:69–83 → S:325–347 → G:834–844|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V17|卡片 · 个人新增 V1|API / SDK|POST|`/ciphers`|F1:48–55 → S:45–66 → G:550–554|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V18|卡片 · 个人编辑 V1|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V19|卡片 · 个人新增 V2|API / SDK|POST|`/ciphers`|F1:48–55 → S:45–66 → G:550–554|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V20|卡片 · 个人编辑 V2|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V21|卡片 · 组织新增|API / SDK|POST|`/ciphers/create`|F1:48–55 → S:45–66 → G:641–650|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V22|卡片 · 组织原位编辑|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V23|卡片 · 个人 V1 转组织|API / SDK|PUT|`/ciphers/{id}/share`|F1:69–83 → S:325–347 → G:834–844|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V24|卡片 · 个人 V2 转组织|API / SDK|PUT|`/ciphers/{id}/share`|F1:69–83 → S:325–347 → G:834–844|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V25|身份 · 个人新增 V1|API / SDK|POST|`/ciphers`|F1:48–55 → S:45–66 → G:550–554|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V26|身份 · 个人编辑 V1|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V27|身份 · 个人新增 V2|API / SDK|POST|`/ciphers`|F1:48–55 → S:45–66 → G:550–554|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V28|身份 · 个人编辑 V2|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V29|身份 · 组织新增|API / SDK|POST|`/ciphers/create`|F1:48–55 → S:45–66 → G:641–650|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V30|身份 · 组织原位编辑|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V31|身份 · 个人 V1 转组织|API / SDK|PUT|`/ciphers/{id}/share`|F1:69–83 → S:325–347 → G:834–844|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V32|身份 · 个人 V2 转组织|API / SDK|PUT|`/ciphers/{id}/share`|F1:69–83 → S:325–347 → G:834–844|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V33|SSH · 个人新增 V1|API / SDK|POST|`/ciphers`|F1:48–55 → S:45–66 → G:550–554|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V34|SSH · 个人编辑 V1|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V35|SSH · 个人新增 V2|API / SDK|POST|`/ciphers`|F1:48–55 → S:45–66 → G:550–554|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V36|SSH · 个人编辑 V2|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V37|SSH · 组织新增|API / SDK|POST|`/ciphers/create`|F1:48–55 → S:45–66 → G:641–650|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V38|SSH · 组织原位编辑|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V39|SSH · 个人 V1 转组织|API / SDK|PUT|`/ciphers/{id}/share`|F1:69–83 → S:325–347 → G:834–844|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V40|SSH · 个人 V2 转组织|API / SDK|PUT|`/ciphers/{id}/share`|F1:69–83 → S:325–347 → G:834–844|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V41|银行账户（新类型开关） · 个人新增 V1|API / SDK|POST|`/ciphers`|F1:48–55 → S:45–66 → G:550–554|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V42|银行账户（新类型开关） · 个人编辑 V1|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V43|银行账户（新类型开关） · 个人新增 V2|API / SDK|POST|`/ciphers`|F1:48–55 → S:45–66 → G:550–554|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V44|银行账户（新类型开关） · 个人编辑 V2|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V45|银行账户（新类型开关） · 组织新增|API / SDK|POST|`/ciphers/create`|F1:48–55 → S:45–66 → G:641–650|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V46|银行账户（新类型开关） · 组织原位编辑|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V47|银行账户（新类型开关） · 个人 V1 转组织|API / SDK|PUT|`/ciphers/{id}/share`|F1:69–83 → S:325–347 → G:834–844|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V48|银行账户（新类型开关） · 个人 V2 转组织|API / SDK|PUT|`/ciphers/{id}/share`|F1:69–83 → S:325–347 → G:834–844|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V49|驾照（新类型开关） · 个人新增 V1|API / SDK|POST|`/ciphers`|F1:48–55 → S:45–66 → G:550–554|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V50|驾照（新类型开关） · 个人编辑 V1|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V51|驾照（新类型开关） · 个人新增 V2|API / SDK|POST|`/ciphers`|F1:48–55 → S:45–66 → G:550–554|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V52|驾照（新类型开关） · 个人编辑 V2|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V53|驾照（新类型开关） · 组织新增|API / SDK|POST|`/ciphers/create`|F1:48–55 → S:45–66 → G:641–650|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V54|驾照（新类型开关） · 组织原位编辑|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V55|驾照（新类型开关） · 个人 V1 转组织|API / SDK|PUT|`/ciphers/{id}/share`|F1:69–83 → S:325–347 → G:834–844|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V56|驾照（新类型开关） · 个人 V2 转组织|API / SDK|PUT|`/ciphers/{id}/share`|F1:69–83 → S:325–347 → G:834–844|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V57|护照（新类型开关） · 个人新增 V1|API / SDK|POST|`/ciphers`|F1:48–55 → S:45–66 → G:550–554|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V58|护照（新类型开关） · 个人编辑 V1|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V59|护照（新类型开关） · 个人新增 V2|API / SDK|POST|`/ciphers`|F1:48–55 → S:45–66 → G:550–554|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V60|护照（新类型开关） · 个人编辑 V2|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V61|护照（新类型开关） · 组织新增|API / SDK|POST|`/ciphers/create`|F1:48–55 → S:45–66 → G:641–650|Q:78–98 → N:64–123 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V62|护照（新类型开关） · 组织原位编辑|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V63|护照（新类型开关） · 个人 V1 转组织|API / SDK|PUT|`/ciphers/{id}/share`|F1:69–83 → S:325–347 → G:834–844|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V64|护照（新类型开关） · 个人 V2 转组织|API / SDK|PUT|`/ciphers/{id}/share`|F1:69–83 → S:325–347 → G:834–844|Q:78–98 → N:64–123 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V65|登录 · 改已有集合①|API / SDK|PUT|`/ciphers/{id}`|F1:96–128 → S:76–105 → G:690–699|M:55–108 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V66|登录 · 改已有集合②|API / SDK|PUT|`/ciphers/{id}/shared-folders_v2`|F1:96–128 → S:702–724 → G:894–908|M:55–108 → O:123–145|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V67|登录 · 首次分配①|API / SDK|PUT|`/ciphers/{id}/admin`|F1:96–128 → S:76–105 → G:702–712|M:55–108 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V68|登录 · 首次分配②|API / SDK|PUT|`/ciphers/{id}/shared-folders-admin`|F1:96–128 → S:678–692 → G:875–892|M:55–108 → O:123–145|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V69|其他类型 · 改已有集合①|API / SDK|PUT|`/ciphers/{id}`|F1:96–128 → S:76–105 → G:690–699|Q:78–129 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V70|其他类型 · 改已有集合②|API / SDK|PUT|`/ciphers/{id}/shared-folders_v2`|F1:96–128 → S:702–724 → G:894–908|Q:78–129 → O:123–145|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V71|其他类型 · 首次分配①|API / SDK|PUT|`/ciphers/{id}/admin`|F1:96–128 → S:76–105 → G:702–712|Q:78–129 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V72|其他类型 · 首次分配②|API / SDK|PUT|`/ciphers/{id}/shared-folders-admin`|F1:96–128 → S:678–692 → G:875–892|Q:78–129 → O:123–145|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V73|待审登录 · 改已有集合①|API / SDK|PUT|`/ciphers/{id}`|F1:96–128 → S:76–105 → G:690–699|P:55–137 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋入口静态|
|V74|待审登录 · 改已有集合②|API / SDK|PUT|`/ciphers/{id}/shared-folders_v2`|F1:96–128 → S:702–724 → G:894–908|P:55–137 → O:123–145|协议语义一致，但存在无实质影响的实现差异|双端接口＋入口静态|
|V75|待审登录 · 首次分配①|API / SDK|PUT|`/ciphers/{id}/admin`|F1:96–128 → S:76–105 → G:702–712|P:55–137 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋入口静态|
|V76|待审登录 · 首次分配②|API / SDK|PUT|`/ciphers/{id}/shared-folders-admin`|F1:96–128 → S:678–692 → G:875–892|P:55–137 → O:123–145|协议语义一致，但存在无实质影响的实现差异|双端接口＋入口静态|
|V77|登录 · 清空文件夹或仅收藏|API / SDK|PUT|`/ciphers/{id}/partial`|C1:978–1042 → S:116–127 → G:775–786|M:27–68 → O:56–65|协议语义一致，但存在无实质影响的实现差异|双端接口、[站测](live.md)|
|V78|登录 · 改到指定文件夹|API / SDK|PUT|`/ciphers/{id}/partial`|C1:978–1042 → S:116–127 → G:775–786|M:27–68 → O:56–65|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V79|登录 · 个人移至回收站|API / SDK|PUT|`/ciphers/{id}/delete`|B1:590–593 → S:218–226 → G:735–741|U:56–74 → L:89 → A:92–97|协议语义一致，但存在无实质影响的实现差异|双端接口、[站测](live.md)|
|V80|登录 · 组织移至回收站|API / SDK|PUT|`/ciphers/{id}/delete`|B1:590–593 → S:218–226 → G:735–741|U:56–74 → L:89 → A:92–97|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V81|其他类型 · 清空文件夹或仅收藏|API / SDK|PUT|`/ciphers/{id}/partial`|C1:978–1042 → S:116–127 → G:775–786|Q:78–97 → O:56–65|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V82|其他类型 · 改到指定文件夹|API / SDK|PUT|`/ciphers/{id}/partial`|C1:978–1042 → S:116–127 → G:775–786|Q:78–97 → O:56–65|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V83|其他类型 · 个人移至回收站|API / SDK|PUT|`/ciphers/{id}/delete`|B1:590–593 → S:218–226 → G:735–741|Q:67–78 → L:89 → A:92–97|协议语义一致，但存在无实质影响的实现差异|双端接口、[站测](live.md)|
|V84|其他类型 · 组织移至回收站|API / SDK|PUT|`/ciphers/{id}/delete`|B1:590–593 → S:218–226 → G:735–741|Q:67–78 → L:89 → A:92–97|协议语义一致，但存在无实质影响的实现差异|双端接口|
|V85|待审登录 · 个人快速保存 V1|API / SDK|POST|`/ciphers`|B2:1352 → C1:923–1042 → G:550–554|P:55–137 → L:37–85 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋入口静态|
|V86|待审登录 · 个人更新 V1|API / SDK|PUT|`/ciphers/{id}`|B2:1421 → C1:923–1042 → G:690–699|P:55–137 → L:37–85 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋入口静态|
|V87|待审登录 · 个人快速保存 V2|API / SDK|POST|`/ciphers`|B2:1352 → C1:923–1042 → G:550–554|P:55–137 → L:37–85 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋入口静态|
|V88|待审登录 · 个人更新 V2|API / SDK|PUT|`/ciphers/{id}`|B2:1421 → C1:923–1042 → G:690–699|P:55–137 → L:37–85 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋入口静态|
|V89|待审登录 · 组织保存|API / SDK|POST|`/ciphers/create`|B1:452–466 → F1:48–94 → G:641–650|P:55–137 → L:37–85 → W:69–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋入口静态|
|V90|待审登录 · 组织更新|API / SDK|PUT|`/ciphers/{id}`|B1:452–466 → F1:48–94 → G:690–699|P:55–137 → L:37–85 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋入口静态|
|V91|待审登录 · 转组织|API / SDK|PUT|`/ciphers/{id}/share`|B1:452–466 → F1:48–94 → G:834–844|P:55–137 → L:37–85 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋入口静态|
|V92|包装无 cipher，失去访问权|API / SDK|PUT|`/ciphers/{id}/shared-folders_v2`|C1:1197–1230 → G:894–908|P:94–137 → O:123–145|协议语义一致，但存在无实质影响的实现差异|轻测|
|V93|返回 partialData|API / SDK|PUT|`/ciphers/{id}/shared-folders_v2`|C1:1197–1230 → G:894–908|P:94–137 → O:123–145|协议语义一致，但存在无实质影响的实现差异|静态＋轻测受限|
|V94|待审登录 · 单独补交已移除（普通）|API / SDK|PUT|`/ciphers/{id}/shared-folders_v2`|F1:101–127，无独立重放|P:94–137|协议语义一致，但存在无实质影响的实现差异|静态＋轻测零补交|
|V95|待审登录 · 单独补交已移除（管理）|API / SDK|PUT|`/ciphers/{id}/shared-folders-admin`|F1:101–127，无独立重放|P:94–137|协议语义一致，但存在无实质影响的实现差异|静态＋轻测零补交|
|V96|Passkey · 原无条目，新建① 个人 V1|API / SDK|POST|`/ciphers`|B3:325–332,471–479 → G:550–554|X:146–161 → U:35–54 → W:69–80|存在协议差异|双端接口＋静态入口|
|V97|Passkey · 原无条目，新建① 个人 V2|API / SDK|POST|`/ciphers`|B3:325–332,471–479 → G:550–554|X:146–161 → U:35–54 → W:69–80|存在协议差异|双端接口＋静态入口|
|V98|Passkey · 新条目写凭据② 个人 V1|API / SDK|PUT|`/ciphers/{id}`|D1:163–225 → G:690–699|X:162–168 → U:116–144 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋静态入口|
|V99|Passkey · 新条目写凭据② 个人 V2|API / SDK|PUT|`/ciphers/{id}`|D1:163–225 → G:690–699|X:162–168 → U:116–144 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋静态入口|
|V100|Passkey · 既有条目写入或替换凭据 个人 V1|API / SDK|PUT|`/ciphers/{id}`|D1:163–225 → G:690–699|X:162–176 → U:116–144 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋静态入口|
|V101|Passkey · 既有条目写入或替换凭据 个人 V2|API / SDK|PUT|`/ciphers/{id}`|D1:163–225 → G:690–699|X:162–176 → U:116–144 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋静态入口|
|V102|Passkey · 既有条目写入或替换凭据 组织|API / SDK|PUT|`/ciphers/{id}`|D1:163–225 → G:690–699|X:162–176 → U:116–144 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋静态入口|
|V103|Passkey · 非零计数器断言 个人 V1|API / SDK|PUT|`/ciphers/{id}`|D1:289–297,361–383 → G:690–699|popup/navigation.js:70–95 → X:108–130 → U:116–144 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋静态入口|
|V104|Passkey · 非零计数器断言 个人 V2|API / SDK|PUT|`/ciphers/{id}`|D1:289–297,361–383 → G:690–699|popup/navigation.js:70–95 → X:108–130 → U:116–144 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋静态入口|
|V105|Passkey · 非零计数器断言 组织|API / SDK|PUT|`/ciphers/{id}`|D1:289–297,361–383 → G:690–699|popup/navigation.js:70–95 → X:108–130 → U:116–144 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋静态入口|
|V106|Passkey · 编辑时移除凭据 个人 V1|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|L:45–51,76–84 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋静态入口|
|V107|Passkey · 编辑时移除凭据 个人 V2|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|L:45–51,76–84 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋静态入口|
|V108|Passkey · 编辑时移除凭据 组织|API / SDK|PUT|`/ciphers/{id}`|F1:84–94 → S:76–105 → G:690–699|L:45–51,76–84 → W:68–80|协议语义一致，但存在无实质影响的实现差异|双端接口＋静态入口|
|V109|跨站 RP · 注册|外部 RP|GET|`/.well-known/webauthn`|D:36–91,218–232 → D:107–184|Y:95–116 → passkeys/related-origins.js:4–19|存在协议差异|双端接口＋轻测触发|
|V110|跨站 RP · 断言|外部 RP|GET|`/.well-known/webauthn`|D:36–91,218–232 → D:107–184|Y:95–116 → passkeys/related-origins.js:4–19|存在协议差异|双端接口＋轻测触发|
|V111|跨站 RP · 条件式发现与选择共用校验|外部 RP|GET|`/.well-known/webauthn`|D:36–91,218–232 → D:107–184|Y:8–39,112–123 → passkeys/related-origins.js:4–19|存在协议差异|双端接口＋轻测触发|
|V112|明文 JSON · V1 · 原文件夹|API / TS|POST|`/ciphers/import`|JSON:59–95 → I/services/import.service.ts:185–215,594–607 → I1:10–12|transfer/file-reader.js:37–102 → T:47–76,107–139|存在协议差异|静态＋双端导入矩阵|
|V113|明文 JSON · V1 · 指定已有文件夹|API / TS|POST|`/ciphers/import`|JSON:59–95 → I/services/import.service.ts:185–215,594–607,805–830 → I1:10–12|transfer/file-reader.js:37–102 → T:47–76,107–139|存在协议差异|静态＋双端导入矩阵|
|V114|CSV · V1 · 原文件夹|API / TS|POST|`/ciphers/import`|CSV:37–115 → I/services/import.service.ts:185–215,594–607 → I1:10–12|transfer/csv.js:32–68 → transfer/file-reader.js:37–102 → T:47–76,107–139|存在协议差异|静态＋双端导入矩阵|
|V115|CSV · V1 · 指定已有文件夹|API / TS|POST|`/ciphers/import`|CSV:37–115 → I/services/import.service.ts:185–215,594–607,805–830 → I1:10–12|transfer/csv.js:32–68 → transfer/file-reader.js:37–102 → T:47–76,107–139|存在协议差异|静态＋双端导入矩阵|
|V116|密码加密 JSON · V1 · 原文件夹|API / TS|POST|`/ciphers/import`|PWD:57–93 → JSON:59–95 → I/services/import.service.ts:185–215,594–607 → I1:10–12|transfer/file-reader.js:37–102 → T:47–76,107–139|存在协议差异|静态＋双端导入矩阵|
|V117|密码加密 JSON · V1 · 指定已有文件夹|API / TS|POST|`/ciphers/import`|PWD:57–93 → JSON:59–95 → I/services/import.service.ts:185–215,594–607,805–830 → I1:10–12|transfer/file-reader.js:37–102 → T:47–76,107–139|存在协议差异|静态＋双端导入矩阵|
|V118|账户加密 JSON · V1 · 原文件夹|API / TS|POST|`/ciphers/import`|ENC:112–139 → I/services/import.service.ts:185–215,594–607 → I1:10–12|transfer/file-reader.js:37–102 → T:47–76,107–139|存在协议差异|静态＋双端导入矩阵|
|V119|账户加密 JSON · V1 · 指定已有文件夹|API / TS|POST|`/ciphers/import`|ENC:112–139 → I/services/import.service.ts:185–215,594–607,805–830 → I1:10–12|transfer/file-reader.js:37–102 → T:47–76,107–139|存在协议差异|静态＋双端导入矩阵|
|V120|明文 JSON · V2 · 原文件夹|API / TS|POST|`/ciphers/import`|JSON:59–95 → I/services/import.service.ts:185–215,594–607 → I1:10–12|transfer/file-reader.js:37–102 → T:47–76,107–139|存在协议差异|静态＋双端导入矩阵|
|V121|明文 JSON · V2 · 指定已有文件夹|API / TS|POST|`/ciphers/import`|JSON:59–95 → I/services/import.service.ts:185–215,594–607,805–830 → I1:10–12|transfer/file-reader.js:37–102 → T:47–76,107–139|存在协议差异|静态＋双端导入矩阵|
|V122|CSV · V2 · 原文件夹|API / TS|POST|`/ciphers/import`|CSV:37–115 → I/services/import.service.ts:185–215,594–607 → I1:10–12|transfer/csv.js:32–68 → transfer/file-reader.js:37–102 → T:47–76,107–139|存在协议差异|静态＋双端导入矩阵|
|V123|CSV · V2 · 指定已有文件夹|API / TS|POST|`/ciphers/import`|CSV:37–115 → I/services/import.service.ts:185–215,594–607,805–830 → I1:10–12|transfer/csv.js:32–68 → transfer/file-reader.js:37–102 → T:47–76,107–139|存在协议差异|静态＋双端导入矩阵|
|V124|密码加密 JSON · V2 · 原文件夹|API / TS|POST|`/ciphers/import`|PWD:57–93 → JSON:59–95 → I/services/import.service.ts:185–215,594–607 → I1:10–12|transfer/file-reader.js:37–102 → T:47–76,107–139|存在协议差异|静态＋双端导入矩阵|
|V125|密码加密 JSON · V2 · 指定已有文件夹|API / TS|POST|`/ciphers/import`|PWD:57–93 → JSON:59–95 → I/services/import.service.ts:185–215,594–607,805–830 → I1:10–12|transfer/file-reader.js:37–102 → T:47–76,107–139|存在协议差异|静态＋双端导入矩阵|
|V126|账户加密 JSON · V2 · 原文件夹|API / TS|POST|`/ciphers/import`|ENC:112–139 → I/services/import.service.ts:185–215,594–607 → I1:10–12|transfer/file-reader.js:37–102 → T:47–76,107–139|存在协议差异|静态＋双端导入矩阵|
|V127|账户加密 JSON · V2 · 指定已有文件夹|API / TS|POST|`/ciphers/import`|ENC:112–139 → I/services/import.service.ts:185–215,594–607,805–830 → I1:10–12|transfer/file-reader.js:37–102 → T:47–76,107–139|存在协议差异|静态＋双端导入矩阵|
|V128|登录写入 · 本地安全版本缺失（原额外请求已移除）|API / TS|GET|`/sync`|K/mod.rs:44–53|L:59 → W:9–15|协议语义一致，但存在无实质影响的实现差异|静态＋轻测零 GET|
|V129|其他类型写入 · 本地安全版本缺失（原额外请求已移除）|API / TS|GET|`/sync`|K/mod.rs:44–53|N:97 → W:9–15|协议语义一致，但存在无实质影响的实现差异|静态＋轻测零 GET|

## [Send、项目分享与存储 · 47 项](send.md)

|编号|业务场景|服务类型|Method|路径|官方实现位置|轻量版实现位置|一致性结论|验证方式|
|---|---|---|---|---|---|---|---|---|
|S01|文本，无访问验证|API|POST|`/sends`|B → A:227 → create.rs:126-143 → G:134|L → O:93-106 → P:40-50|协议语义一致，但存在无实质影响的实现差异|静、W测、T测|
|S02|文本，新密码|API|POST|`/sends`|A:478-490 → send.rs:270-278|P:47、M:25-27|协议语义一致，但存在无实质影响的实现差异|静、W测、L测、[站测](live.md)|
|S03|文本，邮箱验证|API|POST|`/sends`|A:478-490 → send.rs:278-284|P:33-35,48|协议语义一致，但存在无实质影响的实现差异|静、W测、L测|
|S04|按策略重建停用副本|API|POST|`/sends`|C → B → A:227|F:25-33,134-136 → O:12-18|协议语义一致，但存在无实质影响的实现差异|静、L测|
|S05|未停用文本另建独立链接，双方均无此请求|API|POST|`/sends`|C:298-333|F:134-136、L:93-104、O:12-18|协议语义一致，但存在无实质影响的实现差异|静、L测|
|S06|项目快照，一次访问|API|POST|`/sends`|I:106-161 → A:443-464|I-Lite:129-150 → P:51-62|协议语义一致，但存在无实质影响的实现差异|静、W测、T测|
|S07|项目快照，不限次数|API|POST|`/sends`|I:106-161 → A:443-464|I-Lite:129-150 → P:51-62|协议语义一致，但存在无实质影响的实现差异|静|
|S08|文件预留，无验证|API|POST|`/sends/file/v2`|B → A:297 → create_file_send.rs:132-189 → G:146|O:101、P:67-72|协议语义一致，但存在无实质影响的实现差异|静、W测、L测、T测、[站测](live.md)|
|S09|文件预留，密码|API|POST|`/sends/file/v2`|A:297,478-490 → create.rs:91-116|P:47,67-72|协议语义一致，但存在无实质影响的实现差异|静|
|S10|文件预留，邮箱|API|POST|`/sends/file/v2`|A:297,478-490 → create.rs:91-116|P:48,67-72|协议语义一致，但存在无实质影响的实现差异|静|
|S11|Direct 直传|API|POST|`/sends/{id}/file/{fileId}`|A:317 → create_file_send.rs:214-259|O:110 → U:37-53|协议语义一致，但存在无实质影响的实现差异|静、W测、L测、T测|
|S12|首次 SAS 上传，有 sv|存储|PUT|`{url}`|create_file_send.rs:264-314|U:5-27|协议语义一致，但存在无实质影响的实现差异|静、W测、L测|
|S13|首次 SAS 上传，无 sv|存储|PUT|`{url}`|create_file_send.rs:302-308|U:14-22|协议语义一致，但存在无实质影响的实现差异|静、W测|
|S14|首次 PUT 返回 4xx/5xx 续签|API|GET|`/sends/{id}/file/{fileId}`|create_file_send.rs:271-278,320-333 → G:224|U:22-34,41-46,55|协议语义一致，但存在无实质影响的实现差异|静、W测、L测|
|S15|首次 PUT 断网续签|API|GET|`/sends/{id}/file/{fileId}`|create_file_send.rs:271-278,320-333|U:25-34,41-46,55|协议语义一致，但存在无实质影响的实现差异|静、W测|
|S16|续签后上传相同字节|存储|PUT|`{renewedUrl}`|create_file_send.rs:276-277|U:5-34|协议语义一致，但存在无实质影响的实现差异|静、W测、L测|
|S17|文本编辑，无验证|API|PUT|`/sends/{id}`|A:229,407-415 → edit.rs:183-229 → G:180|O:133-145 → P:40-50|协议语义一致，但存在无实质影响的实现差异|静、T测|
|S18|文本编辑，新增密码|API|PUT|`/sends/{id}`|A:407-415 → edit.rs:141-147|P:30-32,47|协议语义一致，但存在无实质影响的实现差异|静|
|S19|文本编辑，保留密码|API|PUT|`/sends/{id}`|A:407-415 → edit.rs:146|P:30-32,47|协议语义一致，但存在无实质影响的实现差异|静、W测、L测、[站测](live.md)|
|S20|文本编辑，指定邮箱|API|PUT|`/sends/{id}`|A:407-415 → edit.rs:141-147|P:33-35,48|协议语义一致，但存在无实质影响的实现差异|静、W测、L测|
|S21|文件编辑，无验证|API|PUT|`/sends/{id}`|A:430-442 → edit.rs:149-173|O:133-145 → P:63-66|协议语义一致，但存在无实质影响的实现差异|静、L测、T测|
|S22|文件编辑，新增密码|API|PUT|`/sends/{id}`|A:407-415,430-442|P:47,63-66|协议语义一致，但存在无实质影响的实现差异|静|
|S23|文件编辑，保留密码|API|PUT|`/sends/{id}`|A:407-415,430-442|P:30-32,47,63-66|协议语义一致，但存在无实质影响的实现差异|静|
|S24|文件编辑，指定邮箱|API|PUT|`/sends/{id}`|A:407-415,430-442|P:48,63-66|协议语义一致，但存在无实质影响的实现差异|静|
|S25|项目快照编辑，邮箱|API|PUT|`/sends/{id}`|A:443-464 → send.rs:601-611|P:51-62|协议语义一致，但存在无实质影响的实现差异|静、W测、L测、T测|
|S26|解除密码|API|PUT|`/sends/{id}/remove-password`|T → A:151-169 → remove_password.rs:25-40 → G:207|O:147-155|协议语义一致，但存在无实质影响的实现差异|静、W测、T测、[站测](live.md)|
|S27|解除邮箱验证|API|PUT|`/sends/{id}/remove-password`|T → A:151-169 → G:207|O:147-155|协议语义一致，但存在无实质影响的实现差异|静、W测、L测、T测|
|S28|用户删除|API|DELETE|`/sends/{id}`|C:196 或 T:324 → A:130-148 → delete.rs:27-42 → G:104|L:114-117 → O:157-164|协议语义一致，但存在无实质影响的实现差异|静、W测、L测、[站测](live.md)|
|S29|撤销项目链接|API|DELETE|`/sends/{id}`|I:220-225 → A:130-148|I-Lite:161-174 → O:157-164|协议语义一致，但存在无实质影响的实现差异|静、L测|
|S30|上传失败清理|API|DELETE|`/sends/{id}`|A:325-328,352-357|O:106-122|协议语义一致，但存在无实质影响的实现差异|静、L测、T测|
|S31|取消或锁定清理|API|DELETE|`/sends/{id}`|A:271-273,330-334|L:93-104 → U:37-56 → O:106-122|协议语义一致，但存在无实质影响的实现差异|静、L测、T测|
|S32|仅因保护或快照不符清理，双方均不发送|API|DELETE|`/sends/{id}`|A:114-128,246-257|O:51-65,106-130|协议语义一致，但存在无实质影响的实现差异|静、L测|
|S33|文本创建后回读，含复制|API|GET|`/sends/{id}`|A:127,246-257,361-365 → R|O:22-65,124-130|协议语义一致，但存在无实质影响的实现差异|静、L测、T测、[站测](live.md)|
|S34|文件成功上传后回读|API|GET|`/sends/{id}`|A:127,336,361-365 → R|O:22-65,106-125|协议语义一致，但存在无实质影响的实现差异|静、L测、T测|
|S35|项目链接生成后回读|API|GET|`/sends/{id}`|I:160-170 → A:246-257|O:22-65,124-130|协议语义一致，但存在无实质影响的实现差异|静、L测、T测|
|S36|文本编辑后回读|API|GET|`/sends/{id}`|A:125-127,246-257 → R|O:22-65,140-144|协议语义一致，但存在无实质影响的实现差异|静、L测、T测、[站测](live.md)|
|S37|文件编辑后回读|API|GET|`/sends/{id}`|同 S36|O:22-65,140-144|协议语义一致，但存在无实质影响的实现差异|静、L测、T测|
|S38|快照编辑后回读|API|GET|`/sends/{id}`|同 S36|O:22-65,140-144|协议语义一致，但存在无实质影响的实现差异|静、L测、T测|
|S39|解除验证后强制回读|API|GET|`/sends/{id}`|A:168,361-365 → R|O:22-50,151-155|协议语义一致，但存在无实质影响的实现差异|静、L测、T测、[站测](live.md)|
|S40|创建推送，本地无记录|API|GET|`/sends/{id}`|下文通知链 → fetch.rs:22-33 → G:115|无推送订阅|主动裁剪的功能|静|
|S41|更新推送，本地较旧|API|GET|`/sends/{id}`|同 S40|无推送订阅|主动裁剪的功能|静|
|S42|前台删除失败，后台同步检查独立队列，未发第二次 DELETE|API|DELETE|`/sends/{id}`|delete.rs:63-99 与下文跨实例分析|O:157-164 无跨实例重发|协议语义一致，但存在无实质影响的实现差异|静、W测、T测|
|S43|文本仅选择删除时间，过期时间随之确定|API|POST|`/sends`|下文表单日期链|F:42-58,84-92,103-107|协议语义一致，但存在无实质影响的实现差异|静、L测|
|S44|文件仅选择删除时间，过期时间随之确定|API|POST|`/sends/file/v2`|同 S43|F:42-58,84-92,103-107|协议语义一致，但存在无实质影响的实现差异|静、L测|
|S45|编辑时过期时间跟随删除时间|API|PUT|`/sends/{id}`|同 S43|F:13-16,42-58,84-92|协议语义一致，但存在无实质影响的实现差异|静、L测|
|S46|存储 URL 为非 HTTPS 或有用户信息|存储|PUT|`{url}`|create_file_send.rs:271-308|U:5-12,25-34|存在协议差异|静、W测、L测|
|S47|文件 ID 为点段或空串，直传被拦截|API|POST|`/sends/{id}/file/{fileId}`|create_file_send.rs:236-245|U:37-48|存在协议差异|静、W测、L测|

## 首轮移除的账户资料请求，不计入 229

|编号|业务场景|服务类型|Method|路径|官方实现位置|轻量版实现位置|一致性结论|验证方式|
|---|---|---|---|---|---|---|---|---|
|AX1|列表资格|API|GET|/accounts/profile|share-link.service.ts:230-256|旧 popup/item-share.js:44-64,89|轻量化扩展额外调用，已移除|静、铬|
|AX2|打开分享|API|GET|/accounts/profile|同上|旧 popup/item-share.js:123|轻量化扩展额外调用，已移除|静、铬|
|AX3|提交前|API|GET|/accounts/profile|同上|旧 popup/item-share.js:148-150|轻量化扩展额外调用，已移除|静、铬|

## 导航，不计入 229

|编号|业务场景|服务类型|Method|路径|官方实现位置|轻量版实现位置|一致性结论|验证方式|
|---|---|---|---|---|---|---|---|---|
|AN1|WebAuthn 两步|Web Vault|GET|/webauthn-fallback-connector.html|C/auth/webauthn-iframe.ts:24-47,67-73|auth/login-verification.js:30-39,49-62,154-164|存在协议差异|静、策、铬|
|AN2|Duo 个人|Web Vault|GET|/duo-redirect-connector.html|B/auth/services/extension-two-factor-auth-duo-component.service.ts:34-84|auth/login-verification.js:11-17,41-46,63-70|存在协议差异|静、策、铬|
|AN3|Duo 组织|Web Vault|GET|/duo-redirect-connector.html|同 AN2|同 AN2|存在协议差异|静、策、铬|
|AN4|恢复码|Web Vault|GET|/#/recover-2fa|A/angular/two-factor-auth/two-factor-auth.component.ts:612-616|popup/login.js:34,87-88|协议语义一致，但存在无实质影响的实现差异|静|
|AN5|组织 SSO 指引|Web Vault|GET|/|B/auth/popup/login/extension-login-component.service.ts:54-70|popup/login.js:33,193-198|主动裁剪的功能|静|
|AN6|强制改密指引|Web Vault|GET|/|A/angular/new-device-verification/new-device-verification.component.ts:166-172|同 AN5|主动裁剪的功能|静|
|N01|解锁要求改密时的链接|Web Vault|GET|环境根|B/popup/app-routing.module.ts:737–750，C/platform/sync/default-sync.service.ts:319,351–358|popup/account-views.js:33–41|主动裁剪的功能|静态|
|N02|原 Send 管理页按钮，已移除|Web Vault|GET|原环境根 + #/sends|B/tools/popup/send-v2/add-edit/send-add-edit.component.html:32–74 未见同按钮|send/form.js:128–142，popup/send.js:106–119|协议语义一致，但存在无实质影响的实现差异|静态、扫描|
|N03|Firefox 关闭内置自动填充帮助|帮助站点|GET|bitwarden.com/help/disable-browser-autofill/|B/autofill/popup/settings/autofill.component.ts:229,543–566，C/autofill/constants/index.ts:129–136|popup/browser-autofill-settings.js:34–40，autofill/browser-settings.js:99|协议语义一致，但存在无实质影响的实现差异|静态|
|N04|已存 HTTP(S) 地址|用户网站|GET|已存 URL|B/vault/popup/services/vault-popup-list-table.service.ts:351–370|popup/vault-rows.js:41–66|存在协议差异|静态|
|N05|已存地址无协议|用户网站|GET|动态补协议|C/vault/models/view/login-uri.view.ts:94–113|popup/vault-rows.js:41–66|存在协议差异|静态|
