# Bitwarden 请求兼容性核对

核对日期为 2026-11-30。比对当前 bw lite+ 工作区、本地 `D:/gitrepo/clients` 内的最新公开浏览器扩展版本 **v2026.11.0**（`28b247a`）和服务端 **v2026.11.1**（`594bc2e`）。扩展引用的 `@bitwarden/sdk-internal` 为 `0.2.0-main.1214`（`5b7fbb4`）。美国 Cloud API 的 `/config` 实测返回与该服务端标签相同的版本和 Git 提交。 [浏览器扩展发布页]、[服务端发布页]、[官方依赖锁文件]、[SDK 包元数据]、[Cloud API 配置]。

## 当前扩展的端点清单

美国和欧洲 Cloud 分别使用 `api.bitwarden.com`、`identity.bitwarden.com` 与 `api.bitwarden.eu`、`identity.bitwarden.eu`。自托管保留 Vault 地址的路径前缀，追加 `/api` 与 `/identity`。表中的路由相对于各服务基址。 [本项目 URL 解析](../bw.js)、[官方环境设置]。

| 服务 | 方法和路由 | 当前用途和官方对照 |
| --- | --- | --- |
| Identity | `POST /accounts/prelogin/password` | 获取预登录 KDF 设置和盐。解析新嵌套字段及 Cloud 实测返回的旧平铺字段。Cloud 只调用这一条预登录路由。 [官方 TS 预登录] |
| 自托管 Identity、API | `POST /accounts/prelogin` | 旧部署兼容回退。只在新版预登录返回 `404` 或 `405` 时向同源 Identity 和 API 依次尝试。 [服务端预登录] |
| Identity | `POST /connect/token` | `password`、`refresh_token` 两种表单。使用 Browser OAuth 客户端、设备信息和对应的 OTP 字段。提交验证码时沿用该挑战的预登录参数，直接继续令牌请求。 [官方 Identity 请求]、[官方 OAuth 表单]、[官方主密码策略]、[官方刷新请求] |
| API | `POST /two-factor/send-email-login` | 邮件二步验证发送和重发。匿名设备请求头、密码挑战字段及空的 SSO 和设备批准字段与官方密码登录分支对齐。 [官方邮件二步验证请求] |
| API | `POST /accounts/resend-new-device-otp` | 新设备验证码重发。正文为邮箱和密码哈希，设备 ID 放在通用匿名请求头。 [官方新设备重发] |
| API | `GET /accounts/revision-date` | 有缓存的自动同步先比较服务器修订时间。 [官方同步策略] |
| API | `GET /sync` | 完整同步。初次密码登录后直接同步，随后需要完整同步时先刷新令牌。浏览器需要等价域名，因此保留默认查询。 [官方登录成功处理]、[官方同步策略]、[官方同步 API] |
| API | `POST /ciphers`、`POST /ciphers/create` | 创建个人或组织登录项。组织请求包装为 `{cipher, collectionIds}`。 [官方 SDK 新增] |
| API | `PUT /ciphers/{id}`、`PUT /ciphers/{id}/share` | 编辑登录项或转移到组织。传统条目发结构化加密字段，Blob v1 条目发更新后的 `data`。 [官方 SDK 编辑]、[官方 SDK 分享]、[服务端 Cipher 请求模型] |
| API | `GET /ciphers/{id}/details` | 回包不足时确认写入，或读取集合权限预检所需的 `collectionIds`。 [官方读取 API]、[Cipher 详情响应] |
| API | `PUT /ciphers/{id}/collections_v2`、`PUT /ciphers/{id}/delete` | 改变组织条目的集合或将条目移入回收站。 [官方 SDK 编辑]、[官方 SDK 删除] |
| API | `GET /config` | 查询当前账号所在服务器的 `pm-30110-sdk-sends-api` 开关。结果按账号和服务器缓存一小时，浏览器会话内重开窗口可复用。暂时失败时沿用已知结果，旧部署返回 `404` 或 `405` 时缓存传统模式。 [官方配置请求]、[官方配置缓存]、[官方 Send 路径选择] |
| API | `GET /sends`、`GET /sends/{id}` | 读取发送者的列表和详情。SDK 分支下，创建成功后回读加密详情。 [官方 Send API]、[官方 Send SDK 服务] |
| API | `POST /sends`、`POST /sends/file/v2` | 创建文本和预留文件。SDK 分支省略缺省的可选字段。 [官方 Send API]、[官方 SDK Send 创建]、[官方 SDK 文件 Send] |
| API | `POST /sends/{id}/file/{fileId}`、`GET /sends/{id}/file/{fileId}` | multipart 直传或续签 Azure SAS。 [官方 Send API]、[官方 SDK 文件 Send] |
| API | `DELETE /sends/{id}` | 撤销 Send，或清理失败的文件上传预留。 [官方 Send API] |
| Azure | `PUT` SAS URL | SDK 分支一次上传完整 Blob，失败后续签重试一次。传统分支使用 256 MiB 阈值，超过后用 `comp=block` 和 `comp=blocklist` 提交。 [官方 SDK 文件 Send]、[官方 Azure 上传] |
| 网站 RP | `GET https://{rpId}/.well-known/webauthn` | 读取 WebAuthn 关联域声明，采用 5 秒超时、JSON 媒体类型和精确 origin 比较。 [官方关联域检查] |

