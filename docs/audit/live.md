# 专用测试账户与打包扩展实测

2026-12-23。最终验证对象为 `bw-lite-pro-0.2.7-sdk-1389-audit-4f97feff.zip`。在 Chromium 159.0.8154.6 的全新临时配置中加载解压后的 MV3 扩展，使用用户指定的自托管测试站点。扩展清单版本 0.2.7，实际创建的 WASM 客户端版本含 `e5d44db`，包版本 `0.2.0-main.1389`。ZIP 的 SHA-256 为 `4F97FEFFD51F81AD5FCF71BA5702E816AE945CB50A3F01093BCCC4DCFBE449AB`，解压后逐一核对 196 个文件与工作树相同。

**最终包实测收到 37 个响应，35 个 200、2 个 400。** 邮箱两步验证后可以登录。手动刷新、修订检查、登录条目、安全笔记和文本 Send 的实际写入与回读通过。文件 Send 在预留时被拒绝，已验证本地化错误提示，没有取得上传地址。清理后全量同步检查了 3 个新 ID，均已消失，原有 Cipher 和 Send 的 ID 并集与测试前相同。

[总览](README.md) · [端点清单](endpoints.md) · [Send 专项](send.md) · [同步专项](sync.md)

## 实测方式与计数

- 弹窗实操覆盖填写服务器、账户、密码、提交邮箱两步验证码、打开保险库及点击同步。验证码只在隔离邮箱浏览器中匹配本次目标账户的最新验证邮件，未勾选记住设备。未手动重发。页面的提示为邮箱验证，不能把这次挑战记作新设备 OTP。
- 在同一扩展页面环境调用已打包的 `vault/sync.js`、`platform/bitwarden.js`、`vault/typed-writer.js`、`vault/login-options.js` 和 `send/operations.js`，使用当前账户的会话及解锁检查。写入均使用随机标记和合成内容。未逐个点击编辑表单，表单另由离线浏览器用例验证。
- 测试驱动只放行指定测试站点和业务路径。只允许修改、清理本次创建响应给出的新 ID，检查与原始同步 ID 不冲突。邮箱浏览器与扩展浏览器分离。没有把凭据、验证码、授权头值、密钥、记录内容、真实 ID 或签名 URL 写入报告或测试夹具。
- 下表仅计最终一轮，按方法和路径合并。17 个方法与路径组合中 15 个来自产品，另有 2 个只用于合成条目的独立回读与清理。24 次产品调用加 13 次验证辅助调用合计 37 次。辅助调用不加入 27 个产品模板，也不作为官方扩展行为。响应体类型 JSON 表示 `application/json`，无类型仅表示未观测到 Content-Type。
- 邮件站点流量、扩展本地资源和之前的定位过程均不计入。应用层授权由浏览器捕获的请求头是否存在判断。没有记录浏览器附加的全部网络头、TLS 细节或流量正文。

|实际方法与脱敏路径|产品次数|辅助次数|HTTP 与响应类型|请求特征与结果|
|---|---:|---:|---|---|
|GET /api/config|2|0|200 JSON ×2|匿名带设备 ID 一次，首次同步后带授权且无设备 ID 一次|
|POST /identity/accounts/prelogin/password|1|0|200 JSON|无 Bearer，有设备 ID，JSON|
|POST /identity/connect/token|3|0|400 JSON ×1，200 JSON ×2|表单，均无 Bearer 和 Device-Identifier 头。password 触发邮箱验证，携码 password 成功，手动同步前 refresh_token 成功|
|GET /api/sync|2|3|200 JSON ×5|首次与手动各一次，两次移入回收站后各检查一次，最后检查清理状态。均有授权|
|GET /api/accounts/revision-date|1|0|200 JSON|调用非强制同步，时间戳已推进，无额外全量拉取|
|POST /api/sends/file/v2|1|0|400 JSON|带授权和设备 ID，JSON。文件预留失败，无上传、续签、回读或回滚|
|POST /api/ciphers|2|0|200 JSON ×2|登录条目与安全笔记各一次，带授权和设备 ID，JSON|
|GET /api/ciphers/{id}|0|5|200 JSON ×5|创建、修改后分别独立读回解密，登录条目另验收藏。仅测试驱动调用|
|PUT /api/ciphers/{id}|2|0|200 JSON ×2|带授权和设备 ID，JSON。核对 Unicode、URI、密码历史与隐藏字段历史|
|PUT /api/ciphers/{id}/partial|1|0|200 JSON|收藏后独立核对 favorite|
|PUT /api/ciphers/{id}/delete|2|0|200 无类型 ×2|WASM 软删除，无请求体。两条记录的 deletedDate 均已出现|
|DELETE /api/ciphers/{id}|0|2|200 无类型 ×2|只清理本轮新建并已回读确认的两条记录。未调用清空回收站|
|POST /api/sends|1|0|200 JSON|创建限时、带合成密码的文本 Send|
|GET /api/sends/{id}|3|3|200 JSON ×6|创建、编辑、移除密码各自动回读一次，测试程序另各检查一次|
|PUT /api/sends/{id}|1|0|200 JSON|更新加密文本与备注，核实密码保护保留|
|PUT /api/sends/{id}/remove-password|1|0|200 JSON|无请求体，核实移除保护且内容未变|
|DELETE /api/sends/{id}|1|0|200 无类型|WASM 删除并在最终同步确认消失|

