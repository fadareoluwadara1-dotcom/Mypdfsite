// Admin login + dashboard. Security is enforced by Supabase RLS and the
// is_admin() check in the database; these page checks are only for UX.

const $ = id => document.getElementById(id);
async function isAdmin() {
  const { data, error } = await db.rpc('is_admin');
  return !error && data === true;
}
function busy(btn, on, label) {
  if (!btn) return;
  btn.disabled = on;
  if (on) { btn.dataset.l = btn.textContent; btn.textContent = label || 'Please wait…'; }
  else if (btn.dataset.l) btn.textContent = btn.dataset.l;
}

// ================= LOGIN PAGE =================
const loginForm = $('loginForm');
if (loginForm) {
  // Already signed in as admin? Go straight to the dashboard.
  (async () => {
    const { data: { session } } = await db.auth.getSession();
    if (session && await isAdmin()) location.replace('admin.html');
  })();

  loginForm.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('loginBtn'), email = $('email').value.trim(), password = $('password').value;
    if (!email || !password) return toast('Enter your email and password.', 'err');
    busy(btn, true, 'Logging in…');
    const { error } = await db.auth.signInWithPassword({ email, password });
    if (error) { busy(btn, false); return toast(error.message, 'err'); }
    if (!(await isAdmin())) {
      await db.auth.signOut();
      busy(btn, false);
      return toast('This account does not have administrator access.', 'err');
    }
    location.replace('admin.html');
  });
}

