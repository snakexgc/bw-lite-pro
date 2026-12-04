export const savedSites = (item, capturedUrl) => item ? (item.uris ?? []).map((uri, i) => ({ uri, match: item.m?.[i] ?? null, sourceIndex: i }))
  : [{ uri: capturedUrl, match: null, sourceIndex: null }];

export function normalizeLoginReviewDraft(values, item, capturedUrl) {
  const { autofillOnPageLoad, httpAuthenticationEnabled, ...result } = values || {};
  if (!Array.isArray(result.uris)) return result;
  const saved = item ? savedSites(item, capturedUrl) : [];
  const remaining = new Set(saved.map(site => site.sourceIndex));
  const rows = result.uris.map(site => ({ uri: site.uri, match: null, sourceIndex: null }));
  const assign = (i, index) => {
    if (remaining.delete(index)) Object.assign(rows[i], { match: saved[index].match, sourceIndex: index });
  };
  // New drafts identify the original row even when it moves, is renamed, or
  // takes another row's URL. A newly added website uses the default rule.
  const legacy = [];
  result.uris.forEach((site, i) => {
    if (Object.hasOwn(site, 'sourceIndex')) assign(i, site.sourceIndex);
    else legacy.push(i);
  });
  // Old drafts had no row identity. Reserve surviving URLs first, then pair
  // renamed rows by their prior rule and position. Never import a draft rule.
  for (const i of legacy) {
    const site = result.uris[i], same = [...remaining].filter(n => saved[n].uri === site.uri);
    assign(i, same.find(n => saved[n].match === site.match) ?? same[0]);
  }
  for (const i of legacy) {
    if (rows[i].sourceIndex !== null) continue;
    const sameRule = [...remaining].filter(n => saved[n].match === result.uris[i].match);
    assign(i, sameRule.includes(i) ? i : sameRule[0]);
  }
  for (const i of legacy) if (rows[i].sourceIndex === null) assign(i, remaining.has(i) ? i : remaining.values().next().value);
  result.uris = rows;
  return result;
}