Send 管理入口和分享链接是浏览器导航。美国 Cloud 分享链接走 `send.bitwarden.com/#…`，欧洲和自托管使用 Vault 的 `/#/send/…`。收件页调用的端点由官方 Web Vault 发出。 [官方 Send URL]。

## 与官方扩展仍有区别的行为

- HTTPS 和重定向限制由 bw lite+ 的传输封装执行。Bitwarden REST 请求使用 Bearer 认证、禁用 Cookie 和 referrer，官方 TS 浏览器扩展配置 `credentials: include` 并使用默认重定向行为。bw lite+ 允许本机回环 HTTP 和旧版自托管预登录。 [bw.js](../bw.js)、[官方请求体与鉴权]、[官方 credentials 设置]。
- 账号同步与其他读取按需重试。已派发的写入不自动重发，必要时读取详情确认已保存结果。官方 SDK 通常依赖其本地仓库、写入返回值和 SDK 自身的状态流程。 [save-commit.js](../save-commit.js)、[官方请求与重试]、[官方 SDK 读取]。
- 当前扩展管理 Login、网站 Passkey 和文本及文件 Send。官方扩展另有账号 WebAuthn、设备批准、SSO、其他 Cipher 与 Send 类型。官方 SDK 的功能开关、缓存和加密状态还会影响其内部请求流程。 [官方认证策略]、[官方 Send 路径选择]。

## 保持现有功能的对齐调整

- OAuth 表单使用官方的百分号编码。发送验证码邮件及软删除以 HTTP 成功状态确认，不要求额外的 JSON 响应。 [bw.js](../bw.js)、[官方 Identity 请求]、[官方表单编码]、[官方 SDK 软删除响应]。
- 普通完整同步只在第一次下载前强制刷新令牌。如果并发写入使同步必须重拉，继续使用刚取得的令牌。普通 API 请求与官方一样，在访问令牌剩余时间不足五分钟时先刷新。 [popup.js](../popup.js)、[官方同步策略]、[官方令牌刷新时限]。
- Send 复用一小时的账号配置，重开弹窗后也能继续使用。保存和发送仍按当前账号的权限执行。 [send.js](../send.js)、[官方配置缓存]。

## 当前验证范围

- 美国 Cloud 的 Chromium 打包版验证了密码预登录、授权、修订时间查询和先刷新令牌再完整同步。传统登录项和 Blob v1 登录项均在编辑后重新打开，并从服务端回读更新和软删除结果。文本 Send 覆盖了新建、自动回读、复制和撤销，官方接收页解密了测试文本。测试数据已清理。
- 美国 Cloud 补测确认令牌服务接受调整后的 OAuth 表单。重开弹窗前后分别创建一个文本 Send，两次均回读成功，共查询一次 `/config`。两条测试 Send 已撤销。
- 文件 Send 在测试账户的 Cloud 上进入 `/sends/file/v2`，服务端因缺少 Premium 拒绝。Vaultwarden 覆盖了直传和解密。模拟服务覆盖了 Azure SDK 的 SAS 续签和重试，以及传统分支的分块请求。
- 组织操作由 Vaultwarden 集成测试验证。V2 账号的 PBKDF2 和 Argon2id 使用发布版 SDK 测试向量。Cloud 账号本次没有触发二步验证或新设备挑战。官方发行包在隔离 Chromium 未进入登录界面，官方行为依据发布标签及其 SDK 源码。 [V2 PBKDF2 测试向量]、[V2 Argon2id 测试向量]。

