export async function boundedErrorJson(response) {
  const maxBytes = 256 * 1024;
  if (!response.headers.get('content-type')?.includes('json') || Number(response.headers.get('content-length')) > maxBytes) return;
  const reader = response.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder(), parts = [];
  try {
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return;
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
    return JSON.parse(parts.join('') + decoder.decode());
  } catch {} finally { reader.releaseLock(); }
}

export function isCipherRevisionConflict(error) {
  return error?.messageId === 'apiFailed' && (error.messageArgs?.[2] === 409 || error.revisionConflict === true);
}

export async function staleCipherResponse(response) {
  const json = await boundedErrorJson(response);
  const message = json?.message ?? json?.Message ?? json?.errorModel?.message ?? json?.ErrorModel?.Message;
  return typeof message === 'string' && /client copy of this cipher is out of date/i.test(message);
}
