// Biblioteca: todos os ficheiros importados, com pesquisa, filtros, detalhe, transcrição e ações em lote
import { $, $$, api, esc, fmtT, fmtB, resLabel, ago, toast, store, loadAssets, on, modal, confirmDlg, h, waveSVG, getWave, KIND_LABEL, kickJobs, uploadFiles } from '../core.js';
import { newProjectDialog } from './home.js';

const LANGS = [['auto', 'Detetar automaticamente'], ['pt', 'Português'], ['en', 'Inglês'], ['es', 'Espanhol'], ['fr', 'Francês'], ['de', 'Alemão'], ['it', 'Italiano']];
let sel = new Set(), filter = 'all', query = '', drawer = null;

export async function mount(el) {
  sel = new Set();
  el.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>Biblioteca</h1><p>Vídeo, áudio, imagens, legendas, fontes e LUTs. Arrasta ficheiros para qualquer sítio da janela para importar.</p></div>
      <div class="row wrap"><button class="btn" id="ttsBtn">Criar locução</button>${window.nulls?.pickFolder ? '<button class="btn" id="folderBtn">Importar pasta</button>' : ''}<label class="btn primary" for="globalFile">Importar ficheiros</label></div></div>
    <div class="toolbar">
      <div class="seg small" id="kinds">${[['all', 'Tudo'], ['video', 'Vídeo'], ['audio', 'Áudio'], ['image', 'Imagens'], ['other', 'Outros']].map(([k, l]) => `<button data-v="${k}" class="${k === filter ? 'on' : ''}">${l}</button>`).join('')}</div>
      <input type="search" id="q" placeholder="Procurar por nome ou pelo que é dito…" value="${esc(query)}">
      <span class="muted" id="count"></span>
    </div>
    <div class="cards" id="grid"></div>
    <div class="selbar" id="selbar" hidden></div>
  </div>`;
  $('#kinds', el).onclick = e => { const b = e.target.closest('button'); if (!b) return; filter = b.dataset.v; $$('#kinds button', el).forEach(x => x.classList.toggle('on', x === b)); render(); };
  $('#q', el).oninput = e => { query = e.target.value.toLowerCase(); render(); };
  $('#ttsBtn', el).onclick = ttsDialog;
  if ($('#folderBtn', el)) $('#folderBtn', el).onclick = async () => { const p = await window.nulls.pickFolder(); if (!p) return; const r = await api('/api/assets/import-paths', { method: 'POST', body: { paths: [p] } }); await loadAssets(); toast(`${r.filter(x => !x.error).length} ficheiros ligados da pasta`); };
  const transcripts = new Map();

  function render() {
    const grid = $('#grid', el);
    let list = store.assets.filter(a => a.status !== 'error');
    if (filter === 'other') list = list.filter(a => !['video', 'audio', 'image'].includes(a.kind));
    else if (filter !== 'all') list = list.filter(a => a.kind === filter);
    if (query) list = list.filter(a => a.name.toLowerCase().includes(query) || (a.tags || []).some(t => t.toLowerCase().includes(query)) || transcripts.get(a.id)?.includes(query));
    $('#count', el).textContent = `${list.length} ficheiro${list.length === 1 ? '' : 's'}`;
    if (!store.assets.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><h3>A biblioteca está vazia</h3><p>Importa vídeos, áudio ou imagens — ou grava diretamente no módulo Gravar.</p><label class="btn primary" for="globalFile">Importar ficheiros</label></div>`;
      return renderSel();
    }
    grid.innerHTML = list.map(a => {
      const i = a.info || {};
      return `<div class="card ${sel.has(a.id) ? 'sel' : ''}" data-id="${a.id}" draggable="true">
        <div class="thumb" data-open style="${a.thumb ? `background-image:url(/api/assets/${a.id}/thumb)` : ''}">
          ${a.kind === 'audio' ? `<div class="wv" data-wave="${a.id}" style="position:absolute;inset:18% 8%;color:var(--accent)"></div>` : ''}
          ${!a.thumb && a.kind !== 'audio' ? `<span>${KIND_LABEL[a.kind] || a.kind}</span>` : ''}
          <input type="checkbox" class="check-sel" ${sel.has(a.id) ? 'checked' : ''} aria-label="Selecionar">
          ${i.duration ? `<span class="badge">${fmtT(i.duration)}</span>` : ''}
          ${a.status === 'indexing' ? '<span class="badge l"><span class="spin small"></span></span>' : a.missing ? '<span class="badge l" style="background:var(--bad)">Em falta</span>' : i.height ? `<span class="badge l">${resLabel(i.height)}</span>` : ''}
        </div>
        <div class="body"><span class="name" title="${esc(a.name)}">${esc(a.name)}</span>
          <span class="meta">${KIND_LABEL[a.kind] || a.kind}${a.linked ? ' · ligado' : ''}${a.hasTranscript ? ' · <span class="pill ok">transcrito</span>' : ''}${a.autoclips?.items?.length ? ` · <span class="pill accent">${a.autoclips.items.length} momentos</span>` : ''}</span></div>
      </div>`;
    }).join('');
    for (const w of $$('[data-wave]', grid)) getWave(w.dataset.wave).then(p => w.innerHTML = waveSVG(p, 200, 60));
    renderSel();
  }
  function renderSel() {
    const bar = $('#selbar', el); bar.hidden = !sel.size;
    if (!sel.size) return;
    const items = [...sel].map(id => store.assets.find(a => a.id === id)).filter(Boolean);
    bar.innerHTML = `<b>${sel.size} selecionado${sel.size > 1 ? 's' : ''}</b><span class="spacer"></span>
      <button class="btn sm" data-a="project">Novo projeto com estes</button>
      <button class="btn sm" data-a="convert">Converter</button>
      ${items.every(a => a.info?.audio) ? '<button class="btn sm" data-a="transcribe">Transcrever</button>' : ''}
      ${items.length > 1 && items.every(a => a.kind === 'video') ? '<button class="btn sm" data-a="join">Unir num ficheiro</button>' : ''}
      ${items.filter(a => a.kind === 'video').length >= 2 && items.some(a => a.info?.audio) && items.every(a => ['video', 'audio'].includes(a.kind)) ? '<button class="btn sm primary" data-a="multicam" title="Sincroniza os ângulos pelo som e cria um projeto multicâmara">Multicâmara</button>' : ''}
      <button class="btn sm danger" data-a="delete">Remover</button>
      <button class="btn sm ghost" data-a="clear">Limpar seleção</button>`;
  }
  $('#selbar', el).addEventListener('click', async e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    const ids = [...sel];
    const items0 = () => ids.map(id => store.assets.find(x => x.id === id)).filter(Boolean);
    if (a === 'clear') { sel.clear(); render(); }
    if (a === 'project') newProjectDialog(ids);
    if (a === 'convert') location.hash = `#/convert/${ids.join(',')}`;
    if (a === 'multicam') {
      const audios = items0().filter(x => x.info?.audio);
      const audioId = audios.length > 1 ? await modal({ title: 'Multicâmara', width: 460, body: `<p class="muted" style="margin-top:0">Os ângulos são alinhados pelo som. Qual é o som principal (o que fica no vídeo final)?</p><select id="mcAud">${audios.map(x => `<option value="${x.id}" ${x.kind === 'audio' ? 'selected' : ''}>${esc(x.name)}${x.kind === 'audio' ? ' (gravador)' : ''}</option>`).join('')}</select>`, actions: [{ label: 'Cancelar', value: null }, { label: 'Criar', primary: true, onClick: m => m.querySelector('#mcAud').value }] }) : audios[0]?.id;
      if (!audioId) return;
      try { await api('/api/multicam', { method: 'POST', body: { assetIds: ids, audioId } }); kickJobs(); toast('A sincronizar os ângulos — o projeto abre quando terminar'); sel.clear(); render(); } catch (err) { toast(err.message, true); }
    }
    if (a === 'join') { await api('/api/join', { method: 'POST', body: { assetIds: ids } }); kickJobs(); toast('A unir — vê o progresso em Tarefas'); }
    if (a === 'transcribe') { const lang = await pickLang(); if (!lang) return; for (const id of ids) await api(`/api/assets/${id}/transcribe`, { method: 'POST', body: { lang } }).catch(err => toast(err.message, true)); kickJobs(); toast(`${ids.length} transcrição(ões) em fila`); }
    if (a === 'delete' && await confirmDlg('Remover da biblioteca?', `${ids.length} ficheiro(s). Os ficheiros ligados (no teu disco) não são apagados; os importados por cópia são.`, 'Remover', true)) {
      for (const id of ids) await api(`/api/assets/${id}`, { method: 'DELETE' });
      sel.clear(); await loadAssets(); render();
    }
  });
  $('#grid', el).addEventListener('click', e => {
    const card = e.target.closest('.card'); if (!card) return;
    const aid = card.dataset.id;
    if (e.target.matches('.check-sel') || e.metaKey || e.shiftKey) {
      if (e.target.matches('.check-sel') ? e.target.checked : !sel.has(aid)) sel.add(aid); else sel.delete(aid);
      if (!e.target.matches('.check-sel')) e.preventDefault();
      card.classList.toggle('sel', sel.has(aid)); renderSel(); return;
    }
    openDrawer(aid);
  });
  $('#grid', el).addEventListener('dragstart', e => { const c = e.target.closest('.card'); if (c) e.dataTransfer.setData('text/nulls-asset', c.dataset.id); });

  const offA = on('assets', () => { render(); if (drawer) refreshDrawer(); });
  render();
  // indexa transcrições para a pesquisa
  for (const a of store.assets.filter(a => a.hasTranscript)) api(`/api/assets/${a.id}`).then(full => { transcripts.set(a.id, full.transcript?.words.map(w => w.w).join(' ').toLowerCase()); });
  const poll = setInterval(() => { if (store.assets.some(a => a.status === 'indexing')) loadAssets(); }, 2500);
  return () => { offA(); clearInterval(poll); closeDrawer(); };
}

