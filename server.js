// Nulls - Video Editor — servidor local (Node, sem dependências npm)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BIN } from './lib/bin.js';
import { probe, analyze, buildVideoFilter, buildAudioFilter, encodeArgs, outputSize, CODECS, run } from './lib/pipeline.js';
import { ffmpeg, thumbnail, filmstrip, waveform, kindOf } from './lib/ff.js';
import { buildComposition, projectDuration, timelineWords, clipEnd } from './lib/compose.js';
import { transcribe, modelPath, subtitleCues, toSRT, toVTT, parseSRT, findFillers, findSilences, findRetakes } from './lib/transcribe.js';
import { findMoments, ollamaModel, askLLM } from './lib/autoclip.js';
import { ruleIntents, validateActions, catalogText } from './public/js/shared/assistant.js';
import { trackAsset } from './lib/reframe.js';
import { convertOne, joinFiles, presetList, PRESETS, cannotConvert, saveCopy } from './lib/convert.js';
import { toXmeml } from './lib/xml.js';
import { CAPTION_STYLES } from './lib/text.js';
import { diarize } from './lib/speakers.js';
import os from 'node:os';
import { getMinimaxKey, setMinimaxKey, MINIMAX_MODELS, minimaxGenerate, comfyStatus, comfyGenerate, analyseWorkflow, defaultImageWorkflow, nearestRatio } from './lib/videogen.js';
import { generatorStatus, generateImage, describeImage, embed, cosine, assetText, writeScript } from './lib/generate.js';
import { hasDvdauthor, driveStatus, makeDVD, makeAudioCD, makeDataDisc, burn, scanVolumes, dvdTitles, ripDVDTitle, blurayMain } from './lib/disc.js';
import { syncOffset, detectBeats } from './lib/dsp.js';
import { rebuildProgram } from './public/js/shared/multicam.js';
import { createBackup, listBackups, restoreBackup, dailyBackup, loadState, writeAtomic } from './lib/backup.js';
import { SFX, ensureSfx } from './lib/sfx.js';
import { hasVoiceModel } from './lib/pipeline.js';
import { HDR_TAGS } from './lib/hdr.js';
import { SCENES, SCENE_STYLES, SCENE_GROUPS, buildSceneHtml, wrapCustomHtml, sceneDef } from './public/js/shared/scenes.js';
import { renderScene, canRenderScenes, captureUrl } from './lib/scene-render.js';
import { factsFromHtml, factsFromFolder, planStoryboard, validateStoryboard } from './lib/motion.js';

import { analyzeVideo, toVideoMd, recreateTracks } from './lib/analyze.js';
import { planAutoEdit, applyCuts, projectWords, GRADES } from './public/js/shared/autoedit.js';
import { newFxClip } from './public/js/shared/effects.js';
import { OWNER, ROLES, hashPassword, checkPassword, token, publicUser, parseCookies, workspaceRole, projectRole, atLeast, routeNeed } from './lib/team.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const PORT = process.env.PORT != null ? Number(process.env.PORT) : 4420;
// Na app desktop os dados vão para ~/Library/Application Support/Nulls - Video Editor (o .app é só de leitura)
const DATA = process.env.NULLS_DATA || path.join(ROOT, 'data');
const DIRS = Object.fromEntries(['media', 'outputs', 'previews', 'cache', 'projects', 'tmp'].map(d => [d, path.join(DATA, d)]));
for (const d of Object.values(DIRS)) fs.mkdirSync(d, { recursive: true });
const STATE = path.join(DATA, 'state.json');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.json': 'application/json', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.aac': 'audio/aac', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.aiff': 'audio/aiff', '.srt': 'text/plain; charset=utf-8', '.vtt': 'text/vtt', '.xml': 'application/xml', '.woff2': 'font/woff2' };

// ---------- estado ----------
let state = { assets: {}, projects: {}, jobs: {}, brands: {}, settings: {}, audit: [], users: {}, workspaces: {}, shares: {}, sessions: {} };
const loaded = loadState(DATA);
if (loaded.state) state = { ...state, ...loaded.state };
if (loaded.recoveredFrom) console.warn(`state.json estava corrompido — recuperado da cópia ${loaded.recoveredFrom}`);
const startupNotice = loaded.recoveredFrom ? { kind: 'recovered', from: loaded.recoveredFrom } : loaded.corrupted ? { kind: 'corrupted', file: loaded.corrupted } : null;
if (state.clips) { // migração da v0.2 (clips → assets)
  for (const c of Object.values(state.clips)) state.assets[c.id] = { ...c, kind: 'video', enhance: c.analysis, analysis: undefined, status: 'ready' };
  delete state.clips;
  for (const j of Object.values(state.jobs)) if (!j.type) { j.type = 'enhance'; j.assetId = j.clipId; j.label = `Melhorar · ${j.clipName}`; }
}
state.settings = { watch: [], webhook: '', llmModel: '', autosave: true, lan: { enabled: false, port: 4421 }, ...state.settings };
for (const k of ['users', 'workspaces', 'shares', 'sessions', 'comfyWorkflows']) state[k] ||= {};
state.settings.comfyUrl ||= 'http://127.0.0.1:8188';
for (const [t, se] of Object.entries(state.sessions)) if (se.exp < Date.now()) delete state.sessions[t];
for (const j of Object.values(state.jobs)) if (j.status === 'running' || j.status === 'queued') { j.status = 'failed'; j.error = 'Interrompido (app reiniciada)'; }
{ const sd = path.join(DIRS.cache, 'snapshots'); if (fs.existsSync(sd)) for (const f of fs.readdirSync(sd)) fs.rmSync(path.join(sd, f), { force: true }); } // cópias de exportações que não chegaram a correr
let saveT;
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => writeAtomic(STATE, JSON.stringify(state)), 250); };
const id = () => crypto.randomBytes(6).toString('hex');
const okId = s => /^[a-f0-9]{12}$/.test(s);
let currentUser = null; // utilizador do pedido em curso (só para o registo)
const audit = (action, detail) => { state.audit.unshift({ t: Date.now(), action, detail, user: currentUser?.name || 'Dono' }); state.audit.length = Math.min(state.audit.length, 500); save(); };
const cacheDir = aid => { const d = path.join(DIRS.cache, aid); fs.mkdirSync(d, { recursive: true }); return d; };
const getAsset = aid => state.assets[aid];

// ---------- fila de tarefas ----------
const runners = {};
const queue = []; const active = new Map(); const MAX_ACTIVE = 1;
function addJob(type, label, refs = {}, params = {}) {
  const job = { id: id(), type, label, ...refs, params, status: 'queued', progress: 0, createdAt: Date.now() };
  state.jobs[job.id] = job; save(); queue.push(job.id); pump();
  return job;
}
async function pump() {
  while (active.size < MAX_ACTIVE && queue.length) {
    const jid = queue.shift(); const job = state.jobs[jid];
    if (!job || job.status !== 'queued') continue;
    const ctl = new AbortController(); active.set(jid, ctl);
    job.status = 'running'; job.startedAt = Date.now(); save();
    (async () => {
      try {
        job.result = await runners[job.type](job, { signal: ctl.signal, progress: p => { job.progress = Math.max(0, Math.min(0.999, p)); } });
        job.status = 'done'; job.progress = 1;
      } catch (e) {
        job.status = ctl.signal.aborted || e.cancelled ? 'cancelled' : 'failed';
        if (job.status === 'failed') { job.error = String(e.message || e).slice(0, 600); console.error(`[${job.type}]`, e); }
      }
      job.finishedAt = Date.now(); job.elapsed = (job.finishedAt - job.startedAt) / 1000; dropSnapshot(job); save();
      active.delete(jid);
      notifyWebhook(job);
      pump();
    })();
  }
}
function notifyWebhook(job) {
  const url = state.settings.webhook; if (!url || !/^https?:\/\//.test(url)) return;
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event: `job.${job.status}`, job: { id: job.id, type: job.type, label: job.label, status: job.status, error: job.error, result: job.result } }), signal: AbortSignal.timeout(8000) }).catch(() => { });
}

// ---------- biblioteca ----------
async function quickHash(file) {
  const st = fs.statSync(file); const fd = fs.openSync(file, 'r');
  const h = crypto.createHash('sha1'); h.update(String(st.size));
  const buf = Buffer.alloc(Math.min(1 << 20, st.size));
  fs.readSync(fd, buf, 0, buf.length, 0); h.update(buf);
  if (st.size > buf.length * 2) { fs.readSync(fd, buf, 0, buf.length, st.size - buf.length); h.update(buf); }
  fs.closeSync(fd); return h.digest('hex');
}
const BROWSER_OK = new Set(['h264', 'hevc', 'vp9', 'vp8', 'av1']);
async function importFile(file, { name, linked = false, source = 'import', folder = null } = {}) {
  const kind = kindOf(name || file);
  if (!kind) throw new Error(`Formato não suportado: ${path.extname(name || file) || 'sem extensão'}`);
  const hash = await quickHash(file);
  const dup = Object.values(state.assets).find(a => a.hash === hash && a.status === 'ready');
  if (dup) { if (!linked) fs.rmSync(file, { force: true }); return { ...dup, duplicate: true }; }
  const aid = id();
  const asset = { id: aid, name: name || path.basename(file), kind, path: file, linked, source, folder, hash, createdAt: Date.now(), status: 'indexing', tags: [] };
  state.assets[aid] = asset; save();
  try {
    if (['video', 'audio', 'image'].includes(kind)) {
      asset.info = await probe(file);
      if (kind === 'image') asset.info.duration = 0;
      const cd = cacheDir(aid);
      if (kind !== 'audio') await thumbnail(file, path.join(cd, 'thumb.jpg'), kind === 'video' ? Math.min(1, asset.info.duration / 3) : 0);
      asset.thumb = kind !== 'audio';
      asset.status = 'ready'; save();
      // em segundo plano: tira de miniaturas, forma de onda, proxy
      (async () => {
        if (kind === 'video') asset.filmstrip = await filmstrip(file, path.join(cd, 'filmstrip.jpg'), asset.info.duration, Math.min(40, Math.max(8, Math.round(asset.info.duration / 4))));
        if (asset.info.audio) { const p = await waveform(file); fs.writeFileSync(path.join(cd, 'wave.json'), JSON.stringify(p)); asset.wave = true; }
        if (kind === 'video' && (!BROWSER_OK.has(asset.info.codec) || asset.info.height > 2160 || /avi|wmv|mpeg|mxf/.test(asset.info.container || ''))) addJob('proxy', `Proxy · ${asset.name}`, { assetId: aid });
        save();
      })().catch(e => console.error('index', e));
    } else if (kind === 'subtitle') {
      asset.transcript = parseSRT(fs.readFileSync(file, 'utf8')); asset.status = 'ready';
    } else asset.status = 'ready';
  } catch (e) { asset.status = 'error'; asset.error = e.message; }
  save(); audit('import', asset.name);
  return asset;
}
function assetFile(a) { return a.proxy && fs.existsSync(a.proxy) ? a.proxy : a.path; }
const pubAsset = a => {
  const { path: p, proxy, hash, ...rest } = a;
  return { ...rest, missing: !fs.existsSync(p), hasProxy: !!proxy, hasTranscript: !!a.transcript, transcript: undefined, track: undefined, autoclips: a.autoclips ? { ...a.autoclips } : undefined, hasTrack: !!a.track, objTracks: a.objTracks ? Object.entries(a.objTracks).map(([k, v]) => ({ id: k, name: v.name, t0: v.t0, t1: v.t1, n: v.samples.length })) : undefined, beats: undefined, hasBeats: !!a.beats, bpm: a.beats?.bpm, location: a.linked ? p : null, emb: undefined, embText: undefined };
};
function relinkSearch(a, folder, depth = 0) {
  if (depth > 6) return null;
  let ents; try { ents = fs.readdirSync(folder, { withFileTypes: true }); } catch { return null; }
  for (const e of ents) {
    const p = path.join(folder, e.name);
    if (e.isFile() && e.name === a.name) return p;
    if (e.isDirectory() && !e.name.startsWith('.')) { const r = relinkSearch(a, p, depth + 1); if (r) return r; }
  }
  return null;
}
// pastas vigiadas
setInterval(async () => {
  for (const folder of state.settings.watch || []) {
    // leitura assíncrona com limite: uma pasta num disco lento não pode bloquear a app
    let files; try { files = await Promise.race([fs.promises.readdir(folder), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 5000))]); } catch { continue; }
    for (const f of files) {
      const p = path.join(folder, f);
      if (!kindOf(f) || f.startsWith('.') || Object.values(state.assets).some(a => a.path === p)) continue;
      try { const st = fs.statSync(p); if (Date.now() - st.mtimeMs < 5000) continue; await importFile(p, { linked: true, source: 'watch', folder: path.basename(folder) }); } catch (e) { console.error('watch', e.message); }
    }
  }
}, 15000).unref();

// reindexação em segundo plano (assets migrados ou com cache apagada)
setTimeout(async () => {
  for (const a of Object.values(state.assets)) {
    if (!['video', 'image', 'audio'].includes(a.kind) || a.status !== 'ready' || !fs.existsSync(a.path) || !a.info) continue;
    const cd = cacheDir(a.id);
    try {
      if (a.kind !== 'audio' && !fs.existsSync(path.join(cd, 'thumb.jpg'))) { await thumbnail(a.path, path.join(cd, 'thumb.jpg'), a.kind === 'video' ? Math.min(1, a.info.duration / 3) : 0); a.thumb = true; }
      if (a.kind === 'video' && !fs.existsSync(path.join(cd, 'filmstrip.jpg'))) a.filmstrip = await filmstrip(a.path, path.join(cd, 'filmstrip.jpg'), a.info.duration, Math.min(40, Math.max(8, Math.round(a.info.duration / 4))));
      if (a.info.audio && !fs.existsSync(path.join(cd, 'wave.json'))) { fs.writeFileSync(path.join(cd, 'wave.json'), JSON.stringify(await waveform(a.path))); a.wave = true; }
      if (!a.hash) a.hash = await quickHash(a.path);
    } catch (e) { console.error('reindex', a.name, e.message); }
  }
  save();
}, 1500).unref();

