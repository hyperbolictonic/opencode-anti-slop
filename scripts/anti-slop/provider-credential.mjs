/**
 * provider-credential.mjs — which credential may go to which endpoint.
 *
 * Endpoints are configurable; the OpenCode session and OPENCODE_API_KEY are
 * defaults for OpenCode only. Falling back to them for any other endpoint would
 * hand one provider's credential to another, so the embedding client, the
 * decision client and the doctor all ask here.
 *
 * Zero dependencies (Node >= 18, ESM).
 */

const OPENCODE_ORIGIN = 'https://opencode.ai';

/** True when a request to `endpoint` goes to OpenCode over HTTPS, so its session and default key may be sent. */
export function isOpencodeEndpoint(endpoint) {
  try {
    return new URL(endpoint).origin === OPENCODE_ORIGIN;
  } catch {
    return false;
  }
}

/** True for a server on this machine, which may need no key at all. */
export function isLoopbackEndpoint(endpoint) {
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(endpoint).hostname);
  } catch {
    return false;
  }
}

/**
 * The environment variable that holds the key for `endpoint`: the configured
 * name, else OPENCODE_API_KEY for OpenCode, else null (nothing may be assumed).
 */
export function keyEnvFor(endpoint, configured) {
  return configured || (isOpencodeEndpoint(endpoint) ? 'OPENCODE_API_KEY' : null);
}
