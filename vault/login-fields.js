import { b64, decStr, encrypt, protocolError, sha256 } from '../platform/crypto.js';
import { PASSKEY_FIELDS } from '../platform/passkey.js';
import { hiddenFieldHistory } from './login-details.js';

async function mapSecretFields(value, names, transform) {
  return Object.fromEntries(await Promise.all(names.map(async field => [field,
    value[field] == null ? null : await transform(value[field])])));
}

async function loginFieldsToBlob(c, key, item, value) {
  const decode = field => decStr(field, key);
  const login = c.login;
  const typeData = { type: 'login', ...await mapSecretFields(login, ['username', 'password', 'totp'], decode),
    passwordRevisionDate: login.passwordRevisionDate ?? null,
    autofillOnPageLoad: login.autofillOnPageLoad ?? null, httpAuthenticationEnabled: !!login.httpAuthenticationEnabled,
    uris: value.uris.map((uri, index) => ({ uri, match: loginUriMatch(item, value.review || {}, uri, index) })) };
  if (login.fido2Credentials?.length) typeData.fido2Credentials = await Promise.all(login.fido2Credentials.map(async credential => {
    const plain = await mapSecretFields(credential, PASSKEY_FIELDS, decode);
    return { ...plain, counter: Number(plain.counter), discoverable: plain.discoverable === 'true', creationDate: credential.creationDate };
  }));
  return {
    ...await mapSecretFields(c, ['name', 'notes'], decode), typeData,
    fields: await Promise.all((c.fields || []).map(async f => ({ ...f, ...await mapSecretFields(f, ['name', 'value'], decode) }))),
    passwordHistory: await Promise.all((c.passwordHistory || []).map(async h => ({ ...h, password: await decode(h.password) }))),
  };
}

async function writeLegacyBlobFields(c, blob, key) {
  const encode = value => encrypt(value, key), { type, ...login } = blob.typeData;
  Object.assign(c, await mapSecretFields(blob, ['name', 'notes'], encode));
  c.login = { ...login, ...await mapSecretFields(login, ['username', 'password', 'totp'], encode) };
  if (login.uris) c.login.uris = await Promise.all(login.uris.map(async row => ({ ...row,
    uri: row.uri == null ? null : await encode(row.uri),
    uriChecksum: row.uri == null ? null : await encode(b64(await sha256(row.uri))),
  })));
  if (login.fido2Credentials) c.login.fido2Credentials = await Promise.all(login.fido2Credentials.map(async credential => ({
    ...await mapSecretFields({ ...credential, counter: String(credential.counter), discoverable: String(credential.discoverable) }, PASSKEY_FIELDS, encode),
    creationDate: credential.creationDate,
  })));
  if (blob.fields) c.fields = await Promise.all(blob.fields.map(async f => ({ ...f, ...await mapSecretFields(f, ['name', 'value'], encode) })));
  if (blob.passwordHistory) c.passwordHistory = await Promise.all(blob.passwordHistory.map(async h => ({ ...h, password: await encode(h.password) })));
}

function copyLoginSettings(c, review) {
  if (Object.hasOwn(review, 'folderId')) c.folderId = review.folderId;
  if (Object.hasOwn(review, 'favorite')) c.favorite = review.favorite;
  if (Object.hasOwn(review, 'reprompt')) c.reprompt = review.reprompt ? 1 : 0;
}

function copyLoginOptions(login, review) {
  if (Object.hasOwn(review, 'autofillOnPageLoad')) login.autofillOnPageLoad = review.autofillOnPageLoad;
  if (Object.hasOwn(review, 'httpAuthenticationEnabled')) login.httpAuthenticationEnabled = review.httpAuthenticationEnabled;
  if (review.removePasskey) login.fido2Credentials = [];
}

function loginUriMatch(item, review, uri, index) {
  if (review.uris) return review.uris[index].match ?? null;
  const previous = item?.uris.indexOf(uri) ?? -1;
  const slot = previous >= 0 ? previous : index;
  return item?.uriStamp ? item.m?.[slot] ?? null : item?.raw.login?.uris?.[slot]?.match ?? null;
}

