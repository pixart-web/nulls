// Equipa: contas, sessões, papéis, espaços de trabalho e permissões
import crypto from 'node:crypto';

export const ROLES = { admin: 'Administrador', editor: 'Editor', reviewer: 'Revisor', viewer: 'Visualizador' };
const RANK = { viewer: 1, reviewer: 2, editor: 3, admin: 4 };
export const OWNER = Object.freeze({ id: 'owner', name: 'Dono (este Mac)', role: 'admin', owner: true });

export function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(String(pw), salt, 64).toString('hex') };
}
export function checkPassword(user, pw) {
  if (!user?.hash) return false;
  const h = crypto.scryptSync(String(pw), user.salt, 64);
  return crypto.timingSafeEqual(h, Buffer.from(user.hash, 'hex'));
}
export const token = () => crypto.randomBytes(32).toString('base64url');
export const publicUser = u => u && { id: u.id, name: u.name, email: u.email, role: u.role, owner: !!u.owner, roleLabel: ROLES[u.role] };

export function parseCookies(req) {
  const out = {}; for (const p of (req.headers.cookie || '').split(';')) { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); }
  return out;
}

// Papel efetivo de um utilizador num espaço de trabalho (inclui espaços-pai: subequipas herdam acesso)
export function workspaceRole(state, user, wsId) {
  if (!user) return null; if (user.owner || user.role === 'admin') return 'admin';
  let ws = state.workspaces?.[wsId]; let best = null;
  while (ws) {
    const m = ws.members?.find(x => x.userId === user.id);
    if (m && (!best || RANK[m.role] > RANK[best])) best = m.role;
    ws = ws.parentId ? state.workspaces[ws.parentId] : null;
  }
  // o papel no espaço nunca ultrapassa o papel global da conta
  return best && RANK[best] > RANK[user.role] ? user.role : best;
}
export function projectRole(state, user, projectMeta) {
  if (!user) return null; if (user.owner || user.role === 'admin') return 'admin';
  if (!projectMeta?.workspaceId) return null; // projetos sem espaço são só do dono/administradores
  return workspaceRole(state, user, projectMeta.workspaceId);
}
export const atLeast = (role, need) => !!role && RANK[role] >= RANK[need];

// Regras por rota para utilizadores remotos (o dono local tem acesso total)
export function routeNeed(method, p) {
  if (/^\/api\/(login|logout|me)$/.test(p) || p.startsWith('/api/review/') || p.startsWith('/review')) return 'public';
  if (/^\/api\/(settings|users|audit|workspaces)/.test(p) && method !== 'GET') return 'admin';
  if (/^\/api\/(settings|users|audit)/.test(p)) return 'admin';
  if (/^\/api\/backups/.test(p)) return 'admin'; // cópias de segurança: só administradores
  if (/^\/api\/projects\/[a-f0-9]{12}\/(comments|status)$/.test(p) && method === 'POST') return 'reviewer';
  if (method === 'GET' || method === 'HEAD') return 'viewer';
  return 'editor';
}