## 修改前的审计记录

### 修改前的结论

bw lite+ 使用 Bitwarden 的 Browser OAuth 客户端和正式 vault、Send 路由，与官方扩展在线路细节、版本声明和请求顺序上有差异。**不能确认所有请求都与最新官方扩展一致，也不能确认最新服务端上的所有账户与功能都兼容。** 已识别两处可以从服务端代码确定的失败条件。

1. **V2 加密账户登录会被版本检查拒绝。** [bw.js](../bw.js) 固定发送 `Bitwarden-Client-Version: 2025.10.0`。服务端在正确凭据通过后执行版本校验。`HasV2Encryption()` 为真的账户要求浏览器版本至少 `2026.10.1`，否则返回 `invalid_client_version`。已经登录后能读写 Blob v1 条目，只能验证条目格式。 [服务端验证流程]、[版本校验]、[V2 最低版本]、[V2 账户判定]。
2. **组织条目更换集合会在预检被拦下。** [login-options.js](../login-options.js) 从 `GET /ciphers/{id}` 读取 `collectionIds`。官方服务端只在 `/ciphers/{id}/details` 的详情响应中附上该字段。对原来有集合且需要更换的条目，基础响应缺字段会被本地当成空集合，引发 `loginChanged`，`PUT` 不会发出。若保存条目内容已先执行，内容可能已落盘，集合变更仍未完成。 [Cipher 读取路由]、[Cipher 详情响应]、[集合更新路由]。

### 修改前的美国 Cloud 实测

在隔离的 Chromium 配置中加载当前工作树。使用授权的个人测试账户，记录方法、路由、状态码和字段名。Vault 写入和软删除通过弹窗触发，令牌刷新及 Send 的部分操作通过扩展上下文调用其现有实现。

| 核对项 | 观测结果 |
| --- | --- |
| 主密码登录、初次同步和刷新 | Identity `POST /accounts/prelogin`、密码和刷新两种 `POST /connect/token` 以及 API `GET /sync` 返回 `200`。刷新后用新的访问令牌重新同步成功。 |
| 官方预登录路径与回退路径 | 另行探测 Identity `POST /accounts/prelogin/password` 返回 `200`，实测只返回旧的四个平铺 KDF 字段。服务端标签中的响应模型还声明了嵌套 KDF 和盐，部署行为以实测为准。插件尝试的 API `POST /accounts/prelogin` 返回 `404`。 |
| 个人 Vault 条目 | 新建个人 Login、修改传统 Login 和 Blob v1、重载弹窗并手动同步后回读成功。传统更新发送 `login` 并省略 `data`，Blob v1 更新发送重新加密的 `data` 并省略 `login`，原有自定义字段保留。Blob v1 条目经 `PUT /ciphers/{id}/delete` 移入回收站。 |
| Cipher 响应模型 | 对同一条目读取 `GET /ciphers/{id}` 和 `GET /ciphers/{id}/details`，均返回 `200`。只有详情响应包含 `collectionIds`，与服务端源码一致。测试账户无组织，Cloud 上没有实测组织条目的创建、转移和集合变更。 |
| 文本 Send | 列表、新建、解密详情、生成分享链接、以新 ID 复制、删除均通过。官方网页通过生成的链接打开并解密了测试文本。确认本轮临时 Send 已清除。 |
| 文件 Send | `POST /sends/file/v2` 返回 `400`，响应明确要求 Premium。该账户未进入 Cloud Azure 上传和 SAS 续签分支。 [Bitwarden Send 权益]。 |

本轮创建的个人 Vault 条目已通过服务端清理。测试账户没有触发新设备 OTP 或二步验证，也没有实测 V2 账户密码登录。官方版本的行为依据发布标签和 SDK 源码核对。官方发行包在隔离的 Chromium 测试中未进入登录界面，未取得官方扩展的运行流量。

### 修改前的 Vaultwarden 与 Chromium 回归

