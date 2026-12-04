# Bitwarden 浏览器端点核对

核对日期为 2026-12-03。浏览器参照是 `D:/gitrepo/clients` 的 `e8e22668a84ff48bb5d5f29412d5cb2f3d8e79f4`，版本 2026.12.0。该检出固定的 `@bitwarden/sdk-internal` 是 `0.2.0-main.1269`。下文从浏览器事件、表单提交和后台任务一路追踪到 TypeScript API 服务或 Rust SDK 的 HTTP 调用。项目旧文档与源代码注释均未作为协议依据。

运行时共有 **24 组固定的 HTTP 方法和路径模板，另有 1 种向存储服务的动态 PUT**。同一方法和路径只计一次，包括密码登录和刷新令牌。表中的「Cloud」表示实际使用测试账号访问美国区并检查结果，「VW」表示本地 Vaultwarden 1.37.4 服务端联测，「模拟」表示拦截 HTTP 后断言参数、响应或界面。其中 15 组固定方法与路径已通过 Cloud 测试。测试账号为免费个人账号，实际同步到 0 个成员组织、0 个可写集合。不同测试覆盖同一路径的不同分支。

## 身份、设备验证与同步

| 方法与路径 | 本扩展的触发位置、数据与界面 | 官方浏览器执行路径 | 验证 |
|---|---|---|---|
| GET API `/config` | 添加账号时按设备及 API 地址缓存预登录开关，决定使用哪种预登录传输。登录后按账号授权读取项目临时分享和 SSH ECDSA 功能开关。 | `ConfigApiService.get`、`DefaultConfigService.renewConfig` 和 `DefaultPasswordPreloginService.getPreloginData$` | Cloud、模拟 |
| GET API `/accounts/profile` | 解锁后展示分享入口前按账号授权读取一次，与 `/config` 的开关共用一小时缓存，重开弹窗复用。`premium` 或 `premiumFromOrganization` 任一为 true 才算该视图确认付费资格，再与 access token 的 `premium` claim 合并：claim 只覆盖个人订阅，组织授予的 Premium 不受它否决。确认符合条件后才显示分享按钮，其他状态不占用按钮空间。 | 官方浏览器扩展不读取；只有网页密码库的账户资料页经 `ApiService.getProfile` 调用 | 模拟、自托管官方服务器实测 |
| POST Identity `/accounts/prelogin/password` | `auth/prelogin.js` 发送规范化邮箱。读取 KDF 算法和参数，SDK 分支使用服务器 salt。参数过弱或不支持时在登录页报告错误。 | `libs/common/src/auth/password-prelogin/` 下的服务和模型，`libs/legacy-crypto/src/models/kdf-config.ts` | Cloud、VW、模拟 |
| POST Identity `/connect/token` | `auth/password-grant.js` 用表单编码发送密码派生证明、浏览器客户端及设备信息。二步验证和新设备确认回到同一入口。成功后用账号解锁参数打开密钥。`auth/session.js` 在刷新时发送 refresh token 和原客户端 ID。 | `PasswordLoginStrategy`、`token.request.ts`、`password-token.request.ts`、`ApiService.postIdentityToken/refreshAccessToken` | Cloud 密码、新设备、刷新；VW、模拟 |
| POST API `/two-factor/send-email-login` | 选择邮件验证时发送一次，可手动重发。请求含邮箱、主密码派生证明和设备标识，表单显示服务端给出的脱敏收件地址。 | `TwoFactorAuthEmailComponent.sendEmail` → `DefaultTwoFactorApiService.postTwoFactorEmail` | Chromium 模拟 |
| POST API `/accounts/resend-new-device-otp` | 新设备页面点击重发，发送邮箱和派生证明。收到的邮件码通过密码 grant 的 `newDeviceOtp` 回传。 | `NewDeviceVerificationComponent.resendOTP/submit` → `ApiService` | Cloud 邮箱重发并登录、模拟 |
| GET API `/accounts/revision-date` | `vault/sync.js` 在非强制同步且缓存可用时比较修订时间。未变时跳过下载，负值触发对应会话退出。 | `DefaultSyncService.needsSyncing` → `ApiService.getAccountRevisionDate` | Cloud、模拟 |
| GET API `/sync` | 登录后首次、手动刷新、到期的后台同步及导入成功后的刷新。同步项目、权限、网站匹配域、组织、文件夹、集合、策略、Send 及解密信息。后台每五分钟检查，六小时到期。锁定期间更新账号的主密码策略。同步回包在会话内暂存，包含加密项目和元数据，解锁后核验再更新目录。容量不足时记录需要重新同步。 | `MainBackground.fullSync`、`BackgroundSyncService`、`DefaultSyncService.fullSync/fetchSyncResponse/syncProfile` → `ApiService.getSync` | Cloud、VW、Chromium |

