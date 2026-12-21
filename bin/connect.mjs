// Liga a linha de comandos e o servidor MCP ao Nulls: usa a app aberta (a porta está em data/server.json),
// ou NULLS_URL, ou arranca o motor dentro deste processo com a biblioteca da app.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP_DATA = path.join(process.env.HOME || '', 'Library/Application Support/Nulls - Video Editor/data');

export function dataDirs() {
  return [process.env.NULLS_DATA, APP_DATA, path.join(ROOT, 'data')].filter(Boolean);
}
async function alive(base) {
  try { const r = await fetch(base + '/api/status', { signal: AbortSignal.timeout(1000) }); return r.ok; } catch { return false; }
}

export async function connect({ quiet = false } = {}) {
  if (process.env.NULLS_URL && await alive(process.env.NULLS_URL)) return { base: process.env.NULLS_URL, data: process.env.NULLS_DATA || null, own: false };
  for (const d of dataDirs()) {
    try {
      const info = JSON.parse(fs.readFileSync(path.join(d, 'server.json'), 'utf8'));
      const base = `http://127.0.0.1:${info.port}`;
      if (await alive(base)) return { base, data: d, own: false };
    } catch { }
  }
  if (await alive('http://127.0.0.1:4420')) return { base: 'http://127.0.0.1:4420', data: path.join(ROOT, 'data'), own: false };
  // sem app aberta: arranca o motor aqui, com a biblioteca da app se existir
  process.env.PORT = '0';
  if (!process.env.NULLS_DATA && fs.existsSync(APP_DATA)) process.env.NULLS_DATA = APP_DATA;
  if (quiet) console.log = console.error; // no MCP a saída-padrão é só para o protocolo
  const { ready } = await import('../server.js');
  return { base: `http://127.0.0.1:${await ready}`, data: process.env.NULLS_DATA || path.join(ROOT, 'data'), own: true };
}

export function client(base) {
  return async (p, opts = {}) => {
    const r = await fetch(base + p, { ...opts, headers: { 'content-type': 'application/json' }, body: opts.body ? JSON.stringify(opts.body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    return j;
  };
}
