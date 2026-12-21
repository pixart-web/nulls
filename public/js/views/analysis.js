// Analisar um vídeo de referência plano a plano e recriá-lo com os teus clips
import { $, $$, api, esc, fmtT, toast, store, assetById, loadAssets, kickJobs } from '../core.js';

let timer = null;
const pct = v => `${Math.round(v * 100)} %`;
const planos = n => `${n} ${n === 1 ? 'plano' : 'planos'}`;

export async function mount(el, [aid]) {
  // a lista pode estar desatualizada (ficheiros importados por um agente ou pela API)
  if (!aid || !assetById(aid)) await loadAssets().catch(() => { });
  const videos = store.assets.filter(a => a.kind === 'video' && a.status === 'ready');
  if (!aid || !assetById(aid)) {
    el.innerHTML = `<div class="page"><div class="page-head"><div><h1>Analisar um vídeo de referência</h1><p>Escolhe um vídeo de que gostes. O Nulls separa-o plano a plano (cortes, ritmo, cor, movimento, texto no ecrã, música) e prepara um projeto com o mesmo ritmo para os teus clips.</p></div></div>
      ${videos.length ? `<div class="cards">${videos.map(a => `<a class="card" href="#/analysis/${a.id}" style="text-decoration:none"><div class="thumb" style="background-image:url(/api/assets/${a.id}/thumb)"><span class="badge">${fmtT(a.info.duration)}</span>${a.analysis ? `<span class="badge l">${a.analysis.shots} planos</span>` : ''}</div><div class="meta"><b>${esc(a.name)}</b></div></a>`).join('')}</div>` : '<div class="empty-state"><h3>Ainda não há vídeos</h3><p>Importa primeiro o vídeo de referência para a biblioteca.</p></div>'}</div>`;
    return;
  }
  const A = assetById(aid);
  $('#crumb').innerHTML = `<span>Analisar</span><b>${esc(A.name)}</b>`;
  const an = await api(`/api/assets/${aid}/analysis`).catch(() => null);
  if (!an) return renderStart(el, A);
  renderReport(el, A, an);
  return () => clearInterval(timer);
}

function renderStart(el, A) {
  el.innerHTML = `<div class="page"><div class="empty-state" style="max-width:560px;margin:40px auto"><h3>${esc(A.name)}</h3>
    <p>Vou encontrar cada corte, medir a duração de cada plano, a luz, as cores e o movimento, ler o texto que aparece no ecrã e medir o ritmo da música. Corre neste Mac; um vídeo de 1 minuto demora poucos segundos.</p>
    ${A.hasTranscript ? '' : '<p class="hint">Dica: se o vídeo tiver fala, transcreve-o primeiro na biblioteca para a análise mostrar o que é dito em cada plano.</p>'}
    <button class="btn primary lg" id="go">Analisar plano a plano</button><div id="prog" class="muted" style="margin-top:12px"></div></div></div>`;
  $('#go', el).onclick = () => start(el, A);
}
async function start(el, A) {
  const j = await api(`/api/assets/${A.id}/analyze`, { method: 'POST' }).catch(e => { toast(e.message, true); return null; });
  if (!j) return;
  kickJobs();
  if ($('#go', el)) $('#go', el).disabled = true;
  clearInterval(timer);
  timer = setInterval(async () => {
    const s = await api('/api/jobs/' + j.id).catch(() => null); if (!s) return;
    const p = $('#prog', el); if (p) p.textContent = `A analisar… ${Math.round(s.progress * 100)} %`;
    if (['done', 'failed', 'cancelled'].includes(s.status)) {
      clearInterval(timer);
      if (s.status !== 'done') { toast(s.error || 'A análise não terminou', true); if ($('#go', el)) $('#go', el).disabled = false; return; }
      await loadAssets(); mount(el, [A.id]);
    }
  }, 600);
}