在一次性 Vaultwarden `1.37.4` 上运行 `node test/test.mjs --integration --browser`，命令成功退出，浏览器用例 47/47 通过。覆盖组织条目新建、移入和集合变更，自托管文件 Send multipart 上传以及收件端解密。Azure 直传由仓库现有的测试覆盖，本轮另用模拟响应核对了过期 SAS 续签、65 个分块和匹配的分块提交请求。Vaultwarden 的集合预检成功与上面的 Bitwarden Cloud 响应差异可以同时成立。

### 修改前的主机、标识和传输

- 美国与欧洲 Cloud 的 API 和 Identity 主机选择与官方默认一致。自托管从设置的 Vault URL 拼接 `/api` 和 `/identity`，保留子路径。官方扩展还支持高级设置中的独立 API、Identity 等地址。本项目要求远程 HTTPS，并允许本机回环 HTTP。 [本项目 URL 解析](../bw.js)、[官方环境设置]。
- `client_id=browser`、`scope=api offline_access` 以及授权 API 的 Bearer 认证都符合服务端 Browser 客户端的约定。`client_id` 与 `Bitwarden-Client-Name: browser` 是协议标识。浏览器扩展的安装 ID、版本和扩展 Origin 仍由实际运行的扩展决定。官方客户端按浏览器确定 `Device-Type`、`deviceName` 和 `Bitwarden-Package-Type`，从自身 manifest 读取版本。bw lite+ 固定 `Device-Type: 2`（Chrome），登录表单固定 `deviceName=bw lite+`，没有发送包类型。官方 Edge 设备类型为 `5`。 [服务端 Browser OAuth 注册]、[服务端 OAuth 配置]、[官方浏览器标识]、[设备类型表]、[官方 HTTP 头]、[本项目 manifest](../manifest.json)。
- 通用 JSON 请求均以 JSON 发送。本项目使用 `credentials: omit`、`redirect: error`、`referrerPolicy: no-referrer` 和 `cache: no-store`。官方 TS 扩展用 `credentials: include`，对 GET 显式加 `Cache-Control` 和 `Pragma`，对期望 JSON 的响应设置 `Accept`，通用匿名请求带 `Device-Identifier`。本项目在发二步验证邮件时带设备头。官方 TS 的 `send()` 可在需解析响应的鉴权请求遇到 401 时重建并重试，本项目只在已知 token 快到期时预刷。不同的 cookie、缓存和重试处理需要按部署场景判断。 [本项目传输封装](../bw.js)、[官方请求与重试]、[官方请求体与鉴权]、[官方 credentials 设置]。

### 修改前的认证和同步

路由相对于所列服务的基址。Cloud 的 API 路由没有额外 `/api` 前缀，自托管 API 基址包含该前缀。

| 服务 | 当前请求 | 与官方客户端和服务端的对照 |
| --- | --- | --- |
| Identity | `POST /accounts/prelogin`，JSON `{email}` | 官方 TS 与 SDK 都用 `POST /accounts/prelogin/password`。旧 Identity 路由已弃用，当前版本仍与新路由调用同一函数。服务端同时返回平铺 KDF 参数及 `kdfSettings` 和 `salt`。本项目只读取旧 KDF 字段，认证派生使用邮箱。若响应盐与登录邮箱不同，认证哈希无法按服务端参数正确派生。 [服务端预登录]、[服务端预登录响应]、[官方 TS 预登录]、[官方 SDK 预登录]、[官方主密码策略]。 |
| API | `POST /accounts/prelogin`，Identity 失败后的回退 | 正式 v2026.11.1 的路由位于 Identity；官方新扩展不向 API 发送这次回退。现有回退保留了历史部署兼容逻辑。 [服务端预登录]、[官方 TS 预登录]。 |
| Identity | `POST /connect/token`，表单 `grant_type=password` | 基础授权字段与官方相同，包括 `client_id=browser`、主密码哈希、设备 ID、2FA 令牌和 `newDeviceOtp`。当前支持验证器 `0`、邮件 `1` 与记住设备 `5`。未勾选记住时省略 `twoFactorRemember`，官方有二步令牌时显式发送 `0` 或 `1`。本项目额外发送 `Auth-Email`，官方 TS 和 SDK 的 token 请求代码未加该头。官方按结构化 400 响应区分 2FA、SSO 和新设备；本项目对新设备用错误文本匹配。 [本项目登录](../bw.js)、[官方 Identity 请求]、[官方 OAuth 表单]、[官方密码表单]、[官方 SDK token 请求]。 |
| API | `POST /two-factor/send-email-login`，JSON 邮箱、主密码哈希、设备 ID | 路由相同。当前项目与官方通用请求头均带 `Device-Identifier`，也在正文带兼容字段。服务端优先取头，兼容缺头时取正文。官方请求还可为设备批准或 SSO 提供相应字段。 [服务端邮件二步验证]、[官方邮件二步验证请求]。 |
| Identity | `POST /connect/token`，表单 `grant_type=refresh_token` | 同一路由和授权类型。官方 TS 从 access JWT 读取 `client_id`，本项目只管理 Browser 登录，因此固定 `browser`。是否接受仍取决于 refresh token 与该 OAuth 客户端匹配。 [官方刷新请求]、[服务端 OAuth 配置]。 |
| API | `GET /sync` | 与支持自动填充的官方扩展一致，保留等价域名。本项目未做官方条件性的 `GET /accounts/revision-date` 预检，也不请求 `/config`。请求所报的 `2025.10.0` 低于新条目类型的 `2026.2.0` 门槛，服务端不会发银行账户、驾照、护照，即使功能开关打开。本项目列表本身也只投影 Login。 [本项目同步](../popup.js)、[官方同步 API]、[官方同步策略]、[官方配置请求]、[服务端同步过滤]、[服务端条目版本门槛]。 |