// ---------- projetos ----------
const projFile = pid => path.join(DIRS.projects, `${pid}.json`);
const loadProject = pid => JSON.parse(fs.readFileSync(projFile(pid), 'utf8'));
// cópia do projeto no momento em que se pede a exportação: o que se edita depois de carregar em Exportar não entra
function snapshotProject(pid) {
  const dir = path.join(DIRS.cache, 'snapshots'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`);
  fs.copyFileSync(projFile(pid), file); return file;
}
function projectForJob(job) {
  const f = job.params?.snapshot;
  if (f && f.startsWith(path.join(DIRS.cache, 'snapshots')) && fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  return loadProject(job.projectId);
}
const dropSnapshot = job => { const f = job.params?.snapshot; if (f && f.startsWith(path.join(DIRS.cache, 'snapshots'))) fs.rmSync(f, { force: true }); };
function newProject({ name = 'Projeto sem título', width = 1920, height = 1080, fps = 30 } = {}) {
  const p = { id: id(), name, width, height, fps, bg: '#000000', duck: true,
    tracks: [
      { id: id(), kind: 'video', name: 'Vídeo 1', clips: [] },
      { id: id(), kind: 'video', name: 'Vídeo 2', clips: [] },
      { id: id(), kind: 'text', name: 'Texto', clips: [] },
      { id: id(), kind: 'audio', name: 'Voz', clips: [] },
      { id: id(), kind: 'audio', name: 'Música', role: 'music', clips: [] },
    ], markers: [], comments: [], captions: { enabled: false, style: 'bold', size: 64 }, createdAt: Date.now(), updatedAt: Date.now() };
  saveProject(p, true); return p;
}
function saveProject(p, snapshot = false) {
  p.updatedAt = Date.now();
  writeAtomic(projFile(p.id), JSON.stringify(p));
  const vdir = path.join(DIRS.projects, p.id); fs.mkdirSync(vdir, { recursive: true });
  const vs = fs.readdirSync(vdir).sort();
  const last = vs.length ? Number(vs[vs.length - 1].slice(2, -5)) : 0;
  if (snapshot || Date.now() - last > 120000) { // versão a cada 2 min de edição
    fs.writeFileSync(path.join(vdir, `v-${Date.now()}.json`), JSON.stringify(p));
    for (const old of vs.slice(0, Math.max(0, vs.length - 40))) fs.rmSync(path.join(vdir, old), { force: true });
  }
  const firstClip = p.tracks.find(t => t.kind === 'video')?.clips[0];
  state.projects[p.id] = { id: p.id, name: p.name, width: p.width, height: p.height, updatedAt: p.updatedAt, createdAt: p.createdAt, duration: projectDuration(p), thumbAsset: firstClip?.assetId || null, brandId: p.brandId || null, clipCount: p.tracks.reduce((s, t) => s + t.clips.length, 0), workspaceId: p.workspaceId || null, status: p.status || 'draft', openComments: (p.comments || []).filter(c => !c.resolved).length };
  save();
}

// ---------- runners ----------
runners.proxy = async (job, { signal, progress }) => {
  const a = getAsset(job.assetId);
  // com transparência (cenas, ProRes 4444): VP9 com alfa em WebM, que o visor sabe mostrar por cima do vídeo
  if (/^(yuva|rgba|bgra|argb|abgr|gbrap|ya)/.test(a.info.pixFmt || '')) {
    const outA = path.join(cacheDir(a.id), 'proxy.webm');
    await ffmpeg(['-i', a.path, '-map', '0:v:0', '-vf', 'scale=-2:min(720\\,ih),format=yuva420p', '-c:v', 'libvpx-vp9', '-b:v', '3M', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-auto-alt-ref', '0', outA], { duration: a.info.duration, onProgress: progress, signal });
    a.proxy = outA; save(); return { ok: true, alpha: true };
  }
  const out = path.join(cacheDir(a.id), 'proxy.mp4');
  await ffmpeg(['-i', a.path, '-map', '0:v:0', '-map', '0:a:0?', '-vf', 'scale=-2:min(720\\,ih),format=yuv420p', '-c:v', 'h264_videotoolbox', '-b:v', '5M', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out], { duration: a.info.duration, onProgress: progress, signal });
  a.proxy = out; save(); return { ok: true };
};

runners.enhance = async (job, { signal, progress }) => {
  const a = getAsset(job.assetId); if (!a) throw new Error('Clip não encontrado');
  const st = job.settings || job.params.settings, info = a.info;
  const { filter, w, h } = buildVideoFilter(st, info);
  const af = buildAudioFilter(st, info);
  const ext = CODECS[st.codec]?.ext || 'mp4';
  const out = path.join(DIRS.outputs, `${job.id}.${ext}`);
  const args = ['-i', a.path, '-map', '0:v:0'];
  if (af) args.push('-map', '0:a:0', '-af', af); else args.push('-an');
  args.push('-vf', filter, '-sn', '-dn', '-map_metadata', '-1', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', ...encodeArgs(st, { w, h }), out);
  job.width = w; job.height = h;
  await ffmpeg(args, { duration: info.duration, onProgress: progress, signal });
  job.output = path.basename(out); job.outputSize = fs.statSync(out).size;
  return { output: job.output, size: job.outputSize, width: w, height: h };
};

runners.transcribe = async (job, { signal, progress }) => {
  const a = getAsset(job.assetId);
  const brand = job.params.brandId ? state.brands[job.params.brandId] : null;
  // um prompt com hesitações faz o whisper transcrevê-las literalmente (necessário para remover muletas)
  const verbatim = { pt: 'Hum… hã, ahn, pronto. Então, tipo…', en: 'Um, uh… like, you know.', es: 'Eh… este, pues.', fr: 'Euh… ben, bah.' }[job.params.lang] || 'Hum… hã, um, uh.';
  const prompt = [job.params.verbatim === false ? '' : verbatim, job.params.prompt, brand?.vocabulary].filter(Boolean).join(' ');
  a.transcript = await transcribe(a.path, { lang: job.params.lang || 'auto', prompt, tmpDir: DIRS.tmp, onProgress: p => progress(p * 0.92), signal });
  if (job.params.speakers !== false && a.transcript.words.length > 3) {
    try { const d = await diarize(a.path, a.transcript, { count: job.params.speakerCount || 0, signal }); a.transcript.speakers = d.speakers; } catch (e) { console.error('diarize', e.message); }
  }
  save(); audit('transcribe', a.name);
  return { words: a.transcript.words.length, lang: a.transcript.lang, speakers: a.transcript.speakers?.length || 1 };
};


runners.disc = async (job, { signal, progress }) => {
  const { kind, assetIds, standard = 'pal', title = 'NULLS', burnNow, capacity } = job.params;
  const list = assetIds.map(getAsset).filter(a => a && fs.existsSync(a.path));
  if (!list.length) throw new Error('Sem ficheiros');
  const outDir = path.join(DIRS.outputs, `${job.id}-disco`); fs.mkdirSync(outDir, { recursive: true });
  const durations = list.map(a => a.info?.duration || 1);
  let r;
  if (kind === 'dvd') r = await makeDVD(list.map(a => a.path), outDir, { standard, title, onProgress: p => progress(p * (burnNow ? 0.7 : 1)), signal, durations });
  else if (kind === 'audiocd') r = await makeAudioCD(list.map(a => a.path), outDir, { onProgress: p => progress(p * (burnNow ? 0.6 : 1)), signal, durations });
  else r = await makeDataDisc(list.map(a => a.path), outDir, { title, capacity });
  job.output = path.basename(outDir);
  if (burnNow) { const b = await burn({ iso: r.iso, folder: r.folder, audio: kind === 'audiocd' }, { onProgress: p => progress(0.7 + p * 0.3) }); r.burned = b.burned; }
  audit('disc', `${kind} · ${list.length} ficheiro(s)${burnNow ? ' · gravado' : ''}`);
  return { iso: r.iso ? path.basename(r.iso) : null, folder: path.basename(r.folder), burned: !!r.burned };
};
runners.burn = async (job, { progress }) => { const r = await burn(job.params, { onProgress: progress }); audit('burn', r.drive); return r; };
runners.discimport = async (job, { signal, progress }) => {
  const { type, path: root, titleId } = job.params; const made = [];
  if (type === 'dvd') {
    const titles = dvdTitles(root); const chosen = titleId ? titles.filter(t => t.id === titleId) : titles.slice(0, 1);
    if (!chosen.length) throw new Error('Não encontrei títulos neste DVD.');
    for (const [i, t] of chosen.entries()) {
      const out = path.join(DIRS.media, `dvd-${job.id}-${t.id}.mp4`);
      try { await ripDVDTitle(t, out, { onProgress: p => progress((i + p) / chosen.length), signal }); }
      catch (e) { throw new Error(/Invalid data|decrypt|CSS/i.test(e.message) ? 'Este DVD tem proteção anticópia — o Nulls só importa discos sem proteção.' : e.message); }
      made.push((await importFile(out, { name: `${path.basename(root)} — ${t.id}.mp4`, source: 'disc' })).id);
    }
  } else if (type === 'bluray') {
    const f = blurayMain(root); if (!f) throw new Error('Não encontrei vídeo neste Blu-ray.');
    const out = path.join(DIRS.media, `bd-${job.id}.mkv`);
    await ffmpeg(['-i', f, '-map', '0:v:0', '-map', '0:a?', '-c', 'copy', out], { duration: (await probe(f)).duration, onProgress: progress, signal }).catch(e => { throw new Error(/Invalid data|AACS/i.test(e.message) ? 'Este Blu-ray tem proteção anticópia — o Nulls só importa discos sem proteção.' : e.message); });
    made.push((await importFile(out, { name: `${path.basename(root)}.mkv`, source: 'disc' })).id);
  } else if (type === 'audiocd') {
    const tracks = fs.readdirSync(root).filter(f => /\.aiff?$/i.test(f)).sort();
    for (const [i, f] of tracks.entries()) {
      const out = path.join(DIRS.media, `cd-${job.id}-${String(i + 1).padStart(2, '0')}.m4a`);
      await ffmpeg(['-i', path.join(root, f), '-c:a', 'alac', out]); progress((i + 1) / tracks.length);
      made.push((await importFile(out, { name: `${path.basename(root)} — ${path.parse(f).name}.m4a`, source: 'disc' })).id);
    }
  }
  audit('disc-import', `${type}: ${made.length}`); return { assetIds: made };
};


// ---------- IA criativa ----------
async function ensureEmbeddings(list, progress) {
  const need = list.filter(a => !a.emb || a.embText !== assetText(a));
  for (let i = 0; i < need.length; i += 16) {
    const batch = need.slice(i, i + 16); const vecs = await embed(batch.map(assetText)); if (!vecs) return false;
    batch.forEach((a, k) => { a.emb = vecs[k]; a.embText = assetText(a); }); progress?.((i + batch.length) / need.length);
  }
  save(); return true;
}
async function searchBroll(q, { kinds = ['video', 'image'], exclude = new Set(), k = 8 } = {}) {
  const list = Object.values(state.assets).filter(a => kinds.includes(a.kind) && a.status === 'ready' && !a.system && a.source !== 'removebg' && fs.existsSync(a.path));
  if (!(await ensureEmbeddings(list))) return list.filter(a => a.name.toLowerCase().includes(q.toLowerCase())).slice(0, k).map(a => ({ a, score: 0.5 }));
  const [qv] = await embed([q]);
  return list.filter(a => !exclude.has(a.id)).map(a => ({ a, score: cosine(qv, a.emb) })).sort((x, y) => y.score - x.score).slice(0, k);
}
// cena animada em HTML (modelo da biblioteca ou HTML próprio) → vídeo na biblioteca
function sceneHtml(b) {
  const W = Math.round((b.width || 1920) / 2) * 2, H = Math.round((b.height || 1080) / 2) * 2;
  const brand = b.brandId && state.brands[b.brandId];
  if (b.html) return { html: wrapCustomHtml(b.html, { W, H, transparent: !!b.transparent }), W, H, alpha: !!b.transparent, dur: Number(b.duration) || 5, name: b.name || 'Cena HTML' };
  const def = sceneDef(b.template); if (!def) throw new Error('Modelo de cena desconhecido');
  const alpha = b.transparent ?? !!def.alpha;
  const imageUrl = aid => { const a = getAsset(aid); return a ? pathToFileURL(a.path).href : ''; };
  return { html: buildSceneHtml(def.id, b.values || {}, b.style || 'noite', { W, H, transparent: alpha, brand, imageUrl }), W, H, alpha, dur: Number(b.duration) || def.dur, name: b.name || def.label };
}
runners.scene = async (job, { signal, progress }) => {
  const sc = sceneHtml(job.params);
  const out = path.join(DIRS.media, `scene-${job.id}.${sc.alpha ? 'mov' : 'mp4'}`);
  await renderScene({ html: sc.html, out, W: sc.W, H: sc.H, fps: Number(job.params.fps) || 30, dur: sc.dur, alpha: sc.alpha, tmpDir: DIRS.tmp }, { signal, onProgress: p => progress(p * 0.95) });
  const a = await importFile(out, { name: `${sc.name}.${sc.alpha ? 'mov' : 'mp4'}`, source: 'scene' });
  if (a.status === 'error') throw new Error(a.error || 'Não consegui importar a cena');
  getAsset(a.id).scene = { template: job.params.template || null, style: job.params.style || null, values: job.params.values || null, custom: !!job.params.html }; save();
  return { assetId: a.id, duration: sc.dur, alpha: sc.alpha };
};
// análise plano a plano de um vídeo de referência (guardada no ficheiro da biblioteca)
runners.analyze = async (job, { signal, progress }) => {
  const a = getAsset(job.assetId); if (!a) throw new Error('Ficheiro não encontrado');
  for (const f of fs.readdirSync(DIRS.previews)) if (f.startsWith(`an-${a.id}-`)) fs.rmSync(path.join(DIRS.previews, f), { force: true });
  const an = await analyzeVideo(a.path, { info: a.info, transcript: a.transcript, thumbsDir: DIRS.previews, thumbPrefix: `an-${a.id}-${job.id.slice(0, 6)}`, signal, onProgress: progress });
  writeAtomic(path.join(cacheDir(a.id), 'analysis.json'), JSON.stringify(an));
  a.analysis = { at: an.createdAt, shots: an.summary.shots, pace: an.summary.pace }; save();
  return { shots: an.summary.shots, pace: an.summary.pace };
};
const loadAnalysis = aid => { try { return JSON.parse(fs.readFileSync(path.join(cacheDir(aid), 'analysis.json'), 'utf8')); } catch { return null; } };
runners.describe = async (job, { progress }) => {
  const list = Object.values(state.assets).filter(a => ['video', 'image'].includes(a.kind) && a.status === 'ready' && !a.system && (!a.description || job.params.force));
  let n = 0;
  for (const [i, a] of list.entries()) {
    const thumb = path.join(DIRS.cache, a.id, 'thumb.jpg');
    if (fs.existsSync(thumb)) { const d = await describeImage(thumb).catch(() => null); if (d) { a.description = d; n++; } }
    progress(0.85 * (i + 1) / list.length); save();
  }
  await ensureEmbeddings(Object.values(state.assets).filter(a => a.status === 'ready' && !a.system), p => progress(0.85 + 0.15 * p));
  audit('describe', `${n} ficheiros descritos`); return { described: n };
};
runners.imagegen = async (job, { progress, signal }) => {
  progress(0.1);
  const cs = await comfyStatus(state.settings.comfyUrl);
  if (cs.reachable && cs.checkpoints.length) return runVideoGen({ ...job.params, provider: 'comfy', workflowId: job.params.workflowId || 'default-image', ratio: job.params.ratio || '1:1' }, { signal, progress });
  const f = path.join(DIRS.media, `gerada-${job.id}.png`);
  const r = await generateImage(job.params.prompt, f, job.params);
  const a = await importFile(f, { name: `${job.params.prompt.slice(0, 50).replace(/[\/\\:]/g, '-')}.png`, source: 'ai' });
  a.description = job.params.prompt; a.tags = ['gerada por IA']; save();
  return { assetId: a.id, engine: r.engine };
};
runners.storyvideo = async (job, { signal, progress }) => {
  const { prompt, seconds = 45, aspect = '16:9', voice, musicId, generate = true } = job.params;
  const sc = await writeScript(prompt, { seconds }); progress(0.12);
  const dims = { '9:16': [1080, 1920], '1:1': [1080, 1080], '16:9': [1920, 1080], '4:5': [1080, 1350] }[aspect] || [1920, 1080];
  const p = newProject({ name: sc.title, width: dims[0], height: dims[1], fps: 30 });
  const v1 = p.tracks.find(t => t.kind === 'video'), voiceT = p.tracks.find(t => t.kind === 'audio' && !t.role), musicT = p.tracks.find(t => t.role === 'music');
  const cs = await comfyStatus(state.settings.comfyUrl); const comfyImg = cs.reachable && cs.checkpoints.length > 0;
  const canGen = generate && (comfyImg || (await generatorStatus()).any);
  const used = new Set(); let t = 0; const notes = [];
  for (const [i, scene] of sc.scenes.entries()) {
    if (signal.aborted) throw Object.assign(new Error('Cancelado'), { cancelled: true });
    // narração local (vozes do macOS) + transcrição para as legendas
    const aiff = path.join(DIRS.tmp, `${job.id}-${i}.aiff`), m4a = path.join(DIRS.media, `narr-${job.id}-${i}.m4a`);
    const args = ['-o', aiff]; if (voice) args.push('-v', voice);
    await run('/usr/bin/say', [...args, scene.narration]);
    await ffmpeg(['-i', aiff, '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', m4a]); fs.rmSync(aiff, { force: true });
    const na = await importFile(m4a, { name: `Narração ${i + 1} — ${sc.title}.m4a`, source: 'tts' });
    if (modelPath()) { try { na.transcript = await transcribe(m4a, { lang: 'auto', tmpDir: DIRS.tmp, prompt: scene.narration }); } catch { } }
    const d = na.info.duration + 0.35;
    // imagem da cena: melhor B-roll da biblioteca; se não houver bom, gera; senão o melhor possível
    const hits = await searchBroll(scene.visual + '. ' + scene.narration, { exclude: used, k: 3 });
    let vis = hits[0]?.score >= 0.5 ? hits[0].a : null, how = vis ? 'biblioteca' : '';
    if (!vis && job.params.videoProvider) { // gera um clip de vídeo para a cena (ComfyUI ou MiniMax)
      try {
        const [prov, sub] = job.params.videoProvider.split(':');
        const g = await runVideoGen({ provider: prov, model: prov === 'minimax' ? sub : undefined, workflowId: prov === 'comfy' ? sub : undefined, resolution: '768P', prompt: `${scene.visual}. Estilo cinematográfico, sem texto no ecrã.`, seconds: Math.max(5, Math.min(10, Math.ceil(d))), ratio: aspect, audio: false }, { signal, progress: () => { } });
        vis = getAsset(g.assetId); how = `vídeo gerado (${g.engine})`;
      } catch (e) { notes.push(e.message); }
    }
    if (!vis && canGen) {
      try {
        if (comfyImg) { const g = await runVideoGen({ provider: 'comfy', workflowId: 'default-image', prompt: scene.visual, ratio: aspect }, { signal, progress: () => { } }); vis = getAsset(g.assetId); }
        else { const f = path.join(DIRS.media, `cena-${job.id}-${i}.png`); await generateImage(scene.visual, f, { width: dims[0] > dims[1] ? 1344 : 768, height: dims[0] > dims[1] ? 768 : 1344 }); vis = await importFile(f, { name: `Cena ${i + 1} — ${scene.visual.slice(0, 40)}.png`, source: 'ai' }); }
        how = 'imagem gerada';
      } catch (e) { notes.push(e.message); }
    }
    if (!vis && hits[0]) { vis = hits[0].a; how = 'biblioteca (aproximada)'; }
    if (vis) {
      used.add(vis.id);
      const clip = { id: id(), assetId: vis.id, start: t, in: 0, out: vis.kind === 'image' ? d : Math.min(d, vis.info.duration), fit: 'fill', muted: true, transition: i ? { type: 'dissolve', dur: 0.5 } : null };
      if (vis.kind === 'image') clip.keyframes = { scale: [{ t: 0, v: i % 2 ? 1.15 : 1 }, { t: d, v: i % 2 ? 1 : 1.15 }] };
      else if (vis.info.duration < d) { clip.speed = Math.max(0.5, vis.info.duration / d); clip.out = vis.info.duration; }
      if (vis.kind === 'video' && Math.abs(vis.info.displayWidth / vis.info.height - dims[0] / dims[1]) > 0.05) clip.reframe = { mode: 'auto' };
      v1.clips.push(clip);
    } else p.tracks.find(tt => tt.kind === 'text').clips.push({ id: id(), start: t, dur: d, text: scene.visual, style: { size: 64, weight: 'bold' }, pos: { x: 0.5, y: 0.5 }, anim: 'fade' });
    voiceT.clips.push({ id: id(), assetId: na.id, start: t + 0.15, in: 0, out: na.info.duration });
    (p.sceneLog ||= []).push({ i, narration: scene.narration, visual: scene.visual, source: how || 'texto', assetId: vis?.id || null });
    t += d; progress(0.12 + 0.8 * (i + 1) / sc.scenes.length);
  }
  const music = musicId && getAsset(musicId);
  if (music) { let mt = 0; while (mt < t - 0.1) { const len = Math.min(music.info.duration, t - mt); musicT.clips.push({ id: id(), assetId: music.id, start: mt, in: 0, out: len, volume: 0.3, fadeOut: mt + len >= t - 0.1 ? 1.5 : 0 }); mt += len; } }
  p.captions = { enabled: true, style: 'clean', size: 60 };
  saveProject(p, true); save(); audit('storyvideo', sc.title);
  return { projectId: p.id, scenes: sc.scenes.length, notes: [...new Set(notes)] };
};

// Motion design: de um pedido, de um site ou da pasta de um projeto → guião de cenas animadas → projeto montado
runners.motionvideo = async (job, { signal, progress }) => {
  const { prompt = '', url, folder, seconds = 30, aspect = '16:9', style, voice, narration = true, musicId, brandId, storyboard, useAI = true, aiImages = false } = job.params;
  const stop = () => { if (signal.aborted) throw Object.assign(new Error('Cancelado'), { cancelled: true }); };
  const dims = { '9:16': [1080, 1920], '1:1': [1080, 1080], '16:9': [1920, 1080], '4:5': [1080, 1350] }[aspect] || [1920, 1080];
  let facts = null; const notes = [];
  // 1) factos
  if (url) {
    progress(0.02);
    const shot = path.join(DIRS.media, `site-${job.id}.png`);
    const cap = await captureUrl(url, { out: shot, W: 1440, H: 900, tmpDir: DIRS.tmp });
    facts = factsFromHtml(cap.html, url);
    const a = await importFile(shot, { name: `Site — ${facts.host || 'captura'}.png`, source: 'capture' });
    facts.imageIds = [a.id];
  } else if (folder) {
    facts = await factsFromFolder(folder);
    facts.imageIds = [];
    for (const f of facts.images) { try { const a = await importFile(f, { linked: true, source: 'project' }); if (a.status !== 'error') facts.imageIds.push(a.id); } catch (e) { notes.push(e.message); } }
    if (facts.logo) { try { facts.logoId = (await importFile(facts.logo, { linked: true, source: 'project' })).id; } catch { } }
  }
  stop(); progress(0.08);
  // 1b) imagens geradas localmente (só ComfyUI, neste Mac ou na rede; nunca serviços pagos) quando o pedido não traz imagens
  if (aiImages && !storyboard && !(facts?.imageIds?.length > 1)) {
    const cs = await comfyStatus(state.settings.comfyUrl);
    if (!cs.reachable || !cs.checkpoints.length) notes.push('Imagens por IA: o ComfyUI não está disponível (ou não tem modelos); o vídeo foi feito sem elas.');
    else {
      const subject = [prompt, facts?.name, facts?.tagline].filter(Boolean).join('. ').slice(0, 300) || 'produto moderno';
      const shots = ['imagem principal, fotografia de produto, luz de estúdio', 'pormenor em grande plano, profundidade de campo', 'pessoa a usar no dia a dia, ambiente real'];
      const ids = [];
      for (const [k, look] of shots.entries()) {
        stop();
        try { const g = await runVideoGen({ provider: 'comfy', workflowId: 'default-image', prompt: `${subject}. ${look}. Sem texto nem letras na imagem.`, ratio: aspect }, { signal, progress: x => progress(0.08 + 0.06 * (k + (x || 0)) / shots.length) }); if (g?.assetId) ids.push(g.assetId); }
        catch (e) { if (signal.aborted) throw e; notes.push(`Imagem ${k + 1}: ${e.message}`); }
      }
      if (ids.length) { facts = facts || { kind: 'prompt', name: '', tagline: '', description: '', features: [], numbers: [], cta: '' }; facts.imageIds = [...(facts.imageIds || []), ...ids]; facts.generated = true; }
    }
  }
  // 2) guião (vem pronto, de um agente, ou é escrito aqui)
  const sb = storyboard ? { ...validateStoryboard(storyboard), engine: 'pedido' } : await planStoryboard({ prompt, facts, seconds, narration: narration && !!voice, useAI });
  if (!sb.scenes.length) throw new Error('O guião não tem cenas');
  const styleId = style || sb.style || (brandId ? 'marca' : 'noite');
  progress(0.15);
  // 3) cenas, uma a uma, com a narração a mandar no tempo
  const p = newProject({ name: sb.title || facts?.name || prompt.slice(0, 40) || 'Motion', width: dims[0], height: dims[1], fps: 30 });
  if (brandId && state.brands[brandId]) p.brandId = brandId;
  const v1 = p.tracks.find(t => t.kind === 'video'), voiceT = p.tracks.find(t => t.kind === 'audio' && !t.role), musicT = p.tracks.find(t => t.role === 'music');
  let t = 0; const XF = 0.4;
  for (const [i, sc] of sb.scenes.entries()) {
    stop();
    let na = null;
    if (narration && voice && sc.narration) {
      const aiff = path.join(DIRS.tmp, `${job.id}-${i}.aiff`), m4a = path.join(DIRS.media, `narr-${job.id}-${i}.m4a`);
      await run('/usr/bin/say', ['-o', aiff, '-v', voice, sc.narration]);
      await ffmpeg(['-i', aiff, '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', m4a]); fs.rmSync(aiff, { force: true });
      na = await importFile(m4a, { name: `Narração ${i + 1} — ${p.name}.m4a`, source: 'tts' });
      if (modelPath()) { try { na.transcript = await transcribe(m4a, { lang: 'auto', tmpDir: DIRS.tmp, prompt: sc.narration }); } catch { } }
    }
    const dur = +Math.max(sc.seconds, na ? na.info.duration + 0.6 : 0).toFixed(2);
    const html = sceneHtml({ template: sc.template, values: sc.values, style: styleId, width: dims[0], height: dims[1], brandId: p.brandId, transparent: false });
    const out = path.join(DIRS.media, `scene-${job.id}-${i}.mp4`);
    const base = 0.15 + 0.8 * i / sb.scenes.length;
    const last = i === sb.scenes.length - 1;
    // renderiza XF a mais: é a cauda que continua por baixo da dissolução para a cena seguinte
    await renderScene({ html: html.html, out, W: dims[0], H: dims[1], fps: 30, dur: dur + (last ? 0 : XF), tmpDir: DIRS.tmp }, { signal, onProgress: q => progress(base + 0.8 * q / sb.scenes.length) });
    const a = await importFile(out, { name: `${String(i + 1).padStart(2, '0')} ${sceneDef(sc.template).label} — ${p.name}.mp4`, source: 'scene' });
    getAsset(a.id).scene = { template: sc.template, style: styleId, values: sc.values };
    v1.clips.push({ id: id(), assetId: a.id, start: t, in: 0, out: Math.min(dur, a.info.duration), transition: i ? { type: 'dissolve', dur: XF } : null });
    if (na) voiceT.clips.push({ id: id(), assetId: na.id, start: t + 0.25, in: 0, out: na.info.duration });
    (p.sceneLog ||= []).push({ i, template: sc.template, narration: sc.narration, values: sc.values, assetId: a.id });
    t += Math.min(dur, a.info.duration);
  }
  const music = musicId && getAsset(musicId);
  if (music) { let mt = 0; while (mt < t - 0.1) { const len = Math.min(music.info.duration, t - mt); musicT.clips.push({ id: id(), assetId: music.id, start: mt, in: 0, out: len, volume: narration && voice ? 0.25 : 0.7, fadeOut: mt + len >= t - 0.1 ? 1.5 : 0 }); mt += len; } }
  // o texto já está nas cenas: legendas ficam preparadas mas desligadas (liga-se em «Legendas»)
  if (narration && voice) p.captions = { enabled: false, style: 'clean', size: 54 };
  saveProject(p, true); save(); audit('motionvideo', `${p.name} (${sb.engine})`);
  return { projectId: p.id, scenes: sb.scenes.length, engine: sb.engine, style: styleId, duration: +t.toFixed(2), facts: facts && { name: facts.name, tagline: facts.tagline, features: facts.features.length, images: facts.imageIds?.length || 0 }, notes };
};
// ---------- geração de vídeo (ComfyUI / MiniMax H3) ----------
const DEFAULT_IMG_WF = { id: 'default-image', name: 'Imagem (incluído · qualquer checkpoint)', kind: 'image', ...analyseWorkflow(defaultImageWorkflow()) };
const comfyWorkflow = wid => wid === 'default-image' ? DEFAULT_IMG_WF : state.comfyWorkflows[wid];
async function runVideoGen(params, { signal, progress }) {
  const outDir = path.join(DIRS.media); const assetPath = aid => getAsset(aid)?.path;
  // imagem de partida: imagem da biblioteca, ou um fotograma de um vídeo
  const frameOf = async aid => { const a = getAsset(aid); if (!a) return null; if (a.kind === 'image') return a.path; const f = path.join(DIRS.tmp, `ff-${id()}.png`); await run(BIN.ffmpeg, ['-y', '-v', 'error', '-ss', String(params.frameAt ?? 0), '-i', a.path, '-frames:v', '1', f]); return f; };
  const [W, H] = { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [960, 960], '4:3': [1024, 768], '3:4': [768, 1024], '21:9': [1344, 576] }[params.ratio] || [1280, 720];
  let r;
  if (params.provider === 'minimax') {
    r = await minimaxGenerate({ prompt: params.prompt, model: params.model, resolution: params.resolution, duration: params.seconds, ratio: params.ratio, audio: params.audio, firstFrame: params.imageId ? await frameOf(params.imageId) : null, lastFrame: params.lastImageId ? await frameOf(params.lastImageId) : null }, { onProgress: progress, signal, outDir });
  } else {
    const wf = comfyWorkflow(params.workflowId); if (!wf) throw new Error('Escolhe um workflow do ComfyUI.');
    let video = null;
    if (params.videoId) { // vídeo de entrada (ex.: correção do olhar), opcionalmente só um troço
      const va = getAsset(params.videoId); if (!va) throw new Error('Vídeo de entrada não encontrado');
      video = va.path;
      if (params.videoIn != null || params.videoOut != null) { video = path.join(DIRS.tmp, `v2v-${id()}.mp4`); await run(BIN.ffmpeg, ['-y', '-v', 'error', '-ss', String(params.videoIn || 0), '-i', va.path, '-t', String(Math.max(0.5, (params.videoOut ?? va.info.duration) - (params.videoIn || 0))), '-c:v', 'libx264', '-crf', '16', '-c:a', 'aac', video]); }
    }
    r = await comfyGenerate({ prompt: params.prompt || '', negative: params.negative, width: W, height: H, seconds: params.seconds, fps: params.fps, image: params.imageId ? await frameOf(params.imageId) : null, video, ckpt: params.ckpt, wantVideo: wf.kind === 'video' || wf.kind === 'v2v', wantAudio: wf.kind === 'audio' }, { url: state.settings.comfyUrl, workflow: wf, onProgress: progress, signal, outDir });
  }
  const a = await importFile(r.file, { name: `${String(params.prompt || getAsset(params.videoId)?.name || 'ComfyUI').slice(0, 50).replace(/[\/\\:]/g, '-')}${path.extname(r.file)}`, source: 'ai' });
  a.description = params.prompt; a.tags = ['gerado por IA', r.engine]; save();
  void assetPath; return { assetId: a.id, engine: r.engine };
}
runners.videogen = async (job, ctx) => { const res = await runVideoGen(job.params, ctx); audit('videogen', `${res.engine}: ${String(job.params.prompt || 'vídeo→vídeo').slice(0, 60)}`); return res; };

runners.diarize = async (job, { signal, progress }) => {
  const a = getAsset(job.assetId);
  const d = await diarize(a.path, a.transcript, { count: job.params.count || 0, signal, onProgress: progress });
  a.transcript.speakers = d.speakers; save(); audit('speakers', `${a.name}: ${d.count}`);
  return { speakers: d.count, quality: d.quality };
};

runners.track = async (job, { progress }) => {
  const a = getAsset(job.assetId);
  progress(0.1);
  a.track = await trackAsset(a.path, a.info.duration > 600 ? 1 : a.info.duration > 120 ? 2 : 3);
  save();
  return { samples: a.track.samples.length, faces: a.track.samples.filter(s => s.faces.length).length };
};

runners.autoclip = async (job, { signal, progress }) => {
  const a = getAsset(job.assetId);
  if (!a.transcript && a.info.audio && modelPath() && job.params.transcribe !== false) {
    a.transcript = await transcribe(a.path, { lang: job.params.lang || 'auto', tmpDir: DIRS.tmp, onProgress: p => progress(p * 0.5), signal });
    save();
  }
  const res = await findMoments({ ...a, path: a.path }, { ...job.params, model: state.settings.llmModel }, { onProgress: p => progress(0.5 + p * 0.5), signal });
  a.autoclips = res; save(); audit('autoclip', `${a.name}: ${res.items.length} momentos`);
  return { count: res.items.length, llm: res.llm };
};

runners.export = async (job, { signal, progress }) => {
  const p = projectForJob(job);
  const preset = job.params.preset || {};
  if (preset.hdr !== undefined) p.hdr = HDR_TAGS[preset.hdr] ? preset.hdr : null;
  if (p.hdr && preset.codec !== 'prores') preset.codec = 'hevc';
  const ext = CODECS[preset.codec || 'h264']?.ext || 'mp4';
  const out = path.join(DIRS.outputs, `${job.id}.${ext}`);
  const c = await buildComposition(p, getAsset, { out, cacheDir: path.join(DIRS.cache, 'proj-' + p.id), preset });
  job.width = c.width; job.height = c.height; job.warnings = c.warnings;
  await ffmpeg(c.args, { duration: c.duration, onProgress: progress, signal });
  job.output = path.basename(out); job.outputSize = fs.statSync(out).size;
  const extras = [];
  if (preset.cover !== false) { // capa
    const cover = path.join(DIRS.outputs, `${job.id}-capa.jpg`);
    await run(BIN.ffmpeg, ['-y', '-v', 'error', '-ss', String(preset.coverAt ?? Math.min(1, c.duration / 3)), '-i', out, '-frames:v', '1', '-q:v', '2', cover]);
    if (fs.existsSync(cover)) extras.push(path.basename(cover));
  }
  const words = timelineWords(p, getAsset);
  if (words.length && preset.subtitles !== false) { // legendas laterais
    const srt = path.join(DIRS.outputs, `${job.id}.srt`); fs.writeFileSync(srt, toSRT(subtitleCues(words))); extras.push(path.basename(srt));
  }
  job.extras = extras; audit('export', p.name);
  return { output: job.output, size: job.outputSize, extras };
};

runners.convert = async (job, { signal, progress }) => {
  const a = getAsset(job.assetId);
  const outs = await convertOne(a, job.params.preset, { ...job.params, outDir: DIRS.outputs, baseName: job.id }, { onProgress: progress, signal });
  job.output = path.basename(outs[0]);
  job.outputSize = fs.statSync(outs[0]).isDirectory() ? fs.readdirSync(outs[0]).length : fs.statSync(outs[0]).size;
  if (job.params.saveDir) job.savedTo = saveCopy(outs[0], job.params.saveDir, path.parse(a.name).name);
  return { output: job.output, savedTo: job.savedTo };
};
runners.join = async (job, { signal, progress }) => {
  const list = job.params.assetIds.map(getAsset).filter(Boolean);
  const out = path.join(DIRS.outputs, `${job.id}.mp4`);
  const r = await joinFiles(list, out, { onProgress: progress, signal, tmpDir: DIRS.tmp });
  job.output = path.basename(out); job.outputSize = fs.statSync(out).size;
  if (job.params.saveDir) job.savedTo = saveCopy(out, job.params.saveDir, `${path.parse(list[0].name).name} (unido)`);
  return { ...r, savedTo: job.savedTo };
};
runners.package = async (job, { progress }) => {
  const p = projectForJob(job);
  const dir = path.join(DIRS.outputs, `${job.id}-pacote`); const media = path.join(dir, 'media'); fs.mkdirSync(media, { recursive: true });
  const ids = [...new Set(p.tracks.flatMap(t => t.clips.map(c => c.assetId)).filter(Boolean))];
  ids.forEach((aid, i) => { const a = getAsset(aid); if (a && fs.existsSync(a.path)) fs.copyFileSync(a.path, path.join(media, path.basename(a.path))); progress((i + 1) / (ids.length + 1)); });
  fs.writeFileSync(path.join(dir, `${p.name.replace(/[\/\\:]/g, '-')}.xml`), toXmeml(p, getAsset, { mediaRoot: media }));
  const words = timelineWords(p, getAsset); if (words.length) fs.writeFileSync(path.join(dir, 'legendas.srt'), toSRT(subtitleCues(words)));
  fs.writeFileSync(path.join(dir, 'LEIA-ME.txt'), `Pacote de projeto "${p.name}" exportado pelo Nulls - Video Editor.\n\n- Abra o ficheiro .xml no Premiere Pro (Ficheiro → Importar) ou no DaVinci Resolve (Ficheiro → Importar linha de tempo → XML).\n- A pasta media/ contém os ficheiros originais completos, com margem para ajustar os cortes.\n`);
  job.output = path.basename(dir); return { output: job.output };
};
runners.tts = async (job, { progress }) => {
  const { text, voice, rate } = job.params;
  const aiff = path.join(DIRS.tmp, `${job.id}.aiff`), out = path.join(DIRS.media, `locucao-${job.id}.m4a`);
  const args = ['-o', aiff]; if (voice) args.push('-v', voice); if (rate) args.push('-r', String(rate));
  const r = await run('/usr/bin/say', [...args, text]); if (r.code) throw new Error('say: ' + r.stderr);
  progress(0.6);
  await ffmpeg(['-i', aiff, '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', out]);
  fs.rmSync(aiff, { force: true });
  const a = await importFile(out, { name: `Locução — ${text.slice(0, 40)}.m4a`, source: 'tts' });
  return { assetId: a.id };
};
runners.translate = async (job, { progress }) => {
  const a = getAsset(job.assetId); const lang = job.params.lang;
  const model = await ollamaModel(state.settings.llmModel); if (!model) throw new Error('A tradução usa um modelo local do Ollama, que não está ativo.');
  const segs = a.transcript.segments; const out = [];
  for (let i = 0; i < segs.length; i += 25) {
    const batch = segs.slice(i, i + 25);
    const res = await askLLM(model, 'Tradutor profissional de legendas. Respondes só JSON.', `Traduz para ${lang}. Mantém o número de linhas e o sentido; frases curtas e naturais.\n${JSON.stringify(batch.map((s, k) => ({ k, text: s.text })))}\nFormato: {"lines":[{"k":0,"text":"…"}]}`);
    batch.forEach((s, k) => out.push({ s: s.s, e: s.e, text: res.lines?.find(l => l.k === k)?.text || s.text }));
    progress((i + batch.length) / segs.length * (job.params.dub ? 0.5 : 1));
  }
  a.translations = { ...(a.translations || {}), [lang]: out }; save();
  if (!job.params.dub) return { lines: out.length };
  // dobragem: voz sintetizada por segmento, encaixada no tempo original
  const parts = [], inputs = [];
  for (const [k, s] of out.entries()) {
    const aiff = path.join(DIRS.tmp, `${job.id}-${k}.aiff`);
    const args = ['-o', aiff]; if (job.params.voice) args.push('-v', job.params.voice);
    await run('/usr/bin/say', [...args, s.text]);
    if (!fs.existsSync(aiff)) continue;
    const d = (await probe(aiff)).duration, slot = Math.max(0.3, s.e - s.s);
    const tempo = Math.min(1.6, Math.max(1, d / slot));
    inputs.push('-i', aiff);
    parts.push(`[${inputs.length / 2 - 1}:a]atempo=${tempo.toFixed(3)},aresample=48000,adelay=${Math.round(s.s * 1000)}:all=1[d${k}]`);
    progress(0.5 + 0.45 * (k + 1) / out.length);
  }
  const labels = parts.map(p => p.match(/\[(d\d+)\]$/)[1]);
  const outFile = path.join(DIRS.media, `dobragem-${lang}-${job.id}.m4a`);
  await ffmpeg([...inputs, '-filter_complex', parts.join(';') + ';' + labels.map(l => `[${l}]`).join('') + `amix=inputs=${labels.length}:normalize=0,apad,atrim=0:${a.info.duration}[o]`, '-map', '[o]', '-c:a', 'aac', '-b:a', '192k', outFile]);
  for (const f of fs.readdirSync(DIRS.tmp)) if (f.startsWith(job.id)) fs.rmSync(path.join(DIRS.tmp, f), { force: true });
  const na = await importFile(outFile, { name: `Dobragem ${lang} — ${a.name}.m4a`, source: 'dub' });
  return { lines: out.length, assetId: na.id };
};
runners.removebg = async (job) => {
  const a = getAsset(job.assetId);
  const mask = path.join(DIRS.tmp, `${job.id}-mask.png`), out = path.join(DIRS.media, `${path.parse(a.name).name}-sem-fundo-${job.id}.png`);
  const src = a.kind === 'image' ? a.path : (() => { const f = path.join(DIRS.tmp, `${job.id}-src.png`); return f; })();
  if (a.kind !== 'image') await run(BIN.ffmpeg, ['-y', '-v', 'error', '-ss', String(job.params.t ?? 0), '-i', a.path, '-frames:v', '1', src]);
  const r = await run(BIN.helper, ['mask', src, mask]); if (r.code) throw new Error(r.stderr);
  await ffmpeg(['-i', src, '-i', mask, '-filter_complex', '[1:v]format=gray,scale=w=rw:h=rh[m];[0:v]format=rgba[c];[c][m]alphamerge', '-frames:v', '1', out]).catch(async () => {
    await ffmpeg(['-i', src, '-i', mask, '-filter_complex', '[1:v]format=gray[m];[0:v]format=rgba[c];[m][c]scale2ref[m2][c2];[c2][m2]alphamerge', '-frames:v', '1', out]);
  });
  const na = await importFile(out, { name: path.basename(out), source: 'removebg' });
  return { assetId: na.id };
};

// ---------- pré-visualização do Melhorar (1 frame antes/depois) ----------
async function enhancePreview(a, st, t) {
  const info = a.info;
  const time = Math.max(0, Math.min(info.duration - 0.05, t ?? info.duration * 0.4));
  const { filter, w, h } = buildVideoFilter(st, info, { preview: true });
  const key = id();
  const before = path.join(DIRS.previews, `${a.id}-${key}-a.jpg`), after = path.join(DIRS.previews, `${a.id}-${key}-b.jpg`);
  const warm = Math.min(time, 0.4);
  const common = ['-y', '-hide_banner', '-v', 'error', '-ss', String(time - warm), '-i', a.path, '-an', '-sn'];
  const frames = Math.max(1, Math.round(warm * info.fps) + 1);
  const [r1, r2] = await Promise.all([
    run(BIN.ffmpeg, [...common, '-vf', `${info.interlaced ? 'bwdif=deint=all,' : ''}scale=${w}:${h}:flags=bicubic,setsar=1,format=yuvj420p`, '-update', '1', '-frames:v', String(frames), '-q:v', '2', before]),
    run(BIN.ffmpeg, [...common, '-vf', filter + ',scale=out_range=pc,format=yuvj420p', '-update', '1', '-frames:v', String(frames), '-q:v', '2', after]),
  ]);
  if (r1.code || r2.code) throw new Error((r2.stderr || r1.stderr).split('\n').filter(Boolean).slice(-3).join(' | '));
  const old = fs.readdirSync(DIRS.previews).filter(f => f.startsWith(a.id + '-')).map(f => ({ f, t: fs.statSync(path.join(DIRS.previews, f)).mtimeMs })).sort((x, y) => y.t - x.t).slice(4);
  for (const o of old) fs.rmSync(path.join(DIRS.previews, o.f), { force: true });
  return { before: `/files/previews/${path.basename(before)}`, after: `/files/previews/${path.basename(after)}`, w, h, time };
}

// ---------- marcas ----------
function applyBrand(p, b) {
  p.brandId = b.id;
  if (b.captionStyle) p.captions = { ...p.captions, style: b.captionStyle, color: b.colors?.[0] || p.captions.color, highlightColor: b.colors?.[1] || p.captions.highlightColor };
  const dur = projectDuration(p);
  const v1 = p.tracks.find(t => t.kind === 'video');
  const shiftAll = s => { for (const t of p.tracks) for (const c of t.clips) c.start += s; for (const m of p.markers || []) m.t += s; };
  const intro = b.introId && getAsset(b.introId);
  if (intro && !v1.clips.some(c => c.brandRole === 'intro')) {
    const d = intro.kind === 'image' ? 2 : intro.info.duration;
    shiftAll(d);
    v1.clips.unshift({ id: id(), assetId: intro.id, start: 0, in: 0, out: d, brandRole: 'intro' });
  }
  const outro = b.outroId && getAsset(b.outroId);
  if (outro && !v1.clips.some(c => c.brandRole === 'outro')) {
    const d = outro.kind === 'image' ? 2 : outro.info.duration;
    v1.clips.push({ id: id(), assetId: outro.id, start: projectDuration(p), in: 0, out: d, brandRole: 'outro', transition: { type: 'dissolve', dur: 0.5 } });
  }
  const logo = b.logoId && getAsset(b.logoId);
  if (logo) {
    let top = p.tracks.find(t => t.kind === 'video' && t.brandRole === 'logo');
    if (!top) { top = { id: id(), kind: 'video', name: 'Logótipo', brandRole: 'logo', clips: [] }; const ti = p.tracks.findIndex(t => t.kind === 'text'); p.tracks.splice(ti < 0 ? p.tracks.length : ti, 0, top); }
    const pos = { tr: [0.4, -0.4], tl: [-0.4, -0.4], br: [0.4, 0.4], bl: [-0.4, 0.4] }[b.logoPos || 'tr'];
    top.clips = [{ id: id(), assetId: logo.id, start: 0, in: 0, out: projectDuration(p), fit: 'fit', transform: { scale: b.logoScale || 0.12, x: pos[0], y: pos[1] }, opacity: b.logoOpacity ?? 0.9, brandRole: 'logo' }];
  }
  const music = b.musicId && getAsset(b.musicId);
  if (music) {
    let mt = p.tracks.find(t => t.kind === 'audio' && t.role === 'music');
    if (!mt) { mt = { id: id(), kind: 'audio', name: 'Música', role: 'music', clips: [] }; p.tracks.push(mt); }
    if (!mt.clips.some(c => c.brandRole === 'music')) {
      const total = projectDuration(p); const clips = []; let t = 0;
      while (t < total - 0.1) { const len = Math.min(music.info.duration, total - t); clips.push({ id: id(), assetId: music.id, start: t, in: 0, out: len, volume: b.musicVolume ?? 0.35, brandRole: 'music', fadeOut: t + len >= total - 0.1 ? 1.5 : 0 }); t += len; }
      mt.clips.push(...clips);
    }
  }
  void dur;
  return p;
}

// ---------- projeto a partir de um momento (recorte IA) ----------
function projectFromMoment(a, m, { aspect = '9:16', captions = true, hook = true } = {}) {
  const dims = { '9:16': [1080, 1920], '1:1': [1080, 1080], '16:9': [1920, 1080], '4:5': [1080, 1350] }[aspect] || [1080, 1920];
  const p = newProject({ name: `${m.title || 'Clip'} (${aspect})`, width: dims[0], height: dims[1], fps: Math.min(60, Math.round(a.info.fps) || 30) });
  const v1 = p.tracks.find(t => t.kind === 'video');
  v1.clips.push({ id: id(), assetId: a.id, start: 0, in: m.s, out: m.e, fit: 'fill', reframe: { mode: 'auto' } });
  if (hook && m.hook) p.tracks.find(t => t.kind === 'text').clips.push({ id: id(), start: 0, dur: Math.min(3, m.e - m.s), text: m.hook, style: { size: 70, weight: 'black', stroke: 5, uppercase: false, box: false }, pos: { x: 0.5, y: 0.18 }, anim: 'pop' });
  p.captions = { enabled: captions, style: 'bold', size: 64 };
  p.source = { assetId: a.id, momentId: m.id, s: m.s, e: m.e };
  saveProject(p, true);
  if (!a.track && a.info.width) addJob('track', `Seguimento de rosto · ${a.name}`, { assetId: a.id });
  return p;
}

// ---------- HTTP ----------
function send(res, code, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(code, { 'content-type': isObj ? 'application/json' : 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}
async function readJson(req) { let s = ''; for await (const c of req) { s += c; if (s.length > 20e6) throw new Error('Pedido demasiado grande'); } return s ? JSON.parse(s) : {}; }
function serveFile(req, res, file, download, extra = {}) {
  let st; try { st = fs.statSync(file); } catch { return send(res, 404, 'não encontrado'); }
  if (!st.isFile()) return send(res, 404, 'não encontrado');
  const headers = { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-cache', ...extra };
  if (download) headers['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(download)}`;
  const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
  if (range) {
    let start = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2]));
    let end = range[1] && range[2] ? Number(range[2]) : st.size - 1;
    if (start >= st.size) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end(); }
    end = Math.min(end, st.size - 1);
    res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${st.size}`, 'content-length': end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'content-length': st.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}
const routes = [];
const route = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });

// --- sistema
route('GET', '/api/status', () => ({
  version: VERSION, voiceModel: hasVoiceModel(), notice: startupNotice, ffmpeg: path.isAbsolute(BIN.ffmpeg) ? 'embutido' : 'sistema', whisper: !!modelPath(), whisperModel: modelPath() ? path.basename(modelPath()) : null,
  helper: path.isAbsolute(BIN.helper), mcp: mcpCommand(), presets: presetList(), captionStyles: Object.keys(CAPTION_STYLES), dataDir: DATA,
}));
route('GET', '/api/llm', async () => ({ model: await ollamaModel(state.settings.llmModel) }));
route('GET', '/api/llm/models', async () => { try { const r = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(1500) }); return (await r.json()).models.map(m => m.name).filter(n => !/embed|bge|nomic/.test(n)); } catch { return []; } });
route('GET', '/api/voices', async () => {
  const r = await run('/usr/bin/say', ['-v', '?']);
  return r.stdout.split('\n').filter(Boolean).map(l => { const m = l.match(/^(.+?)\s+([a-z]{2,3}_[A-Z0-9]{2,})\s+#\s*(.*)$/); return m ? { name: m[1].trim(), lang: m[2], sample: m[3] } : null; }).filter(Boolean);
});
route('GET', '/api/settings', () => state.settings);
route('PUT', '/api/settings', async req => { const b = await readJson(req); state.settings = { ...state.settings, ...b }; save(); audit('settings', Object.keys(b).join(', ')); return state.settings; });
route('GET', '/api/audit', () => state.audit.slice(0, 200));

// --- biblioteca
route('GET', '/api/assets', () => Object.values(state.assets).filter(a => a.status !== 'deleted').sort((a, b) => b.createdAt - a.createdAt).map(pubAsset));
route('POST', '/api/assets', async (req) => {
  const name = decodeURIComponent(req.headers['x-filename'] || 'ficheiro').replace(/[\/\\]/g, '_').slice(0, 200);
  if (!kindOf(name)) return [400, { error: `Formato não suportado (${path.extname(name) || 'sem extensão'})` }];
  const dest = path.join(DIRS.media, `${id()}${path.extname(name).toLowerCase()}`);
  await new Promise((resolve, reject) => { const ws = fs.createWriteStream(dest); req.pipe(ws); ws.on('finish', resolve); ws.on('error', reject); req.on('error', reject); });
  let file = dest, nm = name;
  if (req.headers['x-source'] === 'recording' && /\.(webm|mp4|m4a)$/i.test(name)) {
    // gravações do browser: WebM sem duração/índice e taxa variável → MP4/M4A normalizado para edição
    const info = await probe(dest).catch(() => null);
    const outF = dest.replace(/\.\w+$/, info?.width ? '-rec.mp4' : '-rec.m4a');
    const args = info?.width
      ? ['-i', dest, '-c:v', 'h264_videotoolbox', '-b:v', '14M', '-pix_fmt', 'yuv420p', '-fps_mode', 'cfr', '-r', '30', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', outF]
      : ['-i', dest, '-vn', '-c:a', 'aac', '-b:a', '192k', outF];
    try { await ffmpeg(args); fs.rmSync(dest, { force: true }); file = outF; nm = name.replace(/\.\w+$/, path.extname(outF)); } catch (e) { console.error('rec normalize', e.message); }
  }
  const a = await importFile(file, { name: nm, source: req.headers['x-source'] || 'upload' });
  return a.status === 'error' ? [422, { error: a.error }] : pubAsset(a);
});
route('POST', '/api/assets/import-paths', async req => {
  const { paths = [], copy = false } = await readJson(req); const out = [];
  for (const p of paths) {
    try {
      const st = fs.statSync(p);
      if (st.isDirectory()) { for (const f of fs.readdirSync(p)) if (kindOf(f) && !f.startsWith('.')) out.push(pubAsset(await importFile(path.join(p, f), { linked: true, folder: path.basename(p) }))); continue; }
      if (copy) { const dest = path.join(DIRS.media, id() + path.extname(p).toLowerCase()); fs.copyFileSync(p, dest); out.push(pubAsset(await importFile(dest, { name: path.basename(p) }))); }
      else out.push(pubAsset(await importFile(p, { linked: true })));
    } catch (e) { out.push({ error: e.message, path: p }); }
  }
  return out;
});
route('GET', '/api/assets/:id', (_, { id: aid }) => { const a = getAsset(aid); return a ? { ...pubAsset(a), description: a.description, transcript: a.transcript, autoclips: a.autoclips, translations: a.translations } : [404, { error: 'não encontrado' }]; });
route('PATCH', '/api/assets/:id', async (req, { id: aid }) => { const a = getAsset(aid); const b = await readJson(req); for (const k of ['name', 'tags', 'favorite']) if (k in b) a[k] = b[k]; if (b.transcript) a.transcript = b.transcript; save(); return pubAsset(a); });
route('DELETE', '/api/assets/:id', (_, { id: aid }) => {
  const a = getAsset(aid); if (!a) return [404, { error: 'não encontrado' }];
  if (!a.linked && a.path.startsWith(DATA)) fs.rmSync(a.path, { force: true });
  fs.rmSync(path.join(DIRS.cache, aid), { recursive: true, force: true });
  delete state.assets[aid]; save(); audit('delete-asset', a.name); return { ok: true };
});
route('POST', '/api/assets/:id/relink', async (req, { id: aid }) => {
  const a = getAsset(aid); const { path: p, folder } = await readJson(req);
  const found = p || (folder && relinkSearch(a, folder));
  if (!found || !fs.existsSync(found)) return [404, { error: 'Ficheiro não encontrado nessa pasta' }];
  a.path = found; a.linked = true; save(); audit('relink', a.name);
  // recupera outros ficheiros em falta da mesma pasta de origem
  let others = 0;
  if (folder) for (const o of Object.values(state.assets)) if (o.id !== a.id && !fs.existsSync(o.path)) { const f = relinkSearch(o, folder); if (f) { o.path = f; others++; } }
  save(); return { ok: true, path: found, others };
});
route('GET', '/api/assets/:id/file', (_, { id: aid }, req, res) => { const a = getAsset(aid); if (!a) return [404, { error: 'não encontrado' }]; serveFile(req, res, assetFile(a)); });
route('GET', '/api/assets/:id/original', (_, { id: aid }, req, res) => { const a = getAsset(aid); if (!a) return [404, { error: 'não encontrado' }]; serveFile(req, res, a.path); });
route('GET', '/api/assets/:id/thumb', (_, { id: aid }, req, res) => serveFile(req, res, path.join(DIRS.cache, aid, 'thumb.jpg'), null, { 'cache-control': 'max-age=3600' }));
route('GET', '/api/assets/:id/filmstrip', (_, { id: aid }, req, res) => serveFile(req, res, path.join(DIRS.cache, aid, 'filmstrip.jpg'), null, { 'cache-control': 'max-age=3600' }));
route('GET', '/api/assets/:id/wave', (_, { id: aid }, req, res) => serveFile(req, res, path.join(DIRS.cache, aid, 'wave.json'), null, { 'cache-control': 'max-age=3600' }));

// --- Melhorar
route('POST', '/api/assets/:id/enhance/analyze', async (_, { id: aid }) => { const a = getAsset(aid); if (!a.enhance) { a.enhance = await analyze(a.path, a.info); save(); } return a.enhance; });
route('POST', '/api/assets/:id/enhance/preview', async (req, { id: aid }) => { const b = await readJson(req); return enhancePreview(getAsset(aid), b.settings, b.t); });
route('POST', '/api/assets/:id/enhance/render', async (req, { id: aid }) => {
  const a = getAsset(aid); const b = await readJson(req);
  const { w, h } = outputSize(a.info, b.settings.target);
  const job = addJob('enhance', `Melhorar · ${a.name}`, { assetId: aid, clipName: a.name, settings: b.settings, width: w, height: h });
  return job;
});

// --- transcrição, legendas, limpeza
route('POST', '/api/assets/:id/transcribe', async (req, { id: aid }) => {
  const a = getAsset(aid); if (!a?.info?.audio) return [400, { error: 'Este ficheiro não tem áudio.' }];
  if (!modelPath()) return [400, { error: 'Modelo de transcrição ainda não instalado.' }];
  const b = await readJson(req); return addJob('transcribe', `Transcrever · ${a.name}`, { assetId: aid }, b);
});
route('GET', '/api/assets/:id/subtitles.:fmt', (_, { id: aid, fmt }, req, res) => {
  const a = getAsset(aid); const lang = new URL(req.url, 'http://x').searchParams.get('lang');
  if (!a?.transcript) return [404, { error: 'Sem transcrição' }];
  const cues = lang && a.translations?.[lang] ? a.translations[lang] : subtitleCues(a.transcript.words);
  const body = fmt === 'vtt' ? toVTT(cues) : toSRT(cues);
  res.writeHead(200, { 'content-type': fmt === 'vtt' ? 'text/vtt; charset=utf-8' : 'application/x-subrip; charset=utf-8', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.parse(a.name).name + (lang ? '.' + lang : '') + '.' + fmt)}` });
  res.end(body);
});
route('GET', '/api/scenes', () => ({ available: canRenderScenes(), groups: SCENE_GROUPS, styles: Object.entries(SCENE_STYLES).map(([id, st]) => ({ id, label: st.label, bg: st.bg, fg: st.fg, accent: st.accent })),
  templates: SCENES.map(({ render, ...t }) => t) }));