function updateLoginBlob(blob, c, item, value) {
  const review = value.review || {}, login = blob.typeData;
  const hidden = item?.raw.viewPassword === false;
  blob.name = value.name;
  blob.notes = value.notes || null;
  login.username = value.username || null;
  if (!hidden) {
    if ((login.password || '') !== (value.password || '')) {
      const now = new Date().toISOString();
      if (login.password) blob.passwordHistory = [{ password: login.password, lastUsedDate: now }, ...(blob.passwordHistory || [])].slice(0, 5);
      login.passwordRevisionDate = now;
    }
    login.password = value.password || null;
    login.totp = value.totp || null;
  }
  copyLoginSettings(c, review);
  copyLoginOptions(login, review);
  if (review.fields) {
    if (!hidden) {
      const prior = hiddenFieldHistory(blob.fields, review.fields).map(password => ({ password, lastUsedDate: new Date().toISOString() }));
      if (prior.length) blob.passwordHistory = [...prior, ...(blob.passwordHistory || [])].slice(0, 5);
    }
    const concealed = hidden ? (blob.fields || []).filter(field => field.type === 1) : [];
    let index = 0;
    blob.fields = review.fields.map(field => {
      if (hidden && field.type === 1) {
        const original = concealed[index++];
        if (!original || field.value || field.name !== (original.name ?? '')) throw protocolError('readOnlyLogin', 'This login is read-only');
        return original;
      }
      return { name: field.name || null, type: field.type, value: field.type === 3 ? null : field.value || null,
        linkedId: field.type === 3 ? field.linkedId : null };
    });
    if (index !== concealed.length) throw protocolError('readOnlyLogin', 'This login is read-only');
  }
  if (!item || review.uris || value.uris.some((uri, i) => uri !== item.uris[i]) || value.uris.length !== item.uris.length) {
    login.uris = value.uris.map((uri, i) => ({ uri, match: loginUriMatch(item, review, uri, i) }));
  }
  if (value.passkey) {
    const { counter, discoverable, ...passkey } = value.passkey;
    login.fido2Credentials = [{ ...passkey, counter: Number(counter), discoverable: discoverable === 'true' }];
  }
  if (value.passkeyCounter) login.fido2Credentials[value.passkeyCounter.index].counter = value.passkeyCounter.value;
}

async function writeLoginFields(key, item, v, c, newCipherKey) {
  const e = x => x ? encrypt(x, key) : null;
  const review = v.review || {};
  c.login ||= {};
  const now = new Date().toISOString();
  const hidden = item?.raw?.viewPassword === false;
  if (!hidden && item && (item.password || '') !== (v.password || '')) {
    if (item.password) c.passwordHistory = [{ password: await encrypt(item.password, key), lastUsedDate: now }, ...(c.passwordHistory || [])].slice(0, 5);
    c.login.passwordRevisionDate = now;
  }
  // Full edits use fresh encryption. Restricted fields may be unavailable to this client.
  const changed = (value, original, encrypted) => hidden && value === original ? encrypted : e(value);
  c.name = await changed(v.name, item?.name, c.name);
  c.notes = await changed(v.notes, item?.notes, c.notes);
  copyLoginSettings(c, review);
  copyLoginOptions(c.login, review);
  if (review.fields) {
    if (!hidden) {
      const prior = await Promise.all(hiddenFieldHistory(item?.fields, review.fields).map(async value => ({
        password: await encrypt(value, key), lastUsedDate: now,
      })));
      if (prior.length) c.passwordHistory = [...prior, ...(c.passwordHistory || [])].slice(0, 5);
    }
    // Users with concealed passwords can edit visible fields. Keep each
    // concealed row's ciphertext, in order, even when visible rows move.
    const concealed = hidden ? (c.fields || []).filter(f => f.type === 1) : [];
    let index = 0;
    const invalid = () => protocolError('readOnlyLogin', 'This login is read-only');
    c.fields = await Promise.all(review.fields.map(async f => {
      if (hidden && f.type === 1) {
        const original = concealed[index++];
        if (!original || f.value || f.name !== await decStr(original.name, key)) throw invalid();
        return original;
      }
      return { type: f.type, name: await e(f.name), value: f.type === 3 ? null : await e(f.value), linkedId: f.type === 3 ? f.linkedId : null };
    }));
    if (index !== concealed.length) throw invalid();
  }
  c.login.username = await changed(v.username, item?.username, c.login.username);
  if (!hidden) {
    c.login.password = await changed(v.password, item?.password, c.login.password);
    c.login.totp = await changed(v.totp, item?.totp, c.login.totp);
  }
  // Keep encrypted URLs omitted from an older offline profile's verified view
  // when a user is saving an unrelated field. Never sign an omitted URL.
  const sameUris = item && !newCipherKey && item.uris.length === v.uris.length && item.uris.every((uri, n) =>
    uri === v.uris[n] && (!review.uris || (review.uris[n].match ?? null) === (item.m?.[n] ?? null)));
  if (!sameUris || (!hidden && (c.login.uris?.length ?? 0) === item.uris.length)) c.login.uris = await Promise.all(v.uris.map(async (u, n) => {
    return {
      uri: await encrypt(u, key),
      uriChecksum: await encrypt(b64(await sha256(u)), key), // official clients drop a URI whose checksum doesn't match
      match: loginUriMatch(item, review, u, n),
    };
  }));
  // one passkey per login, as in the official clients: saving one replaces the old
  if (v.passkey) c.login.fido2Credentials = [{
    ...Object.fromEntries(await Promise.all(PASSKEY_FIELDS.map(async (k) => [k, await e(v.passkey[k])]))), creationDate: v.passkey.creationDate }];
  if (v.passkeyCounter) c.login.fido2Credentials[v.passkeyCounter.index].counter = await e(String(v.passkeyCounter.value));
  delete c.login.uri; // legacy single-URI field; the server would append it to uris
}

export { loginFieldsToBlob, updateLoginBlob, writeLegacyBlobFields, writeLoginFields };
