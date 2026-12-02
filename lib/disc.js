// Discos: criar DVD-Video, CD de áudio e discos de dados (CD/DVD/Blu-ray), gravar com o gravador do Mac,
// e importar de discos sem proteção (DVD-Video, CD de áudio, Blu-ray BDMV). Não contorna proteções anticópia.
import fs from 'node:fs';
import path from 'node:path';
import { BIN } from './bin.js';
import { ffmpeg, run } from './ff.js';
import { spawn } from 'node:child_process';

const dvdauthorBin = () => {
  const v = path.join(path.dirname(BIN.ffmpeg), 'dvdauthor');
  if (path.isAbsolute(BIN.ffmpeg) && fs.existsSync(v)) return v;
  for (const p of ['/opt/homebrew/bin/dvdauthor', '/usr/local/bin/dvdauthor']) if (fs.existsSync(p)) return p;
  return null;
};

export const hasDvdauthor = () => !!dvdauthorBin();

// ---------- gravador ----------
export async function driveStatus() {
  const r = await run('/usr/bin/drutil', ['status']);
  const out = r.stdout + r.stderr;
  if (/No drives|Nenhuma unidade|no burning devices/i.test(out) || !/Vendor/i.test(out)) return { drive: null };
  const g = re => (out.match(re) || [])[1]?.trim();
  return {
    drive: `${g(/Vendor\s+Product\s+Rev\s*\n\s*(.+)/) || 'Gravador'}`.replace(/\s{2,}/g, ' '),
    media: g(/Type:\s*([^\n]+?)\s{2,}/) || g(/Type:\s*(.+)/) || null,
    blank: /Overwritable|Appendable|blank/i.test(out) && !/No Media/i.test(out),
    noMedia: /No Media Inserted|Sem disco/i.test(out),
    space: g(/Space Free:\s*([^\n]+?)\s{2,}/) || null,
    raw: out.slice(0, 1200),
  };
}

// ---------- criação ----------
/** DVD-Video (sem menu, os títulos tocam em sequência). files: [path]. standard: 'pal' | 'ntsc' */
export async function makeDVD(files, outDir, { standard = 'pal', title = 'NULLS', onProgress, signal, durations } = {}) {
  const da = dvdauthorBin(); if (!da) throw new Error('Falta o dvdauthor para criar DVD-Video.');
  const work = path.join(outDir, 'work'); fs.mkdirSync(work, { recursive: true });
  const total = durations.reduce((a, b) => a + b, 0) || 1; let done = 0;
  const mpgs = [];
  for (const [i, f] of files.entries()) {
    const out = path.join(work, `t${String(i + 1).padStart(2, '0')}.mpg`);
    // -target trata da resolução, fps, bitrate, MPEG-2 e AC-3 compatíveis com leitores de DVD
    await ffmpeg(['-i', f, '-map', '0:v:0', '-map', '0:a:0?', '-vf', `scale=${standard === 'pal' ? '720:576' : '720:480'}:force_original_aspect_ratio=decrease,pad=${standard === 'pal' ? '720:576' : '720:480'}:(ow-iw)/2:(oh-ih)/2,setsar=16/15`, '-target', `${standard}-dvd`, '-aspect', '16:9', '-b:v', '6000k', out],
      { duration: durations[i], onProgress: p => onProgress?.(0.85 * (done + p * durations[i]) / total), signal });
    done += durations[i]; mpgs.push(out);
  }
  const dvd = path.join(outDir, 'DVD'); fs.rmSync(dvd, { recursive: true, force: true });
  const xml = `<dvdauthor dest="${dvd}"><vmgm/><titleset><titles><video format="${standard}" aspect="16:9"/>${mpgs.map((m, i) => `<pgc>${i + 1 < mpgs.length ? '' : ''}<vob file="${m}"/>${i + 1 < mpgs.length ? `<post>jump title ${i + 2};</post>` : '<post>call vmgm menu;</post>'}</pgc>`).join('')}</titles></titleset></dvdauthor>`;
  // com <vmgm/> vazio, o primeiro título arranca automaticamente (first-play)
  const xmlFixed = xml.replace('<vmgm/>', '<vmgm><fpc>jump title 1;</fpc></vmgm>');
  const xf = path.join(work, 'dvd.xml'); fs.writeFileSync(xf, xmlFixed);
  const r = await run('/usr/bin/env', [`VIDEO_FORMAT=${standard.toUpperCase()}`, da, '-x', xf]);
  if (r.code !== 0 || !fs.existsSync(path.join(dvd, 'VIDEO_TS', 'VIDEO_TS.IFO'))) throw new Error('dvdauthor: ' + (r.stderr || r.stdout).split('\n').filter(Boolean).slice(-3).join(' | '));
  onProgress?.(0.92);
  const iso = path.join(outDir, `${title}.iso`);
  const h = await run('/usr/bin/hdiutil', ['makehybrid', '-udf', '-udf-volume-name', title.slice(0, 32), '-o', iso, dvd]);
  if (h.code !== 0) throw new Error('hdiutil: ' + h.stderr);
  fs.rmSync(work, { recursive: true, force: true });
  return { iso, folder: dvd };
}

/** CD de áudio: pistas WAV 44,1 kHz / 16-bit numa pasta pronta para "drutil burn -audio" */
export async function makeAudioCD(files, outDir, { onProgress, signal, durations } = {}) {
  const dir = path.join(outDir, 'CD'); fs.mkdirSync(dir, { recursive: true });
  const total = durations.reduce((a, b) => a + b, 0);
  if (total > 80 * 60) throw new Error(`Demasiado longo para um CD de áudio (${Math.round(total / 60)} min > 80 min).`);
  let done = 0;
  for (const [i, f] of files.entries()) {
    await ffmpeg(['-i', f, '-vn', '-ac', '2', '-ar', '44100', '-sample_fmt', 's16', '-af', 'loudnorm=I=-14:TP=-1', path.join(dir, `${String(i + 1).padStart(2, '0')} ${path.parse(f).name.slice(0, 40)}.wav`)],
      { duration: durations[i], onProgress: p => onProgress?.((done + p * durations[i]) / total), signal });
    done += durations[i];
  }
  return { folder: dir };
}

