# SDK 的基线、运行时与实测

[审计总览](README.md) · [网络出口与 FFI](surface.md) · [传输矩阵](transport.md)

## 实际加载的版本

|层次|当前值|依据|
|---|---|---|
|官方浏览器|2026.12.0|clients/apps/browser/package.json:3|
|普通 / 商业 SDK 锁|均为 0.2.0-main.1389|clients/package-lock.json:5129–5133、4993–4997|
|本机官方 node_modules|两者均为 0.2.0-main.1303，偏旧|两个安装目录内 package.json。未在官方树安装依赖或改锁，不使用这些 WASM 作基线|
|源代码|e5d44db24d3a9f49ada86a60b374036a38903b76|[SDK 源码](https://github.com/bitwarden/sdk-internal/tree/e5d44db24d3a9f49ada86a60b374036a38903b76)、普通包 VERSION 和两包 gitHead|
|Lite 运行时|标准版 @bitwarden/sdk-internal 0.2.0-main.1389，客户端 version() 返回含 e5d44db 的构建标识|vendor/bitwarden-sdk/{VERSION,SOURCE,sdk-package.json,LICENSE}，platform/sdk.js:4–57，package-files.txt:23。未打入商业组件|
|校验|两个 npm 归档逐个校验锁定的 SHA-512 integrity。普通版绑定、双 WASM、入口、许可证及元数据固定 SHA-256|test/audit/sdk.mjs:7–36、test/audit/runtime-sdk.mjs:1–45；.gitattributes 保持原始字节。后者也会比较浏览器版本和实际实例提交号|

Lite 保留原产品版本 0.2.7。请求中原有的 2026.12.0 常量来自 platform/environment.js:3，今后变更官方基线时须一并校验。两个版本值用途不同。未将 Lite 版本改成官方应用版本。普通 SDK 的包元数据声明 GPL-3.0，原始 LICENSE 及来源随包保留。当前只提供本地测试产物，未发布。对外分发前应核对项目许可、对应源码供应安排和商店说明。

## 装载机制与实际调用

官方 apps/browser/src/platform/services/sdk/browser-sdk-load.service.ts:12–35 → libs/common/src/platform/services/sdk/wasm-simd.ts:30–52。Lite 的 platform/sdk.js:7–37 采用同一 SIMD 探针，静态引入生成的 ES 模块，首次需要时只加载选中的扩展内二进制，并发共享初始化。主线程异步编译和实例化，不使用远程代码。失败后清理初始化 Promise，后续操作可重新装载。Node 的 file 路径只供本地测试。两个构建是同一版本，实际生成的绑定可见 surface.md。

|入口|实际执行|验证与边界|
|---|---|---|
|开启 SDK 预登录|auth/prelogin.js:37–47 → platform/sdk.js:59–65 → auth().login().get_password_prelogin|匿名 TokenProvider，真实 Rust 响应模型。关闭开关走 TS 兼容 POST。A05、A06 保留输入限制|
|移入回收站|vault/login-writer.js:89 → auth/session.js:94–99 → vault().ciphers().soft_delete|真实 SDK PUT，空成功体。无 TS 401 重放，不把软删除改成永久删除|
|Send 删除、失败回滚|send/operations.js:157–164 → auth/session.js:61–84 → sends().delete|真实 SDK DELETE。操作前校验代际和授权|
|Send 文件直传、地址续签|send/upload.js:43–51 → sends().upload_send_file、renew_file_upload_url|真实 SDK multipart 和续签 GET。Azure 外部 PUT 由 Lite 处理，避免传播 Bearer|
|SSH 导入、生成|vault/ssh-import-worker.js、transfer/file-reader.js:23–35 → platform/sdk.js:67–80，vault/ssh-key.js:3–7|import_ssh_key 和 generate_ssh_key，均无网络。旧 OpenSSH WASM 和旧 PKCS#8 依赖不进入包|
|其余 Cipher、Send 及部分存储写入|vault/cipher-request.js、vault/login-options.js、send/operations.js、send/upload.js → auth/session.js:100–149 和 platform/transport.js:19–31|沿用 Lite 数据与密钥管理，按官方 SDK 报文实现，并用锁定版双端差分。没有为这些路径声称整条调用栈都走 WASM|
|同步、刷新、TS 导入等|vault/sync.js:103–124、auth/session.js:12–57、transfer/import.js:107–140 等|官方对应 HTTP 走 TypeScript。官方同步和导入内部另调用密钥状态或加密服务，Lite 保留原有本地存储和加密架构|

官方 libs/common/src/platform/services/sdk/default-sdk.service.ts:67–79,90–104,211–254,350–359 创建匿名或用户客户端，按状态初始化密钥。Lite 按单次操作创建和释放客户端。匿名和认证回调分开，认证操作只注册独立的 cipher、send 临时存储。调用方负责持久化已确认状态。未向临时客户端伪造或导入一套账户密钥状态。高层 create/edit 依赖完整的明文视图、密钥状态和客户端仓库，不能把已有密文请求再交给它加密。

## 复核证据

- test/test-sdk-browser.mjs 在两套独立 Chromium 扩展上下文测试原生 SIMD 和模拟探针失败的 MVP。两次均只加载一个 WASM，实例版本相同。验证自托管端口及子路径、匿名配置、预登录 POST、带凭据的正确 PUT、204 和 403、错误不泄漏正文。MVP 是强制分支测试，没有声称在无 SIMD 的真实硬件验证。
- test/audit/send-errors.mjs 覆盖五种实际 SDK 操作的 14 个错误状态及网络异常，共 75 个合成场景。认证操作保留数值状态或 0，预登录报统一失败。另测带端口与 Unicode 子路径的直传、续签和外部存储错误脱敏。
- test/audit/reference.mjs 直接执行官方 TS 和锁定 WASM。七类模拟浏览器的 SDK 预登录和预登录状态矩阵现对照实际 sdkPasswordPrelogin。test/audit/auth.mjs 分别校验两个编译输入。标准版和商业版各验证 SIMD、MVP。没有将重复构建累计为不同业务分支。
- test/test-ssh-pkcs8.mjs 以全合成密钥验证 PKCS#8 导入与签名互操作；test/test-typed-items-browser.mjs 验证开关及混合算法。未读取用户密钥。
- 本地 ZIP 共 196 个文件，7,957,656 字节，SHA-256 为 4F97FEFFD51F81AD5FCF71BA5702E816AE945CB50A3F01093BCCC4DCFBE449AB。展开后逐文件与工作树核对相同。未执行上架或签名。
