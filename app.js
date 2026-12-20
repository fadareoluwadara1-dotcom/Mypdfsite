// Anonymous device id (identifies this browser's requests)
let deviceId = localStorage.getItem("device_id");
if (!deviceId) { deviceId = crypto.randomUUID(); localStorage.setItem("device_id", deviceId); }

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let pdfs = [], statuses = {}, activePdf = null;

async function init() {
  // Count this visitor once per day (must be awaited or the request is never sent)
  const { error: vErr } = await sb.rpc("log_visit", { p_visitor: deviceId });
  if (vErr) console.error("Visit log failed:", vErr.message);

  await refresh();
  setInterval(refreshStatuses, 20000);                   // pick up approvals
}

async function refresh() {
  const { data, error } = await sb.from("pdfs").select("*").order("created_at", { ascending: false });
  if (error) { $("list").innerHTML = `<div class="msg err">${esc(error.message)}</div>`; return; }
  pdfs = data;
  await refreshStatuses();
}

async function refreshStatuses() {
  const { data } = await sb.rpc("my_requests", { p_device: deviceId });
  statuses = {};
  (data || []).forEach(r => statuses[r.pdf_id] = r.status);
  render();
}

function render() {
  if (!pdfs.length) { $("list").innerHTML = `<p class="meta">No files yet. Check back soon.</p>`; return; }
  $("list").innerHTML = pdfs.map(p => {
    const st = statuses[p.id];
    let action = `<button data-req="${p.id}">Request download</button>`;
    if (st === "pending")  action = `<span class="badge pending">Waiting for approval</span>`;
    if (st === "approved") action = `<span class="badge approved">Approved</span> <button data-dl="${p.id}">Download</button>`;
    if (st === "rejected") action = `<span class="badge rejected">Rejected</span> <button data-req="${p.id}">Reapply</button>`;
    return `<div class="card"><div class="row">
      <div><strong>${esc(p.title)}</strong>
      ${p.description ? `<div class="meta">${esc(p.description)}</div>` : ""}</div>
      <div class="actions">${action}</div></div></div>`;
  }).join("");
}

$("list").addEventListener("click", (e) => {
  const req = e.target.dataset.req, dl = e.target.dataset.dl;
  if (req) openDialog(req);
  if (dl) download(dl, e.target);
});

function openDialog(id) {
  activePdf = pdfs.find(p => p.id === id);
  $("dlgTitle").textContent = "Request: " + activePdf.title;
  $("reason").value = ""; $("dlgMsg").innerHTML = "";
  $("dlg").showModal();
}
$("cancelBtn").onclick = () => $("dlg").close();

$("sendBtn").onclick = async () => {
  const btn = $("sendBtn");
  btn.disabled = true;
  const { error } = await sb.rpc("submit_request", {
    p_pdf: activePdf.id, p_device: deviceId,
    p_phone: $("phone").value.replace(/[\s-]/g, ""), p_reason: $("reason").value
  });
  btn.disabled = false;
  if (error) { $("dlgMsg").innerHTML = `<div class="msg err">${esc(error.message)}</div>`; return; }
  $("dlg").close();
  await refreshStatuses();
};

async function download(id, btn) {
  btn.disabled = true; btn.textContent = "Preparing…";
  const { data, error } = await sb.functions.invoke("get-download", { body: { pdf_id: id, device_id: deviceId } });
  btn.disabled = false; btn.textContent = "Download";
  if (error || !data?.url) { alert("Download not available. Your approval may have been removed."); return refreshStatuses(); }
  window.location.href = data.url;
}

init();
