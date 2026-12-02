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


const INK = '#0E1A4B', GOLD = '#8F5C0E', ACCENT = '#b9751c', BODY = '#2b2b33', MUTED = '#6b655c', LINE = '#e6dfd2', CREAM = '#F7F3EA', PAPER = '#fbf9f3', TINT = '#fbf3e4';
const SERIF = 'Georgia,Times,serif', SANS = 'Helvetica,Arial,sans-serif';
const ROLE_LABEL = { president: 'Chapter President', faculty_advisor: 'Faculty Advisor' };
const PAST_PANELLISTS = ['Deloitte', 'CII', 'Sony Entertainment', 'L&T', 'Cognizant', 'GMR', 'Aster', 'NASSCOM', 'Toyota', 'Kalaari', 'Standard Chartered', 'SAP', 'Viacom18', 'Hindustan Times', 'UST Global', 'Tata Communications', 'IIMA', 'IIMB'];

function greetName(n) {
  const m = String(n).match(/^(dr|prof)\.?\s+(\S+)/i);
  return m ? (m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() + '. ' + m[2]) : String(n).split(' ')[0];
}
function ist(d, opt) { return d.toLocaleString('en-GB', Object.assign({ timeZone: 'Asia/Kolkata' }, opt)); }
function clock(d) { return ist(d, { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase(); }
function eyebrow(t) { return '<div style="font-family:' + SANS + ';font-size:11px;letter-spacing:3px;text-transform:uppercase;color:' + ACCENT + ';font-weight:700">' + t + '</div>'; }

function buildHtml(o) {
  const { r, s, chapter, panel, start, end, isUpdate, cc } = o;
  const college = chapter ? chapter.name : 'the college';
  const day = ist(start, { day: 'numeric' }), month = ist(start, { month: 'long' }).toUpperCase(), weekday = ist(start, { weekday: 'long' }), year = ist(start, { year: 'numeric' });
  const timeRange = clock(start) + ' &ndash; ' + clock(end) + ' IST';

  const lead = isUpdate
    ? 'The details of this session have been updated. Please accept the attached invitation and your calendar will refresh automatically.'
    : 'Thank you for agreeing to join us. On behalf of The Bespoke Show and ' + esc(college) + ', it is our pleasure to extend this formal invitation to speak on the panel for the session below. We look forward to a thoughtful and memorable conversation.';

  const whereHtml = '<b>' + esc(s.venue || college) + '</b>' + (s.venue && chapter ? '<br>' + esc(chapter.name) : '') +
    (chapter && chapter.address ? '<br><span style="color:' + MUTED + ';font-size:14px">' + esc(chapter.address) + '</span>' : '') +
    (chapter && chapter.map_url ? '<br><a href="' + esc(chapter.map_url) + '" style="color:' + GOLD + ';font-size:14px;text-decoration:none;font-weight:700">View on Google Maps &rarr;</a>' : '');

  const detail = (label, value) => '<tr><td width="96" valign="top" style="padding:9px 0;font-family:' + SANS + ';font-size:11px;letter-spacing:2px;text-transform:uppercase;color:' + ACCENT + ';font-weight:700">' + label + '</td><td valign="top" style="padding:9px 0;font-family:' + SANS + ';font-size:16px;line-height:1.5;color:' + BODY + '">' + value + '</td></tr>';

  const rows = panel.map((p) => {
    const line = [p.title, p.company].filter(Boolean).join(' &middot; ');
    const initials = esc(String(p.full_name).replace(/^(dr|mr|ms|mrs|prof)\.?\s+/i, '').split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join(''));
    const img = p.photo_url
      ? '<img src="' + esc(p.photo_url) + '" width="60" height="60" alt="" style="display:block;width:60px;height:60px;border-radius:50%;object-fit:cover;border:1px solid ' + LINE + '">'
      : '<div style="width:60px;height:60px;border-radius:50%;background:' + TINT + ';border:1px solid ' + LINE + ';text-align:center;line-height:60px;font-family:' + SERIF + ';font-weight:700;color:' + GOLD + ';font-size:18px">' + initials + '</div>';
    return '<tr><td width="78" valign="top" style="padding:10px 0">' + img + '</td><td valign="middle" style="padding:10px 0"><div style="font-family:' + SERIF + ';font-size:18px;font-weight:700;color:' + INK + '">' + esc(p.full_name) + '</div>' +
      (line ? '<div style="font-family:' + SANS + ';font-size:14px;color:' + MUTED + ';line-height:1.45;margin-top:2px">' + line.replace(/&middot;/g, '&middot;') + '</div>' : '') + '</td></tr>';
  }).join('');

  const contacts = (cc || []).map((c) => '<tr><td style="padding:4px 0;font-family:' + SANS + ';font-size:15px;color:' + BODY + '"><b>' + esc(c.name) + '</b> <span style="color:' + MUTED + '">&middot; ' + esc(ROLE_LABEL[c.role] || 'College contact') + '</span></td></tr>').join('');

  const step = (n, title, text) => '<tr><td width="40" valign="top" style="padding:10px 0"><div style="width:28px;height:28px;border-radius:50%;border:1px solid ' + ACCENT + ';text-align:center;line-height:28px;font-family:' + SERIF + ';font-size:14px;color:' + GOLD + ';font-weight:700">' + n + '</div></td><td valign="top" style="padding:10px 0;font-family:' + SANS + ';font-size:15px;line-height:1.6;color:' + BODY + '"><b style="color:' + INK + '">' + title + '</b><br>' + text + '</td></tr>';

  const section = (label, inner) => '<tr><td style="padding:30px 40px 0">' + eyebrow(label) + '<div style="height:10px;line-height:10px;font-size:0">&nbsp;</div>' + inner + '</td></tr>';

  const preheader = esc(s.topic) + ' · ' + esc(weekday + ', ' + day + ' ' + ist(start, { month: 'long' })) + ' · ' + esc(college);

  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>' + esc(s.topic) + '</title></head>' +
  '<body style="margin:0;padding:0;background:' + CREAM + '">' +
  '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:' + CREAM + ';font-size:1px;line-height:1px">' + preheader + '</div>' +
  '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:' + CREAM + ';padding:28px 12px"><tr><td align="center">' +
  '<table role="presentation" width="620" cellspacing="0" cellpadding="0" style="max-width:620px;width:100%;background:#ffffff;border:1px solid ' + LINE + ';border-top:4px solid ' + ACCENT + '">' +

    // masthead
    '<tr><td align="center" style="padding:32px 40px 0"><img src="https://www.thebespokeshow.site/images/tbs-logo.png" height="52" alt="The Bespoke Show" style="display:block;height:52px;width:auto;border:0"></td></tr>' +
    '<tr><td align="center" style="padding:10px 40px 0;font-family:' + SERIF + ';font-style:italic;font-size:14px;color:' + MUTED + '">Real People. Real Perspectives.</td></tr>' +

    // title
    '<tr><td align="center" style="padding:34px 40px 0">' + eyebrow((isUpdate ? 'Session update' : 'Formal invitation') + ' &middot; ' + esc(college)) +
      '<div style="font-family:' + SERIF + ';font-size:32px;line-height:1.22;color:' + INK + ';font-weight:700;margin-top:14px">' + esc(s.topic) + '</div>' +
      '<div style="font-family:' + SANS + ';font-size:14px;color:' + MUTED + ';margin-top:10px">A Bespoke Show panel discussion</div></td></tr>' +

    // date strip
    '<tr><td style="padding:28px 40px 0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:' + TINT + ';border:1px solid ' + LINE + '"><tr>' +
      '<td width="110" align="center" valign="middle" style="padding:20px 8px;border-right:1px solid ' + LINE + '"><div style="font-family:' + SANS + ';font-size:11px;letter-spacing:3px;color:' + ACCENT + ';font-weight:700">' + esc(month) + '</div><div style="font-family:' + SERIF + ';font-size:44px;line-height:1.05;color:' + INK + ';font-weight:700">' + esc(day) + '</div><div style="font-family:' + SANS + ';font-size:12px;color:' + MUTED + '">' + esc(year) + '</div></td>' +
      '<td valign="middle" style="padding:20px 22px"><div style="font-family:' + SERIF + ';font-size:20px;color:' + INK + ';font-weight:700">' + esc(weekday) + '</div><div style="font-family:' + SANS + ';font-size:15px;color:' + BODY + ';margin-top:4px">' + timeRange + '</div><div style="font-family:' + SANS + ';font-size:15px;color:' + MUTED + ';margin-top:2px">' + esc(s.venue || college) + '</div></td>' +
    '</tr></table></td></tr>' +

    // letter
    '<tr><td style="padding:28px 40px 0;font-family:' + SANS + ';font-size:16px;line-height:1.7;color:' + BODY + '">Dear ' + esc(greetName(r.name)) + ',<br><br>' + lead + '</td></tr>' +

    // details
    section('Session details', '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-top:1px solid ' + LINE + ';border-bottom:1px solid ' + LINE + '">' +
      detail('Topic', esc(s.topic)) + detail('Date', esc(weekday + ', ' + day + ' ' + ist(start, { month: 'long' }) + ' ' + year)) + detail('Time', timeRange) + detail('Venue', whereHtml) +
      (s.moderator_name ? detail('Moderator', esc(s.moderator_name) + (s.moderator_role ? ', ' + esc(s.moderator_role) : '')) : '') + '</table>') +

    // panel
    (rows ? section('On the panel', '<table role="presentation" width="100%" cellspacing="0" cellpadding="0">' + rows + '</table>') : '') +

    // college contacts
    (contacts ? section('Your college contacts', '<table role="presentation" width="100%" cellspacing="0" cellpadding="0">' + contacts + '</table><div style="font-family:' + SANS + ';font-size:14px;line-height:1.6;color:' + MUTED + ';padding-top:6px">' + ((cc || []).length > 1 ? 'Both are copied on this email and will be your points of contact' : 'They are copied on this email and will be your point of contact') + ' at the college.</div>') : '') +

    // what to expect
    section('What to expect', '<table role="presentation" width="100%" cellspacing="0" cellpadding="0">' +
      step('1', 'Run by students', 'Every Bespoke Show session is run by student showrunners from the college. They will coordinate your pick-up and drop directly.') +
      step('2', 'A live audience', 'You will be speaking to students and faculty who have come specifically to hear how careers unfold in practice.') +
      step('3', 'Photographed and recorded', 'The session is photographed and recorded by the college, and selected clips are shared on The Bespoke Show channels.') +
    '</table>') +

    // calendar
    '<tr><td style="padding:30px 40px 0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:' + TINT + ';border:1px solid ' + LINE + '"><tr><td style="padding:18px 22px;font-family:' + SANS + ';font-size:15px;line-height:1.6;color:' + BODY + '"><b style="color:' + INK + '">Add it to your calendar.</b><br>The calendar invitation is attached to this email (invite.ics). Accept it to hold the date; Google, Outlook and Apple calendars add it automatically.</td></tr></table></td></tr>' +

    // questions + signature
    '<tr><td style="padding:28px 40px 0;font-family:' + SANS + ';font-size:16px;line-height:1.7;color:' + BODY + '">For anything you need before the day, simply reply to this email.</td></tr>' +
    '<tr><td style="padding:22px 40px 34px;font-family:' + SANS + ';font-size:15px;line-height:1.65;color:' + BODY + '">Warm regards,<br><span style="font-family:' + SERIF + ';font-size:20px;font-weight:700;color:' + INK + '">Sid</span><br>Host, <b>The Bespoke Show</b><br>' +
      '<a href="mailto:hello@thebespokeshow.site" style="color:' + GOLD + ';text-decoration:none">hello@thebespokeshow.site</a> &nbsp;|&nbsp; +91 9900092156<br>' +
      '<a href="https://www.thebespokeshow.site" style="color:' + GOLD + ';text-decoration:none">thebespokeshow.site</a></td></tr>' +

    // about
    '<tr><td style="padding:28px 40px;background:' + PAPER + ';border-top:1px solid ' + LINE + '">' + eyebrow('About The Bespoke Show') +
      '<div style="font-family:' + SERIF + ';font-size:19px;line-height:1.45;color:' + INK + ';padding-top:10px">Working leaders on college stages, talking about careers as they actually unfold.</div>' +
      '<div style="font-family:' + SANS + ';font-size:14px;line-height:1.65;color:' + BODY + ';padding-top:8px">The Bespoke Show brings practising leaders, entrepreneurs and veterans into conversation with students, so they learn from people who have done the work. Our panellists have come from organisations such as:</div>' +
      '<div style="font-family:' + SANS + ';font-size:13px;line-height:1.9;color:' + MUTED + ';padding-top:8px">' + PAST_PANELLISTS.map(esc).join(' &nbsp;&middot;&nbsp; ') + '</div></td></tr>' +

    // footer
    '<tr><td align="center" style="padding:20px 40px 26px;border-top:1px solid ' + LINE + ';font-family:' + SANS + ';font-size:13px;line-height:1.9;color:' + MUTED + '">' +
      '<a href="https://www.thebespokeshow.site/gallery" style="color:' + INK + ';text-decoration:none;font-weight:700">Watch past sessions</a> &nbsp;&middot;&nbsp; ' +
      '<a href="https://www.youtube.com/@thebespokeshow" style="color:' + INK + ';text-decoration:none;font-weight:700">YouTube</a> &nbsp;&middot;&nbsp; ' +
      '<a href="https://www.thebespokeshow.site/nominate" style="color:' + INK + ';text-decoration:none;font-weight:700">Nominate a speaker</a> &nbsp;&middot;&nbsp; ' +
      '<a href="https://www.thebespokeshow.site/host" style="color:' + INK + ';text-decoration:none;font-weight:700">Start a chapter</a> &nbsp;&middot;&nbsp; ' +
      '<a href="https://junior.thebespokeshow.site" style="color:' + INK + ';text-decoration:none;font-weight:700">TBS Junior</a>' +
      '<br>&reg; The Bespoke Show is a registered trademark.<br>You are receiving this because you have agreed to be a panellist at this session.</td></tr>' +

  '</table></td></tr></table></body></html>';
}

function buildText(o) {
  const { r, s, chapter, panel, start, end, isUpdate, cc } = o;
  const college = chapter ? chapter.name : 'the college';
  const L = [
    (isUpdate ? 'SESSION UPDATE' : 'FORMAL INVITATION') + ' | The Bespoke Show | ' + college, '',
    s.topic, '',
    'Dear ' + greetName(r.name) + ',', '',
    isUpdate ? 'The details of this session have been updated. Please accept the attached invitation to refresh your calendar.'
      : 'Thank you for agreeing to join us. On behalf of The Bespoke Show and ' + college + ', it is our pleasure to extend this formal invitation to speak on the panel for the session below.', '',
    'Date:  ' + ist(start, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    'Time:  ' + clock(start) + ' - ' + clock(end) + ' IST',
    'Venue: ' + [s.venue, chapter && chapter.name, chapter && chapter.address].filter(Boolean).join(', '),
  ];
  if (chapter && chapter.map_url) L.push('Map:   ' + chapter.map_url);
  if (s.moderator_name) L.push('Moderator: ' + s.moderator_name + (s.moderator_role ? ', ' + s.moderator_role : ''));
  if (panel.length) { L.push('', 'On the panel:'); panel.forEach((p) => L.push('- ' + p.full_name + (p.title || p.company ? ' (' + [p.title, p.company].filter(Boolean).join(', ') + ')' : ''))); }
  if ((cc || []).length) { L.push('', 'Your college contacts (copied on this email):'); cc.forEach((c) => L.push('- ' + c.name + ', ' + (ROLE_LABEL[c.role] || 'College contact'))); }
  L.push('', 'Every Bespoke Show session is run by student showrunners from the college. They will coordinate your pick-up and drop directly.',
    'The calendar invitation is attached (invite.ics). For anything you need before the day, simply reply to this email.', '',
    'Warm regards,', 'Sid', 'Host, The Bespoke Show', 'hello@thebespokeshow.site | +91 9900092156', 'thebespokeshow.site');
  return L.join('\n');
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
      if (e && !ccSeen.has(e)) { ccSeen.add(e); ccAll.push({ email: e, name: m.full_name || e, role: m.role }); }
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

    // "Resend update to everyone" re-issues the formal invitation (calendar entry refreshes via SEQUENCE).
    // The "Session update" wording is used only when the caller sends changed: true.
    const isUpdate = updateAll && !!b.changed;
    const uid = s.calendar_uid || (crypto.randomUUID() + '@thebespokeshow.site');
    const seq = updateAll ? (s.calendar_seq || 0) + 1 : (s.calendar_seq || 0);
    const start = istToDate(s.session_date, s.start_time);
    const end = new Date(start.getTime() + (s.duration_min || 90) * 60000);
    const summary = s.topic + ' · The Bespoke Show';
    const panelLines = (panel || []).map((p) => p.full_name + (p.title || p.company ? ' (' + [p.title, p.company].filter(Boolean).join(', ') + ')' : '')).join('\n');
    const description = 'The Bespoke Show at ' + (chapter ? chapter.name : 'the college') + '\n\n' + s.topic +
      (s.moderator_name ? '\n\nModerator: ' + s.moderator_name : '') + (panelLines ? '\n\nPanel:\n' + panelLines : '') + (chapter && chapter.map_url ? '\n\nMap: ' + chapter.map_url : '') + '\n\nQuestions: hello@thebespokeshow.site | +91 9900092156';

    let sent = 0; const failed = [];
    for (const r of to) {
      const cc = ccFor(r);
      const ics = buildIcs({ uid, seq, start, end, summary, description, venue: [s.venue, chapter && chapter.name, chapter && chapter.address].filter(Boolean).join(', '), name: r.name, email: r.email, cc });
      const mail = { r, s, chapter, panel: panel || [], start, end, isUpdate, cc };
      const html = buildHtml(mail);
      const payload = {
        from: FROM, to: [r.email], reply_to: ORGANIZER,
        subject: (b.test ? 'TEST: ' : isUpdate ? 'Updated: ' : 'Invitation: ') + summary,
        html, text: buildText(mail),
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