async function pickLang(extra = '') {
  return modal({ title: 'Idioma da fala', body: `<select id="lng">${LANGS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>${extra}<p class="hint">Corre localmente neste Mac. A deteção automática funciona bem; escolher o idioma é um pouco mais rápido e exato.</p>`, actions: [{ label: 'Cancelar', value: null }, { label: 'Transcrever', primary: true, onClick: m => m.querySelector('#lng').value }] });
}

// ---------- detalhe do ficheiro ----------
let drawerId = null;
function closeDrawer() { drawer?.remove(); drawer = null; drawerId = null; }
async function refreshDrawer() { if (drawerId) openDrawer(drawerId, true); }
async function openDrawer(aid, keep) {
  const a = await api(`/api/assets/${aid}`);
  const scroll = keep && drawer ? drawer.querySelector('.drawer-body').scrollTop : 0;
  const tAt = keep && drawer?.querySelector('video,audio') ? drawer.querySelector('video,audio').currentTime : 0;
  closeDrawer(); drawerId = aid;
  const i = a.info || {};
  const busy = store.jobs.filter(j => j.assetId === aid && (j.status === 'running' || j.status === 'queued'));
  drawer = h(`<aside class="drawer">
    <div class="drawer-head"><h2 title="${esc(a.name)}">${esc(a.name)}</h2><button class="x-btn" data-close aria-label="Fechar">×</button></div>
    <div class="drawer-body">
      ${a.missing ? `<div class="panel-box" style="border-color:var(--bad)"><b>Ficheiro em falta</b><span class="muted">Foi movido ou apagado de <code>${esc(a.location || '')}</code>.</span><div class="row"><button class="btn sm" data-relink>Procurar numa pasta…</button></div></div>` : ''}
      ${a.kind === 'video' ? `<video src="/api/assets/${aid}/file" controls preload="metadata"></video>` : a.kind === 'audio' ? `<audio src="/api/assets/${aid}/file" controls preload="metadata"></audio>` : a.kind === 'image' ? `<img src="/api/assets/${aid}/original" style="width:100%;border-radius:8px;background:repeating-conic-gradient(#222 0 25%,#2a2a2a 0 50%) 0 0/20px 20px">` : ''}
      ${busy.length ? `<div class="panel-box">${busy.map(j => `<div class="row"><span class="spin small"></span><span>${esc(j.label)} — ${Math.round(j.progress * 100)}%</span></div>`).join('')}</div>` : ''}
      <dl class="kv">
        <dt>Tipo</dt><dd>${KIND_LABEL[a.kind]}${a.linked ? ' · ligado ao ficheiro original' : ' · cópia na biblioteca'}</dd>
        ${i.width ? `<dt>Imagem</dt><dd>${i.displayWidth}×${i.height}${i.fps ? ` · ${i.fps} fps` : ''} · ${esc(i.codec || '')}</dd>` : ''}
        ${i.duration ? `<dt>Duração</dt><dd>${fmtT(i.duration)}</dd>` : ''}
        ${i.audio ? `<dt>Áudio</dt><dd>${esc(i.audio.codec)} · ${i.audio.channels} canais${i.audioTracks?.length > 1 ? ` · ${i.audioTracks.length} faixas` : ''}</dd>` : ''}
        <dt>Tamanho</dt><dd>${fmtB(i.size)}</dd><dt>Importado</dt><dd>${ago(a.createdAt)}</dd>
        ${a.location ? `<dt>Local</dt><dd>${esc(a.location)}</dd>` : ''}
      </dl>
      <label class="field"><span>Etiquetas (separadas por vírgulas)</span><input type="text" data-tags value="${esc((a.tags || []).join(', '))}"></label>
      <div class="row wrap">
        ${a.kind === 'video' ? `<button class="btn sm" data-go="#/autoclip/${aid}">Encontrar momentos (IA)</button><button class="btn sm" data-go="#/enhance/${aid}">Melhorar imagem</button><button class="btn sm" data-go="#/analysis/${aid}">Analisar plano a plano</button>` : ''}
        ${['video', 'image', 'audio'].includes(a.kind) ? `<button class="btn sm" data-newp>Novo projeto</button><button class="btn sm" data-go="#/convert/${aid}">Converter</button>` : ''}
        ${a.kind === 'image' || a.kind === 'video' ? `<button class="btn sm" data-bg>Remover fundo${a.kind === 'video' ? ' (fotograma)' : ''}</button>` : ''}
      </div>
      ${i.audio ? `<section style="display:grid;gap:10px">
        <div class="row"><h3 class="sec" style="flex:1">Transcrição ${a.transcript?.lang ? `· ${a.transcript.lang}` : ''}</h3>
          ${a.transcript ? `<a class="btn sm" href="/api/assets/${aid}/subtitles.srt" download>SRT</a><a class="btn sm" href="/api/assets/${aid}/subtitles.vtt" download>VTT</a>` : ''}
          <button class="btn sm ${a.transcript ? '' : 'primary'}" data-transcribe>${a.transcript ? 'Repetir' : 'Transcrever'}</button></div>
        ${a.transcript ? `${speakersBox(a)}<div class="transcript" data-tr>${transcriptHTML(a.transcript)}</div>
          <p class="hint">Clica numa palavra para saltar para esse momento. Sublinhado pontilhado = palavra com baixa confiança.</p>
          <div class="row wrap"><button class="btn sm" data-translate>Traduzir legendas</button><button class="btn sm" data-dub>Dobrar (voz sintetizada)</button>
          ${Object.keys(a.translations || {}).map(l => `<a class="btn sm ghost" href="/api/assets/${aid}/subtitles.srt?lang=${l}" download>SRT ${l}</a>`).join('')}</div>` : '<p class="muted" style="margin:0">Sem transcrição. Corre localmente, sem enviar nada para a internet.</p>'}
      </section>` : ''}
      <button class="btn sm danger" data-delete style="justify-self:start">Remover da biblioteca</button>
    </div></aside>`);
  document.body.append(drawer);
  drawer.querySelector('.drawer-body').scrollTop = scroll;
  const media = drawer.querySelector('video,audio'); if (media && tAt) media.currentTime = tAt;
  drawer.addEventListener('click', async e => {
    const t = e.target;
    if (t.closest('[data-close]')) return closeDrawer();
    const go = t.closest('[data-go]'); if (go) { closeDrawer(); location.hash = go.dataset.go; return; }
    if (t.closest('[data-newp]')) { closeDrawer(); return newProjectDialog([aid]); }
    if (t.matches('[data-k]') && media) { media.currentTime = Number(t.dataset.s); media.play(); }
    if (t.closest('[data-transcribe]')) { const lang = await pickLang(); if (!lang) return; try { await api(`/api/assets/${aid}/transcribe`, { method: 'POST', body: { lang } }); kickJobs(); toast('Transcrição em curso…'); setTimeout(refreshDrawer, 600); } catch (err) { toast(err.message, true); } }
    if (t.closest('[data-translate]') || t.closest('[data-dub]')) {
      const dub = !!t.closest('[data-dub]');
      const voices = dub ? await api('/api/voices').catch(() => []) : [];
      const r = await modal({ title: dub ? 'Dobragem com voz sintetizada' : 'Traduzir legendas', body: `<label class="field"><span>Para</span><select id="tl">${[['Português de Portugal', 'pt-PT'], ['Inglês', 'en'], ['Espanhol', 'es'], ['Francês', 'fr'], ['Alemão', 'de'], ['Italiano', 'it'], ['Português do Brasil', 'pt-BR']].map(([l, v]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
        ${dub ? `<label class="field"><span>Voz (do macOS)</span><select id="tv">${voices.map(v => `<option value="${esc(v.name)}">${esc(v.name)} — ${esc(v.lang)}</option>`).join('')}</select></label><p class="hint">A voz é sintetizada pelo macOS e encaixada nos tempos originais. Resultado: nova faixa de áudio na biblioteca.</p>` : '<p class="hint">Traduz com o modelo de linguagem local (Ollama).</p>'}`,
        actions: [{ label: 'Cancelar', value: null }, { label: dub ? 'Dobrar' : 'Traduzir', primary: true, onClick: m => ({ lang: m.querySelector('#tl').value, voice: m.querySelector('#tv')?.value, dub }) }] });
      if (!r) return;
      try { await api(`/api/assets/${aid}/translate`, { method: 'POST', body: r }); kickJobs(); toast('Em curso — vê em Tarefas'); } catch (err) { toast(err.message, true); }
    }
    if (t.closest('[data-respk]')) { const n = Number(drawer.querySelector('[data-spcount]').value); await api(`/api/assets/${aid}/speakers`, { method: 'POST', body: { count: n } }); kickJobs(); toast('A identificar intervenientes…'); setTimeout(refreshDrawer, 1500); }
    if (t.closest('[data-bg]')) { await api(`/api/assets/${aid}/remove-bg`, { method: 'POST', body: { t: media?.currentTime || 0 } }); kickJobs(); toast('A remover o fundo — o resultado aparece na biblioteca como PNG'); }
    if (t.closest('[data-relink]')) {
      const folder = window.nulls?.pickFolder ? await window.nulls.pickFolder() : await modal({ title: 'Procurar ficheiro', body: '<label class="field"><span>Pasta onde está agora</span><input type="text" id="rf" placeholder="/Users/…/Vídeos"></label>', actions: [{ label: 'Cancelar', value: null }, { label: 'Procurar', primary: true, onClick: m => m.querySelector('#rf').value }] });
      if (!folder) return;
      try { const r = await api(`/api/assets/${aid}/relink`, { method: 'POST', body: { folder } }); toast(`Ligação recuperada${r.others ? ` (+${r.others} outros ficheiros)` : ''}`); await loadAssets(); } catch (err) { toast(err.message, true); }
    }
    if (t.closest('[data-delete]') && await confirmDlg('Remover da biblioteca?', a.linked ? 'O ficheiro original no teu disco não é apagado.' : 'A cópia importada é apagada.', 'Remover', true)) { await api(`/api/assets/${aid}`, { method: 'DELETE' }); closeDrawer(); loadAssets(); }
  });
  drawer.addEventListener('change', async e => {
    const n = e.target.dataset.spn, c = e.target.dataset.spc; if (n == null && c == null) return;
    const names = {}, colors = {}; if (n != null) names[n] = e.target.value; if (c != null) colors[c] = e.target.value;
    await api(`/api/assets/${aid}/speakers`, { method: 'POST', body: { names, colors } }); refreshDrawer();
  });
  drawer.querySelector('[data-tags]')?.addEventListener('change', async e => { await api(`/api/assets/${aid}`, { method: 'PATCH', body: { tags: e.target.value.split(',').map(s => s.trim()).filter(Boolean) } }); loadAssets(); });
  if (media && a.transcript) {
    const spans = [...drawer.querySelectorAll('[data-k]')];
    media.addEventListener('timeupdate', () => { const t = media.currentTime; for (const s of spans) s.classList.toggle('now', Number(s.dataset.s) <= t && t < (a.transcript.words[s.dataset.k].e)); });
  }
}