组织若强制现有主密码符合策略，登录、完成二步验证和离线密码解锁都会检查长度、字符与复杂度要求，必要时提示用户去 Web Vault 更新密码。

密码验证界面能切换服务器实际提供的验证器、邮箱、Duo、组织 Duo、YubiKey OTP 和 WebAuthn，支持记住设备和前导零。新设备邮件与二步验证使用独立状态。WebAuthn 和 Duo 从选定服务器的 Web Vault 打开 `/webauthn-fallback-connector.html` 和 `/duo-redirect-connector.html`。扩展核对标签页、顶层 frame、来源和路径，再把验证结果交给原登录请求。恢复链接在 Web Vault 打开 `/#/recover-2fa`。对应的官方入口是 `extension-two-factor-auth-{webauthn,duo}-component.service.ts`、`webauthn-iframe.ts` 和 `apps/web/src/connectors/`。Chromium 虚拟 USB 验证器产生的 ECDSA 签名已独立验签。Duo 回调和 YubiKey OTP 使用测试数据。

传输由 `platform/environment.js`、`platform/transport.js`、`auth/session.js` 和 `auth/account-state.js` 实现。Cloud US、EU、Gov 各使用自己的 API、Identity 和 Web Vault 域名，自托管保留路径前缀。官方浏览器 TypeScript 请求与 SDK 请求有不同的包名头、Accept、设备标识、凭据模式和状态码处理。TypeScript 的有返回值认证请求遇到 401 时重建授权并重试一次。SDK 写入不因 401、超时或网络中断而自动重放。失效令牌只注销发起请求的那一代会话。对照 `libs/common/src/services/api.service.ts` 的 `send/buildHeadersAndBody/getCredentials` 及 SDK 生成的 API 方法。 [官方预登录](../../clients/libs/common/src/auth/password-prelogin/default-password-prelogin.service.ts) · [官方 HTTP 客户端](../../clients/libs/common/src/services/api.service.ts) · [官方同步](../../clients/libs/common/src/platform/sync/default-sync.service.ts) · [后台入口](../../clients/apps/browser/src/background/main.background.ts)

## 保险库、集合与个人导入

下表的新建、内容编辑和组织共享由 `vault/cipher-request.js` 组装。个人归档属性及集合走 `vault/login-options.js`，软删除走 `vault/login-writer.js`，批量导入走 `transfer/import.js`。登录项目使用 `vault/login-writer.js`，其他七类使用 `vault/typed-writer.js`。普通编辑、网站捕获保存和组织共享各有独立的授权、修订和写入确认。官方 Rust 路径均相对于 `crates/bitwarden-vault/src/cipher/cipher_client/`，网络路径位于 `crates/bitwarden-api-api/src/apis/ciphers_api.rs`。

