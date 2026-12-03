import { start } from './popup/bootstrap.js';
import { h } from './popup/dom.js';
import { showView } from './popup/navigation.js';
import { errorText } from './i18n/messages.js';

start().catch((e) => showView(h('p', { className: 'err' }, errorText(e))));
