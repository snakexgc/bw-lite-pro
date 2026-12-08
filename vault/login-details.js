export const activeLogin = raw => raw?.type === 1 && raw.deletedDate == null && raw.archivedDate == null && raw.partialData == null;

export function canDeleteLogin(raw) {
  return activeLogin(raw) && (raw.permissions?.delete ?? !raw.organizationId) === true;
}

export function hiddenFieldHistory(previous, next) {
  const values = fields => new Map((fields || []).filter(field => field.type === 1 && field.name && field.value)
    .map(field => [field.name, field.value]));
  const current = values(next);
  return [...values(previous)].filter(([name, value]) => current.get(name) !== value)
    .map(([name, value]) => name + ': ' + value).reverse();
}

export async function attachmentDetails(attachments, decode) {
  return Promise.all((attachments || []).map(async file => {
    try { return { name: await decode(file.fileName), size: file.sizeName ?? (file.size != null ? String(file.size) : '') }; }
    catch { return { name: '', size: '' }; }
  }));
}
