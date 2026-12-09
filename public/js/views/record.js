// Gravar: ecrã/janela/região + webcam + microfone + áudio do sistema, cada um numa pista separada
import { $, $$, api, esc, fmtT, toast, h, loadAssets, modal } from '../core.js';

let streams = {}, recorders = {}, chunks = {}, state = 'idle', t0 = 0, paused = 0, pauseAt = 0, timerI = null, schedT = null;
let srcId = null, region = null, meterRAF = null, drawCanvas = null, drawing = false;
const opts = { screen: true, cam: false, mic: true, system: false, countdown: 3, camId: '', micId: '', draw: false, input: false, typing: false };
let recStart = 0, pauses = [], inputOn = false, starting = false;
const have = { mic: true, cam: true }; // há algum dispositivo ligado?

export async function mount(el) {
  el.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>Gravar</h1><p>Cada fonte é gravada numa pista separada, para editares livremente depois: ecrã, câmara, microfone e áudio do sistema.</p></div></div>
    <div class="rec-grid">
      <div style="display:grid;gap:12px">
        <div class="rec-stage" id="stage"><video id="pv" muted playsinline autoplay></video><video id="cam" class="cam" muted playsinline autoplay hidden></video><canvas class="draw" id="draw" hidden></canvas>
          <div class="stage-empty" id="hint" style="position:absolute;inset:0;display:grid;place-items:center;color:var(--faint);text-align:center;padding:20px">Escolhe as fontes à direita e carrega em "Pré-visualizar".</div></div>
        <div class="row wrap">
          <button class="btn lg primary" id="recBtn">● Gravar</button>
          <button class="btn lg" id="pauseBtn" disabled>❚❚ Pausa</button>
          <button class="btn lg" id="stopBtn" disabled>■ Parar</button>
          <button class="btn" id="shotBtn" disabled title="Guarda um PNG do ecrã na biblioteca">📷 Captura de ecrã</button>
          <span class="spacer"></span><span class="muted" id="recInfo"></span>
        </div>
        <p class="hint">Atalho: <b>⌘⇧R</b> começa/para a gravação${window.nulls ? ' (funciona mesmo com a app em segundo plano)' : ' com esta janela ativa'}. No macOS, a primeira gravação pede permissão de "Gravação do ecrã" e de câmara/microfone em Definições do Sistema → Privacidade.</p>
      </div>
      <div style="display:grid;gap:12px">
        <div class="panel-box">
          <label class="check" style="margin:0"><input type="checkbox" id="oScreen" ${opts.screen ? 'checked' : ''}> <b>Ecrã ou janela</b></label>
          <div id="srcBox"></div>
          <div class="row"><button class="btn sm" id="regionBtn" disabled>Selecionar região…</button><span class="muted" id="regionInfo" style="font-size:12px"></span></div>
          <label class="check" style="margin:0"><input type="checkbox" id="oSystem" ${opts.system ? 'checked' : ''}> Áudio do sistema (pista própria)</label>
        </div>
        <div class="panel-box">
          <label class="check" style="margin:0"><input type="checkbox" id="oCam" ${opts.cam ? 'checked' : ''}> <b>Câmara</b> <span class="muted">(também placas de captura / VHS)</span></label>
          <select id="camSel"></select>
        </div>
        <div class="panel-box">
          <label class="check" style="margin:0"><input type="checkbox" id="oMic" ${opts.mic ? 'checked' : ''}> <b>Microfone</b></label>
          <select id="micSel"></select><div class="meter"><i id="meter"></i></div>
        </div>
        <div class="panel-box">
          <div class="grid2"><label class="field"><span>Contagem decrescente</span><select id="cd">${[0, 3, 5, 10].map(v => `<option value="${v}" ${v === opts.countdown ? 'selected' : ''}>${v ? v + ' s' : 'Sem contagem'}</option>`).join('')}</select></label>
          <label class="field"><span>Agendar início</span><input type="datetime-local" id="sched"></label></div>
          <label class="check" style="margin:0"><input type="checkbox" id="oDraw"> Desenho em direto sobre a gravação</label>
          <label class="check" style="margin:0" title="${window.nulls?.inputStart ? '' : 'Disponível só na app para Mac'}"><input type="checkbox" id="oInput" ${window.nulls?.inputStart ? '' : 'disabled'}> Destacar cliques e atalhos de teclado</label>
          <label class="check" style="margin:0 0 0 22px" id="typingRow" hidden><input type="checkbox" id="oTyping"> Mostrar também o texto escrito <span class="muted">(evita se escreves palavras-passe)</span></label>
          <div class="row" id="drawTools" hidden><input type="color" id="penC" value="#ff3b30"><button class="btn sm" id="penClear">Limpar desenho</button><span class="muted" style="font-size:12px">desenha sobre a pré-visualização</span></div>
          <button class="btn" id="previewBtn">Pré-visualizar fontes</button>
        </div>
        <div class="panel-box">
          <div class="row"><b>Teleponto</b><span class="spacer"></span><button class="btn sm" id="tpOpen">Abrir teleponto</button></div>
          <textarea id="tpText" rows="5" placeholder="Cola aqui o guião. Abre o teleponto e põe a janela junto à câmara."></textarea>
          <div class="grid2"><label class="field"><span>Velocidade <b id="tpSv"></b></span><input type="range" id="tpSpeed" min="0.2" max="4" step="0.1"></label>
          <label class="field"><span>Tamanho do texto</span><input type="range" id="tpSize" min="20" max="120" step="2"></label></div>
          <label class="check" style="margin:0"><input type="checkbox" id="tpFollow"> Seguir a voz <span class="muted">(só avança enquanto falas)</span></label>
          <label class="check" style="margin:0"><input type="checkbox" id="tpMirror"> Espelhar <span class="muted">(para vidro de teleponto)</span></label>
          <label class="check" style="margin:0"><input type="checkbox" id="tpAuto" checked> Começar e parar com a gravação</label>
          <p class="hint" style="margin:0">${window.nulls?.openPrompter ? 'A janela do teleponto fica sempre por cima e <b>não aparece nas gravações de ecrã</b>. Espaço inicia/pausa; setas mudam a velocidade.' : 'Abre numa janela à parte. No browser a janela pode aparecer na gravação do ecrã; na app para Mac fica escondida das gravações.'}</p>
        </div>
      </div>
    </div></div>`;
  const onDev = () => refreshDevices(el); navigator.mediaDevices.addEventListener('devicechange', onDev);
  bind(el); bindPrompter(el);
  await listDevices(el);
  await listSources(el);
  return async () => { if (state !== 'idle') await stopRec(el, true); stopAll(); clearTimeout(schedT); window.nulls?.onRecToggle?.(null); document.removeEventListener('keydown', key); navigator.mediaDevices.removeEventListener('devicechange', onDev); };
}

const key = e => { if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'r') { e.preventDefault(); $('#recBtn')?.click(); } };
function bind(el) {
  const chk = (id, k) => $(id, el).onchange = e => { opts[k] = e.target.checked; if (k === 'draw') { $('#drawTools', el).hidden = !opts.draw; $('#draw', el).hidden = !opts.draw; } };
  chk('#oInput', 'input'); chk('#oTyping', 'typing');
  $('#oInput', el).addEventListener('change', e => $('#typingRow', el).hidden = !e.target.checked);
  chk('#oScreen', 'screen'); chk('#oCam', 'cam'); chk('#oMic', 'mic'); chk('#oSystem', 'system'); chk('#oDraw', 'draw');
  $('#cd', el).onchange = e => opts.countdown = Number(e.target.value);
  $('#camSel', el).onchange = e => opts.camId = e.target.value;
  $('#micSel', el).onchange = e => { opts.micId = e.target.value; if (streams.mic) startPreview(el); };
  $('#previewBtn', el).onclick = () => startPreview(el);
  $('#recBtn', el).onclick = () => state === 'idle' ? beginRec(el) : stopRec(el);
  $('#pauseBtn', el).onclick = () => togglePause(el);
  $('#stopBtn', el).onclick = () => stopRec(el);
  $('#shotBtn', el).onclick = () => screenshot(el);
  $('#regionBtn', el).onclick = () => pickRegion(el);
  $('#sched', el).onchange = e => {
    clearTimeout(schedT); const at = new Date(e.target.value).getTime(); if (!at) return;
    const ms = at - Date.now(); if (ms < 0) return toast('Essa hora já passou.', true);
    schedT = setTimeout(() => { if (state === 'idle') beginRec(el, true); }, ms);
    toast(`Gravação agendada para ${new Date(at).toLocaleString('pt-PT')} (mantém a app aberta)`);
  };
  document.addEventListener('keydown', key);
  window.nulls?.onRecToggle?.(() => $('#recBtn', el)?.click());
  // desenho
  const cv = $('#draw', el); drawCanvas = cv;
  cv.onpointerdown = e => { drawing = true; const c = cv.getContext('2d'); const r = cv.getBoundingClientRect(); c.strokeStyle = $('#penC', el).value; c.lineWidth = Math.max(3, cv.width / 300); c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo((e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height); };
  cv.onpointermove = e => { if (!drawing) return; const c = cv.getContext('2d'); const r = cv.getBoundingClientRect(); c.lineTo((e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height); c.stroke(); };
  cv.onpointerup = () => drawing = false;
  $('#penClear', el).onclick = () => cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
}

async function listDevices(el) {
  try { await navigator.mediaDevices.getUserMedia({ audio: true }).then(s => s.getTracks().forEach(t => t.stop())); } catch { }
  await refreshDevices(el);
}
// um Mac mini, por exemplo, não traz microfone nem câmara: a opção fica desligada até ligares um
async function refreshDevices(el) {
  const devs = await navigator.mediaDevices.enumerateDevices().catch(() => null); if (!devs || !$('#micSel', el)) return;
  for (const [k, kind, name, none] of [['cam', 'videoinput', 'Câmara', 'Nenhuma câmara ligada'], ['mic', 'audioinput', 'Microfone', 'Nenhum microfone ligado']]) {
    const list = devs.filter(d => d.kind === kind), sl = $(`#${k}Sel`, el), ck = $(k === 'cam' ? '#oCam' : '#oMic', el);
    have[k] = list.length > 0;
    sl.innerHTML = list.map(d => `<option value="${esc(d.deviceId)}">${esc(d.label || name)}</option>`).join('') || `<option value="">${none}</option>`;
    if (!list.some(d => d.deviceId === opts[k + 'Id'])) opts[k + 'Id'] = list[0]?.deviceId || '';
    sl.value = opts[k + 'Id']; sl.disabled = ck.disabled = !have[k]; ck.checked = have[k] && opts[k];
  }
}
// abre câmara ou microfone; se o dispositivo escolhido desapareceu, usa o predefinido
async function openDevice(k) {
  const base = k === 'cam' ? { width: { ideal: 1920 }, height: { ideal: 1080 } } : { echoCancellation: true, noiseSuppression: false }, type = k === 'cam' ? 'video' : 'audio', id = opts[k + 'Id'];
  try { return await navigator.mediaDevices.getUserMedia({ [type]: id ? { ...base, deviceId: { exact: id } } : base }); }
  catch (e) { if (id && ['NotFoundError', 'OverconstrainedError'].includes(e.name)) return navigator.mediaDevices.getUserMedia({ [type]: base }); throw e; }
}
const why = (e, what, pane) => e.name === 'NotFoundError' ? `não encontrei ${what}` : e.name === 'NotAllowedError' ? `sem permissão para ${what} (Definições do Sistema → Privacidade e Segurança → ${pane})` : `${what}: ${e.message}`;
async function listSources(el) {
  const box = $('#srcBox', el);
  if (!window.nulls?.getSources) { box.innerHTML = '<p class="hint" style="margin:0">O browser vai perguntar que ecrã, janela ou separador gravar.</p>'; return; }
  const src = await window.nulls.getSources().catch(() => []);
  srcId = src[0]?.id || null;
  box.innerHTML = `<div class="sources">${src.map((s, i) => `<button data-src="${s.id}" class="${i === 0 ? 'on' : ''}"><img src="${s.thumb}" alt=""><span title="${esc(s.name)}">${esc(s.name)}</span></button>`).join('')}</div>`;
  box.onclick = e => { const b = e.target.closest('[data-src]'); if (!b) return; srcId = b.dataset.src; $$('[data-src]', box).forEach(x => x.classList.toggle('on', x === b)); region = null; $('#regionInfo', el).textContent = ''; };
}

