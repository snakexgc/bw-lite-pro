import { h } from './dom.js';

export function editorSection(label, action, ...fields) {
  return h('section', { className: 'editor-section' },
    h('div', { className: 'editor-section-heading' }, h('h2', {}, label), action),
    h('div', { className: 'review-fields' }, ...fields));
}

export function editorBody(heading, fields, accountTag) {
  return h('div', { className: 'main-scroll' }, heading, accountTag,
    h('div', { className: 'editor-fields' }, fields));
}

export function editorActions(error, ...buttons) {
  return h('div', { className: 'editor-actions' }, error, h('div', { className: 'inline' }, ...buttons));
}
