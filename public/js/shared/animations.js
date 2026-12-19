// Animações de clip (imagens e vídeos): entrada, saída e contínua, como as do Movavi.
// Guardadas no clip como c.anim = { in, inDur, out, outDur, loop }.
// As mesmas curvas servem o visor (animAt) e a exportação (animPlan → pontos por segmento e expressões FFmpeg).
// Valores: dx/dy em frações do quadro, s = escala (multiplica), r = graus (soma), o = opacidade (multiplica).

const eOut = p => 1 - (1 - p) ** 3;
const eIn = p => p * p * p;
const eBack = p => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2; };
const eInBack = p => { const c1 = 1.70158, c3 = c1 + 1; return c3 * p ** 3 - c1 * p * p; };
const eBounce = p => {
  const n = 7.5625, d = 2.75;
  if (p < 1 / d) return n * p * p;
  if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
  if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375;
  return n * (p -= 2.625 / d) * p + 0.984375;
};
const eElastic = p => p <= 0 ? 0 : p >= 1 ? 1 : 2 ** (-10 * p) * Math.sin((p * 10 - 0.75) * (2 * Math.PI) / 3) + 1;
const OFF = 1.1; // fora do quadro
const MINS = 0.05;

// p: 0 → 1 ao longo da entrada; no fim tem de dar o estado normal
const IN = {
  fade: { label: 'Aparecer', f: p => ({ o: p }), fade: true },
  slideL: { label: 'Da esquerda', f: p => ({ dx: -(1 - eOut(p)) * OFF }) },
  slideR: { label: 'Da direita', f: p => ({ dx: (1 - eOut(p)) * OFF }) },
  slideU: { label: 'De cima', f: p => ({ dy: -(1 - eOut(p)) * OFF }) },
  slideD: { label: 'De baixo', f: p => ({ dy: (1 - eOut(p)) * OFF }) },
  grow: { label: 'Crescer', f: p => ({ s: MINS + (1 - MINS) * eOut(p), o: p }), fade: true },
  shrink: { label: 'Encolher', f: p => ({ s: 1.6 - 0.6 * eOut(p), o: p }), fade: true },
  rise: { label: 'Subir suave', f: p => ({ dy: 0.12 * (1 - eOut(p)), o: p }), fade: true },
  drop: { label: 'Cair', f: p => ({ dy: -(1 - eBounce(p)) * OFF }) },
  balloon: { label: 'Balão', f: p => ({ s: Math.max(MINS, eBack(p)) }) },
  rebound: { label: 'Ressalto', f: p => ({ dx: -(1 - eElastic(p)) * OFF }) },
  diagonal: { label: 'Em diagonal', f: p => ({ dx: -(1 - eBack(p)) * OFF, dy: -(1 - eBack(p)) * OFF }) },
  spin: { label: 'Rodar', f: p => ({ r: -180 * (1 - eOut(p)), s: 0.6 + 0.4 * eOut(p), o: p }), fade: true },
  vortex: { label: 'Vórtice', f: p => ({ r: -540 * (1 - eOut(p)), s: MINS + (1 - MINS) * eOut(p), o: p }), fade: true },
  tumble: { label: 'Rebolar', f: p => ({ dx: -(1 - eOut(p)) * OFF, r: -360 * (1 - eOut(p)) }) },
  pendulum: { label: 'Pêndulo', f: p => ({ r: 30 * (1 - eElastic(p)) }) },
};
// p: 0 → 1 ao longo da saída; no início tem de dar o estado normal. Por omissão, a entrada ao contrário.
const OUT = {
  fade: { label: 'Desaparecer' },
  slideL: { label: 'Para a esquerda' },
  slideR: { label: 'Para a direita' },
  slideU: { label: 'Para cima' },
  slideD: { label: 'Para baixo' },
  grow: { label: 'Encolher até sumir' },
  shrink: { label: 'Crescer e sumir' },
  rise: { label: 'Descer suave' },
  drop: { label: 'Cair', f: p => ({ dy: eIn(p) * OFF }) },
  balloon: { label: 'Balão' },
  rebound: { label: 'Ressalto', f: p => ({ dx: eInBack(p) * OFF }) },
  diagonal: { label: 'Em diagonal', f: p => ({ dx: eInBack(p) * OFF, dy: eInBack(p) * OFF }) },
  spin: { label: 'Rodar' },
  vortex: { label: 'Vórtice' },
  tumble: { label: 'Rebolar', f: p => ({ dx: eIn(p) * OFF, r: 360 * eIn(p) }) },
  pendulum: { label: 'Pêndulo' },
};
for (const [k, v] of Object.entries(OUT)) { if (!v.f) v.f = p => IN[k].f(1 - p); v.fade = IN[k].fade; }