新设备首次验证码可在授权过程中由服务端触发。官方扩展还可以查 `GET /devices/knowndevice` 和调用 `POST /accounts/resend-new-device-otp`。本项目无这两项请求。Vault 自身的 Passkey 登录、WebAuthn 二步验证、设备批准和 SSO 也未实现。 [服务端新设备校验]、[官方设备查询]、[官方新设备重发]、[官方认证策略]。

### 修改前的 Vault 条目

所有下列请求都走 API 基址。新增、编辑和移动到组织使用与发布版 SDK 相同的路由及基本请求结构。当前实现用同步响应中的密文构建请求，编辑时发送 `lastKnownRevisionDate`，有附件元数据时转成 `attachments2`。服务端可在 `encryptedFor` 存在时校验用户 ID，并在两侧都有用户 key ID 时校验 `encryptedByKeyId`。 [本项目写入](../bw.js)、[服务端 Cipher 请求模型]、[服务端 Cipher 写入校验]。

| 当前请求 | 作用及对照 |
| --- | --- |
| `POST /ciphers` | 新增个人 Login，正文为 Cipher 对象。与发布版 SDK 及服务端同路由。 [官方 SDK 新增]、[服务端 Cipher 写入]。 |
| `POST /ciphers/create` | 新增组织 Login，正文为 `{cipher, collectionIds}`。与发布版 SDK 及服务端同路由，受组织成员角色与集合权限约束。 [官方 SDK 新增]、[服务端 Cipher 写入]。 |
| `PUT /ciphers/{id}` | 更新已有 Login。与发布版 SDK 及服务端同路由。 [官方 SDK 编辑]、[服务端 Cipher 写入]。 |
| `PUT /ciphers/{id}/share` | 把个人 Login 移到组织，正文为 `{cipher, collectionIds}`。与发布版 SDK 及服务端同路由。 [官方 SDK 分享]、[服务端 Cipher 分享]。 |
| `GET /ciphers/{id}` | 调整组织集合前的预检。路由有效，但响应少了当前检查所需的 `collectionIds`。 [官方读取 API]、[Cipher 读取路由]、[Cipher 详情响应]。 |
| `GET /ciphers/{id}/details` | 保存回包不足以确认时回读。官方 TS 暴露同一路由，SDK 常规条目详情可从已同步的本地仓库读取。 [本项目保存确认](../save-commit.js)、[官方读取 API]、[官方 SDK 读取]、[Cipher 详情响应]。 |
| `PUT /ciphers/{id}/collections_v2` | 用 `{collectionIds}` 改组织集合。与发布版 SDK 相同，模型支持返回 `unavailable` 或详情。当前依赖上述预检，服务端也没有为此请求提供修订号比较条件。 [本项目集合更新](../login-options.js)、[官方 SDK 编辑]、[集合更新路由]。 |
| `PUT /ciphers/{id}/delete` | 软删除，移入回收站。与发布版 SDK 的单条软删除一致。 [官方 SDK 删除]、[服务端软删除]。 |

