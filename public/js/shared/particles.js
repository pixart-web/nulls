// Atmosfera: chuva, neve, poeira, fagulhas e bokeh.
// Cada efeito são 1–3 camadas de partículas fixas (posições tiradas de uma semente) que deslizam em ciclo:
// na exportação, drawbox desenha a camada uma vez e o filtro scroll fá-la deslizar; no visor, um canvas desenha
// as mesmas partículas nas mesmas posições. Velocidades em alturas/larguras do quadro por segundo.

function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// tamanhos em píxeis para um quadro de 1280 de largura
const SPECS = {
  rain: { color: [235, 240, 255], layers: [
    { n: 70, w: [1, 1.6], h: [16, 28], blur: 0.5, vy: 1.7, vx: -0.16, a: 0.55 },
    { n: 110, w: [1, 1.2], h: [9, 16], blur: 0.9, vy: 1.15, vx: -0.11, a: 0.38 },
    { n: 150, w: [1, 1], h: [4, 8], blur: 1.3, vy: 0.75, vx: -0.07, a: 0.26 }] },
  snow: { color: [255, 255, 255], layers: [
    { n: 45, w: [5, 9], blur: 1.8, vy: 0.11, vx: 0.01, sway: 0.012, period: 5, a: 0.95 },
    { n: 80, w: [3, 6], blur: 1.2, vy: 0.075, vx: 0.006, sway: 0.008, period: 4, a: 0.75 },
    { n: 130, w: [1.5, 3.5], blur: 0.8, vy: 0.05, vx: 0.004, sway: 0.005, period: 3.3, a: 0.55 }] },
  dust: { color: [255, 214, 150], layers: [
    { n: 60, w: [3, 6], blur: 1.4, vy: -0.025, vx: 0.012, sway: 0.01, period: 7, a: 1 },
    { n: 110, w: [2, 3.5], blur: 0.9, vy: -0.015, vx: 0.008, sway: 0.006, period: 5, a: 0.8 }] },
  embers: { color: [255, 120, 30], layers: [
    { n: 40, w: [5, 9], blur: 1.8, vy: -0.32, vx: 0.04, sway: 0.02, period: 2.2, a: 1 },
    { n: 70, w: [3, 5], blur: 1.1, vy: -0.22, vx: 0.03, sway: 0.014, period: 1.7, a: 0.9 }] },
  bokeh: { color: [255, 200, 140], round: true, palette: [[255, 190, 120], [255, 120, 160], [140, 190, 255], [255, 235, 180]], layers: [
    { n: 14, w: [60, 150], blur: 3, vy: -0.018, vx: 0.01, sway: 0.02, period: 9, a: 0.45 },
    { n: 18, w: [30, 70], blur: 2, vy: -0.03, vx: -0.008, sway: 0.015, period: 7, a: 0.4 }] },
};
export const PARTICLE_KINDS = Object.keys(SPECS);

// camadas concretas para um quadro W×H: partículas em frações, já com densidade, tamanho e velocidade aplicados
export function particleLayers(kind, { density = 0.5, size = 0.5, speed = 0.5, seed = 7 } = {}, W = 1280) {
  const S = SPECS[kind]; if (!S) return [];
  const k = W / 1280, dens = 0.35 + 1.3 * density, sz = 0.6 + 0.8 * size, spd = 0.4 + 1.2 * speed;
  return S.layers.map((L, li) => {
    const r = rng(seed * 97 + li * 13 + kind.length * 7), n = Math.max(1, Math.round(L.n * dens)), parts = [];
    for (let i = 0; i < n; i++) {
      const w = (L.w[0] + (L.w[1] - L.w[0]) * r()) * sz * k, h = L.h ? (L.h[0] + (L.h[1] - L.h[0]) * r()) * sz * k : w;
      const col = S.palette ? S.palette[Math.floor(r() * S.palette.length)] : S.color;
      parts.push({ x: r(), y: r(), w: Math.max(1, w), h: Math.max(1, h), col, a: L.a * (0.6 + 0.4 * r()) });
    }
    return { parts, round: !!S.round, blur: L.blur * k * sz, vy: L.vy * spd, vx: L.vx * spd, sway: L.sway || 0, period: L.period || 4 };
  });
}

const frac = v => v - Math.floor(v);
// desvio da camada no instante t (frações do quadro): o mesmo nos dois lados
export function layerOffset(L, t) {
  return { x: frac(L.vx * t + L.sway * Math.sin(2 * Math.PI * t / L.period)), y: frac(L.vy * t) };
}