// ================= DASHBOARD =================
const dash = $('dashboard');
if (dash) {
  let stories = [];

  // Gate: redirect anyone who is not a signed-in administrator.
  (async () => {
    const { data: { session } } = await db.auth.getSession();
    if (!session || !(await isAdmin())) {
      if (session) await db.auth.signOut();
      return location.replace('login.html');
    }
    $('gate').remove();
    dash.hidden = false;
    $('adminEmail').textContent = session.user.email;
    await Promise.all([loadStories(), loadStats()]);
    setInterval(loadStats, 60000); // refresh visitor stats every minute
  })();

  db.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') location.replace('login.html'); });
  $('logoutBtn').onclick = async () => { await db.auth.signOut(); location.replace('login.html'); };

  // ---- Visitor statistics ----
  async function loadStats() {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const { data, error } = await db.rpc('visitor_stats', { p_tz: tz });
    if (error) return toast('Visitor stats could not load: ' + error.message, 'err');
    ['daily', 'weekly', 'monthly', 'yearly'].forEach(k => ($(k).textContent = data[k]));
    const days = data.last7 || [];
    const max = Math.max(1, ...days.map(d => d.count));
    $('chart').innerHTML = days.map(d => `
      <div class="bar-col" title="${d.count} visitors">
        <span>${d.count}</span>
        <div class="bar" style="height:${(d.count / max) * 100}%"></div>
        <small>${new Date(d.day + 'T12:00').toLocaleDateString(undefined, { weekday: 'short' })}</small>
      </div>`).join('');
  }

  // ---- Story list ----
  async function loadStories() {
    $('storyList').innerHTML = spinner('Loading stories…');
    const { data, error } = await db.from('stories')
      .select('id,title,summary,is_published,chapters(id,chapter_number,chapter_title,reference_url)')
      .order('created_at', { ascending: false });
    if (error) { $('storyList').innerHTML = '<p class="msg">Stories could not load. Refresh to try again.</p>'; return; }
    stories = data;
    const pub = data.filter(s => s.is_published).length;
    $('pubCount').textContent = pub;
    $('draftCount').textContent = data.length - pub;
    $('chapCount').textContent = data.reduce((n, s) => n + s.chapters.length, 0);
    $('storyList').innerHTML = data.length ? data.map(s => `
      <article class="admin-story">
        <div>
          <h3>${esc(s.title)}</h3>
          <span class="badge ${s.is_published ? 'pub' : ''}">${s.is_published ? 'Published' : 'Unpublished'}</span>
          <small>${s.chapters.length} chapter${s.chapters.length === 1 ? '' : 's'}</small>
        </div>
        <div class="actions">
          <button class="btn sm sec" data-act="edit" data-id="${s.id}">Edit Story</button>
          <button class="btn sm" data-act="toggle" data-id="${s.id}">${s.is_published ? 'Unpublish Story' : 'Publish Story'}</button>
          <button class="btn sm danger" data-act="delete" data-id="${s.id}">Delete Story</button>
        </div>
      </article>`).join('') : '<p class="msg">No stories yet. Select “+ Create New Story” to add your first.</p>';
  }

  // Edit / Publish / Unpublish / Delete (event delegation)
  $('storyList').addEventListener('click', async e => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const s = stories.find(x => x.id === btn.dataset.id);
    if (!s) return;
    if (btn.dataset.act === 'edit') return openForm(s);

    if (btn.dataset.act === 'toggle') {
      busy(btn, true, s.is_published ? 'Unpublishing…' : 'Publishing…');
      const { error } = await db.from('stories').update({ is_published: !s.is_published }).eq('id', s.id);
      busy(btn, false);
      if (error) return toast('Status change failed: ' + error.message, 'err');
      toast(s.is_published ? 'Story unpublished.' : 'Story published.');
      return loadStories();
    }

    if (btn.dataset.act === 'delete') {
      if (!confirm(`Delete “${s.title}” and all ${s.chapters.length} chapters? This cannot be undone.`)) return;
      busy(btn, true, 'Deleting…');
      const { error } = await db.from('stories').delete().eq('id', s.id);
      busy(btn, false);
      if (error) return toast('Delete failed: ' + error.message, 'err');
      toast('Story deleted.');
      if ($('storyId').value === s.id) $('editor').hidden = true;
      loadStories();
    }
  });

  // ---- Create / edit form ----
  const form = $('storyForm'), rows = $('chapterRows');

  function renumber() {
    rows.querySelectorAll('.cnum').forEach((el, i) => (el.textContent = 'Chapter ' + (i + 1)));
  }
  function addChapter(c = {}) {
    const row = document.createElement('div');
    row.className = 'chapter-row';
    row.innerHTML = `
      <div class="row-head"><strong class="cnum"></strong>
        <button type="button" class="link-btn">Remove</button></div>
      <label>Chapter Title<input class="c-title" required maxlength="200" value="${esc(c.chapter_title || '')}"></label>
      <label>Chapter Reference Link<input class="c-url" type="url" required placeholder="https://example.com/chapter-1" value="${esc(c.reference_url || '')}"></label>`;
    row.querySelector('.link-btn').onclick = () => { row.remove(); renumber(); };
    rows.append(row);
    renumber();
    return row;
  }
  function openForm(s) {
    form.reset();
    $('storyId').value = s?.id || '';
    $('title').value = s?.title || '';
    $('summary').value = s?.summary || '';
    rows.innerHTML = '';
    [...(s?.chapters || [])].sort((a, b) => a.chapter_number - b.chapter_number).forEach(addChapter);
    if (!rows.children.length) addChapter();
    $('formTitle').textContent = s ? 'Edit Story' : 'Create New Story';
    $('editor').hidden = false;
    $('editor').scrollIntoView({ behavior: 'smooth' });
    $('title').focus({ preventScroll: true });
  }

  $('newStoryBtn').onclick = () => openForm();
  $('addChapterBtn').onclick = () => addChapter().querySelector('.c-title').focus();
  $('cancelBtn').onclick = () => ($('editor').hidden = true);

  // Save Story: story + chapters saved together via save_story()
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const title = $('title').value.trim(), summary = $('summary').value.trim();
    if (!title || !summary) return toast('Story name and summary are required.', 'err');
    if (!form.checkValidity()) return form.reportValidity();
    const chapters = [...rows.children].map(r => ({
      title: r.querySelector('.c-title').value.trim(),
      url: r.querySelector('.c-url').value.trim()
    }));
    if (chapters.some(c => !c.title)) return toast('Every chapter needs a title.', 'err');
    if (chapters.some(c => !/^https?:\/\//i.test(c.url))) return toast('Reference links must start with http:// or https://', 'err');

    const btn = $('saveBtn');
    busy(btn, true, 'Saving…');
    const { error } = await db.rpc('save_story', {
      p_id: $('storyId').value || null, p_title: title, p_summary: summary, p_chapters: chapters
    });
    busy(btn, false);
    if (error) return toast('Save failed: ' + error.message, 'err');
    toast('Story saved.');
    $('editor').hidden = true;
    loadStories();
  });
}
