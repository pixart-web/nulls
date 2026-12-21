#!/usr/bin/env node
// Nulls — servidor MCP (Model Context Protocol, por stdio). Deixa um agente (Claude Code, Cursor, Codex…)
// usar o Nulls: biblioteca, transcrição, montagem automática, efeitos, legendas, exportação e verificação.
// Ferramentas tipadas: o agente nunca passa comandos do FFmpeg nem caminhos de saída; o Nulls nunca escreve por cima
// dos ficheiros originais e cada exportação é medida depois de escrita.
// Registo no Claude Code:  claude mcp add nulls -- node /caminho/para/Nulls/bin/nulls-mcp.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { connect, client } from './connect.mjs';

const PROTOCOL = '2025-06-18';
let api, DATA, VERSION = '?', BASE = () => '';
let EFFECTS = [];

const text = t => ({ content: [{ type: 'text', text: typeof t === 'string' ? t : JSON.stringify(t, null, 2) }] });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const r1 = v => Math.round(v * 10) / 10;

async function waitJob(id, timeoutS = 1800) {
  const t0 = Date.now();
  for (;;) {
    const j = await api('/api/jobs/' + id);
    if (['done', 'failed', 'cancelled'].includes(j.status)) return j;
    if (Date.now() - t0 > timeoutS * 1000) return { ...j, note: 'ainda a correr; usa job_status' };
    await sleep(800);
  }
}
function outputPath(name) { return name && DATA ? path.join(DATA, 'outputs', name) : null; }
async function measure(file) {
  const { BIN } = await import('../lib/bin.js');
  const r = spawnSync(BIN.ffprobe, ['-v', 'error', '-show_entries', 'format=duration,size:stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels', '-of', 'json', file], { encoding: 'utf8' });
  if (r.status !== 0) return { ok: false, error: r.stderr.trim() };
  const j = JSON.parse(r.stdout), v = j.streams.find(s => s.codec_type === 'video'), a = j.streams.find(s => s.codec_type === 'audio');
  return { ok: true, file, duration: r1(Number(j.format.duration)), sizeMB: r1(Number(j.format.size) / 1e6), video: v && { codec: v.codec_name, width: v.width, height: v.height, fps: v.r_frame_rate }, audio: a && { codec: a.codec_name, rate: Number(a.sample_rate), channels: a.channels } };
}
async function jobResult(j) {
  const file = outputPath(j.output);
  const out = { job: j.id, status: j.status, label: j.label, error: j.error || undefined, output: file || undefined };
  if (j.status === 'done' && file && fs.existsSync(file) && fs.statSync(file).isFile()) out.check = await measure(file);
  return out;
}
const assetLine = a => ({ id: a.id, name: a.name, kind: a.kind, duration: a.info?.duration && r1(a.info.duration), size: a.info?.width ? `${a.info.width}x${a.info.height}` : undefined, transcript: a.hasTranscript, missing: a.missing || undefined });

// ---------- ferramentas ----------
const S = (props, required = []) => ({ type: 'object', properties: props, required, additionalProperties: false });
const str = d => ({ type: 'string', description: d }), num = d => ({ type: 'number', description: d }), bool = d => ({ type: 'boolean', description: d });

