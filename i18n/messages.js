// WebExtensions selects the catalog using the browser UI language and manifest.default_locale.
export function t(key, ...values) {
  return chrome.i18n.getMessage(key, values.map(String));
}

export function errorText(error) {
  return error?.messageId ? t(error.messageId, ...error.messageArgs) : error?.message || String(error);
}
