// Câmara virtual do reenquadramento — partilhado entre servidor (render) e interface (pré-visualização)
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Centro-alvo (0..1, horizontal e vertical) em cada amostra
export function targets(samples, prefer = 'face') {
  return samples.map(s => {
    const faces = (s.faces || []).filter(f => f.c == null || f.c > 0.4);
    if (prefer !== 'object' && faces.length) {
      const f = faces.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a));
      return { t: s.t, x: f.x + f.w / 2, y: f.y + f.h * 0.45, kind: 'face' };
    }
    if (s.salient) return { t: s.t, x: s.salient.x + s.salient.w / 2, y: s.salient.y + s.salient.h / 2, kind: 'obj' };
    return { t: s.t, x: null, y: null };
  });
}

/** Caminho da câmara para o intervalo [in,out] do clip. Devolve [{t (local, s), cx (0..1)}] */
export function cameraPath(asset, clip, dstAR) {
  const info = asset.info;
  const srcAR = info.displayWidth / info.height;
  const horizontal = srcAR > dstAR; // corta nas laterais
  const winFrac = horizontal ? dstAR / srcAR : srcAR / dstAR; // largura (ou altura) relativa da janela
  const samples = (asset.track?.samples || []).filter(s => s.t >= clip.in - 1 && s.t <= clip.out + 1);
  const manual = clip.reframe?.keys;
  const half = winFrac / 2;
  if (clip.reframe?.mode === 'center' || (!samples.length && !manual?.length)) {
    const c = clamp(0.5 + (clip.reframe?.offset || 0), half, 1 - half);
    return { horizontal, winFrac, path: [{ t: 0, c }] };
  }
  let tg = targets(samples, clip.reframe?.prefer).map(p => ({ t: p.t, v: horizontal ? p.x : p.y }));
  // preenche lacunas com o último valor conhecido (ou centro)
  let last = 0.5;
  tg = tg.map(p => { if (p.v == null) return { t: p.t, v: last, gap: true }; last = p.v; return p; });
  // mediana de 5 para tirar falsos positivos
  const med = tg.map((p, i) => { const w = tg.slice(Math.max(0, i - 2), i + 3).map(x => x.v).sort((a, b) => a - b); return { t: p.t, v: w[Math.floor(w.length / 2)] }; });
  // simulação da câmara a 10 Hz: zona morta + suavização + corte em mudanças grandes e persistentes
  const out = []; const step = 0.1;
  const at = t => { let i = med.findIndex(p => p.t > t); if (i <= 0) return med[i === 0 ? 0 : med.length - 1]?.v ?? 0.5; const a = med[i - 1], b = med[i]; return a.v + (b.v - a.v) * (t - a.t) / (b.t - a.t); };
  let cam = clamp(at(clip.in), half, 1 - half), vel = 0;
  const dead = winFrac * 0.18;
  for (let ts = clip.in; ts <= clip.out + 1e-6; ts += step) {
    const target = clamp(at(ts) + (clip.reframe?.offset || 0), half, 1 - half);
    const diff = target - cam;
    const ahead = clamp(at(ts + 0.6) + (clip.reframe?.offset || 0), half, 1 - half);
    if (Math.abs(diff) > winFrac * 0.9 && Math.abs(ahead - target) < winFrac * 0.2) { cam = target; vel = 0; } // corte de cena
    else if (Math.abs(diff) > dead) { vel = vel * 0.75 + diff * 0.06; cam += vel; }
    else vel *= 0.6;
    cam = clamp(cam, half, 1 - half);
    out.push({ t: ts - clip.in, c: cam });
  }
  if (manual?.length) { // correções manuais substituem o automático nos seus instantes (interpolação)
    const keys = [...manual].sort((a, b) => a.t - b.t);
    for (const p of out) {
      const k = keys.findIndex(k => k.t > p.t);
      const a = keys[k <= 0 ? (k === 0 ? 0 : keys.length - 1) : k - 1], b = keys[k <= 0 ? (k === 0 ? 0 : keys.length - 1) : k];
      const v = a === b ? a.c : a.c + (b.c - a.c) * (p.t - a.t) / (b.t - a.t);
      p.c = clamp(v, half, 1 - half);
    }
  }
  return { horizontal, winFrac, path: out };
}

