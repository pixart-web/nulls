// Render de cenas HTML para vídeo. Usa o Chromium do Electron numa janela fora do ecrã:
// pausa a página, leva-a a cada instante (window.__nulls.seek), captura o fotograma e entrega-o ao FFmpeg.
// Dentro da app (o servidor corre no processo do Electron) faz-se aqui; fora dela (npm start, testes) arranca o Electron
// do projeto como processo à parte. A página corre isolada: sem Node, sem rede (só ficheiros locais e data:).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { BIN } from './bin.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function electronBinary() {
  // dentro da app instalada a correr como Node (servidor MCP sem a app aberta): o binário é a própria app, e
  // lançá-lo abriria outra cópia dela em vez de renderizar. Aí as cenas pedem a app aberta.
  if (process.env.ELECTRON_RUN_AS_NODE && process.type !== 'browser') return null;
  if (process.versions.electron) return process.execPath;
  try { const p = createRequire(import.meta.url)('electron'); return typeof p === 'string' && fs.existsSync(p) ? p : null; } catch { return null; }
}
export const canRenderScenes = () => !!process.versions.electron || !!electronBinary();

function encoder({ out, W, H, fps, alpha }) {
  const args = ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${W}x${H}`, '-r', String(fps), '-i', 'pipe:0'];
  if (/\.png$/i.test(out)) args.push('-frames:v', '1', '-update', '1', '-c:v', 'png', '-pix_fmt', alpha ? 'rgba' : 'rgb24');
  else if (alpha) args.push('-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le', '-vendor', 'apl0');
  else args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-pix_fmt', 'yuv420p', '-movflags', '+faststart');
  args.push(out);
  const p = spawn(BIN.ffmpeg, args, { stdio: ['pipe', 'ignore', 'pipe'] });
  let err = ''; p.stderr.on('data', d => { err += d; });
  const done = new Promise((res, rej) => { p.on('close', c => c === 0 ? res() : rej(new Error('FFmpeg: ' + err.slice(-400)))); p.on('error', rej); });
  return { write: buf => new Promise(r => p.stdin.write(buf) ? r() : p.stdin.once('drain', r)), end: () => { p.stdin.end(); return done; }, kill: () => p.kill('SIGKILL') };
}

// Corre dentro de um processo Electron (app ou worker). job: { htmlFile, out, W, H, fps, dur, alpha }
export async function renderInElectron(job, { onProgress, signal } = {}) {
  const { BrowserWindow, session } = await import('electron');
  const ses = session.fromPartition('nulls-scene-render', { cache: false });
  if (!ses.__nullsLocked) {
    ses.__nullsLocked = true;
    ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(file|data|blob|about|devtools):/.test(d.url) }));
    ses.setPermissionRequestHandler((_, __, cb) => cb(false));
  }
  const { W, H, fps, dur, alpha } = job;
  const win = new BrowserWindow({ show: false, width: W, height: H, useContentSize: true, frame: false, transparent: !!alpha, backgroundColor: alpha ? '#00000000' : '#000000', enableLargerThanScreen: true,
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, session: ses, backgroundThrottling: false, javascript: true, spellcheck: false } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.setFrameRate(60);
  const enc = encoder({ out: job.out, W, H, fps, alpha });
  try {
    await win.loadFile(job.htmlFile);
    win.webContents.setZoomFactor(1);
    await win.webContents.executeJavaScript('document.fonts ? document.fonts.ready.then(() => 1) : 1');
    // espera que as imagens carreguem
    await win.webContents.executeJavaScript('Promise.all([...document.images].map(i => i.complete ? 1 : new Promise(r => { i.onload = i.onerror = r; })))');
    const n = Math.max(1, Math.round(dur * fps));
    for (let i = 0; i < n; i++) {
      if (signal?.aborted) throw new Error('cancelado');
      const t = (job.from || 0) + i / fps;
      await win.webContents.executeJavaScript(`(window.__nulls ? window.__nulls.seek(${t}) : 0, new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))`);
      let img = await win.webContents.capturePage();
      const sz = img.getSize();
      if (sz.width !== W || sz.height !== H) img = img.resize({ width: W, height: H, quality: 'best' });
      await enc.write(img.toBitmap());
      onProgress?.((i + 1) / n);
    }
    await enc.end();
  } catch (e) { enc.kill(); throw e; }
  finally { win.destroy(); }
  return { out: job.out, frames: Math.round(dur * fps) };
}

// Captura de um site para o vídeo de lançamento: imagem do ecrã e HTML já desenhado (serve para sites feitos em JS).
// Sessão própria, sem guardar nada; sem janelas novas, sem descargas e sem permissões. job: { url, out, W, H, htmlOut }
export async function captureInElectron(job) {
  const { BrowserWindow, session } = await import('electron');
  const ses = session.fromPartition('nulls-capture', { cache: false });
  if (!ses.__nullsLocked) {
    ses.__nullsLocked = true;
    ses.setPermissionRequestHandler((_, __, cb) => cb(false));
    ses.on('will-download', e => e.preventDefault());
    ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(https?|data|blob):/.test(d.url) }));
  }
  const W = job.W || 1440, H = job.H || 900;
  const win = new BrowserWindow({ show: false, width: W, height: H, useContentSize: true, frame: false, enableLargerThanScreen: true,
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, session: ses, backgroundThrottling: false } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.setAudioMuted(true);
  try {
    await Promise.race([win.loadURL(job.url, { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36' }), new Promise((_, rej) => setTimeout(() => rej(new Error('O site demorou demasiado a abrir')), 25000))]);
    await new Promise(r => setTimeout(r, 1800)); // animações de entrada e imagens tardias
    // esconde avisos de cookies e afins para a captura ficar limpa (não carrega em nada)
    await win.webContents.executeJavaScript(`for (const el of document.querySelectorAll('[id*=cookie i],[class*=cookie i],[id*=consent i],[class*=consent i],[aria-modal=true]')) { const r = el.getBoundingClientRect(); if (r.width * r.height > 0 && getComputedStyle(el).position.match(/fixed|sticky/)) el.style.display = 'none'; } 1`).catch(() => { });
    // a janela fora do ecrã entrega o último fotograma desenhado: espera que a mudança chegue ao ecrã
    await win.webContents.executeJavaScript('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 120))))').catch(() => { });
    let img = await win.webContents.capturePage();
    const sz = img.getSize(); if (sz.width !== W) img = img.resize({ width: W, height: H, quality: 'best' });
    fs.writeFileSync(job.out, img.toPNG());
    const html = await win.webContents.executeJavaScript('document.documentElement.outerHTML');
    if (job.htmlOut) fs.writeFileSync(job.htmlOut, String(html).slice(0, 4e6));
    return { out: job.out, url: win.webContents.getURL() };
  } finally { win.destroy(); }
}
async function viaWorker(job, { onProgress, signal, dir }) {
  const bin = electronBinary();
  if (!bin) throw new Error('Esta função precisa da app Nulls aberta (ou do Electron instalado com npm install).');
  const jf = path.join(dir, 'job.json'); fs.writeFileSync(jf, JSON.stringify(job));
  await new Promise((res, rej) => {
    const p = spawn(bin, [path.join(ROOT, 'desktop', 'scene-worker.mjs'), jf], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '' } });
    let err = '', buf = '';
    p.stdout.on('data', d => { buf += d; let k; while ((k = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, k); buf = buf.slice(k + 1); const m = l.match(/^progress ([\d.]+)/); if (m) onProgress?.(Number(m[1])); } });
    p.stderr.on('data', d => { err += d; if (err.length > 20000) err = err.slice(-10000); });
    if (signal) signal.onabort = () => p.kill('SIGKILL');
    p.on('close', c => c === 0 && fs.existsSync(job.out) ? res() : rej(new Error((err.match(/^Error: (.*)$/m)?.[1]) || `O processo do Chromium falhou (código ${c})`)));
    p.on('error', rej);
  });
}
const inApp = () => process.versions.electron && process.type === 'browser';
export async function captureUrl(url, { out, W = 1440, H = 900, tmpDir }) {
  if (!/^https?:\/\//i.test(url)) throw new Error('O endereço tem de começar por http:// ou https://');
  const dir = fs.mkdtempSync(path.join(tmpDir, 'cap-'));
  const job = { kind: 'capture', url, out, W, H, htmlOut: path.join(dir, 'page.html') };
  try {
    if (inApp()) await captureInElectron(job); else await viaWorker(job, { dir });
    return { out, html: fs.existsSync(job.htmlOut) ? fs.readFileSync(job.htmlOut, 'utf8') : '' };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// Ponto de entrada para o servidor. html: página completa. Devolve { out }.
export async function renderScene({ html, out, W = 1920, H = 1080, fps = 30, dur = 4, alpha = false, from = 0, tmpDir }, { onProgress, signal } = {}) {
  W = Math.round(W / 2) * 2; H = Math.round(H / 2) * 2;
  const dir = fs.mkdtempSync(path.join(tmpDir, 'scene-'));
  const htmlFile = path.join(dir, 'index.html');
  fs.writeFileSync(htmlFile, html);
  const job = { htmlFile, out, W, H, fps, dur: Math.max(1 / fps, Math.min(120, dur)), alpha, from };
  try {
    if (inApp()) return await renderInElectron(job, { onProgress, signal });
    await viaWorker(job, { onProgress, signal, dir });
    return { out };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
