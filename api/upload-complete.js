// api/upload-complete.js
// Step 2: after the browser finishes sending a file to Drive, confirm it really
// landed in this session's folder, then record it so the dashboard counts it.
'use strict';

const { db, httpErr, send, fail, authedMember, googleToken } = require('./_lib');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(res, 405, { error: 'Use POST.' }); }
  try {
    const me = await authedMember(req);
    const b = req.body || {};
    const kind = String(b.kind || '');
    const fileId = String(b.fileId || '');
    if (!['video', 'clip', 'photo'].includes(kind)) throw httpErr(400, 'Unknown upload type.');
    if (!/^[A-Za-z0-9_-]{10,}$/.test(fileId)) throw httpErr(400, 'Missing file reference.');

    const { data: session } = await db().from('sessions')
      .select('id, chapter_id, drive_folder_id').eq('id', String(b.sessionId || '')).maybeSingle();
    if (!session || session.chapter_id !== me.chapterId || !session.drive_folder_id) throw httpErr(403, 'You cannot upload to this session.');

    const token = await googleToken();
    const r = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?fields=id,name,size,parents', {
      headers: { Authorization: 'Bearer ' + token },
    });
    const f = await r.json().catch(() => ({}));
    if (!r.ok || !f.id) throw httpErr(400, 'We could not confirm that upload.');
    if (!Array.isArray(f.parents) || !f.parents.includes(session.drive_folder_id)) throw httpErr(400, 'That file is not in this session.');

    const { error } = await db().from('uploads').upsert({
      session_id: session.id,
      chapter_id: session.chapter_id,
      kind,
      drive_file_id: f.id,
      file_name: f.name,
      size_bytes: f.size ? Number(f.size) : null,
      uploaded_by: me.email,
    }, { onConflict: 'drive_file_id', ignoreDuplicates: true });
    if (error) throw error;
    return send(res, 200, { success: true });
  } catch (err) {
    return fail(res, err);
  }
};
