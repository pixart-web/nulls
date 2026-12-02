// Discos: criar e gravar DVD-Video, CD de áudio e discos de dados; importar de DVD/Blu-ray/CD sem proteção
import { $, $$, api, esc, fmtT, fmtB, toast, store, kickJobs, on, loadAssets } from '../core.js';

const CAP = { cd: 700e6, dvd: 4.7e9, dvddl: 8.5e9, bd: 25e9, bddl: 50e9 };
let picked = [];
export async function mount(el) {
  picked = [];
  const render = async () => {
    const st = await api('/api/disc');
    const kind = $('#dk', el)?.value || 'dvd';
    el.innerHTML = `<div class="page"><div class="page-head"><div><h1>Discos</h1><p>Cria DVDs que tocam em leitores de sala, CDs de áudio e discos de dados (CD, DVD ou Blu-ray), e importa vídeo e música de discos sem proteção.</p></div>
      <span class="pill ${st.drive ? 'ok' : ''}">${st.drive ? `Gravador: ${esc(st.drive)}${st.noMedia ? ' · sem disco' : st.media ? ' · ' + esc(st.media) : ''}` : 'Sem gravador ligado — os discos ficam como imagem ISO'}</span></div>
      <div style="display:grid;grid-template-columns:1fr 360px;gap:18px;align-items:start" class="conv-grid">
        <div class="panel-box"><h2 class="sec">Conteúdo do disco (por ordem)</h2>
          <div id="picked" style="display:grid;gap:6px"></div>
          <label class="field"><span>Adicionar da biblioteca</span><select id="addSel"><option value="">Escolher ficheiro…</option>${store.assets.filter(a => ['video', 'audio', 'image'].includes(a.kind) && a.status === 'ready').map(a => `<option value="${a.id}">${esc(a.name)}${a.info?.duration ? ' · ' + fmtT(a.info.duration) : ''}</option>`).join('')}</select></label>
          <p class="hint" style="margin:0">Para gravar um projeto, exporta-o primeiro e usa "Adicionar à biblioteca" na lista de Tarefas.</p></div>
        <div class="panel-box">
          <label class="field"><span>Tipo de disco</span><select id="dk">${[['dvd', 'DVD-Video (leitores de DVD)'], ['audiocd', 'CD de áudio (até 80 min)'], ['data', 'Disco de dados (ficheiros originais)']].map(([v, l]) => `<option value="${v}" ${kind === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <div id="opts"></div>
          <div id="fit" class="hint" style="margin:0"></div>
          <button class="btn primary" id="mkIso" ${picked.length ? '' : 'disabled'}>Criar imagem ISO</button>
          <button class="btn" id="mkBurn" ${picked.length && st.drive && !st.noMedia ? '' : 'disabled'} title="${st.drive ? '' : 'Liga um gravador e coloca um disco virgem'}">Criar e gravar no disco</button>
          ${!st.dvdauthor ? '<p class="hint" style="color:var(--warn);margin:0">A ferramenta de autoria de DVD não está disponível; só discos de dados e CD de áudio.</p>' : ''}
        </div>
      </div>
      <h2 class="sec" style="margin:24px 0 10px">Discos criados</h2><div id="made" style="display:grid;gap:6px"></div>
      <h2 class="sec" style="margin:24px 0 10px">Importar de disco</h2>
      <div style="display:grid;gap:8px">${st.volumes.map(v => `<div class="panel-box" style="grid-template-columns:1fr auto;align-items:center"><div><b>${esc(v.name)}</b> <span class="muted">${{ dvd: 'DVD-Video', bluray: 'Blu-ray', audiocd: `CD de áudio · ${v.tracks} faixas` }[v.type]}</span>
        ${v.titles?.length ? `<select data-title="${esc(v.path)}" style="margin-top:6px">${v.titles.map(t => `<option value="${t.id}">${t.id} · ${fmtB(t.size)}</option>`).join('')}</select>` : ''}</div>
        <button class="btn" data-imp="${esc(v.path)}" data-type="${v.type}">Importar para a biblioteca</button></div>`).join('') || '<p class="muted" style="margin:0">Nenhum disco montado. Insere um DVD, Blu-ray ou CD (ou monta uma imagem ISO) e carrega em "Procurar de novo".</p>'}
      <button class="btn sm ghost" id="rescan" style="justify-self:start">Procurar de novo</button>
      <p class="hint" style="margin:0">Só discos sem proteção anticópia. Discos comerciais protegidos (CSS/AACS) não são importados.</p></div></div>`;
    renderPicked(); renderOpts(kind); renderMade();
    $('#dk', el).onchange = e => { renderOpts(e.target.value); renderFit(); };
    $('#addSel', el).onchange = e => { if (e.target.value) { picked.push(e.target.value); e.target.value = ''; renderPicked(); $('#mkIso', el).disabled = false; } };
    $('#rescan', el).onclick = render;
    const create = burnNow => async () => {
      const k = $('#dk', el).value;
      const body = { kind: k, assetIds: picked, title: ($('#dTitle', el)?.value || 'NULLS').toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 32), standard: $('#dStd', el)?.value || 'pal', burnNow, capacity: k === 'data' ? CAP[$('#dCap', el).value] : undefined };
      await api('/api/disc/create', { method: 'POST', body }); kickJobs(); toast(burnNow ? 'A criar e gravar o disco…' : 'A criar a imagem do disco…');
    };
    $('#mkIso', el).onclick = create(false); $('#mkBurn', el).onclick = create(true);
    el.querySelectorAll('[data-imp]').forEach(b => b.onclick = async () => { const sel = el.querySelector(`[data-title="${CSS.escape(b.dataset.imp)}"]`); await api('/api/disc/import', { method: 'POST', body: { path: b.dataset.imp, type: b.dataset.type, titleId: sel?.value } }); kickJobs(); toast('A importar do disco…'); });
  };
  const renderOpts = k => {
    $('#opts', el).innerHTML = k === 'dvd' ? `<div class="grid2"><label class="field"><span>Norma</span><select id="dStd"><option value="pal">PAL (Europa)</option><option value="ntsc">NTSC (EUA/Japão)</option></select></label><label class="field"><span>Nome do disco</span><input type="text" id="dTitle" value="NULLS"></label></div><p class="hint" style="margin:0">Os vídeos tocam em sequência, sem menu. Qualidade DVD (720×576, MPEG-2, som AC-3).</p>`
      : k === 'data' ? `<div class="grid2"><label class="field"><span>Suporte</span><select id="dCap"><option value="cd">CD (700 MB)</option><option value="dvd" selected>DVD (4,7 GB)</option><option value="dvddl">DVD dupla camada (8,5 GB)</option><option value="bd">Blu-ray (25 GB)</option><option value="bddl">Blu-ray dupla camada (50 GB)</option></select></label><label class="field"><span>Nome do disco</span><input type="text" id="dTitle" value="NULLS"></label></div><p class="hint" style="margin:0">Copia os ficheiros tal como estão. Muitos leitores de Blu-ray e TVs reproduzem MP4/MKV a partir de discos de dados.</p>`
        : `<p class="hint" style="margin:0">Cada ficheiro vira uma faixa (som normalizado). O vídeo é ignorado; só o áudio é gravado.</p>`;
    $('#dCap', el)?.addEventListener('change', renderFit); renderFit();
  };
  const renderFit = () => {
    const items = picked.map(id => store.assets.find(a => a.id === id)).filter(Boolean);
    const dur = items.reduce((s, a) => s + (a.info?.duration || 0), 0), size = items.reduce((s, a) => s + (a.info?.size || 0), 0);
    const k = $('#dk', el)?.value;
    $('#fit', el).innerHTML = !items.length ? '' : k === 'audiocd' ? `${fmtT(dur)} de 80:00 ${dur > 4800 ? '<b style="color:var(--bad)">— não cabe</b>' : ''}` : k === 'dvd' ? `${fmtT(dur)} de vídeo ${dur > 7200 ? '<b style="color:var(--warn)">— mais de 2 h baixa a qualidade</b>' : ''}` : `${fmtB(size)} de ${fmtB(CAP[$('#dCap', el)?.value || 'dvd'])} ${size > CAP[$('#dCap', el)?.value || 'dvd'] ? '<b style="color:var(--bad)">— não cabe</b>' : ''}`;
  };
  const renderPicked = () => {
    $('#picked', el).innerHTML = picked.map((id, i) => { const a = store.assets.find(x => x.id === id); return `<div class="row"><b style="width:22px">${i + 1}.</b><span style="flex:1">${esc(a?.name || '?')}</span><span class="muted">${a?.info?.duration ? fmtT(a.info.duration) : ''}</span><button class="btn sm" data-up="${i}" ${i ? '' : 'disabled'} aria-label="Subir">↑</button><button class="x-btn" data-rm="${i}" aria-label="Remover">×</button></div>`; }).join('') || '<span class="muted">Ainda vazio.</span>';
    $('#picked', el).onclick = e => { const u = e.target.dataset.up, r = e.target.dataset.rm; if (u) { const i = Number(u); [picked[i - 1], picked[i]] = [picked[i], picked[i - 1]]; } if (r) picked.splice(Number(r), 1); renderPicked(); $('#mkIso', el).disabled = !picked.length; };
    renderFit();
  };
  const renderMade = () => {
    const js = store.jobs.filter(j => ['disc', 'burn', 'discimport'].includes(j.type)).slice(0, 10);
    const box = $('#made', el); if (!box) return;
    box.innerHTML = js.map(j => `<div class="row" style="font-size:12.5px"><i class="dot ${j.status}"></i><span style="flex:1">${esc(j.label)}</span>${j.status === 'running' ? `${Math.round(j.progress * 100)}%` : j.status === 'failed' ? `<span style="color:var(--bad)">${esc(j.error || 'falhou')}</span>` : j.status === 'done' && j.type === 'disc' ? `${j.result?.burned ? '<span class="pill ok">gravado</span>' : ''}<button class="btn sm" data-reveal="${j.id}">Mostrar ISO</button><button class="btn sm" data-burn="${j.id}">Gravar</button>` : j.status === 'done' ? '<span class="pill ok">feito</span>' : j.status}</div>`).join('') || '<span class="muted">Nada ainda.</span>';
    box.onclick = async e => {
      const r = e.target.dataset.reveal, b = e.target.dataset.burn;
      if (r) { const res = await api(`/api/jobs/${r}/download`).catch(() => null); if (res?.folder && window.nulls?.reveal) window.nulls.reveal(res.folder); else toast(`Pasta: ${res?.folder || '?'}`); }
      if (b) { try { await api('/api/disc/burn', { method: 'POST', body: { jobId: b } }); kickJobs(); toast('A gravar…'); } catch (er) { toast(er.message, true); } }
    };
  };
  await render();
  const off = on('jobs', renderMade); const off2 = on('job:finished', j => { if (j.type === 'discimport') loadAssets(); });
  return () => { off(); off2(); };
}
void $$;
