// Página pública de revisão (link partilhado): ver, comentar no tempo, aprovar ou pedir alterações
const token = location.pathname.split('/').pop();
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtT = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const toast = (m, e) => { const t = $('#toast'); t.textContent = m; t.className = 'toast' + (e ? ' err' : ''); t.hidden = false; setTimeout(() => t.hidden = true, 3500); };
let nameKey = 'nulls-review-name'; const getName = () => { try { return localStorage.getItem(nameKey) || ''; } catch { return ''; } };
async function load() {
  const r = await fetch(`/api/review/${token}`); const d = await r.json();
  if (!r.ok) { $('#main').innerHTML = `<div class="empty-state"><h3>Link indisponível</h3><p>${esc(d.error)}</p></div>`; return; }
  document.title = `${d.name} · Revisão`;
  $('#status').textContent = d.statusLabel; $('#status').className = 'pill ' + (d.status === 'approved' ? 'ok' : d.status === 'changes' ? 'bad' : 'accent');
  const vert = d.height > d.width;
  $('#main').innerHTML = `<div class="page-head"><div><h1>${esc(d.name)}</h1><p>${d.exportedAt ? `Versão de ${new Date(d.exportedAt).toLocaleString('pt-PT')}` : ''}</p></div></div>
    <div style="display:grid;grid-template-columns:${vert ? 'minmax(0,420px)' : 'minmax(0,1fr)'} 360px;gap:18px;align-items:start" class="rv-grid">
      <div>${d.video ? `<video id="v" src="${d.video}" controls playsinline style="width:100%;border-radius:10px;background:#000;max-height:78vh"></video>` : `<div class="empty-state"><h3>${d.pending ? 'A preparar a versão para revisão…' : 'Ainda não há versão exportada'}</h3><p>${d.pending ? 'Esta página atualiza sozinha.' : 'Pede ao editor para exportar o projeto.'}</p></div>`}</div>
      <aside class="panel-box">
        <label class="field"><span>O teu nome</span><input type="text" id="nm" value="${esc(getName())}" placeholder="Nome"></label>
        <label class="field"><span>Comentário ${d.video ? '(fica no instante atual do vídeo)' : ''}</span><textarea id="tx" rows="3" placeholder="O que deve mudar?"></textarea></label>
        <button class="btn primary" id="send">Comentar${d.video ? ' em <span id="at">0:00</span>' : ''}</button>
        ${d.canApprove ? `<div class="row"><button class="btn" id="approve" style="flex:1;color:var(--ok)">✓ Aprovar</button><button class="btn" id="changes" style="flex:1;color:var(--bad)">Pedir alterações</button></div>` : ''}
        <h2 class="sec" style="margin-top:6px">Comentários (${d.comments.length})</h2>
        <div style="display:grid;gap:6px;max-height:50vh;overflow:auto">${d.comments.slice().reverse().map(c => `<div class="comment ${c.resolved ? 'done' : ''}" style="background:var(--bg-2);border:1px solid var(--line);border-radius:8px;padding:8px 10px"><div class="muted" style="font-size:11.5px;display:flex;gap:8px">${d.video ? `<button class="link" data-t="${c.t}">${fmtT(c.t)}</button>` : ''}<b>${esc(c.author || '')}</b><span>${new Date(c.createdAt).toLocaleString('pt-PT')}</span></div>${esc(c.text)}</div>`).join('') || '<span class="muted">Ainda sem comentários.</span>'}</div>
      </aside></div>`;
  const v = $('#v');
  if (v) v.ontimeupdate = () => { const a = $('#at'); if (a) a.textContent = fmtT(v.currentTime); };
  $('#main').onclick = e => { const b = e.target.closest('[data-t]'); if (b && v) { v.currentTime = Number(b.dataset.t); v.play(); } };
  const nm = () => { const n = $('#nm').value.trim(); try { localStorage.setItem(nameKey, n); } catch { } return n; };
  $('#send').onclick = async () => {
    const text = $('#tx').value.trim(); if (!text) return toast('Escreve um comentário.', true);
    const r = await fetch(`/api/review/${token}/comment`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: nm(), text, t: v ? v.currentTime : 0 }) });
    if (r.ok) { toast('Comentário enviado'); load(); } else toast((await r.json()).error, true);
  };
  for (const [id, status] of [['approve', 'approved'], ['changes', 'changes']]) {
    const b = $('#' + id); if (!b) continue;
    b.onclick = async () => {
      const note = status === 'changes' ? ($('#tx').value.trim() || prompt('O que deve ser alterado?') || '') : $('#tx').value.trim();
      const r = await fetch(`/api/review/${token}/status`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: nm(), status, note }) });
      if (r.ok) { toast(status === 'approved' ? 'Aprovado — obrigado!' : 'Pedido de alterações enviado'); load(); } else toast((await r.json()).error, true);
    };
  }
  if (!d.video && d.pending) setTimeout(load, 4000);
}
load();
