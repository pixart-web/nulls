// Funções auxiliares do editor: geometria fonte ↔ visor, gráficos animados, medidores de imagem e corte ao ritmo.

// ---------- geometria: coordenadas normalizadas da fonte ↔ do quadro do projeto ----------
// Considera preencher/mostrar tudo, escala e posição do clip (ignora rotação e recorte).
export function clipGeometry(c, a, P) {
  const sw = a?.info?.displayWidth || a?.info?.width || P.width, sh = a?.info?.height || P.height;
  const sc = c.transform?.scale ?? 1;
  const k = (c.fit === 'fit' ? Math.min(P.width / sw, P.height / sh) : Math.max(P.width / sw, P.height / sh)) * sc;
  const dw = sw * k / P.width, dh = sh * k / P.height; // tamanho no quadro (fração)
  const x0 = (1 - dw) / 2 + (c.transform?.x || 0), y0 = (1 - dh) / 2 + (c.transform?.y || 0);
  return {
    toCanvas: (nx, ny) => [x0 + nx * dw, y0 + ny * dh],
    toSource: (cx, cy) => [(cx - x0) / dw, (cy - y0) / dh],
    scale: [dw, dh],
  };
}

// Percurso de um objeto seguido (tempo da fonte) → pontos na linha de tempo (centro do objeto no quadro)
export function followPoints(videoClip, asset, samples, P, { dx = 0, dy = 0, from = -Infinity, to = Infinity } = {}) {
  const g = clipGeometry(videoClip, asset, P), sp = videoClip.speed || 1, pts = [];
  for (const s of samples) {
    if (s.t < videoClip.in - 0.01 || s.t > videoClip.out + 0.01) continue;
    const t = videoClip.start + (s.t - videoClip.in) / sp;
    if (t < from - 0.05 || t > to + 0.05) continue;
    const [x, y] = g.toCanvas(s.x + s.w / 2, s.y + s.h / 2);
    pts.push({ t: Math.round(t * 1000) / 1000, x: Math.round((x + dx) * 1000) / 1000, y: Math.round((y + dy) * 1000) / 1000 });
  }
  return pts;
}
export function pointAt(points, t) {
  if (!points?.length) return null;
  if (t <= points[0].t) return points[0]; if (t >= points[points.length - 1].t) return points[points.length - 1];
  for (let i = 0; i < points.length - 1; i++) { const a = points[i], b = points[i + 1]; if (t >= a.t && t <= b.t) { const k = (t - a.t) / (b.t - a.t || 1); return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }; } }
  return null;
}
export function samplePathAt(pts, t, hold) {
  if (!pts?.length || t < pts[0].t - hold || t > pts[pts.length - 1].t + hold) return null;
  for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1]; if (t >= a.t && t <= b.t) { if (b.t - a.t > hold * 2) return t - a.t < hold ? a : t > b.t - hold ? b : null; const k = (t - a.t) / (b.t - a.t || 1); return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k }; } }
  return t < pts[0].t ? pts[0] : pts[pts.length - 1];
}
// rostos: liga deteções em percursos (igual ao servidor)
export function faceTracks(track, maxTracks = 6) {
  if (!track?.samples?.length) return [];
  const paths = []; const gap = 1.6 / (track.rate || 2);
  for (const s of track.samples) {
    const used = new Set();
    for (const f of [...s.faces].sort((a, b) => b.w * b.h - a.w * a.h)) {
      const cx = f.x + f.w / 2, cy = f.y + f.h / 2; let best = null, bd = 0.25;
      for (const p of paths) { if (used.has(p)) continue; const l = p.pts[p.pts.length - 1]; if (s.t - l.t > gap * 2) continue; const d = Math.hypot(l.x + l.w / 2 - cx, l.y + l.h / 2 - cy); if (d < bd) { bd = d; best = p; } }
      if (!best) { if (paths.length >= maxTracks * 3) continue; best = { pts: [] }; paths.push(best); }
      best.pts.push({ t: s.t, x: f.x, y: f.y, w: f.w, h: f.h }); used.add(best);
    }
  }
  return paths.sort((a, b) => b.pts.length - a.pts.length).slice(0, maxTracks).map(p => p.pts);
}

