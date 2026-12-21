// Início: projetos, novo projeto, atalhos para os módulos
import { $, api, esc, fmtT, ago, toast, store, loadProjects, modal, confirmDlg, promptDlg, h } from '../core.js';

export const STATUS_LABEL = { draft: 'Rascunho', review: 'Em revisão', changes: 'Alterações pedidas', approved: 'Aprovado' };
export const STATUS_PILL = st => !st || st === 'draft' ? '' : `<span class="pill ${st === 'approved' ? 'ok' : st === 'changes' ? 'bad' : 'accent'}">${STATUS_LABEL[st]}</span>`;
export const FORMATS = [
  { id: '16:9', label: 'Horizontal 16:9', sub: 'YouTube, TV', w: 1920, h: 1080 },
  { id: '9:16', label: 'Vertical 9:16', sub: 'Reels, TikTok, Shorts', w: 1080, h: 1920 },
  { id: '1:1', label: 'Quadrado 1:1', sub: 'Feed Instagram', w: 1080, h: 1080 },
  { id: '4:5', label: 'Retrato 4:5', sub: 'Feed', w: 1080, h: 1350 },
  { id: '4k', label: '4K UHD', sub: '3840×2160', w: 3840, h: 2160 },
];

export async function newProjectDialog(assetIds = []) {
  const body = h(`<div style="display:grid;gap:14px">
    <label class="field"><span>Nome</span><input type="text" id="npName" value="Projeto ${new Date().toLocaleDateString('pt-PT')}"></label>
    <div><span class="sec">Formato</span><div class="seg col" id="npFmt" style="margin-top:8px">${FORMATS.map((f, i) => `<button data-v="${f.id}" class="${i === 0 ? 'on' : ''}"><b>${f.label}</b><small>${f.sub} · ${f.w}×${f.h}</small></button>`).join('')}</div></div>
    <label class="field" id="npWsRow" hidden><span>Espaço de trabalho</span><select id="npWs"></select></label>
    <label class="field"><span>Fotogramas por segundo</span><select id="npFps"><option>24</option><option>25</option><option selected>30</option><option>50</option><option>60</option></select></label>
  </div>`);
  api('/api/workspaces').then(ws => { if (!ws.length) return; body.querySelector('#npWsRow').hidden = false; body.querySelector('#npWs').innerHTML = (store.me?.owner ? '<option value="">Nenhum (só eu)</option>' : '') + ws.filter(w => !w.myRole || ['admin', 'editor'].includes(w.myRole)).map(w => `<option value="${w.id}">${esc(w.name)}</option>`).join(''); }).catch(() => { });
  body.querySelector('#npFmt').onclick = e => { const b = e.target.closest('button'); if (!b) return; body.querySelectorAll('#npFmt button').forEach(x => x.classList.toggle('on', x === b)); };
  const r = await modal({ title: 'Novo projeto', body, actions: [{ label: 'Cancelar', value: null }, { label: 'Criar projeto', primary: true, onClick: m => {
    const f = FORMATS.find(x => x.id === m.querySelector('#npFmt .on').dataset.v);
    return { name: m.querySelector('#npName').value || 'Projeto', width: f.w, height: f.h, fps: Number(m.querySelector('#npFps').value), assetIds, workspaceId: m.querySelector('#npWs').value || undefined };
  } }] });
  if (!r) return null;
  const p = await api('/api/projects', { method: 'POST', body: r });
  await loadProjects();
  location.hash = `#/editor/${p.id}`;
  return p;
}