服务端优先使用非空 `data`，缺该字段时才从旧结构化字段生成存储内容。当前工作树对传统 Login 更新省略旧响应里回显的 `data`，使用 `name`、`login` 和 `fields` 等旧结构。对 Blob v1 则重新密封条目、写入 `data` 并省略旧镜像字段。当前也会在相应个人密钥格式下发送 `encryptedByKeyId`。这些是服务端支持的写法。最新官方 SDK 有自己的转换和加密路径，成功写入 Login 不能覆盖其他条目类型、账户升级或密钥轮换的兼容性。 [本项目写入](../bw.js)、[本项目 Blob](../cipher-blob.js)、[服务端 Cipher Data 转换]、[服务端 Cipher 写入校验]、[官方 SDK Blob]。

### 修改前的 Send

官方 v2026.11.0 的读取仍走通用 Send API，写入可以按功能开关改走 SDK。当前项目发送传统 Text、File 和密码证明，支持发送者列表、详情、新建和删除；文本「用新链接创建」先读详情再新建。现有 Send 原地修改、Email 验证 Send 创建、Item Send 及收件人访问流程不由扩展直接发请求。管理页和共享链接使用对应 Vault 或 Cloud Send URL。 [本项目 Send](../send.js)、[官方 Send API]、[官方 Send 路径选择]、[官方 Send URL]、[服务端 Send 路由]。

| 目标 | 当前请求 | 作用及对照 |
| --- | --- | --- |
| API | `GET /sends` | 列表。与官方相同。 |
| API | `GET /sends/{id}` | 发送者详情、文本复制前重查。与官方相同。 |
| API | `POST /sends` | 新建文本。官方通用 Send API 相同；服务端还按类型、身份验证方式及权益应用限制。 |
| API | `POST /sends/file/v2` | 预留文件，传加密后 `fileLength` 和加密文件名，按返回的 `fileUploadType` 选择上传方式。与官方通用 Send API 相同。 |
| API | `POST /sends/{id}/file/{fileId}` | 自托管 multipart 上传，加密文件作为 `data`，服务端只在自托管接受该方式。与官方通用 Send API 相同。 |
| API | `GET /sends/{id}/file/{fileId}` | Azure 上传 URL 续签，须登录且文件尚未验证。与官方通用 Send API 相同。 |
| Azure | `PUT` SAS URL，或 `PUT` 加 `comp=block&blockid=…`，最后 `PUT` 加 `comp=blocklist` | 通用上传协议相同，使用 SAS 授权。两者都以 256 MiB 为单次上传界线。官方 TS 大文件分支上传一个块，本项目按 4 MiB 顺序分块后提交，具体请求数量和分块 ID 不同。 [官方 Azure 上传]、[服务端文件上传]。 |
| API | `DELETE /sends/{id}` | 删除，也用于本项目在文件上传失败后的清理。与官方通用 Send API 路由相同。 |

### 修改前的其他网络请求

- 网站 Passkey 的跨域关联验证向 RP 网站发送 `GET https://{rpId}/.well-known/webauthn`，不带 Bitwarden 凭据，两边都禁用 cookies、禁用 referrer，并限制前五种注册域标签。本项目禁止重定向，接受能解析为 JSON 的响应；官方 TS 设置 5 秒超时、要求 JSON 媒体类型并按收到的 origin 字符串精确比较。这项请求由站点提供能力，与 Vault 的 OAuth Passkey 登录分开。 [本项目关联域请求](../background.js)、[本项目关联域检查](../bw.js)、[官方关联域检查]。
- 用户选择在 Web Vault 管理 Send 会打开浏览器标签页。文件 Send 窗口打开的是本扩展页面，复制共享链接也不会发出接收者 API 请求。网站表单填充、密码生成、TOTP 和本地解锁在扩展内运行。 [本项目 Send 界面入口](../popup.js)、[本项目 Send 导航](../send.js)。

