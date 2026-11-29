(function () {
  'use strict';
  var sb = null, data = null;
  function $(id) { return document.getElementById(id); }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function show(n) { ['loading', 'login', 'app'].forEach(function (x) { $('v-' + x).hidden = (x !== n); }); }
  function setMsg(t, ok) { var e = $('login-msg'); e.textContent = t || ''; e.className = 'cp-msg' + (ok ? ' ok' : ''); }

  async function token() { var s = await sb.auth.getSession(); return s.data.session ? s.data.session.access_token : null; }
  async function api(path, body) {
    var t = await token();
    var r = await fetch(path, { method: body ? 'POST' : 'GET', headers: Object.assign({ Authorization: 'Bearer ' + t }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(j.error || 'Something went wrong.');
    return j;
  }

  function initials(n) { return n.replace(/^(dr|mr|ms|mrs|prof)\.?\s+/i, '').split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join(''); }

  function render() {
    var out = '';
    data.chapters.forEach(function (c) {
      var ss = data.sessions.filter(function (s) { return s.chapter_id === c.id; });
      out += '<section class="cp-sec"><div class="eyebrow">' + esc(c.name) + '</div>';
      if (!ss.length) out += '<div class="cp-empty">No sessions yet.</div>';
      ss.forEach(function (s) {
        var ps = data.panelists.filter(function (p) { return p.session_id === s.id; });
        out += '<h3 style="margin:22px 0 4px">Session ' + s.number + ' &middot; ' + esc(s.topic) + '</h3>';
        if (s.session_date && s.session_date >= new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })) {
          out += '<div class="cp-contact" data-sid="' + s.id + '" style="margin:6px 0 10px"><button type="button" class="btn btn-outline cp-inv">' +
            (s.invites_sent_at ? 'Invite new people' : 'Send calendar invitations') + '</button>' +
            (s.invites_sent_at ? '<button type="button" class="cp-inv cp-inv-all" style="background:none;border:0;color:var(--amber-dark);cursor:pointer;font:inherit">Resend update to everyone</button>' : '') + '<button type="button" class="cp-inv-test" style="background:none;border:0;color:var(--amber-dark);cursor:pointer;font:inherit">Send test to me</button><span class="cp-up-status"></span>' +
            (s.invites_sent_at ? '<span style="color:var(--ink-3);font-size:13px">Sent ' + esc(new Date(s.invites_sent_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })) + '</span>' : '') + '</div>';
        }
        if (!ps.length) out += '<div class="cp-empty">No panellists yet.</div>';
        ps.forEach(function (p) {
          var line = [p.title, p.company].filter(Boolean).join(' · ');
          out += '<div class="cp-person" data-pid="' + p.id + '">' +
            (p.photo_url ? '<img class="cp-ph" src="' + esc(p.photo_url) + '" alt="">' : '<span class="cp-ph cp-ph-init">' + esc(initials(p.full_name)) + '</span>') +
            '<div class="cp-pbody"><b>' + esc(p.full_name) + '</b>' + (line ? '<div class="cp-role">' + esc(line) + '</div>' : '') +
            '<div class="cp-contact"><label class="cp-up" style="cursor:pointer">' + (p.photo_url ? 'Replace photo' : 'Choose photo') +
            '<input type="file" accept="image/*" hidden></label>' +
            (p.photo_url ? '<button type="button" class="cp-rm" style="background:none;border:0;color:var(--amber-dark);cursor:pointer;font:inherit">Remove</button>' : '') +
            '<span class="cp-up-status"></span></div></div></div>';
        });
      });
      out += '</section>';
    });
    $('admin-list').innerHTML = out;
    Array.prototype.forEach.call(document.querySelectorAll('.cp-inv'), function (btn) {
      var box = btn.parentNode, sid = box.getAttribute('data-sid'), st = box.querySelector('.cp-up-status');
      btn.addEventListener('click', async function () {
        st.textContent = 'Checking…'; btn.disabled = true;
        try {
          var all = btn.classList.contains('cp-inv-all');
          var pv = await api('/api/admin-invite', { sessionId: sid, preview: true, updateAll: all });
          if (!pv.recipients.length) { st.textContent = 'Everyone with an email has already been invited.'; btn.disabled = false; return; }
          var list = pv.recipients.map(function (r) { return '• ' + r.name + ' <' + r.email + '>'; }).join('\n');
          var warn = pv.noEmail.length ? '\n\nNo email yet (will be skipped): ' + pv.noEmail.join(', ') : '';
          if (!confirm((pv.update ? 'Send the UPDATED invitation to:\n\n' : 'Send the invitation to:\n\n') + list + warn)) { st.textContent = ''; btn.disabled = false; return; }
          st.textContent = 'Sending…';
          var r = await api('/api/admin-invite', { sessionId: sid, updateAll: all });
          st.textContent = 'Sent to ' + r.sent + (r.failed.length ? '. Failed: ' + r.failed.join(', ') : '.');
          btn.disabled = false;
          data.sessions.forEach(function (x) { if (x.id === sid && r.sent) x.invites_sent_at = new Date().toISOString(); });
        } catch (err) { st.textContent = err.message || 'Failed.'; btn.disabled = false; }
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.cp-inv-test'), function (btn) {
      var box = btn.parentNode, sid = box.getAttribute('data-sid'), st = box.querySelector('.cp-up-status');
      btn.addEventListener('click', async function () {
        st.textContent = 'Sending test…';
        try { var r = await api('/api/admin-invite', { sessionId: sid, test: true }); st.textContent = r.sent ? 'Test sent to you.' : 'Test failed.'; }
        catch (err) { st.textContent = err.message || 'Failed.'; }
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.cp-person[data-pid]'), function (row) {
      var pid = row.getAttribute('data-pid'), st = row.querySelector('.cp-up-status');
      row.querySelector('input[type=file]').addEventListener('change', async function (e) {
        var f = e.target.files[0]; if (!f) return;
        st.textContent = 'Uploading…';
        try {
          var img = await toSquareJpeg(f);
          var r = await api('/api/admin-photo', { panelistId: pid, image: img });
          setPhoto(pid, r.photo_url);
        } catch (err) { st.textContent = err.message || 'Failed.'; }
      });
      var rm = row.querySelector('.cp-rm');
      if (rm) rm.addEventListener('click', async function () {
        if (!confirm('Remove this photo?')) return;
        st.textContent = 'Removing…';
        try { await api('/api/admin-photo', { panelistId: pid, remove: true }); setPhoto(pid, null); }
        catch (err) { st.textContent = err.message || 'Failed.'; }
      });
    });
  }
  function setPhoto(pid, url) {
    data.panelists.forEach(function (p) { if (p.id === pid) p.photo_url = url; });
    render();
  }

  function toSquareJpeg(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var side = Math.min(im.width, im.height), size = Math.min(800, side);
        var cv = document.createElement('canvas'); cv.width = cv.height = size;
        var sy = Math.max(0, (im.height - side) * 0.25); // bias toward the top so faces are kept
        cv.getContext('2d').drawImage(im, (im.width - side) / 2, sy, side, side, 0, 0, size, size);
        URL.revokeObjectURL(url);
        resolve(cv.toDataURL('image/jpeg', 0.88));
      };
      im.onerror = function () { reject(new Error('Could not read that image.')); };
      im.src = url;
    });
  }

  async function load() {
    show('loading');
    var s = await sb.auth.getSession();
    if (!s.data.session) { show('login'); return; }
    try {
      data = await api('/api/admin-data');
      $('who').textContent = data.me;
      render(); show('app');
    } catch (err) {
      await sb.auth.signOut(); show('login'); setMsg(err.message);
    }
  }

  function wireLogin() {
    var email = '';
    $('form-email').addEventListener('submit', async function (e) {
      e.preventDefault(); email = $('in-email').value.trim().toLowerCase(); if (!email) return;
      $('btn-email').disabled = true; setMsg('');
      var r = await sb.auth.signInWithOtp({ email: email, options: { shouldCreateUser: true } });
      $('btn-email').disabled = false;
      if (r.error) { setMsg(r.error.message || 'Could not send the code.'); return; }
      $('step-email').hidden = true; $('step-code').hidden = false; $('code-to').textContent = email; setMsg('Code sent.', true);
    });
    $('form-code').addEventListener('submit', async function (e) {
      e.preventDefault(); $('btn-code').disabled = true; setMsg('');
      var r = await sb.auth.verifyOtp({ email: email, token: $('in-code').value.trim(), type: 'email' });
      $('btn-code').disabled = false;
      if (r.error) { setMsg('That code did not work.'); return; }
      $('in-code').value = ''; load();
    });
    $('btn-change').addEventListener('click', function () { $('step-code').hidden = true; $('step-email').hidden = false; setMsg(''); });
    $('signout').addEventListener('click', async function () { await sb.auth.signOut(); $('step-code').hidden = true; $('step-email').hidden = false; show('login'); });
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (!window.supabase || !window.TBS_SUPABASE_URL) { show('login'); setMsg('Setup incomplete.'); return; }
    sb = window.supabase.createClient(window.TBS_SUPABASE_URL, window.TBS_SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    wireLogin(); load();
  });
})();
