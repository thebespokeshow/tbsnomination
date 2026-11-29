// api/admin-data.js — everything, for the TBS admin page.
'use strict';
const { db, send, fail } = require('./_lib');
const { requireAdmin } = require('./_admin');

module.exports = async function handler(req, res) {
  try {
    const me = await requireAdmin(req);
    const [ch, se, pa] = await Promise.all([
      db().from('chapters').select('id, name').order('name'),
      db().from('sessions').select('id, chapter_id, number, topic, session_date, start_time, venue, invites_sent_at').order('number'),
      db().from('panelists').select('id, session_id, full_name, title, company, photo_url, sort_order').order('sort_order'),
    ]);
    for (const r of [ch, se, pa]) if (r.error) throw r.error;
    send(res, 200, { me: me.email, chapters: ch.data, sessions: se.data, panelists: pa.data });
  } catch (err) { fail(res, err); }
};
