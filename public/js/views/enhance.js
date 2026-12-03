// Melhorar: análise automática + correção de luz/cor/ruído/nitidez + upscale até 4K (por ficheiro)
import { $, $$, api, esc, fmtT, fmtB, resLabel, toast, store, assetById, h, kickJobs } from '../core.js';

const LOOKS = { natural: 'Natural', broadcast: 'TV', cinema: 'Cinema', vivid: 'Vívido' };
let A = null, an = null, st = null, timer = null, seq = 0, split = 50;

export async function mount(el, [aid]) {
  const videos = store.assets.filter(a => a.kind === 'video' && a.status === 'ready');
  if (!aid || !assetById(aid)) {
    el.innerHTML = `<div class="page"><div class="page-head"><div><h1>Melhorar imagem e som</h1><p>Escolhe um vídeo. Analiso luz, cor, ruído, resolução e volume, e preparo uma versão com qualidade de televisão.</p></div><label class="btn primary" for="globalFile">Importar vídeo</label></div>
      <div class="cards">${videos.map(a => `<a class="card" href="#/enhance/${a.id}" style="text-decoration:none"><div class="thumb" style="background-image:url(/api/assets/${a.id}/thumb)"><span class="badge">${fmtT(a.info.duration)}</span><span class="badge l">${resLabel(a.info.height)}</span></div><div class="body"><span class="name">${esc(a.name)}</span></div></a>`).join('') || '<div class="empty-state" style="grid-column:1/-1"><h3>Sem vídeos</h3><p>Importa um vídeo para começar.</p></div>'}</div></div>`;
    return;
  }
  A = assetById(aid);
  $('#crumb').innerHTML = `<span>Melhorar</span><b>${esc(A.name)}</b>`;
  el.innerHTML = `<div class="enh">
    <div class="enh-main">
      <div class="clip-head"><div><h2>${esc(A.name)}</h2><div class="specs" id="specs"></div></div>
        <div class="seg small" id="viewMode"><button data-v="split" class="on">Antes / Depois</button><button data-v="side">Lado a lado</button></div></div>
      <div class="viewer" id="viewer"><div class="compare" id="compare" style="aspect-ratio:${A.info.displayWidth}/${A.info.height}">
        <img id="imgB" alt="Original"><div class="after-wrap" id="aw"><img id="imgA" alt="Melhorado"></div><div class="handle" id="hd"><span></span></div>
        <div class="vbadge l">Original</div><div class="vbadge r">Nulls</div>
        <div class="loading on" id="ld"><div class="spin"></div><span>A analisar o vídeo…</span></div></div></div>
      <div class="scrub"><span id="tl">0:00</span><input type="range" id="scrub" min="0" max="1000" value="400" aria-label="Fotograma"><span>${fmtT(A.info.duration)}</span></div>
      <div><h4 class="sec" style="margin-bottom:8px">Diagnóstico automático</h4><div class="chips" id="issues"><span class="chip"><span class="spin small"></span> a analisar…</span></div></div>
    </div>
    <aside class="enh-panel"><div class="panel-scroll" id="panel"></div><div class="panel-foot"><button class="btn primary lg block" id="go" disabled>Renderizar em qualidade final</button></div></aside>
  </div>`;
  const i = A.info;
  $('#specs', el).innerHTML = [`${i.displayWidth}×${i.height}`, `${i.fps} fps`, i.codec?.toUpperCase(), fmtT(i.duration), fmtB(i.size), i.audio ? `Áudio ${i.audio.channels}ch` : 'Sem áudio', i.interlaced ? 'Entrelaçado' : null].filter(Boolean).map(s => `<span>${esc(s)}</span>`).join('');
  bindCompare(el);
  $('#viewMode', el).onclick = e => { const b = e.target.closest('button'); if (!b) return; $$('#viewMode button', el).forEach(x => x.classList.toggle('on', x === b)); const side = b.dataset.v === 'side'; $('#aw', el).style.clipPath = side ? 'none' : `inset(0 0 0 ${split}%)`; $('#imgB', el).style.width = side ? '50%' : ''; $('#aw', el).style.left = side ? '50%' : '0'; $('#imgA', el).style.width = side ? '100%' : ''; $('#hd', el).style.display = side ? 'none' : ''; };
  $('#scrub', el).oninput = () => { $('#tl', el).textContent = fmtT(A.info.duration * $('#scrub', el).value / 1000); schedule(el); };
  try { an = await api(`/api/assets/${aid}/enhance/analyze`, { method: 'POST' }); }
  catch (e) { toast(e.message, true); return; }
  st = structuredClone(an.recommended);
  $('#issues', el).innerHTML = an.issues.length ? an.issues.map(x => `<span class="chip s${x.sev}"><i class="dot"></i>${esc(x.t)}</span>`).join('') : '<span class="chip ok"><i class="dot"></i>Sem problemas graves — vou polir luz, cor e nitidez</span>';
  renderPanel(el); $('#go', el).disabled = false;
  $('#go', el).onclick = async () => {
    if (st.codec === 'prores' && A.info.duration > 600 && !confirm('ProRes em clips longos gera ficheiros muito grandes. Continuar?')) return;
    const j = await api(`/api/assets/${aid}/enhance/render`, { method: 'POST', body: { settings: st } });
    kickJobs(); $('#jobsPanel').hidden = false; toast(`Render iniciado — ${j.width}×${j.height}`);
  };
  preview(el);
  return () => clearTimeout(timer);
}

