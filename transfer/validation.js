const te = new TextEncoder();

const fail = messageId => Object.assign(new Error(messageId), { messageId, messageArgs: [] });

const object = value => value && typeof value === 'object' && !Array.isArray(value);

const nullableString = value => value == null || typeof value === 'string';

const inRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

const validDate = value => value == null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));

const vaultFolderId = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value : undefined;

const pick = (source, names) => Object.fromEntries(names.filter(name => Object.hasOwn(source, name)).map(name => [name, source[name]]));

function array(input) {
  if (input == null) return [];
  if (!Array.isArray(input)) throw fail('transferInvalidFile');
  return input;
}

export { array, fail, inRange, nullableString, object, pick, te, validDate, vaultFolderId };