function stopAll() { for (const s of Object.values(streams)) s?.getTracks().forEach(t => t.stop()); streams = {}; cancelAnimationFrame(meterRAF); }
async function startPreview(el) {
  stopAll();
  const bad = []; // cada fonte é independente: se uma falhar, as outras continuam
  if (opts.screen) try {
    if (window.nulls?.setCaptureSource) await window.nulls.setCaptureSource(srcId, opts.system);
    const ds = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: opts.system });
    streams.screen = new MediaStream(ds.getVideoTracks());
    if (opts.system && ds.getAudioTracks().length) streams.system = new MediaStream(ds.getAudioTracks());
    else if (opts.system) toast('O áudio do sistema não está disponível para esta fonte.', true);
    ds.getVideoTracks()[0].onended = () => { if (state !== 'idle') stopRec(el); };
  } catch (e) { bad.push(why(e, 'o ecrã', 'Gravação do ecrã')); }
  if (opts.cam && have.cam) try { streams.cam = await openDevice('cam'); } catch (e) { bad.push(why(e, 'a câmara', 'Câmara')); }
  if (opts.mic && have.mic) try { streams.mic = await openDevice('mic'); } catch (e) { bad.push(why(e, 'o microfone', 'Microfone')); }
  const any = !!(streams.screen || streams.cam || streams.mic);
  if (bad.length) toast(`${any ? 'A continuar sem uma das fontes' : 'Não consegui aceder às fontes'}: ${bad.join('; ')}.`, true);
  const pv = $('#pv', el), cam = $('#cam', el);
  pv.srcObject = streams.screen || streams.cam || null; cam.hidden = !(streams.screen && streams.cam); cam.srcObject = streams.screen && streams.cam ? streams.cam : null;
  $('#hint', el).hidden = !!(streams.screen || streams.cam);
  $('#regionBtn', el).disabled = !streams.screen; $('#shotBtn', el).disabled = !streams.screen;
  if (streams.mic) meter(el, streams.mic);
  pv.onloadedmetadata = () => { if (drawCanvas) { drawCanvas.width = pv.videoWidth; drawCanvas.height = pv.videoHeight; } };
  return any || !bad.length;
}
function meter(el, stream) {
  const ac = new AudioContext(); const an = ac.createAnalyser(); an.fftSize = 512; ac.createMediaStreamSource(stream).connect(an);
  const buf = new Uint8Array(an.fftSize);
  const loop = () => { an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); const mEl = $('#meter', el); if (!mEl) return ac.close(); mEl.style.width = Math.min(100, m / 128 * 140) + '%'; meterRAF = requestAnimationFrame(loop); };
  loop();
}
function pickMime(kind) {
  const c = kind === 'audio' ? ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/webm'] : ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm'];
  return c.find(m => MediaRecorder.isTypeSupported(m)) || '';
}
async function beginRec(el, scheduled) {
  if (starting || state !== 'idle') return; // dois cliques durante a contagem não podem arrancar duas gravações
  starting = true;
  try { await startRec(el, scheduled); } finally { starting = false; }
}
async function startRec(el, scheduled) {
  if (!Object.keys(streams).length) { const ok = await startPreview(el); if (!ok) return; }
  if (!streams.screen && !streams.cam && !streams.mic) return toast('Escolhe pelo menos uma fonte.', true);
  if (opts.countdown && !scheduled) {
    const st = $('#stage', el); const ov = h(`<div class="rec-count">${opts.countdown}</div>`); st.append(ov);
    for (let i = opts.countdown; i > 0; i--) { ov.textContent = i; await new Promise(r => setTimeout(r, 1000)); }
    ov.remove();
  }
  chunks = {}; recorders = {};
  const rec = (name, stream, kind) => {
    const mime = pickMime(kind); const r = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: kind === 'video' ? 16e6 : undefined, audioBitsPerSecond: 192000 });
    chunks[name] = []; r.ondataavailable = e => e.data.size && chunks[name].push(e.data); r.start(1000); recorders[name] = r;
  };
  let screenStream = streams.screen;
  if (opts.draw && streams.screen) { // composição ecrã + desenho num canvas
    const pv = $('#pv', el), cv = document.createElement('canvas'); cv.width = pv.videoWidth || 1920; cv.height = pv.videoHeight || 1080; const c = cv.getContext('2d');
    const loop = () => { if (state === 'idle') return; c.drawImage(pv, 0, 0, cv.width, cv.height); c.drawImage(drawCanvas, 0, 0, cv.width, cv.height); requestAnimationFrame(loop); };
    state = 'rec'; loop(); screenStream = cv.captureStream(30);
  }
  if (screenStream) rec('screen', screenStream, 'video');
  if (streams.cam) rec('cam', streams.cam, 'video');
  if (streams.mic) rec('mic', streams.mic, 'audio');
  if (streams.system) rec('system', streams.system, 'audio');
  inputOn = false;
  if (opts.input && streams.screen && window.nulls?.inputStart) {
    const r = await window.nulls.inputStart();
    if (r.ok) inputOn = true; else toast('Para destacar cliques e teclas, permite o Nulls em Definições do Sistema → Privacidade → Monitorização de entrada e volta a gravar.', true);
  }
  state = 'rec'; t0 = Date.now(); paused = 0; recStart = t0; pauses = [];
  if ($('#tpAuto', el)?.checked) tp.postMessage({ type: 'play' });
  $('#recBtn', el).textContent = '■ Parar e guardar'; $('#pauseBtn', el).disabled = false; $('#stopBtn', el).disabled = false;
  const badge = h('<div class="rec-badge"><i></i><span>0:00</span></div>'); $('#stage', el).append(badge);
  clearInterval(timerI); timerI = setInterval(() => { const t = (state === 'paused' ? pauseAt - t0 - paused : Date.now() - t0 - paused) / 1000; badge.querySelector('span').textContent = fmtT(t); $('#recInfo', el).textContent = state === 'paused' ? 'Em pausa' : 'A gravar…'; }, 250);
}
function togglePause(el) {
  if (state === 'idle') return;
  if ($('#tpAuto', el)?.checked) tp.postMessage({ type: state === 'rec' ? 'pause' : 'play' });
  if (state === 'rec') { Object.values(recorders).forEach(r => r.pause()); state = 'paused'; pauseAt = Date.now(); $('#pauseBtn', el).textContent = '▶︎ Retomar'; }
  else if (state === 'paused') { Object.values(recorders).forEach(r => r.resume()); pauses.push([pauseAt, Date.now()]); paused += Date.now() - pauseAt; state = 'rec'; $('#pauseBtn', el).textContent = '❚❚ Pausa'; }
}
async function stopRec(el, discard) {
  if (state === 'idle') return;
  clearInterval(timerI); state = 'idle';
  if ($('#tpAuto', el)?.checked) tp.postMessage({ type: 'pause' });
  const stops = Object.entries(recorders).map(([n, r]) => new Promise(res => { r.onstop = res; r.stop(); }));
  await Promise.all(stops);
  $('.rec-badge', el)?.remove();
  $('#recBtn', el).textContent = '● Gravar'; $('#pauseBtn', el).disabled = true; $('#stopBtn', el).disabled = true; $('#pauseBtn', el).textContent = '❚❚ Pausa';
  const input = inputOn ? await window.nulls.inputStop(srcId) : null; inputOn = false;
  if (discard) return;
  $('#recInfo', el).textContent = 'A guardar…';
  const stamp = new Date().toLocaleString('pt-PT').replace(/[/:]/g, '-');
  const names = { screen: 'Ecrã', cam: 'Câmara', mic: 'Microfone', system: 'Áudio do sistema' };
  const ids = {};
  for (const [n, list] of Object.entries(chunks)) {
    if (!list.length) continue;
    const blob = new Blob(list, { type: list[0].type });
    const ext = blob.type.includes('mp4') ? (n === 'mic' || n === 'system' ? 'm4a' : 'mp4') : 'webm';
    const file = new File([blob], `${names[n]} ${stamp}.${ext}`, { type: blob.type });
    const a = await uploadRec(file);
    if (a?.id) ids[n] = a.id;
  }
  await loadAssets();
  if (!Object.keys(ids).length) { $('#recInfo', el).textContent = ''; return toast('Nada foi gravado.', true); }
  const p = await api('/api/projects/from-recording', { method: 'POST', body: { screen: ids.screen, webcam: ids.cam, mic: ids.mic, system: ids.system, name: `Gravação ${stamp}` } });
  if (region && ids.screen) { // aplica a região como recorte e ajusta o projeto
    const full = await api(`/api/projects/${p.id}`);
    const c = full.tracks.find(t => t.kind === 'video').clips.find(x => x.assetId === ids.screen);
    if (c) { c.crop = { l: region.x, t: region.y, r: 1 - region.x - region.w, b: 1 - region.y - region.h }; c.fit = 'fit'; full.width = Math.round(full.width * region.w / 2) * 2; full.height = Math.round(full.height * region.h / 2) * 2; await api(`/api/projects/${p.id}`, { method: 'PUT', body: full }); }
  }
  if (input?.events?.length && ids.screen) {
    try { const r = await api(`/api/projects/${p.id}/input-overlay`, { method: 'POST', body: { events: input.events, bounds: input.bounds, recStart, pauses, region, showTyping: opts.typing } }); toast(`${r.clicks} cliques e ${r.keys} teclas destacados`); } catch (e) { toast(e.message, true); }
  }
  $('#recInfo', el).textContent = '';
  stopAll();
  toast('Gravação guardada — a abrir no editor');
  location.hash = `#/editor/${p.id}`;
}
function uploadRec(file) {
  return new Promise(resolve => {
    const x = new XMLHttpRequest(); x.open('POST', '/api/assets');
    x.setRequestHeader('x-filename', encodeURIComponent(file.name)); x.setRequestHeader('x-source', 'recording');
    x.onload = () => { try { resolve(JSON.parse(x.responseText)); } catch { resolve(null); } };
    x.onerror = () => resolve(null); x.send(file);
  });
}
async function screenshot(el) {
  const pv = $('#pv', el); if (!pv.videoWidth) return;
  const c = document.createElement('canvas'); c.width = pv.videoWidth; c.height = pv.videoHeight; c.getContext('2d').drawImage(pv, 0, 0);
  if (opts.draw && drawCanvas) c.getContext('2d').drawImage(drawCanvas, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const a = await uploadRec(new File([blob], `Captura ${new Date().toLocaleString('pt-PT').replace(/[/:]/g, '-')}.png`, { type: 'image/png' }));
  await loadAssets(); toast(a?.id ? 'Captura guardada na biblioteca' : 'Falhou a captura', !a?.id);
}
async function pickRegion(el) {
  const pv = $('#pv', el); if (!pv.videoWidth) return;
  const c = document.createElement('canvas'); c.width = pv.videoWidth; c.height = pv.videoHeight; c.getContext('2d').drawImage(pv, 0, 0);
  const body = h(`<div><p class="muted" style="margin:0 0 8px">Arrasta para escolher a área a gravar. A gravação inclui o ecrã inteiro; a região é aplicada como recorte no projeto (podes alterar depois).</p><div style="position:relative;user-select:none"><img src="${c.toDataURL('image/jpeg', 0.7)}" style="width:100%;display:block;border-radius:6px"><div id="rg" style="position:absolute;border:2px solid var(--accent);background:rgba(245,184,61,.15);display:none"></div></div></div>`);
  const img = body.querySelector('img'), rg = body.querySelector('#rg'); let s = null, cur = null;
  img.parentElement.onpointerdown = e => { const r = img.getBoundingClientRect(); s = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  img.parentElement.onpointermove = e => { if (!s) return; const r = img.getBoundingClientRect(); const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)); cur = { x: Math.min(s.x, x), y: Math.min(s.y, y), w: Math.abs(x - s.x), h: Math.abs(y - s.y) }; Object.assign(rg.style, { display: 'block', left: cur.x * 100 + '%', top: cur.y * 100 + '%', width: cur.w * 100 + '%', height: cur.h * 100 + '%' }); };
  img.parentElement.onpointerup = () => s = null;
  const ok = await modal({ title: 'Região a gravar', width: 820, body, actions: [{ label: 'Ecrã inteiro', value: 'full' }, { label: 'Usar região', primary: true, value: 'ok' }] });
  if (ok === 'ok' && cur && cur.w > 0.05 && cur.h > 0.05) { region = cur; $('#regionInfo', el).textContent = `Região ${Math.round(cur.w * pv.videoWidth)}×${Math.round(cur.h * pv.videoHeight)}`; }
  else if (ok === 'full') { region = null; $('#regionInfo', el).textContent = ''; }
}