/** Disco de dados (CD/DVD/Blu-ray): ISO híbrido ISO9660 + Joliet + UDF com os ficheiros originais */
export async function makeDataDisc(files, outDir, { title = 'NULLS', capacity } = {}) {
  const dir = path.join(outDir, 'DADOS'); fs.mkdirSync(dir, { recursive: true });
  let size = 0;
  for (const f of files) { const d = path.join(dir, path.basename(f)); fs.copyFileSync(f, d); size += fs.statSync(d).size; }
  if (capacity && size > capacity) throw new Error(`Os ficheiros (${(size / 1e9).toFixed(2)} GB) não cabem no disco escolhido.`);
  const iso = path.join(outDir, `${title}.iso`);
  const h = await run('/usr/bin/hdiutil', ['makehybrid', '-iso', '-joliet', '-udf', '-default-volume-name', title.slice(0, 32), '-o', iso, dir]);
  if (h.code !== 0) throw new Error('hdiutil: ' + h.stderr);
  return { iso, folder: dir, size };
}

export async function burn({ iso, folder, audio }, { onProgress } = {}) {
  const st = await driveStatus();
  if (!st.drive) throw new Error('Não encontrei nenhum gravador de CD/DVD/Blu-ray ligado a este Mac.');
  if (st.noMedia) throw new Error('Coloca um disco virgem no gravador.');
  const args = audio ? ['burn', '-audio', '-noverify', folder] : iso ? ['burn', iso] : ['burn', folder];
  const r = await run('/usr/bin/drutil', args, { onStdout: s => { const m = s.match(/(\d+)%/); if (m) onProgress?.(Number(m[1]) / 100); } });
  if (r.code !== 0) throw new Error('drutil: ' + (r.stderr || r.stdout).split('\n').filter(Boolean).slice(-2).join(' | '));
  return { burned: true, drive: st.drive };
}

// ---------- importação de discos (sem proteção) ----------
// Procura discos montados (um processo por volume, com limite de tempo): um volume lento ou
// desligado (rede, câmara USB…) bloquearia o servidor se fosse lido aqui de forma síncrona.
const SCAN = `const fs=require('fs'),path=require('path');const root=process.argv[1];let r=null;try{
if(fs.existsSync(path.join(root,'VIDEO_TS')))r={type:'dvd'};else if(fs.existsSync(path.join(root,'BDMV','STREAM')))r={type:'bluray'};
else{const a=fs.readdirSync(root).filter(f=>/\\.aiff?$/i.test(f));if(a.length&&a.length<=99)r={type:'audiocd',tracks:a.length}}}catch{}
process.stdout.write(JSON.stringify(r))`;
function scanOne(root, timeout) {
  return new Promise(resolve => {
    const p = spawn(process.execPath, ['-e', SCAN, root], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
    let o = ''; const t = setTimeout(() => { p.kill('SIGKILL'); resolve(null); }, timeout);
    p.stdout.on('data', d => o += d);
    p.on('close', () => { clearTimeout(t); try { resolve(JSON.parse(o || 'null')); } catch { resolve(null); } });
    p.on('error', () => { clearTimeout(t); resolve(null); });
  });
}
export async function scanVolumes(timeout = 3000) {
  let vols = []; try { vols = (await fs.promises.readdir('/Volumes', { withFileTypes: true })).filter(d => !d.isSymbolicLink()).map(d => d.name); } catch { }
  const res = await Promise.all(vols.map(async v => { const root = path.join('/Volumes', v); const r = await scanOne(root, timeout); return r && { ...r, name: v, path: root }; }));
  return res.filter(Boolean);
}
// DVD-Video: agrupa os VOB por conjunto de títulos (VTS_xx_1..n), escolhe os títulos com mais de 1 min
export function dvdTitles(root) {
  const vt = path.join(root, 'VIDEO_TS'); const files = fs.readdirSync(vt).filter(f => /^VTS_\d\d_[1-9]\.VOB$/i.test(f)).sort();
  const sets = {};
  for (const f of files) { const k = f.slice(0, 6).toUpperCase(); (sets[k] ||= []).push(path.join(vt, f)); }
  return Object.entries(sets).map(([k, list]) => ({ id: k, files: list, size: list.reduce((s, f) => s + fs.statSync(f).size, 0) })).filter(t => t.size > 20e6).sort((a, b) => b.size - a.size);
}
export async function ripDVDTitle(title, out, { onProgress, signal } = {}) {
  // concat protocol junta os VOB; desentrelaça e converte para H.264 (sem quebrar proteções: discos com CSS falham)
  await ffmpeg(['-fflags', '+genpts', '-i', `concat:${title.files.join('|')}`, '-map', '0:v:0', '-map', '0:a:0?', '-vf', 'bwdif=deint=interlaced', '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out],
    { duration: title.size / 1.2e6, onProgress, signal });
  return out;
}
export function blurayMain(root) {
  const st = path.join(root, 'BDMV', 'STREAM');
  return fs.readdirSync(st).filter(f => /\.m2ts$/i.test(f)).map(f => ({ f: path.join(st, f), size: fs.statSync(path.join(st, f)).size })).sort((a, b) => b.size - a.size)[0]?.f || null;
}