| 方法与 API 路径 | 本扩展的触发位置、数据与界面 | 官方浏览器执行路径 | 验证 |
|---|---|---|---|
| POST `/ciphers` | 编辑器新建个人项目，或确认保存新登录。提交类型、归属、文件夹、收藏、加密内容及封装的项目密钥。 | `DefaultCipherFormService` → `DefaultCipherSdkService.createWithServer` → `create.rs:create_cipher` | Cloud 登录、VW、七类 Chromium 模拟 |
| POST `/ciphers/create` | 选择组织和集合后新建。外层为 `{cipher,collectionIds}`，组织密钥封装项目密钥。 | 同一 `create_cipher` 的非空集合分支 → `post_create` | VW、Chromium 模拟 |
| PUT `/ciphers/{id}` | 修改项目内容、登录复核、网站通行密钥登记和计数更新。包含修订时间，保留已有附件、自定义字段和应保留的隐藏值。已知服务端修订冲突在编辑器显示“项目已更改”。 | `DefaultCipherSdkService.updateWithServer` → `edit.rs`；`cipher.rs:update_password_history` | Cloud 登录与安全笔记、VW 真实修订冲突、模拟 |
| PUT `/ciphers/{id}/partial` | 只读项目仍可更改个人收藏和文件夹。只发送这两个个人属性，重新核验回包权限。 | 表单 additional-options 的 partial-edit 分支 → `edit.rs:partial_edit_cipher` | Chromium 和请求模拟 |
| PUT `/ciphers/{id}/share` | 确认把个人项目转移给组织。以组织密钥重新封装，发送 `{cipher,collectionIds}`，按新归属读回。 | `DefaultCipherSdkService.shareWithServer` → `share_cipher.rs` | VW、Chromium 模拟 |
| PUT `/ciphers/{id}/shared-folders_v2` | 修改已有组织项目的集合。发送 `{sharedFolderIds}`，按返回权限替换缓存，失去访问时撤下旧项目。 | `DefaultCipherSdkService.saveCollectionsWithServer` → `edit.rs:update_collection` → `put_shared_folders_v_next` | 成功用请求模拟，VW 实测 404 |
| PUT `/ciphers/{id}/delete` | 用户确认后移入回收站。空请求体，成功后从活动目录和自动填充中撤下。 | `CipherAuthorizationService.canDeleteCipher$` → `DefaultCipherSdkService.softDeleteWithServer` → `delete.rs:soft_delete` | Cloud 登录与安全笔记、VW、Chromium |
| POST `/ciphers/import` | 设置中的个人保险库导入。文件或粘贴内容先预览，支持已有目标文件夹。客户端加密项目、名称和文件夹，再提交 `{ciphers,folders,folderRelationships}`。可定位到行的错误显示对应项目。成功后仅强制同步一次。 | `ImportComponent` → `ImportService.handleIndividualImport/setImportTarget/handleServerError` → `ImportApiService.postImportCiphers` | Cloud 安全笔记、VW、Chromium |

核对时还发现本项目曾向 `PUT /ciphers/{id}/collections_v2` 发送 `{collectionIds}`。该路径已从运行时代码移除。当前官方 SDK 只向 `/ciphers/{id}/shared-folders_v2` 发送集合变更。Vaultwarden 1.37.4 对此请求返回 404，扩展会提示集合更新失败，保留已有集合。如果同一编辑已经保存项目内容，提示会单独说明内容已保存。

组织及服务提供商的密钥、旧格式和 Blob v1 由 `vault/profile.js`、`vault/login-reader.js`、`vault/typed-writer.js`、`vault/cipher-blob.js` 与 `vault/security-state.js` 处理。数据按同步返回的安全版本选择格式。Cloud 测试账号返回安全版本 1，现代密文用固定向量和两个方向的加解密回归验证。

目录从 `/sync` 提取登录、安全笔记、支付卡、身份、SSH 密钥、银行账户、护照及驾照。活动、归档、回收站分组独立。详情显示该类型的字段、自定义字段、文件夹、组织、集合、附件元数据和时间。登录另有 URI 匹配、TOTP、通行密钥、密码修订时间及最多五条历史。权限决定遮挡、复制、仅编辑个人文件夹与收藏和主密码复核。PAM 受限项目只展示已授权描述符中的名称及通过校验的网站。目录读取、受限行和各类编辑由 `vault/item-catalog.js`、`vault/catalog-view.js`、`popup/vault-list.js`、`popup/vault-editor.js` 与 `popup/typed-editor.js` 负责。官方参照是 `libs/vault/src/cipher-{form,view}/`、`cipher.view.ts` 和 Rust 的 `decrypt_restricted_cipher_view`。 [官方编辑服务](../../clients/libs/vault/src/cipher-form/services/default-cipher-form.service.ts) · [官方 SDK 调用](../../clients/libs/common/src/vault/services/cipher-sdk.service.ts) · [本扩展写入模型](../vault/cipher-request.js)

OpenSSH 解码器的可重建源码和依赖锁位于 `tools/openssh`。

