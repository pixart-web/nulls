// Fotogramas-chave (keyframes) com curvas de aceleração.
// Guardados no clip como c.keyframes = { <parâmetro>: [{ t, v, e?, bz? }] } — t em segundos desde o início do clip.
// `e` é a curva do troço que COMEÇA nesse ponto: linear (omissão), inout, in, out, hold ou bezier (com bz = [x1, y1, x2, y2]).
// O mesmo cálculo serve o visor (kfValue) e a exportação (kfLinear → pontos lineares para as expressões do FFmpeg).

export const EASES = [
  ['linear', 'Linear'], ['inout', 'Suave (entra e sai devagar)'], ['out', 'Abrandar no fim'], ['in', 'Acelerar no início'],
  ['hold', 'Manter e saltar'], ['bezier', 'Curva própria'],
];
export const easeLabel = e => (EASES.find(x => x[0] === (e || 'linear')) || EASES[0])[1];

// parâmetros animáveis: clips de vídeo/imagem e clips de efeito
export const KF_CLIP = [
  { k: 'scale', label: 'Escala', min: 0.05, max: 3, step: 0.01, base: c => c.transform?.scale ?? 1 },
  { k: 'x', label: 'Posição X', min: -1, max: 1, step: 0.01, base: c => c.transform?.x || 0 },
  { k: 'y', label: 'Posição Y', min: -1, max: 1, step: 0.01, base: c => c.transform?.y || 0 },
  { k: 'rotation', label: 'Rotação', min: -180, max: 180, step: 1, base: c => c.transform?.rotation || 0 },
  { k: 'opacity', label: 'Opacidade', min: 0, max: 1, step: 0.01, base: c => c.opacity ?? 1 },
];
export const KF_FX = [{ k: 'amount', label: 'Intensidade', min: 0, max: 1, step: 0.01, base: c => c.amount ?? 1 }];
export const kfSpec = (k, fx) => (fx ? KF_FX : KF_CLIP).find(p => p.k === k);

const clamp01 = v => Math.min(1, Math.max(0, v));
// cubic-bezier como no CSS: x(s) = p, devolve y(s)
export function bezier(x1, y1, x2, y2) {
  x1 = clamp01(x1); x2 = clamp01(x2);
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = s => ((ax * s + bx) * s + cx) * s, dX = s => (3 * ax * s + 2 * bx) * s + cx, Y = s => ((ay * s + by) * s + cy) * s;
  return p => {
    if (p <= 0) return 0; if (p >= 1) return 1;
    let s = p;
    for (let i = 0; i < 8; i++) { const d = dX(s); if (Math.abs(d) < 1e-6) break; const e = X(s) - p; if (Math.abs(e) < 1e-6) break; s -= e / d; }
    if (s < 0 || s > 1 || Math.abs(X(s) - p) > 1e-4) { let lo = 0, hi = 1; s = p; for (let i = 0; i < 30; i++) { if (X(s) < p) lo = s; else hi = s; s = (lo + hi) / 2; } }
    return Y(s);
  };
}
const PRESET = { inout: [0.42, 0, 0.58, 1], in: [0.42, 0, 1, 1], out: [0, 0, 0.58, 1] };
export const easeHandles = k => (k.e === 'bezier' && Array.isArray(k.bz) ? k.bz : PRESET[k.e] || [0.25, 0.25, 0.75, 0.75]);
export function easeFn(k) {
  if (!k?.e || k.e === 'linear') return p => p;
  if (k.e === 'hold') return p => (p >= 1 ? 1 : 0);
  return bezier(...easeHandles(k));
}

export const sortKf = kfs => [...(kfs || [])].filter(k => Number.isFinite(k?.t) && Number.isFinite(k?.v)).sort((a, b) => a.t - b.t);