// ---------- gráficos animados (modelos ligados à marca) ----------
const ink = hex => { const n = parseInt(String(hex).replace('#', '').slice(0, 6), 16); const l = 0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255); return l > 150 ? '#14110A' : '#FFFFFF'; };
export function motionTemplates(brand, vertical) {
  const accent = brand?.colors?.[1] || '#F5B83D', base = brand?.colors?.[0] || '#FFFFFF', font = brand?.font || '';
  const lx = vertical ? 0.5 : 0.26, ly = vertical ? 0.74 : 0.8;
  return [
    { id: 'lt-bar', name: 'Oráculo com barra', sub: 'Nome em caixa da marca + função', build: () => [
      { text: 'Nome Apelido', style: { size: 50, weight: 'black', box: true, boxColor: accent + 'F2', color: ink(accent), font }, pos: { x: lx, y: ly }, anim: 'slideL', animDur: 0.45, dur: 4.5, at: 0 },
      { text: 'Função ou cargo', style: { size: 34, weight: 'medium', box: true, boxColor: '#000000D0', color: base, font }, pos: { x: lx, y: ly + (vertical ? 0.05 : 0.075) }, anim: 'slideL', animDur: 0.45, dur: 4.2, at: 0.25 },
    ] },
    { id: 'lt-clean', name: 'Oráculo limpo', sub: 'Texto com sombra, sem caixa', build: () => [
      { text: 'Nome Apelido', style: { size: 56, weight: 'black', color: base, shadow: true, font }, pos: { x: lx, y: ly }, anim: 'drop', animDur: 0.4, dur: 4.5, at: 0 },
      { text: 'FUNÇÃO', style: { size: 30, weight: 'bold', color: accent, uppercase: true, shadow: true, font }, pos: { x: lx, y: ly + 0.065 }, anim: 'fade', dur: 4.1, at: 0.35 },
    ] },
    { id: 'title', name: 'Título de abertura', sub: 'Título grande + subtítulo', build: () => [
      { text: 'O TEU TÍTULO', style: { size: vertical ? 110 : 130, weight: 'black', stroke: 6, color: base, uppercase: true, font }, pos: { x: 0.5, y: 0.46 }, anim: 'pop', dur: 3.5, at: 0 },
      { text: 'Subtítulo do vídeo', style: { size: 52, weight: 'bold', color: accent, font }, pos: { x: 0.5, y: 0.58 }, anim: 'fade', dur: 3, at: 0.5 },
    ] },
    { id: 'chapter', name: 'Capítulo', sub: 'Número + nome da secção', build: () => [
      { text: 'CAPÍTULO 1', style: { size: 34, weight: 'bold', color: accent, uppercase: true, font }, pos: { x: 0.5, y: 0.43 }, anim: 'drop', animDur: 0.35, dur: 3, at: 0 },
      { text: 'Nome do capítulo', style: { size: 96, weight: 'black', color: base, font }, pos: { x: 0.5, y: 0.52 }, anim: 'pop', dur: 2.8, at: 0.2 },
    ] },
    { id: 'count', name: 'Contagem 3-2-1', sub: 'Números grandes, um por segundo', build: () => ['3', '2', '1'].map((n, i) => ({ text: n, style: { size: 300, weight: 'black', color: i === 2 ? accent : base, stroke: 8, font }, pos: { x: 0.5, y: 0.5 }, anim: 'pop', dur: 0.95, at: i })) },
    { id: 'cta', name: 'Segue / subscreve', sub: 'Chamada à ação com seta', build: () => [
      { text: 'Segue para mais', style: { size: 60, weight: 'black', box: true, boxColor: accent + 'F2', color: ink(accent), font }, pos: { x: 0.5, y: vertical ? 0.8 : 0.82 }, anim: 'pop', dur: 3.5, at: 0 },
      { text: '👉', style: { size: 80, weight: 'bold' }, pos: { x: vertical ? 0.86 : 0.7, y: vertical ? 0.8 : 0.82 }, anim: 'slideR', animDur: 0.5, dur: 3.2, at: 0.3 },
    ] },
    { id: 'location', name: 'Localização', sub: 'Lugar e data no canto', build: () => [
      { text: '📍 Lisboa, Portugal', style: { size: 38, weight: 'bold', box: true, boxColor: '#000000B0', color: base, font }, pos: { x: vertical ? 0.5 : 0.17, y: vertical ? 0.12 : 0.1 }, anim: 'slideL', animDur: 0.4, dur: 4, at: 0 },
    ] },
    { id: 'stat', name: 'Número em destaque', sub: 'Valor grande + legenda', build: () => [
      { text: '+250%', style: { size: 180, weight: 'black', color: accent, stroke: 4, font }, pos: { x: 0.5, y: 0.45 }, anim: 'pop', dur: 3, at: 0 },
      { text: 'de crescimento em 2026', style: { size: 46, weight: 'bold', color: base, font }, pos: { x: 0.5, y: 0.6 }, anim: 'fade', dur: 2.6, at: 0.4 },
    ] },
    { id: 'quote', name: 'Citação com autor', sub: 'Frase + nome a entrar', build: () => [
      { text: '“Uma frase que fica.”', style: { size: 72, weight: 'medium', color: base, font: font || 'Georgia-Italic' }, pos: { x: 0.5, y: 0.47 }, anim: 'fade', dur: 4.5, at: 0 },
      { text: '— Autor', style: { size: 40, weight: 'bold', color: accent, font }, pos: { x: 0.5, y: 0.58 }, anim: 'slideR', animDur: 0.5, dur: 3.8, at: 0.7 },
    ] },
    { id: 'credits', name: 'Créditos finais', sub: 'Texto a subir pelo ecrã', build: () => [
      { text: 'Realização\nNome Apelido\n\nImagem\nNome Apelido\n\nMúsica\nNome Apelido\n\nObrigado por veres', style: { size: 46, weight: 'bold', color: base, align: 'center', font }, pos: { x: 0.5, y: 0.5 }, anim: 'roll', dur: 10, at: 0 },
    ] },
  ];
}