SSH 编辑器可本地生成 Ed25519，也可从私钥派生公钥和指纹。OpenSSH 和 PKCS#8 均支持未加密和受口令保护的输入。RSA、Ed25519 以及拥有服务端功能开关的 ECDSA P-256、P-384、P-521 使用与官方相同的类型判断。十组 PKCS#8 测试向量与固定版本官方 SDK 的实际 WASM 输出逐字节比对了公钥和指纹。浏览器测试另外覆盖口令重试、功能开关关闭和权限在导入中途撤销。

导出从已同步的个人数据本地生成 CSV、明文 JSON、账号限制加密 JSON 或文件密码加密 JSON。旧缓存缺少所需元数据时补同步一次。导入支持同一组 Bitwarden 格式。验证时从 Cloud 导入一条测试笔记，用打包插件导出带文件密码的备份，以该文件密码解开并核对笔记内容，随后编辑笔记并核对回收站状态。文件密码和备份均未写入本仓库。最终重新登录确认两条测试登录项目及一条测试笔记均在回收站，测试用文本 Send 已删除。 [官方导入服务](../../clients/libs/importer/src/services/import.service.ts) · [本扩展导入](../transfer/import.js) · [本扩展导出](../transfer/export.js)

## Send 所有者端

官方表单位于 `apps/browser/src/tools/popup/send-v2`，写入经 `DefaultSendFormService.submit`、`SendApiService.saveView` 进入 `crates/bitwarden-send/src/`。本扩展入口是 `popup/send.js`、`send/view.js` 和 `send/form.js`，数据模型、策略和传输分别在 `send/model.js`、`send/policy.js` 和 `send/upload.js`。

| 方法与路径 | 本扩展的触发位置、数据与界面 | 官方浏览器执行路径 | 验证 |
|---|---|---|---|
| POST API `/sends` | 新建文本 Send、复制为独立链接，或从符合条件的保险库项目建立只读快照。策略停用的文本 Send 可以按当前策略创建新的可用副本。加密名称、内容和共享密钥，提交访问和删除设置，成功后可复制链接。 | `SendApiService.mutateSend` → `create.rs:create_send` | Cloud 文本、VW、Chromium 项目快照 |
| POST API `/sends/file/v2` | 文件创建先加密，提交密文长度和加密文件名。按返回的上传类型分流。免费账号在新建入口看到 Premium 要求。 | `SendApiService.createFileSend` → `create_file_send.rs:create_file_send` | VW 直接上传、模拟 |
| POST API `/sends/{id}/file/{fileId}` | 直接上传分支。multipart 字段 `data` 携带密文，filename 为加密文件名。 | `upload_send_file_direct` | VW 上传并下载比对、模拟 |
| PUT 存储服务返回的 URL | Azure 分支。对预留或续签的 HTTPS URL 发送密文，带 BlockBlob 和适用的版本头，不携带账号 Bearer。 | `upload_send_file_azure/put_azure_blob` | Azurite 实际 PUT、模拟 |
| GET API `/sends/{id}/file/{fileId}` | Azure 首次 PUT 失败，再次核验当前账号权限，取新 URL 并再上传一次。 | `renew_file_upload_url` → `sends_api.rs:renew_file_upload` | 模拟 |
| GET API `/sends/{id}` | 写入和移除访问验证后读回。普通浏览列表和详情取同步缓存。 | `SendApiService.refreshAfterMutation/refreshSendFromServer/removeAuth` | Cloud、VW、模拟 |
| PUT API `/sends/{id}` | 编辑原链接，更改内容或访问配置。保留共享密钥、不可改的文件或项目快照，维持已有密码时省略 password。 | `SendApiService.buildSendAuthEdit` → `edit.rs:edit_send` | Cloud 文本、VW 文本及文件、模拟 |
| PUT API `/sends/{id}/remove-password` | 确认移除原链接的密码或邮件验证。空请求体，刷新后的状态回到列表。 | `SendApiService.removeAuth` → `remove_password.rs:remove_send_password` | Cloud 密码、VW、模拟 |
| DELETE API `/sends/{id}` | 用户确认删除，或为失败的文件上传回收刚预留的 Send。清理失败会提示。 | `SendApiService.delete/rollbackFileSend` → `delete.rs` | Cloud 用户删除、VW、失败模拟 |

