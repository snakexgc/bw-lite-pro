// Read the claims in a token received from the configured identity provider.
// Decoding the payload does not authenticate its signature.
export function accessTokenClaims(accessToken) {
  try {
    const parts = accessToken.split('.');
    if (parts.length !== 3) return {};
    const raw = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(raw, c => c.charCodeAt(0))));
  }
  catch { return {}; }
}
