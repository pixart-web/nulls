// Recorte automático: encontra os melhores momentos de um vídeo longo para clips curtos.
// Sinais: transcript (frases, ritmo, ganchos), volume (EBU R128), mudanças de cena e movimento.
// Se houver um modelo local no Ollama, ele escolhe/ordena e justifica; senão usa a heurística.
import { run } from './pipeline.js';
import { BIN } from './bin.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const std = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------- sinais ----------
export async function signals(file, info, { signal } = {}) {
  const dur = info.duration;
  const perSec = n => Array.from({ length: Math.ceil(dur) + 1 }, () => []);
  const loud = perSec(), scene = perSec(), motion = perSec();
  if (info.audio) {
    const a = await run(BIN.ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', 'asetnsamples=4800,ebur128=metadata=1,ametadata=mode=print:key=lavfi.r128.M:file=-', '-f', 'null', '-'], { signal });
    let t = 0;
    for (const l of a.stdout.split('\n')) {
      const pm = l.match(/pts_time:([\d.]+)/); if (pm) t = Number(pm[1]);
      const m = l.match(/lavfi\.r128\.M=(-?[\d.]+)/); if (m && Number(m[1]) > -70) loud[Math.min(loud.length - 1, Math.floor(t))].push(Number(m[1]));
    }
  }
  if (info.width) {
    const v = await run(BIN.ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-an', '-vf', 'fps=4,scale=256:-2,scdet=threshold=6,signalstats,metadata=mode=print:file=-', '-f', 'null', '-'], { signal });
    let t = 0;
    for (const l of v.stdout.split('\n')) {
      const pm = l.match(/pts_time:([\d.]+)/); if (pm) t = Number(pm[1]);
      const sc = l.match(/lavfi\.scd\.score=([\d.]+)/); if (sc) scene[Math.min(scene.length - 1, Math.floor(t))].push(Number(sc[1]));
      const yd = l.match(/lavfi\.signalstats\.YDIF=([\d.]+)/); if (yd) motion[Math.min(motion.length - 1, Math.floor(t))].push(Number(yd[1]));
    }
  }
  return {
    loud: loud.map(x => x.length ? mean(x) : -70),
    scene: scene.map(x => x.length ? Math.max(...x) : 0),
    motion: motion.map(x => x.length ? mean(x) : 0),
  };
}

// ---------- frases ----------
function sentences(transcript) {
  const out = []; let cur = [];
  const words = transcript?.words || [];
  for (const w of words) {
    cur.push(w);
    if (/[.!?…]$/.test(w.w) || (cur.length > 35)) { out.push(cur); cur = []; }
  }
  if (cur.length) out.push(cur);
  return out.map((ws, i) => ({ i, s: ws[0].s, e: ws[ws.length - 1].e, text: ws.map(w => w.w).join(' '), n: ws.length }));
}

const HOOK = /\b(porqu[eê]|como|segredo|nunca|sempre|erro|dica|verdade|ningu[eé]m|incr[ií]vel|melhor|pior|aten[cç][aã]o|imagina|sabias|why|how|secret|never|mistake|truth|best|worst|nobody|imagine|\d+)\b/i;

function heuristicScore(win, sig, sents, terms) {
  const s0 = Math.floor(win.s), s1 = Math.max(s0 + 1, Math.ceil(win.e));
  const L = sig.loud.slice(s0, s1).filter(x => x > -70), allL = sig.loud.filter(x => x > -70);
  const loudRel = L.length && allL.length ? (mean(L) - mean(allL)) / Math.max(3, std(allL)) : 0;
  const loudVar = L.length ? std(L) / 6 : 0;
  const sceneAct = mean(sig.scene.slice(s0, s1).map(x => x > 10 ? 1 : 0));
  const motion = mean(sig.motion.slice(s0, s1)) / Math.max(1, mean(sig.motion) * 2);
  const first = sents?.[0]?.text || '', all = sents?.map(x => x.text).join(' ') || '';
  const words = sents ? sents.reduce((a, b) => a + b.n, 0) : 0;
  const pace = sents ? clamp(words / Math.max(1, win.e - win.s) / 3, 0, 1.3) : 0;
  const hook = (/\?$/.test(first) ? 0.6 : 0) + (HOOK.test(first) ? 0.5 : 0) + (/!$/.test(first) ? 0.3 : 0);
  const complete = sents ? (/[.!?…]$/.test(sents[sents.length - 1].text) ? 0.4 : -0.2) : 0;
  const lower = all.toLowerCase();
  const topic = terms.length ? terms.filter(t => lower.includes(t)).length / terms.length : 0;
  const parts = { loudRel: clamp(loudRel, -1, 2), loudVar: clamp(loudVar, 0, 1), sceneAct, motion: clamp(motion, 0, 1), pace, hook, complete, topic };
  const score = (sents ? 1.2 * parts.hook + 0.9 * parts.pace + 0.5 * parts.complete + 0.6 * parts.loudRel + 0.4 * parts.loudVar + 0.25 * parts.sceneAct + 2.5 * parts.topic
    : 1.0 * parts.loudRel + 0.8 * parts.loudVar + 0.9 * parts.sceneAct + 1.1 * parts.motion + 2 * parts.topic);
  return { score, parts };
}

function reasonText(c) {
  const p = c.parts, r = [];
  if (p.hook > 0.5) r.push('começa com um gancho forte');
  if (p.topic > 0) r.push('fala do tema pedido');
  if (p.pace > 0.8) r.push('ritmo de fala rápido e denso');
  if (p.loudRel > 0.5) r.push('energia vocal acima da média');
  if (p.loudVar > 0.5) r.push('variações de intensidade (emoção)');
  if (p.sceneAct > 0.3) r.push('muita ação/mudanças de plano');
  if (p.motion > 0.6) r.push('muito movimento em cena');
  if (p.complete > 0) r.push('termina numa ideia completa');
  return r.length ? r.join(', ').replace(/^./, m => m.toUpperCase()) + '.' : 'Bom equilíbrio entre conteúdo e ritmo.';
}

function nms(cands, count) {
  const out = [];
  for (const c of cands.sort((a, b) => b.score - a.score)) {
    if (out.every(o => Math.max(0, Math.min(o.e, c.e) - Math.max(o.s, c.s)) / Math.min(o.e - o.s, c.e - c.s) < 0.3)) out.push(c);
    if (out.length >= count) break;
  }
  return out;
}

// ---------- LLM local (Ollama) ----------
export async function ollamaModel(pref) {
  try {
    const r = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(1500) });
    const names = (await r.json()).models.map(m => m.name);
    const order = [pref, 'qwen3.5:9b', 'qwen3:8b', 'gemma4:12b-it-qat', 'qwen3.5:4b', 'ministral-3:8b', 'granite3.3:8b', 'gemma3:4b-it-qat', 'phi4-mini:3.8b'].filter(Boolean);
    return order.find(m => names.includes(m)) || names.find(n => !/embed|bge|nomic/.test(n)) || null;
  } catch { return null; }
}