// visor: desenha num canvas 2D (já dimensionado ao visor)
export function drawParticles(ctx, layers, t, W, H, alpha = 1) {
  ctx.clearRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'lighter';
  for (const L of layers) {
    const o = layerOffset(L, t);
    ctx.filter = L.blur > 0.3 ? `blur(${(L.blur * 0.8).toFixed(1)}px)` : 'none';
    for (const p of L.parts) {
      ctx.fillStyle = `rgba(${p.col[0]},${p.col[1]},${p.col[2]},${(p.a * alpha).toFixed(3)})`;
      const x = frac(p.x + o.x) * W, y = frac(p.y + o.y) * H;
      for (const dx of [0, x + p.w > W ? -W : null]) for (const dy of [0, y + p.h > H ? -H : null]) {
        if (dx === null || dy === null) continue;
        if (L.round || p.w > 8) { ctx.beginPath(); ctx.ellipse(x + dx + p.w / 2, y + dy + p.h / 2, p.w / 2, p.h / 2, 0, 0, Math.PI * 2); ctx.fill(); }
        else ctx.fillRect(x + dx, y + dy, p.w, p.h);
      }
    }
  }
  ctx.filter = 'none'; ctx.globalCompositeOperation = 'source-over';
}

// discos suaves (geq num único fotograma): por canal, soma de cada disco com borda que esbate
export function discs(list) {
  const term = (d, ch) => { const v = Math.round(d.col[ch] * d.a); if (!v) return ''; const r = Math.max(1, d.r).toFixed(1);
    return `${v}*clip((${r}-hypot(X-${d.x.toFixed(1)},Y-${d.y.toFixed(1)}))/(${r}*${(1 - d.edge).toFixed(2)}),0,1)`; };
  const ch = i => `'min(255,${list.map(d => term(d, i)).filter(Boolean).join('+') || '0'})'`;
  return `geq=r=${ch(0)}:g=${ch(1)}:b=${ch(2)}`;
}

// exportação: grafo que soma as camadas e as põe em «ecrã» por cima da entrada `i`.
// t0 = tempo do troço desde o início do clip de efeito (para o movimento continuar entre troços).
export function particleGraph(layers, { W, H, FPS, len, t0, at }, i, o, u) {
  const sw = Math.min(W, 960), shh = Math.max(2, Math.round(sw * H / W / 2) * 2), k = sw / W;
  const lines = [`[${i}]format=gbrp[${u}v]`];
  const outs = [];
  layers.forEach((L, li) => {
    const m = L.sway ? Math.ceil(L.sway * sw) + 2 : 0; // margem para o balanço lateral
    const lw = sw + 2 * m;
    const draw = L.round ? [discs(L.parts.map(p => ({ x: p.x * lw, y: p.y * shh, r: p.w * k / 2, col: p.col, a: p.a, edge: 0.82 })))]
      : L.parts.map(p => {
        const c = p.col.map(v => v.toString(16).padStart(2, '0')).join('');
        return `drawbox=x=${Math.round(p.x * lw)}:y=${Math.round(p.y * shh)}:w=${Math.max(1, Math.round(p.w * k))}:h=${Math.max(1, Math.round(p.h * k))}:color=0x${c}@${p.a.toFixed(2)}:t=fill`;
      });
    const vpos = frac(-L.vy * t0), hpos = frac(-L.vx * t0);
    // a camada é desenhada num só fotograma e repetida (o custo por fotograma é só o deslizar)
    const chain = [`color=c=black:s=${lw}x${shh}:r=${FPS}:d=${(1 / FPS).toFixed(4)}`, 'format=gbrp', ...draw,
      L.blur * k > 0.3 && `gblur=sigma=${(L.blur * k).toFixed(2)}`, `loop=loop=-1:size=1`, `trim=duration=${(len + 0.2).toFixed(3)}`, `setpts=N/${FPS}/TB`,
      `scroll=v=${(-L.vy / FPS).toFixed(6)}:h=${(-L.vx / FPS).toFixed(6)}:vpos=${vpos.toFixed(5)}:hpos=${hpos.toFixed(5)}`,
      m && `crop=w=${sw}:h=${shh}:x='${m}+${(L.sway * sw).toFixed(2)}*sin(2*PI*(t+${t0.toFixed(3)})/${L.period})':y=0`,
      `scale=${W}:${H}:flags=bilinear`, `setpts=PTS+${at.toFixed(3)}/TB`].filter(Boolean);
    lines.push(`${chain.join(',')}[${u}p${li}]`); outs.push(`${u}p${li}`);
  });
  let acc = outs[0];
  for (let j = 1; j < outs.length; j++) { lines.push(`[${acc}][${outs[j]}]blend=all_mode=addition[${u}s${j}]`); acc = `${u}s${j}`; }
  lines.push(`[${u}v][${acc}]blend=all_mode=screen:shortest=1,format=yuv420p[${o}]`);
  return lines;
}