route('POST', '/api/scenes', async req => {
  const b = await readJson(req);
  if (!canRenderScenes()) return [400, { error: 'As cenas em HTML precisam da app Nulls.' }];
  if (b.html && String(b.html).length > 2e6) return [400, { error: 'HTML demasiado grande' }];
  let sc; try { sc = sceneHtml(b); } catch (e) { return [400, { error: e.message }]; }
  return addJob('scene', `Cena · ${sc.name}`, {}, { ...b, duration: sc.dur });
});
route('POST', '/api/assets/:id/analyze', (_, { id: aid }) => { const a = getAsset(aid); if (!a || a.kind !== 'video') return [400, { error: 'Escolhe um vídeo' }]; return addJob('analyze', `Analisar plano a plano · ${a.name}`, { assetId: aid }); });
route('GET', '/api/assets/:id/analysis', (_, { id: aid }) => loadAnalysis(aid) || [404, { error: 'Ainda não foi analisado' }]);
route('GET', '/api/assets/:id/analysis/video.md', (_, { id: aid }, req, res) => {
  const an = loadAnalysis(aid), a = getAsset(aid); if (!an) return [404, { error: 'Ainda não foi analisado' }];
  const name = a.name.replace(/\.[^.]+$/, '');
  res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name + '.VIDEO.md')}` }); res.end(toVideoMd(an, name));
});
// cria um projeto com o ritmo, o texto e o aspeto da referência, mas com os teus clips (nada da referência entra no vídeo)
route('POST', '/api/assets/:id/analysis/recreate', async (req, { id: aid }) => {
  const an = loadAnalysis(aid), ref = getAsset(aid); if (!an) return [404, { error: 'Analisa primeiro o vídeo' }];
  const b = await readJson(req);
  const sources = (b.assetIds || []).filter(x => x !== aid).map(getAsset).filter(Boolean).map(x => ({ assetId: x.id, kind: x.kind, duration: x.info?.duration || 0 }));
  const music = b.musicId && getAsset(b.musicId);
  let built; try { built = recreateTracks(an, sources, { uid: id, musicId: music?.id, musicDuration: music?.info?.duration, text: b.text !== false, look: b.look !== false }); } catch (e) { return [400, { error: e.message }]; }
  const w = b.width || an.summary.width, h = b.height || an.summary.height;
  const scale = 1080 / Math.min(w, h) > 1 ? 1080 / Math.min(w, h) : 1;
  const P = newProject({ name: b.name || `Recriado · ${ref.name.replace(/\.[^.]+$/, '')}`, width: Math.round(w * scale / 2) * 2, height: Math.round(h * scale / 2) * 2, fps: Math.round(an.summary.fps) || 30 });
  P.tracks = built.tracks; P.reference = { assetId: aid, shots: an.summary.shots };
  if (an.summary.music?.beats) P.beatGrid = { bpm: an.summary.music.bpm, times: an.summary.music.beats, down: an.summary.music.beats.filter((_, k) => k % 4 === 0), fromReference: true }; // a grelha de batidas da referência ajuda a encaixar
  saveProject(P, true); audit('recreate', P.name);
  return { id: P.id, name: P.name, duration: built.duration };
});
route('GET', '/api/assets/:id/cleanup', (req, { id: aid }) => {
  const a = getAsset(aid); if (!a?.transcript) return [404, { error: 'Sem transcrição' }];
  const q = new URL(req.url, 'http://x').searchParams;
  const words = a.transcript.words;
  return {
    fillers: findFillers(words, a.transcript.lang || 'pt', { aggressive: q.get('aggressive') === '1' }).map(i => ({ i, s: words[i].s, e: words[i].e, w: words[i].w })),
    silences: findSilences(words, { minGap: Number(q.get('gap') || 0.7), duration: a.info.duration }),
    retakes: findRetakes(a.transcript.segments),
  };
});
route('POST', '/api/assets/:id/speakers', async (req, { id: aid }) => {
  const a = getAsset(aid); if (!a?.transcript) return [400, { error: 'Transcreve primeiro.' }];
  const b = await readJson(req);
  if (b.names) { // renomear / recolorir
    a.transcript.speakers = (a.transcript.speakers || []).map((s, i) => ({ ...s, ...(b.names[i] != null ? { name: String(b.names[i]).slice(0, 40) } : {}), ...(b.colors?.[i] ? { color: b.colors[i] } : {}) }));
    save(); return a.transcript.speakers;
  }
  return addJob('diarize', `Identificar intervenientes · ${a.name}`, { assetId: aid }, { count: Number(b.count) || 0 });
});
route('POST', '/api/assets/:id/translate', async (req, { id: aid }) => {
  const a = getAsset(aid); if (!a?.transcript) return [400, { error: 'Transcreve primeiro.' }];
  const b = await readJson(req); return addJob('translate', `${b.dub ? 'Dobrar' : 'Traduzir'} (${b.lang}) · ${a.name}`, { assetId: aid }, b);
});

// --- IA: recorte, seguimento, fundo
route('POST', '/api/assets/:id/autoclip', async (req, { id: aid }) => { const a = getAsset(aid); const b = await readJson(req); return addJob('autoclip', `Encontrar momentos · ${a.name}`, { assetId: aid }, b); });
route('POST', '/api/assets/:id/autoclip/:mid/project', async (req, { id: aid, mid }) => {
  const a = getAsset(aid); const m = a?.autoclips?.items.find(x => x.id === mid); if (!m) return [404, { error: 'Momento não encontrado' }];
  const b = await readJson(req); const p = projectFromMoment(a, m, b); audit('autoclip-project', p.name); return p;
});
route('POST', '/api/assets/:id/track', (_, { id: aid }) => { const a = getAsset(aid); return addJob('track', `Seguimento de rosto · ${a.name}`, { assetId: aid }); });
route('GET', '/api/assets/:id/track', (_, { id: aid }) => getAsset(aid)?.track || [404, { error: 'Sem seguimento' }]);
route('POST', '/api/assets/:id/remove-bg', async (req, { id: aid }) => { const a = getAsset(aid); const b = await readJson(req); return addJob('removebg', `Remover fundo · ${a.name}`, { assetId: aid }, b); });
route('POST', '/api/tts', async req => { const b = await readJson(req); if (!b.text?.trim()) return [400, { error: 'Texto vazio' }]; return addJob('tts', `Locução · ${b.text.slice(0, 30)}`, {}, b); });

// --- projetos
route('GET', '/api/projects', req => Object.values(state.projects).filter(pm => projectRole(state, req.user, pm)).sort((a, b) => b.updatedAt - a.updatedAt));
route('POST', '/api/projects', async req => { const b = await readJson(req); if (!req.user.owner && req.user.role !== 'admin' && !atLeast(workspaceRole(state, req.user, b.workspaceId), 'editor')) return [403, { error: 'Escolhe um espaço de trabalho onde sejas editor.' }]; const p = newProject(b); if (b.workspaceId) { p.workspaceId = b.workspaceId; saveProject(p); } if (b.assetIds?.length) { const v1 = p.tracks.find(t => t.kind === 'video'), a1 = p.tracks.find(t => t.kind === 'audio' && !t.role); let t = 0; for (const aid of b.assetIds) { const a = getAsset(aid); if (!a) continue; const d = a.kind === 'image' ? 4 : a.info.duration; (a.kind === 'audio' ? a1 : v1).clips.push({ id: id(), assetId: aid, start: a.kind === 'audio' ? 0 : t, in: 0, out: d }); if (a.kind !== 'audio') t += d; } saveProject(p); } audit('new-project', p.name); return p; });
route('GET', '/api/projects/:id', (_, { id: pid }) => fs.existsSync(projFile(pid)) ? loadProject(pid) : [404, { error: 'Projeto não encontrado' }]);
// Montagem automática do lado do servidor (para a linha de comandos e o MCP): mesmo plano que o editor.
// apply:false devolve só o plano; apply:true corta, guarda uma versão e devolve o resultado.
route('POST', '/api/projects/:id/autoedit', async (req, { id: pid }) => {
  if (!fs.existsSync(projFile(pid))) return [404, { error: 'Projeto não encontrado' }];
  const b = await readJson(req); const P = loadProject(pid);
  const words = projectWords(P, aid => getAsset(aid)?.transcript);
  if (!words.length) return [400, { error: 'Nenhum clip deste projeto tem transcrição: transcreve primeiro' }];
  const plan = planAutoEdit(words, { ...(b.options || {}), duration: projectDuration(P) });
  if (!b.apply) return { ...plan, duration: projectDuration(P) };
  saveProject(P, true); // versão antes da montagem, para poder voltar atrás
  applyCuts(P, plan.ranges, { uid: id });
  const g = GRADES[b.options?.grade];
  if (g) { const D = projectDuration(P); let tr = P.tracks.find(t => t.kind === 'fx'); if (!tr) { tr = { id: id(), kind: 'fx', name: 'Efeitos', clips: [] }; const i = P.tracks.findIndex(t => t.kind === 'text'); P.tracks.splice(i < 0 ? P.tracks.length : i, 0, tr); } tr.clips = tr.clips.filter(c => !c.auto); tr.clips.push({ ...newFxClip(g.fx, 0, D, id()), amount: g.amount, auto: true }); }
  if (b.options?.captions === 'quick') P.captions = { ...(P.captions || {}), enabled: true, style: 'bold', maxWords: 2 };
  saveProject(P, true); audit('autoedit', `${P.name}: ${plan.ranges.length} cortes`);
  return { ...plan, applied: true, duration: projectDuration(P) };
});
route('PUT', '/api/projects/:id', async (req, { id: pid }) => { const b = await readJson(req); b.id = pid; saveProject(b); return { ok: true, updatedAt: b.updatedAt }; });
route('DELETE', '/api/projects/:id', (_, { id: pid }) => { fs.rmSync(projFile(pid), { force: true }); fs.rmSync(path.join(DIRS.projects, pid), { recursive: true, force: true }); const n = state.projects[pid]?.name; delete state.projects[pid]; save(); audit('delete-project', n); return { ok: true }; });
route('POST', '/api/projects/:id/duplicate', (_, { id: pid }) => { const p = loadProject(pid); p.id = id(); p.name += ' (cópia)'; p.createdAt = Date.now(); saveProject(p, true); return p; });
route('GET', '/api/projects/:id/versions', (_, { id: pid }) => { const d = path.join(DIRS.projects, pid); return fs.existsSync(d) ? fs.readdirSync(d).sort().reverse().map(f => ({ t: Number(f.slice(2, -5)) })) : []; });
route('POST', '/api/projects/:id/restore', async (req, { id: pid }) => { const { t } = await readJson(req); const f = path.join(DIRS.projects, pid, `v-${Number(t)}.json`); if (!fs.existsSync(f)) return [404, { error: 'Versão não encontrada' }]; const p = JSON.parse(fs.readFileSync(f, 'utf8')); saveProject(p, true); audit('restore', `${p.name} @ ${new Date(Number(t)).toLocaleString('pt-PT')}`); return p; });
route('POST', '/api/projects/:id/frame', async (req, { id: pid }) => {
  const { t, project } = await readJson(req); const p = project || loadProject(pid);
  const out = path.join(DIRS.previews, `frame-${pid}-${Date.now()}.jpg`);
  const c = await buildComposition(p, getAsset, { out, cacheDir: path.join(DIRS.cache, 'proj-' + pid), frameAt: Number(t) || 0, preset: { height: Math.min(p.height, 1080) } });
  await ffmpeg(c.args);
  for (const f of fs.readdirSync(DIRS.previews).filter(f => f.startsWith(`frame-${pid}-`)).sort().slice(0, -3)) fs.rmSync(path.join(DIRS.previews, f), { force: true });
  return { url: `/files/previews/${path.basename(out)}` };
});
route('POST', '/api/projects/:id/export', async (req, { id: pid }) => { const b = await readJson(req); if (!fs.existsSync(projFile(pid))) return [404, { error: 'Projeto não encontrado' }]; const p = loadProject(pid); return addJob('export', `Exportar · ${p.name}`, { projectId: pid, projectName: p.name }, { preset: b.preset || {}, snapshot: snapshotProject(pid) }); });
route('POST', '/api/projects/export-batch', async req => { const b = await readJson(req); return b.projectIds.map(pid => addJob('export', `Exportar · ${state.projects[pid]?.name}`, { projectId: pid, projectName: state.projects[pid]?.name }, { preset: b.preset || {} })); });
route('POST', '/api/projects/:id/package', (_, { id: pid }) => fs.existsSync(projFile(pid)) ? addJob('package', `Pacote Premiere/Resolve · ${state.projects[pid]?.name}`, { projectId: pid }, { snapshot: snapshotProject(pid) }) : [404, { error: 'Projeto não encontrado' }]);
route('GET', '/api/projects/:id/xml', (_, { id: pid }, req, res) => { const p = loadProject(pid); res.writeHead(200, { 'content-type': 'application/xml', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(p.name + '.xml')}` }); res.end(toXmeml(p, getAsset)); });
route('GET', '/api/projects/:id/subtitles.:fmt', (_, { id: pid, fmt }, req, res) => { const p = loadProject(pid); const cues = subtitleCues(timelineWords(p, getAsset)); res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(p.name + '.' + fmt)}` }); res.end(fmt === 'vtt' ? toVTT(cues) : toSRT(cues)); });
route('POST', '/api/projects/from-recording', async req => {
  const b = await readJson(req); // { screen, webcam, mic, system, layout }
  const scr = getAsset(b.screen) || getAsset(b.webcam);
  const p = newProject({ name: b.name || `Gravação ${new Date().toLocaleString('pt-PT')}`, width: scr?.info?.displayWidth ? Math.min(3840, Math.round(scr.info.displayWidth / 2) * 2) : 1920, height: scr?.info?.height ? Math.min(2160, Math.round(scr.info.height / 2) * 2) : 1080, fps: 30 });
  const [v1, v2] = p.tracks.filter(t => t.kind === 'video'); const [a1, a2] = p.tracks.filter(t => t.kind === 'audio');
  a2.role = undefined; a2.name = 'Áudio do sistema';
  const dur = x => getAsset(x)?.info?.duration || 0;
  if (b.screen) v1.clips.push({ id: id(), assetId: b.screen, start: 0, in: 0, out: dur(b.screen), muted: !!b.system });
  if (b.webcam) (b.screen ? v2 : v1).clips.push({ id: id(), assetId: b.webcam, start: 0, in: 0, out: dur(b.webcam), muted: true, ...(b.screen ? { fit: 'fill', transform: { scale: 0.26, x: 0.355, y: 0.33 } } : {}) });
  if (b.mic) a1.clips.push({ id: id(), assetId: b.mic, start: 0, in: 0, out: dur(b.mic), audioFx: { voice: true, denoise: true } });
  if (b.system) a2.clips.push({ id: id(), assetId: b.system, start: 0, in: 0, out: dur(b.system) });
  saveProject(p, true); audit('recording', p.name); return p;
});
// cliques e teclas gravados → sobreposições editáveis (anel animado + etiqueta de atalho)
async function clickRingAsset() {
  const existing = Object.values(state.assets).find(a => a.system === 'click-ring-v2' && fs.existsSync(a.path));
  if (existing) return existing;
  const f = path.join(DIRS.media, 'nulls-clique-v2.png');
  // anel âmbar espesso com halo escuro: visível sobre fundos claros e escuros
  const D = 'abs(hypot(X-120\\,Y-120)-88)';
  await ffmpeg(['-f', 'lavfi', '-i', `color=c=black@0:s=240x240,format=rgba,geq=r='if(lt(${D},9),255,0)':g='if(lt(${D},9),190,0)':b='if(lt(${D},9),40,0)':a='if(lt(${D},9),255,if(lt(${D},15),170*(15-${D})/6,0))'`, '-frames:v', '1', f]);
  const a = await importFile(f, { name: 'Destaque de clique.png', source: 'system' }); a.system = 'click-ring-v2'; save(); return a;
}
route('POST', '/api/projects/:id/input-overlay', async (req, { id: pid }) => {
  const { events = [], bounds, recStart, pauses = [], region, showTyping = false } = await readJson(req);
  if (!bounds?.w || !recStart) return [400, { error: 'Dados de gravação incompletos' }];
  const p = loadProject(pid);
  const tl = t => { if (pauses.some(([a, b]) => t >= a && t <= b)) return null; return (t - recStart - pauses.filter(([, b]) => b < t).reduce((s2, [a, b]) => s2 + (b - a), 0)) / 1000; };
  const ring = await clickRingAsset();
  const ct = { id: id(), kind: 'video', name: 'Cliques', clips: [] }, kt = { id: id(), kind: 'text', name: 'Teclas', clips: [] };
  for (const e of events.filter(e => e.type === 'click')) {
    const t = tl(e.t); if (t == null || t < 0) continue;
    let u = (e.x - bounds.x) / bounds.w, v = (e.y - bounds.y) / bounds.h;
    if (region) { u = (u - region.x) / region.w; v = (v - region.y) / region.h; }
    if (u < 0 || u > 1 || v < 0 || v > 1) continue; // clique fora da área gravada
    ct.clips.push({ id: id(), assetId: ring.id, start: Math.max(0, t - 0.05), in: 0, out: 0.6, fit: 'fit', transform: { scale: 0.09, x: u - 0.5, y: v - 0.5 }, transition: { type: 'zoom', dur: 0.25 }, fadeOut: 0.3, opacity: e.button === 'right' ? 0.6 : 1 });
  }
  // teclas: atalhos sempre; texto escrito só se pedido (privacidade)
  let cur = null;
  for (const e of events.filter(e => e.type === 'key')) {
    const t = tl(e.t); if (t == null || t < 0) continue;
    if (!e.shortcut && !showTyping) continue;
    const label = e.shortcut ? `${e.mods} ${e.key}`.trim() : e.key === 'Espaço' ? ' ' : e.key;
    if (!e.shortcut && cur && !cur.shortcut && t - cur.end < 0.9 && cur.text.length < 30) { cur.text += label.length === 1 ? label.toLowerCase() : ` ${label} `; cur.end = t; cur.clip.dur = t - cur.clip.start + 1.2; continue; }
    const clip = { id: id(), start: t, dur: 1.4, text: label.length === 1 && !e.shortcut ? label.toLowerCase() : label, style: { size: 54, weight: 'bold', box: true, boxColor: '#000000C8' }, pos: { x: 0.5, y: 0.9 }, anim: 'pop' };
    cur = { shortcut: e.shortcut, text: clip.text, end: t, clip }; Object.defineProperty(cur, 'text', { get: () => clip.text, set: v => { clip.text = v; } });
    kt.clips.push(clip);
  }
  for (let i = 1; i < kt.clips.length; i++) { const a = kt.clips[i - 1], b = kt.clips[i]; if (a.start + a.dur > b.start) a.dur = Math.max(0.3, b.start - a.start); }
  if (ct.clips.length) p.tracks.splice(p.tracks.map(t => t.kind).lastIndexOf('video') + 1, 0, ct);
  if (kt.clips.length) p.tracks.unshift(kt);
  saveProject(p, true); audit('input-overlay', `${ct.clips.length} cliques, ${kt.clips.length} teclas`);
  return { clicks: ct.clips.length, keys: kt.clips.length };
});
route('POST', '/api/projects/:id/apply-brand', async (req, { id: pid }) => { const { brandId } = await readJson(req); const b = state.brands[brandId]; if (!b) return [404, { error: 'Marca não encontrada' }]; const p = applyBrand(loadProject(pid), b); saveProject(p, true); audit('brand', `${b.name} → ${p.name}`); return p; });

// --- marcas
route('GET', '/api/brands', () => Object.values(state.brands));
route('POST', '/api/brands', async req => { const b = await readJson(req); const br = { id: id(), name: 'Nova marca', colors: ['#FFFFFF', '#F5B83D'], captionStyle: 'bold', logoPos: 'tr', logoScale: 0.12, musicVolume: 0.35, vocabulary: '', ...b }; state.brands[br.id] = br; save(); return br; });
route('PUT', '/api/brands/:id', async (req, { id: bid }) => { const b = await readJson(req); state.brands[bid] = { ...state.brands[bid], ...b, id: bid }; save(); return state.brands[bid]; });
route('DELETE', '/api/brands/:id', (_, { id: bid }) => { delete state.brands[bid]; save(); return { ok: true }; });
route('POST', '/api/brands/:id/apply', async (req, { id: bid }) => { const { projectIds } = await readJson(req); const b = state.brands[bid]; for (const pid of projectIds) { const p = applyBrand(loadProject(pid), b); saveProject(p, true); } audit('brand-batch', `${b.name} → ${projectIds.length} projetos`); return { ok: true }; });

// --- conversor
// Pasta de destino escolhida no Mac (só na própria app; quem entra pela rede local não escreve no disco do dono)
function saveDirFor(req, dir) {
  if (!dir || req.remote) return null;
  try { return path.isAbsolute(dir) && fs.statSync(dir).isDirectory() ? dir : null; } catch { return null; }
}
route('POST', '/api/convert', async req => {
  const b = await readJson(req);
  if (!PRESETS[b.preset]) return [400, { error: 'Escolhe um formato de saída' }];
  const ids = Array.isArray(b.assetIds) ? b.assetIds : [];
  const bad = ids.map(aid => [getAsset(aid), cannotConvert(getAsset(aid), b.preset)]).filter(([, why]) => why);
  if (!ids.length || bad.length === ids.length) return [400, { error: bad[0]?.[1] || 'Escolhe pelo menos um ficheiro' }];
  const saveDir = saveDirFor(req, b.saveDir);
  if (b.saveDir && !saveDir) return [400, { error: 'Não encontrei a pasta de destino' }];
  const { saveDir: _sd, ...options } = b.options || {};
  const jobs = ids.filter(aid => !cannotConvert(getAsset(aid), b.preset)).map(aid => addJob('convert', `${PRESETS[b.preset].label} · ${getAsset(aid).name}`, { assetId: aid }, { ...options, preset: b.preset, saveDir }));
  return { jobs, skipped: bad.map(([a, why]) => ({ name: a?.name, why })) };
});
route('POST', '/api/join', async req => {
  const b = await readJson(req);
  const saveDir = saveDirFor(req, b.saveDir);
  if (b.saveDir && !saveDir) return [400, { error: 'Não encontrei a pasta de destino' }];
  return addJob('join', `Unir ${b.assetIds.length} ficheiros`, {}, { assetIds: b.assetIds, saveDir });
});
route('POST', '/api/jobs/:id/reveal', (req, { id: jid }) => {
  const f = state.jobs[jid]?.savedTo;
  if (req.remote || !f || !fs.existsSync(f)) return [404, { error: 'Ficheiro já não está na pasta' }];
  execFile('open', ['-R', f]); return { ok: true };
});

// --- tarefas
route('GET', '/api/jobs', () => Object.values(state.jobs).sort((a, b) => b.createdAt - a.createdAt).slice(0, 200));
route('GET', '/api/jobs/:id', (_, { id: jid }) => state.jobs[jid] || [404, { error: 'não encontrado' }]);
route('POST', '/api/jobs/:id/cancel', (_, { id: jid }) => { const j = state.jobs[jid]; if (active.has(jid)) active.get(jid).abort(); else if (j?.status === 'queued') { j.status = 'cancelled'; dropSnapshot(j); save(); } return { ok: true }; });
route('DELETE', '/api/jobs/:id', (_, { id: jid }) => {
  const j = state.jobs[jid]; if (!j) return [404, { error: 'não encontrado' }];
  if (j.status === 'running') return [409, { error: 'Cancela primeiro' }];
  for (const f of [j.output, ...(j.extras || [])].filter(Boolean)) fs.rmSync(path.join(DIRS.outputs, f), { recursive: true, force: true });
  delete state.jobs[jid]; save(); return { ok: true };
});
route('GET', '/api/jobs/:id/download', (_, { id: jid }, req, res) => {
  const j = state.jobs[jid]; const file = new URL(req.url, 'http://x').searchParams.get('f') || j?.output;
  if (!j || !file || ![j.output, ...(j.extras || [])].includes(file)) return [404, { error: 'Sem ficheiro' }];
  const full = path.join(DIRS.outputs, file);
  if (fs.statSync(full).isDirectory()) return { folder: full };
  const base = (j.clipName || j.projectName || getAsset(j.assetId)?.name || 'nulls').replace(/\.[^.]+$/, '');
  serveFile(req, res, full, `${base}_Nulls${j.height ? '_' + j.height + 'p' : ''}${file.endsWith('-capa.jpg') ? '_capa' : ''}${path.extname(file)}`);
});


// ---------- equipa ----------
const SESSION_DAYS = 14;
function lanAddresses(port) { return Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => `http://${i.address}:${port}`); }
route('GET', '/api/me', req => req.user ? { user: publicUser(req.user), remote: !!req.remote } : [401, { error: 'Sessão necessária' }]);
route('POST', '/api/login', async (req, _, __, res) => {
  const { email, password } = await readJson(req);
  const u = Object.values(state.users).find(x => x.email?.toLowerCase() === String(email || '').toLowerCase() && !x.disabled);
  if (!u || !checkPassword(u, password)) { await new Promise(r => setTimeout(r, 600)); return [401, { error: 'Email ou palavra-passe errados' }]; }
  const t = token(); state.sessions[t] = { userId: u.id, exp: Date.now() + SESSION_DAYS * 864e5 }; save();
  currentUser = u; audit('login', u.email);
  res.setHeader('set-cookie', `nulls_s=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}`);
  return { user: publicUser(u) };
});
route('POST', '/api/logout', (req, _, __, res) => { const t = parseCookies(req).nulls_s; if (t) { delete state.sessions[t]; save(); } res.setHeader('set-cookie', 'nulls_s=; Path=/; Max-Age=0'); return { ok: true }; });
route('GET', '/api/users', () => Object.values(state.users).map(u => ({ ...publicUser(u), disabled: !!u.disabled, createdAt: u.createdAt })));
route('POST', '/api/users', async req => {
  const b = await readJson(req);
  if (!b.email || !b.password || String(b.password).length < 8) return [400, { error: 'Email e palavra-passe (mín. 8 caracteres) obrigatórios' }];
  if (Object.values(state.users).some(u => u.email.toLowerCase() === b.email.toLowerCase())) return [409, { error: 'Já existe uma conta com esse email' }];
  const u = { id: id(), name: b.name || b.email, email: b.email, role: ROLES[b.role] ? b.role : 'editor', createdAt: Date.now(), ...hashPassword(b.password) };
  state.users[u.id] = u; save(); audit('user-add', `${u.email} (${u.role})`); return publicUser(u);
});
route('PUT', '/api/users/:id', async (req, { id: uidp }) => {
  const u = state.users[uidp]; if (!u) return [404, { error: 'não encontrado' }]; const b = await readJson(req);
  if (b.name) u.name = b.name; if (ROLES[b.role]) u.role = b.role; if ('disabled' in b) u.disabled = !!b.disabled;
  if (b.password) { if (String(b.password).length < 8) return [400, { error: 'Mínimo 8 caracteres' }]; Object.assign(u, hashPassword(b.password)); }
  if (b.disabled || b.password) for (const [t, se] of Object.entries(state.sessions)) if (se.userId === u.id) delete state.sessions[t]; // termina sessões
  save(); audit('user-edit', u.email); return publicUser(u);
});
route('DELETE', '/api/users/:id', (_, { id: uidp }) => { const u = state.users[uidp]; if (!u) return [404, { error: 'não encontrado' }]; delete state.users[uidp]; for (const w of Object.values(state.workspaces)) w.members = (w.members || []).filter(m => m.userId !== uidp); for (const [t, se] of Object.entries(state.sessions)) if (se.userId === uidp) delete state.sessions[t]; save(); audit('user-del', u.email); return { ok: true }; });
route('GET', '/api/workspaces', req => Object.values(state.workspaces).filter(w => req.user.owner || req.user.role === 'admin' || workspaceRole(state, req.user, w.id)).map(w => ({ ...w, myRole: workspaceRole(state, req.user, w.id) })));
route('POST', '/api/workspaces', async req => { const b = await readJson(req); const w = { id: id(), name: b.name || 'Novo espaço', parentId: b.parentId && state.workspaces[b.parentId] ? b.parentId : null, members: [], createdAt: Date.now() }; state.workspaces[w.id] = w; save(); audit('workspace-add', w.name); return w; });
route('PUT', '/api/workspaces/:id', async (req, { id: wid }) => { const w = state.workspaces[wid]; if (!w) return [404, { error: 'não encontrado' }]; const b = await readJson(req); if (b.name) w.name = b.name; if ('parentId' in b) w.parentId = b.parentId && b.parentId !== wid ? b.parentId : null; if (Array.isArray(b.members)) w.members = b.members.filter(m => state.users[m.userId] && ROLES[m.role]).map(m => ({ userId: m.userId, role: m.role })); save(); audit('workspace-edit', w.name); return w; });
route('DELETE', '/api/workspaces/:id', (_, { id: wid }) => { const w = state.workspaces[wid]; if (!w) return [404, { error: 'não encontrado' }]; delete state.workspaces[wid]; for (const o of Object.values(state.workspaces)) if (o.parentId === wid) o.parentId = null; save(); audit('workspace-del', w.name); return { ok: true }; });
route('GET', '/api/lan', () => ({ ...state.settings.lan, running: !!lanServer, urls: lanServer ? lanAddresses(state.settings.lan.port) : [] }));
route('PUT', '/api/lan', async req => { const b = await readJson(req); state.settings.lan = { enabled: !!b.enabled, port: Number(b.port) || 4421 }; save(); await syncLan(); audit('lan', b.enabled ? 'ligado' : 'desligado'); return { ...state.settings.lan, running: !!lanServer, urls: lanServer ? lanAddresses(state.settings.lan.port) : [] }; });

// estado de revisão e comentários
const STATUS = { draft: 'Rascunho', review: 'Em revisão', changes: 'Alterações pedidas', approved: 'Aprovado' };
function setStatus(pid, status, who, note) {
  const p = loadProject(pid); if (!STATUS[status]) throw new Error('Estado inválido');
  p.status = status; (p.reviewLog ||= []).push({ t: Date.now(), status, who, note: note || '' });
  if (note) (p.comments ||= []).push({ id: id(), t: 0, text: `[${STATUS[status]}] ${note}`, author: who, createdAt: Date.now(), resolved: status === 'approved' });
  saveProject(p); audit('status', `${p.name}: ${STATUS[status]} (${who})`); return p;
}
route('POST', '/api/projects/:id/status', async (req, { id: pid }) => { const b = await readJson(req); return setStatus(pid, b.status, req.user.name, b.note); });
route('POST', '/api/projects/:id/comments', async (req, { id: pid }) => {
  const b = await readJson(req); if (!String(b.text || '').trim()) return [400, { error: 'Comentário vazio' }];
  const p = loadProject(pid); const c = { id: id(), t: Number(b.t) || 0, text: String(b.text).slice(0, 2000), author: req.user.name, createdAt: Date.now(), resolved: false };
  (p.comments ||= []).push(c); saveProject(p); return c;
});
// links de revisão (revogáveis, com prazo)
route('GET', '/api/projects/:id/shares', (_, { id: pid }) => Object.values(state.shares).filter(sh => sh.projectId === pid).map(sh => ({ ...sh, active: !sh.revoked && (!sh.expiresAt || sh.expiresAt > Date.now()) })));
route('POST', '/api/projects/:id/shares', async (req, { id: pid }) => {
  const b = await readJson(req); const p = loadProject(pid);
  const sh = { token: token(), projectId: pid, canApprove: !!b.canApprove, createdBy: req.user.name, createdAt: Date.now(), expiresAt: b.days ? Date.now() + Number(b.days) * 864e5 : null, revoked: false };
  state.shares[sh.token] = sh; save(); audit('share', `${p.name}${sh.canApprove ? ' (pode aprovar)' : ''}`);
  if (!lastExport(pid)) addJob('export', `Exportar para revisão · ${p.name}`, { projectId: pid, projectName: p.name }, { preset: { codec: 'h264', height: Math.min(p.height, 1080), loudness: -16, cover: true, subtitles: false } });
  if ((p.status || 'draft') === 'draft') setStatus(pid, 'review', req.user.name);
  return { ...sh, path: `/review/${sh.token}` };
});
route('DELETE', '/api/shares/:token', (_, { token: tk }) => { const sh = state.shares[tk]; if (!sh) return [404, { error: 'não encontrado' }]; sh.revoked = true; save(); audit('share-revoke', state.projects[sh.projectId]?.name); return { ok: true }; });
function lastExport(pid) { return Object.values(state.jobs).filter(j => j.type === 'export' && j.projectId === pid && j.status === 'done' && j.output && fs.existsSync(path.join(DIRS.outputs, j.output))).sort((a, b) => b.finishedAt - a.finishedAt)[0]; }
function shareFor(tk) { const sh = state.shares[tk]; if (!sh || sh.revoked || (sh.expiresAt && sh.expiresAt < Date.now()) || !state.projects[sh.projectId]) return null; return sh; }
route('GET', '/api/review/:token', (_, { token: tk }) => {
  const sh = shareFor(tk); if (!sh) return [404, { error: 'Este link de revisão não existe, expirou ou foi revogado.' }];
  const p = loadProject(sh.projectId); const ex = lastExport(sh.projectId);
  const pending = Object.values(state.jobs).some(j => j.type === 'export' && j.projectId === sh.projectId && ['queued', 'running'].includes(j.status));
  return { name: p.name, status: p.status || 'draft', statusLabel: STATUS[p.status || 'draft'], canApprove: sh.canApprove, video: ex ? `/api/review/${tk}/video` : null, exportedAt: ex?.finishedAt || null, pending, width: p.width, height: p.height,
    comments: (p.comments || []).map(c => ({ id: c.id, t: c.t, text: c.text, author: c.author, createdAt: c.createdAt, resolved: c.resolved })), log: p.reviewLog || [] };
});
route('GET', '/api/review/:token/video', (_, { token: tk }, req, res) => { const sh = shareFor(tk); const ex = sh && lastExport(sh.projectId); if (!ex) return [404, { error: 'não encontrado' }]; serveFile(req, res, path.join(DIRS.outputs, ex.output)); });
route('POST', '/api/review/:token/comment', async (req, { token: tk }) => {
  const sh = shareFor(tk); if (!sh) return [404, { error: 'Link inválido' }]; const b = await readJson(req);
  const name = String(b.name || '').trim().slice(0, 60) || 'Revisor convidado'; const text = String(b.text || '').trim().slice(0, 2000); if (!text) return [400, { error: 'Comentário vazio' }];
  const p = loadProject(sh.projectId); (p.comments ||= []).push({ id: id(), t: Number(b.t) || 0, text, author: `${name} (link)`, createdAt: Date.now(), resolved: false }); saveProject(p);
  currentUser = { name: `${name} (link)` }; audit('review-comment', p.name); return { ok: true };
});
route('POST', '/api/review/:token/status', async (req, { token: tk }) => {
  const sh = shareFor(tk); if (!sh?.canApprove) return [403, { error: 'Este link não permite aprovar' }]; const b = await readJson(req);
  if (!['approved', 'changes'].includes(b.status)) return [400, { error: 'Estado inválido' }];
  const name = String(b.name || '').trim().slice(0, 60) || 'Revisor convidado'; currentUser = { name: `${name} (link)` };
  setStatus(sh.projectId, b.status, `${name} (link)`, String(b.note || '').slice(0, 2000)); return { ok: true };
});
route('GET', '/review/:token', (_, __, req, res) => serveFile(req, res, path.join(ROOT, 'public', 'review.html')));



// --- IA criativa
route('GET', '/api/ai/status', async () => ({ ...(await generatorStatus()), comfy: await comfyStatus(state.settings.comfyUrl), minimaxKey: !!(await getMinimaxKey()), llm: await ollamaModel(state.settings.llmModel), embeddings: !!(await embed(['x']).catch(() => null)) }));
route('POST', '/api/ai/image', async req => { const b = await readJson(req); if (!String(b.prompt || '').trim()) return [400, { error: 'Descreve a imagem' }]; return addJob('imagegen', `Gerar imagem · ${b.prompt.slice(0, 30)}`, {}, b); });
route('POST', '/api/ai/describe', async req => { const b = await readJson(req); return addJob('describe', 'Descrever biblioteca (IA visual)', {}, b); });
route('GET', '/api/ai/broll', async req => { const q = new URL(req.url, 'http://x').searchParams.get('q') || ''; if (!q.trim()) return []; return (await searchBroll(q, { k: 12 })).map(({ a, score }) => ({ ...pubAsset(a), score: Math.round(score * 100) / 100 })); });
// Assistente de edição: o modelo local escolhe ações do catálogo; sem modelo (ou se falhar), as regras em português.
route('POST', '/api/assistant', async req => {
  const b = await readJson(req); const msg = String(b.message || '').trim().slice(0, 1200);
  if (!msg) return [400, { error: 'Escreve o que queres fazer' }];
  const rules = ruleIntents(msg);
  const model = b.useAI === false ? null : await ollamaModel(state.settings.llmModel).catch(() => null);
  if (!model) return { engine: 'regras', reply: rules.length ? 'Fiz isto com as regras locais (o Ollama não está ativo).' : 'Sem o Ollama ativo só percebo pedidos simples, como «põe legendas», «transições suaves», «efeito chuva» ou «formato vertical».', actions: rules };
  const system = `És o assistente de edição do Nulls, um editor de vídeo. Escreve em português de Portugal (nunca do Brasil: «ecrã», «utilizador», «guardar»).
Recebes o estado do projeto e um pedido. Escolhe ações SÓ deste catálogo e devolve JSON {"reply":"frase curta a dizer o que vais fazer","actions":[{"op":"…",…}]}.
Não inventes ficheiros, músicas ou clips que não existem. Se o pedido não se faz com o catálogo, devolve "actions":[] e explica em "reply" o que o utilizador pode fazer à mão.
Tempos em segundos. Catálogo:
${catalogText()}`;
  const user = `${String(b.summary || '').slice(0, 4000)}\n\nHistórico recente:\n${(Array.isArray(b.history) ? b.history.slice(-6) : []).map(h => `${h.role === 'user' ? 'Utilizador' : 'Assistente'}: ${String(h.text || '').slice(0, 300)}`).join('\n')}\n\nPedido: ${msg}`;
  try {
    const r = await askLLM(model, system, user, { timeout: 90000 });
    const actions = validateActions(r?.actions);
    return { engine: model, reply: String(r?.reply || '').slice(0, 600) || (actions.length ? 'Feito.' : 'Não encontrei uma ação para isso.'), actions: actions.length ? actions : rules };
  } catch (e) {
    return { engine: 'regras', reply: `O modelo local falhou (${String(e.message || e).slice(0, 80)}); usei as regras.`, actions: rules };
  }
});
route('POST', '/api/ai/story', async req => { const b = await readJson(req); if (!String(b.prompt || '').trim()) return [400, { error: 'Escreve o tema do vídeo' }]; return addJob('storyvideo', `Vídeo a partir de texto · ${b.prompt.slice(0, 30)}`, {}, b); });
route('POST', '/api/ai/motion', async req => {
  const b = await readJson(req);
  if (!String(b.prompt || '').trim() && !b.url && !b.folder && !b.storyboard) return [400, { error: 'Escreve o tema, um endereço ou escolhe uma pasta' }];
  if (b.url && !/^https?:\/\/[^\s]+$/i.test(b.url)) return [400, { error: 'O endereço tem de começar por http:// ou https://' }];
  if (b.folder && (!path.isAbsolute(b.folder) || (await fs.promises.stat(b.folder).catch(() => null))?.isDirectory() !== true)) return [400, { error: 'Pasta não encontrada' }];
  if (!canRenderScenes()) return [400, { error: 'Os vídeos em motion design precisam da app Nulls.' }];
  const what = b.url ? new URL(b.url).hostname : b.folder ? path.basename(b.folder) : String(b.prompt || 'guião').slice(0, 30);
  return addJob('motionvideo', `Motion design · ${what}`, {}, b);
});


// --- geração de vídeo
route('GET', '/api/videogen/status', async () => ({ comfy: { url: state.settings.comfyUrl, ...(await comfyStatus(state.settings.comfyUrl)) }, minimax: { hasKey: !!(await getMinimaxKey()), models: Object.entries(MINIMAX_MODELS).map(([id, m]) => ({ id, ...m })) },
  workflows: [DEFAULT_IMG_WF, ...Object.values(state.comfyWorkflows)].map(w => ({ id: w.id, name: w.name, kind: w.kind, placeholders: w.placeholders, autoPrompt: w.autoPrompt, nodes: w.nodes?.length })) }));
route('PUT', '/api/videogen/minimax-key', async req => { const { key } = await readJson(req); const k = String(key || '').trim(); if (k && k.length < 20) return [400, { error: 'Essa chave parece incompleta.' }]; await setMinimaxKey(k || null); audit('minimax-key', k ? 'guardada' : 'removida'); return { hasKey: !!k }; });
route('POST', '/api/videogen/workflows', async req => { const b = await readJson(req); try { const a = analyseWorkflow(b.json); const w = { id: id(), name: String(b.name || 'Workflow').slice(0, 60), kind: ['image', 'audio', 'v2v'].includes(b.kind) ? b.kind : 'video', ...a, createdAt: Date.now() }; state.comfyWorkflows[w.id] = w; save(); audit('comfy-workflow', w.name); return { id: w.id, name: w.name, kind: w.kind, placeholders: w.placeholders, autoPrompt: w.autoPrompt }; } catch (e) { return [400, { error: e.message }]; } });
route('DELETE', '/api/videogen/workflows/:id', (_, { id: wid }) => { delete state.comfyWorkflows[wid]; save(); return { ok: true }; });
route('POST', '/api/videogen', async req => {
  const b = await readJson(req); b.prompt = String(b.prompt || '');
  const wfk = b.provider !== 'minimax' ? comfyWorkflow(b.workflowId)?.kind : null;
  if (wfk === 'v2v' && !getAsset(b.videoId)) return [400, { error: 'Escolhe o vídeo de entrada.' }];
  if (wfk !== 'v2v' && !b.prompt.trim()) return [400, { error: wfk === 'audio' ? 'Descreve o som' : 'Descreve o vídeo' }];
  if (b.provider === 'minimax' && !(await getMinimaxKey())) return [400, { error: 'Guarda primeiro a chave da API da MiniMax em Definições.' }];
  if (b.provider !== 'minimax' && !comfyWorkflow(b.workflowId)) return [400, { error: 'Escolhe um workflow do ComfyUI.' }];
  if (b.imageId && !b.ratio) { const a = getAsset(b.imageId); if (a?.info?.width) b.ratio = nearestRatio(a.info.displayWidth, a.info.height); }
  return addJob('videogen', `${wfk === 'audio' ? 'Gerar som' : wfk === 'v2v' ? 'Vídeo → vídeo' : 'Gerar vídeo'} (${b.provider === 'minimax' ? b.model || 'MiniMax-H3' : 'ComfyUI'}) · ${(b.prompt || getAsset(b.videoId)?.name || '').slice(0, 30)}`, {}, b);
});

// --- discos
route('GET', '/api/disc', async () => { const vols = await scanVolumes(); return { ...(await driveStatus()), volumes: vols.map(v => ({ ...v, titles: v.type === 'dvd' ? dvdTitles(v.path).map(t => ({ id: t.id, size: t.size })) : undefined })), dvdauthor: hasDvdauthor() }; });
route('POST', '/api/disc/create', async req => { const b = await readJson(req); const labels = { dvd: 'DVD-Video', audiocd: 'CD de áudio', data: 'Disco de dados' }; return addJob('disc', `${labels[b.kind] || 'Disco'}${b.burnNow ? ' (gravar)' : ''} · ${b.assetIds.length} ficheiro(s)`, {}, b); });
route('POST', '/api/disc/burn', async req => { const { jobId } = await readJson(req); const j = state.jobs[jobId]; if (!j?.result) return [404, { error: 'Disco não encontrado' }]; const dir = path.join(DIRS.outputs, j.output); return addJob('burn', `Gravar disco · ${j.label}`, {}, { iso: j.result.iso ? path.join(dir, j.result.iso) : null, folder: path.join(dir, j.result.folder), audio: j.params.kind === 'audiocd' }); });
route('POST', '/api/disc/import', async req => { const b = await readJson(req); if (!String(b.path || '').startsWith('/Volumes/')) return [400, { error: 'Caminho de disco inválido' }]; return addJob('discimport', `Importar ${{ dvd: 'DVD', bluray: 'Blu-ray', audiocd: 'CD' }[b.type]} · ${path.basename(b.path)}`, {}, b); });
route('POST', '/api/jobs/:id/to-library', async (_, { id: jid }) => { const j = state.jobs[jid]; const f = j?.output && path.join(DIRS.outputs, j.output); if (!f || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return [404, { error: 'Sem ficheiro' }]; const dest = path.join(DIRS.media, `${jid}${path.extname(f)}`); fs.copyFileSync(f, dest); const a = await importFile(dest, { name: `${(j.projectName || j.clipName || j.label).replace(/[\/\\]/g, '-')}${path.extname(f)}`, source: 'export' }); return pubAsset(a); });

// --- ficheiros
route('GET', '/files/:dir/:name', (_, { dir, name }, req, res) => { if (!['previews', 'outputs'].includes(dir) || !/^[\w.-]+$/.test(name)) return [404, 'não encontrado']; serveFile(req, res, path.join(DIRS[dir], name)); });

const PUBLIC_REMOTE = /^\/(login\.html|styles\.css|review\.html|js\/(login|review)\.js|favicon)/;
// Pedidos locais entram como o dono, por isso só se aceitam vindos da própria app ou de programas deste Mac.
// Uma página web aberta no browser não pode usar a API: o Host tem de ser o endereço local (contra DNS rebinding)
// e a origem, quando o browser a indica, tem de ser a própria app (contra pedidos de outros sites).
function localRequestAllowed(req, p) {
  const port = server.address()?.port;
  const own = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!own.includes(String(req.headers.host || '').toLowerCase())) return false;
  const origin = req.headers.origin;
  if (origin !== undefined && !own.some(h => origin.toLowerCase() === `http://${h}`)) return false;
  const site = req.headers['sec-fetch-site'];
  if (site === undefined || site === 'same-origin' || site === 'none') return true;
  // abrir uma página da app a partir de um link noutro site é inofensivo; a API e os ficheiros não
  return req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate' && !p.startsWith('/api/') && !p.startsWith('/files/');
}
async function handle(req, res, remote) {
  const url = new URL(req.url, 'http://x'); const p = decodeURIComponent(url.pathname);
  // identidade: localmente é o dono; na rede local é preciso sessão (exceto login e links de revisão)
  req.remote = remote;
  if (!remote && !localRequestAllowed(req, p)) return send(res, 403, { error: 'Pedido recusado: só a app Nulls e programas deste Mac podem usar a API local' });
  if (!remote) req.user = OWNER;
  else { const se = state.sessions[parseCookies(req).nulls_s]; const u = se && se.exp > Date.now() && state.users[se.userId]; req.user = u && !u.disabled ? u : null; }
  currentUser = req.user;
  try {
    for (const r of routes) {
      if (r.method !== req.method && !(r.method === 'GET' && req.method === 'HEAD')) continue;
      const m = p.match(r.re); if (!m) continue;
      const params = m.groups || {};
      if (params.id && !okId(params.id)) return send(res, 400, { error: 'id inválido' });
      if (remote) {
        const need = routeNeed(req.method, p);
        if (need !== 'public') {
          if (!req.user) return send(res, 401, { error: 'Sessão necessária' });
          if (need === 'admin' && req.user.role !== 'admin') return send(res, 403, { error: 'Só administradores' });
          const pm = p.match(/^\/api\/projects\/([a-f0-9]{12})/);
          if (pm && state.projects[pm[1]]) { const role = projectRole(state, req.user, state.projects[pm[1]]); if (!atLeast(role, need)) return send(res, 403, { error: role ? 'O teu papel neste projeto não permite esta ação' : 'Sem acesso a este projeto' }); }
          else if (!atLeast(req.user.role, need)) return send(res, 403, { error: 'O teu papel não permite esta ação' });
        }
      }
      const out = await r.fn(req, params, req, res);
      if (res.headersSent || out === undefined) return;
      if (Array.isArray(out) && typeof out[0] === 'number') return send(res, out[0], out[1]);
      return send(res, 200, out);
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (remote && !req.user && !PUBLIC_REMOTE.test(p)) { res.writeHead(302, { location: '/login.html' }); return res.end(); }
      const f = path.normalize(path.join(ROOT, 'public', p === '/' ? 'index.html' : p));
      if (!f.startsWith(path.join(ROOT, 'public'))) return send(res, 403, 'proibido');
      return serveFile(req, res, f);
    }
    send(res, 404, { error: 'não encontrado' });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: e.message });
  }
}

