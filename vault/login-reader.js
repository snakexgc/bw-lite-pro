import { loginTypeAllowed } from './item-types.js';
import { cipherCollectionIds, cipherKeyResolver, organizationKeySource, requiresUriChecksums } from './profile.js';
import { b64, clearKey, decStr, decrypt, protocolError, sha256, unb64 } from '../platform/crypto.js';
import { cipherBlob, openCipherBlob } from './cipher-blob.js';
import { PASSKEY_FIELDS } from '../platform/passkey.js';
import { PUBLIC_PASSKEY_FIELDS, isSummary, summaryPlacement } from './login-summary.js';
import { activeLogin, attachmentDetails } from './login-details.js';

const collator = new Intl.Collator();

function readPasskeys(login, decode, fields) {
  if (!login.fido2Credentials?.length) return undefined;
  return Promise.all(login.fido2Credentials.map(async f =>
    Object.fromEntries(await Promise.all(fields.map(async k => [k, await decode(f[k])])))));
}

const fillable = f => f && (f.type === 0 || f.type === 1);

function readFields(c, decode) {
  if (!c.fields?.length) return undefined;
  return Promise.all(c.fields.filter(fillable).map(async f => {
    const [name, value] = await Promise.all([decode(f.name), decode(f.value)]);
    return { type: f.type, name, value };
  }));
}

async function uriSourceStamp(c, profile) {
  const rows = Array.isArray(c.login?.uris) ? c.login.uris : [];
  const uris = rows.map(u => [u?.uri ?? null, u?.uriChecksum ?? null, u?.match ?? null]);
  const source = [!!c.key || requiresUriChecksums(profile), c.key ?? null, c.organizationId ?? null, uris];
  if (c.organizationId) source.push(...organizationKeySource(profile, c.organizationId));
  // A sealed blob authenticates its own URIs. For a structured response,
  // its Data mirror must not substitute for the actual Login URI list.
  if (typeof c.data === 'string' && c.data) source.push(c.data);
  return b64(await sha256(JSON.stringify(source)));
}

async function verifiedLoginUris(c, key, profile) {
  const required = !!c.key || requiresUriChecksums(profile);
  const source = Array.isArray(c.login?.uris) ? c.login.uris : [];
  const rows = await Promise.all(source.map(async u => {
    try {
      if (!u?.uri || (required && !u.uriChecksum)) return null;
      const uri = await decStr(u.uri, key);
      if (!uri || (u.uriChecksum && (await decStr(u.uriChecksum, key)) !== b64(await sha256(uri)))) return null;
      return { uri, match: u.match };
    } catch { return null; } // A damaged URI does not make the other login fields unavailable.
  }));
  const valid = rows.filter(Boolean);
  return { uris: valid.map(u => u.uri), m: valid.some(u => u.match != null) ? valid.map(u => u.match ?? null) : undefined };
}

async function readLogin(c, key, purpose, profile, stamp) {
  const sealed = cipherBlob(c);
  const blob = sealed && await openCipherBlob(sealed, key, decrypt, unb64, 'login');
  const source = blob || c, l = blob?.typeData ?? c.login ?? {};
  const decode = blob ? value => value == null ? '' : String(value) : encrypted => decStr(encrypted, key);
  const base = { id: c.id, rev: c.revisionDate, reprompt: c.reprompt === 1 || undefined,
    viewPassword: c.viewPassword === false ? false : undefined };
  if (purpose === 'history') {
    if (c.viewPassword === false) throw protocolError('readOnlyLogin', 'This login is read-only');
    const history = await Promise.all((source.passwordHistory || []).map(async row => ({
      lastUsedDate: row.lastUsedDate, password: await decode(row.password),
    })));
    return { ...base, history };
  }
  if (purpose === 'password' || purpose === 'totp') return { ...base, [purpose]: await decode(l[purpose]) };
  if (purpose === 'passkey-counter') {
    const counters = await readPasskeys(l, decode, ['counter']);
    return { ...base, hasCounter: counters?.some(p => Number(p.counter) > 0) ?? false };
  }
  if (purpose === 'passkey' || purpose === 'passkey-list') return { ...base,
    passkeys: await readPasskeys(l, decode, purpose === 'passkey' ? PASSKEY_FIELDS : PUBLIC_PASSKEY_FIELDS) };
  if (purpose === 'fill') {
    const [username, password, totp, fields] = await Promise.all([
      decode(l.username), decode(l.password), decode(l.totp), readFields(source, decode),
    ]);
    return { ...base, username, password, totp, fields };
  }
  const review = purpose === 'review', editing = purpose === 'edit' || review;
  if (!editing && purpose !== 'summary' && purpose !== 'full') throw new Error('Unknown login operation');
  const [name, username, uris, passkeys] = await Promise.all([
    decode(source.name), decode(l.username), blob ? blobLoginUris(l) : verifiedLoginUris(c, key, profile),
    editing ? undefined : readPasskeys(l, decode, purpose === 'summary' ? PUBLIC_PASSKEY_FIELDS : PASSKEY_FIELDS),
  ]);
  const display = { ...base, name, username, ...uris, passkeys, uriStamp: stamp ?? await uriSourceStamp(c, profile) };
  if (purpose === 'summary') {
    const summary = { ...display, ...summaryPlacement(c), favorite: !!c.favorite, note: !!source.notes || undefined, hasPassword: !!l.password || undefined,
      hasTotp: !!l.totp || undefined, hasFields: source.fields?.some(fillable) || undefined };
    if (!isSummary(summary)) throw protocolError('invalidVaultCache', 'Invalid vault cache');
    return summary;
  }
  const hidden = editing && c.viewPassword === false;
  const [notes, password, totp, fields] = await Promise.all([
    decode(source.notes), hidden ? undefined : decode(l.password),
    hidden ? undefined : decode(l.totp), editing ? undefined : readFields(source, decode),
  ]);
  if (!review) return { ...display, raw: c, key, notes, password, totp, fields };
  const created = l.fido2Credentials?.[0]?.creationDate;
  const passkeyDetails = !hidden && l.fido2Credentials?.length
    ? await readPasskeys(l, decode, ['rpId', 'userName']) : [];
  const passkeyCreatedAt = typeof created === 'string' && Number.isFinite(Date.parse(created))
    ? new Date(created).toISOString() : undefined;
  const custom = await Promise.all((source.fields || []).map(async f => ({
    type: f.type, name: await decode(f.name), linkedId: f.linkedId ?? null,
    value: f.type === 3 ? null : (f.type === 1 && hidden ? '' : await decode(f.value)),
  })));
  return { ...display, raw: c, key, notes, password, totp, fields: custom, reprompt: c.reprompt === 1,
    organizationId: c.organizationId ?? null, collectionIds: cipherCollectionIds(c) || [], folderId: c.folderId ?? null,
    favorite: !!c.favorite, autofillOnPageLoad: l.autofillOnPageLoad ?? null,
    httpAuthenticationEnabled: l.httpAuthenticationEnabled === true, hasPasskey: !!l.fido2Credentials?.length,
    passkeyCreatedAt, passkeyDetails,
    passwordHistoryDates: !hidden && Array.isArray(source.passwordHistory) ? source.passwordHistory.map(row => row?.lastUsedDate) : [],
    passwordRevisionDate: l.password ? l.passwordRevisionDate : undefined,
    attachments: await attachmentDetails(c.attachments, field => decStr(field, key)) };
}

