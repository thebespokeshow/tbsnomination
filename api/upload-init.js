// api/upload-init.js
// Step 1 of an upload: checks who is asking, prepares the Drive folder, and
// returns a one-time Google upload address. The file itself then goes straight
// from the browser to Drive (it never passes through this server).
'use strict';

const { db, httpErr, send, fail, authedMember, googleToken, ensureSessionFolder, cleanName } = require('./_lib');

const LIMITS = { video: 10 * 1024 ** 3, clip: 2 * 1024 ** 3, photo: 40 * 1024 ** 2 };
const VIDEO_EXT = /\.(mp4|mov|m4v|mkv|webm|avi|mts)$/i;
const IMAGE_EXT = /\.(jpe?g|png|heic|heif|webp)$/i;

function stamp() {
  return new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(res, 405, { error: 'Use POST.' }); }
  try {
    const me = await authedMember(req);
    const b = req.body || {};
    const kind = String(b.kind || '');
    const fileName = String(b.fileName || '');
    const mime = String(b.mimeType || '');
    const size = Number(b.size);

    if (!LIMITS[kind]) throw httpErr(400, 'Unknown upload type.');
    if (!fileName) throw httpErr(400, 'Missing file name.');
    if (!Number.isFinite(size) || size <= 0) throw httpErr(400, 'That file looks empty.');
    if (size > LIMITS[kind]) {
      throw httpErr(400, 'That file is too large (limit ' + Math.round(LIMITS[kind] / 1024 ** 2) + ' MB).');
    }
    const okType = kind === 'photo'
      ? (mime.startsWith('image/') || IMAGE_EXT.test(fileName))
      : (mime.startsWith('video/') || VIDEO_EXT.test(fileName));
    if (!okType) throw httpErr(400, kind === 'photo' ? 'Please choose a photo (JPG, PNG or HEIC).' : 'Please choose a video file (MP4 or MOV).');

    const { data: session } = await db().from('sessions')
      .select('id, chapter_id, number, topic, drive_folder_id').eq('id', String(b.sessionId || '')).maybeSingle();
    if (!session || session.chapter_id !== me.chapterId) throw httpErr(403, 'You cannot upload to this session.');
    const { data: chapter } = await db().from('chapters').select('id, name, drive_folder_id').eq('id', me.chapterId).maybeSingle();
    if (!chapter) throw httpErr(403, 'Chapter not found.');

    const folderId = await ensureSessionFolder(session, chapter);
    const token = await googleToken();
    const origin = /^https:\/\/([a-z0-9-]+\.)*(thebespokeshow\.site|vercel\.app)$/i.test(req.headers.origin || '')
      ? req.headers.origin : 'https://www.thebespokeshow.site';

    const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mime || 'application/octet-stream',
        'X-Upload-Content-Length': String(size),
        Origin: origin,
      },
      body: JSON.stringify({ name: kind + '_' + stamp() + '_' + cleanName(fileName, 120), parents: [folderId] }),
    });
    const uploadUrl = r.headers.get('location');
    if (!r.ok || !uploadUrl) {
      console.error('[drive init]', r.status, await r.text().catch(() => ''));
      throw httpErr(502, 'Could not start the upload. Please try again shortly.');
    }
    return send(res, 200, { uploadUrl });
  } catch (err) {
    return fail(res, err);
  }
};
