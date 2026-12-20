const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let filter = "pending";

// ---------- AUTH ----------
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return show("login");
  const { data } = await sb.from("admins").select("user_id").maybeSingle();
  if (!data) { await sb.auth.signOut(); show("login"); $("loginMsg").innerHTML = `<div class="msg err">This account is not an admin.</div>`; return; }
  show("app"); loadRequests();
}
function show(v) { $("loginView").classList.toggle("hidden", v !== "login"); $("appView").classList.toggle("hidden", v !== "app"); }

$("loginBtn").onclick = async () => {
  $("loginMsg").innerHTML = "";
  const { error } = await sb.auth.signInWithPassword({ email: $("email").value.trim(), password: $("pass").value });
  if (error) { $("loginMsg").innerHTML = `<div class="msg err">${esc(error.message)}</div>`; return; }
  boot();
};
$("logoutBtn").onclick = async () => { await sb.auth.signOut(); show("login"); };

// ---------- TABS ----------
$("tabs").addEventListener("click", (e) => {
  const t = e.target.closest("button")?.dataset.tab; if (!t) return;
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === t));
  ["requests","upload","files","visitors"].forEach(n => $("tab-" + n).classList.toggle("hidden", n !== t));
  if (t === "requests") loadRequests();
  if (t === "files") loadFiles();
  if (t === "visitors") loadStats();
});

// ---------- REQUESTS ----------
$("filters").addEventListener("click", (e) => {
  const f = e.target.dataset.f; if (!f) return;
  filter = f;
  document.querySelectorAll("#filters button").forEach(b => b.classList.toggle("ghost", b.dataset.f !== f));
  loadRequests();
});
$("reloadReq").onclick = loadRequests;

async function loadRequests() {
  const { data, error } = await sb.from("download_requests")
    .select("*, pdfs(title)").eq("status", filter).order("created_at", { ascending: false });
  if (error) { $("reqList").innerHTML = `<div class="msg err">${esc(error.message)}</div>`; return; }
  $("reqList").innerHTML = data.length ? data.map(r => `
    <div class="card">
      <div class="row">
        <div>
          <strong>${esc(r.pdfs?.title || "Deleted file")}</strong>
          <div class="meta">${new Date(r.created_at).toLocaleString()}</div>
        </div>
        <span class="badge ${r.status}">${r.status}</span>
      </div>
      <p><b>Phone:</b> <a href="tel:${esc(r.phone)}">${esc(r.phone)}</a>
         · <a href="https://wa.me/${esc(r.phone.replace(/\D/g, ""))}" target="_blank" rel="noopener">WhatsApp</a></p>
      <p><b>Reason:</b> ${esc(r.reason)}</p>
      <div class="actions">
        ${r.status !== "approved" ? `<button class="ok" data-act="approved" data-id="${r.id}">Approve</button>` : ""}
        ${r.status !== "rejected" ? `<button class="bad" data-act="rejected" data-id="${r.id}">Reject</button>` : ""}
      </div>
    </div>`).join("") : `<p class="meta">No ${filter} requests.</p>`;
  const { count } = await sb.from("download_requests").select("id", { count: "exact", head: true }).eq("status", "pending");
  $("pendCount").textContent = count ? `(${count})` : "";
}
$("reqList").addEventListener("click", async (e) => {
  const { act, id } = e.target.dataset; if (!act) return;
  e.target.disabled = true;
  const { error } = await sb.from("download_requests").update({ status: act, decided_at: new Date().toISOString() }).eq("id", id);
  if (error) alert(error.message);
  loadRequests();
});

