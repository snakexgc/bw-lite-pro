import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../../', import.meta.url);

export async function loadPopupModules(context, substitutes) {
  const modules = new Map();
  const replacements = new Map(Object.entries(substitutes).map(([file, value]) => [new URL(file, root).href, value]));

  function resolveModule(specifier, parent) {
    const url = new URL(specifier, parent.identifier);
    if (modules.has(url.href)) return modules.get(url.href);
    const replacement = replacements.get(url.href);
    const options = { context, identifier: url.href };
    const module = replacement
      ? new vm.SyntheticModule(Object.keys(replacement), function () {
        for (const [name, value] of Object.entries(replacement)) this.setExport(name, value);
      }, options)
      : new vm.SourceTextModule(readFileSync(url, 'utf8'), { ...options,
        initializeImportMeta: meta => { meta.url = url.href; },
        importModuleDynamically: async (name, ref) => {
          const child = resolveModule(name, ref);
          await evaluate(child);
          return child;
        },
      });
    modules.set(url.href, module);
    return module;
  }

  async function evaluate(module) {
    if (module.status === 'unlinked') await module.link(resolveModule);
    if (module.status === 'linked') await module.evaluate();
  }

  const bootstrap = resolveModule('./popup/bootstrap.js', { identifier: root.href });
  await evaluate(bootstrap);
  const loaded = file => modules.get(new URL(file, root).href).namespace;
  const { popup, app } = loaded('popup/state.js');
  Object.assign(context, loaded('i18n/messages.js'));
  return { ...loaded('popup/accounts.js'), ...loaded('popup/vault-sync.js'), ...loaded('popup/vault-actions.js'),
    ...loaded('popup/login.js'), start: bootstrap.namespace.start,
    getAccounts: () => popup.accounts, getPk: () => popup.passkeyRequest, getSv: () => popup.saveOffer, getApp: () => app };
}
