import { errorText, t } from '../i18n/messages.js';
import { openInWindowButton } from './view-session.js';

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v != null && v !== false) el[k] = v;
  }
  el.append(...kids.flat().filter((k) => k != null && k !== false && k !== '' && k !== 0)); // `n && node` children
  return el;
}

const field = (label, el) => h('label', {}, label, el);

const brand = () => h('span', { className: 'brand' }, 'bw lite+');

const title = (text, allowPopout = true) => h('h1', {}, text,
  h('span', { className: 'inline' }, themeButton(), allowPopout && openInWindowButton(h)));

// Night (default) / day toggle; the choice is a per-browser convenience, so localStorage is enough.
const currentTheme = () => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';

function setTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light') root.dataset.theme = 'light';
  else delete root.dataset.theme;
  try { localStorage.theme = theme; } catch {}
}

function themeButton() {
  const label = () => t(currentTheme() === 'light' ? 'night' : 'day');
  const b = h('button', {
    type: 'button', className: 'link', title: t('toggleTheme'),
    onclick: () => {
      setTheme(currentTheme() === 'light' ? 'dark' : 'light');
      b.textContent = label();
    },
  }, label());
  return b;
}

// Disables the button while fn runs and shows any error under the form.
async function run(btn, err, fn) {
  btn.disabled = true;
  err.textContent = '';
  try {
    await fn();
  } catch (e) {
    err.textContent = errorText(e);
  } finally {
    btn.disabled = false;
  }
}

function status(msg) {
  const el = document.getElementById('status');
  if (el) el.textContent = msg;
}

async function copy(btn, text) {
  await navigator.clipboard.writeText(text);
  const old = btn.textContent;
  btn.textContent = t('copied');
  setTimeout(() => (btn.textContent = old), 1000);
}

export { brand, copy, currentTheme, field, h, run, setTheme, status, title };
