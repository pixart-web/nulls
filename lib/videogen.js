// Geração de vídeo (e imagem) por IA através de motores externos:
//  • ComfyUI — local ou noutro computador da rede; usa workflows exportados em "API format"
//  • MiniMax H3 (Hailuo 03) — serviço na nuvem, pago, com a chave do utilizador guardada no Porta-chaves do macOS
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { ffmpeg } from './ff.js';

// ---------- Porta-chaves (chave da API nunca fica em ficheiros da app) ----------
const KC_SERVICE = 'Nulls - MiniMax API';
const sec = args => new Promise(res => execFile('/usr/bin/security', args, { encoding: 'utf8' }, (e, out) => res(e ? null : out.trim())));
export const getMinimaxKey = () => process.env.NULLS_MINIMAX_KEY || sec(['find-generic-password', '-a', 'nulls', '-s', KC_SERVICE, '-w']);
export async function setMinimaxKey(key) {
  if (!key) { await sec(['delete-generic-password', '-a', 'nulls', '-s', KC_SERVICE]); return; }
  const r = await sec(['add-generic-password', '-U', '-a', 'nulls', '-s', KC_SERVICE, '-l', KC_SERVICE, '-w', String(key)]);
  if (r === null) throw new Error('Não consegui guardar a chave no Porta-chaves.');
}

// ---------- MiniMax H3 ----------
export const MINIMAX_MODELS = {
  'MiniMax-H3': { label: 'H3 (qualidade máxima, até 2K)', res: ['768P', '2K', '480P'], min: 4 },
  'MiniMax-H3-Highspeed': { label: 'H3 Highspeed (equilíbrio)', res: ['768P', '480P'], min: 4 },
  'MiniMax-H3-Lite': { label: 'H3 Lite (mais barato)', res: ['768P', '480P'], min: 4 },
  'MiniMax-H3-Max': { label: 'H3 Max (rápido)', res: ['768P', '480P'], min: 5 },
  'MiniMax-H3-Max-Turbo': { label: 'H3 Max Turbo (rápido e barato)', res: ['768P', '480P'], min: 5 },
};
const MM_BASE = () => process.env.NULLS_MINIMAX_BASE || 'https://api.minimax.io';
const RATIOS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'];
const rv = x => { const [a, c] = x.split(':').map(Number); return a / c; };
export function nearestRatio(w, h) { const r = w / h; return RATIOS.reduce((b, x) => Math.abs(rv(x) - r) < Math.abs(rv(b) - r) ? x : b, '16:9'); }
async function dataURI(file) {
  const ext = path.extname(file).toLowerCase().replace('.', '').replace('jpg', 'jpeg');
  let f = file;
  if (!['jpeg', 'png', 'webp'].includes(ext) || fs.statSync(file).size > 20e6) { f = file + '.nulls.jpg'; await ffmpeg(['-i', file, '-frames:v', '1', '-vf', "scale='min(2048,iw)':-2", '-q:v', '3', f]); }
  const mime = f.endsWith('.png') ? 'png' : f.endsWith('.webp') ? 'webp' : 'jpeg';
  return `data:image/${mime};base64,${fs.readFileSync(f).toString('base64')}`;
}
export async function minimaxGenerate(o, { onProgress, signal, outDir }) {
  const key = await getMinimaxKey(); if (!key) throw new Error('Falta a chave da API da MiniMax (Definições → Geração de vídeo).');
  const model = MINIMAX_MODELS[o.model] ? o.model : 'MiniMax-H3';
  const spec = MINIMAX_MODELS[model];
  const content = [{ type: 'text', text: String(o.prompt).slice(0, 2000) }];
  if (o.firstFrame) content.push({ type: 'image_url', image_url: { url: await dataURI(o.firstFrame) }, role: 'first_frame' });
  if (o.lastFrame) content.push({ type: 'image_url', image_url: { url: await dataURI(o.lastFrame) }, role: 'last_frame' });
  const isI2V = !!(o.firstFrame || o.lastFrame);
  const body = {
    model, content,
    resolution: spec.res.includes(o.resolution) ? o.resolution : spec.res[0],
    duration: Math.max(spec.min, Math.min(15, Math.round(o.duration || 5))),
    ratio: isI2V ? 'adaptive' : (RATIOS.includes(o.ratio) ? o.ratio : '16:9'), // texto→vídeo exige proporção concreta
    generate_audio: o.audio !== false,
  };
  const H = { authorization: `Bearer ${key}`, 'content-type': 'application/json' };
  const r = await fetch(`${MM_BASE()}/v2/video_generation`, { method: 'POST', headers: H, body: JSON.stringify(body), signal });
  const j = await r.json().catch(() => ({}));
  const taskId = j.task_id || j.id;
  if (!r.ok || !taskId) throw new Error(`MiniMax: ${j.base_resp?.status_msg || j.error?.message || j.message || `erro ${r.status}`}`);
  const t0 = Date.now();
  for (;;) {
    if (signal?.aborted) throw Object.assign(new Error('Cancelado (a tarefa continua na MiniMax e pode ser cobrada)'), { cancelled: true });
    await new Promise(res => setTimeout(res, 5000));
    const q = await fetch(`${MM_BASE()}/v2/query/video_generation/${encodeURIComponent(taskId)}`, { headers: H, signal }).then(x => x.json()).catch(() => null);
    if (!q) continue;
    if (q.status === 'succeeded' && q.content?.url) {
      onProgress?.(0.95);
      const out = path.join(outDir, `minimax-${taskId}.mp4`);
      const v = await fetch(q.content.url, { signal }); if (!v.ok) throw new Error(`MiniMax: não consegui descarregar o vídeo (${v.status})`);
      fs.writeFileSync(out, Buffer.from(await v.arrayBuffer()));
      return { file: out, engine: model, taskId, ratio: q.ratio, resolution: q.resolution };
    }
    if (q.status === 'failed') throw new Error(`MiniMax: ${q.error?.message || 'a geração falhou'}${q.error?.code ? ` (código ${q.error.code})` : ''}`);
    onProgress?.(Math.min(0.9, (Date.now() - t0) / 1000 / 240)); // estimativa (~4 min)
  }
}

