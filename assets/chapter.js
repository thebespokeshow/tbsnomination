(function () {
  'use strict';

  var ROLE = { president: 'Chapter President', faculty_advisor: 'Faculty Advisor', dean: 'Dean', showrunner: 'Showrunner' };
  var sb = null;
  var state = { chapter: null, members: [], sessions: [], uploads: [], openIds: null };
  var busy = false;

  function $(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function show(name) {
    ['loading', 'login', 'none', 'app'].forEach(function (n) { $('v-' + n).hidden = (n !== name); });
  }
  function setMsg(text, ok) {
    var el = $('login-msg');
    el.textContent = text || '';
    el.className = 'cp-msg' + (ok ? ' ok' : '');
  }
  function todayISO() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); }
  function fmtDate(d) {
    if (!d) return '';
    var p = d.split('-');
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  }
  function fmtShort(d) {
    if (!d) return 'Date to be confirmed';
    var p = d.split('-');
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  function fmtTime(t) {
    if (!t) return '';
    var p = t.split(':'), h = +p[0], ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return h + ':' + p[1] + ' ' + ap;
  }
  function href(u) { return /^https?:\/\//i.test(u) ? u : 'https://' + u; }

  /* ── Auth ── */
  async function sendCode(email) {
    var r = await sb.auth.signInWithOtp({ email: email, options: { shouldCreateUser: true } });
    return r.error;
  }

  function wireLogin() {
    var email = '';
    $('form-email').addEventListener('submit', async function (e) {
      e.preventDefault();
      email = $('in-email').value.trim().toLowerCase();
      if (!email) return;
      var btn = $('btn-email'); btn.disabled = true; setMsg('');
      var err = await sendCode(email);
      btn.disabled = false;
      if (err) { setMsg(err.message || 'Could not send the code. Please try again.'); return; }
      $('step-email').hidden = true; $('step-code').hidden = false;
      $('code-to').textContent = email;
      setMsg('Code sent. Check your inbox (and spam).', true);
      $('in-code').focus();
    });
    $('form-code').addEventListener('submit', async function (e) {
      e.preventDefault();
      var token = $('in-code').value.trim();
      if (!token) return;
      var btn = $('btn-code'); btn.disabled = true; setMsg('');
      var r = await sb.auth.verifyOtp({ email: email, token: token, type: 'email' });
      btn.disabled = false;
      if (r.error) { setMsg('That code did not work. Check it and try again, or request a new one.'); return; }
      $('in-code').value = '';
      load();
    });
    $('btn-resend').addEventListener('click', async function () {
      setMsg('');
      var err = await sendCode(email);
      setMsg(err ? (err.message || 'Could not resend.') : 'A new code is on its way.', !err);
    });
    $('btn-change').addEventListener('click', function () {
      $('step-code').hidden = true; $('step-email').hidden = false; setMsg(''); $('in-email').focus();
    });
    ['signout', 'signout2'].forEach(function (id) {
      $(id).addEventListener('click', async function () {
        await sb.auth.signOut();
        $('step-code').hidden = true; $('step-email').hidden = false; setMsg('');
        show('login');
      });
    });
  }

  /* ── Data ── */
  async function load(silent) {
    state.openIds = Array.prototype.map.call(document.querySelectorAll('details.cp-row[open]'), function (d) { return d.getAttribute('data-sid'); });
    if (!silent) show('loading');
    var s = await sb.auth.getSession();
    if (!s.data.session) { show('login'); return; }
    $('who').textContent = s.data.session.user.email;
    var res = await Promise.all([
      sb.from('chapters').select('*').limit(1),
      sb.from('chapter_members').select('*').order('created_at'),
      sb.from('sessions').select('*, panelists(*)'),
      sb.from('uploads').select('session_id, kind')
    ]);
    var failed = res.find(function (r) { return r.error; });
    if (failed) { show('none'); $('none-text').textContent = 'Something went wrong loading your chapter: ' + failed.error.message; return; }
    if (!res[0].data.length) { show('none'); return; }
    state.chapter = res[0].data[0];
    state.members = res[1].data;
    state.sessions = res[2].data;
    state.uploads = res[3].data;
    var myEmail = (s.data.session.user.email || '').toLowerCase();
    var me = state.members.find(function (m) { return (m.email || '').toLowerCase() === myEmail; });
    if (me) $('who').textContent = me.full_name + ' \u00b7 ' + ROLE[me.role];
    render();
    show('app');
  }

  function counts(sid) {
    var c = { video: 0, clip: 0, photo: 0 };
    state.uploads.forEach(function (u) { if (u.session_id === sid) c[u.kind]++; });
    return c;
  }

  /* ── Render ── */
  function personHtml(p) {
    var line = [p.title, p.company].filter(Boolean).join(' · ');
    var links = [];
    if (p.linkedin_url) links.push('<a href="' + esc(href(p.linkedin_url)) + '" target="_blank" rel="noopener">LinkedIn &#8599;</a>');
    if (p.phone) links.push('<a href="tel:' + esc(p.phone.replace(/\s+/g, '')) + '">' + esc(p.phone) + '</a>');
    if (p.email) links.push('<a href="mailto:' + esc(p.email) + '">' + esc(p.email) + '</a>');
    var initials = p.full_name.replace(/^(dr|mr|ms|mrs|prof)\.?\s+/i, '').split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('');
    var avatar = p.photo_url
      ? '<img class="cp-ph" src="' + esc(p.photo_url) + '" alt="' + esc(p.full_name) + '" loading="lazy">'
      : '<span class="cp-ph cp-ph-init">' + esc(initials) + '</span>';
    if (p.photo_url) {
      var fname = p.full_name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.jpg';
      links.push('<a href="' + esc(p.photo_url) + (p.photo_url.indexOf('?') < 0 ? '?' : '&') + 'download=' + encodeURIComponent(fname) + '">Download photo</a>');
    }
    return '<div class="cp-person">' + avatar + '<div class="cp-pbody"><b>' + esc(p.full_name) + '</b>' +
      (line ? '<div class="cp-role">' + esc(line) + '</div>' : '') +
      (links.length ? '<div class="cp-contact">' + links.join('') + '</div>' : '') + '</div></div>';
  }

  function panelHtml(s) {
    var list = (s.panelists || []).slice().sort(function (a, b) { return (a.sort_order - b.sort_order) || a.full_name.localeCompare(b.full_name); });
    return '<div class="cp-group">The panel</div>' +
      (list.length ? list.map(personHtml).join('') : '<div class="cp-empty">Panellists appear here once TBS confirms them.</div>');
  }

  function modHtml(s) {
    return '<div class="cp-group">Moderator</div><div class="cp-mod">' +
      (s.moderator_name ? esc(s.moderator_name) + (s.moderator_role ? ' · ' + esc(s.moderator_role) : '') : '<span style="color:var(--ink-3)">Not set yet</span>') + '</div>';
  }

  function editHtml(s) {
    var known = false;
    var opts = '<option value="">Not set</option>' + state.members.map(function (m, i) {
      var sel = s.moderator_name && s.moderator_name === m.full_name;
      if (sel) known = true;
      return '<option value="' + i + '"' + (sel ? ' selected' : '') + '>' + esc(m.full_name) + ' (' + esc(ROLE[m.role]) + ')</option>';
    }).join('');
    var other = s.moderator_name && !known;
    opts += '<option value="__other"' + (other ? ' selected' : '') + '>Someone else</option>';
    return '<details class="cp-edit"' + (s.session_date ? '' : ' open') + '><summary>Edit date, venue &amp; moderator</summary>' +
      '<form class="cp-edit-form" data-id="' + esc(s.id) + '">' +
      '<div class="fg"><label>Date</label><input type="date" name="date" value="' + esc(s.session_date || '') + '"></div>' +
      '<div class="fg"><label>Start time</label><input type="time" name="time" value="' + esc((s.start_time || '').slice(0, 5)) + '"></div>' +
      '<div class="fg"><label>Duration (minutes)</label><input type="number" name="dur" min="15" max="480" value="' + esc(s.duration_min || 90) + '"></div>' +
      '<div class="fg"><label>Venue</label><input type="text" name="venue" placeholder="e.g. Seminar Hall, Block B" value="' + esc(s.venue || '') + '"></div>' +
      '<div class="fg"><label>Moderator</label><select name="mod">' + opts + '</select></div>' +
      '<div class="fg" data-other ' + (other ? '' : 'hidden') + '><label>Moderator name</label><input type="text" name="modOther" value="' + esc(other ? s.moderator_name : '') + '"></div>' +
      '<div class="full cp-actions"><button type="submit" class="btn btn-primary">Save</button><span class="cp-msg" data-msg></span></div>' +
      '</form></details>';
  }

  function rowHtml(s, upcoming, defaultOpen) {
    var c = counts(s.id), np = (s.panelists || []).length;
    var isOpen = state.openIds ? state.openIds.indexOf(s.id) !== -1 : defaultOpen;
    var chips = upcoming
      ? '<span class="cp-chip">Upcoming</span>'
      : '<span class="cp-chip ' + (c.video ? 'ok' : 'warn') + '">' + (c.video ? 'Video ✓' : 'Video needed') + '</span><span class="cp-chip">' + c.photo + ' photos</span>';
    var soon = 'Opens after the session';
    return '<details class="cp-row" data-sid="' + esc(s.id) + '"' + (isOpen ? ' open' : '') + '><summary>' +
      '<span class="cp-no">' + String(s.number).padStart(2, '0') + '</span>' +
      '<span class="cp-title"><b>' + esc(s.topic) + '</b><span>' + esc(fmtShort(s.session_date)) + ' · ' + np + ' panellist' + (np === 1 ? '' : 's') + (s.moderator_name ? ' · Moderator: ' + esc(s.moderator_name) : '') + '</span></span>' +
      '<span class="cp-chips">' + chips + '</span>' +
      '<svg class="cp-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></summary>' +
      '<div class="cp-body"><div>' + modHtml(s) + panelHtml(s) + editHtml(s) + '</div>' +
      '<div><div class="cp-group">Recordings &amp; photos</div>' +
      '<div class="cp-media-row"><b>Session video</b>' + (upcoming ? soon : (c.video ? 'Uploaded ✓' : 'Not uploaded yet')) + upBtn(s.id, 'video', c.video ? 'Replace video' : 'Choose video', false, (c.video || upcoming) ? 'btn-outline' : 'btn-primary', upcoming) + '</div>' +
      '<div class="cp-media-row"><b>Extra clips <span style="font-weight:400;color:var(--ink-3)">(optional)</span></b>' + (upcoming ? soon : c.clip + ' uploaded') + upBtn(s.id, 'clip', 'Add clips', true, 'btn-outline', upcoming) + '</div>' +
      '<div class="cp-media-row"><b>Photos</b>' + (upcoming ? soon : c.photo + ' uploaded') + upBtn(s.id, 'photo', 'Select photos', true, 'btn-outline', upcoming) + '</div>' +
      '<div class="cp-up-status" id="st-' + esc(s.id) + '" role="status"></div></div></div></details>';
  }

  function render() {
    var today = todayISO();
    var past = [], next = [];
    state.sessions.forEach(function (s) { (s.session_date && s.session_date <= today ? past : next).push(s); });
    past.sort(function (a, b) { return b.number - a.number; });
    next.sort(function (a, b) { return a.number - b.number; });

    // hero
    var team = [];
    ['president', 'faculty_advisor', 'dean'].forEach(function (r) {
      var names = state.members.filter(function (m) { return m.role === r; }).map(function (m) { return m.full_name; });
      team.push('<span>' + ROLE[r] + ': ' + (names.length ? esc(names.join(', ')) : '<em style="color:var(--ink-3)">to be appointed</em>') + '</span>');
    });
    var sr = state.members.filter(function (m) { return m.role === 'showrunner'; }).map(function (m) { return m.full_name; });
    if (sr.length) team.push('<span>Showrunners: ' + esc(sr.join(', ')) + '</span>');
    $('hero').innerHTML = '<div class="eyebrow">Your chapter</div><h1>' + esc(state.chapter.name) + '</h1><div class="cp-team">' + team.join(' &nbsp;&middot;&nbsp; ') + '</div>';

    // stats
    var videos = past.filter(function (s) { return counts(s.id).video > 0; }).length;
    var photos = state.uploads.filter(function (u) { return u.kind === 'photo'; }).length;
    function stat(n, l) { return '<div><div class="stat-num">' + esc(n) + '</div><div class="stat-label">' + l + '</div></div>'; }
    $('stats').innerHTML = stat(past.length, 'Sessions held') + stat(videos + ' of ' + past.length, 'Videos uploaded') + stat(photos, 'Photos uploaded');

    // next session
    var n = next[0], html;
    if (!n) {
      html = '<div class="cp-list"><div class="cp-empty" style="border-top:1px solid var(--border-strong);border-bottom:1px solid var(--border-strong);padding:24px 0">No session is scheduled yet. Your chapter team and TBS fix the next date together.</div></div>';
      $('next-title').textContent = 'Next session';
      $('next-sub').textContent = '';
    } else {
      $('next-title').textContent = 'Session ' + n.number + (n.session_date ? ' · ' + fmtDate(n.session_date) : ' · Date to be confirmed');
      $('next-sub').textContent = [fmtTime(n.start_time), n.duration_min ? n.duration_min + ' minutes' : '', n.venue].filter(Boolean).join(' · ') || 'Time and venue to be added';
      html = '<div class="cp-list">' + rowHtml(n, true, true) + '</div>';
    }
    $('next').innerHTML = html;

    // past
    $('past').innerHTML = past.length ? past.map(function (s) {
      return rowHtml(s, false, s === past[0] && !counts(s.id).video);
    }).join('') : '<div class="cp-empty">Your sessions will appear here once they are held.</div>';

    wireEdit();
    wireUploads();
  }

  /* ── Edit session details ── */
  function wireEdit() {
    document.querySelectorAll('.cp-edit-form').forEach(function (form) {
      var sel = form.elements.mod, other = form.querySelector('[data-other]');
      sel.addEventListener('change', function () { other.hidden = sel.value !== '__other'; });
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        var msg = form.querySelector('[data-msg]'), btn = form.querySelector('button');
        var name = null, role = null, v = sel.value;
        if (v === '__other') { name = form.elements.modOther.value.trim() || null; role = name ? 'Guest moderator' : null; }
        else if (v !== '') { var m = state.members[+v]; name = m.full_name; role = ROLE[m.role]; }
        var payload = {
          session_date: form.elements.date.value || null,
          start_time: form.elements.time.value || null,
          duration_min: parseInt(form.elements.dur.value, 10) || 90,
          venue: form.elements.venue.value.trim() || null,
          moderator_name: name, moderator_role: role
        };
        btn.disabled = true; msg.className = 'cp-msg'; msg.textContent = '';
        var r = await sb.from('sessions').update(payload).eq('id', form.getAttribute('data-id')).select('id');
        btn.disabled = false;
        if (r.error || !r.data || !r.data.length) { msg.textContent = 'Could not save. Please try again.'; return; }
        load(true);
      });
    });
  }

  /* ── Uploads (browser sends files straight to Google Drive) ── */
  function upBtn(sid, kind, label, multi, cls, disabled) {
    return '<div><label class="btn ' + cls + ' cp-up' + (disabled ? ' disabled' : '') + '">' + esc(label) +
      '<input type="file" data-sid="' + esc(sid) + '" data-kind="' + kind + '" accept="' + (kind === 'photo' ? 'image/*' : 'video/*') + '"' + (multi ? ' multiple' : '') + (disabled ? ' disabled' : '') + ' hidden></label></div>';
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function authHeader() {
    var s = await sb.auth.getSession();
    if (!s.data.session) throw new Error('Please sign in again.');
    return 'Bearer ' + s.data.session.access_token;
  }
  async function api(path, body) {
    var r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: await authHeader() }, body: JSON.stringify(body) });
    var j = {};
    try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw new Error(j.error || ('Server error (' + r.status + ').'));
    return j;
  }
  function putChunk(url, blob, start, total, onLoaded) {
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest();
      x.open('PUT', url);
      x.setRequestHeader('Content-Range', 'bytes ' + start + '-' + (start + blob.size - 1) + '/' + total);
      x.upload.onprogress = function (e) { if (e.lengthComputable) onLoaded(e.loaded); };
      x.onload = function () { resolve({ status: x.status, text: x.responseText, range: x.getResponseHeader('Range') }); };
      x.onerror = function () { reject(new Error('network')); };
      x.ontimeout = x.onerror;
      x.send(blob);
    });
  }
  function askStatus(url, total) {
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest();
      x.open('PUT', url);
      x.setRequestHeader('Content-Range', 'bytes */' + total);
      x.onload = function () { resolve({ status: x.status, text: x.responseText, range: x.getResponseHeader('Range') }); };
      x.onerror = function () { reject(new Error('network')); };
      x.send();
    });
  }
  function rangeEnd(range) { var m = /bytes=0-(\d+)/.exec(range || ''); return m ? parseInt(m[1], 10) + 1 : null; }

  async function uploadFile(file, kind, sid, onProgress) {
    var init = await api('/api/upload-init', { sessionId: sid, kind: kind, fileName: file.name, mimeType: file.type || '', size: file.size });
    var CH = 8 * 1024 * 1024, pos = 0, fileId = null, tries = 0;
    while (fileId === null) {
      var end = Math.min(pos + CH, file.size), res;
      try {
        res = await putChunk(init.uploadUrl, file.slice(pos, end), pos, file.size, function (l) { onProgress((pos + l) / file.size); });
      } catch (e) {
        if (++tries > 8) throw new Error('Connection lost. Please try again.');
        await wait(Math.min(2000 * tries, 15000));
        try {
          var st = await askStatus(init.uploadUrl, file.size);
          if (st.status === 200 || st.status === 201) { fileId = JSON.parse(st.text).id; break; }
          var re = rangeEnd(st.range); pos = re === null ? 0 : re;
        } catch (_) {}
        continue;
      }
      if (res.status === 200 || res.status === 201) { fileId = JSON.parse(res.text).id; break; }
      if (res.status === 308) {
        tries = 0;
        var re2 = rangeEnd(res.range);
        pos = re2 === null ? end : re2;
        continue;
      }
      if (res.status >= 500 || res.status === 429) {
        if (++tries > 8) throw new Error('The storage service is busy. Please try again.');
        await wait(Math.min(2000 * tries, 15000));
        continue;
      }
      throw new Error('Upload failed (' + res.status + '). Please try again.');
    }
    onProgress(1);
    await api('/api/upload-complete', { sessionId: sid, kind: kind, fileId: fileId });
  }

  function wireUploads() {
    document.querySelectorAll('input[type=file][data-kind]').forEach(function (inp) {
      inp.addEventListener('change', async function () {
        var files = Array.prototype.slice.call(inp.files || []);
        var kind = inp.getAttribute('data-kind'), sid = inp.getAttribute('data-sid');
        inp.value = '';
        if (!files.length) return;
        var st = $('st-' + sid);
        if (busy) { st.textContent = 'Another upload is still running. Please wait for it to finish.'; st.className = 'cp-up-status err'; return; }
        busy = true;
        window.onbeforeunload = function () { return 'An upload is still running.'; };
        st.className = 'cp-up-status';
        var done = 0, failed = [], frac = {};
        function paint() {
          var sum = 0; Object.keys(frac).forEach(function (k) { sum += frac[k]; });
          var pct = Math.round(((done + sum) / files.length) * 100);
          st.textContent = 'Uploading ' + (kind === 'photo' ? 'photos' : kind === 'clip' ? 'clips' : 'video') + '… ' + Math.min(pct, 99) + '%' +
            (files.length > 1 ? ' (' + done + ' of ' + files.length + ' done)' : '') + '. Keep this page open.';
        }
        paint();
        var queue = files.map(function (f, i) { return { f: f, i: i }; });
        async function worker() {
          while (queue.length) {
            var job = queue.shift();
            try {
              await uploadFile(job.f, kind, sid, function (v) { frac[job.i] = v; paint(); });
              done++;
            } catch (e) {
              failed.push(job.f.name + ': ' + (e.message || 'failed'));
            }
            delete frac[job.i];
            paint();
          }
        }
        var n = kind === 'photo' ? 3 : 1, ws = [];
        for (var k = 0; k < n; k++) ws.push(worker());
        await Promise.all(ws);
        window.onbeforeunload = null;
        busy = false;
        await load(true);
        var st2 = $('st-' + sid);
        if (st2) {
          if (failed.length) { st2.className = 'cp-up-status err'; st2.textContent = done + ' uploaded. ' + failed.length + ' failed: ' + failed.slice(0, 3).join('; '); }
          else { st2.className = 'cp-up-status ok'; st2.textContent = 'Upload complete. Thank you!'; }
        }
      });
    });
  }

  /* ── Init ── */
  function init() {
    if (!window.supabase || !window.TBS_SUPABASE_URL || !window.TBS_SUPABASE_KEY) {
      show('login'); setMsg('The chapter portal is not configured yet.'); return;
    }
    sb = window.supabase.createClient(window.TBS_SUPABASE_URL, window.TBS_SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    wireLogin();
    load();
  }
  document.addEventListener('DOMContentLoaded', init);
})();
