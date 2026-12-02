// api/admin-invite.js — formal panellist invitations for one session, from hello@thebespokeshow.site.
// One email per panellist, with the .ics attached. The session's Chapter President and
// Faculty Advisor are cc'd. Replies go to hello@thebespokeshow.site.
'use strict';
const crypto = require('crypto');
const { db, httpErr, send, fail } = require('./_lib');
const { requireAdmin } = require('./_admin');

const FROM = process.env.TBS_FROM_EMAIL || 'The Bespoke Show <hello@thebespokeshow.site>';
const ORGANIZER = 'hello@thebespokeshow.site';
const CC_ROLES = ['president', 'faculty_advisor'];

function icsEsc(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
function cn(s) { return '"' + String(s || '').replace(/["\r\n]/g, '') + '"'; }
function fold(line) { const out = []; while (line.length > 74) { out.push(line.slice(0, 74)); line = ' ' + line.slice(74); } out.push(line); return out.join('\r\n'); }
function utc(d) { return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
function istToDate(date, time) { return new Date(date + 'T' + time.slice(0, 5) + ':00+05:30'); }
function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function buildIcs(o) {
  const L = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//The Bespoke Show//Chapter Portal//EN', 'CALSCALE:GREGORIAN', 'METHOD:REQUEST',
    'BEGIN:VEVENT',
    'UID:' + o.uid, 'SEQUENCE:' + o.seq, 'DTSTAMP:' + utc(new Date()),
    'DTSTART:' + utc(o.start), 'DTEND:' + utc(o.end),
    'SUMMARY:' + icsEsc(o.summary), 'DESCRIPTION:' + icsEsc(o.description), 'LOCATION:' + icsEsc(o.venue),
    'ORGANIZER;CN=The Bespoke Show:mailto:' + ORGANIZER,
    'ATTENDEE;CN=' + cn(o.name) + ';ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:' + o.email,
  ];
  (o.cc || []).forEach((c) => L.push('ATTENDEE;CN=' + cn(c.name) + ';ROLE=OPT-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:' + c.email));
  L.push(
    'STATUS:CONFIRMED', 'TRANSP:OPAQUE',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Tomorrow: ' + icsEsc(o.summary), 'TRIGGER:-P1D', 'END:VALARM',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Starting soon: ' + icsEsc(o.summary), 'TRIGGER:-PT1H', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'
  );
  return L.map(fold).join('\r\n') + '\r\n';
}


const AMBER = '#b9751c', INK = '#1d1b18', MUTED = '#6b655c', LINE = '#e6dfd2', PAPER = '#f6f3ec';

function greetName(n) {
  const m = String(n).match(/^(dr|prof)\.?\s+(\S+)/i);
  return m ? (m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() + '. ' + m[2]) : String(n).split(' ')[0];
}

function buildHtml(o) {
  const { r, s, chapter, panel, when, isUpdate, hasCc } = o;
  const college = chapter ? chapter.name : 'the college';
  const intro = isUpdate
    ? 'The details for this session have been updated. Accept the attached invitation and your calendar will refresh.'
    : 'Thank you for accepting our invitation to join us. We look forward to a thoughtful and memorable conversation.' +
      (hasCc ? '<br><br>The college&rsquo;s Chapter President and Faculty Advisor are copied on this email.' : '');
  const whereHtml = '<b>' + esc(college) + '</b>' + (s.venue ? '<br>' + esc(s.venue) : '') +
    (chapter && chapter.address ? '<br><span style="color:' + MUTED + ';font-size:14px">' + esc(chapter.address) + '</span>' : '') +
    (chapter && chapter.map_url ? '<br><a href="' + esc(chapter.map_url) + '" style="color:' + AMBER + ';font-size:14px;text-decoration:none;font-weight:700">View on Google Maps &rarr;</a>' : '');
  const rows = panel.map((p) => {
    const line = [p.title, p.company].filter(Boolean).join(' · ');
    const img = p.photo_url
      ? '<img src="' + esc(p.photo_url) + '" width="56" height="56" alt="" style="display:block;width:56px;height:56px;border-radius:50%;object-fit:cover;border:1px solid ' + LINE + '">'
      : '<div style="width:56px;height:56px;border-radius:50%;background:' + PAPER + ';border:1px solid ' + LINE + ';text-align:center;line-height:56px;font-weight:700;color:' + AMBER + ';font-size:16px">' + esc(p.full_name.replace(/^(dr|mr|ms|mrs|prof)\.?\s+/i, '').split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join('')) + '</div>';
    return '<tr><td width="72" valign="top" style="padding:10px 0">' + img + '</td><td valign="middle" style="padding:10px 0"><div style="font-size:16px;font-weight:700;color:' + INK + '">' + esc(p.full_name) + '</div>' +
      (line ? '<div style="font-size:14px;color:' + MUTED + ';line-height:1.4">' + esc(line) + '</div>' : '') + '</td></tr>';
  }).join('');
  const detail = (label, value) => '<tr><td style="padding:6px 0;width:90px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:' + AMBER + ';font-weight:700" valign="top">' + label + '</td><td style="padding:6px 0;font-size:16px;color:' + INK + '" valign="top">' + value + '</td></tr>';

  return '<!doctype html><html><body style="margin:0;padding:0;background:' + PAPER + '">' +
  '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:' + PAPER + ';padding:24px 12px"><tr><td align="center">' +
  '<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid ' + LINE + ';font-family:Helvetica,Arial,sans-serif">' +
    '<tr><td style="padding:28px 36px 0"><img src="https://www.thebespokeshow.site/images/tbs-logo.png" height="44" alt="The Bespoke Show" style="display:block;height:44px;width:auto;border:0"></td></tr>' +
    '<tr><td style="padding:28px 36px 0"><div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:' + AMBER + ';font-weight:700">' + (isUpdate ? 'Session update' : "You're invited") + ' · ' + esc(college) + '</div>' +
      '<div style="font-family:Georgia,Times,serif;font-size:30px;line-height:1.22;color:' + INK + ';font-weight:700;margin-top:12px">' + esc(s.topic) + '</div></td></tr>' +
    '<tr><td style="padding:18px 36px 0;font-size:16px;line-height:1.6;color:' + INK + '">Hello ' + esc(greetName(r.name)) + ',<br><br>' + intro + '</td></tr>' +
    '<tr><td style="padding:22px 36px 0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-top:1px solid ' + LINE + ';border-bottom:1px solid ' + LINE + ';padding:10px 0">' +
      detail('When', esc(when)) + detail('Where', whereHtml) + (s.moderator_name ? detail('Moderator', esc(s.moderator_name) + (s.moderator_role ? ', ' + esc(s.moderator_role) : '')) : '') +
    '</table></td></tr>' +
    (rows ? '<tr><td style="padding:26px 36px 0"><div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:' + AMBER + ';font-weight:700;padding-bottom:6px">On the panel</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0">' + rows + '</table></td></tr>' : '') +
    '<tr><td style="padding:26px 36px 0;font-size:15px;line-height:1.6;color:' + INK + '">Every Bespoke Show session is run by student showrunners from the college. They will coordinate your pick-up and drop directly.<br><br>The calendar invitation is attached to this email. Accept it to hold the date, and Google, Outlook and Apple calendars will add it automatically.</td></tr>' +
    '<tr><td style="padding:28px 36px 0"><div style="background:' + INK + ';padding:22px 24px;color:#ffffff"><div style="font-family:Georgia,serif;font-size:20px;font-style:italic;line-height:1.3">Real People. Real Perspectives.</div>' +
      '<div style="font-size:13px;line-height:1.6;color:#d9d2c4;margin-top:8px">The Bespoke Show brings working leaders onto college stages to talk about careers as they actually unfold, so students learn from people who have done the work.</div></div></td></tr>' +
    '<tr><td style="padding:24px 36px 32px;font-size:15px;line-height:1.6;color:' + INK + '">Warm regards,<br><b>Sid</b><br><span style="color:' + MUTED + '">The Bespoke Show</span><br>' +
      '<a href="mailto:hello@thebespokeshow.site" style="color:' + AMBER + ';text-decoration:none">hello@thebespokeshow.site</a> &nbsp;|&nbsp; +91 9900092156<br>' +
      '<a href="https://www.thebespokeshow.site" style="color:' + AMBER + ';text-decoration:none">thebespokeshow.site</a></td></tr>' +
  '<tr><td align="center" style="padding:20px 36px 24px;border-top:1px solid ' + LINE + ';background:' + PAPER + ';font-size:13px;line-height:1.9;color:' + MUTED + '">' +
    '<a href="https://www.thebespokeshow.site/gallery" style="color:' + INK + ';text-decoration:none;font-weight:700">Watch past sessions</a> &nbsp;&middot;&nbsp; ' +
    '<a href="https://www.thebespokeshow.site/nominate" style="color:' + INK + ';text-decoration:none;font-weight:700">Nominate a speaker</a> &nbsp;&middot;&nbsp; ' +
    '<a href="https://www.thebespokeshow.site/host" style="color:' + INK + ';text-decoration:none;font-weight:700">Start a chapter</a> &nbsp;&middot;&nbsp; ' +
    '<a href="https://junior.thebespokeshow.site" style="color:' + INK + ';text-decoration:none;font-weight:700">TBS Junior</a>' +
    '<br>&reg; The Bespoke Show is a registered trademark. Bengaluru, India.</td></tr>' +
  '</table>' +
  '</td></tr></table></body></html>';
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(res, 405, { error: 'Use POST.' }); }
  try {
    const me = await requireAdmin(req);
    const b = req.body || {};
    const { data: s } = await db().from('sessions').select('*').eq('id', String(b.sessionId || '')).maybeSingle();
    if (!s) throw httpErr(404, 'Session not found.');
    const missing = [];
    if (!s.session_date) missing.push('date');
    if (!s.start_time) missing.push('start time');
    if (missing.length) throw httpErr(400, 'Set the ' + missing.join(', ') + ' first.');

    const [{ data: chapter }, { data: members }, { data: panel }] = await Promise.all([
      db().from('chapters').select('*').eq('id', s.chapter_id).maybeSingle(),
      db().from('chapter_members').select('email, full_name, role').eq('chapter_id', s.chapter_id).in('role', CC_ROLES),
      db().from('panelists').select('id, full_name, title, company, email, photo_url, sort_order').eq('session_id', s.id).order('sort_order'),
    ]);

    // Recipients: panellists only. Chapter President + Faculty Advisor are cc'd (any that exist).
    const seen = new Set(), to = [];
    (panel || []).forEach((p) => {
      const e = String(p.email || '').trim().toLowerCase();
      if (e && !seen.has(e)) { seen.add(e); to.push({ id: p.id, email: e, name: p.full_name || e }); }
    });
    const ccAll = [], ccSeen = new Set();
    (members || []).forEach((m) => {
      const e = String(m.email || '').trim().toLowerCase();
      if (e && !ccSeen.has(e)) { ccSeen.add(e); ccAll.push({ email: e, name: m.full_name || e }); }
    });
    const noEmail = (panel || []).filter((p) => !p.email).map((p) => p.full_name);

    const updateAll = !!b.updateAll && !b.test;
    if (b.test) { to.length = 0; to.push({ id: null, email: me.email, name: 'Sid' }); }
    else if (!updateAll) {
      // Default: only panellists who have not been invited to this session yet.
      const { data: done, error: dErr } = await db().from('session_invites').select('email').eq('session_id', s.id);
      if (dErr) throw httpErr(500, 'Invitation tracking is not set up yet.');
      const had = new Set((done || []).map((x) => String(x.email).toLowerCase()));
      for (let i = to.length - 1; i >= 0; i--) if (had.has(to[i].email)) to.splice(i, 1);
    }
    const ccFor = (r) => (b.test ? [] : ccAll.filter((c) => c.email !== r.email));
    if (b.preview) return send(res, 200, { recipients: to, cc: b.test ? [] : ccAll, noEmail, update: updateAll });
    if (!to.length) throw httpErr(400, 'Everyone with an email has already been invited.');
    if (!process.env.RESEND_API_KEY) throw httpErr(500, 'Email is not configured.');

    const isUpdate = updateAll;
    const uid = s.calendar_uid || (crypto.randomUUID() + '@thebespokeshow.site');
    const seq = isUpdate ? (s.calendar_seq || 0) + 1 : (s.calendar_seq || 0);
    const start = istToDate(s.session_date, s.start_time);
    const end = new Date(start.getTime() + (s.duration_min || 90) * 60000);
    const summary = s.topic + ' · The Bespoke Show';
    const panelLines = (panel || []).map((p) => p.full_name + (p.title || p.company ? ' (' + [p.title, p.company].filter(Boolean).join(', ') + ')' : '')).join('\n');
    const description = 'The Bespoke Show at ' + (chapter ? chapter.name : 'the college') + '\n\n' + s.topic +
      (s.moderator_name ? '\n\nModerator: ' + s.moderator_name : '') + (panelLines ? '\n\nPanel:\n' + panelLines : '') + (chapter && chapter.map_url ? '\n\nMap: ' + chapter.map_url : '') + '\n\nQuestions: hello@thebespokeshow.site | +91 9900092156';
    const when = start.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) + ' IST';

    let sent = 0; const failed = [];
    for (const r of to) {
      const cc = ccFor(r);
      const ics = buildIcs({ uid, seq, start, end, summary, description, venue: [s.venue, chapter && chapter.name, chapter && chapter.address].filter(Boolean).join(', '), name: r.name, email: r.email, cc });
      const html = buildHtml({ r, s, chapter, panel: panel || [], when, isUpdate, hasCc: cc.length > 0 });
      const payload = {
        from: FROM, to: [r.email], reply_to: ORGANIZER,
        subject: (b.test ? 'TEST: ' : isUpdate ? 'Updated: ' : 'Invitation: ') + summary,
        html,
        attachments: [{ filename: 'invite.ics', content: Buffer.from(ics).toString('base64'), content_type: 'text/calendar; charset=UTF-8; method=REQUEST' }],
      };
      if (cc.length) payload.cc = cc.map((c) => c.email);
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (resp.ok) {
        sent++;
        if (!b.test) {
          const now = new Date().toISOString();
          await db().from('session_invites').upsert({ session_id: s.id, email: r.email, sent_at: now }, { onConflict: 'session_id,email' });
          if (r.id) await db().from('panelists').update({ invited_at: now }).eq('id', r.id);
        }
      } else { failed.push(r.email); console.error('[invite]', resp.status, await resp.text().catch(() => '')); }
      await new Promise((ok) => setTimeout(ok, 600));
    }
    if (sent && !b.test) await db().from('sessions').update({ calendar_uid: uid, calendar_seq: seq, invites_sent_at: new Date().toISOString() }).eq('id', s.id);
    send(res, 200, { sent, failed, update: isUpdate });
  } catch (err) { fail(res, err); }
};