// ---------- ComfyUI ----------
export const comfyBase = url => (url || 'http://127.0.0.1:8188').replace(/\/+$/, '');
export async function comfyStatus(url) {
  try {
    const base = comfyBase(url);
    const s = await fetch(`${base}/system_stats`, { signal: AbortSignal.timeout(2500) }).then(r => r.json());
    const ck = await fetch(`${base}/object_info/CheckpointLoaderSimple`, { signal: AbortSignal.timeout(4000) }).then(r => r.json()).catch(() => null);
    const checkpoints = ck?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] || [];
    return { reachable: true, version: s.system?.comfyui_version || null, device: s.devices?.[0]?.name || null, checkpoints };
  } catch { return { reachable: false, checkpoints: [] }; }
}
// Placeholders que o utilizador pode pôr no workflow exportado ("API format")
export const PLACEHOLDERS = ['{{prompt}}', '{{negative}}', '{{width}}', '{{height}}', '{{frames}}', '{{fps}}', '{{seconds}}', '{{seed}}', '{{image}}', '{{video}}', '{{ckpt}}'];
export function analyseWorkflow(json) {
  const wf = typeof json === 'string' ? JSON.parse(json) : json;
  if (!wf || typeof wf !== 'object' || Array.isArray(wf) || !Object.values(wf).every(n => n && n.class_type)) throw new Error('Isto não é um workflow em "API format". No ComfyUI usa Workflow → Export (API).');
  const txt = JSON.stringify(wf);
  const found = PLACEHOLDERS.filter(p => txt.includes(p));
  const nodes = Object.values(wf).map(n => n.class_type);
  const auto = !found.includes('{{prompt}}') && nodes.includes('CLIPTextEncode');
  if (!found.includes('{{prompt}}') && !auto) throw new Error('O workflow precisa de {{prompt}} num campo de texto (ou de um nó CLIPTextEncode).');
  return { wf, placeholders: found, autoPrompt: auto, nodes: [...new Set(nodes)] };
}
function fill(wf, vars) {
  const walk = v => {
    if (typeof v === 'string') {
      const exact = v.match(/^\{\{(\w+)\}\}$/); if (exact && vars[exact[1]] !== undefined) return vars[exact[1]]; // número fica número
      return v.replace(/\{\{(\w+)\}\}/g, (m, k) => vars[k] !== undefined ? String(vars[k]) : m);
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(wf);
}
// Workflow de imagem incluído: só nós base do ComfyUI (funciona com qualquer checkpoint SD/SDXL instalado)
export function defaultImageWorkflow() {
  return {
    '3': { class_type: 'KSampler', inputs: { seed: '{{seed}}', steps: 25, cfg: 6.5, sampler_name: 'dpmpp_2m', scheduler: 'karras', denoise: 1, model: ['4', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0] } },
    '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: '{{ckpt}}' } },
    '5': { class_type: 'EmptyLatentImage', inputs: { width: '{{width}}', height: '{{height}}', batch_size: 1 } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: '{{prompt}}', clip: ['4', 1] } },
    '7': { class_type: 'CLIPTextEncode', inputs: { text: '{{negative}}', clip: ['4', 1] } },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
    '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'nulls', images: ['8', 0] } },
  };
}
async function comfyUpload(base, file, signal) {
  const fd = new FormData();
  fd.append('image', new Blob([fs.readFileSync(file)]), `nulls-${crypto.randomBytes(4).toString('hex')}${path.extname(file) || '.png'}`);
  fd.append('overwrite', 'true');
  const r = await fetch(`${base}/upload/image`, { method: 'POST', body: fd, signal }); const j = await r.json();
  if (!r.ok || !j.name) throw new Error('ComfyUI: falhou o envio da imagem');
  return j.subfolder ? `${j.subfolder}/${j.name}` : j.name;
}
export async function comfyGenerate(o, { url, workflow, onProgress, signal, outDir }) {
  const base = comfyBase(url);
  const st = await comfyStatus(url); if (!st.reachable) throw new Error(`Não consigo ligar ao ComfyUI em ${base}. Confirma que está aberto (e, se for noutro computador, que aceita ligações da rede: --listen).`);
  let wf = structuredClone(workflow.wf);
  const fps = o.fps || 24, seconds = o.seconds || 5;
  const vars = {
    prompt: o.prompt, negative: o.negative || 'blurry, low quality, distorted, watermark, text', width: o.width || 1024, height: o.height || 576,
    fps, seconds, frames: Math.round(fps * seconds) + 1, seed: Math.floor(Math.random() * 2 ** 31),
    ckpt: o.ckpt || st.checkpoints[0],
  };
  if (workflow.placeholders?.includes('{{ckpt}}') && !vars.ckpt) throw new Error('O ComfyUI não tem nenhum checkpoint instalado (pasta models/checkpoints).');
  if (o.image) vars.image = await comfyUpload(base, o.image, signal);
  if (o.video) vars.video = await comfyUpload(base, o.video, signal);
  if (workflow.placeholders?.includes('{{video}}') && !o.video) throw new Error('Este workflow precisa de um vídeo de entrada.');
  wf = fill(wf, vars);
  if (workflow.autoPrompt) { // sem placeholders: o primeiro CLIPTextEncode recebe o texto
    const enc = Object.values(wf).filter(n => n.class_type === 'CLIPTextEncode');
    if (enc[0]) enc[0].inputs.text = o.prompt; if (enc[1] && o.negative) enc[1].inputs.text = o.negative;
  }
  const clientId = crypto.randomUUID();
  const r = await fetch(`${base}/prompt`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: wf, client_id: clientId }), signal });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.prompt_id) throw new Error(`ComfyUI recusou o workflow: ${j.error?.message || ''} ${Object.values(j.node_errors || {}).map(e => e.errors?.[0]?.message + ' (' + e.class_type + ')').join('; ')}`.trim());
  const pid = j.prompt_id, t0 = Date.now();
  for (;;) {
    if (signal?.aborted) { await fetch(`${base}/interrupt`, { method: 'POST' }).catch(() => { }); throw Object.assign(new Error('Cancelado'), { cancelled: true }); }
    await new Promise(res => setTimeout(res, 2000));
    const h = await fetch(`${base}/history/${pid}`).then(x => x.json()).catch(() => null);
    const entry = h?.[pid];
    if (entry?.status?.status_str === 'error') { const m = entry.status.messages?.find(x => x[0] === 'execution_error')?.[1]; throw new Error(`ComfyUI: ${m?.exception_message || 'erro na execução'}${m?.node_type ? ` (${m.node_type})` : ''}`); }
    if (entry?.outputs && Object.keys(entry.outputs).length && (entry.status?.completed ?? true)) {
      // recolhe ficheiros de saída (vídeo primeiro; senão sequência de imagens → vídeo; senão imagem)
      const files = [];
      for (const out of Object.values(entry.outputs)) for (const k of ['videos', 'gifs', 'video', 'animated', 'audio', 'images']) for (const f of [].concat(out[k] || [])) if (f?.filename) files.push({ ...f, key: k });
      if (!files.length) throw new Error('ComfyUI terminou sem ficheiros de saída (o workflow tem um nó Save?).');
      const isVid = f => /\.(mp4|webm|mov|gif|webp|mkv)$/i.test(f.filename) && f.key !== 'images' || /\.(mp4|webm|mov|mkv)$/i.test(f.filename);
      const dl = async f => { const u = `${base}/view?${new URLSearchParams({ filename: f.filename, subfolder: f.subfolder || '', type: f.type || 'output' })}`; const b = await fetch(u, { signal }); if (!b.ok) throw new Error('ComfyUI: falhou a descarga'); const p = path.join(outDir, `comfy-${pid.slice(0, 8)}-${path.basename(f.filename)}`); fs.writeFileSync(p, Buffer.from(await b.arrayBuffer())); return p; };
      const auds = files.filter(f => f.key === 'audio' || /\.(wav|flac|mp3|ogg|m4a)$/i.test(f.filename));
      if (auds.length && (o.wantAudio || !files.some(isVid))) return { file: await dl(auds[auds.length - 1]), engine: 'ComfyUI', kind: 'audio' };
      const vids = files.filter(isVid);
      if (vids.length) { let p = await dl(vids[vids.length - 1]); if (/\.(gif|webp)$/i.test(p)) { const mp4 = p.replace(/\.\w+$/, '.mp4'); await ffmpeg(['-i', p, '-movflags', '+faststart', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', mp4]); p = mp4; } return { file: p, engine: 'ComfyUI', kind: 'video' }; }
      const imgs = files.filter(f => f.key === 'images');
      if (imgs.length > 1 && o.wantVideo) { // sequência de fotogramas → MP4
        const dir = path.join(outDir, `comfy-${pid.slice(0, 8)}`); fs.mkdirSync(dir, { recursive: true });
        for (const [i, f] of imgs.entries()) fs.renameSync(await dl(f), path.join(dir, `${String(i).padStart(5, '0')}.png`));
        const mp4 = path.join(outDir, `comfy-${pid.slice(0, 8)}.mp4`);
        await ffmpeg(['-framerate', String(fps), '-i', path.join(dir, '%05d.png'), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
        return { file: mp4, engine: 'ComfyUI', kind: 'video' };
      }
      return { file: await dl(imgs[imgs.length - 1]), engine: 'ComfyUI', kind: 'image' };
    }
    onProgress?.(Math.min(0.9, (Date.now() - t0) / 1000 / 180));
  }
}
