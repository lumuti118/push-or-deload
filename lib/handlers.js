'use strict';
const crypto = require('node:crypto');
const H = require('./hevy'); const { analyse } = require('./engine'); const { demo } = require('./demo');
const json = (res, code, body, headers = {}) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(body)); };
const go = (res, url, headers = {}) => { res.writeHead(302, { location: url, ...headers }); res.end(); };

async function login(req, res) {
  if (!H.configured()) return json(res, 503, { error: 'OAuth is not configured on this deployment yet. The synthetic demo works without an account.' });
  const state = crypto.randomBytes(24).toString('base64url');
  return go(res, H.authorizeUrl(state), { 'set-cookie': H.cookie('hevy_state', state, 600) });
}
async function callback(req, res, url) {
  const q = url.searchParams, state = H.cookies(req).hevy_state;
  if (q.get('error')) return go(res, '/?error=declined');
  if (!state || q.get('state') !== state) return go(res, '/?error=state');
  try {
    const t = await H.tokenRequest({ grant_type: 'authorization_code', code: q.get('code') });
    const session = { access: t.access_token, refresh: t.refresh_token, expiresAt: Date.now() + (t.expires_in || 3600) * 1000, username: t.username || null };
    return go(res, '/?connected=1', { 'set-cookie': [H.cookie('hevy_session', H.seal(session), 60 * 60 * 24 * 30), H.cookie('hevy_state', '', 0)] });
  } catch { return go(res, '/?error=exchange'); }
}
async function me(req, res) {
  let session = H.unseal(H.cookies(req).hevy_session || '');
  if (!session) return json(res, 401, { error: 'not connected', oauthConfigured: H.configured() });
  try {
    const f = await H.freshSession(session); session = f.session;
    const headers = f.refreshed ? { 'set-cookie': H.cookie('hevy_session', H.seal(session), 60 * 60 * 24 * 30) } : {};
    const w = await H.workouts(session.access);
    return json(res, 200, { source: 'hevy', username: session.username, ...analyse(w) }, headers);
  } catch (e) { return json(res, e.code === 401 ? 401 : 502, { error: e.message }); }
}
const demoHandler = (req, res, url) => json(res, 200, {
  source: 'synthetic-demo',
  note: 'Synthetic training history, generated for this demo. Not a real lifter, and not Hevy user data.',
  ...analyse(demo(url.searchParams.get('case') || 'mixed')),
});
const logout = (req, res) => go(res, '/', { 'set-cookie': H.cookie('hevy_session', '', 0) });
module.exports = { login, callback, me, demoHandler, logout, json };
