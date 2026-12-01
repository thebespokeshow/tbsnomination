// api/registration.js
// Vercel Serverless Function: TBS event registrations.
// Looks up the event in Supabase -> saves the registration -> emails the registrant (with calendar invite) and TBS.

'use strict';

const { createClient } = require('@supabase/supabase-js');
const { Resend }       = require('resend');

/* ─── Environment ──────────────────────────────────────────────────── */
const SUPABASE_URL         = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY; // service-role key only (tables have RLS on, no policies)
const RESEND_API_KEY       = process.env.RESEND_API_KEY;
const NOTIFY_EMAIL = (process.env.TBS_NOTIFY_EMAIL || 'siddarth1981@gmail.com')
  .split(',').map(function (e) { return e.trim(); }).filter(Boolean);
// Registrants are outside your Resend account, so this must be a verified-domain sender.
const FROM_EMAIL   = process.env.TBS_REG_FROM_EMAIL || 'The Bespoke Show <hello@thebespokeshow.site>';
const REPLY_TO     = 'hello@thebespokeshow.site';

const ATTENDEE_TYPES = ['Student', 'Faculty', 'Industry professional', 'Other'];

/* ─── Lazy singletons ──────────────────────────────────────────────── */
let _supabase = null;
let _resend   = null;

function getSupabase() {
  if (!_supabase) {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
      throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_KEY in the Vercel project settings.');
    }
    _supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  }
  return _supabase;
}

function getResend() {
  if (!_resend) {
    if (!RESEND_API_KEY) throw new Error('Missing RESEND_API_KEY environment variable.');
    _resend = new Resend(RESEND_API_KEY);
  }
  return _resend;
}

