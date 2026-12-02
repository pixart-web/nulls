// Conversor e utilitários: conversão/compressão em lote, presets por canal e dispositivo, unir, extrair, gerir faixas
import { $, $$, api, esc, fmtT, fmtB, resLabel, toast, store, assetById, kickJobs, on } from '../core.js';

let picked = new Set();
export async function mount(el, [ids]) {
  picked = new Set((ids || '').split(',').filter(id => assetById(id)));
  const presets = store.status?.presets || (await api('/api/status')).presets;
  const groups = [...new Set(presets.map(p => p.group))];
  el.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>Converter e comprimir</h1><p>Muda formato, resolução e codec, comprime para um tamanho, extrai áudio ou fotogramas, faz GIFs — vários ficheiros de uma vez.</p></div></div>
    <div style="display:grid;grid-template-columns:1fr 360px;gap:18px;align-items:start" class="conv-grid">
      <div class="panel-box"><div class="row"><h2 class="sec" style="flex:1">Ficheiros</h2><input type="search" id="cq" placeholder="Filtrar…" style="max-width:200px"><button class="btn sm" id="selAll">Selecionar todos</button></div>
        <table class="list"><thead><tr><th></th><th>Nome</th><th>Formato</th><th>Duração</th><th>Tamanho</th></tr></thead><tbody id="files"></tbody></table></div>
      <div class="panel-box" style="position:sticky;top:0">
        <label class="field"><span>Converter para</span><select id="preset">${groups.map(g => `<optgroup label="${g}">${presets.filter(p => p.group === g).map(p => `<option value="${p.id}">${esc(p.label)}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <label class="field" id="mbRow" hidden><span>Tamanho alvo (MB)</span><input type="number" id="mb" value="50" min="1"></label>
        <details><summary class="muted" style="cursor:pointer">Opções avançadas</summary><div style="display:grid;gap:10px;margin-top:10px">
          <div class="grid2"><label class="field"><span>Cortar desde (s)</span><input type="number" id="ts" min="0" step="0.1" placeholder="início"></label><label class="field"><span>Até (s)</span><input type="number" id="te" min="0" step="0.1" placeholder="fim"></label></div>
          <label class="field"><span>Faixa de áudio</span><select id="atrack"><option value="">Automática (primeira)</option></select></label>
          <label class="check"><input type="checkbox" id="dropSubs"> Remover faixas de legendas</label></div></details>
        <button class="btn primary lg block" id="go" disabled>Converter</button>
        <button class="btn block" id="join" disabled title="Une os vídeos selecionados por ordem; sem recodificar quando são compatíveis">Unir selecionados num só vídeo</button>
        <p class="hint" id="joinHint"></p>
        <h2 class="sec" style="margin-top:6px">Resultados recentes</h2><div id="recent" style="display:grid;gap:6px"></div>
      </div>
    </div></div>`;
  const media = () => store.assets.filter(a => ['video', 'audio', 'image'].includes(a.kind) && a.status === 'ready');
  const renderFiles = () => {
    const q = $('#cq', el).value.toLowerCase();
    $('#files', el).innerHTML = media().filter(a => !q || a.name.toLowerCase().includes(q)).map(a => `<tr><td><input type="checkbox" data-id="${a.id}" ${picked.has(a.id) ? 'checked' : ''} aria-label="Selecionar"></td><td>${esc(a.name)}</td><td>${esc(a.info?.codec || a.kind)} ${a.info?.height ? resLabel(a.info.height) : ''}</td><td>${a.info?.duration ? fmtT(a.info.duration) : '—'}</td><td>${fmtB(a.info?.size)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Sem ficheiros. Importa primeiro.</td></tr>';
    update();
  };
  const update = () => {
    $('#go', el).disabled = !picked.size; $('#go', el).textContent = picked.size ? `Converter ${picked.size} ficheiro${picked.size > 1 ? 's' : ''}` : 'Converter';
    const vids = [...picked].map(assetById).filter(a => a?.kind === 'video');
    $('#join', el).disabled = vids.length < 2;
    const sig = a => [a.info.codec, a.info.width, a.info.height, Math.round(a.info.fps), a.info.audio?.codec].join('|');
    $('#joinHint', el).textContent = vids.length >= 2 ? (new Set(vids.map(sig)).size === 1 ? 'Compatíveis: unidos sem recodificar (instantâneo, sem perdas).' : 'Formatos diferentes: serão normalizados e recodificados.') : '';
    const one = picked.size === 1 ? assetById([...picked][0]) : null;
    $('#atrack', el).innerHTML = '<option value="">Automática (primeira)</option>' + (one?.info?.audioTracks || []).map(t => `<option value="${t.index}">#${t.index} ${esc(t.codec)} ${t.channels}ch ${esc(t.lang || '')}</option>`).join('');
  };
  $('#cq', el).oninput = renderFiles;
  $('#files', el).onchange = e => { const id = e.target.dataset.id; if (!id) return; e.target.checked ? picked.add(id) : picked.delete(id); update(); };
  $('#selAll', el).onclick = () => { const all = media(); if (picked.size === all.length) picked.clear(); else all.forEach(a => picked.add(a.id)); renderFiles(); };
  $('#preset', el).onchange = () => { const p = presets.find(x => x.id === $('#preset', el).value); $('#mbRow', el).hidden = p.custom !== 'targetMB'; };
  $('#go', el).onclick = async () => {
    const options = { targetMB: $('#mbRow', el).hidden ? undefined : Number($('#mb', el).value), trim: ($('#ts', el).value || $('#te', el).value) ? { s: Number($('#ts', el).value) || 0, e: Number($('#te', el).value) || undefined } : undefined, audioTrack: $('#atrack', el).value ? Number($('#atrack', el).value) : undefined, dropSubs: $('#dropSubs', el).checked };
    await api('/api/convert', { method: 'POST', body: { assetIds: [...picked], preset: $('#preset', el).value, options } });
    kickJobs(); toast(`${picked.size} conversão(ões) em fila`);
  };
  $('#join', el).onclick = async () => { const vids = [...picked].filter(id => assetById(id)?.kind === 'video'); await api('/api/join', { method: 'POST', body: { assetIds: vids } }); kickJobs(); toast('A unir…'); };
  const renderRecent = () => {
    const js = store.jobs.filter(j => ['convert', 'join'].includes(j.type)).slice(0, 8);
    $('#recent', el).innerHTML = js.map(j => `<div class="row" style="font-size:12px"><i class="dot ${j.status}"></i><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(j.label)}">${esc(j.label)}</span>${j.status === 'running' ? `${Math.round(j.progress * 100)}%` : j.status === 'done' && j.output ? (/\.\w+$/.test(j.output) ? `<a class="dl" href="/api/jobs/${j.id}/download" download>Descarregar</a>` : '<span class="muted">pasta</span>') : j.status === 'failed' ? '<span style="color:var(--bad)">falhou</span>' : j.status}</div>`).join('') || '<span class="muted" style="font-size:12px">Nada ainda.</span>';
  };
  renderFiles(); renderRecent();
  const off = on('jobs', renderRecent); const off2 = on('assets', renderFiles);
  return () => { off(); off2(); };
}
