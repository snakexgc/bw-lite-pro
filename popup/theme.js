// Runs before first paint (classic script in <head>) so a light-mode user never sees a dark flash.
if (chrome.extension?.getViews?.({ type: 'popup' })?.includes(window)) {
  document.documentElement.classList.add('toolbar-popup');
}
if (location.search === '?popout=1' || location.search.startsWith('?totpScan=')) document.documentElement.classList.add('detached-window');
if (location.hash.startsWith('#pk=')) document.documentElement.classList.add('passkey-window');
try {
  if (localStorage.theme === 'light') document.documentElement.dataset.theme = 'light';
} catch {}
