// api/admin-photo.js — upload (or remove) a panellist photo. Browser sends a
// small, already-cropped JPEG as a data URL.
'use strict';
const { db, httpErr, send, fail } = require('./_lib');
const { requireAdmin } = require('./_admin');

const BUCKET = 'panelist-photos';

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(res, 405, { error: 'Use POST.' }); }
  try {
    await requireAdmin(req);
    const b = req.body || {};
    const id = String(b.panelistId || '');
    if (!/^[0-9a-f-]{32,40}$/i.test(id)) throw httpErr(400, 'Unknown panellist.');
    const { data: p } = await db().from('panelists').select('id').eq('id', id).maybeSingle();
    if (!p) throw httpErr(404, 'Panellist not found.');
    const path = id + '.jpg';

    if (b.remove) {
      await db().storage.from(BUCKET).remove([path]);
      const { error } = await db().from('panelists').update({ photo_url: null }).eq('id', id);
      if (error) throw error;
      return send(res, 200, { photo_url: null });
    }

    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.image || ''));
    if (!m) throw httpErr(400, 'Send a JPEG image.');
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length > 3 * 1024 * 1024) throw httpErr(400, 'Image is too large.');
    const up = await db().storage.from(BUCKET).upload(path, buf, { contentType: 'image/jpeg', upsert: true, cacheControl: '3600' });
    if (up.error) throw up.error;
    const base = db().storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    const url = base + '?v=' + Date.now();
    const { error } = await db().from('panelists').update({ photo_url: url }).eq('id', id);
    if (error) throw error;
    send(res, 200, { photo_url: url });
  } catch (err) { fail(res, err); }
};