// ---------- áudio avançado: sincronização, ritmo ----------
route('POST', '/api/sync', async req => {
  const b = await readJson(req); const A = getAsset(b.refId), B = getAsset(b.otherId);
  if (!A?.info?.audio || !B?.info?.audio) return [400, { error: 'Os dois ficheiros precisam de ter som.' }];
  const r = await syncOffset(A.path, B.path, { maxSeconds: 900 });
  audit('sync', `${B.name} → ${A.name}: ${r.offset}s`);
  return r;
});
route('POST', '/api/assets/:id/beats', async (_, { id: aid }) => {
  const a = getAsset(aid); if (!a?.info?.audio) return [400, { error: 'Este ficheiro não tem som.' }];
  if (!a.beats) { try { a.beats = await detectBeats(a.path); } catch (e) { return [400, { error: e.message }]; } save(); }
  return a.beats;
});

// ---------- seguimento de objetos (Vision) ----------
route('POST', '/api/assets/:id/objtrack', async (req, { id: aid }) => {
  const a = getAsset(aid); if (a?.kind !== 'video') return [400, { error: 'Só em vídeos.' }];
  const b = await readJson(req); const bx = b.box || {};
  if (![bx.x, bx.y, bx.w, bx.h].every(Number.isFinite) || bx.w < 0.01 || bx.h < 0.01) return [400, { error: 'Desenha uma caixa à volta do objeto.' }];
  return addJob('objtrack', `Seguir objeto · ${a.name}`, { assetId: aid }, { t0: Math.max(0, Number(b.t0) || 0), t1: Math.min(a.info.duration, Number(b.t1) || a.info.duration), box: bx, name: String(b.name || 'Objeto').slice(0, 40) });
});
route('GET', '/api/assets/:id/objtrack/:tid', (_, { id: aid, tid }) => getAsset(aid)?.objTracks?.[tid] || [404, { error: 'não encontrado' }]);
route('DELETE', '/api/assets/:id/objtrack/:tid', (_, { id: aid, tid }) => { const a = getAsset(aid); if (a?.objTracks) delete a.objTracks[tid]; save(); return { ok: true }; });
runners.objtrack = async (job, { signal, progress }) => {
  const a = getAsset(job.assetId); const { t0, t1, box } = job.params;
  const rate = Math.min(15, Math.max(5, Math.round(a.info.fps / 2)));
  const json = await new Promise((resolve, reject) => {
    const p = spawn(BIN.helper, ['trackobj', a.path, String(t0), String(t1), String(box.x), String(box.y), String(box.w), String(box.h), String(rate)], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    signal.addEventListener('abort', () => p.kill('SIGKILL'));
    p.stdout.on('data', d => out += d);
    p.stderr.on('data', d => { err += d; const m = String(d).match(/p ([\d.]+)/g); if (m) progress(Number(m[m.length - 1].slice(2))); });
    p.on('error', reject);
    p.on('close', c => c === 0 ? resolve(out) : reject(new Error('Seguimento falhou: ' + err.replace(/p [\d.]+\n/g, '').slice(0, 300))));
  });
  const { samples } = JSON.parse(json);
  if (samples.length < 2) throw new Error('Não consegui seguir o objeto. Experimenta uma caixa mais justa à volta de algo com textura.');
  const tid = id(); (a.objTracks ||= {})[tid] = { name: job.params.name, t0, t1: samples[samples.length - 1].t, samples, createdAt: Date.now() };
  save(); audit('objtrack', `${a.name}: ${job.params.name}`);
  const lost = samples[samples.length - 1].t < t1 - 0.5;
  return { trackId: tid, samples: samples.length, until: samples[samples.length - 1].t, lost };
};

// ---------- multicâmara ----------
route('POST', '/api/multicam', async req => {
  const b = await readJson(req); const list = (b.assetIds || []).map(getAsset).filter(Boolean);
  if (list.filter(a => a.kind === 'video').length < 2) return [400, { error: 'Escolhe pelo menos dois vídeos (ângulos).' }];
  if (!list.some(a => a.info?.audio)) return [400, { error: 'Pelo menos um ficheiro tem de ter som para sincronizar.' }];
  return addJob('multicam', `Multicâmara · ${list.length} ficheiros`, {}, { assetIds: list.map(a => a.id), audioId: b.audioId || null, name: b.name || 'Multicâmara' });
});
runners.multicam = async (job, { signal, progress }) => {
  const list = job.params.assetIds.map(getAsset).filter(Boolean);
  // referência: o áudio escolhido; senão um ficheiro só de áudio (gravador externo); senão o primeiro vídeo com som
  const ref = getAsset(job.params.audioId) || list.find(a => a.kind === 'audio') || list.find(a => a.info?.audio);
  const offsets = new Map([[ref.id, { offset: 0, confidence: 1 }]]);
  let i = 0;
  for (const a of list) {
    if (a.id === ref.id) continue;
    if (!a.info?.audio) { offsets.set(a.id, { offset: 0, confidence: 0 }); continue; }
    const r = await syncOffset(ref.path, a.path, { maxSeconds: 900, signal });
    offsets.set(a.id, r); progress(++i / list.length * 0.9);
  }
  // offset de cada ficheiro na linha de tempo: o instante t de A ↔ t + off na referência
  const minOff = Math.min(...[...offsets.values()].map(o => o.offset));
  const angles = list.filter(a => a.kind === 'video').map((a, k) => ({ assetId: a.id, offset: Math.round((offsets.get(a.id).offset - minOff) * 1000) / 1000, dur: a.info.duration, name: `Câmara ${k + 1}`, confidence: offsets.get(a.id).confidence }));
  const v0 = getAsset(angles[0].assetId).info, vertical = v0.height > v0.displayWidth;
  const p = newProject({ name: job.params.name, width: vertical ? 1080 : 1920, height: vertical ? 1920 : 1080, fps: Math.round(v0.fps) >= 50 ? 50 : Math.round(v0.fps) === 25 ? 25 : 30 });
  p.tracks = [
    { id: id(), kind: 'video', name: 'Programa (multicâmara)', multicam: true, clips: [] },
    { id: id(), kind: 'video', name: 'Vídeo 2', clips: [] },
    { id: id(), kind: 'text', name: 'Texto', clips: [] },
    { id: id(), kind: 'audio', name: 'Som principal', clips: ref.info?.audio ? [{ id: id(), assetId: ref.id, start: Math.round((offsets.get(ref.id).offset - minOff) * 1000) / 1000, in: 0, out: ref.info.duration }] : [] },
    { id: id(), kind: 'audio', name: 'Música', role: 'music', clips: [] },
  ];
  p.multicam = { angles, audioAssetId: ref.id, cuts: [{ t: 0, angle: 0 }], speakerAngles: {}, wide: null };
  rebuildProgram(p); saveProject(p, true); audit('multicam', `${p.name}: ${angles.length} ângulos`);
  return { projectId: p.id, angles: angles.map(a => ({ name: a.name, offset: a.offset, confidence: Math.round(a.confidence * 100) / 100 })), weak: angles.filter(a => a.confidence < 0.25).map(a => a.name) };
};

// ---------- pré-visualização renderizada (reprodução fluida, codificação por hardware) ----------
const previewKey = p => crypto.createHash('sha1').update(JSON.stringify({ ...p, name: 0, updatedAt: 0, comments: 0, markers: 0, reviewLog: 0, status: 0 })).digest('hex').slice(0, 16);
route('POST', '/api/projects/:id/preview-render', async (req, { id: pid }) => {
  const b = await readJson(req); const p = b.project || loadProject(pid); const key = previewKey(p);
  const name = `pv-${pid}-${key}.mp4`;
  if (fs.existsSync(path.join(DIRS.previews, name))) return { ready: true, url: `/files/previews/${name}`, key };
  const running = Object.values(state.jobs).find(j => j.type === 'previewrender' && j.params.key === key && ['queued', 'running'].includes(j.status));
  if (running) return { ready: false, jobId: running.id, key };
  const j = addJob('previewrender', `Pré-visualização · ${p.name}`, { projectId: pid }, { key, project: p });
  return { ready: false, jobId: j.id, key };
});
runners.previewrender = async (job, { signal, progress }) => {
  const p = job.params.project, pid = job.projectId;
  const out = path.join(DIRS.previews, `pv-${pid}-${job.params.key}.mp4`), tmp = out.replace('.mp4', '.part.mp4');
  const c = await buildComposition({ ...p, hdr: null }, getAsset, { out: tmp, cacheDir: path.join(DIRS.cache, 'proj-' + pid), preset: { height: Math.min(p.height, p.width > p.height ? 540 : 960), loudness: -16 }, fast: true });
  await ffmpeg(c.args, { duration: c.duration, onProgress: progress, signal });
  fs.renameSync(tmp, out);
  for (const f of fs.readdirSync(DIRS.previews).filter(f => f.startsWith(`pv-${pid}-`) && f !== path.basename(out)).slice(0, -2)) fs.rmSync(path.join(DIRS.previews, f), { force: true });
  delete job.params.project; // não guardar o projeto inteiro no histórico de tarefas
  return { url: `/files/previews/${path.basename(out)}`, key: job.params.key };
};

// ---------- efeitos sonoros ----------
const SFX_DIR = path.join(DATA, 'sfx');
route('GET', '/api/sfx', () => SFX.map(({ id: sid, name, cat, d }) => ({ id: sid, name, cat, dur: d, imported: Object.values(state.assets).find(a => a.sfx === sid && a.status !== 'deleted')?.id || null })));
route('GET', '/api/sfx/:sid/audio', async (_, { sid }, req, res) => { serveFile(req, res, await ensureSfx(SFX_DIR, sid)); });
route('POST', '/api/sfx/:sid/import', async (_, { sid }) => {
  const ex = Object.values(state.assets).find(a => a.sfx === sid && a.status !== 'deleted'); if (ex) return pubAsset(ex);
  const f = await ensureSfx(SFX_DIR, sid); const meta = SFX.find(x => x.id === sid);
  const dest = path.join(DIRS.media, `sfx-${sid}.wav`); fs.copyFileSync(f, dest);
  const a = await importFile(dest, { name: `${meta.name}.wav`, source: 'sfx' }); a.sfx = sid; a.tags = ['efeito sonoro', meta.cat]; save();
  return pubAsset(a);
});

// ---------- teleponto ----------
route('GET', '/api/prompter', () => state.prompter || { text: '', speed: 1, size: 44, mirror: false, follow: false });
route('PUT', '/api/prompter', async req => { const b = await readJson(req); state.prompter = { text: String(b.text || '').slice(0, 100000), speed: Math.min(4, Math.max(0.2, Number(b.speed) || 1)), size: Math.min(120, Math.max(20, Number(b.size) || 44)), mirror: !!b.mirror, follow: !!b.follow }; save(); return state.prompter; });

// ---------- cópias de segurança ----------
route('GET', '/api/backups', () => listBackups(DATA));
route('POST', '/api/backups', () => { clearTimeout(saveT); writeAtomic(STATE, JSON.stringify(state)); const n = createBackup(DATA, 'manual'); audit('backup', n); return { name: n }; });
route('POST', '/api/backups/:name/restore', (_, { name }) => {
  clearTimeout(saveT); writeAtomic(STATE, JSON.stringify(state));
  restoreBackup(DATA, name);
  const fresh = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  for (const k of Object.keys(state)) if (!['jobs', 'sessions'].includes(k)) delete state[k];
  Object.assign(state, { ...fresh, jobs: state.jobs, sessions: state.sessions });
  for (const k of ['users', 'workspaces', 'shares', 'comfyWorkflows', 'assets', 'projects', 'brands']) state[k] ||= {};
  state.audit ||= [];
  audit('restore-backup', name); save();
  return { ok: true };
});
setTimeout(() => { try { clearTimeout(saveT); writeAtomic(STATE, JSON.stringify(state)); dailyBackup(DATA); } catch (e) { console.error('cópia de segurança:', e.message); } }, 15000).unref();
setInterval(() => { try { dailyBackup(DATA); } catch { } }, 3600e3).unref();

// ---------- atualizações (GitHub Releases) ----------
const UPDATE_REPO = 'pixart-web/nulls';
const vnum = v => String(v).replace(/^v/, '').split('.').map(Number);
const newer = (a, b) => { const x = vnum(a), y = vnum(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) > (y[i] || 0)) return true; if ((x[i] || 0) < (y[i] || 0)) return false; } return false; };
let updateCache = null;
route('GET', '/api/update', async req => {
  const force = new URL(req.url, 'http://x').searchParams.has('force');
  if (!force && updateCache && Date.now() - updateCache.at < 6 * 3600e3) return updateCache.data;
  let data;
  try {
    const r = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'nulls-video-editor' }, signal: AbortSignal.timeout(8000) });
    if (r.status === 404) data = { current: VERSION, latest: null, available: false, note: 'Ainda não há versões publicadas.' };
    else if (!r.ok) throw new Error(`GitHub respondeu ${r.status}`);
    else {
      const j = await r.json(); const dmg = (j.assets || []).find(x => /\.dmg$/i.test(x.name));
      data = { current: VERSION, latest: j.tag_name.replace(/^v/, ''), available: newer(j.tag_name, VERSION), notes: String(j.body || '').slice(0, 4000), page: j.html_url, dmg: dmg ? { name: dmg.name, url: dmg.browser_download_url, size: dmg.size } : null, publishedAt: j.published_at };
    }
  } catch (e) { data = { current: VERSION, error: `Não consegui verificar: ${e.message}` }; }
  updateCache = { at: Date.now(), data }; return data;
});

