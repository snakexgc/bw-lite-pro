// Resolve from the extension root even when the service worker lives in /background/.
const normal = { 16: '/icons/16.png', 48: '/icons/48.png' };
const yellow = { 16: '/icons/save-16.png', 48: '/icons/save-48.png' };
const middle = { 16: '/icons/save-mid-16.png', 48: '/icons/save-mid-48.png' };
const small = { 16: '/icons/save-small-16.png', 48: '/icons/save-small-48.png' };
// The toolbar slot has a fixed size. Transparent margins scale the whole mark
// inside it. Hold the black and yellow frames long enough to see both.
const pulse = [
  { path: yellow, duration: 460 },
  { path: middle, duration: 110 },
  { path: small, duration: 430 },
  { path: middle, duration: 110 },
];
let active, timer, revision = 0;
let painting = Promise.resolve();

export function setSaveReminder(unseen) {
  if (active === unseen) return painting;
  active = unseen;
  clearTimeout(timer);
  const current = ++revision;

  function draw(index) {
    // Finish any in-flight image load before restoring the ordinary icon.
    painting = painting.then(() => {
      if (current === revision) return chrome.action.setIcon({ path: unseen ? pulse[index].path : normal });
    }).catch(() => {}).then(() => {
      if (current === revision && unseen) {
        timer = setTimeout(() => draw((index + 1) % pulse.length), pulse[index].duration);
      }
    });
    return painting;
  }
  return draw(0);
}
