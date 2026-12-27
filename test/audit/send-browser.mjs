// Bind the actual browser TypeScript services to a locked WASM client and an
// in-memory account. The calling harness installs Fetch before creating this.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

export function browserSendService({ sdk, client, api, access, version, store, onLogout }) {
  const root = resolve(process.env.CLIENTS_ROOT);
  const require = createRequire(resolve(root, 'package.json'));
  const { of } = require('rxjs');
  const bundle = require('esbuild').buildSync({
    absWorkingDir: root, bundle: true, write: false, platform: 'node', format: 'cjs',
    external: ['@bitwarden/sdk-internal'], tsconfig: 'tsconfig.base.json', target: 'es2022',
    define: { 'process.env.FLAGS': '"{}"' },
    stdin: { resolveDir: root, contents: `
      export {ApiService} from './libs/common/src/services/api.service.ts'
      export {SendApiService} from './libs/common/src/tools/send/services/send-api.service.ts'
      export {SendService} from './libs/common/src/tools/send/services/send.service.ts'
      export {SendRecordMapper} from './libs/common/src/tools/send/models/domain/send-sdk-mapper.ts'
      export {DefaultSdkClientFactory} from './libs/common/src/platform/services/sdk/default-sdk-client-factory.ts'
      export {BrowserForegroundSdkClientFactory} from './apps/browser/src/platform/services/sdk/browser-foreground-sdk-client-factory.ts'
      export {DefaultSyncService} from './libs/common/src/platform/sync/default-sync.service.ts'
    ` },
  });
  const module = { exports: {} };
  Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports,
    name => name === '@bitwarden/sdk-internal' ? sdk : require(name));
  const { ApiService, SendApiService, SendService, SendRecordMapper } = module.exports;
  const log = { error() {}, warning() {} }, user = { id: crypto.randomUUID() };
  const accounts = { activeAccount$: of(user) };
  const transport = new ApiService({ getAccessToken: async () => access, tokenNeedsRefresh: () => false },
    { getDevice: () => 2, getClientType: () => 'browser', getApplicationVersionNumber: () => version,
      packageType: () => 'Chrome Extension' }, { getEnvironment$: () => of({ getApiUrl: () => api }) },
    null, null, log, onLogout, null, accounts, { createRequest: (url, options) => new Request(url, options) });
  const mapper = new SendRecordMapper();
  const state = {
    getEncryptedSends: async () => [user.id, Object.fromEntries(Array.from(store, ([k, v]) => [k, mapper.fromSdk(v)]))],
    setEncryptedSends: async rows => { state.write = rows; },
  };
  const sends = Object.assign(Object.create(SendService.prototype), { stateProvider: state });
  const provider = value => ({ userClient$: () => of({ take: () => ({ value, [Symbol.dispose]() {} }) }) });
  const sender = value => new SendApiService(transport, null, sends, log, provider(value), accounts, null);
  async function contexts(args, register) {
    const { DefaultSdkClientFactory, BrowserForegroundSdkClientFactory, DefaultSyncService } = module.exports;
    const popupFactory = new BrowserForegroundSdkClientFactory(new DefaultSdkClientFactory());
    const popup = register(await popupFactory.createSdkClient(...args()));
    const background = register(await new DefaultSdkClientFactory().createSdkClient(...args()));
    const retry = async value => {
      const sync = Object.assign(Object.create(DefaultSyncService.prototype), {
        sdkService: provider(value),
        logService: { error() { throw new Error('SDK queue retry error'); } },
      });
      await sync.retryPendingSendDeletions(user.id);
    };
    return { popup: sender(popup), backgroundRetry: () => retry(background), sameClientRetry: () => retry(popup) };
  }
  return { service: sender(client), state, contexts };
}
