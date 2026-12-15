// Conversor: muda o formato de vários ficheiros de uma vez (ex.: MP4 → MP3), comprime, extrai áudio ou fotogramas, une vídeos
import { $, api, esc, fmtT, fmtB, resLabel, toast, store, assetById, kickJobs, on, uploadFiles } from '../core.js';

const QUICK = [['mp3', 'MP3'], ['mp4-1080', 'MP4'], ['mov-h264', 'MOV'], ['wav', 'WAV'], ['m4a', 'M4A'], ['gif', 'GIF']];
const KIND = { video: 'Vídeo', audio: 'Áudio', image: 'Imagem' };
const DIR_KEY = 'nulls.convertDir';

let picked = new Set();
export async function mount(el, [ids]) {
  picked = new Set((ids || '').split(',').filter(id => assetById(id)));
  const presets = store.status?.presets || (await api('/api/status')).presets;
  const groups = [...new Set(presets.map(p => p.group))];
  const desktop = !!window.nulls?.pickFolder;
  let saveDir = desktop ? localStorage.getItem(DIR_KEY) || '' : '';

  el.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>Converter</h1><p>Muda o formato de vários ficheiros de uma vez: vídeo para MP3, MOV para MP4, WAV para MP3, vídeo para GIF… Também comprime, extrai fotogramas e une vídeos.</p></div></div>
    <div style="display:grid;grid-template-columns:1fr 360px;gap:18px;align-items:start" class="conv-grid">
      <div class="panel-box">
        <div class="conv-drop" id="drop">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4m0 0L8 8m4-4 4 4M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"/></svg>
          <div><b>Arrasta ficheiros para aqui</b><span>Vídeo, áudio ou imagens. Ficam escolhidos para converter.</span></div>
          <button class="btn sm" id="pick">Escolher ficheiros…</button>
          <input type="file" id="fileIn" multiple hidden accept="video/*,audio/*,image/*,.mkv,.avi,.mts,.m2ts,.wmv,.mxf,.vob,.flac,.opus,.aiff,.aif,.wma,.heic">
        </div>
        <div class="row" style="margin-top:14px"><h2 class="sec" style="flex:1">Ficheiros na biblioteca</h2><input type="search" id="cq" placeholder="Filtrar…" style="max-width:200px"><button class="btn sm" id="selAll">Selecionar todos</button></div>
        <table class="list"><thead><tr><th></th><th>Nome</th><th>Tipo</th><th>Formato</th><th>Duração</th><th>Tamanho</th></tr></thead><tbody id="files"></tbody></table></div>
      <div class="panel-box" style="position:sticky;top:0">
        <span class="sec">Converter para</span>
        <div class="seg small conv-quick" id="quick">${QUICK.filter(([id]) => presets.some(p => p.id === id)).map(([id, t]) => `<button data-p="${id}">${t}</button>`).join('')}</div>
        <label class="field"><span>Todos os formatos</span><select id="preset">${groups.map(g => `<optgroup label="${g}">${presets.filter(p => p.group === g).map(p => `<option value="${p.id}">${esc(p.label)}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <label class="field" id="mbRow" hidden><span>Tamanho alvo (MB)</span><input type="number" id="mb" value="50" min="1"></label>
        ${desktop ? `<div class="field"><span>Guardar em</span>
          <div class="conv-dest"><span id="destTxt"></span><button class="btn sm" id="destPick">Escolher pasta…</button><button class="btn sm ghost" id="destClear" title="Deixar só dentro do Nulls">Limpar</button></div></div>` : ''}
        <details><summary class="muted" style="cursor:pointer">Opções avançadas</summary><div style="display:grid;gap:10px;margin-top:10px">
          <div class="grid2"><label class="field"><span>Cortar desde (s)</span><input type="number" id="ts" min="0" step="0.1" placeholder="início"></label><label class="field"><span>Até (s)</span><input type="number" id="te" min="0" step="0.1" placeholder="fim"></label></div>
          <label class="field"><span>Faixa de áudio</span><select id="atrack"><option value="">Automática (primeira)</option></select></label>
          <label class="check"><input type="checkbox" id="dropSubs"> Remover faixas de legendas</label></div></details>
        <p class="hint" id="why" role="status"></p>
        <button class="btn primary lg block" id="go" disabled>Converter</button>
        <button class="btn block" id="join" disabled title="Une os vídeos selecionados por ordem; sem recodificar quando são compatíveis">Unir selecionados num só vídeo</button>
        <p class="hint" id="joinHint"></p>
        <h2 class="sec" style="margin-top:6px">Resultados recentes</h2><div id="recent" style="display:grid;gap:6px"></div>
      </div>
    </div></div>`;

  const preset = () => presets.find(p => p.id === $('#preset', el).value);
  const fits = a => preset().accepts.includes(a.kind) && !(preset().group === 'Áudio' && a.kind === 'video' && a.info && !a.info.audio);
  const media = () => store.assets.filter(a => ['video', 'audio', 'image'].includes(a.kind) && a.status === 'ready');
  const chosen = () => [...picked].map(assetById).filter(Boolean);

  const renderFiles = () => {
    const q = $('#cq', el).value.toLowerCase();
    $('#files', el).innerHTML = media().filter(a => !q || a.name.toLowerCase().includes(q)).map(a => `<tr data-id="${a.id}" class="${fits(a) ? '' : 'conv-off'}"><td><input type="checkbox" data-id="${a.id}" ${picked.has(a.id) ? 'checked' : ''} aria-label="Selecionar ${esc(a.name)}"></td><td>${esc(a.name)}</td><td>${KIND[a.kind]}</td><td>${esc(a.info?.codec || '')} ${a.info?.height ? resLabel(a.info.height) : ''}</td><td>${a.info?.duration ? fmtT(a.info.duration) : '—'}</td><td>${fmtB(a.info?.size)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Ainda não há ficheiros. Arrasta-os para a caixa acima.</td></tr>';
    update();
  };
  const update = () => {
    const p = preset(), all = chosen(), ok = all.filter(fits), out = all.length - ok.length;
    $$q('#quick button').forEach(b => b.classList.toggle('on', b.dataset.p === p.id));
    $('#mbRow', el).hidden = p.custom !== 'targetMB';
    $('#go', el).disabled = !ok.length;
    $('#go', el).textContent = ok.length ? `Converter ${ok.length} ficheiro${ok.length > 1 ? 's' : ''} para ${p.ext === 'zipdir' ? 'JPG' : p.ext.toUpperCase()}` : 'Converter';
    $('#why', el).textContent = !all.length ? 'Escolhe ou arrasta os ficheiros que queres converter.'
      : out ? `${out} ficheiro${out > 1 ? 's' : ''} não ${out > 1 ? 'servem' : 'serve'} para este formato e ${out > 1 ? 'ficam' : 'fica'} de fora${p.group === 'Áudio' ? ' (sem som)' : p.accepts.includes('image') ? '' : ' (só vídeos)'}.` : '';
    const vids = all.filter(a => a.kind === 'video');
    $('#join', el).disabled = vids.length < 2;
    const sig = a => [a.info.codec, a.info.width, a.info.height, Math.round(a.info.fps), a.info.audio?.codec].join('|');
    $('#joinHint', el).textContent = vids.length >= 2 ? (new Set(vids.map(sig)).size === 1 ? 'Compatíveis: unidos sem recodificar (instantâneo, sem perdas).' : 'Formatos diferentes: serão normalizados e recodificados.') : '';
    const one = all.length === 1 ? all[0] : null;
    const cur = $('#atrack', el).value;
    $('#atrack', el).innerHTML = '<option value="">Automática (primeira)</option>' + (one?.info?.audioTracks || []).map(t => `<option value="${t.index}">#${t.index} ${esc(t.codec)} ${t.channels}ch ${esc(t.lang || '')}</option>`).join('');
    $('#atrack', el).value = cur;
    if (desktop) { $('#destTxt', el).textContent = saveDir ? saveDir.replace(/^\/Users\/[^/]+/, '~') : 'Só no Nulls (descarregas depois)'; $('#destTxt', el).title = saveDir; $('#destClear', el).hidden = !saveDir; }
  };
  const $$q = s => [...el.querySelectorAll(s)];

  // adicionar ficheiros diretamente neste ecrã
  const add = async files => {
    const r = (await uploadFiles(files)).filter(a => a?.id && !a.error);
    r.forEach(a => picked.add(a.id)); renderFiles();
    if (r.length) toast(`${r.length} ficheiro${r.length > 1 ? 's' : ''} pronto${r.length > 1 ? 's' : ''} a converter`);
  };
  document.body.classList.add('drop-local');
  const drop = $('#drop', el);
  const isFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  el.addEventListener('dragover', e => { if (isFiles(e)) { e.preventDefault(); drop.classList.add('over'); } });
  el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) drop.classList.remove('over'); });
  el.addEventListener('drop', e => { if (!isFiles(e)) return; e.preventDefault(); drop.classList.remove('over'); add([...e.dataTransfer.files]); });
  $('#pick', el).onclick = () => $('#fileIn', el).click();
  $('#fileIn', el).onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) add(f); };

  $('#cq', el).oninput = renderFiles;
  $('#files', el).onchange = e => { const id = e.target.dataset.id; if (!id) return; e.target.checked ? picked.add(id) : picked.delete(id); update(); };
  $('#files', el).onclick = e => { const tr = e.target.closest('tr[data-id]'); if (!tr || e.target.matches('input')) return; const cb = tr.querySelector('input'); cb.checked = !cb.checked; cb.dispatchEvent(new Event('change', { bubbles: true })); };
  $('#selAll', el).onclick = () => { const all = media(); if (picked.size === all.length) picked.clear(); else all.forEach(a => picked.add(a.id)); renderFiles(); };
  $('#quick', el).onclick = e => { const b = e.target.closest('button[data-p]'); if (!b) return; $('#preset', el).value = b.dataset.p; renderFiles(); };
  $('#preset', el).onchange = renderFiles;
  if (desktop) {
    $('#destPick', el).onclick = async () => { const d = await window.nulls.pickFolder(); if (!d) return; saveDir = d; localStorage.setItem(DIR_KEY, d); update(); };
    $('#destClear', el).onclick = () => { saveDir = ''; localStorage.removeItem(DIR_KEY); update(); };
  }
  $('#go', el).onclick = async () => {
    const ok = chosen().filter(fits);
    const options = { targetMB: $('#mbRow', el).hidden ? undefined : Number($('#mb', el).value), trim: ($('#ts', el).value || $('#te', el).value) ? { s: Number($('#ts', el).value) || 0, e: Number($('#te', el).value) || undefined } : undefined, audioTrack: $('#atrack', el).value ? Number($('#atrack', el).value) : undefined, dropSubs: $('#dropSubs', el).checked };
    try {
      const r = await api('/api/convert', { method: 'POST', body: { assetIds: ok.map(a => a.id), preset: preset().id, options, saveDir: saveDir || undefined } });
      kickJobs(); toast(`${r.jobs.length} conversão${r.jobs.length > 1 ? 'ões' : ''} em fila${saveDir ? ' · guarda na pasta escolhida' : ''}`);
    } catch (e) { toast(e.message, true); }
  };
  $('#join', el).onclick = async () => {
    const vids = [...picked].filter(id => assetById(id)?.kind === 'video');
    try { await api('/api/join', { method: 'POST', body: { assetIds: vids, saveDir: saveDir || undefined } }); kickJobs(); toast('A unir…'); } catch (e) { toast(e.message, true); }
  };

  const renderRecent = () => {
    const js = store.jobs.filter(j => ['convert', 'join'].includes(j.type)).slice(0, 8);
    $('#recent', el).innerHTML = js.map(j => {
      const end = j.status === 'running' ? `${Math.round(j.progress * 100)}%`
        : j.status === 'done' ? [j.savedTo && desktop ? `<button class="link" data-reveal="${j.id}">Mostrar no Finder</button>` : '', j.output && /\.\w+$/.test(j.output) ? `<a class="dl" href="/api/jobs/${j.id}/download" download>Descarregar</a>` : j.savedTo ? '' : '<span class="muted">pasta</span>'].join(' ')
          : j.status === 'failed' ? `<span style="color:var(--bad)" title="${esc(j.error || '')}">falhou</span>` : j.status === 'queued' ? 'em fila' : j.status;
      return `<div class="row" style="font-size:12px"><i class="dot ${j.status}"></i><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(j.label)}">${esc(j.label)}</span>${end}</div>`;
    }).join('') || '<span class="muted" style="font-size:12px">Nada ainda.</span>';
  };
  $('#recent', el).onclick = async e => { const b = e.target.closest('[data-reveal]'); if (!b) return; try { await api(`/api/jobs/${b.dataset.reveal}/reveal`, { method: 'POST' }); } catch (err) { toast(err.message, true); } };

  renderFiles(); renderRecent();
  const off = on('jobs', renderRecent); const off2 = on('assets', renderFiles);
  return () => { off(); off2(); document.body.classList.remove('drop-local'); };
}
