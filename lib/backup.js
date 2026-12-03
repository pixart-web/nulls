// Cópias de segurança do estado (state.json) e dos projetos: escrita atómica, cópia diária com rotação,
// cópias manuais e restauro. Se o state.json estiver corrompido, o arranque recupera da cópia mais recente.
import fs from 'node:fs';
import path from 'node:path';

const stamp = (d = new Date()) => d.toISOString().replace(/[:T]/g, '-').slice(0, 19);
export const backupDir = data => path.join(data, 'backups');

export function writeAtomic(file, text) {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

export function listBackups(data) {
  const d = backupDir(data); if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter(n => /^(auto|manual|pre-restore)-[\d-]+$/.test(n)).map(n => {
    const dir = path.join(d, n); let size = 0, projects = 0;
    for (const f of fs.readdirSync(dir, { recursive: true })) { const st = fs.statSync(path.join(dir, f)); if (st.isFile()) { size += st.size; if (/^projects\/[a-f0-9]{12}\.json$/.test(f)) projects++; } }
    return { name: n, kind: n.split('-')[0], createdAt: fs.statSync(dir).mtimeMs, size, projects };
  }).sort((a, b) => b.createdAt - a.createdAt);
}

export function createBackup(data, kind = 'manual') {
  const name = `${kind}-${stamp()}`, dir = path.join(backupDir(data), name);
  fs.mkdirSync(path.join(dir, 'projects'), { recursive: true });
  const st = path.join(data, 'state.json');
  if (fs.existsSync(st)) fs.copyFileSync(st, path.join(dir, 'state.json'));
  const pd = path.join(data, 'projects');
  if (fs.existsSync(pd)) for (const f of fs.readdirSync(pd)) if (/^[a-f0-9]{12}\.json$/.test(f)) fs.copyFileSync(path.join(pd, f), path.join(dir, 'projects', f));
  prune(data);
  return name;
}

// mantém 14 automáticas, 10 manuais e 3 de antes de restaurar
function prune(data) {
  const keep = { auto: 14, manual: 10, 'pre': 3 };
  const all = listBackups(data);
  for (const k of Object.keys(keep)) all.filter(b => b.kind === k || (k === 'pre' && b.kind === 'pre')).slice(keep[k]).forEach(b => fs.rmSync(path.join(backupDir(data), b.name), { recursive: true, force: true }));
}

// cópia automática no máximo uma vez por dia
export function dailyBackup(data) {
  const last = listBackups(data).find(b => b.kind === 'auto');
  if (last && Date.now() - last.createdAt < 20 * 3600e3) return null;
  return createBackup(data, 'auto');
}

export function restoreBackup(data, name) {
  if (!/^(auto|manual|pre-restore)-[\d-]+$/.test(name)) throw new Error('Cópia inválida');
  const dir = path.join(backupDir(data), name);
  if (!fs.existsSync(path.join(dir, 'state.json'))) throw new Error('Cópia não encontrada');
  JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')); // valida antes de tocar em nada
  createBackup(data, 'pre-restore');
  writeAtomic(path.join(data, 'state.json'), fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
  const pd = path.join(data, 'projects'); fs.mkdirSync(pd, { recursive: true });
  for (const f of fs.readdirSync(path.join(dir, 'projects'))) fs.copyFileSync(path.join(dir, 'projects', f), path.join(pd, f));
}

// lê o estado; se estiver corrompido, recupera da cópia mais recente válida
export function loadState(data) {
  const st = path.join(data, 'state.json');
  if (!fs.existsSync(st)) return { state: null };
  try { return { state: JSON.parse(fs.readFileSync(st, 'utf8')) }; }
  catch {
    const bad = `${st}.corrompido-${stamp()}`; fs.copyFileSync(st, bad);
    for (const b of listBackups(data)) {
      try { const s = JSON.parse(fs.readFileSync(path.join(backupDir(data), b.name, 'state.json'), 'utf8')); return { state: s, recoveredFrom: b.name }; } catch { }
    }
    return { state: null, corrupted: bad };
  }
}
