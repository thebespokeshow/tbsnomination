// api/admin-invite.js — calendar invitations for one session, from hello@thebespokeshow.site.
// Each recipient gets their own email + .ics, so nobody sees anyone else's address.
'use strict';
const crypto = require('crypto');
const { db, httpErr, send, fail } = require('./_lib');
const { requireAdmin } = require('./_admin');

const FROM = process.env.TBS_FROM_EMAIL || 'The Bespoke Show <hello@thebespokeshow.site>';
const ORGANIZER = 'hello@thebespokeshow.site';

function icsEsc(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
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
    'ATTENDEE;CN=' + icsEsc(o.name) + ';ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:' + o.email,
    'STATUS:CONFIRMED', 'TRANSP:OPAQUE',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Tomorrow: ' + icsEsc(o.summary), 'TRIGGER:-P1D', 'END:VALARM',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Starting soon: ' + icsEsc(o.summary), 'TRIGGER:-PT1H', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return L.map(fold).join('\r\n') + '\r\n';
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
      db().from('chapters').select('name').eq('id', s.chapter_id).maybeSingle(),
      db().from('chapter_members').select('email, full_name, role').eq('chapter_id', s.chapter_id).in('role', ['president', 'faculty_advisor', 'dean']),
      db().from('panelists').select('full_name, title, company, email, sort_order').eq('session_id', s.id).order('sort_order'),
    ]);

    const seen = new Set(), to = [];
    const add = (email, name) => { const e = String(email || '').trim().toLowerCase(); if (e && !seen.has(e)) { seen.add(e); to.push({ email: e, name: name || e }); } };
    (panel || []).forEach((p) => add(p.email, p.full_name));
    (members || []).forEach((m) => add(m.email, m.full_name));
    const noEmail = (panel || []).filter((p) => !p.email).map((p) => p.full_name);

    if (b.test) { to.length = 0; to.push({ email: me.email, name: 'Sid' }); }
    if (b.preview) return send(res, 200, { recipients: to, noEmail, update: !!s.invites_sent_at });
    if (!to.length) throw httpErr(400, 'No recipients with an email yet.');
    if (!process.env.RESEND_API_KEY) throw httpErr(500, 'Email is not configured.');

    const isUpdate = !b.test && !!s.invites_sent_at;
    const uid = s.calendar_uid || (crypto.randomUUID() + '@thebespokeshow.site');
    const seq = isUpdate ? (s.calendar_seq || 0) + 1 : (s.calendar_seq || 0);
    const start = istToDate(s.session_date, s.start_time);
    const end = new Date(start.getTime() + (s.duration_min || 90) * 60000);
    const summary = s.topic + ' · The Bespoke Show';
    const panelLines = (panel || []).map((p) => p.full_name + (p.title || p.company ? ' (' + [p.title, p.company].filter(Boolean).join(', ') + ')' : '')).join('\n');
    const description = 'The Bespoke Show at ' + (chapter ? chapter.name : 'the college') + '\n\n' + s.topic +
      (s.moderator_name ? '\n\nModerator: ' + s.moderator_name : '') + (panelLines ? '\n\nPanel:\n' + panelLines : '') + '\n\nQuestions: hello@thebespokeshow.site | +91 9900092156';
    const when = start.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) + ' IST';

    let sent = 0; const failed = [];
    for (const r of to) {
      const ics = buildIcs({ uid, seq, start, end, summary, description, venue: s.venue || 'Venue to be confirmed by the college', name: r.name, email: r.email });
      const html = '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#222">' +
        '<p>Hello ' + esc(r.name.split(' ')[0] === 'Dr.' ? r.name.split(' ').slice(0, 2).join(' ') : r.name.split(' ')[0]) + ',</p>' +
        '<p>' + (isUpdate ? 'The details for this session have been updated. ' : 'You are invited to ') + (isUpdate ? '' : 'The Bespoke Show session at ' + esc(chapter ? chapter.name : 'the college') + '.') + '</p>' +
        '<p><b>' + esc(s.topic) + '</b><br>' + esc(when) + (s.venue ? '<br>' + esc(s.venue) : '') + '</p>' +
        '<p>The calendar invitation is attached. Accept it to add the session to your calendar.</p>' +
        '<p>Sid<br>The Bespoke Show<br>hello@thebespokeshow.site | +91 9900092156</p></div>';
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: FROM, to: [r.email], reply_to: ORGANIZER,
          subject: (b.test ? 'TEST: ' : isUpdate ? 'Updated: ' : 'Invitation: ') + summary,
          html,
          attachments: [{ filename: 'invite.ics', content: Buffer.from(ics).toString('base64'), content_type: 'text/calendar; charset=UTF-8; method=REQUEST' }],
        }),
      });
      if (resp.ok) sent++; else { failed.push(r.email); console.error('[invite]', resp.status, await resp.text().catch(() => '')); }
      await new Promise((ok) => setTimeout(ok, 600));
    }
    if (sent && !b.test) await db().from('sessions').update({ calendar_uid: uid, calendar_seq: seq, invites_sent_at: new Date().toISOString() }).eq('id', s.id);
    send(res, 200, { sent, failed, update: isUpdate });
  } catch (err) { fail(res, err); }
};