// ---------- medidores de imagem ----------
// Calcula e desenha forma de onda (luma), parada RGB, vectorscópio ou histograma a partir de ImageData.
export function drawScope(cv, img, mode) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  g.fillStyle = '#08090b'; g.fillRect(0, 0, W, H);
  const d = img.data, w = img.width, h = img.height;
  let low = 0, high = 0, n = 0, satHigh = 0;
  const out = g.createImageData(W, H), o = out.data;
  const plot = (x, y, r, gg, b, a = 40) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = ((y | 0) * W + (x | 0)) * 4; o[i] = Math.min(255, o[i] + r * a / 255); o[i + 1] = Math.min(255, o[i + 1] + gg * a / 255); o[i + 2] = Math.min(255, o[i + 2] + b * a / 255); o[i + 3] = 255; };
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const i = (y * w + x) * 4, r = d[i], gg = d[i + 1], b = d[i + 2];
    const Y = 0.2126 * r + 0.7152 * gg + 0.0722 * b; n++;
    // valores de vídeo (16–235): pixels de ecrã ~<4 ou ~>251 correspondem a fora de gama em YUV limitado
    if (Y < 4) low++; if (Y > 251) high++;
    const cb = -0.1146 * r - 0.3854 * gg + 0.5 * b, cr = 0.5 * r - 0.4542 * gg - 0.0458 * b;
    if (Math.hypot(cb, cr) > 118) satHigh++;
    if (mode === 'wave') plot(x / w * W, H - 1 - Y / 255 * (H - 1), 120, 255, 140, 60);
    else if (mode === 'parade') { const third = W / 3, px = x / w * third; plot(px, H - 1 - r / 255 * (H - 1), 255, 60, 60, 70); plot(third + px, H - 1 - gg / 255 * (H - 1), 60, 255, 60, 70); plot(2 * third + px, H - 1 - b / 255 * (H - 1), 70, 110, 255, 70); }
    else if (mode === 'vector') { const s = Math.min(W, H) / 2 - 6; plot(W / 2 + cb / 128 * s, H / 2 - cr / 128 * s, r, gg, b, 90); }
    else { hist[0][r]++; hist[1][gg]++; hist[2][b]++; hist[3][Math.round(Y)]++; }
  }
  if (mode !== 'hist') g.putImageData(out, 0, 0);
  g.strokeStyle = 'rgba(255,255,255,.14)'; g.fillStyle = 'rgba(255,255,255,.45)'; g.font = '10px -apple-system, sans-serif'; g.lineWidth = 1;
  if (mode === 'wave' || mode === 'parade') {
    for (const [v, l] of [[0, '0'], [25, '25'], [50, '50'], [75, '75'], [100, '100']]) { const y = H - 1 - v / 100 * (H - 1); g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); g.fillText(l, 3, Math.max(10, y - 2)); }
    if (mode === 'parade') for (const k of [1, 2]) { g.beginPath(); g.moveTo(W / 3 * k, 0); g.lineTo(W / 3 * k, H); g.stroke(); }
  } else if (mode === 'vector') {
    const s = Math.min(W, H) / 2 - 6; g.beginPath(); g.arc(W / 2, H / 2, s, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(W / 2, H / 2, s * 0.75, 0, Math.PI * 2); g.stroke();
    // alvos das cores primárias a 75% e linha dos tons de pele
    for (const [l, r, gg, b] of [['R', 191, 0, 0], ['G', 0, 191, 0], ['B', 0, 0, 191], ['Cy', 0, 191, 191], ['Mg', 191, 0, 191], ['Yl', 191, 191, 0]]) { const cb = -0.1146 * r - 0.3854 * gg + 0.5 * b, cr = 0.5 * r - 0.4542 * gg - 0.0458 * b; const x = W / 2 + cb / 128 * s, y = H / 2 - cr / 128 * s; g.strokeRect(x - 4, y - 4, 8, 8); g.fillText(l, x + 6, y + 3); }
    const ang = 123 * Math.PI / 180; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(W / 2, H / 2); g.lineTo(W / 2 + Math.cos(ang) * s, H / 2 - Math.sin(ang) * s); g.stroke(); g.setLineDash([]);
  } else {
    const mx = Math.max(1, ...hist.slice(0, 3).flatMap(a => Array.from(a.slice(2, 254))));
    const cols = ['rgba(255,80,80,.55)', 'rgba(80,255,80,.55)', 'rgba(90,130,255,.55)', 'rgba(255,255,255,.7)'];
    hist.forEach((hh, k) => { g.strokeStyle = cols[k]; g.beginPath(); for (let v = 0; v < 256; v++) { const x = v / 255 * (W - 1), y = H - 1 - Math.min(1, hh[v] / mx) * (H - 4); v ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); });
  }
  return { low: low / n, high: high / n, sat: satHigh / n };
}

// ---------- corte ao ritmo ----------
// Reposiciona clips consecutivos para que cada corte caia numa batida (a cada `every` batidas).
export function retimeToBeats(clips, beats, every = 2, startAt = null) {
  const sorted = [...clips].sort((a, b) => a.start - b.start);
  if (!sorted.length || beats.length < 2) return 0;
  let t = startAt ?? sorted[0].start;
  let bi = beats.findIndex(b => b >= t - 0.02); if (bi < 0) return 0;
  t = beats[bi]; let changed = 0;
  for (const c of sorted) {
    const sp = c.speed || 1, maxLen = c.maxOut != null ? (c.maxOut - c.in) / sp : Infinity;
    let nb = bi + every; while (nb < beats.length && beats[nb] - t > maxLen + 0.01 && nb - bi > 1) nb--;
    if (nb >= beats.length) break;
    const L = Math.min(beats[nb] - t, maxLen);
    c.start = Math.round(t * 1000) / 1000; c.out = Math.round((c.in + L * sp) * 1000) / 1000; t = beats[nb]; bi = nb; changed++;
  }
  return changed;
}
