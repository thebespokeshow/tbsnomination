// api/event.js
// Renders a TBS event registration page from the `events` table.
// Served at /events/<slug> (needs the rewrite in vercel.json) or /api/event?slug=<slug>.

'use strict';

const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL         = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const SITE = 'https://www.thebespokeshow.site';

function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function page(res, status, html) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (status === 200) res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
  res.status(status).send(html);
}

function notFound(res) {
  page(res, 404, '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="robots" content="noindex"><title>Event not found · The Bespoke Show</title></head>' +
    '<body style="font-family:Arial,sans-serif;background:#F7F3EA;color:#0E1A4B;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center;">' +
    '<div><h1 style="font-family:Georgia,serif;">This event page isn&rsquo;t available.</h1><p><a href="/" style="color:#8F5C0E;">The Bespoke Show</a></p></div></body></html>');
}

function render(ev) {
  const fullTitle = ev.title + (ev.title_em ? ' ' + ev.title_em : '');
  const url = SITE + '/events/' + ev.slug;
  const img = ev.og_image ? (/^https?:/.test(ev.og_image) ? ev.og_image : SITE + ev.og_image) : SITE + '/images/tbs-logo.png';
  const desc = fullTitle + '. ' + ev.date_display + '. ' + ev.kicker + '.';
  const panelists = Array.isArray(ev.panelists) ? ev.panelists : [];
  const list = panelists.map(function (p) {
    return '<li><strong>' + esc(p.name) + '</strong> · ' + esc(p.role) + '</li>';
  }).join('\n        ');
  // slug is validated against /^[a-z0-9-]+$/ before lookup, safe to embed
  const slugJs = JSON.stringify(ev.slug).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(fullTitle)} · The Bespoke Show</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="noindex, nofollow">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="The Bespoke Show">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(ev.date_display + '. ' + ev.kicker + '.')}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(img)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/images/tbs-logo.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400&family=Playfair+Display:ital,wght@0,400;0,700;0,900;1,400;1,700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/site.css">
<link rel="stylesheet" href="/assets/inner.css">
<noscript><style>.x-reveal{opacity:1;transform:none}</style></noscript>
<script src="/assets/config.js"></script>
</head>
<body>
<nav class="site-nav">
  <a href="/" class="tbs-logo"><img src="/images/tbs-logo.png" alt="The Bespoke Show"></a>
  <div class="nav-links">
    <a href="/" class="x-hide-m">Home</a>
    <a href="/gallery" class="x-hide-m">Gallery</a>
    <a href="/host">Start a Chapter</a>
    <a href="https://junior.thebespokeshow.site" class="x-ext">Junior</a>
    <a href="/nominate" class="cta">Nominate<span class="long"> a Speaker</span></a>
  </div>
</nav>