// valor no tempo t (antes do primeiro ponto vale o primeiro; depois do último, o último)
export function kfValue(kfs, t, def) {
  const k = sortKf(kfs); if (!k.length) return def;
  if (t <= k[0].t) return k[0].v;
  const L = k[k.length - 1]; if (t >= L.t) return L.v;
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i], b = k[i + 1];
    if (t >= a.t && t <= b.t) { const span = b.t - a.t; if (span <= 1e-9) return b.v; return a.v + (b.v - a.v) * easeFn(a)((t - a.t) / span); }
  }
  return L.v;
}

// pontos lineares equivalentes (curvas amostradas; «manter» vira um degrau)
export function kfLinear(kfs, n = 12) {
  const k = sortKf(kfs); if (k.length < 2) return k.map(x => ({ t: x.t, v: x.v }));
  const out = [];
  const push = (t, v) => { const r = { t: Math.round(t * 1000) / 1000, v: Math.round(v * 10000) / 10000 }; const l = out[out.length - 1]; if (!l || r.t > l.t) out.push(r); else l.v = r.v; };
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i], b = k[i + 1], span = b.t - a.t;
    push(a.t, a.v);
    if (span <= 1e-6) continue;
    if (a.e === 'hold') { push(b.t - Math.min(0.001, span / 2), a.v); continue; }
    if (a.e && a.e !== 'linear') { const f = easeFn(a), m = Math.max(4, Math.min(48, Math.round(n * Math.max(1, span)))); for (let j = 1; j < m; j++) push(a.t + span * j / m, a.v + (b.v - a.v) * f(j / m)); }
  }
  push(k[k.length - 1].t, k[k.length - 1].v);
  return out;
}

// edição: tolerância de meio fotograma
export const kfIndexAt = (kfs, t, eps = 0.02) => (kfs || []).findIndex(k => Math.abs(k.t - t) <= eps);
export function setKf(kfs, t, v, eps = 0.02) {
  const k = kfs ? [...kfs] : []; const i = kfIndexAt(k, t, eps);
  const r = Math.round(t * 1000) / 1000;
  if (i >= 0) k[i] = { ...k[i], v }; else k.push({ t: Math.max(0, r), v });
  return sortKf(k).map(x => ({ ...x }));
}
export function removeKf(kfs, t, eps = 0.02) { const i = kfIndexAt(kfs, t, eps); if (i < 0) return kfs; const k = [...kfs]; k.splice(i, 1); return k; }
export function kfTimes(keyframes) { const s = new Set(); for (const v of Object.values(keyframes || {})) for (const k of v || []) s.add(Math.round(k.t * 1000) / 1000); return [...s].sort((a, b) => a - b); }
export const hasKf = (keyframes, k) => !!keyframes?.[k]?.length;

// dividir um clip em `cut` (tempo do clip): as duas metades ficam com um ponto no corte com o valor desse instante
export function splitKeyframes(keyframes, cut) {
  if (!keyframes) return [keyframes, keyframes];
  const L = {}, R = {};
  for (const [p, arr] of Object.entries(keyframes)) {
    const k = sortKf(arr); if (!k.length) continue;
    const v = kfValue(k, cut, k[0].v);
    const prev = [...k].reverse().find(x => x.t <= cut);
    L[p] = setKf(k.filter(x => x.t < cut - 0.001), cut, v, 0.001);
    R[p] = setKf(k.filter(x => x.t > cut + 0.001).map(x => ({ ...x, t: Math.round((x.t - cut) * 1000) / 1000 })), 0, v, 0.001);
    if (prev?.e) { const r0 = R[p].find(x => x.t === 0); if (r0) { r0.e = prev.e; if (prev.bz) r0.bz = prev.bz; } }
  }
  return [L, R];
}
export function shiftKeyframes(keyframes, dt) {
  if (!keyframes) return keyframes; const o = {};
  for (const [p, arr] of Object.entries(keyframes)) o[p] = (arr || []).map(x => ({ ...x, t: x.t - dt }));
  return o;
}