function bindCompare(el) {
  const box = $('#compare', el); let drag = false;
  const set = x => { const r = box.getBoundingClientRect(); split = Math.max(0, Math.min(100, (x - r.left) / r.width * 100)); $('#aw', el).style.clipPath = `inset(0 0 0 ${split}%)`; $('#hd', el).style.left = split + '%'; };
  box.onpointerdown = e => { drag = true; box.setPointerCapture(e.pointerId); set(e.clientX); };
  box.onpointermove = e => drag && set(e.clientX);
  box.onpointerup = () => drag = false;
}
function schedule(el) { clearTimeout(timer); timer = setTimeout(() => preview(el), 350); }
async function preview(el) {
  if (!st) return; const my = ++seq;
  $('#ld', el).classList.add('on'); $('#ld span', el).textContent = 'A processar pré-visualização…';
  const t = A.info.duration * Number($('#scrub', el).value) / 1000;
  try {
    const p = await api(`/api/assets/${A.id}/enhance/preview`, { method: 'POST', body: { settings: st, t } });
    if (my !== seq) return;
    await Promise.all([[$('#imgB', el), p.before], [$('#imgA', el), p.after]].map(([img, src]) => new Promise(r => { const im = new Image(); im.onload = im.onerror = () => { img.src = src; r(); }; im.src = src; })));
  } catch (e) { if (my === seq) toast(e.message, true); }
  if (my === seq) $('#ld', el).classList.remove('on');
}