function transcriptHTML(tr) {
  const spk = tr.speakers || []; let cur = null, out = '';
  tr.words.forEach((w, k) => {
    if (spk.length > 1 && w.sp !== cur) { cur = w.sp; const s = spk[w.sp] || {}; out += `${k ? '</p>' : ''}<p class="turn"><b class="spk" style="color:${s.color || 'var(--accent)'}">${esc(s.name || 'Interveniente')}</b> `; }
    out += `<span data-k="${k}" data-s="${w.s}" class="${w.p < 0.5 ? 'lowc' : ''}" title="${fmtT(w.s, 1)}">${esc(w.w)}</span> `;
  });
  return spk.length > 1 ? out + '</p>' : out;
}
function speakersBox(a) {
  const spk = a.transcript.speakers || [];
  return `<div class="panel-box" style="gap:8px"><div class="row"><span class="sec" style="flex:1">Intervenientes · ${spk.length || 1}</span>
    <select data-spcount title="Número de pessoas a falar"><option value="0">Detetar</option>${[1, 2, 3, 4, 5, 6].map(n => `<option value="${n}">${n} ${n > 1 ? 'pessoas' : 'pessoa'}</option>`).join('')}</select><button class="btn sm" data-respk>Identificar de novo</button></div>
    ${spk.length > 1 ? spk.map((s, i) => `<div class="row"><input type="color" data-spc="${i}" value="${s.color}"><input type="text" data-spn="${i}" value="${esc(s.name)}" aria-label="Nome do interveniente ${i + 1}"></div>`).join('') : '<span class="muted" style="font-size:12px">Só uma voz detetada. Se houver mais pessoas, escolhe o número e carrega em "Identificar de novo".</span>'}
    <span class="hint" style="margin:0">Separação feita pela impressão vocal de cada frase (tom e timbre). Funciona melhor quando as vozes são diferentes e não se sobrepõem.</span></div>`;
}

