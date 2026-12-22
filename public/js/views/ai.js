// Criar com IA: vídeo a partir de texto, geração de imagem, pesquisa semântica de B-roll (tudo local)
import { $, $$, api, esc, fmtT, toast, store, kickJobs, on, loadAssets, loadBrands, waitJob } from '../core.js';
import { SCENE_STYLES } from '../shared/scenes.js';

export async function mount(el) {
  el.innerHTML = `<div class="page"><div class="page-head"><div><h1>Criar com IA</h1><p>Tudo corre neste Mac, com modelos locais. Nada é enviado para a internet.</p></div><div class="row wrap" id="st"><span class="spin small"></span></div></div>
    <div style="display:grid;gap:16px">
      <div class="panel-box" id="moBox"><h2 class="sec">Motion design e vídeos de lançamento</h2>
        <p class="muted" style="margin:0">Um vídeo feito de cenas animadas (títulos, cartões, números, listas, o ecrã do produto, chamada final), como os de lançamento de uma app. Parte de um tema, de um site (a app abre-o, captura o ecrã e lê o texto) ou da pasta de um projeto (README, package.json e capturas). Cada cena fica no projeto como um clip, e podes refazê-la no editor, em «Cenas».</p>
        <div class="seg" id="moSrc" style="max-width:540px"><button class="on" data-s="prompt">Tema</button><button data-s="url">Site</button><button data-s="folder">Pasta de um projeto</button></div>
        <label class="field" data-src="prompt"><span>Sobre o quê?</span><textarea id="moP" rows="2" placeholder="ex.: lançamento da nova app de reservas · 3 razões para escolher a nossa padaria"></textarea></label>
        <label class="field" data-src="url" hidden><span>Endereço do site</span><input type="url" id="moU" placeholder="https://…"></label>
        <div class="field" data-src="folder" hidden><span>Pasta do projeto</span><div class="row"><input type="text" id="moF" placeholder="/Users/…/o-meu-projeto" style="flex:1">${window.nulls?.pickFolder ? '<button class="btn" id="moFp">Escolher…</button>' : ''}</div></div>
        <label class="field" data-src="url folder" hidden><span>Indicações (opcional)</span><input type="text" id="moI" placeholder="ex.: tom divertido, foca na privacidade"></label>
        <div class="grid3"><label class="field"><span>Duração</span><select id="moD"><option value="15">15 s</option><option value="30" selected>30 s</option><option value="45">45 s</option><option value="60">1 min</option></select></label>
        <label class="field"><span>Formato</span><select id="moA"><option>16:9</option><option>9:16</option><option>1:1</option><option>4:5</option></select></label>
        <label class="field"><span>Estilo</span><select id="moS"><option value="">A IA escolhe</option>${Object.entries(SCENE_STYLES).map(([k, x]) => `<option value="${k}">${esc(x.label)}</option>`).join('')}</select></label></div>
        <div class="grid3"><label class="field"><span>Narração</span><select id="moV"><option value="">Sem narração</option></select></label>
        <label class="field"><span>Música (opcional)</span><select id="moM"><option value="">Sem música</option>${store.assets.filter(a => a.kind === 'audio').map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Marca</span><select id="moB"><option value="">Nenhuma</option></select></label></div>
        <label class="check" id="moGenRow" hidden><input type="checkbox" id="moGen"> <span>Gerar imagens com IA para as cenas (ComfyUI, local; demora alguns minutos)</span></label>
        <div class="row"><button class="btn primary" id="moGo">Criar vídeo</button><span class="muted" id="moState"></span></div></div>
      <div class="panel-box"><h2 class="sec">Vídeo a partir de um texto</h2>
        <p class="muted" style="margin:0">A IA escreve o guião em cenas, grava a narração, escolhe para cada cena o melhor vídeo ou imagem da tua biblioteca (ou gera uma imagem, se houver gerador), anima, legenda e monta um projeto editável.</p>
        <label class="field"><span>Sobre o quê?</span><textarea id="sp" rows="2" placeholder="ex.: 5 dicas para gravar vídeos com o telemóvel · apresentação da nossa loja de fardas · resumo do evento de ontem"></textarea></label>
        <div class="grid3"><label class="field"><span>Duração aproximada</span><select id="sd"><option value="20">20 s</option><option value="45" selected>45 s</option><option value="90">1,5 min</option></select></label>
        <label class="field"><span>Formato</span><select id="sa"><option>16:9</option><option>9:16</option><option>1:1</option><option>4:5</option></select></label>
        <label class="field"><span>Voz</span><select id="sv"></select></label></div>
        <div class="grid2"><label class="field"><span>Música (opcional)</span><select id="sm"><option value="">Sem música</option>${store.assets.filter(a => a.kind === 'audio').map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label>
        <label class="check" style="align-self:end"><input type="checkbox" id="sg" checked> Gerar imagens quando a biblioteca não tiver nada adequado</label></div>
        <label class="field"><span>Gerar clips de vídeo para cenas sem material na biblioteca</span><select id="svp"><option value="">Não (usa imagens)</option></select></label>
        <div class="row"><button class="btn primary" id="sgo">Criar vídeo</button><span class="muted" id="sstate"></span></div></div>
      <div class="panel-box"><h2 class="sec">Gerar vídeo</h2>
        <p class="muted" style="margin:0">Com o <b>ComfyUI</b> (gratuito, local ou num PC da rede, com os modelos que lá tiveres) ou com o <b>MiniMax H3</b> (na nuvem, pago por vídeo, com a tua chave). O clip entra na biblioteca.</p>
        <div class="grid2"><label class="field"><span>Motor</span><select id="vp"></select></label>
        <label class="field"><span>Imagem de partida (opcional)</span><select id="vimg"><option value="">Nenhuma — só texto</option>${store.assets.filter(a => ['image', 'video'].includes(a.kind)).map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label></div>
        <label class="field"><span>Descrição do vídeo</span><textarea id="vt" rows="2" placeholder="ex.: travelling lento sobre uma cidade ao pôr do sol, luz dourada, estilo cinematográfico"></textarea></label>
        <div class="grid3"><label class="field"><span>Duração</span><select id="vd">${[5, 6, 8, 10, 15].map(n => `<option value="${n}" ${n === 6 ? 'selected' : ''}>${n} s</option>`).join('')}</select></label>
        <label class="field"><span>Proporção</span><select id="vr">${['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'].map(r => `<option>${r}</option>`).join('')}</select></label>
        <label class="field" id="vresRow"><span>Resolução</span><select id="vres"><option value="768P">768P</option><option value="2K">2K</option><option value="480P">480P</option></select></label></div>
        <div class="row"><label class="check" id="vaRow" style="margin:0"><input type="checkbox" id="va" checked> Com som gerado</label><span class="spacer"></span><button class="btn primary" id="vgo">Gerar vídeo</button></div>
        <p class="hint" style="margin:0" id="vhint"></p></div>
      <div class="panel-box" id="cxBox"><h2 class="sec">Som e vídeo → vídeo (ComfyUI)</h2>
        <p class="muted" style="margin:0">Efeitos sonoros gerados por IA (ex.: Stable Audio) ou transformação de um vídeo teu (ex.: <b>correção do olhar para a câmara</b> com LivePortrait). Usa os workflows que importaste em Definições.</p>
        <div class="grid2"><label class="field"><span>Workflow</span><select id="cxw"></select></label>
        <label class="field" id="cxvRow"><span>Vídeo de entrada</span><select id="cxv">${store.assets.filter(a => a.kind === 'video').map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label></div>
        <div class="grid3" id="cxRange"><label class="field"><span>Desde (s)</span><input type="number" id="cxi" min="0" step="0.1" placeholder="início"></label><label class="field"><span>Até (s)</span><input type="number" id="cxo" min="0" step="0.1" placeholder="fim"></label><label class="field" id="cxdRow"><span>Duração do som</span><select id="cxd">${[2, 4, 6, 10, 20].map(n => `<option value="${n}" ${n === 4 ? 'selected' : ''}>${n} s</option>`).join('')}</select></label></div>
        <label class="field"><span id="cxpl">Descrição</span><input type="text" id="cxp" placeholder="ex.: porta de madeira a ranger, passos em gravilha"></label>
        <div class="row"><span class="hint" id="cxh" style="flex:1"></span><button class="btn primary" id="cxgo">Gerar</button></div></div>
      <div class="panel-box"><h2 class="sec">Gerar imagem</h2>
        <div class="row"><input type="text" id="ip" placeholder="ex.: fundo abstrato laranja e escuro para título" style="flex:1"><select id="is" style="max-width:160px"><option value="illustration">Ilustração</option><option value="animation">Animação</option><option value="sketch">Esboço</option></select><button class="btn" id="igo">Gerar</button></div>
        <p class="hint" style="margin:0" id="ihint"></p></div>
      <div class="panel-box"><h2 class="sec">Encontrar B-roll na biblioteca</h2>
        <div class="row"><input type="search" id="bq" placeholder="Descreve o que precisas: pessoas a trabalhar num escritório, pôr do sol na praia…" style="flex:1"><button class="btn" id="bgo">Procurar</button><button class="btn ghost" id="desc" title="A IA visual vê as miniaturas e escreve uma descrição de cada ficheiro, para a pesquisa perceber o conteúdo e não só o nome">Descrever biblioteca</button></div>
        <div class="cards" id="bres"></div></div>
    </div></div>`;
  const [st, voices, vg] = await Promise.all([api('/api/ai/status').catch(() => ({})), api('/api/voices').catch(() => []), api('/api/videogen/status').catch(() => ({ comfy: {}, minimax: {}, workflows: [] }))]);
  if (st.comfy?.reachable && st.comfy.checkpoints?.length) { st.any = true; st.comfyImg = true; }
  // motores de vídeo disponíveis
  const vOpts = [...(vg.comfy.reachable ? vg.workflows.filter(w => w.kind === 'video').map(w => [`comfy:${w.id}`, `ComfyUI · ${w.name}`]) : []), ...(vg.minimax.hasKey ? vg.minimax.models.map(m => [`minimax:${m.id}`, `MiniMax · ${m.label}`]) : [])];
  $('#vp', el).innerHTML = vOpts.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('') || '<option value="">Nenhum motor configurado</option>';
  $('#svp', el).innerHTML += vOpts.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
  $('#vhint', el).innerHTML = !vOpts.length ? `Configura o ComfyUI ou a chave da MiniMax em <a class="link" href="#/settings">Definições → Geração de vídeo</a>.${vg.comfy.reachable ? ' O ComfyUI está ligado, mas falta importar um workflow de vídeo.' : ''}` : 'O MiniMax cobra cada vídeo na tua conta; o ComfyUI é gratuito mas depende da placa gráfica (pode demorar vários minutos).';
  const syncV = () => { const mm = $('#vp', el).value.startsWith('minimax'); $('#vresRow', el).hidden = !mm; $('#vaRow', el).hidden = !mm; const m = vg.minimax.models?.find(x => `minimax:${x.id}` === $('#vp', el).value); if (m) $('#vres', el).innerHTML = m.res.map(r => `<option>${r}</option>`).join(''); };
  $('#vp', el).onchange = syncV; syncV(); $('#vgo', el).disabled = !vOpts.length;
  $('#vgo', el).onclick = async () => {
    const prompt = $('#vt', el).value.trim(); if (!prompt) return toast('Descreve o vídeo.', true);
    const [provider, sub] = $('#vp', el).value.split(':');
    if (provider === 'minimax' && !confirm(`Gerar com ${sub} usa créditos pagos da tua conta MiniMax. Continuar?`)) return;
    const j = await api('/api/videogen', { method: 'POST', body: { provider, model: provider === 'minimax' ? sub : undefined, workflowId: provider === 'comfy' ? sub : undefined, prompt, seconds: Number($('#vd', el).value), ratio: $('#vimg', el).value ? undefined : $('#vr', el).value, resolution: $('#vres', el).value, audio: $('#va', el).checked, imageId: $('#vimg', el).value || undefined } });
    kickJobs(); toast('A gerar o vídeo — vê o progresso em Tarefas');
    try { await waitJob(j.id); await loadAssets(); toast('Vídeo gerado — está na biblioteca'); } catch (e) { toast(e.message, true); }
  };
  // som e vídeo→vídeo
  const cx = vg.comfy.reachable ? vg.workflows.filter(w => w.kind === 'audio' || w.kind === 'v2v') : [];
  $('#cxw', el).innerHTML = cx.map(w => `<option value="${w.id}" data-kind="${w.kind}">${w.kind === 'audio' ? 'Som' : 'Vídeo → vídeo'} · ${esc(w.name)}</option>`).join('') || '<option value="">Nenhum workflow de som ou vídeo → vídeo</option>';
  const syncCx = () => {
    const k = cx.find(w => w.id === $('#cxw', el).value)?.kind;
    $('#cxvRow', el).hidden = k !== 'v2v'; $('#cxi', el).parentElement.hidden = $('#cxo', el).parentElement.hidden = k !== 'v2v'; $('#cxdRow', el).hidden = k !== 'audio';
    $('#cxpl', el).textContent = k === 'v2v' ? 'Indicação (opcional)' : 'Descrição do som';
    $('#cxh', el).innerHTML = !cx.length ? `${vg.comfy.reachable ? 'O ComfyUI está ligado, mas' : 'Liga o ComfyUI e'} importa um workflow de som ou vídeo → vídeo em <a class="link" href="#/settings">Definições</a>. No workflow, usa <code>{{prompt}}</code>, <code>{{video}}</code> e <code>{{seconds}}</code>.` : k === 'v2v' ? 'O resultado entra na biblioteca como um clip novo; o original fica intacto. Usa um troço curto para testar.' : 'O som entra na biblioteca, pronto a pôr na linha de tempo.';
  };
  $('#cxw', el).onchange = syncCx; syncCx(); $('#cxgo', el).disabled = !cx.length;
  $('#cxgo', el).onclick = async () => {
    const w = cx.find(x => x.id === $('#cxw', el).value); if (!w) return;
    const num = v => v === '' ? undefined : Number(v);
    const body = { provider: 'comfy', workflowId: w.id, prompt: $('#cxp', el).value.trim() };
    if (w.kind === 'v2v') Object.assign(body, { videoId: $('#cxv', el).value, videoIn: num($('#cxi', el).value), videoOut: num($('#cxo', el).value) });
    else { if (!body.prompt) return toast('Descreve o som.', true); body.seconds = Number($('#cxd', el).value); }
    try { const j = await api('/api/videogen', { method: 'POST', body }); kickJobs(); toast('A gerar no ComfyUI — vê o progresso em Tarefas'); await waitJob(j.id); await loadAssets(); toast('Pronto — está na biblioteca'); } catch (e) { toast(e.message, true); }
  };
  $('#st', el).innerHTML = [[st.llm, `Guião: ${st.llm || 'sem modelo'}`], [st.embeddings, st.embeddings ? 'Pesquisa semântica ativa' : 'Sem modelo de embeddings'], [st.any, st.comfyImg ? 'Imagem: ComfyUI' : st.ollama?.length ? `Imagem: ${st.ollama[0]}` : st.apple ? 'Imagem: Apple Image Playground' : 'Sem gerador de imagens'], [vOpts.length, vOpts.length ? `Vídeo: ${vOpts.length} motor(es)` : 'Sem motor de vídeo']].map(([ok, l]) => `<span class="pill ${ok ? 'ok' : ''}">${esc(l)}</span>`).join('');
  $('#ihint', el).innerHTML = st.comfyImg ? 'Gerada no ComfyUI com o primeiro checkpoint instalado. Entra na biblioteca.' : st.any ? 'A imagem entra na biblioteca, pronta a usar no editor.' : st.ollamaUnsupported?.length ? `O modelo <code>${esc(st.ollamaUnsupported[0])}</code> está instalado, mas esta versão do Ollama ainda não gera imagens. Atualiza o Ollama (ollama.com/download) e volta a abrir esta página.` : 'Não há gerador de imagens disponível neste Mac. Ativa a <b>Apple Intelligence</b> (Definições do Sistema → Apple Intelligence e Siri) ou instala um modelo de imagem no Ollama, por exemplo <code>ollama pull x/flux2-klein</code>. Até lá, o vídeo a partir de texto usa só a tua biblioteca.';
  $('#igo', el).disabled = !st.any; $('#sg', el).disabled = !st.any; if (!st.any) $('#sg', el).checked = false;
  const pt = voices.find(v => v.lang === 'pt_PT');
  $('#sv', el).innerHTML = voices.map(v => `<option value="${esc(v.name)}" ${v === pt ? 'selected' : ''}>${esc(v.name)} — ${esc(v.lang)}</option>`).join('');
  $('#sgo', el).disabled = !st.llm;
  // motion design
  let moSrc = 'prompt';
  $('#moV', el).innerHTML = '<option value="">Sem narração</option>' + voices.map(v => `<option value="${esc(v.name)}" ${v === pt ? 'selected' : ''}>${esc(v.name)} — ${esc(v.lang)}</option>`).join('');
  loadBrands().then(bs => { $('#moB', el).innerHTML = '<option value="">Nenhuma</option>' + bs.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join(''); }).catch(() => { });
  $('#moSrc', el).onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; moSrc = b.dataset.s; $$('#moSrc button', el).forEach(x => x.classList.toggle('on', x === b)); $$('#moBox [data-src]', el).forEach(x => { x.hidden = !x.dataset.src.split(' ').includes(moSrc); }); };
  if ($('#moFp', el)) $('#moFp', el).onclick = async () => { const d = await window.nulls.pickFolder(); if (d) $('#moF', el).value = d; };
  api('/api/ai/status').then(s => { if (s.comfy?.reachable && s.comfy.checkpoints?.length) $('#moGenRow', el).hidden = false; }).catch(() => { });
    api('/api/scenes').then(c => { if (!c.available) { $('#moGo', el).disabled = true; $('#moState', el).textContent = 'Precisa da app Nulls (as cenas são desenhadas pelo Chromium da app).'; } }).catch(() => { });
  $('#moGo', el).onclick = async () => {
    const body = { aiImages: !!$('#moGen', el)?.checked && !$('#moGenRow', el).hidden, seconds: Number($('#moD', el).value), aspect: $('#moA', el).value, style: $('#moS', el).value || undefined, voice: $('#moV', el).value || undefined, musicId: $('#moM', el).value || undefined, brandId: $('#moB', el).value || undefined };
    if (moSrc === 'prompt') { body.prompt = $('#moP', el).value.trim(); if (!body.prompt) return toast('Escreve o tema do vídeo.', true); }
    else {
      body.prompt = $('#moI', el).value.trim();
      if (moSrc === 'url') { body.url = $('#moU', el).value.trim(); if (!/^https?:\/\//i.test(body.url)) return toast('Escreve o endereço completo, com https://', true); }
      else { body.folder = $('#moF', el).value.trim(); if (!body.folder) return toast('Escolhe a pasta do projeto.', true); }
    }
    let j; try { j = await api('/api/ai/motion', { method: 'POST', body }); } catch (e) { return toast(e.message, true); }
    kickJobs(); $('#moGo', el).disabled = true;
    $('#moState', el).innerHTML = `<span class="spin small"></span> ${moSrc === 'url' ? 'a abrir o site, ' : moSrc === 'folder' ? 'a ler o projeto, ' : ''}a escrever o guião e a desenhar as cenas…`;
    try {
      const done = await waitJob(j.id); await loadAssets();
      toast(`Projeto criado com ${done.result.scenes} cenas${done.result.engine === 'regras' ? ' (guião por regras: não há modelo de linguagem local)' : ''}`);
      location.hash = `#/editor/${done.result.projectId}`;
    } catch (e) { toast(e.message, true); $('#moGo', el).disabled = false; $('#moState', el).textContent = ''; }
  };
  $('#sgo', el).onclick = async () => {
    const prompt = $('#sp', el).value.trim(); if (!prompt) return toast('Escreve o tema do vídeo.', true);
    const svp = $('#svp', el).value;
    if (svp.startsWith('minimax') && !confirm('Cada cena sem material na biblioteca vai gerar um vídeo pago na tua conta MiniMax. Continuar?')) return;
    const j = await api('/api/ai/story', { method: 'POST', body: { prompt, seconds: Number($('#sd', el).value), aspect: $('#sa', el).value, voice: $('#sv', el).value, musicId: $('#sm', el).value || null, generate: $('#sg', el).checked, videoProvider: svp || undefined } });
    kickJobs(); $('#sgo', el).disabled = true; $('#sstate', el).innerHTML = '<span class="spin small"></span> a escrever o guião e a montar…';
    try { const done = await waitJob(j.id); await loadAssets(); toast(`Projeto criado com ${done.result.scenes} cenas`); if (done.result.notes?.length) toast(done.result.notes[0], true); location.hash = `#/editor/${done.result.projectId}`; }
    catch (e) { toast(e.message, true); $('#sgo', el).disabled = false; $('#sstate', el).textContent = ''; }
  };
  $('#igo', el).onclick = async () => {
    const prompt = $('#ip', el).value.trim(); if (!prompt) return;
    const j = await api('/api/ai/image', { method: 'POST', body: { prompt, style: $('#is', el).value } }); kickJobs(); toast('A gerar a imagem…');
    try { await waitJob(j.id); await loadAssets(); toast('Imagem criada — está na biblioteca'); } catch (e) { toast(e.message, true); }
  };
  const search = async () => {
    const q = $('#bq', el).value.trim(); if (!q) return;
    $('#bres', el).innerHTML = '<span class="spin"></span>';
    const res = await api(`/api/ai/broll?q=${encodeURIComponent(q)}`);
    $('#bres', el).innerHTML = res.map(a => `<a class="card" href="#/library" draggable="true" data-asset="${a.id}" style="text-decoration:none"><div class="thumb" style="background-image:url(/api/assets/${a.id}/thumb)">${a.info?.duration ? `<span class="badge">${fmtT(a.info.duration)}</span>` : ''}<span class="badge l">${Math.round(a.score * 100)}%</span></div><div class="body"><span class="name">${esc(a.name)}</span></div></a>`).join('') || '<p class="muted">Nada encontrado.</p>';
  };
  $('#bgo', el).onclick = search; $('#bq', el).onkeydown = e => { if (e.key === 'Enter') search(); };
  $('#bres', el).ondragstart = e => { const c = e.target.closest('[data-asset]'); if (c) e.dataTransfer.setData('text/nulls-asset', c.dataset.asset); };
  $('#desc', el).onclick = async () => { await api('/api/ai/describe', { method: 'POST', body: {} }); kickJobs(); toast('A IA visual está a descrever a biblioteca — vê o progresso em Tarefas'); };
  const off = on('job:finished', j => { if (j.type === 'describe') toast(`${j.result?.described ?? 0} ficheiros descritos`); });
  return () => off();
}
