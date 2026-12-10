// Public website: navigation, visitor tracking, story list + search, story page.

// Mobile navigation toggle
const navToggle = document.querySelector('.nav-toggle');
navToggle?.addEventListener('click', () => {
  const open = document.querySelector('.nav-links').classList.toggle('open');
  navToggle.setAttribute('aria-expanded', open);
});
document.getElementById('year') && (document.getElementById('year').textContent = new Date().getFullYear());

// Anonymous visitor tracking: a random ID kept in this browser, logged once per session.
(async function trackVisit() {
  try {
    const uuid = () => crypto.randomUUID ? crypto.randomUUID() :
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
    let id = localStorage.getItem('df_vid');
    if (!id) { id = uuid(); localStorage.setItem('df_vid', id); }
    if (sessionStorage.getItem('df_logged')) return;
    const { error } = await db.rpc('log_visit', { p_visitor: id });
    if (!error) sessionStorage.setItem('df_logged', '1');
  } catch { /* tracking must never break the page */ }
})();

// ---------- Homepage ----------
const list = document.getElementById("stories-grid");
if (list) (async () => {
  const search = document.getElementById('search');
  const msg = document.getElementById('storyMsg');
  let all = [];

  const render = items => {
    list.innerHTML = items.map(s => {
      const n = s.chapters?.[0]?.count ?? 0;
      const sum = s.summary.length > 200 ? s.summary.slice(0, 200).trim() + '…' : s.summary;
      return `<article class="card">
        <h3>${esc(s.title)}</h3>
        <p>${esc(sum)}</p>
        <div class="card-foot">
          <span class="badge">${n} chapter${n === 1 ? '' : 's'}</span>
          <a class="btn" href="story.html?id=${encodeURIComponent(s.id)}">Read Story</a>
        </div></article>`;
    }).join('');
    msg.innerHTML = items.length ? '' : all.length
      ? `<p class="msg">No story matches “${esc(search.value.trim())}”. Check the spelling or try another title.</p>`
      : '<p class="msg">No stories have been published yet. Check back soon.</p>';
  };

  msg.innerHTML = spinner('Loading stories…');
  const { data, error } = await db.from('stories')
    .select('id,title,summary,chapters(count)')
    .eq('is_published', true)
    .order('created_at', { ascending: false });
  if (error) { msg.innerHTML = '<p class="msg">Stories could not be loaded. Refresh the page to try again.</p>'; return; }
  all = data;
  render(all);

  // Live, case-insensitive search by story name
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    render(q ? all.filter(s => s.title.toLowerCase().includes(q)) : all);
  });
})();

// ---------- Story page ----------
const page = document.getElementById('storyPage');
if (page) (async () => {
  const id = new URLSearchParams(location.search).get('id');
  const notFound = '<p class="msg">This story isn’t available. <a href="index.html#stories">Browse all stories</a></p>';
  if (!id) { page.innerHTML = notFound; return; }
  page.innerHTML = spinner('Loading story…');

  const { data, error } = await db.from('stories')
    .select('title,summary,chapters(chapter_number,chapter_title,reference_url)')
    .eq('id', id).eq('is_published', true).maybeSingle();
  if (error || !data) { page.innerHTML = notFound; return; }

  document.title = `${data.title} — D&F`;
  const ch = (data.chapters || []).sort((a, b) => a.chapter_number - b.chapter_number);
  page.innerHTML = `
    <a class="back" href="index.html#stories">← All stories</a>
    <h1>${esc(data.title)}</h1>
    <p class="summary">${esc(data.summary)}</p>
    <h2>Chapters</h2>
    ${ch.length ? `<ol class="chapters">${ch.map(c => {
      const url = esc(safeUrl(c.reference_url));
      return `<li class="chapter">
        <span class="num">${c.chapter_number}</span>
        <div class="chapter-body">
          <h3>Chapter ${c.chapter_number}: ${esc(c.chapter_title)}</h3>
          <a class="ref" href="${url}" target="_blank" rel="noopener noreferrer">${esc(c.reference_url)}</a>
          <a class="btn sm" href="${url}" target="_blank" rel="noopener noreferrer">Read Chapter</a>
        </div></li>`;
    }).join('')}</ol>` : '<p class="msg">Chapters for this story are coming soon.</p>'}`;
})();
