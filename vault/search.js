const searchHead = /^(!?[wnu])((?:!?[wnu])*):/i;
const wordCharacter = '[\\p{L}\\p{M}\\p{N}\\p{Pc}]';

export function parseVaultQuery(text) {
  const [head, operator, ignored] = searchHead.exec(text) ?? ['', '', ''];
  const body = text.slice(head.length);
  return { operator, ignored, body, term: body.trim(), exclude: operator.startsWith('!') };
}

export function vaultSearchValues(item, query, modes) {
  const name = item.name || '', username = item.username || '', uris = item.uris ?? [];
  switch (query.operator.at(-1)?.toLowerCase()) {
    case 'w': return uris;
    case 'n': return [name];
    case 'u': return item.username == null ? [] : [username];
    default: return modes.regex || modes.wholeWord
      ? [name, username, ...uris].filter(Boolean)
      : [name + ' ' + username + ' ' + uris.join(' ')];
  }
}

function textMatcher({ term, operator }, { matchCase, wholeWord, regex, unorderedKeywords }) {
  if (!regex && !wholeWord) {
    const needle = matchCase ? term : term.toLowerCase();
    // Plain picker searches can span fields in any order, e.g. website followed by username.
    if (unorderedKeywords && !operator && /\s/.test(needle)) {
      const words = needle.split(/\s+/);
      return value => {
        const text = matchCase ? value : value.toLowerCase();
        return words.every(word => text.includes(word));
      };
    }
    return value => (matchCase ? value : value.toLowerCase()).includes(needle);
  }
  const flags = matchCase ? 'u' : 'iu';
  let expression = regex ? new RegExp(term, flags) : undefined;
  if (wholeWord) {
    const pattern = expression?.source ?? term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    expression = new RegExp('(?<!' + wordCharacter + ')(?:' + pattern + ')(?!' + wordCharacter + ')', flags);
  }
  return value => expression.test(value);
}

export function matchVaultSearch(values, query, modes) {
  const matches = textMatcher(query, modes);
  const indices = [];
  for (const [index, fields] of values.entries()) {
    if (fields.some(matches) !== query.exclude) indices.push(index);
  }
  return indices;
}
