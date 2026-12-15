#!/usr/bin/env node
// Nulls — linha de comandos. Usa a app se estiver aberta (NULLS_URL), senão arranca o motor localmente.
import fs from 'node:fs';
import path from 'node:path';

const HELP = `Nulls - Video Editor · linha de comandos

  nulls import <ficheiro|pasta>...          importa para a biblioteca (ligado, sem cópia)
  nulls list                                lista a biblioteca
  nulls transcribe <id> [lang]              transcreve (lang: auto, pt, en…)
  nulls srt <id> [saida.srt]                exporta legendas
  nulls moments <id> ["pedido"] [n]         encontra os melhores momentos para clips
  nulls clip <id> <n.º momento> [9:16]      cria projeto a partir de um momento
  nulls enhance <id> [1080|2160]            melhora imagem e som (definições automáticas)
  nulls convert <id> <preset>               converte (presets: nulls presets)
  nulls presets                             lista presets de conversão
  nulls projects                            lista projetos
  nulls export <projectId> [h264|hevc|prores]
  nulls jobs                                estado das tarefas
  Opções: --wait espera que a tarefa termine e mostra onde ficou o ficheiro.`;

const args = process.argv.slice(2); const wait = args.includes('--wait'); const a = args.filter(x => x !== '--wait');
let BASE = process.env.NULLS_URL || 'http://127.0.0.1:4420';
async function up() { try { await fetch(BASE + '/api/status', { signal: AbortSignal.timeout(800) }); return true; } catch { return false; } }
if (!(await up())) {
  process.env.PORT = '0';
  if (!process.env.NULLS_DATA) { const app = path.join(process.env.HOME, 'Library/Application Support/Nulls - Video Editor/data'); if (fs.existsSync(app)) process.env.NULLS_DATA = app; }
  const { ready } = await import('../server.js'); BASE = `http://127.0.0.1:${await ready}`;
}
const api = async (p, opts = {}) => { const r = await fetch(BASE + p, { ...opts, headers: { 'content-type': 'application/json' }, body: opts.body ? JSON.stringify(opts.body) : undefined }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.status); return j; };
const waitJob = async j => { if (!wait && !['moments'].includes(a[0])) return j; for (;;) { const s = await api('/api/jobs/' + j.id); process.stderr.write(`\r${s.label}: ${s.status} ${Math.round(s.progress * 100)}%   `); if (['done', 'failed', 'cancelled'].includes(s.status)) { process.stderr.write('\n'); return s; } await new Promise(r => setTimeout(r, 1000)); } };
const out = x => console.log(typeof x === 'string' ? x : JSON.stringify(x, null, 2));
try {
  switch (a[0]) {
    case 'import': out((await api('/api/assets/import-paths', { method: 'POST', body: { paths: a.slice(1).map(p => path.resolve(p)) } })).map(x => x.error ? `✗ ${x.path}: ${x.error}` : `${x.id}  ${x.kind}  ${x.name}${x.duplicate ? ' (já existia)' : ''}`).join('\n')); break;
    case 'list': out((await api('/api/assets')).map(x => `${x.id}  ${x.kind.padEnd(6)} ${x.hasTranscript ? 'T' : ' '} ${x.name}`).join('\n')); break;
    case 'transcribe': { const j = await waitJob(await api(`/api/assets/${a[1]}/transcribe`, { method: 'POST', body: { lang: a[2] || 'auto' } })); out(j.result || j.id); break; }
    case 'srt': { const r = await fetch(`${BASE}/api/assets/${a[1]}/subtitles.srt`); const t = await r.text(); if (a[2]) { fs.writeFileSync(a[2], t); out(`Guardado em ${a[2]}`); } else out(t); break; }
    case 'moments': { const j = await waitJob(await api(`/api/assets/${a[1]}/autoclip`, { method: 'POST', body: { prompt: a[2] || '', count: Number(a[3]) || 5 } })); if (j.status !== 'done') throw new Error(j.error || j.status); const full = await api(`/api/assets/${a[1]}`); out(full.autoclips.items.map((m, i) => `${i + 1}. [${m.score}] ${m.s.toFixed(1)}–${m.e.toFixed(1)}s  ${m.title}\n   ${m.reason}`).join('\n')); break; }
    case 'clip': { const full = await api(`/api/assets/${a[1]}`); const m = full.autoclips?.items[Number(a[2]) - 1]; if (!m) throw new Error('Momento não encontrado (corre "moments" primeiro)'); const p = await api(`/api/assets/${a[1]}/autoclip/${m.id}/project`, { method: 'POST', body: { aspect: a[3] || '9:16' } }); out(`Projeto ${p.id}: ${p.name}`); break; }
    case 'enhance': { const an = await api(`/api/assets/${a[1]}/enhance/analyze`, { method: 'POST' }); const st = { ...an.recommended, ...(a[2] ? { target: a[2] } : {}) }; const j = await waitJob(await api(`/api/assets/${a[1]}/enhance/render`, { method: 'POST', body: { settings: st } })); out(j.status === 'done' ? `Pronto: ${j.result?.output}` : j.id); break; }
    case 'presets': out((await api('/api/status')).presets.map(p => `${p.id.padEnd(12)} ${p.label}`).join('\n')); break;
    case 'convert': { const { jobs: [j] } = await api('/api/convert', { method: 'POST', body: { assetIds: [a[1]], preset: a[2] } }); const r = await waitJob(j); out(r.status === 'done' ? `Pronto: ${r.output}` : r.id); break; }
    case 'projects': out((await api('/api/projects')).map(p => `${p.id}  ${p.width}x${p.height}  ${p.name}`).join('\n')); break;
    case 'export': { const j = await waitJob(await api(`/api/projects/${a[1]}/export`, { method: 'POST', body: { preset: { codec: a[2] || 'h264' } } })); out(j.status === 'done' ? `Pronto: ${j.result?.output}` : j.id); break; }
    case 'jobs': out((await api('/api/jobs')).slice(0, 20).map(j => `${j.status.padEnd(9)} ${String(Math.round(j.progress * 100)).padStart(3)}%  ${j.label}`).join('\n')); break;
    default: out(HELP);
  }
} catch (e) { console.error('Erro:', e.message); process.exitCode = 1; }
process.exit();
