// Editor de curvas: gráfico dos fotogramas-chave de um parâmetro ao longo do clip.
// Arrastar pontos (tempo e valor), clicar no vazio para criar, duplo clique para apagar,
// escolher a curva de cada troço e arrastar as alças da «curva própria».
import { $, esc, h, fmtT } from '../core.js';
import { EASES, kfSpec, kfValue, sortKf, easeHandles, KF_CLIP, KF_FX } from '../shared/keyframes.js';

const GW = 620, GH = 240, PAD = 28;

// ctx: { clip, fx, length, now() → tempo do clip, live(fn), mutate(fn), seekClip(t), onChange() }
export function openCurves(ctx, firstParam) {
  const { clip: c } = ctx;
  const specs = ctx.fx ? KF_FX : KF_CLIP;
  let param = firstParam || specs.find(s => c.keyframes?.[s.k]?.length)?.k || specs[0].k;
  let selSeg = -1, drag = null;

  const dlg = h(`<div class="modal-back cv-back"><div class="modal curves" role="dialog" aria-label="Editor de curvas">
    <div class="cv-head"><h3>Curvas de animação</h3><button class="x-btn" data-close aria-label="Fechar">×</button></div>
    <div class="seg small cv-tabs" role="tablist"></div>
    <svg class="cv-graph" viewBox="0 0 ${GW} ${GH}" width="100%" role="img" aria-label="Gráfico dos fotogramas-chave"></svg>
    <div class="cv-foot">
      <label class="field"><span>Curva do troço selecionado</span><select id="cvEase" disabled>${EASES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
      <div class="cv-help muted">Clica no gráfico para criar um ponto · arrasta para mover · duplo clique apaga · clica numa linha para escolher a curva desse troço.</div>
      <div class="actions"><button class="btn sm" data-x="ease-all">Suavizar todos</button><button class="btn sm" data-x="clear">Tirar pontos deste parâmetro</button><button class="btn sm primary" data-close>Fechar</button></div>
    </div></div></div>`);
  document.body.append(dlg);
  const svg = $('.cv-graph', dlg), tabs = $('.cv-tabs', dlg), easeSel = $('#cvEase', dlg);
  const close = () => { dlg.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) close(); });

  const spec = () => kfSpec(param, ctx.fx);
  const kfs = () => sortKf(c.keyframes?.[param]);
  const L = () => Math.max(0.1, ctx.length());
  const range = () => {
    const s = spec(), k = kfs(); let lo = s.min, hi = s.max;
    for (const p of k) { lo = Math.min(lo, p.v); hi = Math.max(hi, p.v); }
    return [lo, hi];
  };
  const X = t => PAD + (GW - 2 * PAD) * t / L(), Y = v => { const [lo, hi] = range(); return GH - PAD - (GH - 2 * PAD) * (v - lo) / ((hi - lo) || 1); };
  const T = x => Math.min(L(), Math.max(0, (x - PAD) / (GW - 2 * PAD) * L()));
  const V = y => { const [lo, hi] = range(); const s = spec(); return Math.min(s.max, Math.max(s.min, lo + (GH - PAD - y) / (GH - 2 * PAD) * (hi - lo))); };
  const round = v => { const st = spec().step; return Math.round(v / st) * st; };
  const pt = e => { const r = svg.getBoundingClientRect(); return { x: (e.clientX - r.left) * GW / r.width, y: (e.clientY - r.top) * GH / r.height }; };
  const write = arr => { c.keyframes ||= {}; if (arr.length) c.keyframes[param] = arr; else delete c.keyframes[param]; if (!Object.keys(c.keyframes).length) c.keyframes = null; };

  function draw() {
    tabs.innerHTML = specs.map(s => `<button role="tab" data-p="${s.k}" class="${s.k === param ? 'on' : ''}" aria-selected="${s.k === param}">${esc(s.label)}${c.keyframes?.[s.k]?.length ? ` · ${c.keyframes[s.k].length}` : ''}</button>`).join('');
    const k = kfs(), s = spec(), [lo, hi] = range();
    let path = '';
    if (k.length) { const N = 160; for (let i = 0; i <= N; i++) { const t = L() * i / N; path += `${i ? 'L' : 'M'}${X(t).toFixed(1)},${Y(kfValue(k, t, s.base(c))).toFixed(1)}`; } }
    else path = `M${PAD},${Y(s.base(c))}L${GW - PAD},${Y(s.base(c))}`;
    const segs = k.slice(0, -1).map((a, i) => { const b = k[i + 1]; let d = ''; for (let j = 0; j <= 30; j++) { const t = a.t + (b.t - a.t) * j / 30; d += `${j ? 'L' : 'M'}${X(t).toFixed(1)},${Y(kfValue(k, t, 0)).toFixed(1)}`; } return `<path class="cv-hit ${i === selSeg ? 'sel' : ''}" data-seg="${i}" d="${d}"/>`; }).join('');
    let handles = '';
    if (selSeg >= 0 && k[selSeg]?.e === 'bezier') {
      const a = k[selSeg], b = k[selSeg + 1], [x1, y1, x2, y2] = easeHandles(a);
      const hx = f => X(a.t + (b.t - a.t) * f), hy = f => Y(a.v + (b.v - a.v) * f);
      handles = `<line class="cv-arm" x1="${X(a.t)}" y1="${Y(a.v)}" x2="${hx(x1)}" y2="${hy(y1)}"/><line class="cv-arm" x1="${X(b.t)}" y1="${Y(b.v)}" x2="${hx(x2)}" y2="${hy(y2)}"/>
        <circle class="cv-h" data-h="0" cx="${hx(x1)}" cy="${hy(y1)}" r="6"/><circle class="cv-h" data-h="1" cx="${hx(x2)}" cy="${hy(y2)}" r="6"/>`;
    }
    const now = ctx.now();
    const fmtV = v => s.step >= 1 ? Math.round(v) : v.toFixed(2);
    svg.innerHTML = `<rect class="cv-bg" x="${PAD}" y="${PAD}" width="${GW - 2 * PAD}" height="${GH - 2 * PAD}"/>
      <text class="cv-ax" x="4" y="${PAD + 4}">${fmtV(hi)}</text><text class="cv-ax" x="4" y="${GH - PAD}">${fmtV(lo)}</text>
      <text class="cv-ax" x="${PAD}" y="${GH - 8}">0 s</text><text class="cv-ax" x="${GW - PAD - 30}" y="${GH - 8}">${fmtT(L(), 1)}</text>
      <line class="cv-now" x1="${X(now)}" y1="${PAD}" x2="${X(now)}" y2="${GH - PAD}"/>
      <path class="cv-line ${k.length ? '' : 'flat'}" d="${path}"/>${segs}${handles}
      ${k.map((p, i) => `<g class="cv-pt" data-i="${i}" transform="translate(${X(p.t)},${Y(p.v)})"><rect x="-6" y="-6" width="12" height="12" transform="rotate(45)"/><title>${fmtT(p.t, 2)} · ${fmtV(p.v)}</title></g>`).join('')}`;
    easeSel.disabled = selSeg < 0 || selSeg >= k.length - 1;
    easeSel.value = selSeg >= 0 ? (k[selSeg]?.e || 'linear') : 'linear';
  }

  tabs.onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; param = b.dataset.p; selSeg = -1; draw(); };
  svg.addEventListener('pointerdown', e => {
    const p = pt(e), g = e.target.closest('.cv-pt'), hd = e.target.closest('.cv-h'), sg = e.target.closest('.cv-hit');
    if (hd) { drag = { kind: 'h', h: Number(hd.dataset.h) }; }
    else if (g) { const i = Number(g.dataset.i); drag = { kind: 'pt', t0: kfs()[i].t }; }
    else if (sg) { selSeg = Number(sg.dataset.seg); draw(); return; }
    else { // ponto novo
      const t = T(p.x), v = round(V(p.y));
      ctx.mutate(() => { const k = kfs().filter(x => Math.abs(x.t - t) > 0.02); k.push({ t: Math.round(t * 1000) / 1000, v }); write(sortKf(k)); });
      drag = { kind: 'pt', t0: Math.round(t * 1000) / 1000 }; selSeg = -1;
    }
    svg.setPointerCapture(e.pointerId); draw();
  });
  svg.addEventListener('pointermove', e => {
    if (!drag) return; const p = pt(e);
    ctx.live(() => {
      const k = kfs().map(x => ({ ...x }));
      if (drag.kind === 'pt') {
        const i = k.findIndex(x => Math.abs(x.t - drag.t0) < 1e-6); if (i < 0) return;
        const lo = i > 0 ? k[i - 1].t + 0.01 : 0, hi = i < k.length - 1 ? k[i + 1].t - 0.01 : L();
        const t = Math.round(Math.min(hi, Math.max(lo, T(p.x))) * 1000) / 1000;
        k[i].t = t; k[i].v = round(V(p.y)); drag.t0 = t;
      } else {
        const a = k[selSeg], b = k[selSeg + 1]; if (!a || !b) return;
        const bz = [...easeHandles(a)], fx = Math.min(1, Math.max(0, (T(p.x) - a.t) / ((b.t - a.t) || 1)));
        const fy = (b.v - a.v) ? (V(p.y) - a.v) / (b.v - a.v) : 0;
        bz[drag.h * 2] = Math.round(fx * 100) / 100; bz[drag.h * 2 + 1] = Math.round(Math.max(-1, Math.min(2, fy)) * 100) / 100;
        a.e = 'bezier'; a.bz = bz;
      }
      write(k);
    });
    draw(); ctx.onChange();
  });
  svg.addEventListener('pointerup', () => { if (drag?.kind === 'pt') ctx.seekClip(drag.t0); drag = null; draw(); ctx.onChange(); });
  svg.addEventListener('dblclick', e => {
    const g = e.target.closest('.cv-pt'); if (!g) return;
    const i = Number(g.dataset.i); ctx.mutate(() => { const k = kfs(); k.splice(i, 1); write(k); }); selSeg = -1; draw(); ctx.onChange();
  });
  easeSel.onchange = () => {
    const k = kfs().map(x => ({ ...x })); const a = k[selSeg]; if (!a) return;
    ctx.mutate(() => { if (easeSel.value === 'linear') { delete a.e; delete a.bz; } else { a.e = easeSel.value; if (a.e === 'bezier') a.bz = easeHandles({ e: 'inout' }); else delete a.bz; } write(k); });
    draw(); ctx.onChange();
  };
  dlg.addEventListener('click', e => {
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'clear') ctx.mutate(() => write([]));
    if (x === 'ease-all') ctx.mutate(() => write(kfs().map((p, i, a) => i < a.length - 1 ? { ...p, e: 'inout', bz: undefined } : p).map(p => { if (!p.bz) delete p.bz; return p; })));
    selSeg = -1; draw(); ctx.onChange();
  });
  draw();
  return { refresh: draw, close };
}