export async function mount(el) {
  el.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>Projetos</h1><p>Edita, recorta clips com IA, melhora a imagem e exporta, tudo no mesmo sítio.</p></div>
      <div class="row"><input type="search" id="pSearch" placeholder="Procurar projetos…" style="width:220px"><button class="btn primary" id="newP">+ Novo projeto</button></div></div>
    <div class="cards" id="projects"></div>
    <h2 class="sec" style="margin:30px 0 12px">Começar rapidamente</h2>
    <div class="cards" id="quick"></div>
  </div>`;
  const quick = [
    ['#/autoclip', 'Clips com IA', 'Transforma um vídeo longo em clips verticais com legendas.'],
    ['#/record', 'Gravar ecrã e câmara', 'Ecrã, webcam, microfone e áudio do sistema em pistas separadas.'],
    ['#/enhance', 'Melhorar um vídeo', 'Luz, cor, ruído, nitidez e upscale até 4K, automático.'],
    ['#/convert', 'Converter ou comprimir', 'Formatos, canais e dispositivos, em lote.'],
  ];
  $('#quick', el).innerHTML = quick.map(([href, t, d]) => `<a class="card" href="${href}" style="text-decoration:none;padding:16px;gap:6px"><b style="font-size:14px">${t}</b><span class="muted">${d}</span></a>`).join('');
  $('#newP', el).onclick = () => newProjectDialog();
  const render = () => {
    const q = $('#pSearch', el).value.toLowerCase();
    const list = store.projects.filter(p => !q || p.name.toLowerCase().includes(q));
    $('#projects', el).innerHTML = `<button class="new-card" id="newP2"><b>+</b><span>Novo projeto</span></button>` + list.map(p => `
      <div class="card" data-id="${p.id}">
        <div class="thumb" data-open style="aspect-ratio:${p.width > p.height ? '16/9' : '16/9'};${p.thumbAsset ? `background-image:url(/api/assets/${p.thumbAsset}/thumb)` : ''}">
          ${p.thumbAsset ? '' : '<span>Vazio</span>'}<span class="badge">${fmtT(p.duration)}</span><span class="badge l">${p.width}×${p.height}</span></div>
        <button class="menu-btn" data-menu aria-label="Opções">⋯</button>
        <div class="body"><span class="name" title="${esc(p.name)}">${esc(p.name)}</span><span class="meta">${STATUS_PILL(p.status)}${p.openComments ? `<span class="pill">${p.openComments} coment.</span>` : ''} ${p.clipCount} ${p.clipCount === 1 ? "clip" : "clips"} · editado ${ago(p.updatedAt)}</span></div>
      </div>`).join('');
    $('#newP2', el).onclick = () => newProjectDialog();
  };
  $('#pSearch', el).oninput = render;
  $('#projects', el).addEventListener('click', async e => {
    const card = e.target.closest('.card'); if (!card) return;
    const pid = card.dataset.id, p = store.projects.find(x => x.id === pid);
    if (e.target.closest('[data-menu]')) {
      const act = await modal({ title: p.name, body: '<p class="muted" style="margin:0">O que queres fazer com este projeto?</p>', actions: [{ label: 'Apagar', value: 'del', danger: true }, { label: 'Duplicar', value: 'dup' }, { label: 'Mudar nome', value: 'ren' }, { label: 'Abrir', value: 'open', primary: true }] });
      if (act === 'open') location.hash = `#/editor/${pid}`;
      if (act === 'dup') { await api(`/api/projects/${pid}/duplicate`, { method: 'POST' }); await loadProjects(); render(); toast('Projeto duplicado'); }
      if (act === 'ren') { const n = await promptDlg('Mudar nome', p.name); if (n) { const full = await api(`/api/projects/${pid}`); full.name = n; await api(`/api/projects/${pid}`, { method: 'PUT', body: full }); await loadProjects(); render(); } }
      if (act === 'del' && await confirmDlg('Apagar projeto?', `"${p.name}" e todas as suas versões serão apagados. Os ficheiros da biblioteca ficam.`, 'Apagar', true)) { await api(`/api/projects/${pid}`, { method: 'DELETE' }); await loadProjects(); render(); }
      return;
    }
    location.hash = `#/editor/${pid}`;
  });
  await loadProjects(); render();
}