[浏览器扩展发布页]: https://github.com/bitwarden/clients/releases/tag/browser-v2026.11.0
[服务端发布页]: https://github.com/bitwarden/server/releases/tag/v2026.11.1
[Cloud API 配置]: https://api.bitwarden.com/config
[Bitwarden Send 权益]: https://bitwarden.com/help/about-send/
[官方依赖锁文件]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/package-lock.json#L5240-L5249
[SDK 包元数据]: https://registry.npmjs.org/@bitwarden%2Fsdk-internal/0.2.0-main.1214
[V2 PBKDF2 测试向量]: https://github.com/bitwarden/sdk-internal/blob/5b7fbb413cf0eff108b0abdbc22607945cc36d8b/test-vectors/users/v2-pbkdf2-blob.json
[V2 Argon2id 测试向量]: https://github.com/bitwarden/sdk-internal/blob/5b7fbb413cf0eff108b0abdbc22607945cc36d8b/test-vectors/users/v2-argon2id-blob.json
[服务端验证流程]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Identity/IdentityServer/RequestValidators/BaseRequestValidator.cs#L145-L177
[版本校验]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Identity/IdentityServer/RequestValidators/ClientVersionValidator.cs#L40-L79
[V2 最低版本]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Core/KeyManagement/Constants.cs#L5
[V2 账户判定]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Core/Entities/User.cs#L241-L248
[官方环境设置]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/platform/services/default-environment.service.ts
[服务端 Browser OAuth 注册]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Identity/IdentityServer/StaticClientStore.cs#L23-L36
[服务端 OAuth 配置]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Identity/IdentityServer/ApiClient.cs
[官方浏览器标识]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/apps/browser/src/platform/services/platform-utils/browser-platform-utils.service.ts
[设备类型表]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/enums/device-type.enum.ts#L3-L26
[官方 HTTP 头]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/services/api.service.ts#L1126-L1192
[官方请求与重试]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/services/api.service.ts#L1439-L1517
[官方请求体与鉴权]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/services/api.service.ts#L1550-L1623
[官方 credentials 设置]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/services/api.service.ts#L1697-L1702
[服务端预登录]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Identity/Controllers/AccountsController.cs#L216-L241
[服务端预登录响应]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Identity/Models/Response/Accounts/PasswordPreloginResponseModel.cs#L9-L37
[官方 TS 预登录]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/auth/password-prelogin/password-prelogin-api.service.ts#L15-L25
[官方 SDK 预登录]: https://github.com/bitwarden/sdk-internal/blob/5b7fbb413cf0eff108b0abdbc22607945cc36d8b/crates/bitwarden-auth/src/login/login_via_password/password_prelogin.rs#L36-L51
[官方主密码策略]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/auth/src/common/login-strategies/password-login.strategy.ts#L151-L194
[官方 Identity 请求]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/services/api.service.ts#L151-L210
[官方 OAuth 表单]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/auth/models/request/identity-token/token.request.ts#L25-L52
[官方表单编码]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/services/api.service.ts#L1684-L1689
[官方密码表单]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/auth/models/request/identity-token/password-token.request.ts#L17-L29
[官方 SDK token 请求]: https://github.com/bitwarden/sdk-internal/blob/5b7fbb413cf0eff108b0abdbc22607945cc36d8b/crates/bitwarden-auth/src/login/api/send_login_request.rs#L14-L34
[服务端邮件二步验证]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Api/Auth/Controllers/TwoFactorController.cs#L435-L485
[官方邮件二步验证请求]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/auth/src/angular/two-factor-auth/child-components/two-factor-auth-email/two-factor-auth-email.component.ts#L139-L150
[官方刷新请求]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/services/api.service.ts#L1339-L1367
[官方令牌刷新时限]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/auth/services/token.service.ts#L1030-L1033
[官方同步 API]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/services/api.service.ts#L605-L613
[官方同步策略]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/platform/sync/default-sync.service.ts#L242-L269
[官方登录成功处理]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/auth/src/common/services/login-success-handler/default-login-success-handler.service.ts#L15-L22
[官方配置请求]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/platform/services/config/config-api.service.ts#L10-L20
[官方配置缓存]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/platform/services/config/default-config.service.ts
[服务端同步过滤]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Api/Vault/Controllers/SyncController.cs#L191-L209
[服务端条目版本门槛]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Core/Constants.cs#L34-L38
[服务端新设备校验]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Identity/IdentityServer/RequestValidators/DeviceValidator.cs#L122-L194
[官方设备查询]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/auth/services/devices-api.service.implementation.ts#L17-L31
[官方新设备重发]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/auth/src/angular/new-device-verification/new-device-verification.component.ts#L111-L130
[官方认证策略]: https://github.com/bitwarden/clients/tree/browser-v2026.11.0/libs/auth/src/common/login-strategies
[Cipher 读取路由]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Api/Vault/Controllers/CiphersController.cs#L250-L296
[Cipher 详情响应]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Api/Vault/Models/Response/CipherResponseModel.cs#L343-L410
[集合更新路由]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Api/Vault/Controllers/CiphersController.cs#L982-L1007
[服务端 Cipher 请求模型]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Api/Vault/Models/Request/CipherRequestModel.cs#L14-L99
[服务端 Cipher 写入校验]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Api/Vault/Controllers/CiphersController.cs#L1909-L1958
[官方 SDK 新增]: https://github.com/bitwarden/sdk-internal/blob/5b7fbb413cf0eff108b0abdbc22607945cc36d8b/crates/bitwarden-vault/src/cipher/cipher_client/create.rs#L112-L157
[服务端 Cipher 写入]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Api/Vault/Controllers/CiphersController.cs#L335-L429
[官方 SDK 编辑]: https://github.com/bitwarden/sdk-internal/blob/5b7fbb413cf0eff108b0abdbc22607945cc36d8b/crates/bitwarden-vault/src/cipher/cipher_client/edit.rs
[官方 SDK 分享]: https://github.com/bitwarden/sdk-internal/blob/5b7fbb413cf0eff108b0abdbc22607945cc36d8b/crates/bitwarden-vault/src/cipher/cipher_client/share_cipher.rs#L26-L39
[服务端 Cipher 分享]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Api/Vault/Controllers/CiphersController.cs#L923-L945
[官方读取 API]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/services/api.service.ts#L352-L360
[官方 SDK 读取]: https://github.com/bitwarden/sdk-internal/blob/5b7fbb413cf0eff108b0abdbc22607945cc36d8b/crates/bitwarden-vault/src/cipher/cipher_client/get.rs#L21-L40
[官方 SDK 删除]: https://github.com/bitwarden/sdk-internal/blob/5b7fbb413cf0eff108b0abdbc22607945cc36d8b/crates/bitwarden-vault/src/cipher/cipher_client/delete.rs#L50-L58
[官方 SDK 软删除响应]: https://github.com/bitwarden/sdk-internal/blob/5b7fbb413cf0eff108b0abdbc22607945cc36d8b/crates/bitwarden-api-api/src/apis/ciphers_api.rs#L1031-L1046
[服务端软删除]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Api/Vault/Controllers/CiphersController.cs#L1226-L1236
[服务端 Cipher Data 转换]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Api/Vault/Models/Request/CipherRequestModel.cs#L200-L220
[官方 SDK Blob]: https://github.com/bitwarden/sdk-internal/blob/5b7fbb413cf0eff108b0abdbc22607945cc36d8b/crates/bitwarden-vault/src/cipher/README.md
[官方 Send API]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/tools/send/services/send-api.service.ts
[官方 Send 路径选择]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/tools/send/services/send-api-service.selector.ts#L22-L49
[官方 Send SDK 服务]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/tools/send/services/send-sdk-api.service.ts
[官方 SDK Send 创建]: https://github.com/bitwarden/sdk-internal/blob/5b7fbb413cf0eff108b0abdbc22607945cc36d8b/crates/bitwarden-send/src/create.rs#L75-L145
[官方 SDK 文件 Send]: https://github.com/bitwarden/sdk-internal/blob/5b7fbb413cf0eff108b0abdbc22607945cc36d8b/crates/bitwarden-send/src/create_file_send.rs#L130-L327
[官方 Send URL]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/platform/services/default-environment.service.ts#L441-L459
[服务端 Send 路由]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Api/Tools/Controllers/SendsController.cs
[服务端文件上传]: https://github.com/bitwarden/server/blob/v2026.11.1/src/Api/Tools/Controllers/SendsController.cs#L270-L358
[官方 Azure 上传]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/platform/services/file-upload/azure-file-upload.service.ts#L12-L143
[官方关联域检查]: https://github.com/bitwarden/clients/blob/browser-v2026.11.0/libs/common/src/platform/services/fido2/domain-utils.ts#L111-L185
