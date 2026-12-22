// Editor multipista do Nulls
import { $, $$, api, esc, fmtT, fmtTC, toast, store, loadAssets, loadProjects, loadBrands, assetById, on, modal, confirmDlg, promptDlg, h, waveSVG, getWave, uid, clamp, kickJobs, waitJob, uploadFiles, KIND_LABEL } from '../core.js';
import { cameraPath } from '../shared/camera.js';
import { newProjectDialog, STATUS_LABEL } from './home.js';
import { rebuildProgram, addCut, autoCuts } from '../shared/multicam.js';
import { hasCrop, cropToBox, placeSource, halfCrop, cropSize } from '../shared/crop.js';
import { cropTool } from './crop-tool.js';
import { placeImages, cornerTransform, LOGO_SCALE } from '../shared/images.js';
import { TRANSITIONS, TR_GROUPS, trOf, trStyle, needsTail, randomTransition } from '../shared/transitions.js';
import { ANIM_IN, ANIM_OUT, ANIM_LOOP, animAt, hasAnim } from '../shared/animations.js';
import { SCENES, SCENE_GROUPS, SCENE_STYLES, sceneDef, buildSceneHtml, wrapCustomHtml } from '../shared/scenes.js';
import { planAutoEdit, applyCuts, fillerRanges, GRADES, REASONS } from '../shared/autoedit.js';
import { EFFECTS, FX_GROUPS, effectDef, fxLabel, fxStyle, newFxClip } from '../shared/effects.js';
import { kfValue, setKf, removeKf, kfIndexAt, kfTimes, hasKf, splitKeyframes, KF_CLIP, KF_FX, kfSpec } from '../shared/keyframes.js';
import { openCurves } from './curves.js';
import { applyActions, projectSummary } from '../shared/assistant.js';
import { particleLayers, drawParticles } from '../shared/particles.js';
import { clipGeometry, followPoints, pointAt, samplePathAt, faceTracks, motionTemplates, drawScope, retimeToBeats } from './editor-extras.js';