const server = http.createServer((req, res) => handle(req, res, false));
server.requestTimeout = 0;
// acesso opcional pela rede local (equipa): servidor separado, sempre com autenticação
let lanServer = null;
async function syncLan() {
  const want = state.settings.lan?.enabled;
  if (lanServer && (!want || lanServer.address()?.port !== state.settings.lan.port)) { await new Promise(r => lanServer.close(r)); lanServer = null; }
  if (want && !lanServer) {
    if (!Object.values(state.users).length) { console.warn('rede local: sem contas criadas'); }
    const srv = http.createServer((req, res) => handle(req, res, true)); srv.requestTimeout = 0;
    await new Promise(resolve => { srv.once('error', e => { console.error('rede local:', e.message); resolve(); }); srv.listen(state.settings.lan.port, '0.0.0.0', () => { lanServer = srv; console.log(`Equipa: ${lanAddresses(state.settings.lan.port).join(', ')}`); resolve(); }); });
  }
}
// Comando para registar o servidor MCP num agente (na app instalada corre com o próprio Electron em modo Node)
function mcpCommand() {
  const script = path.join(ROOT, 'bin', 'nulls-mcp.mjs');
  const electron = !!process.versions.electron;
  const env = electron ? { ELECTRON_RUN_AS_NODE: '1', ...(process.env.NULLS_VENDOR ? { NULLS_VENDOR: process.env.NULLS_VENDOR } : {}) } : {};
  const qq = v => `"${String(v).replace(/(["\\$`])/g, '\\$1')}"`;
  const cmd = electron ? process.execPath : 'node';
  return { command: cmd, args: [script], env,
    claude: `claude mcp add nulls ${Object.entries(env).map(([k, v]) => `-e ${k}=${qq(v)}`).join(' ')} -- ${electron ? qq(cmd) : cmd} ${qq(script)}`.replace(/\s+/g, ' ') };
}
// Onde a app está a escutar (a porta muda a cada arranque): lido pela linha de comandos e pelo servidor MCP
const SERVER_INFO = path.join(DATA, 'server.json');
function writeServerInfo(port) {
  try { fs.writeFileSync(SERVER_INFO, JSON.stringify({ port, pid: process.pid, version: VERSION, startedAt: Date.now() })); } catch { }
  process.once('exit', () => { try { if (JSON.parse(fs.readFileSync(SERVER_INFO, 'utf8')).pid === process.pid) fs.rmSync(SERVER_INFO); } catch { } });
}
export const ready = new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(PORT, '127.0.0.1', () => { const port = server.address().port; console.log(`Nulls a correr em http://localhost:${port}`); writeServerInfo(port); syncLan(); resolve(port); });
});
void spawn; void clipEnd;
