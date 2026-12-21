// Nulls - Video Editor — arranque da interface, navegação e painel de tarefas
import { $, $$, api, esc, fmtB, fmtT, resLabel, toast, on, store, pollJobs, kickJobs, loadAssets, loadProjects, uploadFiles } from './core.js';

if (navigator.userAgent.includes('Electron')) document.body.classList.add('desktop');

const VIEWS = {
  home: () => import('./views/home.js'),
  library: () => import('./views/library.js'),
  editor: () => import('./views/editor.js'),
  autoclip: () => import('./views/autoclip.js'),
  enhance: () => import('./views/enhance.js'),
  analysis: () => import('./views/analysis.js'),
  record: () => import('./views/record.js'),
  convert: () => import('./views/convert.js'),
  disc: () => import('./views/disc.js'),
  ai: () => import('./views/ai.js'),
  brands: () => import('./views/brands.js'),
  settings: () => import('./views/settings.js'),
};
let cleanup = null, currentView = null;

async function route() {
  const [, name = 'home', ...rest] = (location.hash.replace(/^#/, '') || '/').split('/');
  const v = VIEWS[name] ? name : 'home';
  for (const a of $$('#rail a')) a.classList.toggle('on', a.dataset.v === v);
  if (cleanup) { try { await cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  const el = $('#view'); el.innerHTML = ''; el.scrollTop = 0;
  $('#crumb').innerHTML = '';
  currentView = v;
  try {
    const mod = await VIEWS[v]();
    if (currentView !== v) return;
    cleanup = await mod.mount(el, rest.map(decodeURIComponent)) || null;
  } catch (e) {
    console.error(e);
    el.innerHTML = `<div class="page"><div class="empty-state"><h3>Erro ao abrir este módulo</h3><p>${esc(e.message)}</p></div></div>`;
  }
}
window.addEventListener('hashchange', route);
export const go = hash => { if (location.hash === hash) route(); else location.hash = hash; };
window.nullsGo = go;

// ---------- painel de tarefas ----------
const panel = $('#jobsPanel');
$('#jobsBtn').onclick = () => { panel.hidden = !panel.hidden; renderJobs(); };
$('#jobsClose').onclick = () => panel.hidden = true;
$('#jobsClear').onclick = async () => {
  for (const j of store.jobs.filter(j => ['failed', 'cancelled'].includes(j.status))) await api(`/api/jobs/${j.id}`, { method: 'DELETE' }).catch(() => { });
  kickJobs();
};
const TYPE_ICON = { storyvideo: 'Vídeo IA', imagegen: 'Imagem IA', describe: 'Descrever', disc: 'Disco', burn: 'Gravar disco', discimport: 'Importar disco', diarize: 'Intervenientes', export: 'Exportar', enhance: 'Melhorar', transcribe: 'Transcrever', autoclip: 'Clips IA', track: 'Seguimento', convert: 'Converter', join: 'Unir', proxy: 'Proxy', package: 'Pacote', tts: 'Locução', translate: 'Tradução', removebg: 'Fundo' };
function renderJobs() {
  const running = store.jobs.filter(j => j.status === 'running' || j.status === 'queued');
  $('#jobsSpin').hidden = !running.length;
  $('#jobsLabel').textContent = running.length ? `${running.length} em curso` : 'Tarefas';
  if (panel.hidden) return;
  $('#jobsList').innerHTML = store.jobs.length ? store.jobs.slice(0, 80).map(j => {
    const files = j.status === 'done' && j.output ? [j.output, ...(j.extras || [])] : [];
    const isDir = j.type === 'package' || (j.output && !/\.\w+$/.test(j.output));
    return `<li>
      <div class="jt"><i class="dot ${j.status}"></i><b title="${esc(j.label)}">${esc(j.label)}</b>
      ${j.status === 'running' || j.status === 'queued' ? `<button class="x-btn" data-cancel="${j.id}" title="Cancelar" aria-label="Cancelar">■</button>` : `<button class="x-btn" data-del="${j.id}" title="Remover" aria-label="Remover">×</button>`}</div>
      ${j.status === 'running' ? `<div class="prog"><i style="width:${(j.progress * 100).toFixed(1)}%"></i></div>` : ''}
      <div class="jm"><span class="pill">${TYPE_ICON[j.type] || j.type}</span>
        ${j.status === 'running' ? `${Math.round(j.progress * 100)}%` : j.status === 'queued' ? 'Em fila' : j.status === 'done' ? `Concluído${j.elapsed ? ' em ' + fmtT(j.elapsed) : ''}` : j.status === 'cancelled' ? 'Cancelado' : 'Falhou'}
        ${j.height ? `· ${resLabel(j.height)}` : ''} ${j.outputSize && !isDir ? `· ${fmtB(j.outputSize)}` : ''}
        ${files.map((f, i) => isDir ? `<button class="link" data-reveal="${j.id}">Abrir pasta</button>` : `<a class="dl" href="/api/jobs/${j.id}/download?f=${encodeURIComponent(f)}" download>${i === 0 ? 'Descarregar' : f.endsWith('.srt') ? 'SRT' : f.endsWith('.jpg') ? 'Capa' : 'Extra'}</a>`).join(' ')}
        ${j.type === 'export' && j.status === 'done' ? `<button class="link" data-play="${j.id}">Ver</button><button class="link" data-lib="${j.id}">Adicionar à biblioteca</button>` : ''}
      </div>
      ${j.error ? `<div class="err">${esc(j.error)}</div>` : ''}
      ${j.warnings?.length ? `<div class="err" style="color:var(--warn)">${esc(j.warnings.join(' · '))}</div>` : ''}
    </li>`;
  }).join('') : '<li class="muted">Ainda sem tarefas.</li>';
}
$('#jobsList').addEventListener('click', async e => {
  const c = e.target.closest('[data-cancel]'), d = e.target.closest('[data-del]'), r = e.target.closest('[data-reveal]'), pl = e.target.closest('[data-play]');
  if (c) { await api(`/api/jobs/${c.dataset.cancel}/cancel`, { method: 'POST' }); kickJobs(); }
  if (d) { await api(`/api/jobs/${d.dataset.del}`, { method: 'DELETE' }); kickJobs(); }
  if (r) { const res = await api(`/api/jobs/${r.dataset.reveal}/download`).catch(() => null); if (res?.folder) { if (window.nulls?.reveal) window.nulls.reveal(res.folder); else toast(`Pasta: ${res.folder}`); } }
  if (pl) { const j = store.jobs.find(x => x.id === pl.dataset.play); playOutput(j); }
  const lb = e.target.closest('[data-lib]'); if (lb) { await api(`/api/jobs/${lb.dataset.lib}/to-library`, { method: 'POST' }); await loadAssets(); toast('Adicionado à biblioteca'); }
});
function playOutput(j) {
  import('./core.js').then(({ modal }) => modal({ title: j.label, width: 900, body: `<video src="/files/outputs/${j.output}" controls autoplay style="width:100%;max-height:70vh;background:#000;border-radius:8px"></video>`, actions: [{ label: 'Fechar' }] }));
}
on('jobs', renderJobs);
on('job:finished', j => {
  if (j.status === 'done') toast(`Concluído: ${j.label}`);
  else toast(`Falhou: ${j.label} — ${j.error || ''}`, true);
  if (['transcribe', 'autoclip', 'track', 'tts', 'translate', 'removebg', 'proxy', 'diarize', 'imagegen', 'describe', 'storyvideo', 'discimport', 'objtrack', 'videogen'].includes(j.type)) loadAssets();
  if (j.type === 'multicam' && j.status === 'done') { loadProjects(); if (j.result.weak?.length) toast(`Sincronização incerta: ${j.result.weak.join(', ')} — confirma a ouvir`, true); go(`#/editor/${j.result.projectId}`); }
});

// ---------- importação global ----------
$('#globalFile').addEventListener('change', async e => { const files = [...e.target.files]; e.target.value = ''; const r = await uploadFiles(files); if (r.length) { toast(`${r.length} ficheiro(s) importado(s)`); if (currentView === 'home') go('#/library'); } });
let depth = 0;
const isFileDrag = e => [...(e.dataTransfer?.types || [])].includes('Files');
window.addEventListener('dragenter', e => { if (!isFileDrag(e)) return; e.preventDefault(); depth++; if (!document.body.classList.contains('drop-local')) $('#dropveil').hidden = false; });
window.addEventListener('dragleave', e => { if (!isFileDrag(e)) return; if (--depth <= 0) { depth = 0; $('#dropveil').hidden = true; } });
window.addEventListener('dragover', e => { if (isFileDrag(e)) e.preventDefault(); });
window.addEventListener('drop', async e => {
  if (!isFileDrag(e)) return;
  e.preventDefault(); depth = 0; $('#dropveil').hidden = true;
  if (e.defaultPrevented && e._handled) return;
  if (document.body.classList.contains('drop-local')) return; // a vista trata (ex.: editor)
  const r = await uploadFiles([...e.dataTransfer.files]);
  if (r.length) toast(`${r.length} ficheiro(s) importado(s) para a biblioteca`);
});

// ---------- arranque ----------
const me = await fetch('/api/me').then(r => r.ok ? r.json() : null).catch(() => null);
if (!me) { location.href = '/login.html'; throw new Error('sessão'); }
store.me = me.user;
if (me.remote) {
  const pill = document.createElement('div'); pill.className = 'userpill';
  pill.innerHTML = `<span>${esc(me.user.name)} · ${esc(me.user.roleLabel)}</span><button class="btn sm ghost" id="logout">Sair</button>`;
  $('#jobsBtn').before(pill);
  $('#logout').onclick = async () => { await api('/api/logout', { method: 'POST' }); location.href = '/login.html'; };
  if (me.user.role !== 'admin') $('#rail a[data-v=settings]').hidden = true;
  if (['viewer', 'reviewer'].includes(me.user.role)) for (const v of ['record', 'convert', 'brands', 'enhance', 'autoclip', 'ai', 'disc']) $(`#rail a[data-v=${v}]`).hidden = true;
}
const [status] = await Promise.all([api('/api/status').catch(() => null), loadAssets(), loadProjects()]);
store.status = status;
pollJobs();
route();
if (status?.notice?.kind === 'recovered') toast(`O ficheiro de estado estava danificado e foi recuperado da cópia de segurança ${status.notice.from}.`, true);
if (status?.notice?.kind === 'corrupted') toast('O ficheiro de estado estava danificado e não havia cópias de segurança. Guardei uma cópia do ficheiro danificado na pasta de dados.', true);
// aviso discreto de nova versão (verifica no máximo a cada 6 horas)
if (!me.remote) api('/api/update').then(u => { if (u?.available) { const b = $('#rail a[data-v=settings]'); if (b) { b.classList.add('has-update'); b.title = `Nova versão ${u.latest} disponível`; } } }).catch(() => { });