// cena (modelo ou HTML próprio) → ficheiro na biblioteca e, se pedido, clip no projeto
async function sceneTool({ template, values, style, html, seconds, transparent, width, height, fps, name, projectId, at = 0 }) {
  const P = projectId ? await api('/api/projects/' + projectId) : null;
  const body = { template, values, style, html, duration: seconds, transparent, name, width: width || P?.width || 1920, height: height || P?.height || 1080, fps: fps || P?.fps || 30, brandId: P?.brandId };
  const j = await waitJob((await api('/api/scenes', { method: 'POST', body })).id);
  if (j.status !== 'done') throw new Error(j.error || j.status);
  const { assetId, duration, alpha } = j.result;
  const out = { assetId, seconds: r1(duration), transparent: alpha };
  if (P) {
    const uid = () => Math.random().toString(36).slice(2, 10);
    const vids = P.tracks.filter(t => t.kind === 'video' && !t.locked && !t.role);
    const free = t => !t.clips.some(c => c.start < at + duration && c.start + (c.out - c.in) / (c.speed || 1) > at);
    let tr = alpha ? vids.slice(1).find(free) : vids.find(free);
    // as pistas de vídeo mais abaixo na lista ficam por cima na imagem
    if (!tr) { tr = { id: uid(), kind: 'video', name: `Vídeo ${P.tracks.filter(t => t.kind === 'video').length + 1}`, clips: [] }; P.tracks.splice(P.tracks.map(t => t.kind).lastIndexOf('video') + 1, 0, tr); }
    tr.clips.push({ id: uid(), assetId, start: at, in: 0, out: duration });
    await api('/api/projects/' + projectId, { method: 'PUT', body: P });
    out.placed = { projectId, track: tr.name, at };
  }
  return out;
}
const TOOLS = [
  { name: 'status', description: 'Estado do Nulls: versão, motores disponíveis (FFmpeg, Whisper), presets de conversão.', inputSchema: S({}),
    run: async () => { const s = await api('/api/status'); return { version: s.version, ffmpeg: s.ffmpeg, whisper: s.whisper, whisperModel: s.whisperModel, presets: s.presets.map(p => p.id) }; } },
  { name: 'list_assets', description: 'Lista a biblioteca (vídeos, áudios, imagens). Filtra pelo nome com «query».', inputSchema: S({ query: str('texto a procurar no nome') }),
    run: async ({ query }) => (await api('/api/assets')).filter(a => !query || a.name.toLowerCase().includes(query.toLowerCase())).slice(0, 200).map(assetLine) },
  { name: 'import_files', description: 'Importa ficheiros ou pastas do Mac para a biblioteca (ligados, sem cópia). Devolve os ids.', inputSchema: S({ paths: { type: 'array', items: { type: 'string' }, description: 'caminhos absolutos' } }, ['paths']),
    run: async ({ paths }) => (await api('/api/assets/import-paths', { method: 'POST', body: { paths: paths.map(p => path.resolve(p)) } })).map(x => x.error ? { path: x.path, error: x.error } : { id: x.id, name: x.name, kind: x.kind, duplicate: x.duplicate || undefined }) },
  { name: 'get_asset', description: 'Detalhes medidos de um ficheiro da biblioteca (duração, resolução, fps, som, transcrição).', inputSchema: S({ id: str('id do ficheiro') }, ['id']),
    run: async ({ id }) => { const a = await api('/api/assets/' + id); return { ...assetLine(a), info: a.info, words: a.transcript?.words?.length || 0, lang: a.transcript?.lang }; } },
  { name: 'transcribe', description: 'Transcreve um ficheiro com o Whisper local (palavra a palavra). Espera pelo fim.', inputSchema: S({ id: str('id do ficheiro'), lang: str('auto, pt, en…') }, ['id']),
    run: async ({ id, lang = 'auto' }) => jobResult(await waitJob((await api(`/api/assets/${id}/transcribe`, { method: 'POST', body: { lang } })).id)) },
  { name: 'get_transcript', description: 'Texto transcrito com tempos (frases). Usa para decidir cortes.', inputSchema: S({ id: str('id do ficheiro'), from: num('segundos'), to: num('segundos') }, ['id']),
    run: async ({ id, from = 0, to = 1e9 }) => { const a = await api('/api/assets/' + id); if (!a.transcript) throw new Error('Sem transcrição: chama transcribe primeiro'); return a.transcript.segments.filter(s => s.e >= from && s.s <= to).map(s => `[${s.s.toFixed(2)}–${s.e.toFixed(2)}] ${s.text}`).join('\n').slice(0, 60000); } },
  { name: 'list_projects', description: 'Lista os projetos do editor.', inputSchema: S({}),
    run: async () => (await api('/api/projects')).map(p => ({ id: p.id, name: p.name, size: `${p.width}x${p.height}`, duration: p.duration && r1(p.duration), status: p.status })) },
  { name: 'create_project', description: 'Cria um projeto com os ficheiros indicados, uns a seguir aos outros (vídeo/imagem na pista de vídeo, áudio na pista de voz).', inputSchema: S({ name: str('nome'), assetIds: { type: 'array', items: { type: 'string' } }, aspect: { type: 'string', enum: ['16:9', '9:16', '1:1', '4:5'] }, fps: num('fotogramas por segundo (30 por omissão)'), imageSeconds: num('duração de cada imagem (4 s)') }, ['assetIds']),
    run: async ({ name = 'Projeto do agente', assetIds, aspect = '16:9', fps = 30, imageSeconds = 4 }) => {
      const [w, h] = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350] }[aspect];
      const P = await api('/api/projects', { method: 'POST', body: { name, width: w, height: h, fps } });
      const v = P.tracks.find(t => t.kind === 'video'), voice = P.tracks.find(t => t.kind === 'audio' && t.role !== 'music');
      let tv = 0, ta = 0;
      for (const aid of assetIds) {
        const a = await api('/api/assets/' + aid);
        const d = a.kind === 'image' ? imageSeconds : a.info?.duration || 0;
        if (!d) continue;
        const c = { id: Math.random().toString(36).slice(2, 10), assetId: aid, in: 0, out: d };
        if (a.kind === 'audio') { voice.clips.push({ ...c, start: ta }); ta += d; } else { v.clips.push({ ...c, start: tv }); tv += d; }
      }
      await api('/api/projects/' + P.id, { method: 'PUT', body: P });
      return { id: P.id, name: P.name, size: `${w}x${h}`, duration: r1(Math.max(tv, ta)), clips: v.clips.length + voice.clips.length };
    } },
  { name: 'get_project', description: 'Resumo de um projeto: pistas, clips com tempos, efeitos, legendas.', inputSchema: S({ id: str('id do projeto') }, ['id']),
    run: async ({ id }) => { const P = await api('/api/projects/' + id); return { id: P.id, name: P.name, size: `${P.width}x${P.height}`, fps: P.fps, captions: P.captions, tracks: P.tracks.map(t => ({ id: t.id, kind: t.kind, name: t.name, clips: t.clips.map(c => ({ id: c.id, start: r1(c.start), ...(c.dur != null ? { dur: r1(c.dur) } : { in: r1(c.in), out: r1(c.out) }), asset: c.assetId, fx: c.fx, text: c.text })) })).filter(t => t.clips.length) }; } },
  { name: 'auto_edit', description: 'Montagem automática pela fala: corta muletas, arranques falhados, tomadas repetidas e pausas, verifica cada corte e põe fades de 30 ms no som. Com apply:false só mostra o plano.', inputSchema: S({ projectId: str('id do projeto'), apply: bool('aplicar (por omissão: só o plano)'), fillers: bool('muletas («hum»)'), softFillers: bool('palavras-muleta soltas («tipo»)'), restarts: bool('arranques falhados'), retakes: bool('tomadas repetidas'), pauses: bool('pausas'), gap: num('pausa mínima em segundos (0,7)'), grade: { type: 'string', enum: ['none', 'warm', 'punch', 'cold'] }, captions: { type: 'string', enum: ['keep', 'quick'], description: 'quick = 2 palavras em maiúsculas' } }, ['projectId']),
    run: async ({ projectId, apply = false, ...options }) => { const r = await api(`/api/projects/${projectId}/autoedit`, { method: 'POST', body: { apply, options } }); return { applied: !!r.applied, cuts: r.ranges.length, removedSeconds: r.removed, durationNow: r1(r.duration), counts: r.counts, issues: r.issues, ranges: r.ranges.slice(0, 80).map(x => ({ s: x.s, e: x.e, why: x.reasons, text: x.text })) }; } },
  { name: 'list_scenes', description: 'Modelos de cena animada (títulos, produto, números, gráficos, listas, oráculo, logótipo, encerramento) e estilos visuais, com os campos de cada um.', inputSchema: S({}),
    run: async () => { const c = await api('/api/scenes'); return { available: c.available, styles: c.styles.map(x => ({ id: x.id, name: x.label })), templates: c.templates.map(t => ({ id: t.id, name: t.label, group: t.group, seconds: t.dur, transparent: !!t.alpha, fields: t.fields.map(f => ({ key: f.k, label: f.label, type: f.type, default: f.def })) })) }; } },
  { name: 'render_scene', description: 'Cria um vídeo a partir de um modelo de cena (list_scenes), com os textos indicados, e importa-o para a biblioteca. Com projectId, põe-no também no projeto em «at» segundos (as cenas transparentes ficam numa pista por cima).', inputSchema: S({ template: str('id do modelo'), values: { type: 'object', description: 'campos do modelo, por chave (ex.: {"title":"…"}); imagens por id de ficheiro da biblioteca' }, style: str('id do estilo (noite, azul, papel, neon, brutal, pastel, metal, marca)'), seconds: num('duração'), transparent: bool('fundo transparente'), width: num('px (1920 por omissão; com projectId usa o do projeto)'), height: num('px'), projectId: str('projeto onde a pôr (opcional)'), at: num('segundos no projeto') }, ['template']),
    run: args => sceneTool(args) },
  { name: 'render_html_scene', description: 'Renderiza HTML/CSS/JS próprio para vídeo, fotograma a fotograma, num Chromium isolado e sem rede. As animações CSS e a Web Animations API seguem o tempo da cena; para código próprio ouve window.addEventListener("nulls:seek", e => …e.detail.t…) ou define window.seek(t). A página tem o tamanho exato do vídeo. Importa o resultado para a biblioteca; com projectId, põe-no no projeto.', inputSchema: S({ html: str('documento ou fragmento HTML'), seconds: num('duração (5 por omissão)'), transparent: bool('fundo transparente (ProRes 4444 com alfa)'), width: num('px'), height: num('px'), fps: num('fotogramas por segundo'), name: str('nome do ficheiro'), projectId: str('projeto onde a pôr (opcional)'), at: num('segundos no projeto') }, ['html']),
    run: args => sceneTool(args) },
  { name: 'make_motion_video', description: 'Cria um vídeo em motion design (cenas animadas, como um vídeo de lançamento) e monta-o num projeto. Fonte: um pedido em texto, um site (url — a app captura o ecrã e lê o texto) ou a pasta de um projeto (README, package.json, capturas). Com storyboard, usa o teu guião em vez de o escrever: {"title","style","scenes":[{"template","seconds","values":{…},"narration"}]} com modelos de list_scenes. Narração com uma voz do macOS (voice, ex.: "Joana"); música da biblioteca (musicId).', inputSchema: S({ prompt: str('tema ou pedido'), url: str('site (https://…)'), folder: str('pasta do projeto (caminho absoluto)'), storyboard: { type: 'object', description: 'guião pronto (opcional)' }, seconds: num('duração aproximada (30)'), aspect: { type: 'string', enum: ['16:9', '9:16', '1:1', '4:5'] }, style: str('estilo (list_scenes)'), voice: str('voz do macOS para a narração (sem voz: sem narração)'), musicId: str('música da biblioteca'), brandId: str('marca'), useAI: bool('escrever o guião com a IA local (true) ou por regras (false)') }),
    run: async args => { const j = await waitJob((await api('/api/ai/motion', { method: 'POST', body: args })).id, 3600); if (j.status !== 'done') throw new Error(j.error || j.status); return j.result; } },
  { name: 'list_effects', description: 'Efeitos visuais disponíveis (ids para add_effect).', inputSchema: S({}),
    run: async () => EFFECTS.map(e => ({ id: e.id, name: e.label, group: e.group, params: e.params.map(p => p.k) })) },
  { name: 'add_effect', description: 'Põe um efeito visual na pista «Efeitos» de um projeto, de «start» durante «dur» segundos (sem dur: até ao fim).', inputSchema: S({ projectId: str('id do projeto'), effect: str('id do efeito (list_effects)'), start: num('segundos'), dur: num('segundos'), amount: num('intensidade 0–1') }, ['projectId', 'effect']),
    run: async ({ projectId, effect, start = 0, dur, amount }) => {
      const { newFxClip, effectDef } = await import('../public/js/shared/effects.js');
      if (!effectDef(effect)) throw new Error(`Efeito desconhecido: ${effect}`);
      const { projectDuration } = await import('../lib/compose.js');
      const P = await api('/api/projects/' + projectId); const D = projectDuration(P);
      const c = newFxClip(effect, start, dur ?? Math.max(0.5, D - start), Math.random().toString(36).slice(2, 10)); if (amount != null) c.amount = Math.max(0, Math.min(1, amount));
      let tr = P.tracks.find(t => t.kind === 'fx' && !t.clips.some(x => x.start < c.start + c.dur && x.start + x.dur > c.start));
      if (!tr) { tr = { id: Math.random().toString(36).slice(2, 10), kind: 'fx', name: 'Efeitos', clips: [] }; const i = P.tracks.findIndex(t => t.kind === 'text'); P.tracks.splice(i < 0 ? P.tracks.length : i, 0, tr); }
      tr.clips.push(c); await api('/api/projects/' + projectId, { method: 'PUT', body: P });
      return { ok: true, effect, start: c.start, dur: r1(c.dur), amount: c.amount };
    } },
  { name: 'set_captions', description: 'Liga ou desliga as legendas animadas de um projeto (a partir da transcrição).', inputSchema: S({ projectId: str('id do projeto'), enabled: bool('ligar'), style: { type: 'string', enum: ['bold', 'clean', 'box', 'karaoke', 'minimal'] }, maxWords: num('palavras por bloco (1–8)') }, ['projectId', 'enabled']),
    run: async ({ projectId, enabled, style, maxWords }) => { const P = await api('/api/projects/' + projectId); P.captions = { ...(P.captions || {}), enabled, ...(style ? { style } : {}), ...(maxWords ? { maxWords: Math.round(maxWords) } : {}) }; await api('/api/projects/' + projectId, { method: 'PUT', body: P }); return P.captions; } },
  { name: 'find_moments', description: 'Encontra os melhores momentos de um vídeo longo para clips curtos (com o Ollama, se existir).', inputSchema: S({ id: str('id do ficheiro'), prompt: str('o que procurar'), count: num('quantos (5)') }, ['id']),
    run: async ({ id, prompt = '', count = 5 }) => { const j = await waitJob((await api(`/api/assets/${id}/autoclip`, { method: 'POST', body: { prompt, count } })).id); if (j.status !== 'done') throw new Error(j.error || j.status); const a = await api('/api/assets/' + id); return a.autoclips.items.map((m, i) => ({ n: i + 1, id: m.id, from: r1(m.s), to: r1(m.e), score: m.score, title: m.title, reason: m.reason })); } },
  { name: 'clip_from_moment', description: 'Cria um projeto a partir de um momento encontrado por find_moments (reenquadrado).', inputSchema: S({ id: str('id do ficheiro'), moment: num('número do momento (1…)'), aspect: { type: 'string', enum: ['9:16', '1:1', '16:9', '4:5'] } }, ['id', 'moment']),
    run: async ({ id, moment, aspect = '9:16' }) => { const a = await api('/api/assets/' + id); const m = a.autoclips?.items[moment - 1]; if (!m) throw new Error('Momento não encontrado: chama find_moments primeiro'); const p = await api(`/api/assets/${id}/autoclip/${m.id}/project`, { method: 'POST', body: { aspect } }); return { projectId: p.id, name: p.name }; } },
  { name: 'analyze_reference', description: 'Analisa um vídeo de referência plano a plano (cortes, durações, ritmo, cor, movimento, texto no ecrã, BPM e cortes na batida). Espera pelo fim.', inputSchema: S({ id: str('id do vídeo') }, ['id']),
    run: async ({ id }) => { const j = await waitJob((await api(`/api/assets/${id}/analyze`, { method: 'POST' })).id); if (j.status !== 'done') throw new Error(j.error || j.status); const an = await api(`/api/assets/${id}/analysis`); return { summary: an.summary && { ...an.summary, music: an.summary.music && { bpm: an.summary.music.bpm, cutsOnBeat: an.summary.music.cutsOnBeat } }, shots: an.shots.map(x => ({ n: x.i + 1, s: x.s, dur: x.dur, kind: x.kind, colors: x.palette?.map(p => p.hex), text: x.text?.map(t => t.text).join(' / ') || undefined, speech: x.speech || undefined })) }; } },
  { name: 'get_video_md', description: 'A análise de um vídeo no formato aberto VIDEO.md (Markdown), para ler ou guardar.', inputSchema: S({ id: str('id do vídeo analisado') }, ['id']),
    run: async ({ id }) => { const r = await fetch(`${BASE()}/api/assets/${id}/analysis/video.md`); if (!r.ok) throw new Error('Ainda não foi analisado: chama analyze_reference'); return r.text(); } },
  { name: 'recreate_from_reference', description: 'Cria um projeto com o ritmo, o texto e o aspeto de uma referência analisada, usando os clips indicados (nada da referência entra).', inputSchema: S({ id: str('id do vídeo analisado'), assetIds: { type: 'array', items: { type: 'string' }, description: 'os teus clips, pela ordem' }, musicId: str('id da música (opcional)'), text: bool('texto nos mesmos planos (sim)'), look: bool('mesmo aspeto (sim)') }, ['id', 'assetIds']),
    run: async ({ id, ...b }) => api(`/api/assets/${id}/analysis/recreate`, { method: 'POST', body: b }) },
  { name: 'export_project', description: 'Exporta um projeto e mede o ficheiro escrito (duração, resolução, som). Espera pelo fim.', inputSchema: S({ projectId: str('id do projeto'), codec: { type: 'string', enum: ['h264', 'hevc', 'prores'] } }, ['projectId']),
    run: async ({ projectId, codec = 'h264' }) => jobResult(await waitJob((await api(`/api/projects/${projectId}/export`, { method: 'POST', body: { preset: { codec } } })).id)) },
  { name: 'convert', description: 'Converte ficheiros da biblioteca com um preset (ver status → presets), por exemplo mp3, mp4-1080.', inputSchema: S({ assetIds: { type: 'array', items: { type: 'string' } }, preset: str('id do preset') }, ['assetIds', 'preset']),
    run: async ({ assetIds, preset }) => { const { jobs } = await api('/api/convert', { method: 'POST', body: { assetIds, preset } }); const out = []; for (const j of jobs) out.push(await jobResult(await waitJob(j.id))); return out; } },
  { name: 'job_status', description: 'Estado de uma tarefa (exportação, conversão, transcrição).', inputSchema: S({ jobId: str('id da tarefa') }, ['jobId']),
    run: async ({ jobId }) => jobResult(await api('/api/jobs/' + jobId)) },
  { name: 'verify_file', description: 'Mede um ficheiro de vídeo/áudio já escrito (duração, codecs, resolução).', inputSchema: S({ path: str('caminho absoluto') }, ['path']),
    run: async ({ path: p }) => measure(path.resolve(p)) },
];

