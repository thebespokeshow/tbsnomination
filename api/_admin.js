// api/_admin.js — TBS admin check. Admin = a "showrunner" row in chapter_members.
'use strict';
const { db, httpErr } = require('./_lib');

async function requireAdmin(req) {
  const h = req.headers.authorization || '';
  const token = h.replace(/^Bearer\s+/i, '').trim();
  if (!token) throw httpErr(401, 'Please sign in again.');
  const { data, error } = await db().auth.getUser(token);
  if (error || !data || !data.user || !data.user.email) throw httpErr(401, 'Please sign in again.');
  const email = data.user.email.toLowerCase();
  const pattern = email.replace(/[\\%_]/g, (c) => '\\' + c);
  const { data: rows, error: e } = await db().from('chapter_members')
    .select('email').eq('role', 'showrunner').ilike('email', pattern).limit(1);
  if (e) throw e;
  if (!rows || !rows.length) throw httpErr(403, 'This email is not a TBS admin.');
  return { email };
}
module.exports = { requireAdmin };