// ---------- utilitários do modelo ----------
const len = c => (c.out - c.in) / (c.speed || 1);
const end = c => c.start + len(c);
const timed = t => t.kind === 'text' || t.kind === 'fx'; // clips com início + duração (sem ficheiro)
const tEnd = (t, c) => timed(t) ? c.start + c.dur : end(c);
const r3 = v => Math.round(v * 1000) / 1000;
// barra de ícones do painel esquerdo
const RAIL = {
  media: ['Média', '<path d="M4 5h16v14H4z"/><path d="m10 9 5 3-5 3z"/>'],
  text: ['Texto', '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'],
  gfx: ['Gráficos', '<rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M6 10h8M6 7h12"/>'],
  sfx: ['Sons', '<path d="M9 18V6l10-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/>'],
  trans: ['Transições', '<rect x="3" y="5" width="8" height="14" rx="1.5"/><rect x="13" y="5" width="8" height="14" rx="1.5"/><path d="m9 12 6 0"/>'],
  anim: ['Animação', '<circle cx="8" cy="12" r="4"/><path d="M14 8h4M14 12h6M14 16h4"/>'],
  fx: ['Efeitos', '<path d="m12 3 1.8 4.6L18 9l-4.2 1.4L12 15l-1.8-4.6L6 9l4.2-1.4z"/><path d="m18 15 .8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z"/>'],
  scenes: ['Cenas', '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M7 9l3 2-3 2M12 13h4"/>'],
  captions: ['Legendas', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 13h4M13 13h4M7 16h10"/>'],
  script: ['Transcrição', '<path d="M6 3h9l4 4v14H6z"/><path d="M9 10h7M9 14h7M9 18h4"/>'],
  assist: ['Assistente', '<path d="M12 3a7 7 0 0 1 7 7c0 3.9-3.1 7-7 7H8l-4 3v-5.3A7 7 0 0 1 12 3z"/><path d="M9 10h.01M12 10h.01M15 10h.01"/>'],
  mcam: ['Multicâmara', '<rect x="2" y="6" width="9" height="7" rx="1"/><rect x="13" y="6" width="9" height="7" rx="1"/><path d="M6 17h12"/>'],
};
const railHTML = () => Object.entries(RAIL).filter(([k]) => k !== 'mcam' || P.multicam)
  .map(([k, [l, svg]]) => `<button data-t="${k}" class="${k === leftTab ? 'on' : ''}" aria-pressed="${k === leftTab}" title="${l}"><svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg><span>${l}</span></button>`).join('');
const ICON = {
  image: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>',
  crop: '<svg viewBox="0 0 24 24"><path d="M6 2v16h16M2 6h16v16"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeoff: '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/></svg>',
  vol: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  unlock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/></svg>',
  music: '<svg viewBox="0 0 24 24"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
  redo: '<svg viewBox="0 0 24 24"><path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/></svg>',
  split: '<svg viewBox="0 0 24 24"><path d="M12 3v18M5 8l-3 4 3 4M19 8l3 4-3 4"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  ripple: '<svg viewBox="0 0 24 24"><path d="M3 12h7M14 12h7M10 8l-3 4 3 4M14 8l3 4-3 4"/></svg>',
  magnet: '<svg viewBox="0 0 24 24"><path d="M6 3v8a6 6 0 0 0 12 0V3h-4v8a2 2 0 0 1-4 0V3zM6 7h4M14 7h4"/></svg>',
  marker: '<svg viewBox="0 0 24 24"><path d="M6 3h12v13l-6 5-6-5z"/></svg>',
  dup: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h11"/></svg>',
  group: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/><path d="M11 7h4a2 2 0 0 1 2 2v4"/></svg>',
  fit: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  safe: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><rect x="7" y="8" width="10" height="8" rx="1" stroke-dasharray="2 2"/></svg>',
};
const TEXT_PRESETS = [
  { name: 'Título grande', sub: 'Centro, negrito com contorno', text: 'O TEU TÍTULO', style: { size: 120, weight: 'black', stroke: 6, uppercase: true }, pos: { x: 0.5, y: 0.5 }, anim: 'pop', dur: 3 },
  { name: 'Subtítulo', sub: 'Texto limpo e médio', text: 'Subtítulo', style: { size: 64, weight: 'bold' }, pos: { x: 0.5, y: 0.62 }, anim: 'fade', dur: 3 },
  { name: 'Oráculo (lower third)', sub: 'Nome e função, em caixa', text: 'Nome Apelido\nFunção', style: { size: 46, weight: 'bold', box: true, boxColor: '#000000C0' }, pos: { x: 0.24, y: 0.82 }, anim: 'slide', dur: 4 },
  { name: 'Gancho (topo)', sub: 'Para clips verticais', text: 'Sabias que…?', style: { size: 74, weight: 'black', stroke: 5 }, pos: { x: 0.5, y: 0.16 }, anim: 'pop', dur: 3 },
  { name: 'Chamada à ação', sub: 'Segue / subscreve', text: 'Segue para mais 👉', style: { size: 64, weight: 'bold', box: true, boxColor: '#F5B83DE6', color: '#1A1306' }, pos: { x: 0.5, y: 0.8 }, anim: 'pop', dur: 3 },
  { name: 'Citação', sub: 'Itálico elegante', text: '“Uma frase que fica.”', style: { size: 70, weight: 'medium', font: 'Georgia-Italic' }, pos: { x: 0.5, y: 0.5 }, anim: 'fade', dur: 4 },
];
const trOptions = cur => `<option value="none">Corte seco</option>${TR_GROUPS.map(([g, gl]) => `<optgroup label="${gl}">${TRANSITIONS.filter(x => x.group === g).map(x => `<option value="${x.id}" ${cur === x.id ? 'selected' : ''}>${x.label}</option>`).join('')}</optgroup>`).join('')}`;
const animOptions = (list, cur) => `<option value="">Nenhuma</option>${list.map(x => `<option value="${x.id}" ${cur === x.id ? 'selected' : ''}>${x.label}</option>`).join('')}`;
// estilo de transição (trStyle) num elemento: opacidade, deslocação/escala, recorte, máscara e filtro
function styleTr(elm, S, unitX = '%', kx = 100, ky = 100) {
  elm.style.opacity = S.o;
  elm.style.transform = `translate(${S.tx * kx}${unitX}, ${S.ty * ky}${unitX}) scale(${S.s * S.sx}, ${S.s * S.sy})`;
  elm.style.clipPath = S.clip || ''; elm.style.webkitMaskImage = elm.style.maskImage = S.mask || ''; elm.style.filter = S.filter || '';
}
let lastTr = 'dissolve';
// miniaturas animadas dos painéis Transições e Animação (só mexem com o rato por cima)
function hoverLoop(b, paint, rest) {
  paint(b, rest);
  b.onmouseenter = () => { const t0 = performance.now(); const step = now => { if (!b.matches(':hover') || !b.isConnected) return paint(b, rest); paint(b, ((now - t0) % 1700) / 1700); requestAnimationFrame(step); }; requestAnimationFrame(step); };
}
function paintTr(b, k) {
  const id = b.dataset.tr, p = Math.min(1, k * 1.25), A = $('.a', b), B = $('.b', b);
  if (id === 'none') { A.style.opacity = p < 0.5 ? 1 : 0; B.style.opacity = p < 0.5 ? 0 : 1; return; }
  styleTr(B, trStyle(id, p, 'in')); styleTr(A, TRANSITIONS.find(x => x.id === id)?.both ? trStyle(id, p, 'out') : trStyle('', 0, 'out'));
}
function paintAn(b, k) {
  const i = $('i', b), w = b.querySelector('.an-prev').clientWidth || 60, hh = b.querySelector('.an-prev').clientHeight || 34, kind = b.dataset.an, id = b.dataset.v;
  const L = 2.4, lt = kind === 'out' ? L - 1.3 + k * 1.3 : kind === 'loop' ? k * 3.4 : k * 1.3;
  const A = id ? animAt(kind === 'in' ? { in: id, inDur: 1 } : kind === 'out' ? { out: id, outDur: 1 } : { loop: id }, Math.min(L, lt), L) : { dx: 0, dy: 0, s: 1, r: 0, o: 1 };
  i.style.opacity = A.o; i.style.transform = `translate(${A.dx * w}px, ${A.dy * hh}px) scale(${A.s}) rotate(${A.r}deg)`;
}
const selVideo = () => [...sel].map(id => findClip(id)).filter(r => r.c && r.t?.kind === 'video');
function setAnim(c, k, v) { c.anim = { ...(c.anim || {}), [k]: v || undefined }; if (!hasAnim(c.anim)) c.anim = null; }

// ---------- efeitos: aproximação no visor e nas miniaturas (a exportação usa os filtros FFmpeg de effects.js) ----------
let fxCompare = false, fxQuery = '', fxGroup = 'all';
const fxFav = new Set(JSON.parse(localStorage.getItem('nulls.fxFav') || '[]'));
const NOISE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;
const fxSvgIds = new Map();
function svgFilterUrl(spec, k) { // filtros SVG para o que o CSS não faz (separar cores, brilho difuso, contornos, posterizar, píxeis)
  const R = v => Math.round(v * 100) / 100, sc = Math.max(0.05, k);
  let body = '';
  if (spec.type === 'rgb') { const dx = R(spec.dx * sc), dy = R(spec.dy * sc); if (Math.abs(dx) + Math.abs(dy) < 0.2) return '';
    body = `<feColorMatrix in="SourceGraphic" values="1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" result="r"/><feOffset in="r" dx="${-dx}" dy="${-dy}" result="ro"/><feColorMatrix in="SourceGraphic" values="0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0" result="g"/><feColorMatrix in="SourceGraphic" values="0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0" result="b"/><feOffset in="b" dx="${dx}" dy="${dy}" result="bo"/><feBlend in="ro" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="bo" mode="screen"/>`; }
  else if (spec.type === 'glow') { const b = R(spec.blur * sc), q = R(spec.k); if (q < 0.01) return '';
    body = `<feGaussianBlur in="SourceGraphic" stdDeviation="${b}" result="bl"/><feColorMatrix in="bl" values="${q} 0 0 0 0 0 ${q} 0 0 0 0 0 ${q} 0 0 0 0 0 1 0" result="bk"/><feBlend in="SourceGraphic" in2="bk" mode="${spec.mode}"/>`; }
  else if (spec.type === 'edges') { const q = R(spec.k); if (q < 0.01) return '';
    body = `<feConvolveMatrix in="SourceGraphic" order="3" kernelMatrix="-1 -1 -1 -1 8 -1 -1 -1 -1" preserveAlpha="true" result="e"/>${spec.invert ? '<feComponentTransfer in="e" result="e"><feFuncR type="table" tableValues="1 0"/><feFuncG type="table" tableValues="1 0"/><feFuncB type="table" tableValues="1 0"/></feComponentTransfer>' : ''}<feComposite in="e" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${q}" k3="${R(1 - q)}" k4="0"/>`; }
  else if (spec.type === 'poster') { const q = R(spec.k), n = Math.max(2, spec.n), tv = Array.from({ length: n }, (_, i) => R(i / (n - 1))).join(' '); if (q < 0.01) return '';
    body = `<feComponentTransfer in="SourceGraphic" result="p"><feFuncR type="discrete" tableValues="${tv}"/><feFuncG type="discrete" tableValues="${tv}"/><feFuncB type="discrete" tableValues="${tv}"/></feComponentTransfer><feComposite in="p" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${q}" k3="${R(1 - q)}" k4="0"/>`; }
  else if (spec.type === 'pixel') { const z = Math.max(2, Math.round(spec.size * sc * 2)); if (spec.size < 1.5) return '';
    body = `<feFlood x="${z / 2}" y="${z / 2}" height="1" width="1"/><feComposite width="${z}" height="${z}"/><feTile result="a"/><feComposite in="SourceGraphic" in2="a" operator="in"/><feMorphology operator="dilate" radius="${z / 2}"/>`; }
  if (!body) return '';
  let id = fxSvgIds.get(body);
  if (!id) {
    let defs = document.getElementById('fxDefs');
    if (!defs) { defs = h('<svg id="fxDefs" width="0" height="0" style="position:absolute" aria-hidden="true"><defs></defs></svg>'); document.body.append(defs); }
    if (fxSvgIds.size > 400) { fxSvgIds.clear(); defs.querySelector('defs').innerHTML = ''; }
    id = `fxf${fxSvgIds.size + 1}`; fxSvgIds.set(body, id);
    defs.querySelector('defs').insertAdjacentHTML('beforeend', `<filter id="${id}" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB">${body}</filter>`);
  }
  return `url(#${id})`;
}
function fxCombine(list, k) {
  const out = { filter: [], shift: { x: 0, y: 0 }, layers: [] };
  for (const S of list) {
    if (!S) continue;
    if (S.filter) out.filter.push(S.filter);
    if (S.svg) { const u = svgFilterUrl(S.svg, k); if (u) out.filter.push(u); }
    if (S.shift) { out.shift.x += S.shift.x || 0; out.shift.y += S.shift.y || 0; }
    for (const l of S.layers || []) if ((l.o ?? 1) > 0.005) out.layers.push(l);
  }
  out.filter = out.filter.join(' ');
  return out;
}
function fxLayerCSS(l, k) {
  const o = `opacity:${Math.min(1, l.o ?? 1)};`;
  switch (l.type) {
    case 'vignette': return o + 'background:radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,.88) 100%)';
    case 'grain': return `opacity:${Math.min(1, l.o * 0.6)};background-image:${NOISE};background-size:${Math.max(60, 180 * k * 2)}px;background-position:${Math.round(Math.random() * 180)}px ${Math.round(Math.random() * 180)}px;mix-blend-mode:overlay`;
    case 'lines': return o + `background:repeating-linear-gradient(0deg, rgba(0,0,0,.55) 0 ${Math.max(1, k * 1.4)}px, transparent ${Math.max(1, k * 1.4)}px ${Math.max(3, k * 5.6)}px)`;
    case 'bars': return o + `background:linear-gradient(#000 0 0) top/100% ${l.h * 100}% no-repeat, linear-gradient(#000 0 0) bottom/100% ${l.h * 100}% no-repeat`;
    case 'leak': return o + `mix-blend-mode:screen;background:radial-gradient(circle at ${50 + 45 * Math.cos((l.a || 0) * Math.PI / 180)}% ${50 + 40 * Math.sin((l.a || 0) * Math.PI / 180)}%, rgba(255,122,0,.95), rgba(255,45,111,.55) 35%, transparent 70%)`;
    case 'fog': return o + `mix-blend-mode:screen;background:radial-gradient(ellipse 60% 40% at ${30 + 10 * Math.sin((l.a || 0) * 0.4)}% 40%, rgba(255,255,255,.7), transparent 70%), radial-gradient(ellipse 50% 35% at ${70 - 10 * Math.cos((l.a || 0) * 0.3)}% 65%, rgba(255,255,255,.6), transparent 70%)`;
    case 'flash': return o + 'background:#fff';
    case 'flare': { const w = 1280 * k; return o + 'mix-blend-mode:screen;background:' + l.spots.map(p => `radial-gradient(circle ${Math.max(2, p.r * w).toFixed(0)}px at ${(p.x * 100).toFixed(1)}% ${(p.y * 100).toFixed(1)}%, rgba(${p.col.join(',')},${p.a}), transparent)`).join(','); }
    case 'particles': return o + 'mix-blend-mode:screen';
    default: return 'display:none';
  }
}
const partCache = new Map();
function paintFxLayers(host, layers, k) {
  let box = host.querySelector(':scope > .fxl');
  if (!layers.length) { box?.remove(); return; }
  if (!box) { box = h('<div class="fxl" aria-hidden="true"></div>'); host.append(box); }
  box.innerHTML = layers.map((l, i) => l.type === 'particles' ? `<canvas data-pl="${i}" style="${fxLayerCSS(l, k)}"></canvas>` : `<i style="${fxLayerCSS(l, k)}"></i>`).join('');
  for (const cv of box.querySelectorAll('canvas[data-pl]')) {
    const l = layers[Number(cv.dataset.pl)], W = Math.max(2, Math.round(host.clientWidth)), H = Math.max(2, Math.round(host.clientHeight));
    cv.width = W; cv.height = H; cv.style.width = '100%'; cv.style.height = '100%';
    const key = `${l.kind}|${l.p.density}|${l.p.size}|${l.p.speed}|${W}`;
    let L = partCache.get(key); if (!L) { L = particleLayers(l.kind, l.p, W); partCache.set(key, L); if (partCache.size > 12) partCache.delete(partCache.keys().next().value); }
    drawParticles(cv.getContext('2d'), L, l.t, W, H, 1);
  }
}
// efeitos ativos no instante t (pistas «Efeitos» visíveis)
function fxActiveAt(t) {
  if (fxCompare) return [];
  const out = [];
  for (const tr of P.tracks) if (tr.kind === 'fx' && !tr.hidden) for (const c of tr.clips) if (t >= c.start && t < c.start + c.dur) out.push(fxStyle(c, t - c.start, { W: P.width, H: P.height }));
  return out;
}
function paintFx(b, k) { // miniatura animada da galeria
  const d = effectDef(b.dataset.fx); if (!d) return;
  const prev = $('.fx-prev', b), w = prev.clientWidth || 110;
  const c = { fx: d.id, amount: 1, params: Object.fromEntries(d.params.map(p => [p.k, p.def])) };
  const S = fxCombine([fxStyle(c, k * 2.4, { W: P.width, H: P.height })], w / 1280 * 2.5);
  $('.fx-img', prev).style.filter = S.filter;
  $('.fx-img', prev).style.transform = `translate(${S.shift.x * w * 3}px, ${S.shift.y * w * 3}px) scale(1.04)`;
  paintFxLayers(prev, S.layers, w / 1280 * 2.5);
}
function fxThumb() { // imagem de amostra para a galeria: o clip selecionado, o primeiro do projeto ou da biblioteca
  const v = selVideo()[0]?.c || P.tracks.filter(t => t.kind === 'video').flatMap(t => t.clips).find(c => assetById(c.assetId)?.thumb);
  const a = (v && assetById(v.assetId)) || store.assets.find(x => ['video', 'image'].includes(x.kind) && x.thumb && x.status === 'ready');
  return a?.thumb ? `url(/api/assets/${a.id}/thumb)` : 'linear-gradient(160deg,#f6b26b 0%,#e06666 35%,#3d5a80 70%,#1b2838 100%)';
}
function freeFxTrack(s, e) {
  let tr = P.tracks.find(x => x.kind === 'fx' && !x.locked && !x.clips.some(c => c.start < e - 0.001 && c.start + c.dur > s + 0.001));
  if (!tr) {
    tr = { id: uid(), kind: 'fx', name: `Efeitos${P.tracks.some(x => x.kind === 'fx') ? ' ' + (P.tracks.filter(x => x.kind === 'fx').length + 1) : ''}`, clips: [] };
    const i = P.tracks.findIndex(x => x.kind === 'text'); P.tracks.splice(i < 0 ? P.tracks.length : i, 0, tr);
  }
  return tr;
}
// aplica um efeito: cobre os clips selecionados, ou do ponto t até ao fim do vídeo
function addEffect(id, t0, trackId) {
  const vs = selVideo(); let s = Math.max(0, t0), d;
  if (vs.length && trackId == null) { s = Math.min(...vs.map(r => r.c.start)); d = Math.max(...vs.map(r => end(r.c))) - s; }
  else { const D = duration(); d = D > s + 0.5 ? D - s : 5; }
  let made = null;
  mutate(() => {
    let tr = trackId && P.tracks.find(x => x.id === trackId && x.kind === 'fx' && !x.locked && !x.clips.some(c => c.start < s + d - 0.001 && c.start + c.dur > s + 0.001));
    if (!tr) tr = freeFxTrack(s, s + d);
    made = newFxClip(id, r3(s), r3(d), uid()); tr.clips.push(made); sel = new Set([made.id]);
  });
  toast(`Efeito «${fxLabel(id)}» aplicado${vs.length && trackId == null ? ' ao clip selecionado' : ''}`);
}
const PANZOOM = { zin: ['Aproximar', [1, 1.18], null], zout: ['Afastar', [1.18, 1], null], pl: ['Panorâmica ←', [1.2, 1.2], ['x', 0.08, -0.08]], pr: ['Panorâmica →', [1.2, 1.2], ['x', -0.08, 0.08]], pu: ['Panorâmica ↑', [1.2, 1.2], ['y', 0.08, -0.08]], pd: ['Panorâmica ↓', [1.2, 1.2], ['y', -0.08, 0.08]] };
function panZoom(c, k) {
  const [, [s0, s1], mv] = PANZOOM[k], L = r3(len(c));
  c.keyframes = { scale: [{ t: 0, v: s0 }, { t: L, v: s1 }] };
  if (mv) c.keyframes[mv[0]] = [{ t: 0, v: mv[1] }, { t: L, v: mv[2] }];
}
const CAPTION_STYLES = { bold: 'NEGRITO', clean: 'Limpo', box: 'Caixa', karaoke: 'KARAOKE', minimal: 'Mínimo' };
const CAP_CSS = {
  bold: { weight: 900, color: '#fff', hi: '#FFD23F', stroke: 6, up: true },
  clean: { weight: 700, color: '#fff', hi: '#7FDBFF', stroke: 0, up: false },
  box: { weight: 700, color: '#fff', hi: '#FFD23F', box: true, up: false },
  karaoke: { weight: 900, color: 'rgba(255,255,255,.7)', hi: '#4CFF7A', stroke: 5, up: true },
  minimal: { weight: 500, color: '#fff', hi: '#fff', stroke: 0, up: false },
};
const FILLERS = new Set(['hum', 'hmm', 'humm', 'hã', 'ãh', 'ahn', 'éh', 'eh', 'ah', 'uh', 'uhm', 'erm', 'euh']); // só para destacar; o corte usa fillerRanges

let P = null, sel = new Set(), playhead = 0, playing = false, zoom = 60, undo = [], redo = [], ripple = true, snap = true, showSafe = false;
let el = null, saveT = null, saving = null, editRev = 0, savedRev = 0, rafId = null, playStart = 0, playFrom = 0, dirty = false, leftTab = 'media', clipboard = null;
const transcripts = new Map(), tracks = new Map();
const media = new Map(); // clip.id → elemento <video>/<img>/<audio>
let scopeMode = null, scopeT = null, pv = { on: false, url: null, key: null, stale: true, job: null, rev: 0, reqRev: 0 }, objTrackCache = new Map();
const ANIMS = [['fade', 'Animação: aparecer'], ['pop', 'Animação: saltar'], ['slide', 'Animação: subir'], ['slideL', 'Animação: entrar da esquerda'], ['slideR', 'Animação: entrar da direita'], ['drop', 'Animação: cair de cima'], ['roll', 'Animação: créditos (a subir)'], ['none', 'Sem animação']];

export async function mount(root, [pid]) {
  if (!pid) return mountPicker(root);
  try { P = await api(`/api/projects/${pid}`); } catch { root.innerHTML = '<div class="page"><div class="empty-state"><h3>Projeto não encontrado</h3><p><a class="link" href="#/">Voltar aos projetos</a></p></div></div>'; return; }
  sel = new Set(); playhead = 0; playing = false; undo = []; redo = []; media.clear(); dirty = false; editRev = 0; savedRev = 0; pv = { on: false, url: null, key: null, stale: true, job: null, rev: 0, reqRev: 0 }; scopeMode = null;
  el = root;
  zoom = clamp(900 / Math.max(10, duration()), 8, 200);
  document.body.classList.add('drop-local');
  $('#crumb').innerHTML = `<span>Editor</span><b>${esc(P.name)}</b>`;
  root.innerHTML = layout();
  bindTop(); bindTimeline(); bindKeys(); bindLeft();
  await Promise.all([loadBrands().catch(() => { }), preloadTranscripts(), preloadTracks()]);
  renderAll();
  const offA = on('assets', () => { renderLeft(); renderTimeline(); });
  const offJ = on('job:finished', async j => {
    if (['transcribe', 'track', 'diarize'].includes(j.type)) { await preloadTranscripts(true); await preloadTracks(true); renderAll(); }
    if (j.type === 'objtrack') { await loadAssets(); renderAll(); if (j.status === 'done') toast(j.result?.lost ? `Objeto seguido até ${fmtT(j.result.until, 1)} (perdeu-o depois)` : 'Objeto seguido — escolhe "Desfocar" ou prende-lhe um texto'); else if (j.status === 'failed') toast(j.error, true); }
    if (j.type === 'previewrender' && j.id === pv.job) { pv.job = null; if (j.status === 'done') { pv.url = j.result.url; pv.key = j.result.key; pv.stale = pv.rev !== pv.reqRev; $('#smoothBtn', el)?.classList.remove('busy'); if (!pv.stale) toast('Reprodução fluida pronta'); } else if (j.status === 'failed') toast(j.error, true); }
  });
  window.addEventListener('resize', fitStage);
  const beforeUnload = e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', beforeUnload);
  return async () => {
    stop(); offA(); offJ(); window.removeEventListener('resize', fitStage); window.removeEventListener('beforeunload', beforeUnload);
    document.removeEventListener('keydown', onKey); document.body.classList.remove('drop-local');
    if (dirty) await saveNow().catch(() => { });
    for (const m of media.values()) { m.pause?.(); m.remove(); } media.clear();
  };
}

async function mountPicker(root) {
  await loadProjects();
  root.innerHTML = `<div class="page"><div class="page-head"><div><h1>Editor</h1><p>Escolhe um projeto para editar, ou cria um novo.</p></div><button class="btn primary" id="np">+ Novo projeto</button></div>
    <div class="cards">${store.projects.map(p => `<a class="card" href="#/editor/${p.id}" style="text-decoration:none"><div class="thumb" style="${p.thumbAsset ? `background-image:url(/api/assets/${p.thumbAsset}/thumb)` : ''}"><span class="badge">${fmtT(p.duration)}</span></div><div class="body"><span class="name">${esc(p.name)}</span><span class="meta">${p.width}×${p.height}</span></div></a>`).join('') || '<div class="empty-state" style="grid-column:1/-1"><h3>Sem projetos</h3><p>Cria um projeto e arrasta clips da biblioteca para a linha de tempo.</p></div>'}</div></div>`;
  $('#np', root).onclick = () => newProjectDialog();
}

const duration = () => Math.max(0, ...P.tracks.filter(t => t.kind !== 'fx').flatMap(t => t.clips.map(c => tEnd(t, c)))); // os efeitos não alongam o vídeo
const findClip = id => { for (const t of P.tracks) { const c = t.clips.find(x => x.id === id); if (c) return { t, c }; } return {}; };
const vertical = () => P.height > P.width;

// ---------- histórico + gravação ----------
function mutate(fn, { render = true } = {}) {
  undo.push(JSON.stringify(P)); if (undo.length > 150) undo.shift(); redo = [];
  fn();
  scheduleSave(); pv.stale = true; pv.rev = (pv.rev || 0) + 1;
  if (render) renderAll();
  queueScope();
}
function doUndo() { if (!undo.length) return; redo.push(JSON.stringify(P)); P = JSON.parse(undo.pop()); scheduleSave(); renderAll(); }
function doRedo() { if (!redo.length) return; undo.push(JSON.stringify(P)); P = JSON.parse(redo.pop()); scheduleSave(); renderAll(); }
// Cada edição sobe `editRev`; só se mostra «Guardado» quando a versão gravada é a última edição.
// As gravações correm uma de cada vez, e uma falha é devolvida a quem precisa do projeto gravado (exportar, pré-visualizar…).
function scheduleSave() { editRev++; dirty = true; if (el) $('.savestate', el).textContent = 'Por guardar…'; clearTimeout(saveT); saveT = setTimeout(() => saveNow().catch(() => { }), 900); }
async function saveNow() {
  clearTimeout(saveT); if (!P) return;
  while (saving) await saving.catch(() => { });
  const proj = P, rev = editRev;
  refreshFollowers();
  saving = api(`/api/projects/${proj.id}`, { method: 'PUT', body: proj });
  try {
    await saving;
    if (proj !== P && proj.id !== P?.id) return;
    savedRev = Math.max(savedRev, rev); dirty = editRev !== savedRev;
    if (el) $('.savestate', el).textContent = dirty ? 'Por guardar…' : 'Guardado';
    if (dirty) { clearTimeout(saveT); saveT = setTimeout(() => saveNow().catch(() => { }), 900); }
  } catch (e) {
    if (el) $('.savestate', el).textContent = 'Erro ao guardar';
    toast(`Não foi possível guardar: ${e.message}`, true);
    const err = new Error(`O projeto não foi guardado (${e.message}). Nada foi exportado.`); err.reported = true; throw err;
  } finally { saving = null; }
}
// para ações que dependem do projeto gravado: se a gravação falhar, param aqui (o erro já foi mostrado)
async function saveOrStop() { try { await saveNow(); return true; } catch { return false; } }

// ---------- layout ----------
function layout() {
  return `<div class="ed">
  <div class="ed-top">
    <input class="pname" id="pname" value="${esc(P.name)}" aria-label="Nome do projeto">
    <span class="pill">${P.width}×${P.height} · ${P.fps} fps</span>
    <span class="sep"></span>
    <button class="icon-btn" id="undoBtn" title="Desfazer (⌘Z)">${ICON.undo}</button>
    <button class="icon-btn" id="redoBtn" title="Refazer (⇧⌘Z)">${ICON.redo}</button>
    <span class="savestate">Guardado</span>
    <span class="spacer"></span>
    <select id="statusSel" title="Estado de revisão" style="width:auto;padding:4px 8px">${Object.entries(STATUS_LABEL).map(([k, l]) => `<option value="${k}" ${(P.status || 'draft') === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <button class="btn sm ghost" id="shareBtn">Partilhar para revisão</button>
    <button class="btn sm ghost" id="versionsBtn">Versões</button>
    <button class="btn sm ghost" id="moreExport">Outras exportações</button>
    <button class="btn sm primary" id="exportBtn">Exportar</button>
  </div>
  <div class="ed-main">
    <nav class="ed-rail" id="ltabs" aria-label="Painéis do editor">${railHTML()}</nav>
    <aside class="ed-left">
      <h3 class="ed-ptitle" id="ptitle">${RAIL[leftTab]?.[0] || ''}</h3>
      <div class="ed-pane" id="lpane"></div>
    </aside>
    <div class="ed-rz" data-rz="left" role="separator" aria-orientation="vertical" aria-label="Largura do painel esquerdo" tabindex="0"></div>
    <section class="ed-center">
      <div class="stage-wrap" id="stageWrap"><div class="stage" id="stage"></div><div class="scopes" id="scopes" hidden></div></div>
      <div class="transport">
        <button class="play" id="playBtn" title="Reproduzir (espaço)"><svg viewBox="0 0 24 24" id="playIcon"><path d="M7 4v16l13-8z"/></svg></button>
        <span class="tc" id="tc">0:00:00 / 0:00</span>
        <span class="spacer"></span>
        <button class="btn sm ghost ${pv.on ? 'on' : ''}" id="smoothBtn" title="Renderiza a linha de tempo em segundo plano (codificação por hardware) e reproduz o resultado final, sem saltos">Reprodução fluida</button>
        <button class="btn sm ghost ${scopeMode ? 'on' : ''}" id="scopeBtn" title="Forma de onda, parada RGB, vectorscópio e histograma">Medidores</button>
        <button class="icon-btn ${showSafe ? 'on' : ''}" id="safeBtn" title="Margens de segurança">${ICON.safe}</button>
        <button class="btn sm" id="exactBtn" title="Renderiza este fotograma exatamente como na exportação (cor, chroma, legendas finais)">Fotograma exato</button>
      </div>
    </section>
    <div class="ed-rz" data-rz="right" role="separator" aria-orientation="vertical" aria-label="Largura do inspetor" tabindex="0"></div>
    <aside class="ed-right"><div class="ed-pane" id="insp"></div></aside>
  </div>
  <div class="ed-tl" id="tl">
    <div class="tl-resize" id="tlResize"></div>
    <div class="tl-bar">
      <button class="icon-btn" data-cmd="split" title="Dividir no cursor (S)">${ICON.split}</button>
      <button class="icon-btn" data-cmd="crop" title="Recortar a imagem (C)">${ICON.crop}</button>
      <button class="icon-btn" data-cmd="addImage" title="Acrescentar imagem ao vídeo (I)">${ICON.image}</button>
      <button class="icon-btn" data-cmd="delete" title="Apagar (⌫)">${ICON.del}</button>
      <button class="icon-btn" data-cmd="rdelete" title="Apagar e fechar espaço (⇧⌫)">${ICON.ripple}</button>
      <button class="icon-btn" data-cmd="dup" title="Duplicar (⌘D)">${ICON.dup}</button>
      <button class="icon-btn" data-cmd="group" title="Agrupar / desagrupar (G)">${ICON.group}</button>
      <button class="icon-btn" data-cmd="lock" title="Bloquear clip (⌘L)">${ICON.lock}</button>
      <button class="icon-btn" data-cmd="marker" title="Marcador (M)">${ICON.marker}</button>
      <span class="sep" style="width:1px;height:18px;background:var(--line-2);margin:0 4px"></span>
      <button class="icon-btn ${ripple ? 'on' : ''}" data-cmd="rippleMode" title="Edição com deslocação: apagar e aparar empurram os clips seguintes">${ICON.ripple}<span class="sr" hidden>Ripple</span></button>
      <button class="icon-btn ${snap ? 'on' : ''}" data-cmd="snapMode" title="Alinhar aos limites (magnético)">${ICON.magnet}</button>
      <span class="spacer"></span>
      <button class="btn sm ghost" data-cmd="addTrack">+ Pista</button>
      <button class="icon-btn" data-cmd="fitTl" title="Ajustar à janela">${ICON.fit}</button>
      <input type="range" class="zoom" id="zoom" min="0" max="100" aria-label="Zoom da linha de tempo">
    </div>
    <div class="tl-body">
      <div class="tl-heads" id="heads"></div>
      <div class="tl-scroll" id="tlScroll"><div class="tl-inner" id="tlInner"><div class="ruler" id="ruler"></div><div id="tracks"></div><div class="playhead" id="ph"></div></div></div>
    </div>
  </div></div>`;
}

function renderAll() { renderTimeline(); renderInspector(); renderLeft(); fitStage(); renderStage(); updateTC(); $('#undoBtn', el).disabled = !undo.length; $('#redoBtn', el).disabled = !redo.length; }

// ---------- topo ----------
function bindTop() {
  $('#pname', el).onchange = e => mutate(() => { P.name = e.target.value || 'Projeto'; $('#crumb b').textContent = P.name; }, { render: false });
  $('#undoBtn', el).onclick = doUndo; $('#redoBtn', el).onclick = doRedo;
  $('#playBtn', el).onclick = togglePlay;
  $('#exactBtn', el).onclick = exactFrame;
  $('#smoothBtn', el).onclick = toggleSmooth;
  $('#scopeBtn', el).onclick = () => { scopeMode = scopeMode ? null : 'wave'; $('#scopeBtn', el).classList.toggle('on', !!scopeMode); renderScopes(); };
  $('#safeBtn', el).onclick = e => { showSafe = !showSafe; e.currentTarget.classList.toggle('on', showSafe); renderStage(); };
  $('#exportBtn', el).onclick = exportDialog;
  $('#moreExport', el).onclick = moreExports;
  $('#versionsBtn', el).onclick = versionsDialog;
  $('#shareBtn', el).onclick = shareDialog;
  $('#statusSel', el).onchange = async e => { if (!(await saveOrStop())) { e.target.value = P.status || 'draft'; return; } const np = await api(`/api/projects/${P.id}/status`, { method: 'POST', body: { status: e.target.value } }); P.status = np.status; P.reviewLog = np.reviewLog; toast(`Estado: ${STATUS_LABEL[P.status]}`); };
}

// ---------- painel esquerdo ----------
function bindLeft() {
  $('#ltabs', el).onclick = e => { const b = e.target.closest('button'); if (!b) return; setLeftTab(b.dataset.t); };
  bindPanelResize();
}
function setLeftTab(t) {
  leftTab = t;
  $$('#ltabs button', el).forEach(x => { x.classList.toggle('on', x.dataset.t === t); x.setAttribute('aria-pressed', x.dataset.t === t); });
  const pt = $('#ptitle', el); if (pt) pt.textContent = RAIL[t]?.[0] || '';
  renderLeft();
}
// painéis laterais com largura ajustável (arrastar a divisória; duplo clique repõe), guardada neste Mac
const PANEL = { left: [300, 220, 560], right: [320, 260, 560] };
function panelWidth(side) { const v = Number(localStorage.getItem(`nulls.panel.${side}`)); const [d, lo, hi] = PANEL[side]; return v ? clamp(v, lo, hi) : d; }
function applyPanels() { const m = $('.ed-main', el); if (!m) return; m.style.setProperty('--ed-left', panelWidth('left') + 'px'); m.style.setProperty('--ed-right', panelWidth('right') + 'px'); }
function bindPanelResize() {
  applyPanels();
  for (const hd of $$('.ed-rz', el)) {
    const side = hd.dataset.rz, [d, lo, hi] = PANEL[side];
    const set = v => { localStorage.setItem(`nulls.panel.${side}`, String(Math.round(clamp(v, lo, hi)))); applyPanels(); window.dispatchEvent(new Event('resize')); };
    hd.onpointerdown = e => {
      e.preventDefault(); hd.setPointerCapture(e.pointerId); hd.classList.add('on');
      const x0 = e.clientX, w0 = panelWidth(side);
      hd.onpointermove = ev => set(side === 'left' ? w0 + ev.clientX - x0 : w0 - (ev.clientX - x0));
      hd.onpointerup = () => { hd.onpointermove = null; hd.classList.remove('on'); };
    };
    hd.ondblclick = () => set(d);
    hd.onkeydown = e => { const st = e.shiftKey ? 40 : 10; if (e.key === 'ArrowLeft') set(panelWidth(side) + (side === 'left' ? -st : st)); if (e.key === 'ArrowRight') set(panelWidth(side) + (side === 'left' ? st : -st)); };
  }
}
function renderLeft() {
  const pane = $('#lpane', el); if (!pane) return;
  const scroll = pane.scrollTop;
  if (leftTab === 'media') {
    const items = store.assets.filter(a => ['video', 'audio', 'image'].includes(a.kind) && a.status === 'ready');
    pane.innerHTML = `<div class="row" style="margin-bottom:8px"><input type="search" id="binQ" placeholder="Procurar…"><label class="btn sm" for="globalFile" title="Importar">+</label></div>
      <div class="bin">${items.map(a => `<div class="bin-item" draggable="true" data-asset="${a.id}" title="${esc(a.name)}">
        <div class="bt" style="${a.thumb ? `background-image:url(/api/assets/${a.id}/thumb)` : ''}">${a.kind === 'audio' ? `<div class="wv" data-wave="${a.id}"></div>` : ''}</div>
        ${a.info?.duration ? `<span class="bd">${fmtT(a.info.duration)}</span>` : ''}
        <div class="bn">${esc(a.name)}</div><button class="add" data-add="${a.id}" title="Adicionar no cursor" aria-label="Adicionar">+</button></div>`).join('') || '<p class="muted">Importa ficheiros para os usar aqui.</p>'}</div>
      <p class="hint">Arrasta para a linha de tempo, ou usa + para inserir no cursor. Também podes largar ficheiros do Finder diretamente nas pistas.</p>`;
    for (const w of $$('[data-wave]', pane)) getWave(w.dataset.wave).then(p => w.innerHTML = waveSVG(p, 120, 40));
    $('#binQ', pane).oninput = e => { const q = e.target.value.toLowerCase(); for (const it of $$('.bin-item', pane)) it.hidden = !it.title.toLowerCase().includes(q); };
    pane.ondragstart = e => { const it = e.target.closest('[data-asset]'); if (it) e.dataTransfer.setData('text/nulls-asset', it.dataset.asset); };
    pane.onclick = e => { const b = e.target.closest('[data-add]'); if (b) insertAsset(b.dataset.add, playhead); };
  } else if (leftTab === 'text') {
    pane.innerHTML = `<div class="preset-list">${TEXT_PRESETS.map((p, i) => `<button data-i="${i}"><b>${esc(p.name)}</b><small>${esc(p.sub)}</small></button>`).join('')}</div><p class="hint">Inseridos no cursor, na pista de texto. Edita o texto e o estilo no inspetor à direita.</p>`;
    pane.onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; const pr = TEXT_PRESETS[b.dataset.i]; addText({ ...structuredClone(pr), start: playhead }); };
  } else if (leftTab === 'gfx') {
    const brand = store.brands.find(b => b.id === P.brandId);
    const T = motionTemplates(brand, vertical());
    pane.innerHTML = `<p class="muted" style="margin-top:0">Gráficos animados${brand ? ` com as cores de <b>${esc(brand.name)}</b>` : ''}. Entram no cursor, agrupados; edita o texto de cada parte no inspetor.</p>
      <div class="preset-list">${T.map(t => `<button data-g="${t.id}"><b>${esc(t.name)}</b><small>${esc(t.sub)}</small></button>`).join('')}</div>
      ${brand ? '' : '<p class="hint">Escolhe uma marca no inspetor do projeto para usar as tuas cores e fonte.</p>'}`;
    pane.onclick = e => { const b = e.target.closest('[data-g]'); if (b) addTemplate(T.find(t => t.id === b.dataset.g)); };
  } else if (leftTab === 'sfx') {
    pane.innerHTML = '<p class="muted">A carregar…</p>';
    api('/api/sfx').then(list => {
      const cats = [...new Set(list.map(x => x.cat))];
      pane.innerHTML = `${cats.map(c => `<span class="sec">${esc(c)}</span><div class="sfx-list">${list.filter(x => x.cat === c).map(x => `<div class="sfx-row"><button class="icon-btn" data-play="${x.id}" title="Ouvir" aria-label="Ouvir ${esc(x.name)}"><svg viewBox="0 0 24 24"><path d="M7 4v16l13-8z"/></svg></button><span>${esc(x.name)}</span><small>${x.dur}s</small><button class="btn sm" data-ins="${x.id}">Inserir</button></div>`).join('')}</div>`).join('')}
        <p class="hint">Sons sintetizados no próprio computador, sem licenças. Para efeitos gerados por IA, usa um workflow de áudio do ComfyUI em Criar com IA.</p>`;
    });
    pane.onclick = async e => {
      const pl = e.target.closest('[data-play]'); if (pl) { const au = new Audio(`/api/sfx/${pl.dataset.play}/audio`); au.play(); return; }
      const ins = e.target.closest('[data-ins]'); if (!ins) return;
      ins.disabled = true;
      try { const a = await api(`/api/sfx/${ins.dataset.ins}/import`, { method: 'POST' }); await loadAssets(); insertSfx(a.id); } catch (err) { toast(err.message, true); }
      ins.disabled = false;
    };
  } else if (leftTab === 'mcam' && P.multicam) {
    renderMulticam(pane);
  } else if (leftTab === 'trans') {
    const vs = selVideo(), c = vs[0];
    const cur = vs.length === 1 ? (trOf(c.c)?.id || 'none') : null;
    const tile = (id, label) => `<button class="tr-tile ${cur === id ? 'on' : ''}" data-tr="${id}" title="${label}" ${vs.length ? '' : 'disabled'}><span class="tr-prev"><i class="a">A</i><i class="b">B</i></span><small>${label}</small></button>`;
    pane.innerHTML = `<p class="muted" style="margin-top:0">${vs.length ? (vs.length > 1 ? `Escolhe a transição de entrada dos ${vs.length} clips selecionados.` : 'Escolhe a transição de entrada do clip selecionado. Passa o rato por cima para ver.') : 'Seleciona um vídeo ou uma imagem na linha de tempo (Shift para vários) e escolhe a transição de entrada.'}</p>
      <label class="field"><span>Duração da transição (s)</span><input type="number" id="trDur" value="${c?.c.transition?.dur || 0.6}" min="0.1" max="3" step="0.1"></label>
      <div class="tr-grid">${tile('none', 'Corte seco')}</div>
      ${TR_GROUPS.map(([g, gl]) => `<h4 class="tr-h">${gl}</h4><div class="tr-grid">${TRANSITIONS.filter(x => x.group === g).map(x => tile(x.id, x.label)).join('')}</div>`).join('')}
      <div class="actions" style="margin-top:12px"><button class="btn sm" id="trAll">Aplicar «${esc(TRANSITIONS.find(x => x.id === lastTr)?.label || 'Dissolver')}» a todos os cortes</button><button class="btn sm" id="trRnd">Aleatórias em todos os cortes</button><button class="btn sm" id="trNone">Tirar todas</button></div>`;
    $$('.tr-tile', pane).forEach(b => hoverLoop(b, paintTr, 0.42));
    pane.onclick = e => {
      const d = clamp(Number($('#trDur', pane).value) || 0.6, 0.1, 3);
      const b = e.target.closest('[data-tr]');
      if (b && vs.length) { const v = b.dataset.tr; if (v !== 'none') lastTr = v; mutate(() => { for (const r of vs) r.c.transition = v === 'none' ? null : { type: v, dur: d }; }); return; }
      const all = fn => { const t = c?.t || P.tracks.find(x => x.kind === 'video'); if (!t) return; mutate(() => { t.clips.sort((a, b) => a.start - b.start).forEach((x, i) => { if (i) x.transition = fn(); }); }); };
      if (e.target.id === 'trAll') { all(() => ({ type: lastTr, dur: d })); toast('Transição aplicada a todos os cortes da pista'); }
      if (e.target.id === 'trRnd') { all(() => ({ type: randomTransition(), dur: d })); toast('Transições aleatórias em todos os cortes'); }
      if (e.target.id === 'trNone') { all(() => null); toast('Transições retiradas'); }
    };
  } else if (leftTab === 'anim') {
    const vs = selVideo(), A = vs.length === 1 ? (vs[0].c.anim || {}) : {};
    const tiles = (kind, list) => [{ id: '', label: 'Nenhuma' }, ...list].map(x => `<button class="an-tile ${(A[kind] || '') === x.id && vs.length === 1 ? 'on' : ''}" data-an="${kind}" data-v="${x.id}" ${vs.length ? '' : 'disabled'}><span class="an-prev"><i></i></span><small>${x.label}</small></button>`).join('');
    const dur = (id, v) => `<label class="field inline"><span>Duração (s)</span><input type="number" id="${id}" value="${v}" min="0.1" max="5" step="0.1"></label>`;
    pane.innerHTML = `<p class="muted" style="margin-top:0">${vs.length ? (vs.length > 1 ? `Anima os ${vs.length} clips selecionados.` : 'Anima o clip selecionado. Passa o rato por cima para ver.') : 'Seleciona uma imagem ou um vídeo na linha de tempo (Shift para vários) e escolhe como entra, sai ou se mexe.'}</p>
      <h4 class="tr-h">Entrada</h4>${dur('anInD', A.inDur || 0.8)}<div class="tr-grid">${tiles('in', ANIM_IN)}</div>
      <h4 class="tr-h">Saída</h4>${dur('anOutD', A.outDur || 0.8)}<div class="tr-grid">${tiles('out', ANIM_OUT)}</div>
      <h4 class="tr-h">Contínua (todo o clip)</h4><div class="tr-grid">${tiles('loop', ANIM_LOOP)}</div>
      <h4 class="tr-h">Panorâmica e zoom</h4><div class="actions">${Object.entries(PANZOOM).map(([k, [l]]) => `<button class="btn sm" data-pz="${k}" ${vs.length ? '' : 'disabled'}>${l}</button>`).join('')}<button class="btn sm" data-pz="" ${vs.length ? '' : 'disabled'}>Sem panorâmica</button></div>
      <div class="actions" style="margin-top:12px"><button class="btn sm" id="anImgs" ${vs.length === 1 ? '' : 'disabled'}>Usar esta animação em todas as imagens</button><button class="btn sm" id="anClear" ${vs.length ? '' : 'disabled'}>Tirar animações</button></div>`;
    $$('.an-tile', pane).forEach(b => hoverLoop(b, paintAn, 0));
    pane.onclick = e => {
      const b = e.target.closest('[data-an]');
      const di = clamp(Number($('#anInD', pane).value) || 0.8, 0.1, 5), dO = clamp(Number($('#anOutD', pane).value) || 0.8, 0.1, 5);
      if (b && vs.length) { mutate(() => { for (const r of vs) { setAnim(r.c, b.dataset.an, b.dataset.v); if (r.c.anim) { if (r.c.anim.in) r.c.anim.inDur = di; if (r.c.anim.out) r.c.anim.outDur = dO; } } }); return; }
      const pz = e.target.closest('[data-pz]');
      if (pz && vs.length) { mutate(() => { for (const r of vs) { if (pz.dataset.pz) panZoom(r.c, pz.dataset.pz); else r.c.keyframes = null; } }); return; }
      if (e.target.id === 'anClear') mutate(() => { for (const r of vs) { r.c.anim = null; } });
      if (e.target.id === 'anImgs' && vs[0]) {
        const src = vs[0].c.anim; let n = 0;
        mutate(() => { for (const t of P.tracks) if (t.kind === 'video') for (const x of t.clips) if (assetById(x.assetId)?.kind === 'image') { x.anim = src ? { ...src } : null; n++; } });
        toast(`Animação aplicada a ${n} ${n === 1 ? 'imagem' : 'imagens'}`);
      }
    };
    pane.onchange = e => { // mudar a duração atualiza os clips selecionados
      if (!['anInD', 'anOutD'].includes(e.target.id) || !vs.length) return;
      const v = clamp(Number(e.target.value) || 0.8, 0.1, 5);
      mutate(() => { for (const r of vs) if (r.c.anim) r.c.anim[e.target.id === 'anInD' ? 'inDur' : 'outDur'] = v; });
    };
  } else if (leftTab === 'fx') {
    const cur = (() => { const s1 = selectedClip(); return s1?.t.kind === 'fx' ? s1.c.fx : null; })();
    const q = fxQuery.trim().toLowerCase(), thumb = fxThumb();
    const list = EFFECTS.filter(x => (fxGroup === 'all' || (fxGroup === 'fav' ? fxFav.has(x.id) : x.group === fxGroup)) && (!q || x.label.toLowerCase().includes(q) || (FX_GROUPS.find(g => g[0] === x.group)?.[1] || '').toLowerCase().includes(q)));
    const tile = x => `<div class="fx-tile ${cur === x.id ? 'on' : ''}" role="button" tabindex="0" draggable="true" data-fx="${x.id}" title="${esc(x.label)}"><span class="fx-prev"><span class="fx-img" style="background-image:${thumb}"></span></span><small>${esc(x.label)}</small><button class="fx-star ${fxFav.has(x.id) ? 'on' : ''}" data-star="${x.id}" title="${fxFav.has(x.id) ? 'Tirar dos favoritos' : 'Juntar aos favoritos'}" aria-label="Favorito: ${esc(x.label)}" aria-pressed="${fxFav.has(x.id)}">★</button></div>`;
    const groups = fxGroup === 'all' && !q ? FX_GROUPS.map(([g, gl]) => [gl, list.filter(x => x.group === g)]) : [[null, list]];
    const vs = selVideo();
    pane.innerHTML = `<input type="search" id="fxQ" placeholder="Pesquisar efeitos" value="${esc(fxQuery)}" aria-label="Pesquisar efeitos">
      <div class="chips" id="fxCats">${[['all', 'Todos'], ['fav', '★ Favoritos'], ...FX_GROUPS].map(([g, gl]) => `<button data-g="${g}" class="${fxGroup === g ? 'on' : ''}">${gl}</button>`).join('')}</div>
      <p class="muted" style="margin:8px 0">${vs.length ? `Clica num efeito para o aplicar ${vs.length > 1 ? `aos ${vs.length} clips selecionados` : 'ao clip selecionado'}.` : 'Clica para aplicar do cursor até ao fim, ou arrasta para a linha de tempo. Passa o rato por cima para ver.'}</p>
      ${groups.map(([gl, xs]) => xs.length ? `${gl ? `<h4 class="tr-h">${gl}</h4>` : ''}<div class="fx-grid">${xs.map(tile).join('')}</div>` : '').join('') || `<p class="muted">${fxGroup === 'fav' ? 'Ainda sem favoritos: carrega na estrela de um efeito.' : 'Nenhum efeito com esse nome.'}</p>`}
      <p class="hint">O efeito fica numa pista própria, por cima do vídeo: estica ou encurta-o na linha de tempo para mudar quando começa e acaba. Afina-o no inspetor, à direita.</p>`;
    $$('.fx-tile', pane).forEach(b => hoverLoop(b, paintFx, 0.35));
    const qi = $('#fxQ', pane); qi.oninput = e => { fxQuery = e.target.value; const pos = qi.selectionStart; renderLeft(); const n = $('#fxQ', $('#lpane', el)); n.focus(); n.setSelectionRange(pos, pos); };
    pane.onclick = e => {
      const st = e.target.closest('[data-star]');
      if (st) { e.stopPropagation(); const id = st.dataset.star; fxFav.has(id) ? fxFav.delete(id) : fxFav.add(id); localStorage.setItem('nulls.fxFav', JSON.stringify([...fxFav])); renderLeft(); return; }
      const g = e.target.closest('[data-g]'); if (g) { fxGroup = g.dataset.g; renderLeft(); return; }
      const b = e.target.closest('[data-fx]'); if (!b) return;
      const s1 = selectedClip();
      if (s1?.t.kind === 'fx') { const d = effectDef(b.dataset.fx); mutate(() => { s1.c.fx = d.id; s1.c.params = Object.fromEntries(d.params.map(p => [p.k, p.def])); }); toast(`Efeito trocado por «${d.label}»`); return; }
      addEffect(b.dataset.fx, playhead);
    };
    pane.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.fx-tile')) { e.preventDefault(); e.target.click(); } };
    pane.ondragstart = e => { const b = e.target.closest('[data-fx]'); if (b) { e.dataTransfer.setData('text/nulls-fx', b.dataset.fx); e.dataTransfer.effectAllowed = 'copy'; } };
  } else if (leftTab === 'scenes') {
    renderScenesPane(pane);
  } else if (leftTab === 'captions') {
    const cap = P.captions || (P.captions = { enabled: false, style: 'bold', size: 64 });
    const assetsInUse = usedAssets().filter(a => a?.info?.audio);
    const missing = assetsInUse.filter(a => !a.hasTranscript);
    pane.innerHTML = `<label class="check"><input type="checkbox" id="capOn" ${cap.enabled ? 'checked' : ''}> <b>Legendas animadas automáticas</b></label>
      ${missing.length ? `<div class="panel-box" style="margin:8px 0"><span>${missing.length} clip(s) deste projeto ainda não têm transcrição.</span><button class="btn sm primary" id="capTr">Transcrever agora</button></div>` : ''}
      <span class="sec">Estilo</span><div class="capstyles" style="margin:8px 0 12px">${Object.entries(CAPTION_STYLES).map(([k, l]) => `<button data-st="${k}" class="${cap.style === k ? 'on' : ''}" style="color:${CAP_CSS[k].color};${CAP_CSS[k].box ? 'background:#000a' : ''};font-weight:${CAP_CSS[k].weight};-webkit-text-stroke:${CAP_CSS[k].stroke ? '1px #000' : '0'}">${l} <span style="color:${CAP_CSS[k].hi}">●</span></button>`).join('')}</div>
      <div class="insp">
      ${srow('Tamanho', 'capSize', 30, 120, 1, cap.size || 64)}
      ${srow('Posição', 'capPos', 0.1, 0.95, 0.01, cap.position ?? (vertical() ? 0.68 : 0.82))}
      ${srow('Palavras', 'capWords', 1, 8, 1, cap.maxWords || (vertical() ? 3 : 5))}
      <div class="grid2"><label class="field"><span>Cor</span><input type="color" id="capColor" value="${(cap.color || '#ffffff').slice(0, 7)}"></label><label class="field"><span>Destaque</span><input type="color" id="capHi" value="${(cap.highlightColor || CAP_CSS[cap.style || 'bold'].hi).slice(0, 7)}"></label></div>
      <label class="check"><input type="checkbox" id="capSpk" ${cap.speakerColors ? 'checked' : ''}> Uma cor por interveniente</label>
      <label class="field"><span>Censurar palavras (separadas por vírgulas)</span><input type="text" id="capCensor" value="${esc((cap.censor || []).join(', '))}" placeholder="ex.: palavrão, outra"></label>
      </div>
      <div class="row" style="margin-top:12px"><a class="btn sm" href="/api/projects/${P.id}/subtitles.srt" download>SRT</a><a class="btn sm" href="/api/projects/${P.id}/subtitles.vtt" download>VTT</a></div>
      <p class="hint">As legendas seguem os cortes: se cortares uma frase no editor, ela desaparece também das legendas. A pré-visualização é aproximada; usa "Fotograma exato" para ver o resultado final.</p>`;
    const up = fn => mutate(() => { fn(P.captions); }, { render: false });
    $('#capOn', pane).onchange = e => { up(c => c.enabled = e.target.checked); renderStage(); };
    $('.capstyles', pane).onclick = e => { const b = e.target.closest('[data-st]'); if (!b) return; up(c => { c.style = b.dataset.st; c.highlightColor = undefined; }); renderLeft(); renderStage(); };
    bindSrow(pane, 'capSize', v => { up(c => c.size = v); renderStage(); });
    bindSrow(pane, 'capPos', v => { up(c => c.position = v); renderStage(); });
    bindSrow(pane, 'capWords', v => { up(c => c.maxWords = v); renderStage(); });
    $('#capColor', pane).oninput = e => { up(c => c.color = e.target.value); renderStage(); };
    $('#capHi', pane).oninput = e => { up(c => c.highlightColor = e.target.value); renderStage(); };
    $('#capSpk', pane).onchange = e => { up(c => c.speakerColors = e.target.checked); renderStage(); };
    $('#capCensor', pane).onchange = e => up(c => c.censor = e.target.value.split(',').map(s => s.trim()).filter(Boolean));
    if ($('#capTr', pane)) $('#capTr', pane).onclick = async () => { for (const a of missing) await api(`/api/assets/${a.id}/transcribe`, { method: 'POST', body: { lang: 'auto', brandId: P.brandId } }).catch(e => toast(e.message, true)); kickJobs(); toast('Transcrição em curso — as legendas aparecem quando terminar'); };
  } else if (leftTab === 'script') renderScript(pane);
  else if (leftTab === 'assist') renderAssistant(pane);
  pane.scrollTop = scroll;
}

// ---------- transcrição do projeto (edição pelo texto) ----------
let scriptSel = null; // {a, b} índices de palavras
function timelineWords() {
  const out = [];
  for (const t of P.tracks) {
    if (timed(t) || t.muted || t.role === 'music') continue;
    for (const c of t.clips) {
      if (c.muted || c.freeze) continue;
      const words = transcripts.get(c.assetId)?.words; if (!words) continue;
      const sp = c.speed || 1;
      const spk = transcripts.get(c.assetId)?.speakers;
      for (const w of words) if (w.s >= c.in - 0.05 && w.e <= c.out + 0.05) out.push({ w: w.w, s: c.start + (w.s - c.in) / sp, e: c.start + (Math.min(w.e, c.out) - c.in) / sp, clip: c.id, sp: spk?.length > 1 ? `${c.assetId}:${w.sp}` : null, spName: spk?.length > 1 ? spk[w.sp]?.name : null, spColor: spk?.length > 1 ? spk[w.sp]?.color : null });
    }
  }
  return out.sort((a, b) => a.s - b.s);
}
// ---------- assistente de edição ----------
const assistLog = new Map(); // por projeto, nesta sessão
const AS_EXAMPLES = ['Põe legendas de 2 palavras', 'Transições suaves em todos os cortes', 'Tira as pausas e as muletas', 'Efeito chuva em todo o vídeo', 'Título «Bem-vindos» no início', 'Passa para formato vertical', 'Música mais baixa quando falo'];
let asEngine = null;
function renderAssistant(pane) {
  const log = assistLog.get(P.id) || [];
  pane.innerHTML = `<div class="as">
    <p class="muted" style="margin:0">Pede uma alteração por palavras. O assistente usa as ferramentas do editor e aplica tudo num só passo: ⌘Z desfaz.</p>
    <div class="as-log" id="asLog" aria-live="polite">${log.map(m => asMsgHTML(m)).join('') || '<div class="as-empty muted">Ainda sem pedidos.</div>'}</div>
    ${log.length ? `<details class="as-more"><summary class="muted">Exemplos de pedidos</summary><div class="as-chips">${AS_EXAMPLES.map(x => `<button class="chip" data-ex="${esc(x)}">${esc(x)}</button>`).join('')}</div></details>`
      : `<div class="as-chips">${AS_EXAMPLES.map(x => `<button class="chip" data-ex="${esc(x)}">${esc(x)}</button>`).join('')}</div>`}
    <form class="as-form" id="asForm"><textarea id="asIn" rows="3" placeholder="O que queres fazer?" aria-label="Pedido ao assistente"></textarea>
      <div class="row"><span class="as-eng muted" id="asEng">${asEngine == null ? 'A ver o modelo local…' : asEngine ? `Modelo local: ${esc(asEngine)}` : 'Sem Ollama: só pedidos simples'}</span><button class="btn sm primary" type="submit" id="asGo">Enviar</button></div></form>
  </div>`;
  const box = $('#asLog', pane); box.scrollTop = box.scrollHeight;
  if (asEngine == null) api('/api/llm').then(r => { asEngine = r.model || ''; const e = $('#asEng', el); if (e) e.textContent = asEngine ? `Modelo local: ${asEngine}` : 'Sem Ollama: só pedidos simples'; }).catch(() => { asEngine = ''; });
  const input = $('#asIn', pane);
  input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#asForm', pane).requestSubmit(); } };
  pane.onclick = e => {
    const ex = e.target.closest('[data-ex]'); if (ex) { input.value = ex.dataset.ex; input.focus(); return; }
    if (e.target.closest('[data-asundo]')) { doUndo(); toast('Alteração do assistente desfeita'); }
  };
  $('#asForm', pane).onsubmit = async e => {
    e.preventDefault(); const msg = input.value.trim(); if (!msg) return;
    const log2 = assistLog.get(P.id) || []; assistLog.set(P.id, log2);
    log2.push({ role: 'user', text: msg }); log2.push({ role: 'bot', text: 'A pensar…', pending: true });
    input.value = ''; renderLeft();
    const words = timelineWords();
    try {
      const r = await api('/api/assistant', { method: 'POST', body: { message: msg, history: log2.filter(m => !m.pending).slice(-6),
        summary: projectSummary(P, { playhead, selected: sel, assetName: id => assetById(id)?.name || 'clip', hasWords: words.length > 0 }) } });
      let res = { done: [], skipped: [] };
      if (r.actions?.length) mutate(() => { res = applyActions(P, r.actions, { uid, playhead, selected: sel, words, assetKind: id => assetById(id)?.kind }); });
      const sk = r.actions?.find(a => a.op === 'seek'); if (sk) seek(sk.at);
      log2.pop(); log2.push({ role: 'bot', text: r.reply, done: res.done, skipped: res.skipped, engine: r.engine, undo: res.done.length > 0 });
    } catch (err) { log2.pop(); log2.push({ role: 'bot', text: `Não consegui: ${err.message}` }); }
    if (leftTab === 'assist') renderLeft();
  };
}
function asMsgHTML(m) {
  if (m.role === 'user') return `<div class="as-m me">${esc(m.text)}</div>`;
  return `<div class="as-m bot ${m.pending ? 'pending' : ''}"><div>${esc(m.text)}</div>
    ${m.done?.length ? `<ul>${m.done.map(d => `<li>✓ ${esc(d)}</li>`).join('')}</ul>` : ''}
    ${m.skipped?.length ? `<ul class="sk">${m.skipped.map(d => `<li>! ${esc(d)}</li>`).join('')}</ul>` : ''}
    ${m.undo ? '<button class="link" data-asundo>Desfazer</button>' : ''}${m.engine ? `<small class="muted">${m.engine === 'regras' ? 'regras locais' : esc(m.engine)}</small>` : ''}</div>`;
}
function renderScript(pane) {
  const words = timelineWords();
  const used = usedAssets().filter(a => a?.info?.audio);
  if (!words.length) {
    pane.innerHTML = `<div class="empty-state" style="padding:24px 12px"><h3>Edita o vídeo pelo texto</h3><p>Transcreve os clips para veres aqui tudo o que é dito. Depois selecionas palavras e cortas — o vídeo acompanha.</p>${used.length ? '<button class="btn primary" id="scTr">Transcrever clips</button>' : '<p class="muted">Adiciona primeiro clips com som.</p>'}</div>`;
    if ($('#scTr', pane)) $('#scTr', pane).onclick = async () => { for (const a of used.filter(a => !a.hasTranscript)) await api(`/api/assets/${a.id}/transcribe`, { method: 'POST', body: { lang: 'auto', brandId: P.brandId } }).catch(e => toast(e.message, true)); kickJobs(); toast('Transcrição em curso…'); };
    return;
  }
  let html = '', prev = 0;
  words.forEach((w, i) => {
    if (w.s - prev > 0.8) html += `<span class="gap" data-gap="${r3(prev)}:${r3(w.s)}" title="Silêncio — clica para cortar">${(w.s - prev).toFixed(1)}s</span> `;
    if (w.spName && (i === 0 || words[i - 1].sp !== w.sp)) html += `${i ? '<br>' : ''}<b class="spk" style="color:${w.spColor}">${esc(w.spName)}</b> `;
    const isF = FILLERS.has(w.w.toLowerCase().replace(/[^\p{L}]/gu, ''));
    const inSel = scriptSel && i >= Math.min(scriptSel.a, scriptSel.b) && i <= Math.max(scriptSel.a, scriptSel.b);
    html += `<span data-i="${i}" class="${isF ? 'filler' : ''} ${inSel ? 'sel' : ''}">${esc(w.w)}</span> `;
    prev = w.e;
  });
  pane.innerHTML = `<div class="tr-tools"><button class="btn sm primary" id="scAuto" title="Corta muletas, arranques falhados, tomadas repetidas e pausas de uma vez, e verifica cada corte">✦ Montagem automática</button><button class="btn sm" id="scCut" ${scriptSel ? '' : 'disabled'}>Cortar seleção</button><button class="btn sm" id="scFill">Remover muletas</button><button class="btn sm" id="scSil">Remover silêncios</button><button class="btn sm" id="scRet">Tomadas repetidas</button></div>
    <div class="tr-proj" id="trp">${html}</div><p class="hint">Clica para saltar; arrasta ou Shift+clique para selecionar várias palavras. Vermelho = muleta ("hum", "hã"…). Os cortes aplicam-se a todas as pistas desbloqueadas.</p>`;
  const trp = $('#trp', pane);
  let dragA = null;
  trp.onpointerdown = e => { const s = e.target.closest('[data-i]'); if (!s) return; const i = Number(s.dataset.i); if (e.shiftKey && scriptSel) scriptSel.b = i; else { scriptSel = { a: i, b: i }; dragA = i; } seek(words[i].s); paintSel(); };
  trp.onpointerover = e => { if (dragA == null || !(e.buttons & 1)) return; const s = e.target.closest('[data-i]'); if (s) { scriptSel = { a: dragA, b: Number(s.dataset.i) }; paintSel(); } };
  trp.onpointerup = () => { dragA = null; $('#scCut', pane).disabled = !scriptSel; };
  trp.onclick = e => { const g = e.target.closest('[data-gap]'); if (g) { const [a, b] = g.dataset.gap.split(':').map(Number); cutRanges([{ s: a + 0.15, e: b - 0.15 }]); } };
  const paintSel = () => { for (const s of $$('[data-i]', trp)) { const i = Number(s.dataset.i); s.classList.toggle('sel', !!scriptSel && i >= Math.min(scriptSel.a, scriptSel.b) && i <= Math.max(scriptSel.a, scriptSel.b)); } };
  $('#scCut', pane).onclick = () => { if (!scriptSel) return; const a = Math.min(scriptSel.a, scriptSel.b), b = Math.max(scriptSel.a, scriptSel.b); const s = words[a].s, e2 = b + 1 < words.length ? Math.min(words[b + 1].s, words[b].e + 0.08) : words[b].e; scriptSel = null; cutRanges([{ s: Math.max(0, s - 0.02), e: e2 }]); };
  $('#scFill', pane).onclick = () => { const r = fillerRanges(words); if (!r.length) return toast('Não encontrei muletas ("hum", "hã"…) na transcrição.'); cutRanges(r); toast(`${r.length} muleta(s) removida(s)`); };
  $('#scAuto', pane).onclick = () => autoEditDialog();
  $('#scSil', pane).onclick = async () => {
    const gap = await modal({ title: 'Remover silêncios', body: `<label class="field"><span>Cortar pausas maiores que (segundos)</span><input type="number" id="sg" value="0.7" min="0.2" max="5" step="0.1"></label><p class="hint">Deixa uma pequena margem de respiração antes e depois de cada frase.</p>`, actions: [{ label: 'Cancelar', value: null }, { label: 'Remover', primary: true, onClick: m => Number(m.querySelector('#sg').value) }] });
    if (!gap) return;
    const r = []; let p = 0;
    for (const w of words) { if (w.s - p > gap) r.push({ s: p + 0.18, e: w.s - 0.18 }); p = Math.max(p, w.e); }
    const D = duration(); if (D - p > gap) r.push({ s: p + 0.18, e: D });
    const rr = r.filter(x => x.e - x.s > 0.1); if (!rr.length) return toast('Sem silêncios acima desse limite.');
    const total = rr.reduce((s, x) => s + x.e - x.s, 0);
    cutRanges(rr); toast(`${rr.length} silêncios removidos (−${total.toFixed(1)} s)`);
  };
  $('#scRet', pane).onclick = () => {
    const sents = []; let cur = [];
    for (const w of words) { cur.push(w); if (/[.!?…]$/.test(w.w)) { sents.push(cur); cur = []; } } if (cur.length) sents.push(cur);
    const toks = ws => new Set(ws.map(w => w.w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).filter(x => x.length > 2));
    const r = [];
    for (let i = 0; i + 1 < sents.length; i++) { const a = toks(sents[i]), b = toks(sents[i + 1]); if (a.size < 3 || b.size < 3) continue; const inter = [...a].filter(x => b.has(x)).length; if (inter / Math.min(a.size, b.size) > 0.7) r.push({ s: sents[i][0].s - 0.05, e: sents[i + 1][0].s - 0.05 }); }
    if (!r.length) return toast('Não encontrei frases repetidas seguidas.');
    cutRanges(r); toast(`${r.length} tomada(s) repetida(s) removida(s) — ficou a última versão de cada`);
  };
  // destaca a palavra atual
  const hl = () => { const t = playhead; for (const s of $$('[data-i]', trp)) { const w = words[s.dataset.i]; s.classList.toggle('now', w.s <= t && t < w.e); } };
  renderScript.hl = hl; hl();
}

// ---------- cenas animadas (HTML/CSS) ----------
let sceneStyle = localStorage.getItem('nulls.sceneStyle') || 'noite';
const imgData = new Map(); // miniaturas da biblioteca em data: (o iframe isolado não pode pedir à API)
async function dataUrlOf(aid) {
  if (!aid) return '';
  if (imgData.has(aid)) return imgData.get(aid);
  try { const b = await (await fetch(`/api/assets/${aid}/thumb`)).blob(); const u = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); imgData.set(aid, u); return u; } catch { return ''; }
}
// página para pré-visualizar num iframe isolado: mostra o fotograma «poster» e anima quando recebe «play»
function previewDoc(html, dur, poster) {
  const ctl = `<script>(()=>{let raf=0,t0=0;const D=${dur},P=${poster};const k=()=>window.__nulls&&__nulls.seek(P);addEventListener('load',k);
addEventListener('message',e=>{if(e.data==='play'){t0=performance.now();cancelAnimationFrame(raf);const f=()=>{__nulls.seek(((performance.now()-t0)/1000)%(D+0.6));raf=requestAnimationFrame(f)};f()}else if(e.data==='stop'){cancelAnimationFrame(raf);k()}})})()</script>`;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, ctl + '</body>') : html + ctl;
}
function sceneFrame(html, w, dur, poster, cls = '') {
  const W = P.width, H = P.height, k = w / W;
  return `<div class="sc-prev ${cls}" style="width:${w}px;height:${Math.round(H * k)}px"><iframe sandbox="allow-scripts" scrolling="no" tabindex="-1" style="width:${W}px;height:${H}px;transform:scale(${k})" srcdoc="${esc(previewDoc(html, dur, poster))}"></iframe></div>`;
}
function renderScenesPane(pane, force) {
  const brand = store.brands?.find(b => b.id === P.brandId);
  const tw = Math.floor((pane.clientWidth || 290) / 2) - 14;
  // as miniaturas são 16 páginas: só se refazem quando muda o que elas mostram (não a cada mudança da biblioteca)
  const key = [sceneStyle, tw, P.width, P.height, (brand?.colors || []).join()].join('|');
  if (!force && pane.dataset.sc === key && pane.querySelector('.sc-grid')) return;
  pane.dataset.sc = key;
  pane.innerHTML = `<div class="sc-styles" id="scSt">${Object.entries(SCENE_STYLES).map(([k, st]) => `<button data-st="${k}" class="${k === sceneStyle ? 'on' : ''}" title="${esc(st.label)}"><i style="background:${st.bg};border-color:${st.accent}"><b style="background:${st.accent}"></b></i>${esc(st.label)}</button>`).join('')}</div>
    <p class="hint" style="margin:6px 0 10px">Planos animados feitos em HTML e CSS, como num estúdio de motion design. Clica para afinar o texto e criar o vídeo; passa o rato por cima para ver.</p>
    <button class="btn sm block" id="scCustom" style="margin-bottom:12px">&lt;/&gt; Cena com HTML próprio…</button>
    ${SCENE_GROUPS.map(([g, gl]) => { const list = SCENES.filter(x => x.group === g); return list.length ? `<span class="sec">${gl}</span><div class="sc-grid">${list.map(d => `<div class="sc-tile" role="button" tabindex="0" aria-label="${esc(d.label)}" data-sc="${d.id}">${sceneFrame(buildSceneHtml(d.id, {}, sceneStyle, { W: P.width, H: P.height, brand, imageUrl: () => '' }), tw, d.dur, +(d.dur * 0.85).toFixed(2), d.alpha ? 'alpha' : '')}<small>${esc(d.label)}</small></div>`).join('')}</div>` : ''; }).join('')}`;
  $('#scSt', pane).onclick = e => { const b = e.target.closest('[data-st]'); if (!b) return; sceneStyle = b.dataset.st; localStorage.setItem('nulls.sceneStyle', sceneStyle); renderScenesPane(pane); };
  pane.onmouseover = e => { const t = e.target.closest('.sc-tile'); if (t && !t.contains(e.relatedTarget)) t.querySelector('iframe')?.contentWindow?.postMessage('play', '*'); };
  pane.onmouseout = e => { const t = e.target.closest('.sc-tile'); if (t && !t.contains(e.relatedTarget)) t.querySelector('iframe')?.contentWindow?.postMessage('stop', '*'); };
  pane.onclick = e => { const t = e.target.closest('[data-sc]'); if (t) sceneDialog(t.dataset.sc); };
  pane.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.sc-tile')) { e.preventDefault(); e.target.click(); } };
  $('#scCustom', pane).onclick = () => customSceneDialog();
}
async function sceneDialog(id) {
  const d = sceneDef(id), brand = store.brands?.find(b => b.id === P.brandId);
  const images = store.assets.filter(a => a.kind === 'image' && a.status === 'ready');
  const vals = Object.fromEntries(d.fields.map(f => [f.k, structuredClone(f.def)]));
  const field = f => {
    if (f.type === 'textarea') return `<label class="field"><span>${esc(f.label)}</span><textarea data-f="${f.k}" rows="4">${esc(f.def)}</textarea></label>`;
    if (f.type === 'number') return `<label class="field"><span>${esc(f.label)}</span><input type="number" data-f="${f.k}" value="${esc(f.def)}"></label>`;
    if (f.type === 'select') return `<label class="field"><span>${esc(f.label)}</span><select data-f="${f.k}">${f.options.map(([v, l]) => `<option value="${v}" ${v === f.def ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
    if (f.type === 'image') return `<label class="field"><span>${esc(f.label)}</span><select data-f="${f.k}"><option value="">${images.length ? '(nenhuma)' : '(importa imagens para a biblioteca)'}</option>${images.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label>`;
    if (f.type === 'images') return `<div class="field"><span>${esc(f.label)}</span><div class="an-src" data-fm="${f.k}">${images.length ? images.map(a => `<label class="check"><input type="checkbox" value="${a.id}"> ${esc(a.name)}</label>`).join('') : '<span class="muted">Importa imagens para a biblioteca.</span>'}</div></div>`;
    return `<label class="field"><span>${esc(f.label)}</span><input type="text" data-f="${f.k}" value="${esc(f.def)}"></label>`;
  };
  const body = h(`<div class="sc-dlg"><div class="sc-dlg-prev" id="scP"></div><div class="sc-dlg-form">${d.fields.map(field).join('')}
    <div class="grid2"><label class="field"><span>Estilo</span><select id="scS">${Object.entries(SCENE_STYLES).map(([k, st]) => `<option value="${k}" ${k === sceneStyle ? 'selected' : ''}>${esc(st.label)}</option>`).join('')}</select></label>
    <label class="field"><span>Duração (s)</span><input type="number" id="scD" value="${d.dur}" min="1" max="60" step="0.5"></label></div>
    <label class="check"><input type="checkbox" id="scA" ${d.alpha ? 'checked' : ''}> Fundo transparente (por cima do vídeo)</label></div></div>`);
  let timer = null;
  const read = () => { for (const i of body.querySelectorAll('[data-f]')) vals[i.dataset.f] = i.type === 'number' ? Number(i.value) : i.value; for (const box of body.querySelectorAll('[data-fm]')) vals[box.dataset.fm] = [...box.querySelectorAll('input:checked')].map(x => x.value); };
  const paint = async () => {
    read();
    const ids = [...new Set(d.fields.flatMap(f => f.type === 'image' ? [vals[f.k]] : f.type === 'images' ? vals[f.k] : []).filter(Boolean))];
    await Promise.all(ids.map(dataUrlOf));
    const dur = Number($('#scD', body).value) || d.dur;
    const html = buildSceneHtml(id, vals, $('#scS', body).value, { W: P.width, H: P.height, transparent: $('#scA', body).checked, brand, imageUrl: x => imgData.get(x) || '' });
    $('#scP', body).innerHTML = sceneFrame(html, 420, dur, 0, $('#scA', body).checked ? 'alpha' : '');
    const f = $('#scP iframe', body); f.onload = () => f.contentWindow.postMessage('play', '*');
  };
  body.oninput = () => { clearTimeout(timer); timer = setTimeout(paint, 350); };
  body.onchange = body.oninput;
  setTimeout(paint, 30);
  const go = await modal({ title: d.label, width: 900, body, actions: [{ label: 'Cancelar', value: null }, { label: 'Criar cena', primary: true, onClick: () => { read(); return { values: { ...vals }, style: $('#scS', body).value, duration: Number($('#scD', body).value) || d.dur, transparent: $('#scA', body).checked }; } }] });
  if (!go) return;
  sceneStyle = go.style; localStorage.setItem('nulls.sceneStyle', sceneStyle);
  createScene({ template: id, ...go, name: d.label });
}
async function customSceneDialog() {
  const body = h(`<div class="sc-dlg"><div class="sc-dlg-prev" id="scP"></div><div class="sc-dlg-form">
    <label class="field"><span>HTML da cena (pode ter &lt;style&gt; e &lt;script&gt;)</span><textarea id="scH" rows="12" spellcheck="false" style="font:12px ui-monospace,Menlo,monospace">${esc(`<style>
  body { background:#0c0d0f; color:#fff; font-family:-apple-system; display:grid; place-items:center }
  h1 { font-size:160px; animation: entra 1s cubic-bezier(.2,1.4,.3,1) both }
  @keyframes entra { from { opacity:0; transform: scale(.5) } }
</style>
<h1>Olá!</h1>`)}</textarea></label>
    <p class="hint">As animações CSS seguem o tempo da cena sozinhas. Para código próprio, ouve <code>window.addEventListener('nulls:seek', e => …e.detail.t…)</code>. Sem acesso à rede: usa imagens em data: ou ficheiros locais.</p>
    <div class="grid2"><label class="field"><span>Duração (s)</span><input type="number" id="scD" value="4" min="0.5" max="60" step="0.5"></label><label class="check" style="align-self:end"><input type="checkbox" id="scA"> Fundo transparente</label></div></div></div>`);
  let timer = null;
  const paint = () => { const dur = Number($('#scD', body).value) || 4; $('#scP', body).innerHTML = sceneFrame(wrapCustomHtml($('#scH', body).value, { W: P.width, H: P.height, transparent: $('#scA', body).checked }), 420, dur, 0, $('#scA', body).checked ? 'alpha' : ''); const f = $('#scP iframe', body); f.onload = () => f.contentWindow.postMessage('play', '*'); };
  body.oninput = () => { clearTimeout(timer); timer = setTimeout(paint, 500); };
  setTimeout(paint, 30);
  const go = await modal({ title: 'Cena com HTML próprio', width: 900, body, actions: [{ label: 'Cancelar', value: null }, { label: 'Criar cena', primary: true, onClick: () => ({ html: $('#scH', body).value, duration: Number($('#scD', body).value) || 4, transparent: $('#scA', body).checked }) }] });
  if (go) createScene({ ...go, name: 'Cena HTML' });
}
async function createScene(b) {
  if (!(await saveOrStop())) return;
  const t = playhead;
  let j; try { j = await api('/api/scenes', { method: 'POST', body: { ...b, width: P.width, height: P.height, fps: P.fps, brandId: P.brandId } }); } catch (e) { return toast(e.message, true); }
  toast('A criar a cena… aparece na linha de tempo quando estiver pronta.');
  try {
    const done = await waitJob(j.id);
    await loadAssets();
    let over = null;
    if (done.result.alpha) { // transparente: numa pista de vídeo por cima (as de baixo na lista ficam por cima na imagem)
      const d = done.result.duration, vids = P.tracks.filter(x => x.kind === 'video' && !x.locked && !x.role);
      over = vids.slice(1).find(x => !x.clips.some(c => c.start < t + d && end(c) > t));
      if (!over) mutate(() => { over = { id: uid(), kind: 'video', name: `Vídeo ${P.tracks.filter(x => x.kind === 'video').length + 1}`, clips: [] }; P.tracks.splice(P.tracks.map(x => x.kind).lastIndexOf('video') + 1, 0, over); });
    }
    insertAsset(done.result.assetId, t, over?.id);
    toast(`Cena «${b.name}» adicionada`);
  } catch (e) { toast(`A cena falhou: ${e.message}`, true); }
}

// Montagem automática: um só passo que limpa a fala (muletas, arranques falhados, tomadas repetidas, pausas),
// verifica cada corte, e opcionalmente dá cor e legendas rápidas. Mostra o que fez e deixa desfazer com ⌘Z.
async function autoEditDialog() {
  const words = timelineWords();
  if (!words.length) return toast('Transcreve primeiro os clips (separador Transcrição).', true);
  const o = await modal({ title: 'Montagem automática', width: 460, body: `
    <p class="hint" style="margin-top:0">Lê a transcrição e corta o que atrapalha. Cada corte é verificado para não apanhar uma palavra a meio, e leva um fade de 30 ms no som.</p>
    <label class="check"><input type="checkbox" id="aeF" checked> Muletas («hum», «hã», «eh»)</label>
    <label class="check"><input type="checkbox" id="aeS"> Também palavras-muleta soltas («tipo», «pronto», «basicamente»)</label>
    <label class="check"><input type="checkbox" id="aeR" checked> Arranques falhados («eu eu», «pro- produto»)</label>
    <label class="check"><input type="checkbox" id="aeT" checked> Tomadas repetidas (fica a última)</label>
    <label class="check"><input type="checkbox" id="aeP" checked> Pausas maiores que <input type="number" id="aeG" value="0.7" min="0.3" max="5" step="0.1" style="width:64px;display:inline-block"> s</label>
    <div class="grid2" style="margin-top:10px"><label class="field"><span>Cor</span><select id="aeC"><option value="none">Sem alteração</option><option value="warm">Cinema quente</option><option value="punch">Neutro com força</option><option value="cold">Frio</option></select></label>
    <label class="field"><span>Legendas</span><select id="aeL"><option value="keep">Como estão</option><option value="quick">2 palavras, maiúsculas</option></select></label></div>`,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Ver o que vai cortar', primary: true, onClick: m => ({ fillers: $('#aeF', m).checked, softFillers: $('#aeS', m).checked, restarts: $('#aeR', m).checked, retakes: $('#aeT', m).checked, pauses: $('#aeP', m).checked, gap: Number($('#aeG', m).value) || 0.7, grade: $('#aeC', m).value, captions: $('#aeL', m).value }) }] });
  if (!o) return;
  const plan = planAutoEdit(words, { ...o, duration: duration() });
  const nothing = !plan.ranges.length && o.grade === 'none' && o.captions === 'keep';
  if (nothing) return toast('Não encontrei nada para cortar com estas opções.');
  const rows = plan.ranges.slice(0, 60).map(r => `<tr><td>${fmtT(r.s)}</td><td>${(r.e - r.s).toFixed(1)} s</td><td>${r.reasons.map(k => REASONS[k]).join(', ')}</td><td style="color:var(--muted)">${esc((r.text || '').slice(0, 60))}</td></tr>`).join('');
  const summary = Object.entries(plan.counts).filter(([, n]) => n).map(([k, n]) => `${n} × ${REASONS[k].toLowerCase()}`).join(' · ') || 'nenhum corte';
  const go = await modal({ title: 'Montagem automática', width: 620, body: `
    <p style="margin-top:0"><b>${plan.ranges.length} corte(s)</b>, −${plan.removed.toFixed(1)} s de ${duration().toFixed(1)} s · ${summary}</p>
    <p class="hint">${plan.issues.length ? `⚠ ${plan.issues.length} corte(s) ficaram perto de uma palavra: ${esc(plan.issues[0].msg)}` : '✔ Verificação: nenhum corte apanha uma palavra a meio.'}</p>
    ${rows ? `<div style="max-height:300px;overflow:auto"><table class="list"><thead><tr><th>Em</th><th>Dura</th><th>Motivo</th><th>Texto</th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}`,
    actions: [{ label: 'Cancelar', value: false }, { label: 'Aplicar', primary: true, value: true }] });
  if (!go) return;
  mutate(() => {
    applyCuts(P, plan.ranges, { uid });
    const g = GRADES[o.grade];
    if (g) {
      for (const t of P.tracks.filter(t => t.kind === 'fx')) t.clips = t.clips.filter(c => !c.auto);
      const D = duration(), tr = freeFxTrack(0, D), c = newFxClip(g.fx, 0, D, uid()); c.amount = g.amount; c.auto = true; tr.clips.push(c);
    }
    if (o.captions === 'quick') P.captions = { ...(P.captions || {}), enabled: true, style: 'bold', maxWords: 2 };
    sel.clear();
  });
  seek(0);
  toast(`Montagem feita: ${plan.ranges.length} corte(s), −${plan.removed.toFixed(1)} s. ⌘Z desfaz.`);
}

// Corta intervalos de tempo da linha de tempo inteira (todas as pistas desbloqueadas), fechando o espaço
function cutRanges(ranges) {
  mutate(() => { applyCuts(P, ranges, { uid }); sel.clear(); });
  seek(Math.min(playhead, duration()));
}

// ---------- inspetor ----------
function selectedClip() { if (sel.size !== 1) return null; const r = findClip([...sel][0]); return r.c ? r : null; }
const srow = (label, id, min, max, step, val, out) => `<div class="srow"><span>${label}</span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"><output id="${id}O">${out ?? fmtNum(val, step)}</output></div>`;
// linha com fotograma-chave: o valor mostrado é o do cursor; ◆ = há um ponto aqui, ◇ = não há
const clipT = c => clamp(playhead - c.start, 0, c.dur ?? len(c));
const kfTol = () => 0.5 / (P.fps || 30);
function kfState(c, k) { const arr = c.keyframes?.[k]; if (!arr?.length) return ''; return kfIndexAt(arr, clipT(c), kfTol()) >= 0 ? 'on' : 'has'; }
function srowK(label, id, k, c, fx) {
  const sp = kfSpec(k, fx), v = kfValue(c.keyframes?.[k], clipT(c), sp.base(c)), st = kfState(c, k);
  return `<div class="srow kfrow" data-kfrow="${k}" data-id="${id}"><span>${label}</span><input type="range" id="${id}" min="${sp.min}" max="${sp.max}" step="${sp.step}" value="${v}"><output id="${id}O">${fmtNum(v, sp.step)}</output>
    <button class="kfb ${st}" data-kf="${k}" aria-pressed="${st === 'on'}" aria-label="Fotograma-chave de ${esc(label)}" title="${st === 'on' ? 'Tirar o fotograma-chave deste instante' : 'Criar fotograma-chave neste instante'}">${st === 'on' ? '◆' : '◇'}</button></div>`;
}
function kfBar(c, fx) {
  const ts = kfTimes(c.keyframes); if (!ts.length) return `<span class="hint">◇ cria um fotograma-chave no cursor. Com pontos, mexer no valor cria ou muda o ponto desse instante.</span>`;
  return `<div class="kfbar"><button class="btn sm" data-kfnav="-1" aria-label="Fotograma-chave anterior">◀</button><span class="muted">${ts.length} instante${ts.length === 1 ? '' : 's'} com pontos</span><button class="btn sm" data-kfnav="1" aria-label="Fotograma-chave seguinte">▶</button><button class="btn sm primary" data-x="curves">Curvas…</button></div>`;
}
// muda um parâmetro: com fotogramas-chave cria/atualiza o ponto do cursor; sem eles muda o valor fixo
function setParam(c, k, v, fx) {
  if (c.keyframes?.[k]?.length) { c.keyframes[k] = setKf(c.keyframes[k], clipT(c), v, kfTol()); return; }
  if (fx) { c.amount = v; return; }
  if (k === 'opacity') c.opacity = v; else (c.transform ||= {})[k] = v;
}
function toggleKf(c, k, fx) {
  const sp = kfSpec(k, fx), t = clipT(c), arr = c.keyframes?.[k] || [];
  mutate(() => {
    if (kfIndexAt(arr, t, kfTol()) >= 0) { const left = removeKf(arr, t, kfTol()); c.keyframes ||= {}; if (left.length) c.keyframes[k] = left; else delete c.keyframes[k]; }
    else { c.keyframes ||= {}; c.keyframes[k] = setKf(arr, t, kfValue(arr, t, sp.base(c)), kfTol()); }
    if (c.keyframes && !Object.keys(c.keyframes).length) c.keyframes = null;
  });
}
function bindKf(box, c, fx) {
  for (const row of $$('[data-kfrow]', box)) { const k = row.dataset.kfrow; bindSrow(box, row.dataset.id, v => { live(() => setParam(c, k, v, fx)); refreshKf(); }, fx ? v => v.toFixed(2) : undefined); }
  if (box._kf) box.removeEventListener('click', box._kf, true);
  box._kf = e => {
    const b = e.target.closest('[data-kf]'); if (b) { e.stopPropagation(); return toggleKf(c, b.dataset.kf, fx); }
    const nv = e.target.closest('[data-kfnav]'); if (nv) { e.stopPropagation(); const ts = kfTimes(c.keyframes), t = clipT(c), d = Number(nv.dataset.kfnav);
      const nx = d > 0 ? ts.find(x => x > t + kfTol()) : [...ts].reverse().find(x => x < t - kfTol()); if (nx != null) seek(c.start + nx); return; }
    if (e.target.closest('[data-x="curves"]')) { e.stopPropagation(); curvesFor(c, fx); }
  };
  box.addEventListener('click', box._kf, true);
}
let curvesDlg = null;
function curvesFor(c, fx, first) {
  curvesDlg = openCurves({ clip: c, fx, length: () => fx ? c.dur : len(c), now: () => clipT(c),
    live: fn => live(fn), mutate: fn => mutate(fn), seekClip: t => seek(c.start + t), onChange: () => { renderStage(); refreshKf(); } }, first);
}
// ao mexer o cursor: atualiza os valores e os ◆ do inspetor sem o redesenhar
function refreshKf() {
  const box = $('#insp', el), s = selectedClip(); if (!box || !s) return;
  const fx = s.t.kind === 'fx';
  for (const row of $$('[data-kfrow]', box)) {
    const k = row.dataset.kfrow, sp = kfSpec(k, fx), v = kfValue(s.c.keyframes?.[k], clipT(s.c), sp.base(s.c)), st = kfState(s.c, k);
    const i = $('input', row), o = $('output', row), b = $('.kfb', row);
    if (document.activeElement !== i) i.value = v; o.textContent = fmtNum(v, sp.step);
    b.className = `kfb ${st}`; b.textContent = st === 'on' ? '◆' : '◇'; b.setAttribute('aria-pressed', st === 'on');
  }
  const bar = $('.kfbar', box) || $('[data-kfrow]:last-of-type + .hint', box) || $$('.hint', box).find(x => x.textContent.startsWith('◇'));
  if (bar) { const nb = h(kfBar(s.c, fx)); if (bar.outerHTML !== nb.outerHTML) bar.replaceWith(nb); }
  curvesDlg?.refresh?.();
}
const fmtNum = (v, step) => step >= 1 ? String(Math.round(v)) : Number(v).toFixed(step < 0.1 ? 2 : 1);
function bindSrow(root, id, fn, fmt) {
  const i = $('#' + id, root), o = $('#' + id + 'O', root); if (!i) return;
  i.oninput = () => { const v = Number(i.value); o.textContent = fmt ? fmt(v) : fmtNum(v, Number(i.step)); fn(v); };
}
function live(fn) { // alteração contínua (slider): um passo de histórico por gesto
  if (!live.armed) { undo.push(JSON.stringify(P)); redo = []; live.armed = true; setTimeout(() => live.armed = false, 600); }
  fn(); scheduleSave(); renderStage(); renderTimeline();
}

function renderInspector() {
  const box = $('#insp', el); if (!box) return;
  const scroll = box.scrollTop;
  if (sel.size > 1) {
    box.innerHTML = `<div class="insp"><section><span class="title">${sel.size} clips selecionados</span><div class="actions"><button class="btn sm" data-cmd="group">Agrupar</button><button class="btn sm" data-cmd="delete">Apagar</button><button class="btn sm" data-cmd="rdelete">Apagar e fechar espaço</button></div></section></div>`;
    box.onclick = e => { const b = e.target.closest('[data-cmd]'); if (b) command(b.dataset.cmd); };
    return;
  }
  const s = selectedClip();
  if (!s) return renderProjectInspector(box, scroll);
  const { t, c } = s;
  if (t.kind === 'text') return renderTextInspector(box, c, scroll);
  if (t.kind === 'fx') return renderFxInspector(box, c, scroll);
  const a = assetById(c.assetId);
  const isImg = a?.kind === 'image', isAud = t.kind === 'audio';
  const tr = c.transform || {};
  box.innerHTML = `<div class="insp">
    <section><span class="title">${esc(a?.name || 'Ficheiro em falta')}</span>
      <span class="muted" style="font-size:12px">${KIND_LABEL[a?.kind] || ''} · início ${fmtTC(c.start, P.fps)} · duração ${fmtT(len(c), 1)}${isImg ? '' : ` · origem ${fmtT(c.in, 1)}–${fmtT(c.out, 1)}`}</span>
      <div class="actions"><button class="btn sm" data-cmd="split">Dividir</button><button class="btn sm" data-cmd="dup">Duplicar</button>${!isAud && a?.info?.audio ? '<button class="btn sm" data-x="detach">Separar áudio</button>' : ''}<button class="btn sm danger" data-cmd="delete">Apagar</button></div></section>
    ${isImg ? `<section><span class="sec">Imagem</span>
      <label class="field"><span>Duração (segundos)</span><input type="number" id="imgDur" min="0.5" step="0.5" value="${r3(len(c))}"></label>
      <div class="actions"><button class="btn sm" data-x="imgToEnd">Até ao fim do vídeo</button></div>
      <span class="muted" style="font-size:12px">Logótipo no canto</span>
      <div class="seg small" id="imgCorner">${[['tl', '↖'], ['tr', '↗'], ['bl', '↙'], ['br', '↘']].map(([v, l]) => `<button data-v="${v}" title="${{ tl: 'Em cima à esquerda', tr: 'Em cima à direita', bl: 'Em baixo à esquerda', br: 'Em baixo à direita' }[v]}">${l}</button>`).join('')}</div></section>` : ''}
    ${!isImg ? `<section><span class="sec">Velocidade</span>
      <div class="seg small" id="spd">${[0.25, 0.5, 1, 1.5, 2, 4].map(v => `<button data-v="${v}" class="${(c.speed || 1) === v ? 'on' : ''}">${v}×</button>`).join('')}</div>
      <label class="check"><input type="checkbox" id="rev" ${c.reverse ? 'checked' : ''}> Reprodução inversa</label>
      ${!isAud ? `<label class="check"><input type="checkbox" id="frz" ${c.freeze ? 'checked' : ''}> Congelar imagem (fotograma fixo)</label>` : ''}
      ${!isAud && ((c.speed || 1) < 1 || (a?.info?.fps || 99) < P.fps - 0.5) ? `<label class="check"><input type="checkbox" id="smooth" ${c.smooth ? 'checked' : ''}> Movimento suave (cria fotogramas intermédios)</label><span class="hint">Interpolação de movimento na exportação: câmara lenta sem saltos${(a?.info?.fps || 99) < P.fps - 0.5 ? ` e ${Math.round(a.info.fps)} → ${P.fps} fps` : ''}. Torna a exportação mais lenta.</span>` : ''}</section>` : ''}
    ${t.multicam && P.multicam ? `<section><span class="sec">Multicâmara</span><div class="seg small" id="mcang">${P.multicam.angles.map((g, k) => `<button data-v="${k}" class="${c.mcAngle === k ? 'on' : ''}">${k + 1}. ${esc(g.name)}</button>`).join('')}</div><span class="hint">Muda o ângulo deste plano. Teclas 1–${P.multicam.angles.length} cortam no cursor.</span></section>` : ''}
    ${!isAud ? `<section><span class="sec">Enquadramento</span>
      <div class="seg small" id="fit"><button data-v="fill" class="${c.fit !== 'fit' ? 'on' : ''}">Preencher</button><button data-v="fit" class="${c.fit === 'fit' ? 'on' : ''}">Mostrar tudo</button></div>
      ${srowK('Escala', 'sc', 'scale', c)}${srowK('Posição X', 'px', 'x', c)}${srowK('Posição Y', 'py', 'y', c)}
      ${srowK('Rotação', 'rot', 'rotation', c)}${srowK('Opacidade', 'op', 'opacity', c)}
      ${kfBar(c)}
      <div class="actions"><button class="btn sm primary" data-cmd="crop">Recortar imagem…</button>${hasCrop(c.crop) ? '<button class="btn sm" data-x="cropClear">Tirar recorte</button>' : ''}</div>
      <div class="actions"><button class="btn sm" data-x="pip">Picture-in-picture</button><button class="btn sm" data-x="splitL">Ecrã dividido ◧</button><button class="btn sm" data-x="splitR">◨</button><button class="btn sm" data-x="reset">Repor</button></div>
      <details><summary class="muted" style="cursor:pointer">Recorte fino e animação</summary><div style="display:grid;gap:8px;margin-top:8px">
        ${srow('Corte esq.', 'cl', 0, 0.9, 0.005, c.crop?.l || 0)}${srow('Corte dir.', 'cr', 0, 0.9, 0.005, c.crop?.r || 0)}${srow('Corte topo', 'ct', 0, 0.9, 0.005, c.crop?.t || 0)}${srow('Corte baixo', 'cb', 0, 0.9, 0.005, c.crop?.b || 0)}
        <div class="actions"><button class="btn sm" data-x="kbIn">Zoom lento (Ken Burns)</button><button class="btn sm" data-x="kbOut">Afastar lento</button><button class="btn sm" data-x="kfClear">Tirar animação</button></div>
      </div></details></section>
    <section><span class="sec">Mistura e máscara</span>
      <label class="field"><span>Modo de mistura</span><select id="blend">${[['normal', 'Normal'], ['screen', 'Ecrã (clarear)'], ['multiply', 'Multiplicar (escurecer)'], ['overlay', 'Sobrepor'], ['softlight', 'Luz suave'], ['lighten', 'Clarear'], ['darken', 'Escurecer'], ['addition', 'Adicionar'], ['difference', 'Diferença']].map(([v, l]) => `<option value="${v}" ${(c.blend || 'normal') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field"><span>Máscara</span><select id="mshape">${[['', 'Sem máscara'], ['ellipse', 'Elipse'], ['rect', 'Retângulo'], ['roundrect', 'Retângulo arredondado'], ['path', 'Forma livre']].map(([v, l]) => `<option value="${v}" ${(c.mask?.shape || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${c.mask?.shape && c.mask.shape !== 'path' ? `${srow('Centro X', 'mx', 0, 1, 0.01, (c.mask.x ?? 0.25) + (c.mask.w ?? 0.5) / 2)}${srow('Centro Y', 'my', 0, 1, 0.01, (c.mask.y ?? 0.25) + (c.mask.h ?? 0.5) / 2)}${srow('Largura', 'mw', 0.05, 1.5, 0.01, c.mask.w ?? 0.5)}${srow('Altura', 'mh', 0.05, 1.5, 0.01, c.mask.h ?? 0.5)}` : ''}
      ${c.mask?.shape === 'path' ? `<button class="btn sm" data-x="drawMask">${c.mask.points?.length ? 'Redesenhar forma' : 'Desenhar forma no visor'}</button>` : ''}
      ${c.mask?.shape ? `${srow('Suavizar borda', 'mf', 0, 0.15, 0.005, c.mask.feather || 0)}<label class="check"><input type="checkbox" id="minv" ${c.mask.invert ? 'checked' : ''}> Inverter (mostra o exterior)</label>` : ''}
    </section>
    ${a?.kind === 'video' ? `<section><span class="sec">Privacidade e seguimento</span>
      <label class="check"><input type="checkbox" id="bfaces" ${c.blur?.faces ? 'checked' : ''}> Desfocar rostos automaticamente</label>
      ${c.blur?.faces && !a.hasTrack ? `<div class="panel-box"><span>Falta analisar os rostos deste vídeo.</span><button class="btn sm primary" data-x="track">Analisar</button></div>` : ''}
      ${(a.objTracks || []).map(o => `<div class="row"><label class="check" style="flex:1"><input type="checkbox" data-bobj="${o.id}" ${c.blur?.objects?.includes(o.id) ? 'checked' : ''}> Desfocar «${esc(o.name)}» <small class="muted">${fmtT(o.t0, 1)}–${fmtT(o.t1, 1)}</small></label><button class="x-btn" data-delobj="${o.id}" aria-label="Apagar seguimento">×</button></div>`).join('')}
      <button class="btn sm" data-x="trackObj">Seguir um objeto…</button>
      <span class="hint">Pára no fotograma certo e desenha uma caixa à volta do objeto. O Nulls segue-o com o Apple Vision; depois podes desfocá-lo ou prender-lhe um texto ou imagem.</span>
    </section>` : ''}
    ${!isAud ? followSection(c) : ''}
    ${P.width / P.height !== (a?.info?.displayWidth / a?.info?.height) && !isImg ? `<section><span class="sec">Reenquadramento inteligente</span>
      <div class="seg small" id="rfm">${[['auto', 'Seguir'], ['center', 'Centro'], ['off', 'Desligado']].map(([v, l]) => `<button data-v="${v}" class="${(c.reframe?.mode || 'off') === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${c.reframe?.mode === 'auto' ? `<div class="seg small" id="rfp"><button data-v="face" class="${c.reframe?.prefer !== 'object' ? 'on' : ''}">Rosto / orador</button><button data-v="object" class="${c.reframe?.prefer === 'object' ? 'on' : ''}">Objeto em destaque</button></div>
      ${a?.hasTrack ? '' : `<div class="panel-box"><span>Ainda não analisei os rostos deste vídeo.</span><button class="btn sm primary" data-x="track">Analisar agora</button></div>`}` : ''}
      ${srow('Ajuste', 'rfo', -0.5, 0.5, 0.01, c.reframe?.offset || 0)}
      <span class="hint">O enquadramento segue o rosto (ou o objeto) com movimento suave e cortes nas mudanças de plano. "Ajuste" desloca a janela manualmente.</span></section>` : ''}
    ${t.kind === 'video' ? `<section><span class="sec">Animação <button class="link" data-x="animTab">Ver todas</button></span>
      <label class="field"><span>Entrada</span><select id="anIn">${animOptions(ANIM_IN, c.anim?.in)}</select></label>
      ${c.anim?.in ? srow('Duração', 'anid', 0.1, 5, 0.1, c.anim.inDur || 0.8) : ''}
      <label class="field"><span>Saída</span><select id="anOut">${animOptions(ANIM_OUT, c.anim?.out)}</select></label>
      ${c.anim?.out ? srow('Duração', 'anod', 0.1, 5, 0.1, c.anim.outDur || 0.8) : ''}
      <label class="field"><span>Contínua</span><select id="anLoop">${animOptions(ANIM_LOOP, c.anim?.loop)}</select></label></section>` : ''}
    <section><span class="sec">Transição e fades</span>
      <select id="trn">${trOptions(trOf(c)?.id || 'none')}</select>
      ${srow('Duração', 'trd', 0.1, 3, 0.1, c.transition?.dur || 0.6)}${srow('Fade entrada', 'fi', 0, 5, 0.1, c.fadeIn || 0)}${srow('Fade saída', 'fo', 0, 5, 0.1, c.fadeOut || 0)}</section>
    <section><span class="sec">Cor e imagem <button class="link" data-x="autoColor">✦ Auto</button></span>
      ${c.enhance ? `${srow('Exposição', 'ex', -1, 1, 0.01, c.enhance.exposure || 0)}${srow('Contraste', 'co', -0.5, 0.8, 0.01, c.enhance.contrast ?? 0.25)}${srow('Saturação', 'sa', 0, 2, 0.01, c.enhance.saturation ?? 1)}${srow('Temperatura', 'te', -1, 1, 0.01, c.enhance.warmth || 0)}${srow('Ruído', 'dn', 0, 10, 0.1, c.enhance.denoise || 0)}
        <select id="look">${[['natural', 'Look natural'], ['broadcast', 'Look TV'], ['cinema', 'Look cinema'], ['vivid', 'Look vívido']].map(([v, l]) => `<option value="${v}" ${c.enhance.look === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <button class="btn sm" data-x="noColor">Tirar correção</button>` : '<span class="muted" style="font-size:12px">Sem correção. "Auto" analisa este clip e corrige luz, cor e ruído.</span>'}
      <label class="field"><span>LUT</span><select id="lut"><option value="">Nenhuma</option>${store.assets.filter(x => x.kind === 'lut').map(l => `<option value="${l.id}" ${c.lut === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" id="stab" ${c.stabilize ? 'checked' : ''}> Estabilizar</label>
      <label class="check"><input type="checkbox" id="ck" ${c.chroma ? 'checked' : ''}> Chroma key (ecrã verde/azul)</label>
      ${c.chroma ? `<div class="row"><input type="color" id="ckc" value="${c.chroma.color || '#00ff00'}"><span class="muted" style="font-size:12px">Cor a remover</span></div>${srow('Tolerância', 'cks', 0.01, 0.5, 0.01, c.chroma.similarity ?? 0.15)}${srow('Suavidade', 'ckb', 0, 0.3, 0.01, c.chroma.blend ?? 0.06)}` : ''}
      </section>` : ''}
    ${(a?.info?.audio || isAud) ? `<section><span class="sec">Áudio</span>
      ${srow('Volume', 'vol', 0, 2, 0.01, c.volume ?? 1, Math.round((c.volume ?? 1) * 100) + '%')}
      <label class="check"><input type="checkbox" id="mut" ${c.muted ? 'checked' : ''}> Sem som</label>
      <label class="check"><input type="checkbox" id="astudio" ${c.audioFx?.studio ? 'checked' : ''}> <b>Voz de estúdio</b> (IA: ruído, eco e sibilantes)</label>
      ${c.audioFx?.studio ? srow('Intensidade', 'asm', 0.3, 1, 0.05, c.audioFx.studioMix ?? 0.85, Math.round((c.audioFx.studioMix ?? 0.85) * 100) + '%') : ''}
      <label class="check"><input type="checkbox" id="adn" ${c.audioFx?.denoise ? 'checked' : ''}> Limpar ruído de fundo (simples)</label>
      <label class="check"><input type="checkbox" id="avo" ${c.audioFx?.voice ? 'checked' : ''}> Realçar voz (compressor)</label>
      <select id="aeq"><option value="">Equalização: nenhuma</option>${[['warm', 'Voz quente'], ['bright', 'Voz brilhante'], ['phone', 'Efeito telefone']].map(([v, l]) => `<option value="${v}" ${c.audioFx?.eq === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      ${isAud ? `${srow('Fade entrada', 'fi', 0, 10, 0.1, c.fadeIn || 0)}${srow('Fade saída', 'fo', 0, 10, 0.1, c.fadeOut || 0)}` : ''}
      ${syncTargets(c).length ? `<label class="field"><span>Sincronizar pelo som com</span><select id="syncWith"><option value="">Escolher clip…</option>${syncTargets(c).map(o => `<option value="${o.c.id}">${esc(assetById(o.c.assetId)?.name || 'clip')} · ${fmtT(o.c.start, 1)}</option>`).join('')}</select></label>` : ''}
      ${isAud ? `<button class="btn sm" data-x="beats">${P.beatGrid?.clipId === c.id ? `Ritmo: ${P.beatGrid.bpm} BPM · ${P.beatGrid.times.length} batidas` : 'Detetar ritmo (batidas)'}</button>
        ${P.beatGrid?.clipId === c.id ? `<div class="row"><select id="beatEvery">${[[1, 'Cortar a cada batida'], [2, 'A cada 2 batidas'], [4, 'A cada compasso (4)'], [8, 'A cada 2 compassos']].map(([v, l]) => `<option value="${v}" ${v === 2 ? 'selected' : ''}>${l}</option>`).join('')}</select><button class="btn sm primary" data-x="beatCut">Cortar ao ritmo</button></div><button class="link" data-x="beatClear">Esconder batidas</button>
        <span class="hint">Reposiciona os clips da pista de vídeo principal para que cada corte caia numa batida (a partir do início da música). As batidas também servem de pontos magnéticos.</span>` : ''}` : ''}</section>` : ''}
  </div>`;
  box.scrollTop = scroll;
  const set = fn => live(fn);
  const T = () => (c.transform ||= {});
  bindKf(box, c, false);
  for (const k of ['l', 'r', 't', 'b']) bindSrow(box, 'c' + k, v => set(() => { const cr = c.crop ||= {}, o = { l: 'r', r: 'l', t: 'b', b: 't' }[k]; cr[k] = Math.min(v, 0.95 - (cr[o] || 0)); keepAngleCrop(c); }));
  bindSrow(box, 'rfo', v => set(() => (c.reframe ||= { mode: 'auto' }).offset = v));
  bindSrow(box, 'trd', v => set(() => { if (c.transition) c.transition.dur = v; }));
  bindSrow(box, 'fi', v => set(() => c.fadeIn = v)); bindSrow(box, 'fo', v => set(() => c.fadeOut = v));
  bindSrow(box, 'vol', v => set(() => c.volume = v), v => Math.round(v * 100) + '%');
  const E = () => c.enhance;
  bindSrow(box, 'ex', v => set(() => E().exposure = v)); bindSrow(box, 'co', v => set(() => E().contrast = v)); bindSrow(box, 'sa', v => set(() => E().saturation = v));
  bindSrow(box, 'te', v => set(() => E().warmth = v)); bindSrow(box, 'dn', v => set(() => E().denoise = v));
  for (const cs of ['ckc']) { const i = $('#' + cs, box); if (i) i.oninput = () => set(() => c.chroma.color = i.value); }
  bindSrow(box, 'cks', v => set(() => c.chroma.similarity = v)); bindSrow(box, 'ckb', v => set(() => c.chroma.blend = v));
  const segBind = (id, fn) => { const s2 = $('#' + id, box); if (s2) s2.onclick = e => { const b = e.target.closest('button'); if (b) mutate(() => fn(b.dataset.v)); }; };
  segBind('spd', v => { const old = c.speed || 1, nv = Number(v); c.speed = nv; void old; });
  segBind('fit', v => c.fit = v);
  segBind('imgCorner', v => { c.fit = 'fit'; c.crop = null; c.keyframes = null; c.transform = cornerTransform(v, c.transform?.scale && c.transform.scale < 0.6 ? c.transform.scale : LOGO_SCALE, P.width, P.height); });
  const imgDur = $('#imgDur', box);
  if (imgDur) imgDur.onchange = () => { const v = Math.max(0.5, Number(imgDur.value) || 4); setImageDur(t, c, v); };
  segBind('rfm', v => { c.reframe = { ...(c.reframe || {}), mode: v }; if (v === 'auto' && !a?.hasTrack) requestTrack(a); });
  segBind('rfp', v => c.reframe.prefer = v);
  const chk = (id, fn) => { const i = $('#' + id, box); if (i) i.onchange = () => mutate(() => fn(i.checked)); };
  chk('rev', v => c.reverse = v); chk('frz', v => c.freeze = v); chk('stab', v => c.stabilize = v); chk('mut', v => c.muted = v);
  chk('adn', v => (c.audioFx ||= {}).denoise = v); chk('avo', v => (c.audioFx ||= {}).voice = v);
  chk('astudio', v => (c.audioFx ||= {}).studio = v); chk('smooth', v => c.smooth = v);
  bindSrow(box, 'asm', v => set(() => c.audioFx.studioMix = v), v => Math.round(v * 100) + '%');
  chk('bfaces', v => { c.blur = { ...(c.blur || {}), faces: v }; if (v && !a?.hasTrack) requestTrack(a); });
  for (const i of $$('[data-bobj]', box)) i.onchange = () => mutate(() => { const o = new Set(c.blur?.objects || []); i.checked ? o.add(i.dataset.bobj) : o.delete(i.dataset.bobj); c.blur = { ...(c.blur || {}), objects: [...o] }; });
  segBind('mcang', v => { addCut(P.multicam, c.start, Number(v)); rebuildProgram(P); });
  bindFollow(box, c);
  const sw = $('#syncWith', box); if (sw) sw.onchange = () => syncClip(c, sw.value);
  chk('ck', v => c.chroma = v ? { color: '#00ff00', similarity: 0.15, blend: 0.06 } : null);
  const selc = (id, fn) => { const i = $('#' + id, box); if (i) i.onchange = () => mutate(() => fn(i.value)); };
  selc('blend', v => c.blend = v === 'normal' ? null : v);
  selc('mshape', v => c.mask = v ? { shape: v, x: 0.2, y: 0.15, w: 0.6, h: 0.7, feather: v === 'ellipse' ? 0.03 : 0, ...(c.mask?.points ? { points: c.mask.points } : {}) } : null);
  const M = () => c.mask;
  bindSrow(box, 'mx', v => set(() => M().x = v - M().w / 2)); bindSrow(box, 'my', v => set(() => M().y = v - M().h / 2));
  bindSrow(box, 'mw', v => set(() => { const cx = M().x + M().w / 2; M().w = v; M().x = cx - v / 2; })); bindSrow(box, 'mh', v => set(() => { const cy = M().y + M().h / 2; M().h = v; M().y = cy - v / 2; }));
  bindSrow(box, 'mf', v => set(() => M().feather = v));
  chk('minv', v => M().invert = v);
  selc('trn', v => c.transition = v === 'none' ? null : { type: v, dur: c.transition?.dur || 0.6 });
  selc('anIn', v => setAnim(c, 'in', v)); selc('anOut', v => setAnim(c, 'out', v)); selc('anLoop', v => setAnim(c, 'loop', v));
  bindSrow(box, 'anid', v => set(() => { if (c.anim) c.anim.inDur = v; })); bindSrow(box, 'anod', v => set(() => { if (c.anim) c.anim.outDur = v; }));
  selc('look', v => E().look = v); selc('lut', v => c.lut = v || null); selc('aeq', v => (c.audioFx ||= {}).eq = v || null);
  box.onclick = async e => {
    const cmd = e.target.closest('[data-cmd]'); if (cmd) return command(cmd.dataset.cmd);
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'pip') mutate(() => { c.fit = 'fill'; c.transform = { scale: 0.3, x: 0.32, y: 0.3 }; });
    if (x === 'splitL') mutate(() => { c.fit = 'fit'; c.reframe = null; c.transform = { scale: 1, x: -0.25 }; c.crop = halfCrop(a?.info?.displayWidth || a?.info?.width || P.width, a?.info?.height || P.height, P.width, P.height); keepAngleCrop(c); });
    if (x === 'splitR') mutate(() => { c.fit = 'fit'; c.reframe = null; c.transform = { scale: 1, x: 0.25 }; c.crop = halfCrop(a?.info?.displayWidth || a?.info?.width || P.width, a?.info?.height || P.height, P.width, P.height); keepAngleCrop(c); });
    if (x === 'reset') mutate(() => { c.transform = {}; c.crop = null; c.opacity = 1; c.keyframes = null; c.fit = 'fill'; keepAngleCrop(c); });
    if (x === 'cropClear') mutate(() => { c.crop = null; keepAngleCrop(c); });
    if (x === 'imgToEnd') setImageDur(t, c, Math.max(0.5, duration() - c.start));
    if (x === 'kbIn') mutate(() => { c.keyframes = { scale: [{ t: 0, v: 1 }, { t: r3(len(c)), v: 1.18 }] }; });
    if (x === 'kbOut') mutate(() => { c.keyframes = { scale: [{ t: 0, v: 1.18 }, { t: r3(len(c)), v: 1 }] }; });
    if (x === 'kfClear') mutate(() => { c.keyframes = null; });
    if (x === 'animTab') setLeftTab('anim');
    if (x === 'track') requestTrack(a);
    if (x === 'drawMask') drawMask(c);
    if (x === 'trackObj') pickObject(c, a);
    if (x === 'beats') detectClipBeats(c, a);
    if (x === 'beatClear') mutate(() => P.beatGrid = null);
    if (x === 'beatCut') cutToBeats(Number($('#beatEvery', box).value) || 2);
    const dob = e.target.closest('[data-delobj]'); if (dob && await confirmDlg('Apagar seguimento', 'O objeto deixa de ser desfocado ou seguido nos clips que o usam.', 'Apagar', true)) { await api(`/api/assets/${a.id}/objtrack/${dob.dataset.delobj}`, { method: 'DELETE' }); await loadAssets(); mutate(() => { if (c.blur?.objects) c.blur.objects = c.blur.objects.filter(o => o !== dob.dataset.delobj); }); }
    if (x === 'noColor') mutate(() => c.enhance = null);
    if (x === 'autoColor') {
      toast('A analisar a imagem do clip…');
      try { const an = await api(`/api/assets/${a.id}/enhance/analyze`, { method: 'POST' }); mutate(() => { c.enhance = { ...an.recommended, target: 'source', fps: 'source', stabilize: false }; }); toast(`Correção aplicada${an.issues?.length ? ': ' + an.issues.map(i => i.t.toLowerCase()).join(', ') : ''}`); }
      catch (err) { toast(err.message, true); }
    }
    if (x === 'detach') mutate(() => {
      let at = P.tracks.find(tt => tt.kind === 'audio' && !tt.role && !tt.locked && !tt.clips.some(o => o.start < end(c) && end(o) > c.start));
      if (!at) { at = { id: uid(), kind: 'audio', name: `Áudio ${P.tracks.filter(tt => tt.kind === 'audio').length + 1}`, clips: [] }; P.tracks.push(at); }
      at.clips.push({ id: uid(), assetId: c.assetId, start: c.start, in: c.in, out: c.out, speed: c.speed, volume: c.volume, group: c.group || (c.group = uid()) });
      c.muted = true;
    });
  };
}
function requestTrack(a) { if (!a) return; api(`/api/assets/${a.id}/track`, { method: 'POST' }).then(() => { kickJobs(); toast('A analisar rostos e zonas de interesse…'); }); }

function renderFxInspector(box, c, scroll) {
  const d = effectDef(c.fx);
  if (!d) { box.innerHTML = `<div class="insp"><section><span class="title">Efeito desconhecido</span><div class="actions"><button class="btn sm danger" data-cmd="delete">Apagar</button></div></section></div>`; box.onclick = e => { const b = e.target.closest('[data-cmd]'); if (b) command(b.dataset.cmd); }; return; }
  const pv = c.params || (c.params = {});
  box.innerHTML = `<div class="insp">
    <section><div class="row" style="justify-content:space-between"><span class="title">${esc(d.label)}</span><label class="switch" title="${c.off ? 'Ligar' : 'Desligar'} o efeito"><input type="checkbox" id="fxOn" ${c.off ? '' : 'checked'} aria-label="Efeito ligado"><span></span></label></div>
      <span class="muted" style="font-size:12px">${esc(FX_GROUPS.find(g => g[0] === d.group)?.[1] || '')} · início ${fmtTC(c.start, P.fps)} · duração ${fmtT(c.dur, 1)}</span>
      <div class="actions"><button class="btn sm" data-cmd="split">Dividir</button><button class="btn sm" data-cmd="dup">Duplicar</button><button class="btn sm danger" data-cmd="delete">Apagar</button></div></section>
    <section><span class="sec">Afinação</span>
      ${srowK('Intensidade', 'fxAmt', 'amount', c, true)}${kfBar(c, true)}
      ${d.params.map(p => p.options ? `<div class="fxopt"><span class="muted">${esc(p.label)}</span><div class="seg small" data-fxo="${p.k}">${p.options.map((o, i) => `<button data-v="${i}" class="${Math.round(pv[p.k] ?? p.def) === i ? 'on' : ''}">${esc(o)}</button>`).join('')}</div></div>`
        : srow(esc(p.label), `fxp_${p.k}`, p.min, p.max, p.step, pv[p.k] ?? p.def)).join('')}
      <button class="btn sm ${fxCompare ? 'on' : ''}" id="fxCmp" style="width:100%;margin-top:6px" aria-pressed="${fxCompare}">${fxCompare ? 'A ver o original — clica para voltar' : 'Comparar com o original'}</button>
      ${d.approx ? '<span class="hint">No visor este efeito é aproximado. Usa «Fotograma exato» para ver o resultado final.</span>' : ''}</section>
    <section><span class="sec">Tempo</span>
      ${srow('Duração', 'fxDur', 0.2, Math.max(30, Math.ceil(duration() + 5)), 0.1, c.dur)}
      <div class="actions"><button class="btn sm" data-x="fxFit">Ajustar ao vídeo por baixo</button><button class="btn sm" data-x="fxAll">Todo o vídeo</button></div>
      <span class="hint">Aplica-se a tudo o que está nas pistas de vídeo durante este tempo; os textos e as legendas ficam por cima, sem efeito.</span></section>
  </div>`;
  box.scrollTop = scroll;
  bindKf(box, c, true);
  for (const p of d.params) if (!p.options) bindSrow(box, `fxp_${p.k}`, v => live(() => pv[p.k] = v), v => v.toFixed(2));
  for (const g of $$('[data-fxo]', box)) g.onclick = e => { const b = e.target.closest('button'); if (b) mutate(() => { pv[g.dataset.fxo] = Number(b.dataset.v); }); };
  bindSrow(box, 'fxDur', v => live(() => c.dur = v));
  $('#fxOn', box).onchange = e => mutate(() => { c.off = !e.target.checked || undefined; });
  $('#fxCmp', box).onclick = () => { fxCompare = !fxCompare; renderInspector(); renderStage(); };
  box.onclick = e => {
    const cmd = e.target.closest('[data-cmd]'); if (cmd) return command(cmd.dataset.cmd);
    const x = e.target.closest('[data-x]')?.dataset.x;
    if (x === 'fxAll') mutate(() => { c.start = 0; c.dur = r3(Math.max(0.5, duration())); });
    if (x === 'fxFit') { // o(s) clip(s) de vídeo que estão por baixo do meio do efeito
      const mid = c.start + c.dur / 2, under = P.tracks.filter(t => t.kind === 'video').flatMap(t => t.clips).filter(v => v.start <= mid && end(v) > mid);
      if (!under.length) return toast('Não há vídeo por baixo deste efeito', true);
      mutate(() => { c.start = r3(Math.min(...under.map(v => v.start))); c.dur = r3(Math.max(...under.map(end)) - c.start); });
    }
  };
}
function renderTextInspector(box, c, scroll) {
  const s = c.style || (c.style = {});
  box.innerHTML = `<div class="insp">
    <section><span class="title">Texto</span><textarea id="txt" rows="3">${esc(c.text)}</textarea>
      <div class="actions"><button class="btn sm" data-cmd="dup">Duplicar</button><button class="btn sm danger" data-cmd="delete">Apagar</button></div></section>
    <section><span class="sec">Estilo</span>
      ${srow('Tamanho', 'ts', 16, 240, 1, s.size || 72)}
      <div class="seg small" id="tw">${[['medium', 'Normal'], ['bold', 'Negrito'], ['black', 'Pesado']].map(([v, l]) => `<button data-v="${v}" class="${(s.weight || 'bold') === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="grid2"><label class="field"><span>Cor</span><input type="color" id="tc2" value="${(s.color || '#ffffff').slice(0, 7)}"></label><label class="field"><span>Contorno</span><input type="color" id="tsc" value="${(s.strokeColor || '#000000').slice(0, 7)}"></label></div>
      ${srow('Contorno', 'tst', 0, 14, 1, s.stroke || 0)}
      <label class="check"><input type="checkbox" id="tbox" ${s.box ? 'checked' : ''}> Caixa de fundo</label>
      ${s.box ? `<label class="field"><span>Cor da caixa</span><input type="color" id="tbc" value="${(s.boxColor || '#000000').slice(0, 7)}"></label>` : ''}
      <label class="check"><input type="checkbox" id="tup" ${s.uppercase ? 'checked' : ''}> MAIÚSCULAS</label>
      <label class="field"><span>Fonte (nome do sistema, opcional)</span><input type="text" id="tf" value="${esc(s.font || '')}" placeholder="ex.: Futura-Bold, Georgia-Italic" list="fontList"></label>
      <datalist id="fontList">${['Helvetica-Bold', 'Futura-Bold', 'Avenir-Black', 'Georgia-Italic', 'Menlo-Bold', 'GillSans-Bold', 'Didot-Bold', 'Impact', 'AmericanTypewriter-Bold', 'Rockwell-Bold'].map(f => `<option value="${f}">`).join('')}${store.assets.filter(a => a.kind === 'font').map(f => `<option value="${esc(f.name.replace(/\.[^.]+$/, ''))}">`).join('')}</datalist></section>
    <section><span class="sec">Posição e tempo</span>
      ${srow('Horizontal', 'tx', 0, 1, 0.01, c.pos?.x ?? 0.5)}${srow('Vertical', 'ty', 0, 1, 0.01, c.pos?.y ?? 0.5)}
      ${srow('Duração', 'td', 0.3, 30, 0.1, c.dur)}
      <select id="tan">${ANIMS.map(([v, l]) => `<option value="${v}" ${(c.anim || 'fade') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></section>
    ${followSection(c)}
  </div>`;
  box.scrollTop = scroll;
  $('#txt', box).oninput = e => live(() => c.text = e.target.value);
  bindSrow(box, 'ts', v => live(() => s.size = v)); bindSrow(box, 'tst', v => live(() => s.stroke = v));
  bindSrow(box, 'tx', v => live(() => (c.pos ||= {}).x = v)); bindSrow(box, 'ty', v => live(() => (c.pos ||= {}).y = v)); bindSrow(box, 'td', v => live(() => c.dur = v));
  $('#tc2', box).oninput = e => live(() => s.color = e.target.value); $('#tsc', box).oninput = e => live(() => s.strokeColor = e.target.value);
  if ($('#tbc', box)) $('#tbc', box).oninput = e => live(() => s.boxColor = e.target.value + 'C8');
  $('#tbox', box).onchange = e => mutate(() => s.box = e.target.checked); $('#tup', box).onchange = e => mutate(() => s.uppercase = e.target.checked);
  $('#tf', box).onchange = e => mutate(() => s.font = e.target.value.trim());
  $('#tan', box).onchange = e => mutate(() => c.anim = e.target.value);
  bindFollow(box, c);
  $('#tw', box).onclick = e => { const b = e.target.closest('button'); if (b) mutate(() => s.weight = b.dataset.v); };
  box.onclick = e => { const cmd = e.target.closest('[data-cmd]'); if (cmd) command(cmd.dataset.cmd); };
}

function renderProjectInspector(box, scroll) {
  const brands = store.brands;
  box.innerHTML = `<div class="insp">
    <section><span class="sec">Projeto</span>
      <div class="grid2"><label class="field"><span>Largura</span><input type="number" id="pw" value="${P.width}" step="2"></label><label class="field"><span>Altura</span><input type="number" id="phh" value="${P.height}" step="2"></label></div>
      <div class="actions">${[['16:9', 1920, 1080], ['9:16', 1080, 1920], ['1:1', 1080, 1080], ['4:5', 1080, 1350], ['4K', 3840, 2160]].map(([l, w, hh]) => `<button class="btn sm ${P.width === w && P.height === hh ? 'primary' : ''}" data-fmt="${w}x${hh}">${l}</button>`).join('')}</div>
      <div class="grid2"><label class="field"><span>FPS</span><select id="pfps">${[24, 25, 30, 50, 60].map(f => `<option ${P.fps === f ? 'selected' : ''}>${f}</option>`).join('')}</select></label><label class="field"><span>Fundo</span><input type="color" id="pbg" value="${P.bg || '#000000'}"></label></div>
      <label class="check"><input type="checkbox" id="pduck" ${P.duck !== false ? 'checked' : ''}> Baixar a música quando há fala</label>
      ${P.duck !== false ? `<div class="seg small" id="pduckl">${[['light', 'Pouco'], ['medium', 'Médio'], ['strong', 'Muito']].map(([v, l]) => `<button data-v="${v}" class="${(P.duckLevel || 'medium') === v ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}
      <label class="field"><span>Gama dinâmica</span><select id="phdr"><option value="">SDR Rec.709 (normal)</option><option value="hlg" ${P.hdr === 'hlg' ? 'selected' : ''}>HDR HLG (TV, YouTube)</option><option value="pq" ${P.hdr === 'pq' ? 'selected' : ''}>HDR10 (PQ)</option></select></label>
      ${P.hdr ? '<span class="hint">Exporta em HEVC 10 bits Rec.2100. Clips SDR são convertidos para HDR; os gráficos ficam no branco de referência (203 nits).</span>' : usedAssets().some(x => x.info?.hdr) ? '<span class="hint">Há clips HDR neste projeto: na exportação SDR são convertidos com mapeamento de tons.</span>' : ''}
      <span class="hint">Duração: ${fmtT(duration(), 1)} · ${((n) => `${n} ${n === 1 ? "clip" : "clips"}`)(P.tracks.reduce((s, t) => s + t.clips.length, 0))}</span></section>
    <section id="wsSec" hidden><span class="sec">Equipa</span><label class="field"><span>Espaço de trabalho</span><select id="pws"></select></label><span class="hint">Quem pertence a este espaço (e às subequipas acima dele) pode ver ou editar o projeto, conforme o papel.</span></section>
    <section><span class="sec">Marca</span>
      ${brands.length ? `<div class="row"><select id="pbrand"><option value="">Escolher marca…</option>${brands.map(b => `<option value="${b.id}" ${P.brandId === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select><button class="btn sm" id="applyBrand">Aplicar</button></div><span class="hint">Insere introdução, final, logótipo, música e estilo de legendas da marca.</span>` : '<span class="muted" style="font-size:12px">Cria identidades de cliente em <a class="link" href="#/brands">Marcas</a>.</span>'}</section>
    <section><span class="sec">Marcadores <button class="link" data-cmd="marker">+ no cursor</button></span>
      ${(P.markers || []).length ? P.markers.sort((a, b) => a.t - b.t).map(m => `<div class="row"><button class="link" data-seek="${m.t}">${fmtT(m.t, 1)}</button><input type="text" data-mk="${m.id}" value="${esc(m.label || '')}" placeholder="Nota"><button class="x-btn" data-mkdel="${m.id}" aria-label="Apagar marcador">×</button></div>`).join('') : '<span class="muted" style="font-size:12px">Sem marcadores. Tecla M para criar.</span>'}</section>
    <section><span class="sec">Comentários de revisão</span>
      ${(P.comments || []).map(cm => `<div class="comment ${cm.resolved ? 'done' : ''}"><div class="ct"><button class="link" data-seek="${cm.t}">${fmtT(cm.t, 1)}</button><b>${esc(cm.author || 'Dono')}</b><span>${new Date(cm.createdAt).toLocaleString('pt-PT')}</span><span class="spacer"></span><button class="link" data-res="${cm.id}">${cm.resolved ? 'Reabrir' : 'Resolver'}</button></div>${esc(cm.text)}</div>`).join('')}
      <div class="row"><input type="text" id="newCm" placeholder="Comentário em ${fmtT(playhead, 1)}…"><button class="btn sm" id="addCm">Adicionar</button></div></section>
  </div>`;
  box.scrollTop = scroll;
  const num = (id, fn) => { $('#' + id, box).onchange = e => mutate(() => fn(e.target.value)); };
  num('pw', v => P.width = Math.max(2, Math.round(Number(v) / 2) * 2)); num('phh', v => P.height = Math.max(2, Math.round(Number(v) / 2) * 2));
  num('pfps', v => P.fps = Number(v)); num('pbg', v => P.bg = v);
  $('#pduck', box).onchange = e => mutate(() => P.duck = e.target.checked);
  if ($('#pduckl', box)) $('#pduckl', box).onclick = e => { const b = e.target.closest('button'); if (b) mutate(() => P.duckLevel = b.dataset.v); };
  $('#phdr', box).onchange = e => mutate(() => P.hdr = e.target.value || null);
  api('/api/workspaces').then(ws => { if (!ws.length || !$('#wsSec', box)) return; $('#wsSec', box).hidden = false; $('#pws', box).innerHTML = `<option value="">Nenhum (só o dono)</option>` + ws.map(w => `<option value="${w.id}" ${P.workspaceId === w.id ? 'selected' : ''}>${esc(w.name)}</option>`).join(''); $('#pws', box).onchange = e => mutate(() => P.workspaceId = e.target.value || null, { render: false }); }).catch(() => { });
  box.onclick = async e => {
    const f = e.target.closest('[data-fmt]'); if (f) { const [w, hh] = f.dataset.fmt.split('x').map(Number); mutate(() => { P.width = w; P.height = hh; for (const t of P.tracks) for (const c of t.clips) if (t.kind === 'video' && (w / hh) !== (16 / 9) && !c.reframe) c.reframe = { mode: 'auto' }; }); const need = usedAssets().filter(a => a?.kind === 'video' && !a.hasTrack); if (need.length && w < hh) need.forEach(requestTrack); }
    const sk = e.target.closest('[data-seek]'); if (sk) seek(Number(sk.dataset.seek));
    const md = e.target.closest('[data-mkdel]'); if (md) mutate(() => P.markers = P.markers.filter(m => m.id !== md.dataset.mkdel));
    const rs = e.target.closest('[data-res]'); if (rs) mutate(() => { const cm = P.comments.find(x => x.id === rs.dataset.res); cm.resolved = !cm.resolved; });
    if (e.target.id === 'addCm') { const v = $('#newCm', box).value.trim(); if (v) mutate(() => (P.comments ||= []).push({ id: uid(), t: playhead, text: v, author: store.me?.name || 'Dono', createdAt: Date.now(), resolved: false })); }
    if (e.target.id === 'applyBrand') { const bid = $('#pbrand', box).value; if (!bid) return; if (!(await saveOrStop())) return; undo.push(JSON.stringify(P)); P = await api(`/api/projects/${P.id}/apply-brand`, { method: 'POST', body: { brandId: bid } }); renderAll(); toast('Marca aplicada (podes desfazer com ⌘Z)'); }
    const cmd = e.target.closest('[data-cmd]'); if (cmd) command(cmd.dataset.cmd);
  };
  box.oninput = e => { if (e.target.dataset.mk) { const m = P.markers.find(x => x.id === e.target.dataset.mk); if (m) { m.label = e.target.value; scheduleSave(); } } };
}

// ---------- linha de tempo ----------
const TRACK_H = { video: 62, audio: 50, text: 34, fx: 34 };
function orderedTracks() { // visual: texto em cima, vídeo (camada mais alta primeiro), áudio em baixo
  const v = P.tracks.filter(t => t.kind === 'video').reverse(), tx = P.tracks.filter(t => t.kind === 'text'), fx = P.tracks.filter(t => t.kind === 'fx'), au = P.tracks.filter(t => t.kind === 'audio');
  return [...tx, ...fx, ...v, ...au];
}
function renderTimeline() {
  const inner = $('#tlInner', el); if (!inner) return;
  const D = Math.max(duration() + 20, 60);
  const W = D * zoom;
  inner.style.width = W + 'px';
  // régua
  const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find(s => s * zoom >= 70) || 600;
  let rh = '';
  for (let t = 0; t <= D; t += step) rh += `<div class="tick" style="left:${t * zoom}px">${fmtT(t)}</div>`;
  if (step >= 1) for (let t = step / 2; t <= D; t += step) rh += `<div class="tick minor" style="left:${t * zoom}px"></div>`;
  if (P.beatGrid?.times?.length && zoom * 60 / (P.beatGrid.bpm || 120) > 5) { const down = new Set(P.beatGrid.down || []); for (const b of P.beatGrid.times) rh += `<div class="beat ${down.has(b) ? 'down' : ''}" style="left:${b * zoom}px"></div>`; }
  for (const m of P.markers || []) rh += `<div class="mk" data-mk="${m.id}" style="left:${m.t * zoom}px" title="${esc(m.label || 'Marcador')} — ${fmtT(m.t, 1)}"></div>`;
  for (const c of (P.comments || []).filter(c => !c.resolved)) rh += `<div class="cm" style="left:${c.t * zoom}px" title="${esc(c.text)}"></div>`;
  $('#ruler', el).innerHTML = rh;
  const ord = orderedTracks();
  $('#heads', el).innerHTML = `<div class="ruler-pad"></div>` + ord.map(t => `<div class="thead" style="height:${TRACK_H[t.kind]}px" data-track="${t.id}" data-kind="${t.kind}">
    <span class="tn" title="${esc(t.name)}">${esc(t.name)}</span>
    ${t.kind === 'audio' ? `<button class="icon-btn ${t.role === 'music' ? 'on' : ''}" data-th="music" title="Pista de música (baixa quando há fala)">${ICON.music}</button>` : ''}
    ${!timed(t) ? `<button class="icon-btn ${t.muted ? 'on' : ''}" data-th="mute" title="${t.muted ? 'Ligar som' : 'Silenciar pista'}">${t.muted ? ICON.mute : ICON.vol}</button>` : ''}
    ${t.kind !== 'audio' ? `<button class="icon-btn ${t.hidden ? 'on' : ''}" data-th="hide" title="${t.hidden ? 'Mostrar' : 'Esconder'} pista">${t.hidden ? ICON.eyeoff : ICON.eye}</button>` : ''}
    <button class="icon-btn ${t.locked ? 'on' : ''}" data-th="lock" title="${t.locked ? 'Desbloquear' : 'Bloquear'} pista">${t.locked ? ICON.lock : ICON.unlock}</button></div>`).join('');
  $('#tracks', el).innerHTML = ord.map(t => `<div class="track ${t.kind} ${t.locked ? 'locked' : ''}" data-track="${t.id}" style="height:${TRACK_H[t.kind]}px">${t.clips.map(c => clipHTML(t, c)).join('')}</div>`).join('');
  // formas de onda
  for (const w of $$('[data-cw]', el)) {
    const [aid, cin, cout] = w.dataset.cw.split('|');
    getWave(aid).then(peaks => { const a = Math.floor(Number(cin) * 50), b = Math.ceil(Number(cout) * 50); w.innerHTML = waveSVG(peaks.slice(a, b), Math.max(20, Math.round(w.clientWidth || 200)), 40); });
  }
  placePlayhead();
}
function clipHTML(t, c) {
  if (t.kind === 'fx') return `<div class="clip fx ${sel.has(c.id) ? 'sel' : ''} ${c.off ? 'off' : ''}" data-clip="${c.id}" style="left:${c.start * zoom}px;width:${Math.max(4, c.dur * zoom)}px" title="${esc(fxLabel(c.fx))}${c.off ? ' (desligado)' : ''}"><div class="eh l"></div><div class="cl">✦ ${esc(fxLabel(c.fx))}</div>${kfMarks(c)}<div class="eh r"></div></div>`;
  if (t.kind === 'text') return `<div class="clip text ${sel.has(c.id) ? 'sel' : ''}" data-clip="${c.id}" style="left:${c.start * zoom}px;width:${Math.max(4, c.dur * zoom)}px"><div class="eh l"></div><div class="cl">T · ${esc(c.text.split('\n')[0])}</div><div class="eh r"></div></div>`;
  const a = assetById(c.assetId); const sp = c.speed || 1;
  const w = Math.max(4, len(c) * zoom);
  const kind = t.kind === 'audio' ? 'audio' : a?.kind === 'image' ? 'image' : 'video';
  let bg = '';
  if (kind === 'video' && a?.filmstrip && a.info?.duration) bg = `background-image:url(/api/assets/${a.id}/filmstrip);background-size:${a.info.duration / sp * zoom}px 100%;background-position:${-c.in / sp * zoom}px 0;background-repeat:no-repeat`;
  if (kind === 'image' && a?.thumb) bg = `background-image:url(/api/assets/${a.id}/thumb)`;
  const tags = [sp !== 1 ? `${sp}×` : '', c.reverse ? '⟲' : '', c.freeze ? '❚❚' : '', c.enhance ? '✦' : '', c.chroma ? 'CK' : '', c.reframe?.mode === 'auto' ? '⌖' : '', c.muted && kind !== 'audio' ? '🔇' : ''].filter(Boolean);
  return `<div class="clip ${kind} ${t.role === 'music' ? 'music' : ''} ${sel.has(c.id) ? 'sel' : ''} ${c.muted ? 'muted' : ''}" data-clip="${c.id}" style="left:${c.start * zoom}px;width:${w}px;${bg}">
    ${kind === 'audio' || (kind === 'video' && t.kind === 'audio') ? `<div class="cw" data-cw="${c.assetId}|${c.in}|${c.out}"></div>` : ''}
    ${c.transition ? `<div class="trn" style="width:${Math.min(w, (c.transition.dur || 0.5) * zoom)}px"></div>` : ''}
    ${c.fadeIn ? `<div class="fdi" style="width:${Math.min(w, c.fadeIn * zoom)}px"></div>` : ''}${c.fadeOut ? `<div class="fdo" style="width:${Math.min(w, c.fadeOut * zoom)}px"></div>` : ''}
    <div class="eh l"></div><div class="cl">${esc(a?.name || '— em falta —')} ${tags.map(x => `<i>${x}</i>`).join('')}</div>
    ${c.group ? `<span class="grp" style="background:hsl(${parseInt(c.group.slice(0, 6), 16) % 360} 70% 60%)"></span>` : ''}${c.locked ? '<span class="lk">🔒</span>' : ''}${kfMarks(c)}<div class="eh r"></div></div>`;
}
const kfMarks = c => kfTimes(c.keyframes).map(t => `<span class="kfm" style="left:${t * zoom}px" aria-hidden="true"></span>`).join('');
function placePlayhead() { const ph = $('#ph', el); if (ph) ph.style.left = playhead * zoom + 'px'; }
const zoomToSlider = z => Math.round(Math.log(z / 4) / Math.log(400 / 4) * 100);
const sliderToZoom = v => 4 * Math.pow(100, v / 100);

function bindTimeline() {
  const scroll = $('#tlScroll', el), heads = $('#heads', el);
  $('#zoom', el).value = zoomToSlider(zoom);
  $('#zoom', el).oninput = e => setZoom(sliderToZoom(Number(e.target.value)));
  scroll.addEventListener('scroll', () => { heads.scrollTop = scroll.scrollTop; });
  scroll.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); const r = scroll.getBoundingClientRect(); const tAt = (e.clientX - r.left + scroll.scrollLeft) / zoom; setZoom(zoom * (e.deltaY < 0 ? 1.15 : 0.87)); scroll.scrollLeft = tAt * zoom - (e.clientX - r.left); } }, { passive: false });
  $('.tl-bar', el).onclick = e => { const b = e.target.closest('[data-cmd]'); if (b) command(b.dataset.cmd, b); };
  heads.onclick = e => {
    const b = e.target.closest('[data-th]'); if (!b) return;
    const t = P.tracks.find(x => x.id === b.closest('[data-track]').dataset.track);
    mutate(() => { if (b.dataset.th === 'mute') t.muted = !t.muted; if (b.dataset.th === 'hide') t.hidden = !t.hidden; if (b.dataset.th === 'lock') t.locked = !t.locked; if (b.dataset.th === 'music') t.role = t.role === 'music' ? undefined : 'music'; });
  };
  heads.ondblclick = e => { const th = e.target.closest('.thead'); if (!th || e.target.closest('button')) return; const t = P.tracks.find(x => x.id === th.dataset.track); import('../core.js').then(({ promptDlg }) => promptDlg('Nome da pista', t.name)).then(n => { if (n) mutate(() => t.name = n); }); };
  // redimensionar a área da linha de tempo
  $('#tlResize', el).onpointerdown = e => {
    const tl = $('#tl', el), y0 = e.clientY, h0 = tl.offsetHeight;
    const mv = ev => { tl.style.height = clamp(h0 - (ev.clientY - y0), 140, window.innerHeight * 0.7) + 'px'; fitStage(); };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };
  const inner = $('#tlInner', el);
  inner.addEventListener('pointerdown', onTlDown);
  // largar ficheiros da biblioteca ou do Finder
  inner.addEventListener('dragover', e => { e.preventDefault(); const tr = e.target.closest('.track'); $$('.track.drop', el).forEach(x => x !== tr && x.classList.remove('drop')); tr?.classList.add('drop'); });
  inner.addEventListener('dragleave', e => { if (!inner.contains(e.relatedTarget)) $$('.track.drop', el).forEach(x => x.classList.remove('drop')); });
  inner.addEventListener('drop', async e => {
    e.preventDefault(); $$('.track.drop', el).forEach(x => x.classList.remove('drop'));
    const r = inner.getBoundingClientRect(); const t = Math.max(0, (e.clientX - r.left) / zoom);
    const trackId = e.target.closest('.track')?.dataset.track;
    const fxId = e.dataTransfer.getData('text/nulls-fx');
    if (fxId) { const tk = P.tracks.find(x => x.id === trackId); return addEffect(fxId, t, tk?.kind === 'fx' ? trackId : ''); }
    const aid = e.dataTransfer.getData('text/nulls-asset');
    if (aid) return insertAsset(aid, t, trackId);
    if (e.dataTransfer.files.length) { const list = await uploadFiles([...e.dataTransfer.files]); let tt = t; for (const a of list) { if (!a?.id) continue; insertAsset(a.id, tt, trackId); tt += a.info?.duration || 4; } }
  });
  // largar no visor também insere no cursor
  $('#stageWrap', el).addEventListener('dragover', e => e.preventDefault());
  $('#stageWrap', el).addEventListener('drop', async e => { e.preventDefault(); const fxId = e.dataTransfer.getData('text/nulls-fx'); if (fxId) return addEffect(fxId, playhead); const aid = e.dataTransfer.getData('text/nulls-asset'); if (aid) return insertAsset(aid, playhead); if (e.dataTransfer.files.length) { const list = await uploadFiles([...e.dataTransfer.files]); for (const a of list) if (a?.id) insertAsset(a.id, playhead); } });
}
function setZoom(z) {
  const scroll = $('#tlScroll', el); const center = (scroll.scrollLeft + scroll.clientWidth / 2) / zoom;
  zoom = clamp(z, 4, 400); $('#zoom', el).value = zoomToSlider(zoom); renderTimeline();
  scroll.scrollLeft = center * zoom - scroll.clientWidth / 2;
}

function snapPoints(exclude) {
  const pts = [0, playhead, ...(P.markers || []).map(m => m.t), ...(P.beatGrid?.times || [])];
  for (const t of P.tracks) for (const c of t.clips) if (!exclude.has(c.id)) pts.push(c.start, tEnd(t, c));
  return pts;
}
function snapTo(v, pts) { if (!snap) return { v, hit: null }; const thr = 8 / zoom; let best = null; for (const p of pts) if (Math.abs(p - v) < thr && (best == null || Math.abs(p - v) < Math.abs(best - v))) best = p; return { v: best ?? v, hit: best }; }
function showSnap(t) { let s = $('.snapline', el); if (t == null) { s?.remove(); return; } if (!s) { s = h('<div class="snapline"></div>'); $('#tlInner', el).append(s); } s.style.left = t * zoom + 'px'; }

function onTlDown(e) {
  if (e.button !== 0) return;
  const inner = $('#tlInner', el), r = inner.getBoundingClientRect();
  const xToT = x => Math.max(0, (x - r.left) / zoom);
  const mk = e.target.closest('.mk');
  if (mk) { const m = P.markers.find(x => x.id === mk.dataset.mk); seek(m.t); return; }
  const clipEl = e.target.closest('.clip');
  if (!clipEl) { // régua/fundo: seek + scrub
    if (!e.shiftKey) { sel.clear(); renderInspector(); renderLeft(); }
    $$('.clip.sel', el).forEach(x => x.classList.toggle('sel', sel.has(x.dataset.clip)));
    const mv = ev => seek(xToT(ev.clientX));
    mv(e);
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    return;
  }
  const id = clipEl.dataset.clip; const { t, c } = findClip(id);
  if (e.shiftKey || e.metaKey) { if (sel.has(id)) sel.delete(id); else sel.add(id); }
  else if (!sel.has(id)) { sel.clear(); sel.add(id); }
  if (c.group) for (const tt of P.tracks) for (const cc of tt.clips) if (cc.group === c.group) sel.add(cc.id);
  $$('.clip', el).forEach(x => x.classList.toggle('sel', sel.has(x.dataset.clip)));
  renderInspector(); if (leftTab === 'trans' || leftTab === 'anim') renderLeft();
  if (t.locked || c.locked) return;
  const edge = e.target.classList.contains('eh') ? (e.target.classList.contains('l') ? 'l' : 'r') : null;
  const x0 = e.clientX; const before = JSON.stringify(P); let moved = false;
  const orig = new Map(); for (const sid of sel) { const f = findClip(sid); if (f.c) orig.set(sid, { start: f.c.start, in: f.c.in, out: f.c.out, dur: f.c.dur, track: f.t }); }
  const o = orig.get(id); const a = assetById(c.assetId); const sp = c.speed || 1;
  const maxOut = a?.kind === 'image' || timed(t) ? Infinity : (a?.info?.duration || c.out);
  const pts = snapPoints(new Set(sel));
  const followers = edge === 'r' && ripple ? t.clips.filter(x => x !== c && x.start >= tEnd(t, { ...c, ...o }) - 0.001).map(x => [x, x.start]) : [];
  const mv = ev => {
    let dt = (ev.clientX - x0) / zoom; if (Math.abs(ev.clientX - x0) > 2) moved = true; if (!moved) return;
    if (edge === 'l') {
      let ns = snapTo(o.start + dt, pts); showSnap(ns.hit); dt = ns.v - o.start;
      if (timed(t)) { dt = clamp(dt, -o.start, o.dur - 0.2); c.start = o.start + dt; c.dur = o.dur - dt; }
      else { const minIn = a?.kind === 'image' ? -Infinity : 0; dt = clamp(dt, Math.max(-o.start, (minIn - o.in) / sp), (o.out - o.in) / sp - 0.1); c.start = o.start + dt; if (a?.kind === 'image') c.out = o.out - dt * sp; else c.in = o.in + dt * sp; }
    } else if (edge === 'r') {
      const oe = timed(t) ? o.start + o.dur : o.start + (o.out - o.in) / sp;
      let ne = snapTo(oe + dt, pts); showSnap(ne.hit); dt = ne.v - oe;
      if (timed(t)) { c.dur = Math.max(0.2, o.dur + dt); dt = c.dur - o.dur; }
      else { c.out = clamp(o.out + dt * sp, o.in + 0.1, maxOut); dt = (c.out - o.out) / sp; }
      for (const [f, s0] of followers) f.start = s0 + dt;
    } else {
      // mover: o clip agarrado manda no snapping
      const cl = timed(t) ? o.dur : (o.out - o.in) / sp;
      let ns = snapTo(o.start + dt, pts), ne = snapTo(o.start + dt + cl, pts);
      if (ns.hit != null && (ne.hit == null || Math.abs(ns.v - (o.start + dt)) <= Math.abs(ne.v - (o.start + dt + cl)))) { dt = ns.v - o.start; showSnap(ns.hit); }
      else if (ne.hit != null) { dt = ne.v - cl - o.start; showSnap(ne.hit); } else showSnap(null);
      const minStart = Math.min(...[...orig.values()].map(v => v.start)); dt = Math.max(dt, -minStart);
      for (const [sid, ov] of orig) { const f = findClip(sid); if (f.c && !f.t.locked && !f.c.locked) f.c.start = ov.start + dt; }
      // mudar de pista (só com um clip)
      if (sel.size === 1) {
        const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.track');
        const nt = over && P.tracks.find(x => x.id === over.dataset.track);
        if (nt && nt !== findClip(id).t && nt.kind === t.kind && !nt.locked) { const cur = findClip(id).t; cur.clips = cur.clips.filter(x => x !== c); nt.clips.push(c); }
      }
    }
    renderTimeline(); renderStage(); updateTC();
  };
  const up = () => {
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); showSnap(null);
    if (moved) { undo.push(before); redo = []; scheduleSave(); renderAll(); }
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}

// ---------- comandos ----------
function insertAsset(aid, t, trackId) {
  const a = assetById(aid); if (!a) return;
  const d = a.kind === 'image' ? 4 : a.info?.duration || 4;
  mutate(() => {
    const wantKind = a.kind === 'audio' ? 'audio' : 'video';
    let tr = trackId && P.tracks.find(x => x.id === trackId && x.kind === wantKind && !x.locked);
    const free = x => !x.clips.some(c => c.start < t + d && end(c) > t);
    if (!tr) tr = P.tracks.find(x => x.kind === wantKind && !x.locked && !x.role && free(x)) || P.tracks.find(x => x.kind === wantKind && !x.locked && free(x));
    if (!tr) { tr = { id: uid(), kind: wantKind, name: `${wantKind === 'audio' ? 'Áudio' : 'Vídeo'} ${P.tracks.filter(x => x.kind === wantKind).length + 1}`, clips: [] }; if (wantKind === 'video') { const i = P.tracks.map(x => x.kind).lastIndexOf('video'); P.tracks.splice(i + 1, 0, tr); } else P.tracks.push(tr); }
    // em pista ocupada: insere e empurra (ripple) ou coloca no fim do clip sobreposto
    const hit = tr.clips.find(c => c.start <= t && end(c) > t);
    let start = t;
    if (hit) { start = end(hit); }
    if (ripple) for (const c of tr.clips) if (c.start >= start - 0.001) c.start += d;
    const clip = { id: uid(), assetId: aid, start, in: 0, out: d };
    if (wantKind === 'video' && Math.abs((a.info?.displayWidth || 1) / (a.info?.height || 1) - P.width / P.height) > 0.05 && a.kind === 'video') clip.reframe = { mode: P.height > P.width ? 'auto' : 'off' };
    if (P.height > P.width && a.kind === 'video' && !a.hasTrack) requestTrack(a);
    tr.clips.push(clip); sel = new Set([clip.id]);
  });
}
function addText(pr) {
  mutate(() => {
    let tr = P.tracks.find(x => x.kind === 'text' && !x.locked && !x.clips.some(c => c.start < pr.start + pr.dur && c.start + c.dur > pr.start));
    if (!tr) { tr = { id: uid(), kind: 'text', name: `Texto ${P.tracks.filter(x => x.kind === 'text').length + 1}`, clips: [] }; P.tracks.unshift(tr); }
    const c = { id: uid(), start: pr.start, dur: pr.dur, text: pr.text, style: pr.style, pos: pr.pos, anim: pr.anim };
    tr.clips.push(c); sel = new Set([c.id]);
  });
}
// muda a duração de uma imagem; com edição com deslocação, empurra o que vem a seguir na mesma pista
function setImageDur(tr, c, v) {
  mutate(() => {
    const old = end(c), d = v - len(c);
    c.out = r3(c.in + v * (c.speed || 1));
    if (c.keyframes?.scale?.length) { const k = c.keyframes.scale; k[k.length - 1].t = r3(v); }
    if (ripple && d) for (const x of tr.clips) if (x !== c && x.start >= old - 0.001) x.start = r3(Math.max(0, x.start + d));
  });
}
// acrescentar imagens: entre planos, por cima do vídeo ou como logótipo
async function openImageAdd() {
  const picked = new Set();
  const imgs = () => store.assets.filter(a => a.kind === 'image' && a.status === 'ready');
  const body = h(`<div class="imgadd">
    <div class="row"><span class="sec" style="flex:1">Imagens</span><button class="btn sm" data-pick>Escolher do Mac…</button><input type="file" accept="image/*,.heic" multiple hidden></div>
    <div class="imgadd-grid"></div>
    <span class="sec">Como aparece</span>
    <div class="seg col" data-mode>
      <button data-v="slide" class="on"><b>Entre planos</b><small>Ocupa o ecrã inteiro no cursor; o resto do vídeo anda para a frente.</small></button>
      <button data-v="over"><b>Por cima do vídeo</b><small>Tapa o vídeo durante a duração; o som continua.</small></button>
      <button data-v="logo"><b>Logótipo no canto</b><small>Pequena, num canto, por cima do vídeo. PNG transparente fica sem fundo.</small></button>
    </div>
    <div class="grid2"><label class="field"><span>Duração de cada imagem (s)</span><input type="number" data-dur min="0.5" step="0.5" value="4"></label>
      <div class="field" data-cornerf hidden><span>Canto</span><div class="seg small" data-corner>${[['tl', '↖'], ['tr', '↗'], ['bl', '↙'], ['br', '↘']].map(([v, l]) => `<button data-v="${v}" class="${v === 'tr' ? 'on' : ''}">${l}</button>`).join('')}</div></div></div>
    <label class="check" data-toendf hidden><input type="checkbox" data-toend checked> Até ao fim do vídeo</label>
    <label class="check" data-fitf><input type="checkbox" data-fit checked> Mostrar a imagem inteira (sem cortar)</label>
    <label class="check" data-kbf><input type="checkbox" data-kb> Zoom lento (Ken Burns)</label>
    <label class="field" data-trnf><span>Transição</span><select data-trn><option value="">Corte seco</option><option value="random">Aleatória (uma diferente em cada)</option>${trOptions('').replace('<option value="none">Corte seco</option>', '')}</select></label>
    <p class="hint" data-why></p>
  </div>`);
  const $b = s => body.querySelector(s);
  let mode = 'slide', corner = 'tr';
  const draw = () => {
    const list = imgs();
    $b('.imgadd-grid').innerHTML = list.map(a => `<label class="imgadd-it ${picked.has(a.id) ? 'on' : ''}" title="${esc(a.name)}"><input type="checkbox" data-id="${a.id}" ${picked.has(a.id) ? 'checked' : ''} aria-label="Escolher ${esc(a.name)}"><span style="background-image:url(/api/assets/${a.id}/thumb)"></span><small>${esc(a.name)}</small></label>`).join('') || '<p class="muted" style="margin:0;grid-column:1/-1">Ainda não tens imagens. Usa «Escolher do Mac…» ou arrasta-as para aqui.</p>';
    const n = picked.size;
    $b('[data-why]').textContent = n ? `${n} imagem${n > 1 ? 'ns' : ''} a partir de ${fmtTC(playhead, P.fps)}${n > 1 ? ', uma a seguir à outra' : ''}.` : 'Escolhe pelo menos uma imagem.';
    $b('[data-cornerf]').hidden = $b('[data-toendf]').hidden = mode !== 'logo';
    $b('[data-fitf]').hidden = $b('[data-kbf]').hidden = $b('[data-trnf]').hidden = mode === 'logo';
    $b('[data-dur]').disabled = mode === 'logo' && $b('[data-toend]').checked;
  };
  const add = async files => { const r = (await uploadFiles(files.filter(f => /^image\//.test(f.type) || /\.(heic|webp|png|jpe?g|gif|tiff?|bmp)$/i.test(f.name)))).filter(a => a?.id && a.kind === 'image'); r.forEach(a => picked.add(a.id)); draw(); };
  $b('[data-pick]').onclick = () => $b('input[type=file]').click();
  $b('input[type=file]').onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) add(f); };
  body.addEventListener('dragover', e => e.preventDefault());
  body.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); if (e.dataTransfer.files.length) add([...e.dataTransfer.files]); });
  body.addEventListener('change', e => { const id = e.target.dataset.id; if (id) { e.target.checked ? picked.add(id) : picked.delete(id); } draw(); });
  $b('[data-mode]').onclick = e => { const b = e.target.closest('button'); if (!b) return; mode = b.dataset.v; for (const x of $b('[data-mode]').children) x.classList.toggle('on', x === b); draw(); };
  $b('[data-corner]').onclick = e => { const b = e.target.closest('button'); if (!b) return; corner = b.dataset.v; for (const x of $b('[data-corner]').children) x.classList.toggle('on', x === b); };
  const sel0 = selectedClip(); if (sel0 && assetById(sel0.c.assetId)?.kind === 'image') picked.add(sel0.c.assetId);
  draw();
  const ok = await modal({ title: 'Acrescentar imagem', width: 560, body, actions: [{ label: 'Cancelar', value: false }, { label: 'Acrescentar', primary: true, onClick: () => picked.size ? true : (toast('Escolhe pelo menos uma imagem.', true), false) }] });
  if (!ok) return;
  const order = imgs().map(a => a.id).filter(id => picked.has(id)).reverse(); // pela ordem em que foram importadas
  let made = [];
  mutate(() => { made = placeImages(P, order, { t: playhead, mode, corner, dur: Number($b('[data-dur]').value) || 4, toEnd: $b('[data-toend]').checked, fit: $b('[data-fit]').checked ? 'fit' : 'fill', kenBurns: $b('[data-kb]').checked, transition: $b('[data-trn]').value }, uid); sel = new Set(made); });
  toast(mode === 'slide' ? 'Imagem inserida entre planos' : mode === 'logo' ? 'Logótipo acrescentado' : 'Imagem por cima do vídeo');
}
function splitAt(t) {
  const targets = sel.size ? [...sel].map(findClip).filter(f => f.c) : P.tracks.filter(tt => !tt.locked).flatMap(tt => tt.clips.map(c => ({ t: tt, c })));
  let n = 0;
  mutate(() => {
    for (const { t: tr, c } of targets) {
      if (tr.locked || c.locked) continue;
      const e2 = tEnd(tr, c); if (t <= c.start + 0.02 || t >= e2 - 0.02) continue;
      const nc = structuredClone(c); nc.id = uid(); nc.start = t; nc.transition = null; nc.fadeIn = 0;
      if (timed(tr)) { nc.dur = e2 - t; c.dur = t - c.start; if (c.keyframes) [c.keyframes, nc.keyframes] = splitKeyframes(c.keyframes, t - c.start); }
      else { const cut = c.in + (t - c.start) * (c.speed || 1); nc.in = cut; c.out = cut; c.fadeOut = 0; if (c.keyframes) [c.keyframes, nc.keyframes] = splitKeyframes(c.keyframes, t - c.start); }
      tr.clips.push(nc); n++;
    }
  });
  if (!n) toast('Coloca o cursor sobre um clip para dividir.');
}
function deleteSel(rippleDel) {
  if (!sel.size) return;
  mutate(() => {
    for (const id of sel) {
      const { t, c } = findClip(id); if (!c || t.locked || c.locked) continue;
      const s = c.start, d = tEnd(t, c) - s;
      t.clips = t.clips.filter(x => x !== c);
      if (rippleDel) for (const x of t.clips) if (x.start >= s + d - 0.001) x.start -= d;
    }
    sel.clear();
  });
}
function command(cmd, btn) {
  if (cmd === 'split') splitAt(playhead);
  if (cmd === 'crop') openCrop();
  if (cmd === 'addImage') openImageAdd();
  if (cmd === 'delete') deleteSel(ripple);
  if (cmd === 'rdelete') deleteSel(true);
  if (cmd === 'dup') { const ids = [...sel]; if (!ids.length) return; mutate(() => { const ns = new Set(); for (const id of ids) { const { t, c } = findClip(id); if (!c) continue; const nc = structuredClone(c); nc.id = uid(); nc.start = tEnd(t, c); nc.group = null; if (ripple) for (const x of t.clips) if (x.start >= nc.start - 0.001) x.start += tEnd(t, c) - c.start; t.clips.push(nc); ns.add(nc.id); } sel = ns; }); }
  if (cmd === 'group') { const ids = [...sel]; if (ids.length < 1) return; mutate(() => { const cs = ids.map(id => findClip(id).c).filter(Boolean); const grouped = cs.every(c => c.group && c.group === cs[0].group); const g = grouped ? null : uid(); for (const c of cs) c.group = g; }); toast(sel.size > 1 ? 'Agrupamento alterado' : 'Seleciona vários clips (Shift+clique) para agrupar'); }
  if (cmd === 'lock') { mutate(() => { for (const id of sel) { const { c } = findClip(id); if (c) c.locked = !c.locked; } }); }
  if (cmd === 'marker') mutate(() => (P.markers ||= []).push({ id: uid(), t: playhead, label: '' }));
  if (cmd === 'rippleMode') { ripple = !ripple; btn?.classList.toggle('on', ripple); toast(ripple ? 'Edição com deslocação ligada' : 'Edição com deslocação desligada'); }
  if (cmd === 'snapMode') { snap = !snap; btn?.classList.toggle('on', snap); }
  if (cmd === 'fitTl') { const sc = $('#tlScroll', el); setZoom((sc.clientWidth - 40) / Math.max(5, duration())); sc.scrollLeft = 0; }
  if (cmd === 'addTrack') modal({ title: 'Nova pista', body: '<p class="muted" style="margin:0">Que tipo de pista?</p>', actions: [{ label: 'Efeitos', value: 'fx' }, { label: 'Texto', value: 'text' }, { label: 'Áudio', value: 'audio' }, { label: 'Vídeo / imagem', value: 'video', primary: true }] }).then(k => {
    if (!k) return; mutate(() => { const n = { id: uid(), kind: k, name: `${{ video: 'Vídeo', audio: 'Áudio', text: 'Texto', fx: 'Efeitos' }[k]} ${P.tracks.filter(x => x.kind === k).length + 1}`, clips: [] }; if (k === 'video') { const i = P.tracks.map(x => x.kind).lastIndexOf('video'); P.tracks.splice(i + 1, 0, n); } else if (k === 'text') P.tracks.unshift(n); else if (k === 'fx') { const i = P.tracks.findIndex(x => x.kind === 'text'); P.tracks.splice(i < 0 ? P.tracks.length : i, 0, n); } else P.tracks.push(n); });
  });
}

// ---------- teclado ----------
function bindKeys() { document.addEventListener('keydown', onKey); }
function onKey(e) {
  if (e.target.closest('input, textarea, select, [contenteditable]') || !$('#modalBack').hidden) return;
  const k = e.key, mod = e.metaKey || e.ctrlKey;
  if (k === ' ') { e.preventDefault(); togglePlay(); }
  else if (mod && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
  else if (mod && k.toLowerCase() === 'y') { e.preventDefault(); doRedo(); }
  else if (mod && k.toLowerCase() === 'd') { e.preventDefault(); command('dup'); }
  else if (mod && k.toLowerCase() === 'l') { e.preventDefault(); command('lock'); }
  else if (mod && k.toLowerCase() === 'c') { if (sel.size) { clipboard = [...sel].map(id => { const f = findClip(id); return { kind: f.t.kind, trackId: f.t.id, clip: structuredClone(f.c) }; }); toast(`${clipboard.length} clip(s) copiado(s)`); } }
  else if (mod && k.toLowerCase() === 'v') { if (clipboard?.length) { const base = Math.min(...clipboard.map(x => x.clip.start)); mutate(() => { sel = new Set(); for (const x of clipboard) { const tr = P.tracks.find(t => t.id === x.trackId) || P.tracks.find(t => t.kind === x.kind); const nc = { ...structuredClone(x.clip), id: uid(), start: playhead + x.clip.start - base, group: null }; tr.clips.push(nc); sel.add(nc.id); } }); } }
  else if (mod && k.toLowerCase() === 's') { e.preventDefault(); saveNow().catch(() => { }); }
  else if (k === 's' || k === 'S') command('split');
  else if (!mod && (k === 'c' || k === 'C')) command('crop');
  else if (!mod && (k === 'i' || k === 'I')) command('addImage');
  else if (k === 'Backspace' || k === 'Delete') { e.preventDefault(); deleteSel(e.shiftKey || ripple); }
  else if (k === 'm' || k === 'M') command('marker');
  else if (k === 'g' || k === 'G') command('group');
  else if (k === 'ArrowLeft' || k === 'ArrowRight') { e.preventDefault(); seek(playhead + (k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 1 / P.fps)); }
  else if (k === 'Home') seek(0); else if (k === 'End') seek(duration());
  else if (k === '+' || k === '=') setZoom(zoom * 1.25); else if (k === '-') setZoom(zoom / 1.25);
  else if (k === 'Escape') { sel.clear(); renderAll(); }
  else if (P.multicam && /^[1-9]$/.test(k) && !mod && Number(k) <= P.multicam.angles.length) { e.preventDefault(); liveCut(Number(k) - 1); }
}

// ---------- visor / reprodução ----------
function fitStage() {
  const wrap = $('#stageWrap', el), st = $('#stage', el); if (!wrap || !st) return;
  const W = wrap.clientWidth - 28, H = wrap.clientHeight - 28;
  const k = Math.min(W / P.width, H / P.height);
  st.style.width = Math.max(40, Math.floor(P.width * k)) + 'px'; st.style.height = Math.max(40, Math.floor(P.height * k)) + 'px';
  renderStage();
}
function seek(t) {
  playhead = clamp(t, 0, Math.max(duration(), 0));
  if (playing) { playFrom = playhead; playStart = performance.now(); }
  $('.exact', el)?.remove(); $('.exact-badge', el)?.remove();
  placePlayhead(); renderStage(); updateTC(); queueScope(); refreshKf();
  if (leftTab === 'script') renderScript.hl?.();
  // mantém o cursor visível
  const sc = $('#tlScroll', el); const x = playhead * zoom;
  if (x < sc.scrollLeft || x > sc.scrollLeft + sc.clientWidth - 30) sc.scrollLeft = x - sc.clientWidth * 0.3;
}
function updateTC() { const tc = $('#tc', el); if (tc) tc.textContent = `${fmtTC(playhead, P.fps)} / ${fmtT(duration())}`; }
function togglePlay() { playing ? stop() : play(); }
function play() {
  if (playhead >= duration() - 0.05) playhead = 0;
  playing = true; playFrom = playhead; playStart = performance.now();
  $('#playIcon', el).innerHTML = '<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>';
  $('.exact', el)?.remove(); $('.exact-badge', el)?.remove();
  if (pv.on && pv.stale) ensurePreview();
  const pvv = pv.on && !pv.stale && pv.url ? smoothVideo() : null;
  if (pvv) { for (const m of media.values()) m.pause?.(); pvv.currentTime = playhead; pvv.play().catch(() => { }); }
  let lastScope = 0;
  const loop = () => {
    if (!playing) return;
    if (pvv) { // reprodução do render: o tempo vem do próprio vídeo
      playhead = pvv.currentTime;
      if (pvv.ended || playhead >= duration() - 0.02) { playhead = duration(); stop(); renderStage(); return; }
      placePlayhead(); updateTC();
      if (scopeMode && performance.now() - lastScope > 250) { lastScope = performance.now(); scopeFromElement(pvv); }
      const sc = $('#tlScroll', el); const x = playhead * zoom; if (x > sc.scrollLeft + sc.clientWidth - 40) sc.scrollLeft = x - 60;
      rafId = requestAnimationFrame(loop); return;
    }
    if (scopeMode && performance.now() - lastScope > 250) { lastScope = performance.now(); const top = [...media.values()].filter(m => m.tagName === 'VIDEO' && m.parentElement?.classList.contains('layer')).pop(); if (top) scopeFromElement(top); }
    playhead = playFrom + (performance.now() - playStart) / 1000;
    if (playhead >= duration()) { playhead = duration(); stop(); renderStage(); return; }
    placePlayhead(); renderStage(true); updateTC();
    if (leftTab === 'script') renderScript.hl?.();
    const sc = $('#tlScroll', el); const x = playhead * zoom; if (x > sc.scrollLeft + sc.clientWidth - 40) sc.scrollLeft = x - 60;
    rafId = requestAnimationFrame(loop);
  };
  rafId = requestAnimationFrame(loop);
}
function stop() {
  playing = false; cancelAnimationFrame(rafId);
  const pvv = el && $('.pv-video', el); if (pvv) { pvv.pause(); pvv.remove(); }
  queueScope();
  if (el) $('#playIcon', el).innerHTML = '<path d="M7 4v16l13-8z"/>';
  for (const m of media.values()) m.pause?.();
}

const kfAt = kfValue;
function getMedia(c, a, kind) {
  let m = media.get(c.id);
  const src = kind === 'image' ? `/api/assets/${a.id}/original` : `/api/assets/${a.id}/file`;
  if (m && m.dataset.src !== src) { m.remove(); media.delete(c.id); m = null; }
  if (!m) {
    m = document.createElement(kind === 'image' ? 'img' : kind === 'audio' ? 'audio' : 'video');
    m.dataset.src = src; m.src = src; m.preload = 'auto'; if (kind === 'video') { m.playsInline = true; m.muted = false; }
    media.set(c.id, m);
  }
  return m;
}
// posição da imagem no quadro; com recorte, a parte escolhida é ampliada como na exportação
function placeMedia(m, c, a) {
  const s = m.style;
  if (!hasCrop(c.crop)) { s.position = s.left = s.top = s.width = s.height = s.maxWidth = s.clipPath = ''; s.objectFit = c.fit === 'fit' ? 'contain' : 'cover'; return; }
  const iw = a.info?.displayWidth || a.info?.width || P.width, ih = a.info?.height || P.height;
  const rf = c.reframe?.mode && c.reframe.mode !== 'off' && c.fit !== 'fit' && m.tagName === 'VIDEO' && Math.abs(iw / ih - P.width / P.height) > 0.02; // já reenquadrado: o recorte é feito sobre essa janela
  const g = placeSource(rf ? P.width : iw, rf ? P.height : ih, P.width, P.height, { crop: c.crop, fit: c.fit }), b = cropToBox(c.crop);
  const pc = v => `${Math.max(0, v) * 100}%`;
  Object.assign(s, { position: 'absolute', left: g.x * 100 + '%', top: g.y * 100 + '%', width: g.w * 100 + '%', height: g.h * 100 + '%', maxWidth: 'none', objectFit: rf ? 'cover' : 'fill' });
  s.clipPath = `inset(${pc(Math.max(b.y, -g.y / g.h))} ${pc(1 - Math.min(b.x + b.w, (1 - g.x) / g.w))} ${pc(1 - Math.min(b.y + b.h, (1 - g.y) / g.h))} ${pc(Math.max(b.x, -g.x / g.w))})`;
}
// multicâmara: o recorte fica no ângulo, para sobreviver a novos cortes
function keepAngleCrop(c) {
  if (!P.multicam || c.mcAngle == null) return;
  const st = ((P.multicam.angleStyle ||= {})[c.mcAngle] ||= {}); st.crop = structuredClone(c.crop || null); st.fit = c.fit || 'fill';
}
async function openCrop() {
  const visual = x => { const k = x.c && assetById(x.c.assetId)?.kind; return x.t?.kind === 'video' && (k === 'video' || k === 'image'); };
  let f = [...sel].map(findClip).find(visual);
  if (!f) { // sem seleção: o clip de vídeo mais acima no cursor
    for (const t of P.tracks) if (t.kind === 'video' && !t.hidden) for (const c of t.clips) if (playhead >= c.start && playhead < end(c) && visual({ t, c })) f = { t, c };
    if (!f) return toast('Põe o cursor sobre um vídeo ou imagem para recortar.', true);
    sel = new Set([f.c.id]); renderAll();
  }
  const { c } = f, a = assetById(c.assetId), id = c.id, pid = P.id;
  if (c.locked) return toast('Este clip está bloqueado.', true);
  if (playing) stop();
  const srcW = a.info?.displayWidth || a.info?.width || P.width, srcH = a.info?.height || P.height;
  const lt = clamp(playhead - c.start, 0, len(c)) * (c.speed || 1);
  const same = x => x.id !== id && x.assetId === a.id && !x.locked;
  const r = await cropTool($('#stageWrap', el), {
    src: a.kind === 'image' ? `/api/assets/${a.id}/original` : `/api/assets/${a.id}/file`, kind: a.kind, time: c.freeze ? c.in : c.reverse ? c.out - lt : c.in + lt,
    srcW, srcH, crop: c.crop, fit: c.fit, projW: P.width, projH: P.height, siblings: P.tracks.filter(t => t.kind === 'video').flatMap(t => t.clips).filter(same).length,
  });
  if (!r || P?.id !== pid || !el.isConnected) return;
  const cur = findClip(id).c; if (!cur) return;
  const had = cur.reframe?.mode && cur.reframe.mode !== 'off';
  mutate(() => {
    for (const x of [cur, ...(r.all ? P.tracks.filter(t => t.kind === 'video').flatMap(t => t.clips).filter(same) : [])]) {
      x.crop = r.crop ? { ...r.crop } : null; x.fit = r.after === 'fill' ? 'fill' : 'fit'; x.reframe = null; keepAngleCrop(x);
    }
    if (r.after === 'project') [P.width, P.height] = cropSize(srcW, srcH, r.crop);
  });
  if (r.after === 'project') fitStage();
  toast(`${r.crop ? 'Recorte aplicado' : 'Recorte retirado'}${r.after === 'project' ? ` — projeto a ${P.width} × ${P.height}` : ''}${had ? '. O reenquadramento automático foi desligado neste clip' : ''}`);
}
function renderStage(fromLoop) {
  const st = $('#stage', el); if (!st) return;
  const t = playhead; const sw = st.clientWidth, sh = st.clientHeight, k = sw / P.width;
  st.style.background = P.bg || '#000';
  const active = new Set();
  // camadas de vídeo: pistas por ordem (a última é a de cima)
  let z = 1; const blurBoxes = [];
  const FXS = fxCombine(fxActiveAt(t), sw / 1280); // efeitos da pista «Efeitos» neste instante
  for (const tr of P.tracks) {
    if (tr.kind !== 'video' || tr.hidden) continue;
    // por ordem de início; o clip anterior continua por baixo durante a transição do seguinte (como na exportação)
    const cs = [...tr.clips].sort((a, b) => a.start - b.start), tailOf = new Map();
    for (let i = 1; i < cs.length; i++) { const d = trOf(cs[i]); if (needsTail(d) && Math.abs(end(cs[i - 1]) - cs[i].start) < 0.05) tailOf.set(cs[i - 1].id, d); }
    for (const c of cs) {
      const ce = end(c), nx = tailOf.get(c.id); if (t < c.start || t >= ce + (nx?.dur || 0)) continue;
      const a = assetById(c.assetId); if (!a) continue;
      const kind = a.kind === 'image' ? 'image' : 'video';
      const m = getMedia(c, a, kind); active.add(c.id);
      let layer = m.parentElement;
      if (!layer || !layer.classList.contains('layer')) { layer = h('<div class="layer"></div>'); layer.append(m); }
      if (layer.parentElement !== st) st.append(layer); // o visor pode ter sido redesenhado
      layer.style.zIndex = z++;
      const lt = t - c.start, sp = c.speed || 1;
      let scale = kfAt(c.keyframes?.scale, lt, c.transform?.scale ?? 1), x = kfAt(c.keyframes?.x, lt, c.transform?.x || 0), y = kfAt(c.keyframes?.y, lt, c.transform?.y || 0);
      const fpv = c.follow?.points?.length ? pointAt(c.follow.points, t) : null; if (fpv) { x = fpv.x - 0.5; y = fpv.y - 0.5; }
      if (c.blur && kind === 'video') blurBoxes.push({ c, a, z, srcT: c.in + lt * sp });
      let op = kfAt(c.keyframes?.opacity, lt, c.opacity ?? 1);
      // transição de entrada deste clip, ou de saída (cauda) quando o seguinte entra com uma «both»
      const D = trOf(c);
      const S = D && lt < D.dur ? trStyle(D.id, lt / D.dur, 'in') : nx && t >= ce ? trStyle(nx.both ? nx.id : '', (t - ce) / nx.dur, 'out') : null;
      const AN = animAt(c.anim, Math.min(lt, ce - c.start), ce - c.start);
      x += AN.dx + (S?.tx || 0) + FXS.shift.x; y += AN.dy + (S?.ty || 0) + FXS.shift.y; scale *= AN.s * (S?.s ?? 1); op *= AN.o * (S?.o ?? 1);
      if (c.fadeIn && lt < c.fadeIn) op *= lt / c.fadeIn;
      if (c.fadeOut && ce - t < c.fadeOut) op *= Math.max(0, ce - t) / c.fadeOut;
      layer.style.opacity = op;
      layer.style.transform = `translate(${x * sw}px, ${y * sh}px) scale(${scale * (S?.sx ?? 1)}, ${scale * (S?.sy ?? 1)}) rotate(${kfAt(c.keyframes?.rotation, lt, c.transform?.rotation || 0) + AN.r}deg)`;
      placeMedia(m, c, a);
      layer.style.mixBlendMode = { screen: 'screen', multiply: 'multiply', overlay: 'overlay', softlight: 'soft-light', lighten: 'lighten', darken: 'darken', addition: 'plus-lighter', difference: 'difference' }[c.blend] || '';
      applyMaskCSS(m, hasCrop(c.crop) ? null : c.mask); applyMaskCSS(layer, hasCrop(c.crop) ? c.mask : null);
      layer.style.clipPath = S?.clip || ''; if (S?.mask) layer.style.webkitMaskImage = layer.style.maskImage = S.mask;
      const fx = c.enhance ? `brightness(${1 + (c.enhance.exposure || 0) * 0.5}) contrast(${1 + (c.enhance.contrast ?? 0.25) * 0.5}) saturate(${c.enhance.saturation ?? 1}) sepia(${Math.max(0, c.enhance.warmth || 0) * 0.25})` : '';
      m.style.filter = [fx, S?.filter, FXS.filter].filter(Boolean).join(' ');
      // reenquadramento: posição da janela
      if (kind === 'video' && c.reframe?.mode && c.reframe.mode !== 'off' && c.fit !== 'fit') {
        const tk = tracks.get(a.id);
        const srcT = c.in + lt * sp;
        let pos = 50;
        if (tk || c.reframe.mode === 'center') {
          const key = JSON.stringify([c.in, c.out, c.reframe, P.width, P.height]);
          if (!c._cam || c._camKey !== key) { Object.defineProperty(c, '_cam', { value: cameraPath({ info: a.info, track: tk }, c, P.width / P.height), writable: true, enumerable: false, configurable: true }); Object.defineProperty(c, '_camKey', { value: key, writable: true, enumerable: false, configurable: true }); }
          const cam = c._cam; const pth = cam.path; const i = Math.min(pth.length - 1, Math.max(0, Math.round((srcT - c.in) / 0.1)));
          const cc = pth[i]?.c ?? 0.5; pos = cam.winFrac >= 1 ? 50 : (cc - cam.winFrac / 2) / (1 - cam.winFrac) * 100;
          m.style.objectPosition = cam.horizontal ? `${pos}% 50%` : `50% ${pos}%`;
        } else m.style.objectPosition = '';
      } else m.style.objectPosition = '';
      if (kind === 'video') {
        const want = c.freeze ? c.in : c.reverse ? Math.max(c.in, c.out - lt * sp) : c.in + lt * sp;
        const audible = !tr.muted && !c.muted && !c.freeze;
        m.muted = !audible; m.volume = clamp(c.volume ?? 1, 0, 1);
        if (playing && !c.freeze && !c.reverse) {
          if (m.paused) { m.currentTime = want; m.playbackRate = sp; m.play().catch(() => { }); }
          else if (Math.abs(m.currentTime - want) > 0.3) m.currentTime = want;
          if (m.playbackRate !== sp) m.playbackRate = sp;
        } else { if (!m.paused) m.pause(); if (!fromLoop || c.reverse || c.freeze) { if (Math.abs(m.currentTime - want) > 0.04) m.currentTime = want; } }
      }
    }
  }
  drawBlurBoxes(st, blurBoxes, sw, sh);
  paintFxLayers(st, FXS.layers, sw / 1280);
  // áudio
  for (const tr of P.tracks) {
    if (tr.kind !== 'audio') continue;
    for (const c of tr.clips) {
      const ce = end(c); if (t < c.start || t >= ce) continue;
      const a = assetById(c.assetId); if (!a) continue;
      const m = getMedia(c, a, 'audio'); active.add(c.id);
      const sp = c.speed || 1, want = c.in + (t - c.start) * sp;
      let v = clamp(c.volume ?? 1, 0, 1); if (c.fadeIn && t - c.start < c.fadeIn) v *= (t - c.start) / c.fadeIn; if (c.fadeOut && ce - t < c.fadeOut) v *= (ce - t) / c.fadeOut;
      m.volume = clamp(v, 0, 1); m.muted = tr.muted || c.muted;
      if (playing) { if (m.paused) { m.currentTime = want; m.playbackRate = sp; m.play().catch(() => { }); } else if (Math.abs(m.currentTime - want) > 0.3) m.currentTime = want; }
      else if (!m.paused) m.pause();
    }
  }
  for (const [id, m] of media) if (!active.has(id)) { if (!m.paused) m.pause?.(); const l = m.parentElement; if (l?.classList.contains('layer')) l.remove(); }
  // textos
  $$('.tx', st).forEach(x => x.remove());
  for (const tr of P.tracks) {
    if (tr.kind !== 'text' || tr.hidden) continue;
    for (const c of tr.clips) {
      if (t < c.start || t >= c.start + c.dur) continue;
      const s = c.style || {}; const lt = t - c.start;
      const px = (s.size || 72) * (P.height / 1080) * k;
      let op = 1, dy = 0, sc = 1;
      if (c.anim !== 'none') { if (lt < 0.25) op = lt / 0.25; if (c.dur - lt < 0.25) op = (c.dur - lt) / 0.25; }
      if (c.anim === 'pop' && lt < 0.25) sc = 0.8 + 0.2 * lt / 0.25;
      if (c.anim === 'slide' && lt < 0.3) dy = 60 * k * (1 - lt / 0.3);
      let px0 = c.pos?.x ?? 0.5, py0 = c.pos?.y ?? 0.5;
      const fp = c.follow?.points?.length ? pointAt(c.follow.points, t) : null; if (fp) { px0 = fp.x; py0 = fp.y; }
      const ad = c.animDur || 0.35, e3 = q => Math.pow(1 - q, 3);
      if (c.anim === 'slideL' && lt < ad) px0 -= (px0 + 0.5) * e3(lt / ad);
      if (c.anim === 'slideR' && lt < ad) px0 += (1.5 - px0) * e3(lt / ad);
      if (c.anim === 'drop' && lt < ad) py0 -= (py0 + 0.3) * e3(lt / ad);
      const d = h(`<div class="tx"></div>`); d.textContent = s.uppercase ? c.text.toUpperCase() : c.text;
      if (c.anim === 'roll') d.dataset.roll = String(lt / c.dur);
      Object.assign(d.style, { left: px0 * 100 + '%', top: `calc(${py0 * 100}% + ${dy}px)`, fontSize: px + 'px', fontWeight: { medium: 500, bold: 700, black: 900 }[s.weight || 'bold'], color: s.color || '#fff', opacity: op, zIndex: 100, transform: `translate(-50%,-50%) scale(${sc})`, fontFamily: s.font ? `"${s.font.replace(/-.*/, '')}", -apple-system, sans-serif` : '-apple-system, "SF Pro Display", sans-serif', fontStyle: /italic/i.test(s.font || '') ? 'italic' : 'normal' });
      if (s.stroke) d.style.webkitTextStroke = `${s.stroke * k * (P.height / 1080) * 2}px ${s.strokeColor || '#000'}`, d.style.paintOrder = 'stroke fill';
      if (s.box) Object.assign(d.style, { background: s.boxColor ? hexA(s.boxColor) : 'rgba(0,0,0,.6)', padding: `${px * 0.25}px ${px * 0.35}px`, borderRadius: px * 0.22 + 'px' });
      else if (s.shadow !== false) d.style.textShadow = `0 ${px * 0.04}px ${px * 0.18}px rgba(0,0,0,.75)`;
      if (s.align === 'center' || c.text.includes('\n')) d.style.textAlign = s.align || 'center';
      st.append(d);
      if (d.dataset.roll) { const hh = d.offsetHeight; d.style.top = (sh - Number(d.dataset.roll) * (sh + hh)) + 'px'; d.style.transform = `translate(-50%,0) scale(${sc})`; }
    }
  }
  // legendas
  $('.cap', st)?.remove();
  if (P.captions?.enabled) {
    const words = timelineWords();
    if (words.length) {
      const cap = P.captions, css = CAP_CSS[cap.style || 'bold'];
      const maxW = cap.maxWords || (vertical() ? 3 : 5), maxC = vertical() ? 18 : 32;
      // blocos (mesma lógica do servidor)
      const chunks = []; let cur = [];
      for (const w of words) { const last = cur[cur.length - 1]; const text = cur.map(x => x.w).join(' '); if (last && (w.s - last.e > 0.6 || cur.length >= maxW || (text + ' ' + w.w).length > maxC || /[.!?]$/.test(last.w) || w.sp !== last.sp)) { chunks.push(cur); cur = []; } cur.push(w); }
      if (cur.length) chunks.push(cur);
      const ch = chunks.find((c2, i) => t >= c2[0].s && t < (chunks[i + 1] ? Math.min(chunks[i + 1][0].s, c2[c2.length - 1].e + 0.6) : c2[c2.length - 1].e + 0.15));
      if (ch) {
        const px = (cap.size || 64) * (P.height / 1080) * k * (vertical() ? 1.15 : 1);
        const censor = new Set((cap.censor || []).map(x => x.toLowerCase()));
        const hiOn = cap.highlight !== false && cap.style !== 'minimal';
        const d = h(`<div class="cap"></div>`);
        d.innerHTML = ch.map(w => { let txt = w.w; if (censor.has(txt.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))) txt = txt[0] + '*'.repeat(txt.length - 1); if (css.up) txt = txt.toUpperCase(); const on = hiOn && t >= w.s && t < w.e + 0.05; const base = cap.speakerColors && w.spColor ? w.spColor : (cap.color || css.color); const hi = cap.speakerColors && w.spColor ? '#FFFFFF' : (cap.highlightColor || css.hi); return `<b style="color:${on ? hi : base}">${esc(txt)}</b>`; }).join(' ');
        Object.assign(d.style, { top: (cap.position ?? (vertical() ? 0.68 : 0.82)) * 100 + '%', fontSize: px + 'px', fontWeight: css.weight, zIndex: 200, fontFamily: '-apple-system, "SF Pro Display", sans-serif' });
        if (css.stroke) { d.style.webkitTextStroke = `${css.stroke * k * (P.height / 1080) * 2}px #000`; d.style.paintOrder = 'stroke fill'; }
        if (css.box) Object.assign(d.style, { background: 'rgba(0,0,0,.7)', padding: `${px * 0.2}px ${px * 0.35}px`, borderRadius: px * 0.22 + 'px', width: 'auto', maxWidth: '90%' });
        d.style.textShadow = `0 ${px * 0.04}px ${px * 0.18}px rgba(0,0,0,.75)`;
        st.append(d);
      }
    }
  }
  // margens de segurança / vazio
  $('.safe', st)?.remove(); if (showSafe) st.append(h(`<div class="safe ${vertical() ? 'v' : ''}"></div>`));
  $('.stage-empty', st)?.remove();
  if (!P.tracks.some(tr => tr.clips.length)) st.append(h('<div class="stage-empty">Arrasta clips da biblioteca (à esquerda) para a linha de tempo, ou larga ficheiros aqui.</div>'));
  if (leftTab === 'mcam' && P.multicam) updateMcPreviews(fromLoop);
}
// máscara na pré-visualização (aproximação CSS do que o render faz)
function applyMaskCSS(m, mk) {
  m.style.webkitMaskImage = m.style.maskImage = ''; 
  if (!mk?.shape || (mk.shape === 'path' && !(mk.points?.length >= 3))) return;
  let svg;
  const fe = (mk.feather || 0) * 720;
  if (mk.shape === 'path') svg = `<polygon points="${mk.points.map(([x, y]) => `${x * 1280},${y * 720}`).join(' ')}" fill="white"/>`;
  else if (mk.shape === 'ellipse') svg = `<ellipse cx="${(mk.x + mk.w / 2) * 1280}" cy="${(mk.y + mk.h / 2) * 720}" rx="${mk.w / 2 * 1280}" ry="${mk.h / 2 * 720}" fill="white"/>`;
  else svg = `<rect x="${mk.x * 1280}" y="${mk.y * 720}" width="${mk.w * 1280}" height="${mk.h * 720}" rx="${mk.shape === 'roundrect' ? Math.min(mk.w * 1280, mk.h * 720) * 0.18 : 0}" fill="white"/>`;
  const url = `url("data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1280 720' preserveAspectRatio='none'><defs><filter id='f'><feGaussianBlur stdDeviation='${fe}'/></filter></defs><rect width='1280' height='720' fill='${mk.invert ? 'white' : 'black'}'/><g filter='url(#f)'>${mk.invert ? svg.replace('fill="white"', 'fill="black"') : svg}</g></svg>`)}")`;
  m.style.webkitMaskImage = m.style.maskImage = url; m.style.webkitMaskSize = m.style.maskSize = '100% 100%'; m.style.maskMode = 'luminance';
}
// desenhar uma máscara livre por cima do visor (coordenadas convertidas para o quadro do clip)
function drawMask(c) {
  const st = $('#stage', el); const cv = h('<canvas style="position:absolute;inset:0;width:100%;height:100%;z-index:300;cursor:crosshair"></canvas>'); st.append(cv);
  cv.width = st.clientWidth; cv.height = st.clientHeight; const g = cv.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#fff'; g.font = '13px -apple-system'; g.fillText('Desenha o contorno da máscara (larga para terminar · Esc cancela)', 12, 22);
  const pts = []; let down = false;
  const sc = c.transform?.scale ?? 1, tx = c.transform?.x || 0, ty = c.transform?.y || 0;
  const toClip = (px, py) => [((px / cv.width) - (0.5 + tx)) / sc + 0.5, ((py / cv.height) - (0.5 + ty)) / sc + 0.5];
  cv.onpointerdown = e => { down = true; cv.setPointerCapture(e.pointerId); pts.length = 0; g.clearRect(0, 0, cv.width, cv.height); g.beginPath(); g.moveTo(e.offsetX, e.offsetY); pts.push([e.offsetX, e.offsetY]); };
  cv.onpointermove = e => { if (!down) return; const l = pts[pts.length - 1]; if (Math.hypot(e.offsetX - l[0], e.offsetY - l[1]) < 4) return; pts.push([e.offsetX, e.offsetY]); g.strokeStyle = '#F5B83D'; g.lineWidth = 2; g.lineTo(e.offsetX, e.offsetY); g.stroke(); };
  const finish = ok => { cv.remove(); document.removeEventListener('keydown', esc2); if (ok && pts.length >= 3) mutate(() => { c.mask = { ...(c.mask || {}), shape: 'path', points: pts.filter((_, i) => i % Math.max(1, Math.floor(pts.length / 80)) === 0).map(([x, y]) => toClip(x, y).map(v => Math.round(v * 1000) / 1000)) }; }); };
  cv.onpointerup = () => { down = false; finish(true); };
  const esc2 = e => { if (e.key === 'Escape') finish(false); }; document.addEventListener('keydown', esc2);
}
const hexA = hx => { if (!/^#[0-9a-f]{8}$/i.test(hx)) return hx; const n = parseInt(hx.slice(1), 16); return `rgba(${(n >>> 24) & 255},${(n >>> 16) & 255},${(n >>> 8) & 255},${((n & 255) / 255).toFixed(2)})`; };

async function exactFrame() {
  const btn = $('#exactBtn', el); btn.disabled = true; btn.textContent = 'A renderizar…';
  if (!(await saveOrStop())) { btn.disabled = false; btn.textContent = 'Fotograma exato'; return; }
  try {
    const r = await api(`/api/projects/${P.id}/frame`, { method: 'POST', body: { t: playhead, project: P } });
    const st = $('#stage', el); $('.exact', st)?.remove(); $('.exact-badge', st)?.remove();
    st.append(h(`<img class="exact" src="${r.url}" alt="">`), h('<span class="exact-badge">Fotograma exato · clica para fechar</span>'));
    st.querySelector('.exact').onclick = st.querySelector('.exact-badge').onclick = () => { $('.exact', st)?.remove(); $('.exact-badge', st)?.remove(); };
  } catch (e) { toast(e.message, true); }
  btn.disabled = false; btn.textContent = 'Fotograma exato';
}

// ---------- transcrições e pistas de rosto ----------
function usedAssets() { return [...new Set(P.tracks.flatMap(t => t.clips.map(c => c.assetId)).filter(Boolean))].map(assetById).filter(Boolean); }
async function preloadTranscripts(force) {
  for (const a of usedAssets()) if (a.hasTranscript && (force || !transcripts.has(a.id))) { const full = await api(`/api/assets/${a.id}`).catch(() => null); if (full?.transcript) transcripts.set(a.id, full.transcript); }
}
async function preloadTracks(force) {
  await loadAssets();
  for (const a of usedAssets()) if (a.hasTrack && (force || !tracks.has(a.id))) { const tk = await api(`/api/assets/${a.id}/track`).catch(() => null); if (tk) tracks.set(a.id, tk); }
  for (const t of P.tracks) for (const c of t.clips) { if (c._cam) c._cam = null; }
}

// ---------- exportação ----------
async function exportDialog() {
  if (!(await saveOrStop())) return;
  const vert = vertical();
  const body = h(`<div style="display:grid;gap:14px">
    <div><span class="sec">Destino</span><div class="seg col" id="xdest" style="margin-top:8px">
      ${[['master', 'Master alta qualidade', `H.264 · ${P.width}×${P.height} · −16 LUFS`], ['social', vert ? 'Reels / TikTok / Shorts' : 'YouTube / redes', 'H.264 · −14 LUFS (volume das plataformas)'], ['tv', 'Televisão (broadcast)', 'ProRes 422 HQ · −23 LUFS (EBU R128)'], ['hevc', 'HEVC 10-bit', 'Ficheiro mais pequeno, mais gama de cor'], ['light', 'Leve (partilha rápida)', 'H.264 · 720p']].map(([v, l, s], i) => `<button data-v="${v}" class="${i === (vert ? 1 : 0) ? 'on' : ''}"><b>${l}</b><small>${s}</small></button>`).join('')}</div></div>
    <div class="grid2"><label class="field"><span>Resolução</span><select id="xres">${[[P.height, `Do projeto (${P.width}×${P.height})`], ...[2160, 1440, 1080, 720].filter(x => x !== P.height && x <= Math.max(P.height, 2160)).map(hh => [hh, `${Math.round(P.width * hh / P.height)}×${hh}`])].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
    <label class="field"><span>Capa no segundo</span><input type="number" id="xcov" value="${Math.min(1, duration() / 3).toFixed(1)}" min="0" step="0.1"></label></div>
    <label class="field"><span>Gama dinâmica</span><select id="xhdr"><option value="">SDR Rec.709</option><option value="hlg" ${P.hdr === 'hlg' ? 'selected' : ''}>HDR HLG (HEVC 10 bits)</option><option value="pq" ${P.hdr === 'pq' ? 'selected' : ''}>HDR10 PQ (HEVC 10 bits)</option></select></label>
    <label class="check"><input type="checkbox" id="xsrt" checked> Gerar também ficheiro de legendas (SRT) e capa (JPG)</label>
    <p class="hint">A exportação corre em segundo plano; podes continuar a editar. Acompanha em Tarefas.</p></div>`);
  body.querySelector('#xdest').onclick = e => { const b = e.target.closest('button'); if (!b) return; body.querySelectorAll('#xdest button').forEach(x => x.classList.toggle('on', x === b)); if (b.dataset.v === 'light') body.querySelector('#xres').value = Math.min(P.height, 720) === P.height ? P.height : 720; };
  const r = await modal({ title: 'Exportar vídeo', width: 520, body, actions: [{ label: 'Cancelar', value: null }, { label: 'Exportar', primary: true, onClick: m => {
    const d = m.querySelector('#xdest .on').dataset.v;
    const res = Number(m.querySelector('#xres').value);
    const preset = { master: { codec: 'h264', loudness: -16 }, social: { codec: 'h264', loudness: -14 }, tv: { codec: 'prores', loudness: -23 }, hevc: { codec: 'hevc', loudness: -16 }, light: { codec: 'h264', loudness: -14 } }[d];
    return { ...preset, hdr: m.querySelector('#xhdr').value || null, height: res, coverAt: Number(m.querySelector('#xcov').value) || 0, subtitles: m.querySelector('#xsrt').checked, cover: m.querySelector('#xsrt').checked };
  } }] });
  if (!r) return;
  if (!(await saveOrStop())) return; // o servidor tira uma cópia do projeto gravado neste momento
  await api(`/api/projects/${P.id}/export`, { method: 'POST', body: { preset: r } });
  kickJobs(); $('#jobsPanel').hidden = false; toast('Exportação iniciada');
}
async function moreExports() {
  if (!(await saveOrStop())) return;
  const r = await modal({ title: 'Outras exportações', body: `<div class="preset-list xp">
    <button data-v="xml"><b>XML para Premiere Pro / DaVinci Resolve</b><small>Só a linha de tempo, a apontar para os ficheiros originais</small></button>
    <button data-v="pkg"><b>Pacote de projeto</b><small>Pasta com XML + todos os ficheiros originais (com margem para ajustar cortes) + legendas</small></button>
    <button data-v="srt"><b>Legendas SRT</b><small>A partir das transcrições, seguindo os cortes</small></button>
    <button data-v="vtt"><b>Legendas VTT</b><small>Formato web</small></button>
    <button data-v="frame"><b>Fotograma atual (JPG)</b><small>Imagem exata do cursor, para capa ou miniatura</small></button>
  </div>`, actions: [{ label: 'Fechar', value: null }] , width: 520 }).catch(() => null);
  void r;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('#modal .xp [data-v]'); if (!b || !P) return;
  const v = b.dataset.v;
  if (v === 'xml') location.href = `/api/projects/${P.id}/xml`;
  if (v === 'srt' || v === 'vtt') location.href = `/api/projects/${P.id}/subtitles.${v}`;
  if (v === 'pkg') { await api(`/api/projects/${P.id}/package`, { method: 'POST' }); kickJobs(); toast('A preparar o pacote — vê em Tarefas'); }
  if (v === 'frame') { const r = await api(`/api/projects/${P.id}/frame`, { method: 'POST', body: { t: playhead, project: P } }); const a = document.createElement('a'); a.href = r.url; a.download = `${P.name}-${fmtT(playhead).replace(':', 'm')}s.jpg`; a.click(); }
  $('#modalBack').hidden = true;
});
async function shareDialog() {
  if (!(await saveOrStop())) return;
  const [shares, lan] = await Promise.all([api(`/api/projects/${P.id}/shares`), api('/api/lan').catch(() => ({}))]);
  const base = lan.running && lan.urls?.length ? lan.urls[0] : location.origin;
  const body = h(`<div style="display:grid;gap:12px">
    <p class="muted" style="margin:0">Cria um link para alguém ver a última versão exportada, comentar em pontos exatos do vídeo e, se permitires, aprovar ou pedir alterações. Não precisa de conta.</p>
    ${lan.running ? '' : '<p class="hint" style="margin:0;color:var(--warn)">O acesso pela rede local está desligado: o link só abre neste Mac. Liga-o em Definições → Equipa para o partilhar com colegas na mesma rede.</p>'}
    <div class="grid2"><label class="check"><input type="checkbox" id="shA" checked> Pode aprovar / pedir alterações</label><label class="field"><span>Expira em</span><select id="shD"><option value="">Nunca</option><option value="1">1 dia</option><option value="7" selected>7 dias</option><option value="30">30 dias</option></select></label></div>
    <button class="btn primary" id="shNew">Criar link</button>
    <div style="display:grid;gap:6px">${shares.map(sh => `<div class="row" style="font-size:12px"><span class="pill ${sh.active ? 'ok' : ''}">${sh.active ? 'Ativo' : sh.revoked ? 'Revogado' : 'Expirado'}</span><code style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${base}/review/${sh.token}">${base}/review/${sh.token.slice(0, 10)}…</code>${sh.active ? `<button class="btn sm" data-copy="${base}/review/${sh.token}">Copiar</button><button class="btn sm danger" data-revoke="${sh.token}">Revogar</button>` : ''}</div>`).join('') || '<span class="muted" style="font-size:12px">Ainda sem links.</span>'}</div></div>`);
  body.onclick = async e => {
    if (e.target.id === 'shNew') { const r = await api(`/api/projects/${P.id}/shares`, { method: 'POST', body: { canApprove: body.querySelector('#shA').checked, days: body.querySelector('#shD').value } }); kickJobs(); await navigator.clipboard?.writeText(`${base}${r.path}`).catch(() => { }); toast('Link criado e copiado'); P.status = P.status === 'draft' || !P.status ? 'review' : P.status; $('#modalBack').hidden = true; shareDialog(); const ss = $('#statusSel', el); if (ss) ss.value = P.status; }
    const c = e.target.closest('[data-copy]'); if (c) { await navigator.clipboard?.writeText(c.dataset.copy).catch(() => { }); toast('Link copiado'); }
    const rv = e.target.closest('[data-revoke]'); if (rv) { await api(`/api/shares/${rv.dataset.revoke}`, { method: 'DELETE' }); toast('Link revogado — deixou de funcionar'); $('#modalBack').hidden = true; shareDialog(); }
  };
  modal({ title: 'Partilhar para revisão', width: 560, body, actions: [{ label: 'Fechar' }] });
}
async function versionsDialog() {
  if (!(await saveOrStop())) return;
  const vs = await api(`/api/projects/${P.id}/versions`);
  const r = await modal({ title: 'Versões guardadas', width: 460, body: `<p class="muted" style="margin:0">É guardada uma versão a cada 2 minutos de edição (até 40). Restaurar substitui o estado atual, mas o atual fica também guardado como versão.</p>
    <div style="display:grid;gap:4px;max-height:50vh;overflow:auto">${vs.map(v => `<button class="btn" style="justify-content:space-between" data-ver="${v.t}"><span>${new Date(v.t).toLocaleString('pt-PT')}</span><span class="muted">Restaurar</span></button>`).join('') || '<span class="muted">Ainda sem versões.</span>'}</div>`, actions: [{ label: 'Fechar', value: null }] });
  void r;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('#modal [data-ver]'); if (!b || !P) return;
  $('#modalBack').hidden = true;
  if (!(await confirmDlg('Restaurar esta versão?', new Date(Number(b.dataset.ver)).toLocaleString('pt-PT'), 'Restaurar'))) return;
  P = await api(`/api/projects/${P.id}/restore`, { method: 'POST', body: { t: Number(b.dataset.ver) } });
  undo = []; redo = []; renderAll(); toast('Versão restaurada');
});

// =====================================================================
// Funcionalidades avançadas: seguimento, sincronização, ritmo, multicâmara,
// gráficos, sons, reprodução fluida e medidores
// =====================================================================

// ---------- seguir objetos ----------
function followCandidates(c) {
  const s0 = c.start, e0 = c.dur != null ? c.start + c.dur : end(c), out = [];
  for (const t of P.tracks) if (t.kind === 'video') for (const v of t.clips) {
    if (v.id === c.id || v.start >= e0 || end(v) <= s0) continue;
    const a = assetById(v.assetId); if (a?.kind !== 'video') continue;
    for (const o of a.objTracks || []) out.push({ key: `${v.id}|${o.id}`, label: `${o.name} · ${a.name}`, v, a, o });
    if (a.hasTrack) out.push({ key: `${v.id}|face`, label: `Rosto principal · ${a.name}`, v, a, face: true });
  }
  return out;
}
function followSection(c) {
  const cands = followCandidates(c);
  if (!cands.length && !c.follow) return '';
  return `<section><span class="sec">Seguir objeto</span>
    <select id="fsel"><option value="">Posição fixa</option>${cands.map(x => `<option value="${esc(x.key)}" ${c.follow?.key === x.key ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select>
    ${c.follow ? srow('Desvio X', 'fdx', -0.5, 0.5, 0.01, c.follow.dx || 0) + srow('Desvio Y', 'fdy', -0.5, 0.5, 0.01, c.follow.dy || 0) : ''}
    <span class="hint">${c.text != null ? 'O texto' : 'O clip'} acompanha o objeto. Usa os desvios para o pôr ao lado (por exemplo, uma etiqueta por cima de uma pessoa).</span></section>`;
}
async function followSamples(cand) {
  const ck = cand.face ? cand.a.id + ':face' : cand.a.id + ':' + cand.o.id;
  if (objTrackCache.has(ck)) return objTrackCache.get(ck);
  let samples;
  if (cand.face) { const tk = tracks.get(cand.a.id) || await api(`/api/assets/${cand.a.id}/track`); samples = faceTracks(tk)[0] || []; }
  else samples = (await api(`/api/assets/${cand.a.id}/objtrack/${cand.o.id}`)).samples;
  objTrackCache.set(ck, samples); return samples;
}
function followFrom(c, cand, samples, dx, dy) {
  const s0 = c.start, e0 = c.dur != null ? c.start + c.dur : end(c);
  const raw = followPoints(cand.v, cand.a, samples, P, { dx, dy, from: s0, to: e0 });
  if (!raw.length) return null;
  const pts = []; // 10 pontos por segundo: os comandos da exportação são por degraus
  for (let t = raw[0].t; t <= raw[raw.length - 1].t + 1e-6; t += 0.1) { const q = pointAt(raw, t); pts.push({ t: r3(t), x: r3(q.x), y: r3(q.y) }); }
  return { key: cand.key, dx, dy, points: pts };
}
function bindFollow(box, c) {
  const fs2 = $('#fsel', box); if (!fs2) return;
  fs2.onchange = async () => {
    if (!fs2.value) return mutate(() => c.follow = null);
    const cand = followCandidates(c).find(x => x.key === fs2.value); if (!cand) return;
    try { const smp = await followSamples(cand); const f = followFrom(c, cand, smp, 0, c.text != null ? -0.12 : 0); if (!f) return toast('O objeto não aparece no intervalo deste clip.', true); mutate(() => c.follow = f); }
    catch (e) { toast(e.message, true); }
  };
  const upd = () => { const cand = followCandidates(c).find(x => x.key === c.follow?.key); const smp = cand && objTrackCache.get(cand.face ? cand.a.id + ':face' : cand.a.id + ':' + cand.o.id); if (smp) { const f = followFrom(c, cand, smp, c.follow.dx, c.follow.dy); if (f) c.follow.points = f.points; } };
  bindSrow(box, 'fdx', v => live(() => { c.follow.dx = v; upd(); }));
  bindSrow(box, 'fdy', v => live(() => { c.follow.dy = v; upd(); }));
}
// volta a calcular percursos quando o clip seguido mudou de sítio (com amostras já em cache)
function refreshFollowers() {
  for (const t of P.tracks) for (const c of t.clips) {
    if (!c.follow?.key) continue;
    const cand = followCandidates(c).find(x => x.key === c.follow.key); if (!cand) continue;
    const smp = objTrackCache.get(cand.face ? cand.a.id + ':face' : cand.a.id + ':' + cand.o.id); if (!smp) continue;
    const f = followFrom(c, cand, smp, c.follow.dx || 0, c.follow.dy || 0); if (f) c.follow.points = f.points;
  }
}
// desenhar a caixa do objeto a seguir no visor
function pickObject(c, a) {
  if (playhead < c.start || playhead >= end(c)) seek(c.start + 0.01);
  const st = $('#stage', el); const cv = h('<canvas class="pick" style="position:absolute;inset:0;width:100%;height:100%;z-index:300;cursor:crosshair"></canvas>'); st.append(cv);
  cv.width = st.clientWidth; cv.height = st.clientHeight; const g = cv.getContext('2d');
  const hint = () => { g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, 0, cv.width, 30); g.fillStyle = '#fff'; g.font = '13px -apple-system'; g.fillText('Desenha uma caixa justa à volta do objeto · Esc cancela', 12, 20); };
  hint(); let p0 = null;
  cv.onpointerdown = e => { p0 = [e.offsetX, e.offsetY]; cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = e => { if (!p0) return; g.clearRect(0, 0, cv.width, cv.height); hint(); g.strokeStyle = '#F5B83D'; g.lineWidth = 2; g.strokeRect(p0[0], p0[1], e.offsetX - p0[0], e.offsetY - p0[1]); };
  const close = () => { cv.remove(); document.removeEventListener('keydown', esc2); };
  const esc2 = e => { if (e.key === 'Escape') close(); }; document.addEventListener('keydown', esc2);
  cv.onpointerup = async e => {
    const p1 = [e.offsetX, e.offsetY]; close(); if (!p0) return;
    const geo = clipGeometry(c, a, P);
    const [x0, y0] = geo.toSource(Math.min(p0[0], p1[0]) / cv.width, Math.min(p0[1], p1[1]) / cv.height);
    const [x1, y1] = geo.toSource(Math.max(p0[0], p1[0]) / cv.width, Math.max(p0[1], p1[1]) / cv.height);
    const box = { x: clamp(x0, 0, 1), y: clamp(y0, 0, 1), w: clamp(x1, 0, 1) - clamp(x0, 0, 1), h: clamp(y1, 0, 1) - clamp(y0, 0, 1) };
    if (box.w < 0.01 || box.h < 0.01) return toast('A caixa é demasiado pequena.', true);
    const name = await promptDlg('Nome do objeto', `Objeto ${(a.objTracks?.length || 0) + 1}`, 'Seguir'); if (name == null) return;
    const sp = c.speed || 1, t0 = c.in + Math.max(0, playhead - c.start) * sp;
    try { await api(`/api/assets/${a.id}/objtrack`, { method: 'POST', body: { t0, t1: c.out, box, name } }); kickJobs(); toast('A seguir o objeto…'); } catch (err) { toast(err.message, true); }
  };
}
// pré-visualização da desfocagem (aproximação com backdrop-filter)
function drawBlurBoxes(st, list, sw, sh) {
  $$('.blurbox', st).forEach(x => x.remove());
  for (const { c, a, z, srcT } of list) {
    const regions = [];
    if (c.blur.faces && tracks.get(a.id)) for (const pts of faceTracks(tracks.get(a.id))) regions.push({ pts, hold: 1.2 / (tracks.get(a.id).rate || 2) });
    for (const oid of c.blur.objects || []) {
      const ck = a.id + ':' + oid, smp = objTrackCache.get(ck);
      if (smp) regions.push({ pts: smp, hold: 0.15 });
      else if (!objTrackCache.has(ck + ':loading')) { objTrackCache.set(ck + ':loading', 1); api(`/api/assets/${a.id}/objtrack/${oid}`).then(r => { objTrackCache.set(ck, r.samples); renderStage(); }).catch(() => { }); }
    }
    const geo = clipGeometry(c, a, P);
    for (const rg of regions) {
      const b = samplePathAt(rg.pts, srcT, rg.hold); if (!b) continue;
      const pad = 1.35, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      const [x0, y0] = geo.toCanvas(cx - b.w * pad / 2, cy - b.h * pad / 2), [x1, y1] = geo.toCanvas(cx + b.w * pad / 2, cy + b.h * pad / 2);
      const d = h('<div class="blurbox"></div>');
      Object.assign(d.style, { left: x0 * sw + 'px', top: y0 * sh + 'px', width: (x1 - x0) * sw + 'px', height: (y1 - y0) * sh + 'px', zIndex: z + 0.5 });
      st.append(d);
    }
  }
}

// ---------- sincronização pelo som ----------
function syncTargets(c) {
  const a = assetById(c.assetId); if (!a?.info?.audio) return [];
  const out = [];
  for (const t of P.tracks) if (!timed(t)) for (const o of t.clips) { if (o.id === c.id || o.assetId === c.assetId) continue; if (assetById(o.assetId)?.info?.audio) out.push({ t, c: o }); }
  return out;
}
async function syncClip(c, refClipId) {
  const ref = findClip(refClipId).c; if (!ref) return;
  toast('A comparar as formas de onda…');
  try {
    const r = await api('/api/sync', { method: 'POST', body: { refId: ref.assetId, otherId: c.assetId } });
    if (r.confidence < 0.2) toast('Sincronizei, mas com pouca certeza: confirma a ouvir.', true);
    mutate(() => {
      const rs = ref.speed || 1; let start = ref.start + (c.in + r.offset - ref.in) / rs;
      if (start < 0) { c.in = r3(c.in - start); start = 0; }
      c.start = r3(start);
      const refA = assetById(ref.assetId), ca = assetById(c.assetId);
      // som externo (só áudio) a acompanhar a câmara: silencia o som da câmara
      if (ca?.kind === 'audio' && refA?.kind === 'video') ref.muted = true;
      if (refA?.kind === 'audio' && ca?.kind === 'video') c.muted = true;
    });
    toast(`Sincronizado (desvio ${r.offset >= 0 ? '+' : ''}${r.offset.toFixed(3)} s). O som da câmara ficou silenciado.`);
  } catch (e) { toast(e.message, true); }
}

// ---------- ritmo ----------
async function detectClipBeats(c, a) {
  toast('A ouvir o ritmo…');
  try {
    const b = await api(`/api/assets/${a.id}/beats`, { method: 'POST' });
    const sp = c.speed || 1, map = x => r3(c.start + (x - c.in) / sp);
    const inClip = x => x >= c.in - 0.01 && x <= c.out + 0.01;
    mutate(() => P.beatGrid = { clipId: c.id, assetId: a.id, bpm: b.bpm, times: b.beats.filter(inClip).map(map), down: b.downbeats.filter(inClip).map(map) });
    toast(`${b.bpm} BPM · ${P.beatGrid.times.length} batidas na linha de tempo`);
  } catch (e) { toast(e.message, true); }
}
function cutToBeats(every) {
  const g = P.beatGrid; if (!g?.times?.length) return;
  const tr = P.tracks.find(t => t.kind === 'video' && !t.multicam && !t.hidden && t.clips.length);
  if (!tr) return toast('Não há clips de vídeo para cortar.', true);
  let n = 0;
  mutate(() => {
    const clips = tr.clips.filter(c => !c.locked);
    for (const c of clips) { const a = assetById(c.assetId); c.maxOut = a?.kind === 'image' ? c.in + 3600 : a?.info?.duration ?? c.out; }
    const first = Math.min(...clips.map(c => c.start));
    n = retimeToBeats(clips, g.times, every, Math.max(first, g.times[0]));
    for (const c of clips) delete c.maxOut;
  });
  toast(n ? `${n} clips alinhados com as batidas` : 'Não consegui alinhar (há batidas suficientes?)', !n);
}

// ---------- multicâmara ----------
function liveCut(k) {
  mutate(() => { addCut(P.multicam, playhead, k); rebuildProgram(P); }, { render: false });
  renderTimeline(); if (!playing) renderStage();
  $$('.mc-angle', el).forEach(x => x.classList.toggle('on', Number(x.dataset.ang) === k));
}
const mcVideos = new Map();
function renderMulticam(pane) {
  const mc = P.multicam;
  const ref = assetById(mc.audioAssetId), tr = transcripts.get(mc.audioAssetId);
  const spk = tr?.speakers?.length > 1 ? tr.speakers : null;
  const cur = [...(mc.cuts || [])].sort((a, b) => a.t - b.t).filter(c => c.t <= playhead + 1e-3).pop()?.angle ?? 0;
  pane.innerHTML = `<div class="mc-grid">${mc.angles.map((g, k) => `<button class="mc-angle ${k === cur ? 'on' : ''}" data-ang="${k}"><div class="mc-v" data-mv="${k}"></div><span><kbd>${k + 1}</kbd> ${esc(g.name)}</span>${g.confidence != null && g.confidence < 0.25 && k ? '<small class="warn">sincronização incerta</small>' : ''}</button>`).join('')}</div>
    <p class="hint">Reproduz e carrega nas teclas 1–${mc.angles.length} (ou clica num ângulo) para cortar em direto. Cada corte fica na pista "Programa".</p>
    <span class="sec">Cortes automáticos por quem fala</span>
    ${spk ? `<div class="insp">${spk.map((sp, i) => `<label class="field"><span><i class="dot" style="background:${sp.color}"></i> ${esc(sp.name)}</span><select data-spk="${mc.audioAssetId}:${i}"><option value="">—</option>${mc.angles.map((g, k) => `<option value="${k}" ${mc.speakerAngles?.[`${mc.audioAssetId}:${i}`] === k ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>`).join('')}
      <label class="field"><span>Plano geral (falas longas)</span><select id="mcWide"><option value="">Nenhum</option>${mc.angles.map((g, k) => `<option value="${k}" ${mc.wide === k ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
      <button class="btn sm primary" id="mcAuto">Gerar cortes</button></div>`
    : `<div class="panel-box"><span>${ref?.hasTranscript ? 'Identifica quem fala na transcrição do som principal para cortar automaticamente.' : 'Transcreve o som principal e identifica quem fala para cortar automaticamente.'}</span>${ref?.hasTranscript ? '' : `<button class="btn sm primary" id="mcTr">Transcrever</button>`}</div>`}
    <span class="sec">Ângulos</span>
    <div class="insp">${mc.angles.map((g, k) => `<div class="row"><input type="text" data-mcn="${k}" value="${esc(g.name)}"><small class="muted">${g.offset >= 0 ? '+' : ''}${g.offset.toFixed(2)} s</small></div>`).join('')}</div>
    <div class="row" style="margin-top:10px"><button class="btn sm" id="mcClear">Limpar cortes</button><span class="muted" style="font-size:12px">${(mc.cuts || []).length} cortes</span></div>`;
  pane.onclick = e => {
    const b = e.target.closest('[data-ang]'); if (b) return liveCut(Number(b.dataset.ang));
    if (e.target.id === 'mcClear') mutate(() => { mc.cuts = [{ t: 0, angle: 0 }]; rebuildProgram(P); });
    if (e.target.id === 'mcTr') api(`/api/assets/${mc.audioAssetId}/transcribe`, { method: 'POST', body: { lang: 'auto', diarize: true } }).then(() => { kickJobs(); toast('A transcrever — depois identifica quem fala na Biblioteca'); }).catch(err => toast(err.message, true));
    if (e.target.id === 'mcAuto') {
      const sa = {}; for (const s2 of $$('[data-spk]', pane)) if (s2.value !== '') sa[s2.dataset.spk] = Number(s2.value);
      if (!Object.keys(sa).length) return toast('Escolhe um ângulo para pelo menos um interveniente.', true);
      const wide = $('#mcWide', pane).value === '' ? null : Number($('#mcWide', pane).value);
      const words = timelineWords().filter(w => w.sp);
      mutate(() => { mc.speakerAngles = sa; mc.wide = wide; mc.cuts = autoCuts(words, { speakerAngles: sa, wide }); rebuildProgram(P); });
      toast(`${mc.cuts.length} cortes gerados — ajusta à mão se quiseres`);
    }
  };
  pane.onchange = e => { const n = e.target.dataset.mcn; if (n != null) mutate(() => mc.angles[Number(n)].name = e.target.value || `Câmara ${Number(n) + 1}`, { render: false }); };
  for (const [k, g] of mc.angles.entries()) {
    let v = mcVideos.get(k);
    if (!v || v.dataset.aid !== g.assetId) { v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = `/api/assets/${g.assetId}/file`; v.dataset.aid = g.assetId; mcVideos.set(k, v); }
    $(`[data-mv="${k}"]`, pane)?.append(v);
  }
  updateMcPreviews(false);
}
function updateMcPreviews(fromLoop) {
  const mc = P.multicam; if (!mc) return;
  for (const [k, v] of mcVideos) {
    const g = mc.angles[k]; if (!g) continue;
    const want = playhead - g.offset, inside = want >= 0 && want <= g.dur;
    v.style.opacity = inside ? 1 : 0.25;
    if (playing && inside) { if (v.paused) { v.currentTime = want; v.play().catch(() => { }); } else if (Math.abs(v.currentTime - want) > 0.35) v.currentTime = want; }
    else { if (!v.paused) v.pause(); if (!fromLoop && inside && Math.abs(v.currentTime - want) > 0.05) v.currentTime = want; }
  }
  if (fromLoop) { const cur = [...(mc.cuts || [])].sort((a, b) => a.t - b.t).filter(c => c.t <= playhead + 1e-3).pop()?.angle ?? 0; $$('.mc-angle', el).forEach(x => x.classList.toggle('on', Number(x.dataset.ang) === cur)); }
}

// ---------- gráficos animados e sons ----------
function textTrackFree(s0, e0) {
  let tr = P.tracks.filter(t => t.kind === 'text').find(t => !t.locked && !t.clips.some(c => c.start < e0 && c.start + c.dur > s0));
  if (!tr) { tr = { id: uid(), kind: 'text', name: `Texto ${P.tracks.filter(t => t.kind === 'text').length + 1}`, clips: [] }; P.tracks.unshift(tr); }
  return tr;
}
function addTemplate(tpl) {
  if (!tpl) return;
  const items = tpl.build(), grp = items.length > 1 ? uid() : null, t0 = playhead;
  mutate(() => {
    sel = new Set();
    for (const it of items) {
      const start = r3(t0 + (it.at || 0));
      const c = { id: uid(), text: it.text, style: structuredClone(it.style), pos: { ...it.pos }, anim: it.anim, animDur: it.animDur, dur: it.dur, start, group: grp };
      textTrackFree(start, start + it.dur).clips.push(c); sel.add(c.id);
    }
  });
  toast(`${tpl.name} inserido — seleciona cada parte para editar o texto`);
}
function insertSfx(aid) {
  const a = assetById(aid); if (!a) return;
  const d = a.info?.duration || 1, s0 = playhead, e0 = playhead + d;
  mutate(() => {
    let tr = P.tracks.find(t => t.kind === 'audio' && !t.role && !t.locked && /efeito/i.test(t.name) && !t.clips.some(c => c.start < e0 && end(c) > s0))
      || P.tracks.find(t => t.kind === 'audio' && !t.role && !t.locked && !t.clips.some(c => c.start < e0 && end(c) > s0));
    if (!tr) { tr = { id: uid(), kind: 'audio', name: 'Efeitos', clips: [] }; P.tracks.push(tr); }
    const c = { id: uid(), assetId: aid, start: r3(s0), in: 0, out: d, volume: 0.8 }; tr.clips.push(c); sel = new Set([c.id]);
  });
}

// ---------- reprodução fluida (render em segundo plano) ----------
function smoothVideo() {
  const st = $('#stage', el); let v = $('.pv-video', st);
  if (!v) { v = document.createElement('video'); v.className = 'pv-video'; v.playsInline = true; st.append(v); }
  if (v.dataset.src !== pv.url) { v.src = pv.url; v.dataset.src = pv.url; }
  return v;
}
async function ensurePreview() {
  if (pv.job) return;
  if (!(await saveOrStop())) return;
  pv.reqRev = pv.rev || 0;
  try {
    const r = await api(`/api/projects/${P.id}/preview-render`, { method: 'POST', body: { project: P } });
    if (r.ready) { pv.url = r.url; pv.key = r.key; pv.stale = false; }
    else { pv.job = r.jobId; kickJobs(); $('#smoothBtn', el)?.classList.add('busy'); toast('A preparar a reprodução fluida… (continua a editar)'); }
  } catch (e) { toast(e.message, true); }
}
function toggleSmooth() {
  pv.on = !pv.on; $('#smoothBtn', el).classList.toggle('on', pv.on);
  if (pv.on) { if (pv.stale || !pv.url) ensurePreview(); else toast('Reprodução fluida ligada'); }
  else if (playing) { stop(); play(); }
}

// ---------- medidores ----------
const SCOPES = [['wave', 'Forma de onda'], ['parade', 'Parada RGB'], ['vector', 'Vectorscópio'], ['hist', 'Histograma']];
function renderScopes() {
  const box = $('#scopes', el); if (!box) return;
  box.hidden = !scopeMode; if (!scopeMode) return;
  box.innerHTML = `<div class="sc-tabs">${SCOPES.map(([k, l]) => `<button data-sc="${k}" class="${scopeMode === k ? 'on' : ''}">${l}</button>`).join('')}</div><canvas width="360" height="200"></canvas><div class="sc-stats" aria-live="polite">A medir…</div>`;
  box.onclick = e => { const b = e.target.closest('[data-sc]'); if (b) { scopeMode = b.dataset.sc; renderScopes(); } };
  queueScope(true);
}
let scopeImg = null;
function queueScope(now) {
  if (!scopeMode || playing || !el) return;
  clearTimeout(scopeT);
  scopeT = setTimeout(async () => {
    try {
      const r = await api(`/api/projects/${P.id}/frame`, { method: 'POST', body: { t: playhead, project: P } });
      const img = new Image(); img.src = r.url; await img.decode(); scopeImg = img; scopeFromElement(img);
    } catch { }
  }, now ? 0 : 450);
}
function scopeFromElement(src) {
  const box = $('#scopes', el); if (!box || box.hidden) return;
  const w = 256, hh = Math.round(256 * P.height / P.width);
  const off = scopeFromElement.cv || (scopeFromElement.cv = document.createElement('canvas'));
  off.width = w; off.height = hh; const g = off.getContext('2d', { willReadFrequently: true });
  try { g.drawImage(src, 0, 0, w, hh); } catch { return; }
  const st = drawScope($('canvas', box), g.getImageData(0, 0, w, hh), scopeMode);
  const pct = v => (v * 100).toFixed(v < 0.01 ? 2 : 1) + '%';
  const warn = st.low > 0.01 || st.high > 0.01 || st.sat > 0.005;
  $('.sc-stats', box).innerHTML = `${warn ? '<b class="warn">Fora dos limites de TV</b> · ' : '<b class="ok">Dentro dos limites de TV</b> · '}pretos cortados ${pct(st.low)} · brancos cortados ${pct(st.high)} · saturação excessiva ${pct(st.sat)}${playing ? ' · aproximado' : ''}`;
}
