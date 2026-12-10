// Supabase client configuration.
// Use ONLY the anon / publishable key here. NEVER put the service_role key in frontend code.
const SUPABASE_URL = 'https://ugdlnupjqftnrousbtod.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_lsgdAw6WURtsIBhJs2XV8A_UJ8JArG0';

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true }
});

// ---- Shared helpers ----
// Escape text before inserting into HTML (prevents script injection).
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Only allow http(s) links.
function safeUrl(u) {
  try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : '#'; } catch { return '#'; }
}

// Success / error message banner.
function toast(msg, type = 'ok') {
  const t = document.getElementById('toast');
  if (!t) return alert(msg);
  t.textContent = msg;
  t.className = 'toast show ' + type;
  clearTimeout(t._h);
  t._h = setTimeout(() => (t.className = 'toast'), 4000);
}

const spinner = text => `<p class="msg" role="status"><span class="spinner"></span> ${text}</p>`;
