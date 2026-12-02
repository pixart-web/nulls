// Clips IA: encontra os melhores momentos de um vídeo longo e cria versões verticais editáveis
import { $, $$, api, esc, fmtT, resLabel, toast, store, assetById, loadAssets, on, kickJobs } from '../core.js';

export async function mount(el, [aid]) {
  const videos = store.assets.filter(a => a.kind === 'video' && a.status === 'ready');
  if (!aid || !assetById(aid)) {
    el.innerHTML = `<div class="page"><div class="page-head"><div><h1>Clips com IA</h1><p>Escolhe um vídeo longo (entrevista, podcast, webinar, jogo, desporto…). Encontro os momentos com mais potencial, explico porquê e crio clips verticais com legendas, prontos a editar.</p></div><label class="btn primary" for="globalFile">Importar vídeo</label></div>
      <div class="cards">${videos.map(a => `<a class="card" href="#/autoclip/${a.id}" style="text-decoration:none"><div class="thumb" style="background-image:url(/api/assets/${a.id}/thumb)"><span class="badge">${fmtT(a.info.duration)}</span>${a.autoclips?.items?.length ? `<span class="badge l" style="background:var(--accent);color:#1a1306">${a.autoclips.items.length} momentos</span>` : ''}</div><div class="body"><span class="name">${esc(a.name)}</span><span class="meta">${resLabel(a.info.height)}${a.hasTranscript ? ' · transcrito' : ''}</span></div></a>`).join('') || '<div class="empty-state" style="grid-column:1/-1"><h3>Sem vídeos</h3><p>Importa um vídeo para começar.</p></div>'}</div></div>`;
    return;
  }
  const A = assetById(aid);
  $('#crumb').innerHTML = `<span>Clips IA</span><b>${esc(A.name)}</b>`;
  const llm = await api('/api/llm').catch(() => ({}));
  const st = store.status || {};
  el.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>${esc(A.name)}</h1><p>${fmtT(A.info.duration)} · ${resLabel(A.info.height)} · ${A.hasTranscript ? 'transcrito' : A.info.audio ? 'será transcrito automaticamente' : 'sem áudio — uso imagem, movimento e som'}</p></div>
      <span class="pill ${llm.model ? 'ok' : ''}" title="Modelo de linguagem local (Ollama) usado para escolher e justificar os momentos">${llm.model ? `IA local: ${esc(llm.model)}` : 'IA local indisponível — uso só a análise de sinais'}</span></div>
    <div class="panel-box" style="margin-bottom:18px">
      <label class="field"><span>O que procuras? (opcional, em linguagem natural)</span><input type="text" id="prompt" placeholder="ex.: os momentos mais engraçados · quando fala de preços · dicas práticas · golos e jogadas" value="${esc(A.autoclips?.prompt || '')}"></label>
      <div class="grid3">
        <label class="field"><span>Duração mínima (s)</span><input type="number" id="minD" value="${A.autoclips?.params?.minD || 20}" min="5" max="180"></label>
        <label class="field"><span>Duração máxima (s)</span><input type="number" id="maxD" value="${A.autoclips?.params?.maxD || 60}" min="10" max="600"></label>
        <label class="field"><span>Quantos clips</span><input type="number" id="count" value="${A.autoclips?.params?.count || 6}" min="1" max="30"></label>
      </div>
      <details><summary class="muted" style="cursor:pointer">Limitar a um intervalo do vídeo</summary><div class="grid2" style="margin-top:8px"><label class="field"><span>Desde (mm:ss)</span><input type="text" id="from" placeholder="0:00"></label><label class="field"><span>Até (mm:ss)</span><input type="text" id="to" placeholder="${fmtT(A.info.duration)}"></label></div></details>
      <div class="row"><button class="btn primary" id="run">${A.autoclips ? 'Procurar de novo' : 'Encontrar momentos'}</button><span class="muted" id="runState"></span></div>
      ${!st.whisper && A.info.audio && !A.hasTranscript ? '<p class="hint" style="color:var(--warn)">O modelo de transcrição não está instalado; a análise usa só volume, imagem e movimento.</p>' : ''}
    </div>
    <div id="results"></div>
  </div>`;
  const parseT = s => { if (!s) return null; const p = s.split(':').map(Number); return p.reduce((a, b) => a * 60 + b, 0); };
  $('#run', el).onclick = async () => {
    const body = { prompt: $('#prompt', el).value.trim(), minDur: Number($('#minD', el).value), maxDur: Number($('#maxD', el).value), count: Number($('#count', el).value), from: parseT($('#from', el).value), to: parseT($('#to', el).value) };
    try { await api(`/api/assets/${aid}/autoclip`, { method: 'POST', body }); kickJobs(); $('#run', el).disabled = true; } catch (e) { toast(e.message, true); }
  };
  const render = async () => {
    const full = await api(`/api/assets/${aid}`);
    const job = store.jobs.find(j => j.assetId === aid && j.type === 'autoclip' && (j.status === 'running' || j.status === 'queued'));
    $('#run', el).disabled = !!job;
    $('#runState', el).innerHTML = job ? `<span class="spin small"></span> ${job.status === 'queued' ? 'em fila' : `${Math.round(job.progress * 100)}% — ${job.progress < 0.5 && !full.transcript ? 'a transcrever' : job.progress < 0.9 ? 'a analisar sinais' : 'a escolher os melhores'}`}` : '';
    const ac = full.autoclips;
    if (!ac?.items?.length) { $('#results', el).innerHTML = job ? '' : '<div class="empty-state"><h3>Ainda sem momentos</h3><p>Carrega em "Encontrar momentos". Num vídeo de 30 minutos demora um a dois minutos.</p></div>'; return; }
    $('#results', el).innerHTML = `<div class="row" style="margin-bottom:10px"><h2 class="sec" style="flex:1">${ac.items.length} momentos ${ac.prompt ? `para "${esc(ac.prompt)}"` : ''}</h2><span class="muted">${ac.llm ? `ordenados por ${esc(ac.llm)}` : 'ordenados pela análise de sinais'}${ac.llmError ? ` (IA: ${esc(ac.llmError)})` : ''}</span></div>
      <div class="row" style="margin-bottom:12px"><span class="muted">Formato dos clips:</span><div class="seg small" id="aspect">${['9:16', '1:1', '4:5', '16:9'].map((a, i) => `<button data-v="${a}" class="${i === 0 ? 'on' : ''}">${a}</button>`).join('')}</div>
      <label class="check" style="margin:0 0 0 12px"><input type="checkbox" id="caps" checked> Legendas animadas</label><label class="check" style="margin:0 0 0 12px"><input type="checkbox" id="hook" checked> Gancho no topo</label><span class="spacer"></span><button class="btn sm" id="allP">Criar projetos para todos</button></div>
      <div class="moments">${ac.items.map((m, i) => `<div class="moment" data-m="${m.id}">
        <video src="/api/assets/${aid}/file#t=${m.s},${m.e}" preload="metadata" muted playsinline data-s="${m.s}" data-e="${m.e}"></video>
        <div><h3>${i + 1}. ${esc(m.title)}</h3><div class="muted">${fmtT(m.s)} – ${fmtT(m.e)} · ${Math.round(m.e - m.s)} s</div>
          ${m.hook ? `<div class="hook">Gancho: “${esc(m.hook)}”</div>` : ''}
          <div class="reason">${esc(m.reason)}</div>
          ${m.cta ? `<div class="muted" style="font-size:12px">CTA sugerido: ${esc(m.cta)}</div>` : ''}
          <div class="sig">${Object.entries(m.signals || {}).filter(([, v]) => v > 0.25).slice(0, 5).map(([k, v]) => `<span class="pill">${{ hook: 'gancho', pace: 'ritmo', loudRel: 'energia', loudVar: 'emoção', sceneAct: 'ação', motion: 'movimento', topic: 'tema', complete: 'ideia completa' }[k] || k} ${Math.min(100, Math.round(v * 100))}</span>`).join('')}</div>
          <div class="row" style="margin-top:8px"><button class="btn sm" data-play>▶︎ Ver</button><button class="btn sm primary" data-proj>Abrir no editor</button></div>
        </div>
        <div class="score">${m.score}<small>potencial</small></div></div>`).join('')}</div>`;
    $('#aspect', el).onclick = e => { const b = e.target.closest('button'); if (b) $$('#aspect button', el).forEach(x => x.classList.toggle('on', x === b)); };
    const opts = () => ({ aspect: $('#aspect .on', el).dataset.v, captions: $('#caps', el).checked, hook: $('#hook', el).checked });
    $('#results', el).onclick = async e => {
      const card = e.target.closest('[data-m]');
      if (e.target.id === 'allP') { let last; for (const m of ac.items) last = await api(`/api/assets/${aid}/autoclip/${m.id}/project`, { method: 'POST', body: opts() }); toast(`${ac.items.length} projetos criados — estão em Início`); kickJobs(); return; }
      if (!card) return;
      const v = card.querySelector('video');
      if (e.target.closest('[data-play]')) { if (v.paused) { if (v.currentTime < Number(v.dataset.s) || v.currentTime >= Number(v.dataset.e)) v.currentTime = Number(v.dataset.s); v.muted = false; v.play(); v.ontimeupdate = () => { if (v.currentTime >= Number(v.dataset.e)) v.pause(); }; } else v.pause(); }
      if (e.target.closest('[data-proj]')) { const p = await api(`/api/assets/${aid}/autoclip/${card.dataset.m}/project`, { method: 'POST', body: opts() }); kickJobs(); location.hash = `#/editor/${p.id}`; }
    };
  };
  render();
  const off = on('jobs', () => { const j = store.jobs.find(x => x.assetId === aid && x.type === 'autoclip'); if (j && (j.status === 'running' || j.status === 'queued')) render(); });
  const off2 = on('job:finished', j => { if (j.assetId === aid && j.type === 'autoclip') { loadAssets(); render(); } });
  return () => { off(); off2(); };
}
