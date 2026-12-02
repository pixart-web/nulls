// Núcleo partilhado da interface: API, estado, tarefas, upload, modais, formatação
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

export async function api(url, opts = {}) {
  const body = opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body;
  const r = await fetch(url, { ...opts, headers: { 'content-type': 'application/json', ...(opts.headers || {}) }, body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erro ${r.status}`);
  return j;
}
export const fmtT = (s, ms) => {
  s = Math.max(0, s || 0); const m = Math.floor(s / 60), hh = Math.floor(m / 60);
  const sec = String(Math.floor(s % 60)).padStart(2, '0');
  const base = hh ? `${hh}:${String(m % 60).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  return ms ? `${base}.${String(Math.floor((s % 1) * 10))}` : base;
};
export const fmtTC = (s, fps = 30) => { const f = Math.floor((s % 1) * fps); return `${fmtT(s)}:${String(f).padStart(2, '0')}`; };
export const fmtB = b => !b ? '—' : b > 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : (b / 1e3).toFixed(0) + ' KB';
export const resLabel = h => !h ? '' : h >= 2160 ? '4K' : h >= 1440 ? '2K' : h >= 1080 ? '1080p' : h >= 720 ? '720p' : `${h}p`;
export const ago = t => { const d = (Date.now() - t) / 1000; return d < 60 ? 'agora' : d < 3600 ? `há ${Math.floor(d / 60)} min` : d < 86400 ? `há ${Math.floor(d / 3600)} h` : new Date(t).toLocaleDateString('pt-PT'); };
export const uid = () => Math.random().toString(16).slice(2, 14).padEnd(12, '0');
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, err ? 7000 : 3200);
}

// ---------- eventos ----------
const listeners = {};
export const on = (ev, fn) => { (listeners[ev] ||= new Set()).add(fn); return () => listeners[ev].delete(fn); };
export const emit = (ev, data) => listeners[ev]?.forEach(fn => { try { fn(data); } catch (e) { console.error(e); } });

// ---------- estado ----------
export const store = { assets: [], projects: [], jobs: [], status: null, brands: [] };
export async function loadAssets() { store.all = await api('/api/assets'); store.assets = store.all.filter(a => !a.system); emit('assets', store.assets); return store.assets; }
export async function loadProjects() { store.projects = await api('/api/projects'); emit('projects', store.projects); return store.projects; }
export async function loadBrands() { store.brands = await api('/api/brands'); emit('brands', store.brands); return store.brands; }
export const assetById = id => (store.all || store.assets).find(a => a.id === id);

// ---------- tarefas (polling) ----------
let pollT = null, lastStates = {};
export async function pollJobs() {
  clearTimeout(pollT);
  try {
    store.jobs = await api('/api/jobs');
    for (const j of store.jobs) {
      const prev = lastStates[j.id];
      if (prev && prev !== j.status && (j.status === 'done' || j.status === 'failed')) emit('job:finished', j);
      lastStates[j.id] = j.status;
    }
    emit('jobs', store.jobs);
  } catch { }
  const busy = store.jobs.some(j => j.status === 'running' || j.status === 'queued');
  pollT = setTimeout(pollJobs, busy ? 900 : 4000);
}
export function kickJobs() { pollJobs(); }
export function waitJob(id) {
  return new Promise((resolve, reject) => {
    const off = on('jobs', jobs => {
      const j = jobs.find(x => x.id === id); if (!j) return;
      if (j.status === 'done') { off(); resolve(j); }
      if (j.status === 'failed' || j.status === 'cancelled') { off(); reject(new Error(j.error || 'Cancelado')); }
    });
    kickJobs();
  });
}

// ---------- upload ----------
export async function uploadFiles(files, { source } = {}) {
  const out = [];
  const ui = $('#uploading');
  for (const file of files) {
    ui.hidden = false; $('#upTitle').textContent = file.name; $('#upSub').textContent = 'A importar…'; $('#upBar').style.width = '0%';
    try {
      // Na app desktop importa pelo caminho (sem copiar) quando possível
      const p = window.nulls?.pathFor?.(file);
      if (p) {
        const [a] = await api('/api/assets/import-paths', { method: 'POST', body: { paths: [p] } });
        if (a.error) throw new Error(a.error);
        out.push(a);
      } else {
        const a = await new Promise((resolve, reject) => {
          const x = new XMLHttpRequest();
          x.open('POST', '/api/assets');
          x.setRequestHeader('x-filename', encodeURIComponent(file.name));
          if (source) x.setRequestHeader('x-source', source);
          x.upload.onprogress = e => { if (e.lengthComputable) { const pr = e.loaded / e.total; $('#upBar').style.width = pr * 100 + '%'; if (pr >= 1) $('#upSub').textContent = 'A analisar…'; } };
          x.onload = () => { const j = JSON.parse(x.responseText || '{}'); x.status < 300 ? resolve(j) : reject(new Error(j.error || 'Falha no upload')); };
          x.onerror = () => reject(new Error('Falha de rede'));
          x.send(file);
        });
        out.push(a);
      }
      if (out[out.length - 1].duplicate) toast(`"${file.name}" já estava na biblioteca — reutilizado.`);
    } catch (e) { toast(`${file.name}: ${e.message}`, true); }
  }
  ui.hidden = true;
  await loadAssets();
  return out;
}

// ---------- modal ----------
export function modal({ title, body, actions = [], width }) {
  return new Promise(resolve => {
    const back = $('#modalBack'), m = $('#modal');
    m.style.width = width ? `min(${width}px, 100%)` : '';
    m.innerHTML = `<header><h2>${esc(title)}</h2><button class="x-btn" data-close aria-label="Fechar">×</button></header><div class="mbody"></div><footer></footer>`;
    const mb = $('.mbody', m);
    if (typeof body === 'string') mb.innerHTML = body; else if (body) mb.append(body);
    const foot = $('footer', m);
    const close = v => { back.hidden = true; document.removeEventListener('keydown', key); resolve(v); };
    for (const a of actions) {
      const b = h(`<button class="btn ${a.primary ? 'primary' : ''} ${a.danger ? 'danger' : ''}">${esc(a.label)}</button>`);
      b.onclick = async () => { if (a.onClick) { const r = await a.onClick(m); if (r === false) return; close(r ?? a.value); } else close(a.value); };
      foot.append(b);
    }
    $('[data-close]', m).onclick = () => close(null);
    back.onclick = e => { if (e.target === back) close(null); };
    const key = e => { if (e.key === 'Escape') close(null); if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && actions.find(a => a.primary)) { e.preventDefault(); foot.querySelector('.primary')?.click(); } };
    document.addEventListener('keydown', key);
    back.hidden = false;
    setTimeout(() => m.querySelector('input,select,textarea')?.focus(), 30);
  });
}
export const confirmDlg = (title, text, label = 'Confirmar', danger) => modal({ title, body: `<p style="margin:0;color:var(--muted)">${esc(text)}</p>`, actions: [{ label: 'Cancelar', value: false }, { label, value: true, primary: !danger, danger }] });
export const promptDlg = async (title, value = '', label = 'Guardar') => {
  const r = await modal({ title, body: `<input type="text" id="dlgInput" value="${esc(value)}">`, actions: [{ label: 'Cancelar', value: null }, { label, primary: true, onClick: m => m.querySelector('#dlgInput').value }] });
  return r;
};

// ---------- miniaturas ----------
export function waveSVG(peaks, w = 300, h = 60, color = 'currentColor') {
  if (!peaks?.length) return '';
  const n = Math.min(w, peaks.length), step = peaks.length / n;
  let d = '';
  for (let i = 0; i < n; i++) {
    let m = 0; for (let k = Math.floor(i * step); k < Math.floor((i + 1) * step); k++) m = Math.max(m, peaks[k] || 0);
    const y = (m / 255) * h / 2;
    d += `M${i * w / n} ${h / 2 - y}V${h / 2 + y}`;
  }
  return `<svg class="wave-thumb" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><path d="${d}" stroke="${color}" stroke-width="${Math.max(1, w / n * 0.7)}" fill="none"/></svg>`;
}
const waveCache = new Map();
export async function getWave(id) {
  if (waveCache.has(id)) return waveCache.get(id);
  const p = fetch(`/api/assets/${id}/wave`).then(r => r.ok ? r.json() : []).catch(() => []);
  waveCache.set(id, p); return p;
}
export const KIND_LABEL = { video: 'Vídeo', audio: 'Áudio', image: 'Imagem', subtitle: 'Legendas', font: 'Fonte', lut: 'LUT' };