function renderReport(el, A, an) {
  const S = an.summary, D = S.duration;
  const sources = store.assets.filter(a => a.id !== A.id && a.status === 'ready' && (a.kind === 'video' || a.kind === 'image'));
  const musics = store.assets.filter(a => a.status === 'ready' && a.kind === 'audio');
  el.innerHTML = `<div class="page an-page">
    <div class="page-head"><div><h1>${esc(A.name)}</h1><p>${planos(S.shots)} em ${D.toFixed(1)} s · ritmo ${esc(S.pace)} · ${S.cutsPerMinute} cortes/min${S.music ? ` · ${S.music.bpm} BPM, ${pct(S.music.cutsOnBeat)} dos cortes na batida` : ''}</p></div>
      <div class="row"><a class="btn" href="/api/assets/${A.id}/analysis/video.md" download>Descarregar VIDEO.md</a><button class="btn" id="again">Voltar a analisar</button></div></div>
    <div class="an-strip" id="strip" title="Cada bloco é um plano; a largura é a duração">${an.shots.map(s => `<button data-i="${s.i}" style="flex:${s.dur};background:${s.palette?.[0]?.hex || '#333'}" title="Plano ${s.i + 1}: ${fmtT(s.s, 1)}, ${s.dur.toFixed(2)} s"></button>`).join('')}</div>
    <div class="an-grid">
      <div>
        <div class="chips" style="margin-bottom:14px">
          <span class="chip">Plano médio ${S.avgShot} s</span><span class="chip">Mais curto ${S.shortest} s</span><span class="chip">Mais longo ${S.longest} s</span>
          <span class="chip">Abertura ${S.hook} s por plano</span><span class="chip">Por terços ${S.paceCurve.join(' → ')} s</span>
          <span class="chip">${esc(S.look.label)}</span><span class="chip">Texto em ${planos(S.textShots)}</span>
        </div>
        <div class="an-shots">${an.shots.map(s => `<div class="an-shot" id="sh${s.i}">
          <div class="an-thumb" style="${s.thumb ? `background-image:url(/files/previews/${encodeURIComponent(s.thumb)})` : ''}"><span class="badge">${s.dur.toFixed(2)} s</span><span class="badge l">#${s.i + 1} · ${fmtT(s.s, 1)}</span></div>
          <div class="an-meta"><div class="row" style="gap:4px">${(s.palette || []).map(p => `<i class="sw" style="background:${p.hex}" title="${p.hex}"></i>`).join('')}<span class="spacer"></span><span class="pill">${esc(s.kind || '')}</span></div>
          ${s.text?.length ? `<div class="an-txt">«${esc(s.text.map(t => t.text).join(' / '))}»</div>` : ''}
          ${s.speech ? `<div class="an-sp">${esc(s.speech.slice(0, 140))}</div>` : ''}</div></div>`).join('')}</div>
      </div>
      <aside class="panel-box an-side">
        <h2 class="sec">Recriar com os meus clips</h2>
        <p class="hint" style="margin-top:0">Cria um projeto com ${S.shots === 1 ? 'a mesma duração de plano' : `as mesmas ${S.shots} durações de plano`}, o texto nos mesmos sítios (para trocares) e o aspeto «${esc(S.look.label)}». Nada do vídeo de referência entra no projeto.</p>
        <span class="sec">Clips a usar, pela ordem</span>
        <div class="an-src">${sources.length ? sources.map(a => `<label class="check"><input type="checkbox" value="${a.id}"> ${esc(a.name)} <span class="muted">${a.kind === 'image' ? 'imagem' : fmtT(a.info.duration)}</span></label>`).join('') : '<p class="muted">Importa primeiro os teus clips.</p>'}</div>
        <label class="field"><span>Música</span><select id="mus"><option value="">Sem música</option>${musics.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label>
        ${S.music ? `<p class="hint">A referência anda a ${S.music.bpm} BPM: escolhe música com um ritmo parecido. A grelha de batidas fica no projeto para encaixares os cortes.</p>` : ''}
        <label class="check"><input type="checkbox" id="txt" checked> Texto nos mesmos planos</label>
        <label class="check"><input type="checkbox" id="lk" checked> Mesmo aspeto (efeito «${esc(S.look.effect)}»)</label>
        <button class="btn primary block" id="rec" style="margin-top:10px">Criar projeto</button>
      </aside>
    </div></div>`;
  $('#again', el).onclick = () => start(el, A);
  $('#strip', el).onclick = e => { const b = e.target.closest('[data-i]'); if (b) $(`#sh${b.dataset.i}`, el)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  $('#rec', el).onclick = async () => {
    const ids = $$('.an-src input:checked', el).map(i => i.value);
    if (!ids.length) return toast('Escolhe pelo menos um clip', true);
    const r = await api(`/api/assets/${A.id}/analysis/recreate`, { method: 'POST', body: { assetIds: ids, musicId: $('#mus', el).value || null, text: $('#txt', el).checked, look: $('#lk', el).checked } }).catch(e => { toast(e.message, true); return null; });
    if (r) { toast(`Projeto «${r.name}» criado`); location.hash = `#/editor/${r.id}`; }
  };
}