export async function askLLM(model, system, user, { timeout = 180000 } = {}) {
  const call = async structured => {
    const r = await fetch('http://127.0.0.1:11434/api/chat', {
      method: 'POST', signal: AbortSignal.timeout(timeout),
      body: JSON.stringify({ model, stream: false, ...(structured ? { format: 'json' } : {}), think: false, options: { temperature: 0.3, num_ctx: 16384 },
        messages: [{ role: 'system', content: system + (structured ? '' : ' Responde APENAS com um objeto JSON válido, sem texto antes ou depois, sem blocos de código.') }, { role: 'user', content: user }] }),
    });
    return r.json();
  };
  let j = await call(true);
  if (j.error && /structured output|format/i.test(j.error)) j = await call(false); // alguns modelos não suportam JSON estruturado
  if (j.error) throw new Error(j.error);
  const txt = (j.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '');
  const a = txt.indexOf('{'), b = txt.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('A IA não devolveu JSON');
  return JSON.parse(txt.slice(a, b + 1));
}

// ---------- principal ----------
export async function findMoments(asset, opts = {}, { onProgress, signal } = {}) {
  const info = asset.info;
  const minD = opts.minDur || 20, maxD = Math.max(minD + 5, opts.maxDur || 60), count = clamp(opts.count || 5, 1, 30);
  const from = opts.from || 0, to = Math.min(info.duration, opts.to || info.duration);
  const terms = (opts.prompt || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(t => t.length > 3 && !['sobre', 'clips', 'clip', 'momentos', 'melhores', 'quero', 'mostra', 'entre', 'minutos', 'segundos', 'about', 'with'].includes(t));
  onProgress?.(0.05);
  const sig = await signals(asset.path, info, { signal });
  onProgress?.(0.4);
  const sents = sentences(asset.transcript).filter(s => s.s >= from && s.e <= to);
  let cands = [];
  if (sents.length >= 3) {
    for (let i = 0; i < sents.length; i++) {
      for (let j = i; j < sents.length; j++) {
        const d = sents[j].e - sents[i].s;
        if (d > maxD) break;
        if (d >= minD) {
          const win = { s: Math.max(0, sents[i].s - 0.15), e: Math.min(info.duration, sents[j].e + 0.35), si: i, sj: j };
          const h = heuristicScore(win, sig, sents.slice(i, j + 1), terms);
          cands.push({ ...win, ...h, text: sents.slice(i, j + 1).map(x => x.text).join(' ') });
        }
      }
    }
  }
  if (!cands.length) { // sem diálogo: janelas à volta de picos de energia/ação
    const target = (minD + maxD) / 2;
    for (let s = from; s + minD <= to; s += 2) {
      const win = { s, e: Math.min(to, s + target) };
      cands.push({ ...win, ...heuristicScore(win, sig, null, terms), text: '' });
    }
  }
  let picks = nms(cands, Math.max(count * 3, 12));
  const maxH = Math.max(...picks.map(p => p.score), 0.001), minH = Math.min(...picks.map(p => p.score));
  for (const p of picks) p.hscore = Math.round(40 + 59 * (p.score - minH) / Math.max(0.001, maxH - minH));
  onProgress?.(0.55);

  let llmUsed = null;
  const model = opts.useLLM === false ? null : await ollamaModel(opts.model);
  if (model && sents.length >= 3) {
    try {
      const list = picks.map((p, k) => `#${k} [${fmt(p.s)}–${fmt(p.e)}, ${Math.round(p.e - p.s)}s] ${p.text.slice(0, 700)}`).join('\n\n');
      const sys = 'És editor de vídeo especialista em clips curtos virais (Reels, Shorts, TikTok). Respondes só em JSON válido, em português de Portugal.';
      const user = `Pedido do utilizador: "${opts.prompt || 'os momentos com mais potencial'}"\n\nCandidatos (transcrição):\n${list}\n\n` +
        `Escolhe os ${count} melhores candidatos para o pedido. Para cada um devolve: idx (número do candidato), score (0-100, potencial viral), title (máx. 8 palavras), hook (frase de abertura que prende, máx. 12 palavras), cta (chamada à ação curta), reason (porquê, 1-2 frases, cita o conteúdo).\n` +
        `Formato: {"clips":[{"idx":0,"score":90,"title":"…","hook":"…","cta":"…","reason":"…"}]}`;
      const res = await askLLM(model, sys, user);
      const chosen = (res.clips || []).filter(c => Number.isInteger(c.idx) && picks[c.idx]);
      if (chosen.length) {
        llmUsed = model;
        picks = chosen.map(c => ({ ...picks[c.idx], llm: c, finalScore: Math.round(0.65 * clamp(Number(c.score) || 50, 0, 100) + 0.35 * picks[c.idx].hscore) }));
      }
    } catch (e) { opts._llmError = e.message; }
  }
  onProgress?.(0.95);
  const items = picks.slice(0, count).map((p, k) => {
    const words = p.text.split(' ');
    return {
      id: `m${k}-${Math.round(p.s * 10)}`,
      s: Math.round(p.s * 100) / 100, e: Math.round(p.e * 100) / 100,
      score: p.finalScore ?? p.hscore,
      title: p.llm?.title || (words.length ? words.slice(0, 7).join(' ').replace(/[,.;:]$/, '') + (words.length > 7 ? '…' : '') : `Momento ${k + 1} (${fmt(p.s)})`),
      hook: p.llm?.hook || (p.text ? p.text.split(/(?<=[.!?])\s/)[0].slice(0, 90) : ''),
      cta: p.llm?.cta || 'Segue para mais.',
      reason: p.llm?.reason || reasonText(p),
      text: p.text,
      signals: Object.fromEntries(Object.entries(p.parts).map(([k2, v]) => [k2, Math.round(v * 100) / 100])),
    };
  }).sort((a, b) => b.score - a.score);
  return { items, llm: llmUsed, llmError: opts._llmError || null, prompt: opts.prompt || '', createdAt: Date.now(), params: { minD, maxD, count, from, to } };
}
