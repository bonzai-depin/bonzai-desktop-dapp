/**
 * Sign in with OpenRouter, in the browser: OAuth with PKCE, no client secret and no BonzAI server.
 * The user approves on openrouter.ai and comes back with a one-time code; the code and the verifier
 * kept in this tab are exchanged for an API key the user controls and can revoke.
 * Reference: https://openrouter.ai/docs/guides/overview/auth/oauth
 */
const VERIFIER = 'bonzai.openrouter.verifier';
const STATE = 'bonzai.openrouter.state';
const AUTHORIZE = 'https://openrouter.ai/auth';
const EXCHANGE = 'https://openrouter.ai/api/v1/auth/keys';

const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function createOpenRouterAuth({ session, crypto = globalThis.crypto, fetchImpl = globalThis.fetch }) {
  const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
  /** The address to send the user to. `limit` (USD) prefills the key's spending cap; the user can change it. */
  async function begin({ callbackUrl, limit = 10, label = 'BonzAI' }) {
    const verifier = random(), state = random();
    session.setItem(VERIFIER, verifier);
    session.setItem(STATE, state);
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    const query = new URLSearchParams({ callback_url: callbackUrl, code_challenge: challenge, code_challenge_method: 'S256', key_label: label, state });
    if (Number.isFinite(limit) && limit > 0) query.set('limit', String(Math.round(limit * 100) / 100));
    return `${AUTHORIZE}?${query}`;
  }
  /** Only a tab that started a sign-in consumes a `?code=`: other pages use that parameter too. */
  const pending = () => session.getItem(VERIFIER) !== null;
  /** Exchanges the returned code for the key. The verifier is spent whether or not it succeeds. */
  async function finish({ code, state }) {
    const verifier = session.getItem(VERIFIER), expected = session.getItem(STATE);
    session.removeItem(VERIFIER);
    session.removeItem(STATE);
    if (!verifier) throw new Error('This sign-in was not started in this tab. Sign in with OpenRouter again.');
    if (!code || state !== expected) throw new Error('OpenRouter sign-in could not be verified. Sign in again.');
    let response;
    try { response = await fetchImpl(EXCHANGE, { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }) }); }
    catch { throw new Error('OpenRouter could not be reached. Check your connection and sign in again.'); }
    if (!response.ok) throw new Error(response.status === 403 ? 'This OpenRouter sign-in expired. Sign in again.' : `OpenRouter sign-in failed (${response.status}).`);
    const { key } = await response.json();
    if (typeof key !== 'string' || !key) throw new Error('OpenRouter returned no key. Sign in again.');
    return key;
  }
  return { begin, pending, finish };
}