async function ttsDialog() {
  const voices = await api('/api/voices').catch(() => []);
  const pt = voices.find(v => v.lang === 'pt_PT');
  const r = await modal({ title: 'Criar locução (voz sintetizada)', body: `<label class="field"><span>Texto</span><textarea id="tt" rows="5" placeholder="Escreve o texto da locução…"></textarea></label>
    <div class="grid2"><label class="field"><span>Voz</span><select id="tv">${voices.map(v => `<option value="${esc(v.name)}" ${v === pt ? 'selected' : ''}>${esc(v.name)} — ${esc(v.lang)}</option>`).join('')}</select></label>
    <label class="field"><span>Velocidade (palavras/min)</span><input type="number" id="tr" value="175" min="90" max="300"></label></div>
    <p class="hint">Gerada localmente com as vozes do macOS. Podes instalar vozes melhores em Definições do Sistema → Acessibilidade → Conteúdo falado.</p>`,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Criar', primary: true, onClick: m => ({ text: m.querySelector('#tt').value, voice: m.querySelector('#tv').value, rate: Number(m.querySelector('#tr').value) }) }] });
  if (!r?.text?.trim()) return;
  await api('/api/tts', { method: 'POST', body: r }); kickJobs(); toast('A gerar a locução…');
}
void uploadFiles;
