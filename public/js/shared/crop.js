// Recorte da imagem: contas partilhadas pelo visor, pela ferramenta de recorte e pelos testes.
// c.crop = { l, t, r, b }: fração a retirar de cada lado da imagem de origem.
const r4 = v => Math.round(v * 1e4) / 1e4;
export const MIN = 0.04; // lado mínimo do recorte (fração da origem)
export const hasCrop = cr => !!cr && !!(cr.l || cr.t || cr.r || cr.b);
export const cropToBox = cr => ({ x: cr?.l || 0, y: cr?.t || 0, w: 1 - (cr?.l || 0) - (cr?.r || 0), h: 1 - (cr?.t || 0) - (cr?.b || 0) });
export function boxToCrop(b) {
  const z = v => { const n = r4(Math.max(0, v)); return n < 0.0005 ? 0 : n; };
  const cr = { l: z(b.x), t: z(b.y), r: z(1 - b.x - b.w), b: z(1 - b.y - b.h) };
  return hasCrop(cr) ? cr : null;
}

// Retângulo (fração do quadro) ocupado pela imagem de origem INTEIRA, de modo a que a parte recortada
// preencha (fill) ou caiba (fit) no quadro, centrada. Igual ao que a exportação faz.
export function placeSource(srcW, srcH, W, H, { crop, fit, scale = 1, x = 0, y = 0 } = {}) {
  const b = cropToBox(crop), cw = srcW * b.w, ch = srcH * b.h;
  const k = (fit === 'fit' ? Math.min(W / cw, H / ch) : Math.max(W / cw, H / ch)) * scale;
  const w = srcW * k / W, h = srcH * k / H;
  return { w, h, x: 0.5 + x - (b.x + b.w / 2) * w, y: 0.5 + y - (b.y + b.h / 2) * h };
}

// Maior caixa com a proporção pedida (largura/altura em frações da origem) dentro da caixa atual
export function fitRatio(box, rn) {
  if (!rn) return { ...box };
  let w = box.w, h = w / rn; if (h > box.h) { h = box.h; w = h * rn; }
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

// Arrastar uma pega (n, s, e, w, ne, nw, se, sw) até ao ponto (px, py)
export function resizeBox(box, handle, px, py, rn = null) {
  const cl = (v, a, b) => Math.min(b, Math.max(a, v));
  let x0 = box.x, y0 = box.y, x1 = box.x + box.w, y1 = box.y + box.h;
  if (handle.includes('w')) x0 = cl(px, 0, x1 - MIN); if (handle.includes('e')) x1 = cl(px, x0 + MIN, 1);
  if (handle.includes('n')) y0 = cl(py, 0, y1 - MIN); if (handle.includes('s')) y1 = cl(py, y0 + MIN, 1);
  if (!rn) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  let w = x1 - x0, h = y1 - y0;
  if (handle.length === 2) { // canto: o canto oposto fica fixo
    if (w / h > rn) w = h * rn; else h = w / rn;
    return { x: handle.includes('w') ? x1 - w : x0, y: handle.includes('n') ? y1 - h : y0, w, h };
  }
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2; // lado: cresce a partir do centro do outro eixo
  if (handle === 'n' || handle === 's') { w = Math.min(h * rn, 2 * Math.min(cx, 1 - cx)); h = w / rn; return { x: cx - w / 2, y: handle === 'n' ? y1 - h : y0, w, h }; }
  h = Math.min(w / rn, 2 * Math.min(cy, 1 - cy)); w = h * rn; return { x: handle === 'w' ? x1 - w : x0, y: cy - h / 2, w, h };
}

// Ecrã dividido: recorta a origem à proporção de meio quadro
export function halfCrop(srcW, srcH, W, H) {
  return boxToCrop(fitRatio({ x: 0, y: 0, w: 1, h: 1 }, (W / 2 / H) * (srcH / srcW)));
}

// Tamanho de projeto igual ao recorte (par, lado maior até 3840)
export function cropSize(srcW, srcH, crop) {
  const b = cropToBox(crop), w = srcW * b.w, h = srcH * b.h, k = Math.min(1, 3840 / Math.max(w, h));
  return [w, h].map(v => Math.max(16, Math.round(v * k / 2) * 2));
}
