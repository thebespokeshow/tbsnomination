// api/_lib.js
// Shared helpers for the chapter portal API routes (the leading underscore
// keeps Vercel from exposing this file as a route).
'use strict';

const { createClient } = require('@supabase/supabase-js');

let _db = null;
function db() {
  if (!_db) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_KEY;
    if (!url || !key) throw httpErr(500, 'Server is missing Supabase settings.');
    _db = createClient(url, key, { auth: { persistSession: false } });
  }
  return _db;
}

function httpErr(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function send(res, status, body) {
  res.setHeader('Content-Type', 'application/json');
  res.status(status).json(body);
}

function fail(res, err) {
  const status = err && err.status ? err.status : 500;
  if (status >= 500) console.error('[portal api]', err && err.stack ? err.stack : err);
  send(res, status, { error: status >= 500 && !err.status ? 'Something went wrong. Please try again.' : err.message });
}

/* Who is calling? Verifies the Supabase login token and finds their chapter. */
async function authedMember(req) {
  const h = req.headers.authorization || '';
  const token = h.replace(/^Bearer\s+/i, '').trim();
  if (!token) throw httpErr(401, 'Please sign in again.');
  const { data, error } = await db().auth.getUser(token);
  if (error || !data || !data.user || !data.user.email) throw httpErr(401, 'Please sign in again.');
  const email = data.user.email.toLowerCase();
  const pattern = email.replace(/[\\%_]/g, (c) => '\\' + c);
  const { data: rows, error: mErr } = await db()
    .from('chapter_members').select('chapter_id, full_name')
    .ilike('email', pattern).limit(1);
  if (mErr) throw mErr;
  if (!rows || !rows.length) throw httpErr(403, 'This email is not linked to a chapter.');
  return { email, chapterId: rows[0].chapter_id, name: rows[0].full_name };
}

/* Google access token from the stored refresh token (cached while warm). */
let _g = { token: null, exp: 0 };
async function googleToken() {
  if (_g.token && Date.now() < _g.exp - 60000) return _g.token;
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REFRESH_TOKEN) {
    throw httpErr(500, 'Storage is not configured yet.');
  }
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      refresh_token: GOOGLE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    console.error('[google token]', r.status, JSON.stringify(j));
    throw httpErr(502, 'Storage is temporarily unavailable. Please try again shortly.');
  }
  _g = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return _g.token;
}

async function createFolder(name, parentId) {
  const token = await googleToken();
  const body = { name, mimeType: 'application/vnd.google-apps.folder' };
  if (parentId) body.parents = [parentId];
  const r = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) {
    console.error('[drive folder]', r.status, JSON.stringify(j));
    throw httpErr(502, 'Could not prepare storage. Please try again shortly.');
  }
  return j.id;
}

function cleanName(s, max) {
  return String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max || 80) || 'untitled';
}

/* Root folder > chapter folder > session folder, created on first use. */
async function ensureSessionFolder(session, chapter) {
  if (session.drive_folder_id) return session.drive_folder_id;

  let rootId = null;
  const { data: setting } = await db().from('app_settings').select('value').eq('key', 'drive_root_folder').maybeSingle();
  if (setting && setting.value) rootId = setting.value;
  if (!rootId) {
    rootId = await createFolder('TBS Chapter Uploads', null);
    await db().from('app_settings').upsert({ key: 'drive_root_folder', value: rootId });
  }

  let chapterFolder = chapter.drive_folder_id;
  if (!chapterFolder) {
    chapterFolder = await createFolder(cleanName(chapter.name, 80), rootId);
    await db().from('chapters').update({ drive_folder_id: chapterFolder }).eq('id', chapter.id);
  }

  const label = 'Session ' + String(session.number).padStart(2, '0') + ' - ' + cleanName(session.topic, 60);
  const sessionFolder = await createFolder(label, chapterFolder);
  await db().from('sessions').update({ drive_folder_id: sessionFolder }).eq('id', session.id);
  return sessionFolder;
}

module.exports = { db, httpErr, send, fail, authedMember, googleToken, ensureSessionFolder, cleanName };
