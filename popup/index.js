import { start } from './bootstrap.js';
import { h } from './dom.js';
import { showView } from './navigation.js';
import { errorText } from '../i18n/messages.js';

start().catch((e) => showView(h('p', { className: 'err' }, errorText(e))));