// contínuas: função do tempo do clip (s) e a mesma expressão para o FFmpeg (variável t)
const LOOP = {
  pulse: { label: 'Pulsar', js: t => ({ s: 1 + 0.05 * Math.sin(2 * Math.PI * t / 1.2) }), ex: { s: '1+0.05*sin(2*PI*t/1.2)' } },
  heartbeat: { label: 'Batimento', js: t => ({ s: 1 + 0.07 * Math.max(0, Math.sin(2 * Math.PI * t / 0.9)) ** 8 }), ex: { s: '1+0.07*pow(max(0,sin(2*PI*t/0.9)),8)' } },
  swing: { label: 'Baloiçar', js: t => ({ r: 4 * Math.sin(2 * Math.PI * t / 2) }), ex: { r: '4*sin(2*PI*t/2)' } },
  float: { label: 'Flutuar', js: t => ({ dy: 0.015 * Math.sin(2 * Math.PI * t / 2.4) }), ex: { dy: '0.015*sin(2*PI*t/2.4)' } },
  wave: { label: 'Ondular', js: t => ({ dx: 0.02 * Math.sin(2 * Math.PI * t / 3), dy: 0.02 * Math.cos(2 * Math.PI * t / 3) }), ex: { dx: '0.02*sin(2*PI*t/3)', dy: '0.02*cos(2*PI*t/3)' } },
  shake: { label: 'Tremer', js: t => ({ dx: 0.004 * Math.sin(2 * Math.PI * t * 11), dy: 0.004 * Math.sin(2 * Math.PI * t * 13) }), ex: { dx: '0.004*sin(2*PI*t*11)', dy: '0.004*sin(2*PI*t*13)' } },
  spin: { label: 'Girar sem parar', js: t => ({ r: 360 * t / 6 }), ex: { r: '360*t/6' } },
};

const list = o => Object.entries(o).map(([id, v]) => ({ id, label: v.label }));
export const ANIM_IN = list(IN), ANIM_OUT = list(OUT), ANIM_LOOP = list(LOOP);
export const animLabel = (kind, id) => ({ in: IN, out: OUT, loop: LOOP }[kind]?.[id]?.label || '');
export const hasAnim = a => !!(a && (IN[a.in] || OUT[a.out] || LOOP[a.loop]));

const ID = () => ({ dx: 0, dy: 0, s: 1, r: 0, o: 1 });
const add = (A, v) => { if (!v) return A; A.dx += v.dx || 0; A.dy += v.dy || 0; A.s *= v.s ?? 1; A.r += v.r || 0; A.o *= v.o ?? 1; return A; };
// durações efetivas (se não couberem no clip, encolhem na mesma proporção)
function durs(a, L) {
  let di = IN[a?.in] ? Math.max(0.1, Number(a.inDur) || 0.8) : 0, dO = OUT[a?.out] ? Math.max(0.1, Number(a.outDur) || 0.8) : 0;
  if (di + dO > L && di + dO > 0) { const k = L / (di + dO); di *= k; dO *= k; }
  return [di, dO];
}
function inOut(a, lt, L, di, dO) {
  const A = ID();
  if (di && lt < di) add(A, IN[a.in].f(Math.max(0, lt / di)));
  if (dO && lt > L - dO) add(A, OUT[a.out].f(Math.min(1, (lt - (L - dO)) / dO)));
  return A;
}
// visor: estado no tempo lt (s desde o início do clip), L = duração do clip na linha de tempo
export function animAt(a, lt, L) {
  if (!hasAnim(a)) return ID();
  const [di, dO] = durs(a, L);
  const A = inOut(a, lt, L, di, dO);
  if (LOOP[a.loop]) add(A, LOOP[a.loop].js(Math.max(0, lt)));
  A.s = Math.max(MINS, A.s);
  return A;
}

// exportação: pontos {t,v} (tempo do clip) por canal, fades lineares e expressões das contínuas
export function animPlan(a, L) {
  const P = { dx: [], dy: [], s: [], r: [], fadeIn: 0, fadeOut: 0, loop: {}, maxS: 1 };
  if (!hasAnim(a)) return null;
  const [di, dO] = durs(a, L);
  const N = 16, ts = [];
  if (di) for (let i = 0; i <= N; i++) ts.push(di * i / N);
  if (dO) for (let i = 0; i <= N; i++) ts.push(L - dO + dO * i / N);
  const used = { dx: false, dy: false, s: false, r: false };
  for (const t of ts) {
    const A = inOut(a, Math.min(L, t), L, di, dO);
    for (const k of Object.keys(used)) if (Math.abs(A[k] - (k === 's' ? 1 : 0)) > 1e-6) used[k] = true;
    P.dx.push({ t, v: A.dx }); P.dy.push({ t, v: A.dy }); P.s.push({ t, v: Math.max(MINS, A.s) }); P.r.push({ t, v: A.r });
    P.maxS = Math.max(P.maxS, A.s);
  }
  for (const k of Object.keys(used)) if (!used[k]) P[k] = [];
  if (di && IN[a.in].fade) P.fadeIn = di;
  if (dO && OUT[a.out].fade) P.fadeOut = dO;
  if (LOOP[a.loop]) { P.loop = { ...LOOP[a.loop].ex }; if (P.loop.s) P.maxS *= 1.1; }
  // arredonda para expressões curtas
  for (const k of ['dx', 'dy', 's', 'r']) P[k] = P[k].map(p => ({ t: Math.round(p.t * 1000) / 1000, v: Math.round(p.v * 10000) / 10000 }));
  return P;
}