## 两个 400 的区别

1. 首次 `password` 授权收到 400 后，`popup/login.js:197–218` 显示邮箱验证码输入框。提交验证码后授权返回 200，`popup/login.js:223–243` 进入首次同步。最终轮没有另发 `/two-factor/send-email-login` 或 `/accounts/resend-new-device-otp`。这一次观测不能证明其他挑战类型的行为。
2. 文件 Send 的 `POST /api/sends/file/v2` 收到 400。对照请求包括 `type=1`、`authType=2`、正整数 `fileLength` 和 `file.fileName`。只保留错误信息中是否出现 file 与 Premium 的分类结果，未导出原文。正式包这次返回了 `sendFilePremiumRejected`，翻译消息含 Premium 和 400。该信息不能确定具体的账户权益、服务端配置或实现版本。
3. 官方入口 `apps/browser/src/tools/popup/send-v2/send-fab/send-fab.component.ts:34–50,58–71` 及 `add-edit/send-add-edit.component.ts:253–274` 依赖账户权益。`libs/common/src/models/response/profile.response.ts:54–56`、`platform/sync/default-sync.service.ts:311–316,335–348`、`billing/services/account/billing-account-profile-state.service.ts:43–60,92–110` 对个人、组织和未过期试用进行判断。Lite `send/policy.js:11–12,21–29,46–49` 对这次同步结果允许进入文件创建。未因 400 改写权益、自动降级、切换端点或重发。
4. 官方 `libs/common/src/tools/send/services/send-api.service.ts:114–127,297–342` 与 SDK `crates/bitwarden-send/src/create_file_send.rs:137–157` 在预留失败处结束。`test/audit-send-sdk.mjs:413–430` 对官方 TS 和锁定 WASM 以及 Lite 使用相同的合成文件和模拟 400，比较最终请求、解密后的语义、文件长度和调用次数。普通和商业 SDK 各自的 SIMD、MVP 均只有一次 POST，均拒绝操作。`test/test-send.mjs:442–477` 另覆盖 9 个提示、大小限制、MIME、脱敏和不重试用例。

## HTTP 200 后的取消事件

两次软删除和一次 Send 删除都先收到 HTTP 200，随后 Playwright 发出 `net::ERR_ABORTED`。三个 SDK 调用正常返回，未重发。两次软删除都在紧随的同步里出现删除时间，Send 最终不在同步列表中。不能把取消事件计为第二次 HTTP 响应，也不能由 200 推定后续处理一定成功。

这与锁定 SDK 的无正文读取路径相符。`crates/bitwarden-api-api/src/apis/ciphers_api.rs:735–741` 和 `sends_api.rs:104–113` 走 `send_empty`，`crates/bitwarden-api-base/src/request.rs:54–70` 在非 4xx/5xx 时直接返回。`Cargo.lock:5406–5408` 锁定 reqwest 0.13.5，`src/wasm/client.rs:257–261,304`、`response.rs:22–37` 和 `mod.rs:78–80` 显示响应持有的 AbortGuard 在释放时调用 abort。这里只能将其作为源码解释，未针对单个事件追踪 WASM 析构，也未对官方签名包做相同站点的并行抓包。

## 调试轮次和清理范围

- 修复前的 `e04a3415` 包在两个独立配置中完成了两次登录。第一轮登录条目和文本 Send 已收到删除成功响应。调试时事后读取 400 正文的自动化接口阻塞，关闭该测试浏览器后改用独立配置。第二轮没有检出前一轮活动记录的随机名称标记，安全笔记也已核实删除。前两轮合计人工发起三次文件预留诊断，均为 400。没有把人工重新运行当成客户端自动重试。
- 最终包独立复测只发出一次文件预留。全程合计三次登录，创建并清理 4 条临时 Cipher 和 2 条临时文本 Send。前两轮未保留跨会话 ID，最终轮的清理证据最完整。未向第三方分发链接或验证码，临时浏览器及驱动已关闭并清理，不触碰其他记录、邮箱内容、登录通知或账户级会话历史。
- 未在测试站完成文件上传、下载、外部存储 PUT、续签、真实组织或批量导入。官方扩展未持有该测试站点的凭据。真实服务器状态与模拟客户端行为须分别解读。先前审计文档和测试站成功结果均未作为官方协议一致性的依据。