// ---------- protocolo ----------
function reply(id, result) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n'); }
function fail(id, code, message) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n'); }

async function onMessage(m) {
  if (m.method === 'initialize') return reply(m.id, { protocolVersion: m.params?.protocolVersion || PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'nulls', title: 'Nulls - Video Editor', version: VERSION }, instructions: 'Editor de vídeo local. Fluxo típico: import_files → transcribe → create_project → auto_edit (apply:false para ver, depois apply:true) → add_effect / set_captions → export_project. Tudo corre neste Mac.' });
  if (m.method === 'ping') return reply(m.id, {});
  if (m.method === 'tools/list') return reply(m.id, { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
  if (m.method === 'tools/call') {
    const t = TOOLS.find(x => x.name === m.params?.name);
    if (!t) return fail(m.id, -32602, `Ferramenta desconhecida: ${m.params?.name}`);
    try { return reply(m.id, text(await t.run(m.params.arguments || {}))); }
    catch (e) { return reply(m.id, { ...text(`Erro: ${e.message}`), isError: true }); }
  }
  if (m.id !== undefined && !String(m.method || '').startsWith('notifications/')) fail(m.id, -32601, `Método não suportado: ${m.method}`);
}

const conn = await connect({ quiet: true });
api = client(conn.base); DATA = conn.data; BASE = () => conn.base;
try { VERSION = (await api('/api/status')).version; } catch { }
({ EFFECTS } = await import('../public/js/shared/effects.js'));
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buf += chunk; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let m; try { m = JSON.parse(line); } catch { fail(null, -32700, 'JSON inválido'); continue; }
    onMessage(m).catch(e => m.id !== undefined && fail(m.id, -32603, e.message));
  }
});
process.stdin.on('end', () => process.exit(0));