// ---------- UPLOAD WITH PROGRESS ----------
$("uploadBtn").onclick = async () => {
  const file = $("fFile").files[0], title = $("fTitle").value.trim();
  const msg = $("upMsg"); msg.innerHTML = "";
  if (!title || !file) { msg.innerHTML = `<div class="msg err">Add a title and choose a PDF.</div>`; return; }
  if (file.type !== "application/pdf") { msg.innerHTML = `<div class="msg err">Only PDF files are allowed.</div>`; return; }

  const { data: { session } } = await sb.auth.getSession();
  const path = `${crypto.randomUUID()}.pdf`;
  const xhr = new XMLHttpRequest();
  const started = Date.now();
  $("uploadBtn").disabled = true;

  xhr.upload.onprogress = (e) => {
    if (!e.lengthComputable) return;
    const pct = Math.round(e.loaded / e.total * 100);
    const secs = (Date.now() - started) / 1000 || 1;
    const speed = e.loaded / secs;
    const left = (e.total - e.loaded) / speed;
    $("bar").style.width = pct + "%";
    $("speed").textContent = `${pct}% · ${fmt(speed)}/s · ${Math.ceil(left)}s left`;
  };
  xhr.onload = async () => {
    if (xhr.status >= 200 && xhr.status < 300) {
      const { error } = await sb.from("pdfs").insert({
        title, description: $("fDesc").value.trim() || null, file_path: path, file_size: file.size });
      msg.innerHTML = error ? `<div class="msg err">${esc(error.message)}</div>` : `<div class="msg good">Uploaded successfully.</div>`;
      if (!error) { $("fTitle").value = $("fDesc").value = $("fFile").value = ""; }
    } else {
      let m = "Upload failed."; try { m = JSON.parse(xhr.responseText).message || m; } catch {}
      msg.innerHTML = `<div class="msg err">${esc(m)}</div>`;
    }
    $("uploadBtn").disabled = false;
  };
  xhr.onerror = () => { msg.innerHTML = `<div class="msg err">Network error. Try again.</div>`; $("uploadBtn").disabled = false; };

  xhr.open("POST", `${SUPABASE_URL}/storage/v1/object/pdfs/${path}`);
  xhr.setRequestHeader("Authorization", `Bearer ${session.access_token}`);
  xhr.setRequestHeader("apikey", SUPABASE_ANON_KEY);
  xhr.setRequestHeader("Content-Type", "application/pdf");
  xhr.send(file);
};
const fmt = (b) => b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : (b / 1024).toFixed(0) + " KB";

// ---------- FILES ----------
async function loadFiles() {
  const { data, error } = await sb.from("pdfs").select("*").order("created_at", { ascending: false });
  if (error) { $("fileList").innerHTML = `<div class="msg err">${esc(error.message)}</div>`; return; }
  $("fileList").innerHTML = data.length ? data.map(p => `
    <div class="card row">
      <div><strong>${esc(p.title)}</strong>
        <div class="meta">${p.file_size ? fmt(p.file_size) + " · " : ""}${new Date(p.created_at).toLocaleDateString()}</div></div>
      <button class="bad" data-del="${p.id}" data-path="${esc(p.file_path)}">Delete</button>
    </div>`).join("") : `<p class="meta">No files uploaded.</p>`;
}
$("fileList").addEventListener("click", async (e) => {
  const id = e.target.dataset.del; if (!id) return;
  if (!confirm("Delete this file and all its requests?")) return;
  await sb.storage.from("pdfs").remove([e.target.dataset.path]);
  const { error } = await sb.from("pdfs").delete().eq("id", id);
  if (error) alert(error.message);
  loadFiles();
});

// ---------- VISITORS ----------
async function loadStats() {
  const { data, error } = await sb.rpc("visit_stats");
  if (error) { alert(error.message); return; }
  $("sToday").textContent = data.today; $("sWeek").textContent = data.week; $("sMonth").textContent = data.month;
  const max = Math.max(1, ...data.daily.map(d => d.count));
  $("bars").innerHTML = data.daily.map(d => {
    const label = new Date(d.day + "T00:00:00").toLocaleDateString(undefined, { weekday: "short" });
    return `<div style="height:${Math.max(3, d.count / max * 100)}%"><em>${d.count}</em><span>${label}</span></div>`;
  }).join("");
}

boot();
