// Ferramenta de recorte: mostra a imagem de origem inteira e deixa escolher, com o rato, a parte que fica.
import { $, $$, h, esc } from '../core.js';
import { cropToBox, boxToCrop, fitRatio, resizeBox, cropSize, MIN } from '../shared/crop.js';

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const RATIOS = [['', 'Livre'], ['project', 'Formato do projeto'], ['16:9', '16:9'], ['9:16', '9:16'], ['1:1', '1:1'], ['4:5', '4:5']];

// Devolve { crop, after: 'fill'|'fit'|'project', all } ou null se for cancelado
export function cropTool(wrap, { src, kind, time = 0, srcW, srcH, crop, fit, projW, projH, siblings = 0 }) {
  $('.crop-ui', wrap)?.cancel?.();
  return new Promise(resolve => {
    const ui = h(`<div class="crop-ui" role="group" aria-label="Recortar a imagem">
      <div class="crop-area"><div class="crop-img">${kind === 'image' ? `<img src="${esc(src)}" alt="" draggable="false">` : `<video src="${esc(src)}" muted playsinline preload="auto"></video>`}
        <div class="crop-box" tabindex="0" aria-label="Área que fica. Setas movem; Enter aplica.">${HANDLES.map(k => `<i data-h="${k}" class="h-${k}"></i>`).join('')}</div></div></div>
      <div class="crop-bar">
        <label>Proporção <select id="cropR">${RATIOS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
        <label>Resultado <select id="cropA" title="Preencher amplia o recorte até encher o quadro (pode cortar um pouco mais). Mostrar tudo pode deixar barras. Ajustar o projeto muda o tamanho do vídeo para o do recorte."><option value="fill">Preencher</option><option value="fit">Mostrar tudo</option><option value="project">Ajustar o projeto</option></select></label>
        ${siblings ? `<label class="check" style="margin:0"><input type="checkbox" id="cropAll" checked> Todos os clips desta gravação (${siblings + 1})</label>` : ''}
        <span class="crop-size" aria-live="polite"></span><span class="spacer"></span>
        <button class="btn sm ghost" data-c="full">Imagem inteira</button><button class="btn sm" data-c="cancel">Cancelar</button><button class="btn sm primary" data-c="ok">Aplicar</button>
      </div></div>`);
    wrap.append(ui);
    const area = $('.crop-area', ui), img = $('.crop-img', ui), boxEl = $('.crop-box', ui), vid = $('video', ui);
    let box = cropToBox(crop), rn = null, drag = null;
    $('#cropA', ui).value = fit === 'fit' ? 'fit' : 'fill';
    if (vid) vid.onloadedmetadata = () => { vid.currentTime = Math.min(Math.max(0, time), Math.max(0, (vid.duration || 0) - 0.05)); };

    const draw = () => {
      Object.assign(boxEl.style, { left: box.x * 100 + '%', top: box.y * 100 + '%', width: box.w * 100 + '%', height: box.h * 100 + '%' });
      const [w, hh] = $('#cropA', ui).value === 'project' ? cropSize(srcW, srcH, boxToCrop(box)) : [Math.round(box.w * srcW), Math.round(box.h * srcH)];
      $('.crop-size', ui).textContent = `${w} × ${hh}`;
    };
    const layout = () => {
      const k = Math.min((area.clientWidth - 24) / srcW, (area.clientHeight - 24) / srcH);
      img.style.width = Math.max(20, srcW * k) + 'px'; img.style.height = Math.max(20, srcH * k) + 'px';
    };
    const ro = new ResizeObserver(layout); ro.observe(area); layout(); draw();

    const point = e => { const r = img.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
    const move = (x, y) => { box = { ...box, x: Math.min(1 - box.w, Math.max(0, x)), y: Math.min(1 - box.h, Math.max(0, y)) }; draw(); };
    area.onpointerdown = e => {
      if (e.button) return; e.preventDefault(); boxEl.focus({ preventScroll: true });
      const [x, y] = point(e), hd = e.target.dataset.h;
      if (hd) drag = { hd, from: box };
      else if (boxEl.contains(e.target) && (box.w < 0.999 || box.h < 0.999)) drag = { dx: x - box.x, dy: y - box.y };
      else drag = { x0: Math.min(1, Math.max(0, x)), y0: Math.min(1, Math.max(0, y)), prev: box }; // desenhar uma área nova
      area.setPointerCapture(e.pointerId);
    };
    area.onpointermove = e => {
      if (!drag) return; const [x, y] = point(e);
      if (drag.hd) box = resizeBox(drag.from, drag.hd, x, y, rn);
      else if (drag.dx != null) return move(x - drag.dx, y - drag.dy);
      else {
        if (Math.abs(x - drag.x0) < MIN && Math.abs(y - drag.y0) < MIN) return;
        // âncora no ponto inicial (afastada da margem o mínimo necessário)
        const right = x >= drag.x0, down = y >= drag.y0, ax = right ? Math.min(drag.x0, 1 - MIN) : Math.max(drag.x0, MIN), ay = down ? Math.min(drag.y0, 1 - MIN) : Math.max(drag.y0, MIN);
        box = resizeBox({ x: right ? ax : ax - MIN, y: down ? ay : ay - MIN, w: MIN, h: MIN }, (down ? 's' : 'n') + (right ? 'e' : 'w'), x, y, rn);
      }
      draw();
    };
    area.onpointerup = area.onpointercancel = () => { drag = null; };

    const ratio = v => { if (!v) return null; const [a, b] = v === 'project' ? [projW, projH] : v.split(':').map(Number); return (a / b) * (srcH / srcW); };
    $('#cropR', ui).onchange = e => { rn = ratio(e.target.value); box = fitRatio(box, rn); draw(); };
    $('#cropA', ui).onchange = draw;

    const close = res => { ro.disconnect(); window.removeEventListener('keydown', onKey, true); if (vid) { vid.removeAttribute('src'); vid.load(); } ui.remove(); resolve(res); };
    const apply = () => close({ crop: boxToCrop(box), after: $('#cropA', ui).value, all: !!$('#cropAll', ui)?.checked });
    ui.cancel = () => close(null);
    ui.onclick = e => {
      const c = e.target.closest('[data-c]')?.dataset.c; if (!c) return;
      if (c === 'ok') apply(); else if (c === 'cancel') close(null); else { box = fitRatio({ x: 0, y: 0, w: 1, h: 1 }, rn); draw(); }
    };
    // com a ferramenta aberta, os atalhos do editor (apagar, dividir, desfazer…) ficam suspensos
    const onKey = e => {
      if (!ui.isConnected) return close(null);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return close(null); }
      if (e.target.closest?.('input, textarea, select, button')) { if (ui.contains(e.target)) e.stopPropagation(); if (e.target.closest('button') && !ui.contains(e.target)) e.stopPropagation(); return; }
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); apply(); }
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (d) { e.preventDefault(); const s = e.shiftKey ? 10 : 1; move(box.x + d[0] * s / srcW, box.y + d[1] * s / srcH); }
    };
    window.addEventListener('keydown', onKey, true);
    boxEl.focus({ preventScroll: true });
  });
}