const SL = [
  ['exposure', 'Exposição', -1, 1, 0.01, 'pct'], ['contrast', 'Contraste', -0.5, 0.8, 0.01, 'pct'], ['gamma', 'Meios-tons', 0.6, 1.8, 0.01, 'dec'],
  ['black', 'Pretos', 0, 0.3, 0.005, 'pc'], ['white', 'Brancos', 0.6, 1, 0.005, 'pc'], ['saturation', 'Saturação', 0.5, 1.8, 0.01, 'pc'],
  ['vibrance', 'Vibração', -0.5, 0.8, 0.01, 'pct'], ['warmth', 'Temperatura', -1, 1, 0.01, 'pct', 'temp'], ['tint', 'Tonalidade', -1, 1, 0.01, 'pct', 'tint'],
];
const fmtV = (v, f) => f === 'pct' ? `${v > 0 ? '+' : ''}${Math.round(v * 100)}` : f === 'pc' ? `${Math.round(v * 100)}%` : f === 'dec' ? v.toFixed(2) : v.toFixed(1);
function renderPanel(el) {
  const i = A.info;
  const outH = st.target === 'source' || Number(st.target) <= i.height ? i.height : Number(st.target);
  const seg = (id, items, cur) => `<div class="seg ${id === 'look' ? 'accent' : ''}" data-seg="${id}">${items.map(([v, l]) => `<button data-v="${v}" class="${String(cur) === String(v) ? 'on' : ''}" ${id === 'target' && v !== 'source' && Number(v) <= i.height && String(cur) !== String(v) ? 'disabled' : ''}>${l}</button>`).join('')}</div>`;
  const slider = ([k, l, mn, mx, stp, f, g]) => `<div class="slider" ${g ? `data-grad="${g}"` : ''}><div class="lab"><span>${l}</span><span>${fmtV(st[k], f)}</span></div><input type="range" data-k="${k}" data-f="${f}" min="${mn}" max="${mx}" step="${stp}" value="${st[k]}" aria-label="${l}"></div>`;
  $('#panel', el).innerHTML = `
    <section><div class="row" style="justify-content:space-between"><span class="sec" style="margin:0">Estilo</span><button class="link" id="auto">↺ Auto</button></div><div style="margin-top:10px">${seg('look', Object.entries(LOOKS), st.look)}</div></section>
    <section><span class="sec">Resolução de saída</span>${seg('target', [['source', 'Original'], ['1080', 'Full HD'], ['1440', '2K'], ['2160', '4K']], st.target)}<p class="hint">${outH > i.height ? `${i.displayWidth}×${i.height} → ${Math.round(i.displayWidth / i.height * outH / 2) * 2}×${outH}` : `Mantém ${i.displayWidth}×${i.height}`}</p></section>
    <section><span class="sec">Luz e cor</span>${SL.map(slider).join('')}<label class="check"><input type="checkbox" id="wb" ${st.wbR || st.wbB ? 'checked' : ''}> Correção automática de brancos</label></section>
    <section><span class="sec">Limpeza e nitidez</span>${slider(['denoise', 'Redução de ruído', 0, 10, 0.1, 'n'])}${seg('denoiseMode', [['quality', 'Máxima qualidade'], ['fast', 'Rápido']], st.denoiseMode)}<div style="height:10px"></div>${slider(['sharpen', 'Nitidez', 0, 10, 0.1, 'n'])}
      <label class="check"><input type="checkbox" data-c="deband" ${st.deband ? 'checked' : ''}> Remover banding</label><label class="check"><input type="checkbox" data-c="stabilize" ${st.stabilize ? 'checked' : ''}> Estabilizar imagem tremida</label>${i.interlaced ? `<label class="check"><input type="checkbox" data-c="deinterlace" ${st.deinterlace ? 'checked' : ''}> Desentrelaçar</label>` : ''}</section>
    <section><span class="sec">Movimento</span>${seg('fps', [['source', 'Original'], ['50', '50 fps'], ['60', '60 fps']], st.fps)}<p class="hint">Interpolação para movimento mais fluido (render mais lento).</p></section>
    ${i.audio ? `<section><span class="sec">Áudio</span><label class="check"><input type="checkbox" id="as" ${st.audio.studio ? 'checked' : ''}> <b>Voz de estúdio</b> (IA: remove ruído, eco e sibilantes)</label><label class="check"><input type="checkbox" id="ae" ${st.audio.enhance ? 'checked' : ''} ${st.audio.studio ? 'disabled' : ''}> Limpar ruído e equilibrar voz (simples)</label>${seg('loud', [['-23', 'TV −23'], ['-16', 'Podcast'], ['-14', 'Redes']], st.audio.target)}</section>` : ''}
    <section><span class="sec">Exportar</span><div class="seg col" data-seg="codec">${[['h264', 'H.264 MP4', 'Universal'], ['hevc', 'HEVC 10-bit', 'Menor ficheiro'], ['prores', 'ProRes 422 HQ', 'Master para TV / edição']].map(([v, l, s]) => `<button data-v="${v}" class="${st.codec === v ? 'on' : ''}"><b>${l}</b><small>${s}</small></button>`).join('')}</div></section>`;
  const p = $('#panel', el);
  p.oninput = e => { const k = e.target.dataset.k; if (!k) return; st[k] = Number(e.target.value); e.target.parentElement.querySelector('.lab span:last-child').textContent = fmtV(st[k], e.target.dataset.f); schedule(el); };
  p.onchange = e => {
    const c = e.target.dataset.c; if (c) { st[c] = e.target.checked; schedule(el); }
    if (e.target.id === 'wb') { st.wbR = e.target.checked ? an.recommended.wbR : 0; st.wbB = e.target.checked ? an.recommended.wbB : 0; schedule(el); }
    if (e.target.id === 'ae') st.audio.enhance = e.target.checked;
    if (e.target.id === 'as') { st.audio.studio = e.target.checked; renderPanel(el); }
  };
  p.onclick = e => {
    if (e.target.id === 'auto') { st = structuredClone(an.recommended); renderPanel(el); schedule(el); return toast('Valores automáticos repostos'); }
    const b = e.target.closest('[data-seg] button'); if (!b || b.disabled) return;
    const k = b.closest('[data-seg]').dataset.seg;
    if (k === 'loud') st.audio.target = Number(b.dataset.v); else st[k] = b.dataset.v;
    renderPanel(el); schedule(el);
  };
}
void h;