/* ─── Helpers ──────────────────────────────────────────────────────── */
function clean(val, max) {
  if (val === null || val === undefined) return '';
  return String(val).trim().slice(0, max || 200);
}
function isValidEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email); }
function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function icsEsc(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n'); }
function icsTime(d) { return new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
function json(res, status, body) {
  res.setHeader('Content-Type', 'application/json');
  res.status(status).json(body);
}
function fullTitle(ev) { return ev.title + (ev.title_em ? ' ' + ev.title_em : ''); }

function buildIcs(ev, id) {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//The Bespoke Show//Registration//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    'UID:' + ev.slug + '-' + id + '@thebespokeshow.site',
    'DTSTAMP:' + icsTime(new Date()),
    'DTSTART:' + icsTime(ev.starts_at),
    'DTEND:' + icsTime(ev.ends_at),
    'SUMMARY:' + icsEsc('The Bespoke Show: ' + fullTitle(ev)),
    'LOCATION:' + icsEsc(ev.venue),
    'DESCRIPTION:' + icsEsc('The Bespoke Show. Questions: hello@thebespokeshow.site'),
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

/* ─── Emails ───────────────────────────────────────────────────────── */
function row(label, value) {
  return '<tr><td style="padding:8px 0;width:90px;font-size:13px;color:#8a7a5c;vertical-align:top;">' + label +
         '</td><td style="padding:8px 0;font-size:15px;color:#0E1A4B;">' + value + '</td></tr>';
}

function confirmationHtml(r, ev) {
  const first = esc(r.name.split(/\s+/)[0]);
  return '<!DOCTYPE html><html lang="en"><body style="margin:0;padding:0;background:#F7F3EA;font-family:Arial,Helvetica,sans-serif;">' +
    '<table width="100%" cellpadding="0" cellspacing="0" style="background:#F7F3EA;padding:32px 0;"><tr><td align="center">' +
    '<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #E4D9BF;">' +
    '<tr><td style="padding:28px 32px 8px;">' +
    '<p style="margin:0 0 10px;font-size:11px;letter-spacing:0.25em;color:#8F5C0E;text-transform:uppercase;">The Bespoke Show</p>' +
    '<h1 style="margin:0;font-family:Georgia,serif;font-size:26px;line-height:1.25;color:#0E1A4B;">You&rsquo;re registered, ' + first + '.</h1>' +
    '</td></tr>' +
    '<tr><td style="padding:12px 32px 4px;font-size:15px;line-height:1.6;color:#454D6B;">' +
    'We have your registration for <b style="color:#0E1A4B;">' + esc(fullTitle(ev)) + '</b>. A calendar invite is attached.' +
    '</td></tr>' +
    '<tr><td style="padding:8px 32px 8px;"><table width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #E4D9BF;border-bottom:1px solid #E4D9BF;">' +
    row('When', esc(ev.date_display)) + row('Where', esc(ev.venue)) + row('Entry', esc(ev.kicker)) +
    '</table></td></tr>' +
    '<tr><td style="padding:12px 32px 28px;font-size:14px;line-height:1.6;color:#454D6B;">' +
    'Questions? Reply to this email or WhatsApp +91 99000 92156.' +
    '</td></tr></table></td></tr></table></body></html>';
}

function alertHtml(r, ev, total) {
  const line = function (k, v) { return v ? '<p style="margin:4px 0;"><b>' + k + ':</b> ' + esc(v) + '</p>' : ''; };
  return '<div style="font-family:Arial,sans-serif;font-size:14px;color:#222;">' +
    '<p style="margin:0 0 10px;"><b>New registration</b>: ' + esc(fullTitle(ev)) + '</p>' +
    line('Name', r.name) + line('Email', r.email) + line('WhatsApp', r.phone) +
    line('Type', r.attendee_type) + line('Organisation', r.organisation) + line('Role / Course', r.role_or_course) +
    line('LinkedIn', r.linkedin_url) + line('Source', r.source) +
    (total ? '<p style="margin:12px 0 0;color:#666;">Registrations so far: ' + total + '</p>' : '') +
    '</div>';
}

/* ─── Handler ──────────────────────────────────────────────────────── */
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { error: 'Method not allowed. Use POST.' });
  }

  const body = req.body || {};
  const slug = clean(body.event_slug, 80).toLowerCase();

  const r = {
    event_slug:     slug,
    name:           clean(body.name),
    email:          clean(body.email).toLowerCase(),
    phone:          clean(body.phone, 30),
    attendee_type:  clean(body.attendee_type, 40),
    organisation:   clean(body.organisation),
    role_or_course: clean(body.role_or_course),
    linkedin_url:   clean(body.linkedin_url, 300),
    source:         clean(body.source, 60),
  };

  const errors = [];
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) errors.push('Unknown event.');
  if (!r.name) errors.push('Name is required.');
  if (!r.email || !isValidEmail(r.email)) errors.push('A valid email is required.');
  if (r.phone.replace(/\D/g, '').length < 10) errors.push('A valid WhatsApp number is required.');
  if (ATTENDEE_TYPES.indexOf(r.attendee_type) === -1) errors.push('Please choose who you are.');
  if (!r.organisation) errors.push('College or organisation is required.');
  if (errors.length) return json(res, 400, { error: errors.join(' '), errors: errors });

  /* ── Event lookup + save ── */
  let id = null;
  let ev = null;
  let supabase;
  try {
    supabase = getSupabase();
    const found = await supabase.from('events').select('*').eq('slug', slug).eq('active', true).maybeSingle();
    if (found.error) throw found.error;
    if (!found.data) return json(res, 400, { error: 'This event is not open for registration.' });
    ev = found.data;

    const ins = await supabase.from('event_registrations').insert([Object.assign({}, r, {
      role_or_course: r.role_or_course || null,
      linkedin_url:   r.linkedin_url   || null,
      source:         r.source         || null,
    })]).select('id').single();

    if (ins.error) {
      // Same email already registered for this event: treat as success, send nothing again.
      if (ins.error.code === '23505') return json(res, 200, { success: true, duplicate: true });
      console.error('[registration insert error]', ins.error);
      return json(res, 500, { error: 'Could not save your registration. Please try again.', code: ins.error.code || null });
    }
    id = ins.data && ins.data.id;
  } catch (err) {
    console.error('[registration db error]', err.message || err);
    return json(res, 500, { error: err.message || 'Database error. Please try again.' });
  }

  /* ── Emails (non-fatal: the registration is already saved) ── */
  try {
    const resend = getResend();
    let total = null;
    try {
      const c = await supabase.from('event_registrations').select('id', { count: 'exact', head: true }).eq('event_slug', slug);
      total = c.count;
    } catch (_) {}

    const results = await Promise.allSettled([
      resend.emails.send({
        from: FROM_EMAIL,
        to: [r.email],
        replyTo: REPLY_TO,
        subject: 'You\u2019re registered \u00b7 The Bespoke Show',
        html: confirmationHtml(r, ev),
        attachments: [{ filename: 'The-Bespoke-Show.ics', content: Buffer.from(buildIcs(ev, id)).toString('base64') }],
      }),
      resend.emails.send({
        from: FROM_EMAIL,
        to: NOTIFY_EMAIL,
        replyTo: r.email,
        subject: 'New registration: ' + r.name + ' (' + r.organisation + ')',
        html: alertHtml(r, ev, total),
      }),
    ]);

    const confirmOk = results[0].status === 'fulfilled' && !results[0].value.error;
    if (!confirmOk) console.error('[confirmation email failed]', results[0].reason || results[0].value.error);
    if (results[1].status !== 'fulfilled' || results[1].value.error) console.error('[alert email failed]', results[1].reason || results[1].value.error);

    if (confirmOk && id) await supabase.from('event_registrations').update({ status: 'confirmed' }).eq('id', id);
  } catch (err) {
    console.error('[registration email error]', err.message || err);
  }

  return json(res, 200, { success: true, id: id });
};