项目临时分享调用同一个 POST。付费资格、认证配置开关、来源状态和集合分享权限共同决定入口是否显示。其中付费资格要求三处来源一致：sync profile、`GET /accounts/profile` 和 access token 的 `premium` claim 都不否认，提交前再核对一次。这样处理是因为实测的官方自托管服务器 2026.11.1 对同一账号返回 `profile.premium: true`，token 里却是 `premium: false`，并以 "Item type Sends require a premium membership" 拒绝该 POST；只看 sync profile 会显示一个必然失败的入口。项目快照不含通行密钥、密码历史或附件。打包浏览器测试用有权限的账号数据创建、复制和删除快照，并验证免费、关闭开关、资料接口否认、token 否认及组织授予 Premium 的情形。测试账号的美国区已开启该功能开关，账号没有 Premium。 [官方项目分享入口](../../clients/libs/tools/share/src/services/share-link.service.ts) · [官方 Send 服务](../../clients/libs/common/src/tools/send/services/send-api.service.ts) · [本扩展分享界面](../popup/item-share.js)

详情按类型显示正文或文件名和大小、访问验证及允许的邮箱、次数上限、过期、删除时间、禁用状态和备注。策略结合个人及组织 Premium、政策豁免、允许类型、收件域和删除时限。公开接收页面由 Web Vault 打开，链接密钥留在 URL fragment。收件人获取令牌或下载文件的 API 仅出现在集成测试。本地 Azurite 通过 TLS 对有效 SAS 返回 201、对过期 SAS 返回 403，续签后重传成功，解密所得字节与原文件一致。真实 Cloud 账号无 Premium，文件预留成功、Azure SAS 上传、企业收件人限制及真实外部身份提供商均没有商业账号端到端证据。

## 从界面定位到请求

| 模块 | 职责和入口 |
|---|---|
| `popup/` | 表单、确认、状态提示及导航。`popup/index.js` 只负责启动。登录、编辑、Send 和设置分别有自己的视图。 |
| `auth/`、`platform/` | 前者负责密码 grant、验证和会话。后者负责服务器 URL、请求头、受限错误响应读取、COSE 加密和服务端功能开关。 |
| `vault/` | 分开处理同步、解密投影、普通与只读写入、写入确认和目录显示。手动编辑和网页捕获分别进入 `manual-login-save.js` 与 `pending-login-save.js`。 |
| `transfer/` | 解析文件、映射类型、构建导入请求和生成导出文件。 |
| `background/`、`autofill/` | 浏览器后台调度、网页凭据请求、表单字段识别及菜单。自动填充沿用 Kee 风格的匹配，不把其他七种项目放进网站凭据列表。 |
| `send/` | 表单、已解密模型、策略、文件上传和变更请求分别维护。 |

## 实现边界与复验

- 官方浏览器同时提供主密码以外的首选登录方式、组织管理、永久删除、还原、附件传输、PAM 租约及其他厂商格式导入。其中组织管理、还原和附件传输等会增加端点。其他厂商的个人导入器通常先转换格式，再复用现有的 `/ciphers/import`。官方实时通知也可触发同步，本扩展通过后台定时检查、打开过期账号和手动刷新获取更新。本次清单以本扩展实际发出的请求为边界。
- 登录复核、自动填充、普通编辑、Send、导入导出和定时同步各自保留独立入口。网站的 WebAuthn RP、网站的 `/.well-known/webauthn`、主动打开的 Web Vault 页面和自托管测试账号注册接口未计入 Bitwarden API 数。
- `node test/test.mjs` 运行离线协议、缓存、读取权限、写入和模拟 UI 检查。`node test/test.mjs --integration --browser` 使用真实 Vaultwarden 及 Chromium，覆盖会话、组织写入及不支持集合路由时的失败反馈、接收者解密、加密文件恢复、网站凭据和并发写入。
- CI 构建后用 `test/test-{vault-transfer,catalog,typed-items,login-verification,item-share}-browser.mjs` 加载解包产物，分别验证导入导出、目录权限、七类项目创建编辑、设备验证和项目临时分享。可给这些脚本传入解包目录的绝对路径。