// Teleponto: o guião e as definições ficam guardados; a janela recebe as alterações em direto
const tp = new BroadcastChannel('nulls-prompter');
async function bindPrompter(el) {
  const c = await api('/api/prompter').catch(() => ({ text: '', speed: 1, size: 44, mirror: false, follow: false }));
  const T = $('#tpText', el), S = $('#tpSpeed', el), Z = $('#tpSize', el), F = $('#tpFollow', el), M = $('#tpMirror', el);
  T.value = c.text; S.value = c.speed; Z.value = c.size; F.checked = c.follow; M.checked = c.mirror;
  const cur = () => ({ text: T.value, speed: Number(S.value), size: Number(Z.value), follow: F.checked, mirror: M.checked });
  const label = () => $('#tpSv', el).textContent = Number(S.value).toFixed(1).replace('.', ',') + '×'; label();
  let saveT = null;
  const push = () => { label(); tp.postMessage({ type: 'config', cfg: cur() }); clearTimeout(saveT); saveT = setTimeout(() => api('/api/prompter', { method: 'PUT', body: cur() }).catch(() => { }), 600); };
  for (const x of [T, S, Z]) x.oninput = push; for (const x of [F, M]) x.onchange = push;
  tp.onmessage = ({ data: m }) => { if (m.type === 'speed') { S.value = m.speed; label(); } };
  $('#tpOpen', el).onclick = async () => {
    await api('/api/prompter', { method: 'PUT', body: cur() }).catch(() => { });
    if (window.nulls?.openPrompter) await window.nulls.openPrompter();
    else window.open('/prompter.html', 'nulls-prompter', 'popup,width=900,height=360');
  };
}
