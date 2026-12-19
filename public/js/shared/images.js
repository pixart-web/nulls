// Acrescentar imagens a um projeto: entre planos (ecrã inteiro), por cima do vídeo, ou como logótipo num canto.
// Funções puras sobre o projeto (usadas pelo editor e pelos testes).
import { randomTransition } from './transitions.js';

const EPS = 0.001;
const r3 = v => Math.round(v * 1000) / 1000;
const len = c => (c.out - c.in) / (c.speed || 1);
const clipEnd = (t, c) => t.kind === 'text' || t.kind === 'fx' ? c.start + c.dur : c.start + len(c);
const projectEnd = P => Math.max(0, ...P.tracks.filter(t => t.kind !== 'fx').flatMap(t => t.clips.map(c => clipEnd(t, c))));

export const CORNERS = { tl: [-1, -1], tr: [1, -1], bl: [-1, 1], br: [1, 1] };
export const LOGO_SCALE = 0.18;

/** Posição de um logótipo no canto (escala relativa ao quadro, margem de ~3%). */
export function cornerTransform(corner = 'tr', scale = LOGO_SCALE, W = 16, H = 9) {
  const [sx, sy] = CORNERS[corner] || CORNERS.tr;
  const m = 0.03, my = m * W / H; // a mesma margem em píxeis nos dois eixos
  return { scale, x: r3(sx * (0.5 - scale / 2 - m)), y: r3(sy * (0.5 - scale / 2 - my)) };
}

/**
 * Coloca imagens no projeto a partir do instante t.
 * opts: { mode: 'slide'|'over'|'logo', dur, toEnd, corner, kenBurns, fit: 'fit'|'fill', transition: id | 'random' | '' }
 * Devolve os ids dos clips criados.
 */
export function placeImages(P, assetIds, opts, uid) {
  const { mode = 'slide', corner = 'tr', kenBurns = false } = opts;
  const t = Math.max(0, opts.t || 0);
  const ids = assetIds.filter(Boolean);
  if (!ids.length) return [];
  let dur = Math.max(0.5, Number(opts.dur) || 4);
  if (mode === 'logo' && opts.toEnd) dur = Math.max(1, (projectEnd(P) - t) / ids.length);
  const total = dur * ids.length;
  const videos = P.tracks.filter(x => x.kind === 'video');
  const main = videos.find(x => !x.locked) || videos[0];
  let tr;
  if (mode === 'slide') {
    tr = main;
    // abre espaço: divide o plano que está no cursor e empurra o que vem depois (vídeo, texto e voz)
    for (const c of [...tr.clips]) {
      if (c.start < t - EPS && clipEnd(tr, c) > t + EPS) {
        const nc = structuredClone(c); nc.id = uid(); nc.start = t; nc.transition = null; nc.fadeIn = 0;
        const cut = c.in + (t - c.start) * (c.speed || 1); nc.in = cut; c.out = cut; c.fadeOut = 0; if (c.keyframes) nc.keyframes = null;
        tr.clips.push(nc);
      }
    }
    for (const x of P.tracks) {
      if (x.locked || x.role === 'music') continue;
      for (const c of x.clips) if (c.start >= t - EPS) c.start = r3(c.start + total);
    }
  } else {
    const free = x => !x.clips.some(c => c.start < t + total - EPS && clipEnd(x, c) > t + EPS);
    const above = P.tracks.slice(P.tracks.indexOf(main) + 1).filter(x => x.kind === 'video' && !x.locked);
    tr = above.find(free);
    if (!tr) {
      tr = { id: uid(), kind: 'video', name: `Vídeo ${videos.length + 1}`, clips: [] };
      const i = P.tracks.map(x => x.kind).lastIndexOf('video');
      P.tracks.splice(i + 1, 0, tr);
    }
  }
  const made = [];
  const trn = opts.transition ? () => ({ type: opts.transition === 'random' ? randomTransition() : opts.transition, dur: Math.min(0.8, dur / 3) }) : null;
  ids.forEach((aid, k) => {
    const c = { id: uid(), assetId: aid, start: r3(t + k * dur), in: 0, out: r3(dur), fit: opts.fit === 'fill' ? 'fill' : 'fit' };
    if (mode === 'logo') { c.fit = 'fit'; c.transform = cornerTransform(corner, LOGO_SCALE, P.width, P.height); }
    if (kenBurns && mode !== 'logo') c.keyframes = { scale: [{ t: 0, v: 1 }, { t: r3(dur), v: 1.12 }] };
    if (mode === 'over' && ids.length === 1) { c.fadeIn = 0.3; c.fadeOut = 0.3; }
    if (trn && mode !== 'logo' && (mode === 'slide' || k > 0)) c.transition = trn();
    tr.clips.push(c); made.push(c.id);
  });
  // entre planos: o vídeo que continua depois das imagens também entra com a transição
  if (trn && mode === 'slide') { const nx = tr.clips.find(c => Math.abs(c.start - (t + total)) < EPS && !made.includes(c.id)); if (nx) nx.transition = trn(); }
  return made;
}
