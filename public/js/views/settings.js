// Definições: pastas vigiadas, IA local, webhooks, API/CLI, auditoria, estado do sistema
import { $, api, esc, toast, store, modal, confirmDlg, h } from '../core.js';

export async function mount(el) {
  const [s, st, llm, aud] = await Promise.all([api('/api/settings'), api('/api/status'), api('/api/llm').catch(() => ({})), api('/api/audit')]);
  const models = await api('/api/llm/models').catch(() => []);
  el.innerHTML = `<div class="page" style="max-width:900px">
    <div class="page-head"><div><h1>Definições</h1><p>Tudo corre neste Mac: nada é enviado para serviços externos, exceto os webhooks que configurares.</p></div></div>
    <div style="display:grid;gap:16px">
      <div class="panel-box"><h2 class="sec">Estado do sistema</h2><dl class="kv">
        <dt>Versão</dt><dd>${esc(st.version)}</dd>
        <dt>Motor multimédia</dt><dd>FFmpeg ${st.ffmpeg === 'embutido' ? '<span class="pill ok">embutido na app</span>' : '<span class="pill">do sistema</span>'}</dd>
        <dt>Transcrição</dt><dd>${st.whisper ? `<span class="pill ok">whisper.cpp · ${esc(st.whisperModel)}</span>` : '<span class="pill bad">modelo em falta</span>'}</dd>
        <dt>Visão (rostos, texto, fundo)</dt><dd>${st.helper ? '<span class="pill ok">nulls-helper (Apple Vision + CoreText)</span>' : '<span class="pill bad">em falta</span>'}</dd>
        <dt>IA de linguagem</dt><dd>${llm.model ? `<span class="pill ok">Ollama · ${esc(llm.model)}</span>` : '<span class="pill">Ollama não está ativo — o recorte usa só a análise de sinais e a tradução fica indisponível</span>'}</dd>
        <dt>Dados</dt><dd>${esc(st.dataDir)}</dd></dl></div>
      <div class="panel-box"><h2 class="sec">Pastas vigiadas</h2><p class="hint" style="margin:0">Ficheiros novos nestas pastas entram sozinhos na biblioteca (ligados, sem cópia), a cada 15 segundos.</p>
        <div id="watch" style="display:grid;gap:6px">${(s.watch || []).map((w, i) => `<div class="row"><code style="flex:1">${esc(w)}</code><button class="btn sm" data-rm="${i}">Remover</button></div>`).join('') || '<span class="muted">Nenhuma.</span>'}</div>
        <div class="row"><input type="text" id="newWatch" placeholder="/Users/…/Vídeos/Entrada"><button class="btn" id="pickW">${window.nulls?.pickFolder ? 'Escolher…' : 'Adicionar'}</button></div></div>
      <div class="panel-box"><h2 class="sec">IA de linguagem local</h2>
        <label class="field"><span>Modelo para recorte, títulos e tradução</span><select id="llm"><option value="">Automático (o melhor disponível)</option>${models.map(m => `<option ${s.llmModel === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
        <p class="hint" style="margin:0">Usa modelos do Ollama instalados neste Mac. Nenhum texto sai do computador.</p></div>
      <div class="panel-box" id="vgen"></div>
      <div class="panel-box"><h2 class="sec">Automação</h2>
        <label class="field"><span>Webhook (chamado quando uma tarefa termina ou falha)</span><input type="url" id="hook" value="${esc(s.webhook || '')}" placeholder="https://…"></label>
        <p class="hint" style="margin:0">Recebe um POST JSON com <code>event</code> e <code>job</code>. Útil para integrar com um CMS ou automações próprias.</p>
        <details><summary class="muted" style="cursor:pointer">API e linha de comandos</summary><div style="margin-top:8px;display:grid;gap:6px;font-size:12.5px">
          <span>A app expõe uma API HTTP local em <code>${location.origin}/api</code> (só neste computador).</span>
          <span>Linha de comandos (na pasta do projeto): <code>node bin/nulls.mjs help</code> — importar, transcrever, encontrar momentos, melhorar, converter e exportar.</span>
        </div></details></div>
      <div class="panel-box" id="team"></div>
      <div class="panel-box"><h2 class="sec">Registo de atividade</h2><div style="max-height:300px;overflow:auto"><table class="list"><tbody>${aud.map(a => `<tr><td class="muted" style="white-space:nowrap">${new Date(a.t).toLocaleString('pt-PT')}</td><td>${esc(a.user || 'Dono')}</td><td>${esc(a.action)}</td><td>${esc(a.detail || '')}</td></tr>`).join('') || '<tr><td class="muted">Vazio.</td></tr>'}</tbody></table></div></div>
    </div></div>`;
  const save = async patch => { await api('/api/settings', { method: 'PUT', body: patch }); toast('Guardado'); };
  $('#llm', el).onchange = e => save({ llmModel: e.target.value });
  $('#hook', el).onchange = e => save({ webhook: e.target.value.trim() });
  $('#pickW', el).onclick = async () => { let p = $('#newWatch', el).value.trim(); if (!p && window.nulls?.pickFolder) p = await window.nulls.pickFolder(); if (!p) return; await save({ watch: [...(s.watch || []), p] }); mount(el); };
  $('#watch', el).onclick = async e => { const b = e.target.closest('[data-rm]'); if (!b) return; const w = [...s.watch]; w.splice(Number(b.dataset.rm), 1); await save({ watch: w }); mount(el); };
  renderTeam($('#team', el)); renderVideoGen($('#vgen', el));
  void store;
}

const ROLE_L = { admin: 'Administrador', editor: 'Editor', reviewer: 'Revisor', viewer: 'Visualizador' };
async function renderTeam(box) {
  const [lan, users, ws] = await Promise.all([api('/api/lan'), api('/api/users'), api('/api/workspaces')]);
  box.innerHTML = `<h2 class="sec">Equipa</h2>
    <label class="check" style="margin:0"><input type="checkbox" id="lanOn" ${lan.enabled ? 'checked' : ''}> Permitir acesso de colegas na rede local</label>
    <div class="row"><label class="field" style="max-width:140px"><span>Porta</span><input type="number" id="lanPort" value="${lan.port}"></label>
      <div style="font-size:12.5px">${lan.running ? `A aceitar ligações em ${lan.urls.map(u => `<code>${esc(u)}</code>`).join(' ')}` : '<span class="muted">Desligado — só este Mac tem acesso.</span>'}</div></div>
    <p class="hint" style="margin:0">Quem entra pela rede precisa de conta e só vê os projetos dos espaços a que pertence. Neste Mac continuas com acesso total. Funciona enquanto a app estiver aberta.</p>
    <h3 class="sec" style="margin-top:8px">Contas</h3>
    <table class="list"><thead><tr><th>Nome</th><th>Email</th><th>Papel</th><th></th></tr></thead><tbody>${users.map(u => `<tr><td>${esc(u.name)}${u.disabled ? ' <span class="pill bad">desativada</span>' : ''}</td><td>${esc(u.email)}</td><td><select data-role="${u.id}">${Object.entries(ROLE_L).map(([k, l]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
      <td style="white-space:nowrap"><button class="btn sm" data-pw="${u.id}">Palavra-passe</button> <button class="btn sm" data-dis="${u.id}" data-v="${u.disabled ? 0 : 1}">${u.disabled ? 'Ativar' : 'Desativar'}</button> <button class="btn sm danger" data-del="${u.id}">Apagar</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">Sem contas.</td></tr>'}</tbody></table>
    <div class="grid3"><input type="text" id="uName" placeholder="Nome"><input type="text" id="uEmail" placeholder="Email"><input type="text" id="uPw" placeholder="Palavra-passe (mín. 8)"></div>
    <div class="row"><select id="uRole" style="max-width:200px">${Object.entries(ROLE_L).map(([k, l]) => `<option value="${k}" ${k === 'editor' ? 'selected' : ''}>${l}</option>`).join('')}</select><button class="btn" id="uAdd">Criar conta</button></div>
    <p class="hint" style="margin:0"><b>Administrador</b>: tudo, incluindo contas. <b>Editor</b>: edita e exporta os projetos dos seus espaços. <b>Revisor</b>: vê, comenta e aprova. <b>Visualizador</b>: só vê.</p>
    <h3 class="sec" style="margin-top:8px">Espaços de trabalho e subequipas</h3>
    <div style="display:grid;gap:6px">${ws.map(w => `<div class="row"><b style="flex:1">${w.parentId ? `<span class="muted">${esc(ws.find(x => x.id === w.parentId)?.name || '')} › </span>` : ''}${esc(w.name)}</b><span class="muted" style="font-size:12px">${w.members.length} membro(s)</span><button class="btn sm" data-wsedit="${w.id}">Membros</button><button class="btn sm danger" data-wsdel="${w.id}">Apagar</button></div>`).join('') || '<span class="muted">Sem espaços.</span>'}</div>
    <div class="row"><input type="text" id="wsName" placeholder="Nome do espaço (ex.: Cliente X)"><select id="wsParent" style="max-width:220px"><option value="">Sem espaço-pai</option>${ws.map(w => `<option value="${w.id}">Subequipa de ${esc(w.name)}</option>`).join('')}</select><button class="btn" id="wsAdd">Criar espaço</button></div>`;
  const re = () => renderTeam(box);
  const saveLan = async () => { await api('/api/lan', { method: 'PUT', body: { enabled: $('#lanOn', box).checked, port: Number($('#lanPort', box).value) } }); toast($('#lanOn', box).checked ? 'Acesso pela rede ligado' : 'Acesso pela rede desligado'); re(); };
  $('#lanOn', box).onchange = async e => { if (e.target.checked && !users.length) { toast('Cria primeiro pelo menos uma conta.', true); e.target.checked = false; return; } saveLan(); };
  $('#lanPort', box).onchange = saveLan;
  $('#uAdd', box).onclick = async () => { try { await api('/api/users', { method: 'POST', body: { name: $('#uName', box).value, email: $('#uEmail', box).value.trim(), password: $('#uPw', box).value, role: $('#uRole', box).value } }); toast('Conta criada'); re(); } catch (e) { toast(e.message, true); } };
  $('#wsAdd', box).onclick = async () => { if (!$('#wsName', box).value.trim()) return; await api('/api/workspaces', { method: 'POST', body: { name: $('#wsName', box).value.trim(), parentId: $('#wsParent', box).value || null } }); re(); };
  box.onchange = async e => { const r = e.target.dataset.role; if (r) { await api(`/api/users/${r}`, { method: 'PUT', body: { role: e.target.value } }); toast('Papel alterado'); } };
  box.onclick = async e => {
    const t = e.target;
    if (t.dataset.pw) { const pw = await modal({ title: 'Nova palavra-passe', body: '<input type="text" id="np" placeholder="mínimo 8 caracteres">', actions: [{ label: 'Cancelar', value: null }, { label: 'Guardar', primary: true, onClick: m => m.querySelector('#np').value }] }); if (pw) { try { await api(`/api/users/${t.dataset.pw}`, { method: 'PUT', body: { password: pw } }); toast('Palavra-passe alterada (sessões terminadas)'); } catch (er) { toast(er.message, true); } } }
    if (t.dataset.dis) { await api(`/api/users/${t.dataset.dis}`, { method: 'PUT', body: { disabled: t.dataset.v === '1' } }); re(); }
    if (t.dataset.del && await confirmDlg('Apagar conta?', 'A pessoa perde o acesso imediatamente.', 'Apagar', true)) { await api(`/api/users/${t.dataset.del}`, { method: 'DELETE' }); re(); }
    if (t.dataset.wsdel && await confirmDlg('Apagar espaço?', 'Os projetos do espaço ficam só visíveis para o dono e administradores.', 'Apagar', true)) { await api(`/api/workspaces/${t.dataset.wsdel}`, { method: 'DELETE' }); re(); }
    if (t.dataset.wsedit) {
      const w = ws.find(x => x.id === t.dataset.wsedit);
      const body = h(`<div style="display:grid;gap:6px">${users.map(u => { const m = w.members.find(x => x.userId === u.id); return `<div class="row"><span style="flex:1">${esc(u.name)} <span class="muted">${esc(u.email)}</span></span><select data-mu="${u.id}"><option value="">Sem acesso</option>${Object.entries(ROLE_L).map(([k, l]) => `<option value="${k}" ${m?.role === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`; }).join('') || '<span class="muted">Cria contas primeiro.</span>'}<p class="hint">O papel no espaço nunca ultrapassa o papel global da conta. As subequipas herdam os membros do espaço-pai.</p></div>`);
      const members = await modal({ title: `Membros · ${w.name}`, width: 520, body, actions: [{ label: 'Cancelar', value: null }, { label: 'Guardar', primary: true, onClick: m => [...m.querySelectorAll('[data-mu]')].filter(x => x.value).map(x => ({ userId: x.dataset.mu, role: x.value })) }] });
      if (members) { await api(`/api/workspaces/${w.id}`, { method: 'PUT', body: { members } }); toast('Membros guardados'); re(); }
    }
  };
}

async function renderVideoGen(box) {
  const vg = await api('/api/videogen/status');
  box.innerHTML = `<h2 class="sec">Geração de vídeo</h2>
    <h3 class="sec" style="margin-top:4px">ComfyUI</h3>
    <div class="row"><input type="url" id="cu" value="${esc(vg.comfy.url)}" placeholder="http://127.0.0.1:8188"><button class="btn" id="cuSave">Ligar</button></div>
    <div style="font-size:12.5px">${vg.comfy.reachable ? `<span class="pill ok">Ligado</span> ${esc(vg.comfy.version ? 'ComfyUI ' + vg.comfy.version : '')} ${esc(vg.comfy.device || '')} · ${vg.comfy.checkpoints.length} checkpoint(s)` : '<span class="pill">Sem ligação</span> <span class="muted">Abre o ComfyUI (neste Mac ou num PC da rede com <code>--listen</code>) e carrega em Ligar.</span>'}</div>
    <div style="display:grid;gap:6px">${vg.workflows.map(w => `<div class="row" style="font-size:12.5px"><span class="pill">${w.kind === 'video' ? 'Vídeo' : 'Imagem'}</span><b style="flex:1">${esc(w.name)}</b><span class="muted">${w.placeholders.length ? w.placeholders.join(' ') : w.autoPrompt ? 'texto automático' : ''}</span>${w.id === 'default-image' ? '' : `<button class="btn sm danger" data-wfdel="${w.id}">Remover</button>`}</div>`).join('')}</div>
    <details><summary class="muted" style="cursor:pointer">Importar um workflow do ComfyUI</summary><div style="display:grid;gap:8px;margin-top:8px">
      <p class="hint" style="margin:0">No ComfyUI, monta o workflow (por exemplo Wan, LTX-Video ou Hunyuan para vídeo) e usa <b>Workflow → Export (API)</b>. Nos campos que o Nulls deve preencher escreve <code>{{prompt}}</code>, <code>{{negative}}</code>, <code>{{width}}</code>, <code>{{height}}</code>, <code>{{frames}}</code>, <code>{{fps}}</code>, <code>{{seed}}</code> ou <code>{{image}}</code> (imagem de partida). Sem marcadores, o texto vai para o primeiro nó CLIPTextEncode.</p>
      <div class="grid2"><input type="text" id="wfName" placeholder="Nome (ex.: Wan 2.2 texto→vídeo)"><select id="wfKind"><option value="video">Workflow de vídeo</option><option value="image">Workflow de imagem</option></select></div>
      <textarea id="wfJson" rows="5" placeholder="Cola aqui o JSON exportado (API format)…"></textarea>
      <div class="row"><input type="file" id="wfFile" accept=".json,application/json"><span class="spacer"></span><button class="btn" id="wfAdd">Importar</button></div></div></details>
    <h3 class="sec" style="margin-top:8px">MiniMax H3 (Hailuo 03)</h3>
    <p class="hint" style="margin:0">Serviço pago na nuvem: cada vídeo é cobrado na tua conta MiniMax (plano pay-as-you-go). O texto, as imagens de partida e o resultado passam pelos servidores da MiniMax. A chave fica no Porta-chaves do macOS.</p>
    <div class="row">${vg.minimax.hasKey ? '<span class="pill ok">Chave guardada</span><span class="spacer"></span><button class="btn sm danger" id="mmDel">Remover chave</button>' : '<input type="password" id="mmKey" placeholder="Chave da API (platform.minimax.io → API Keys)" autocomplete="off" style="flex:1;background:var(--bg-3);border:1px solid var(--line-2);border-radius:8px;padding:7px 10px"><button class="btn" id="mmSave">Guardar</button>'}</div>`;
  const re = () => renderVideoGen(box);
  box.querySelector('#cuSave').onclick = async () => { await api('/api/settings', { method: 'PUT', body: { comfyUrl: box.querySelector('#cu').value.trim() } }); re(); };
  box.querySelector('#wfFile').onchange = async e => { const f = e.target.files[0]; if (f) { box.querySelector('#wfJson').value = await f.text(); if (!box.querySelector('#wfName').value) box.querySelector('#wfName').value = f.name.replace(/\.json$/i, ''); } };
  box.querySelector('#wfAdd').onclick = async () => { try { const json = JSON.parse(box.querySelector('#wfJson').value); const r = await api('/api/videogen/workflows', { method: 'POST', body: { name: box.querySelector('#wfName').value || 'Workflow', kind: box.querySelector('#wfKind').value, json } }); toast(`Workflow importado${r.placeholders.length ? ': ' + r.placeholders.join(' ') : ''}`); re(); } catch (e) { toast(e instanceof SyntaxError ? 'O texto não é JSON válido.' : e.message, true); } };
  box.querySelector('#mmSave')?.addEventListener('click', async () => { try { await api('/api/videogen/minimax-key', { method: 'PUT', body: { key: box.querySelector('#mmKey').value } }); toast('Chave guardada no Porta-chaves'); re(); } catch (e) { toast(e.message, true); } });
  box.querySelector('#mmDel')?.addEventListener('click', async () => { if (await confirmDlg('Remover a chave da MiniMax?', 'Deixas de poder gerar vídeos com a MiniMax até guardares outra.', 'Remover', true)) { await api('/api/videogen/minimax-key', { method: 'PUT', body: { key: '' } }); re(); } });
  box.onclick = async e => { const d = e.target.dataset.wfdel; if (d) { await api(`/api/videogen/workflows/${d}`, { method: 'DELETE' }); re(); } };
}