function blobLoginUris(login) {
  const rows = (login.uris || []).filter(row => typeof row.uri === 'string' && row.uri);
  return { uris: rows.map(row => row.uri), m: rows.some(row => row.match != null) ? rows.map(row => row.match ?? null) : undefined };
}

async function decryptLogin(raw, profile, userKey, purpose = 'full') {
  if (!activeLogin(raw) || !loginTypeAllowed(profile, raw.organizationId)) throw protocolError('loginIncomplete', 'Login is unavailable');
  const key = await cipherKeyResolver(profile, userKey)(raw);
  try { return await readLogin(raw, key, purpose, profile); }
  finally { if (!['full', 'edit', 'review'].includes(purpose) && key !== userKey) clearKey(key); }
}

async function readVault(sync, userKey, prev, purpose) {
  const resolveKey = cipherKeyResolver(sync.profile, userKey);
  async function read(c) {
    const cached = prev?.get(c.id);
    const stamp = await uriSourceStamp(c, sync.profile);
    if (cached && cached.id === c.id && cached.rev != null && cached.rev === c.revisionDate
      && !!(cached.favorite ?? cached.raw?.favorite) === !!c.favorite
      && cached.uriStamp === stamp && !!cached.reprompt === (c.reprompt === 1) && (cached.viewPassword === false) === (c.viewPassword === false)) {
      // Personal filing and collection assignments can change without a new cipher revision.
      if (purpose === 'summary' && isSummary(cached)) {
        const placement = summaryPlacement(c);
        return cached.folderId === placement.folderId && cached.collectionIds?.length === placement.collectionIds.length &&
          cached.collectionIds.every((id, i) => id === placement.collectionIds[i]) ? cached : { ...cached, ...placement };
      }
      if (purpose === 'full' && cached.raw && cached.key && (!c.fields?.length || Array.isArray(cached.fields))) return cached;
    }
    let key;
    try {
      key = await resolveKey(c);
      return await readLogin(c, key, purpose, sync.profile, stamp);
    } catch (e) {
      console.warn('Skipping undecryptable item', c.id, e);
    } finally {
      if (purpose === 'summary' && c.key) clearKey(key);
    }
  }
  const logins = sync.ciphers.filter(c => activeLogin(c) && loginTypeAllowed(sync.profile, c.organizationId));
  const out = [];
  // Avoid queuing thousands of native crypto operations and temporary buffers in a single UI turn.
  for (let offset = 0; offset < logins.length; offset += 64) {
    out.push(...await Promise.all(logins.slice(offset, offset + 64).map(read)));
  }
  return out.filter(Boolean).sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.username, b.username));
}

const listVault = (sync, userKey, prev) => readVault(sync, userKey, prev, 'summary');

const decryptVault = (sync, userKey, prev) => readVault(sync, userKey, prev, 'full');

export { blobLoginUris, decryptLogin, decryptVault, listVault, uriSourceStamp, verifiedLoginUris };