<section class="x-top" style="padding-bottom:112px;">
  <div class="x-wrap x-two">
    <div class="x-sticky">
      <div class="x-eyebrow">${esc(ev.kicker)}</div>
      <h1 class="x-h1 sm">${esc(ev.title)}${ev.title_em ? '<em>' + esc(ev.title_em) + '</em>' : ''}</h1>
      ${ev.summary ? '<p class="x-p">' + esc(ev.summary) + '</p>' : ''}
      <p class="x-p" style="margin-bottom:28px;"><strong>${esc(ev.date_display)}</strong><br>${esc(ev.venue)}</p>
      ${list ? '<ul class="x-crit">\n        ' + list + '\n      </ul>' : ''}
    </div>

    <div class="nom-form x-form" id="tbsForm">
      <div class="form-fields">
        <div class="form-title">Register your seat</div>
        <div class="form-sub">Takes under a minute. A confirmation with a calendar invite lands in your inbox.</div>
        <div class="form-grid">
          <div class="fg"><label for="reg_name">Full Name *</label><input type="text" id="reg_name" placeholder="e.g. Priya Sharma" autocomplete="name"></div>
          <div class="fg"><label for="reg_email">Email Address *</label><input type="email" id="reg_email" placeholder="you@example.com" autocomplete="email"></div>
          <div class="fg"><label for="reg_phone">WhatsApp Number *</label><input type="tel" id="reg_phone" placeholder="e.g. +91 99000 92156" autocomplete="tel"></div>
          <div class="fg"><label for="reg_type">I am a *</label>
            <select id="reg_type"><option value="" disabled selected>Select one</option><option value="Student">Student</option><option value="Faculty">Faculty</option><option value="Industry professional">Industry professional</option><option value="Other">Other</option></select></div>
          <div class="fg"><label for="reg_org">College / Organisation *</label><input type="text" id="reg_org" placeholder="e.g. Global Academy of Technology" autocomplete="organization"></div>
          <div class="fg"><label for="reg_role">Course &amp; Year / Role</label><input type="text" id="reg_role" placeholder="e.g. MBA, 1st year" autocomplete="off"></div>
          <div class="fg full"><label for="reg_linkedin">LinkedIn URL</label><input type="url" id="reg_linkedin" placeholder="https://linkedin.com/in/..." autocomplete="off"></div>
          <div class="form-error-banner" id="form-error-banner" role="alert"><span>⚠&nbsp;</span><span id="form-error-msg">Something went wrong. Please try again.</span></div>
        </div>
        <div class="form-footer">
          <button type="button" class="btn-submit" id="btn-submit"><div class="btn-spinner"></div><span class="btn-label">Register →</span></button>
          <div class="form-small">${esc(ev.kicker)}. Questions? hello@thebespokeshow.site or WhatsApp +91 99000 92156.</div>
        </div>
      </div>
      <div class="form-success">
        <div class="success-mark">✦</div>
        <div class="success-title">You&rsquo;re registered.</div>
        <div class="success-body">A confirmation with a calendar invite is on its way to your email.<br>See you there.</div>
      </div>
    </div>
  </div>
</section>

<div class="footer-outer">
  <div class="footer-inner">
    <div class="footer-left">
      <a href="/" class="tbs-logo tbs-logo-lg"><img src="/images/tbs-logo.png" alt="The Bespoke Show"></a>
      <div class="x-foot-links">
        <a href="/gallery">Gallery</a>
        <a href="/host">Start a Chapter</a>
        <a href="/nominate">Nominate a Speaker</a>
        <a href="https://junior.thebespokeshow.site">TBS Junior &#8599;</a>
        <a href="https://www.youtube.com/@thebespokeshow">YouTube &#8599;</a>
      </div>
      <div class="footer-tm">&reg; The Bespoke Show is a registered trademark.</div>
    </div>
    <div class="footer-right">
      <div class="footer-contact"><a href="mailto:hello@thebespokeshow.site">hello@thebespokeshow.site</a></div>
      <div class="footer-contact"><a href="tel:+919900092156">+91 99000 92156</a></div>
      <div class="footer-season">Real People. Real Perspectives.</div>
    </div>
  </div>
</div>

<script src="/assets/site.js"></script>
<script>
tbsForm({
  endpoint: '/api/registration',
  kind: 'registration',
  label: 'Register →',
  required: ['reg_name', 'reg_phone', 'reg_type', 'reg_org'],
  emailField: 'reg_email',
  collect: function (v) {
    var src = '';
    try { src = new URLSearchParams(window.location.search).get('src') || ''; } catch (_) {}
    return {
      event_slug: ${slugJs},
      name: v('reg_name'), email: v('reg_email'), phone: v('reg_phone'),
      attendee_type: v('reg_type'), organisation: v('reg_org'),
      role_or_course: v('reg_role'), linkedin_url: v('reg_linkedin'),
      source: src
    };
  }
});
</script>
</body>
</html>`;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).send('Method not allowed');
  }
  const slug = String((req.query && req.query.slug) || '').trim().toLowerCase();
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return notFound(res);

  let ev = null;
  try {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_KEY.');
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
    const r = await supabase.from('events').select('*').eq('slug', slug).eq('active', true).maybeSingle();
    if (r.error) throw r.error;
    ev = r.data;
  } catch (err) {
    console.error('[event page error]', err.message || err);
    return res.status(500).send('Something went wrong. Please try again shortly.');
  }
  if (!ev) return notFound(res);
  return page(res, 200, render(ev));
};
