'use strict';
/* Hevy OAuth, per https://developers.hevy.com/authentication
   - authorize: https://hevy.com/oauth/authorize?client_id&redirect_uri&state
   - token: POST https://hevy.com/api/token (form), code single-use, 10 min
   - access token 1h, Bearer; refresh token single-use and rotates
   - scopes on our app: read-workout + read-profile. No write access at all.
   Secret stays server-side. Tokens live only in an encrypted httpOnly cookie;
   there is no database and no training data is stored. */
const crypto = require('node:crypto');
const env = () => ({
  id: process.env.HEVY_CLIENT_ID, secret: process.env.HEVY_CLIENT_SECRET,
  redirect: process.env.HEVY_REDIRECT_URI,
  session: process.env.SESSION_SECRET || process.env.HEVY_CLIENT_SECRET,
});
const configured = () => { const e = env(); return Boolean(e.id && e.secret && e.redirect); };

function key() { return crypto.createHash('sha256').update(String(env().session || '')).digest(); }
function seal(obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}
function unseal(s) {
  try {
    const b = Buffer.from(s, 'base64url'), d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
  } catch { return null; }
}
const cookies = req => Object.fromEntries(String(req.headers.cookie || '').split(';').map(p => p.trim().split(/=(.*)/s).slice(0, 2)).filter(p => p[0]));
const cookie = (name, value, maxAge) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

function authorizeUrl(state) {
  const e = env();
  return `https://hevy.com/oauth/authorize?${new URLSearchParams({ client_id: e.id, redirect_uri: e.redirect, state })}`;
}
async function tokenRequest(params) {
  const e = env();
  const r = await fetch('https://hevy.com/api/token', { method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...params, client_id: e.id, client_secret: e.secret }) });
  if (!r.ok) throw new Error(`Hevy token exchange failed (${r.status})`);
  return r.json();
}
/* Returns {session, refreshed} — caller MUST persist a rotated refresh token
   before using the access token, or the grant is lost. */
async function freshSession(session) {
  if (!session) return { session: null, refreshed: false };
  if (Date.now() < session.expiresAt - 60000) return { session, refreshed: false };
  const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: session.refresh });
  return { refreshed: true, session: { ...session, access: t.access_token, refresh: t.refresh_token, expiresAt: Date.now() + (t.expires_in || 3600) * 1000 } };
}
async function workouts(access, maxPages = 8) {
  const out = [];
  for (let page = 1; page <= maxPages; page++) {
    const r = await fetch(`https://api.hevyapp.com/v1/workouts?page=${page}&pageSize=10`,
      { headers: { authorization: `Bearer ${access}` } });
    if (r.status === 401) throw Object.assign(new Error('Hevy session expired'), { code: 401 });
    if (!r.ok) throw new Error(`Hevy API ${r.status}`);
    const j = await r.json();
    out.push(...(j.workouts || []));
    if (!j.workouts?.length || page >= (j.page_count || page)) break;
  }
  return out;
}
module.exports = { env, configured, seal, unseal, cookies, cookie, authorizeUrl, tokenRequest, freshSession, workouts };
