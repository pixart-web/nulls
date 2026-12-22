// Assistente de edição: um pedido em linguagem natural → lista de ações sobre o projeto.
// O modelo local (Ollama) escolhe as ações a partir deste catálogo; sem modelo, as regras em português resolvem os
// pedidos mais comuns. As ações são aplicadas pelo editor num só passo (⌘Z desfaz tudo).
import { EFFECTS, newFxClip, fxLabel } from './effects.js';
import { TRANSITIONS, randomTransition, trLabel } from './transitions.js';
import { ANIM_IN, ANIM_OUT, ANIM_LOOP, animLabel } from './animations.js';
import { planAutoEdit, applyCuts, GRADES } from './autoedit.js';

export const RATIOS = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350] };

// catálogo: nome → descrição e parâmetros (para o modelo e para validar)
export const ACTIONS = {
  title: { d: 'Texto/título no ecrã', p: { text: 'texto', at: 'segundos (opcional, omissão = cursor)', dur: 'segundos (omissão 3)', kind: 'titulo|subtitulo|oraculo' } },
  effect: { d: 'Efeito visual', p: { fx: `um de: ${EFFECTS.map(e => e.id).join(', ')}`, from: 'segundos (opcional)', to: 'segundos (opcional; sem from/to = todo o vídeo)', amount: '0–1 (opcional)' } },
  clear_effects: { d: 'Tirar todos os efeitos visuais', p: {} },
  transitions: { d: 'Transição em todos os cortes da pista de vídeo principal', p: { type: `um de: ${TRANSITIONS.map(t => t.id).join(', ')}, ou "aleatorias", ou "nenhuma"`, dur: 'segundos (omissão 0.6)' } },
  animate: { d: 'Animar clips (imagens ou todos)', p: { target: 'imagens|todos|selecionados', in: `entrada: ${ANIM_IN.map(a => a.id).join(', ')}`, out: `saída: ${ANIM_OUT.map(a => a.id).join(', ')}`, loop: `contínua: ${ANIM_LOOP.map(a => a.id).join(', ')}` } },
  kenburns: { d: 'Zoom lento nas imagens', p: { target: 'imagens|todos|selecionados' } },
  autoedit: { d: 'Montagem automática pela fala (precisa de transcrição)', p: { fillers: 'true/false', retakes: 'true/false', pauses: 'true/false', gap: 'segundos de pausa mínima' } },
  captions: { d: 'Ligar ou desligar legendas automáticas', p: { on: 'true/false', style: 'bold|clean|karaoke|box|minimal', words: 'palavras por linha (opcional)' } },
  grade: { d: 'Correção de cor geral', p: { look: 'quente|frio|vivido|cinema|preto e branco' } },
  speed: { d: 'Velocidade dos clips selecionados ou de todos', p: { value: '0.25–4', target: 'selecionados|todos' } },
  music: { d: 'Volume da música e baixar quando há fala', p: { volume: '0–1 (opcional)', duck: 'true/false (opcional)', level: 'light|medium|strong' } },
  format: { d: 'Formato do projeto', p: { ratio: Object.keys(RATIOS).join('|') } },
  cut: { d: 'Cortar um intervalo de tempo e fechar o espaço', p: { from: 'segundos', to: 'segundos' } },
  marker: { d: 'Marcador na linha de tempo', p: { at: 'segundos', label: 'texto' } },
  seek: { d: 'Mover o cursor', p: { at: 'segundos' } },
};

export function catalogText() {
  return Object.entries(ACTIONS).map(([k, v]) => `- ${k}: ${v.d}. Parâmetros: ${Object.entries(v.p).map(([a, b]) => `${a} (${b})`).join('; ') || 'nenhum'}`).join('\n');
}

// ---------- validação ----------
const num = (v, lo, hi, def) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def; };
const bool = (v, def) => v === undefined || v === null || v === '' ? def : v === true || v === 'true' || v === 1 || v === 'sim';
const FX_IDS = new Set(EFFECTS.map(e => e.id)), TR_IDS = new Set(TRANSITIONS.map(t => t.id));
const AN = { in: new Set(ANIM_IN.map(a => a.id)), out: new Set(ANIM_OUT.map(a => a.id)), loop: new Set(ANIM_LOOP.map(a => a.id)) };
const LOOKS = { quente: 'warm', warm: 'warm', frio: 'cold', cold: 'cold', vivido: 'vivid', 'vívido': 'vivid', vivid: 'vivid', cinema: 'cinema35', 'preto e branco': 'bw', pb: 'bw', bw: 'bw', 'azul e laranja': 'tealorange' };

export function validateActions(list) {
  const out = [];
  for (const a of Array.isArray(list) ? list.slice(0, 12) : []) {
    const op = String(a?.op || a?.action || '').toLowerCase(); if (!ACTIONS[op]) continue;
    const x = { op };
    if (op === 'title') { x.text = String(a.text || '').slice(0, 140).trim(); if (!x.text) continue; x.at = a.at == null ? null : num(a.at, 0, 36000, null); x.dur = num(a.dur, 0.5, 60, 3); x.kind = ['titulo', 'subtitulo', 'oraculo'].includes(a.kind) ? a.kind : 'titulo'; }
    if (op === 'effect') { if (!FX_IDS.has(a.fx)) continue; x.fx = a.fx; x.from = a.from == null ? null : num(a.from, 0, 36000, null); x.to = a.to == null ? null : num(a.to, 0, 36000, null); x.amount = num(a.amount, 0, 1, 0.85); }
    if (op === 'transitions') { const t = String(a.type || 'dissolve').toLowerCase(); x.type = /aleat|random/.test(t) ? 'random' : /nenhum|none|tirar/.test(t) ? 'none' : TR_IDS.has(t) ? t : 'dissolve'; x.dur = num(a.dur, 0.1, 3, 0.6); }
    if (op === 'animate') { x.target = ['imagens', 'todos', 'selecionados'].includes(a.target) ? a.target : 'imagens'; for (const k of ['in', 'out', 'loop']) if (AN[k].has(a[k])) x[k] = a[k]; if (!x.in && !x.out && !x.loop) continue; }
    if (op === 'kenburns') x.target = ['imagens', 'todos', 'selecionados'].includes(a.target) ? a.target : 'imagens';
    if (op === 'autoedit') { x.fillers = bool(a.fillers, true); x.retakes = bool(a.retakes, true); x.restarts = bool(a.restarts, true); x.pauses = bool(a.pauses, true); x.gap = num(a.gap, 0.3, 5, 0.7); }
    if (op === 'captions') { x.on = bool(a.on, true); x.style = ['bold', 'clean', 'karaoke', 'box', 'minimal'].includes(a.style) ? a.style : null; x.words = a.words == null ? null : num(a.words, 1, 12, null); }
    if (op === 'grade') { const l = LOOKS[String(a.look || '').toLowerCase()]; if (!l) continue; x.fx = l; }
    if (op === 'speed') { x.value = num(a.value, 0.25, 4, 1); x.target = a.target === 'todos' ? 'todos' : 'selecionados'; }
    if (op === 'music') { x.volume = a.volume == null ? null : num(a.volume, 0, 1, null); x.duck = a.duck == null ? null : bool(a.duck, true); x.level = ['light', 'medium', 'strong'].includes(a.level) ? a.level : null; }
    if (op === 'format') { if (!RATIOS[a.ratio]) continue; x.ratio = a.ratio; }
    if (op === 'cut') { x.from = num(a.from, 0, 36000, null); x.to = num(a.to, 0, 36000, null); if (x.from == null || x.to == null || x.to - x.from < 0.05) continue; }
    if (op === 'marker') { x.at = num(a.at, 0, 36000, 0); x.label = String(a.label || '').slice(0, 80); }
    if (op === 'seek') x.at = num(a.at, 0, 36000, 0);
    out.push(x);
  }
  return out;
}

// ---------- regras (sem modelo) ----------
const strip = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function secs(txt) { // «aos 12 s», «0:12», «1m20»
  const m = txt.match(/(\d+):(\d{1,2})(?:[.,](\d+))?/); if (m) return Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number('0.' + m[3]) : 0);
  const s = txt.match(/(\d+(?:[.,]\d+)?)\s*(?:s|seg|segundos?)\b/); if (s) return Number(s[1].replace(',', '.'));
  return null;
}
export function ruleIntents(message) {
  const raw = String(message || ''), t = strip(raw), acts = [];
  const quoted = raw.match(/[«"“']([^»"”']{1,140})[»"”']/)?.[1];
  if (/(titulo|texto|escreve|legenda a dizer|poe .*a dizer)/.test(t) && quoted) acts.push({ op: 'title', text: quoted, at: /(no |ao )(inicio|comeco)/.test(t) ? 0 : secs(t), kind: /subtitulo/.test(t) ? 'subtitulo' : /nome|oraculo|lower/.test(t) ? 'oraculo' : 'titulo' });
  if (/(montagem automatica|muletas|hesita|arranques|tomadas repetidas|limpa a fala)/.test(t)) acts.push({ op: 'autoedit', pauses: /pausa|silenc/.test(t) || /montagem automatica/.test(t) });
  else if (/(silencio|pausas)/.test(t) && /(tira|corta|remove|elimina)/.test(t)) acts.push({ op: 'autoedit', fillers: false, retakes: false, restarts: false, pauses: true });
  if (/legenda/.test(t) && !quoted) acts.push({ op: 'captions', on: !/(tira|desliga|sem legendas|remove)/.test(t), words: /2 palavras|duas palavras/.test(t) ? 2 : null });
  if (/transic/.test(t)) acts.push({ op: 'transitions', type: /(tira|remove|sem transic|nenhuma)/.test(t) ? 'nenhuma' : /aleat/.test(t) ? 'aleatorias' : /preto/.test(t) ? 'black' : /zoom/.test(t) ? 'zoomin' : 'dissolve' });
  const fxWords = [['chuva', 'rain'], ['neve', 'snow'], ['vhs', 'vhs'], ['glitch', 'glitch'], ['cinema', 'cinema35'], ['grao', 'cinema35'], ['bokeh', 'bokeh'], ['fagulha', 'embers'], ['poeira', 'dust'], ['reflexo', 'flare'], ['flare', 'flare'], ['neblina', 'fog'], ['nevoeiro', 'fog'], ['super 8', 'super8'], ['vintage', 'vintage'], ['sonho', 'dreamy'], ['tremer', 'shake'], ['noir', 'noir']];
  for (const [w, fx] of fxWords) if (t.includes(w) && /(efeito|poe|aplica|mete|adiciona|com|da um|quero)/.test(t) && !acts.some(a => a.fx === fx)) acts.push({ op: 'effect', fx });
  if (/(tira|remove|sem) (os )?efeitos/.test(t)) acts.push({ op: 'clear_effects' });
  for (const [w, look] of [['quente', 'quente'], ['frio', 'frio'], ['preto e branco', 'preto e branco'], ['vivo', 'vivido'], ['vivido', 'vivido'], ['azul e laranja', 'azul e laranja']]) if (t.includes(w) && /(cor|look|tom|imagem|deixa|poe|mais)/.test(t)) { acts.push({ op: 'grade', look }); break; }
  const fmt = t.match(/\b(9:16|16:9|1:1|4:5)\b/)?.[1] || (/(vertical|reels|tiktok|shorts)/.test(t) ? '9:16' : /(quadrado)/.test(t) ? '1:1' : /(horizontal|youtube)/.test(t) && /formato/.test(t) ? '16:9' : null);
  if (fmt && /(formato|vertical|reels|tiktok|shorts|quadrado|passa|converte|muda)/.test(t)) acts.push({ op: 'format', ratio: fmt });
  if (/musica/.test(t)) { const lower = /(baixa|mais baixa|menos alta|abaixa)/.test(t), up = /(sobe|mais alta|aumenta)/.test(t); if (lower || up || /fala/.test(t)) acts.push({ op: 'music', volume: lower ? 0.35 : up ? 0.9 : null, duck: /fala|voz/.test(t) ? true : null }); }
  const sp = t.match(/(\d+(?:[.,]\d+)?)\s*x\b/); if (sp && /(velocidade|acelera|camara lenta|rapido|lento)/.test(t)) acts.push({ op: 'speed', value: Number(sp[1].replace(',', '.')), target: /todos|tudo/.test(t) ? 'todos' : 'selecionados' });
  else if (/camara lenta/.test(t)) acts.push({ op: 'speed', value: 0.5, target: /todos|tudo/.test(t) ? 'todos' : 'selecionados' });
  if (/(zoom lento|ken burns)/.test(t)) acts.push({ op: 'kenburns', target: /todos|tudo/.test(t) ? 'todos' : 'imagens' });
  const an = [['aparecer', 'fade'], ['ressalto', 'rebound'], ['balao', 'balloon'], ['rodar', 'spin'], ['pulsar', 'pulse'], ['flutuar', 'float']].find(([w]) => t.includes(w) && /anima/.test(t));
  if (an) acts.push({ op: 'animate', target: /todos/.test(t) ? 'todos' : 'imagens', ...(ANIM_LOOP.some(a => a.id === an[1]) ? { loop: an[1] } : { in: an[1] }) });
  const range = t.match(/(?:corta|tira|apaga)\D{0,20}(?:de|dos?|entre)\s*(\d+(?:[.,]\d+)?)\s*(?:s|seg)?\s*(?:a|ate|e)\s*(\d+(?:[.,]\d+)?)\s*(?:s|seg)/);
  if (range) acts.push({ op: 'cut', from: Number(range[1].replace(',', '.')), to: Number(range[2].replace(',', '.')) });
  if (/marcador/.test(t)) acts.push({ op: 'marker', at: secs(t) ?? 0, label: quoted || '' });
  return validateActions(acts);
}

// ---------- aplicar ----------
const STYLE = {
  titulo: { style: { size: 120, weight: 'black', stroke: 6, uppercase: true }, pos: { x: 0.5, y: 0.5 }, anim: 'pop' },
  subtitulo: { style: { size: 64, weight: 'bold' }, pos: { x: 0.5, y: 0.62 }, anim: 'fade' },
  oraculo: { style: { size: 46, weight: 'bold', box: true, boxColor: '#000000C0' }, pos: { x: 0.24, y: 0.82 }, anim: 'slide' },
};
const end = (t, c) => t.kind === 'text' || t.kind === 'fx' ? c.start + c.dur : c.start + (c.out - c.in) / (c.speed || 1);
export const projectLength = P => Math.max(0, ...P.tracks.filter(t => t.kind !== 'fx').flatMap(t => t.clips.map(c => end(t, c))));

// ctx: { uid, playhead, selected: Set de ids, words: palavras da linha de tempo (para a montagem), assetKind(id) }
export function applyActions(P, actions, ctx) {
  const done = [], skipped = [], uid = ctx.uid;
  const D = () => projectLength(P);
  const visual = () => P.tracks.filter(t => t.kind === 'video').flatMap(t => t.clips.map(c => ({ t, c })));
  const pick = target => visual().filter(({ c }) => target === 'todos' ? true : target === 'selecionados' ? ctx.selected?.has(c.id) : ctx.assetKind?.(c.assetId) === 'image');
  const fxTrack = (s, e) => {
    let tr = P.tracks.find(x => x.kind === 'fx' && !x.locked && !x.clips.some(c => c.start < e - 0.001 && c.start + c.dur > s + 0.001));
    if (!tr) { tr = { id: uid(), kind: 'fx', name: 'Efeitos', clips: [] }; const i = P.tracks.findIndex(x => x.kind === 'text'); P.tracks.splice(i < 0 ? P.tracks.length : i, 0, tr); }
    return tr;
  };
  for (const a of actions) {
    if (a.op === 'title') {
      const st = STYLE[a.kind] || STYLE.titulo, start = Math.max(0, a.at ?? ctx.playhead ?? 0);
      let tr = P.tracks.find(x => x.kind === 'text' && !x.locked && !x.clips.some(c => c.start < start + a.dur && c.start + c.dur > start));
      if (!tr) { tr = { id: uid(), kind: 'text', name: `Texto ${P.tracks.filter(x => x.kind === 'text').length + 1}`, clips: [] }; P.tracks.unshift(tr); }
      tr.clips.push({ id: uid(), start, dur: a.dur, text: a.text, style: { ...st.style }, pos: { ...st.pos }, anim: st.anim });
      done.push(`Texto «${a.text}» aos ${start.toFixed(1)} s`);
    } else if (a.op === 'effect' || a.op === 'grade') {
      const L = D(); if (!L) { skipped.push('Não há vídeo para aplicar o efeito.'); continue; }
      const s = Math.max(0, a.from ?? 0), e = Math.min(L, a.to ?? L); if (e - s < 0.2) { skipped.push(`Intervalo curto demais para «${fxLabel(a.fx)}».`); continue; }
      const c = newFxClip(a.fx, Math.round(s * 1000) / 1000, Math.round((e - s) * 1000) / 1000, uid()); c.amount = a.op === 'grade' ? 0.6 : a.amount; c.byAssistant = true;
      fxTrack(s, e).clips.push(c);
      done.push(`${a.op === 'grade' ? 'Cor' : 'Efeito'} «${fxLabel(a.fx)}» ${a.from == null && a.to == null ? 'em todo o vídeo' : `de ${s.toFixed(1)} a ${e.toFixed(1)} s`}`);
    } else if (a.op === 'clear_effects') {
      let n = 0; for (const t of P.tracks.filter(t => t.kind === 'fx' && !t.locked)) { n += t.clips.length; t.clips = []; }
      P.tracks = P.tracks.filter(t => t.kind !== 'fx' || t.clips.length || t.locked);
      done.push(n ? `${n} efeito(s) retirado(s)` : 'Não havia efeitos'); 
    } else if (a.op === 'transitions') {
      const t = P.tracks.find(x => x.kind === 'video' && x.clips.length); if (!t) { skipped.push('Não há clips de vídeo.'); continue; }
      const cs = [...t.clips].sort((x, y) => x.start - y.start);
      if (cs.length < 2) { skipped.push('Só há um clip na pista de vídeo: ainda não há cortes onde pôr transições.'); continue; }
      cs.forEach((c, i) => { if (i) c.transition = a.type === 'none' ? null : { type: a.type === 'random' ? randomTransition() : a.type, dur: a.dur }; });
      done.push(a.type === 'none' ? 'Transições retiradas' : `${a.type === 'random' ? 'Transições aleatórias' : `Transição «${trLabel(a.type)}»`} em ${Math.max(0, cs.length - 1)} corte(s)`);
    } else if (a.op === 'animate') {
      const list = pick(a.target); if (!list.length) { skipped.push(a.target === 'imagens' ? 'Não há imagens para animar.' : 'Não há clips para animar.'); continue; }
      for (const { c } of list) { c.anim = { ...(c.anim || {}) }; for (const k of ['in', 'out', 'loop']) if (a[k]) { c.anim[k] = a[k]; if (k !== 'loop') c.anim[k + 'Dur'] = 0.8; } }
      done.push(`Animação ${[a.in && `de entrada «${animLabel('in', a.in)}»`, a.out && `de saída «${animLabel('out', a.out)}»`, a.loop && `contínua «${animLabel('loop', a.loop)}»`].filter(Boolean).join(', ')} em ${list.length} clip(s)`);
    } else if (a.op === 'kenburns') {
      const list = pick(a.target); if (!list.length) { skipped.push('Não há imagens para o zoom lento.'); continue; }
      for (const { t, c } of list) { const L = end(t, c) - c.start; c.keyframes = { ...(c.keyframes || {}), scale: [{ t: 0, v: 1, e: 'inout' }, { t: Math.round(L * 1000) / 1000, v: 1.15 }] }; }
      done.push(`Zoom lento em ${list.length} clip(s)`);
    } else if (a.op === 'autoedit') {
      if (!ctx.words?.length) { skipped.push('A montagem automática precisa da transcrição: transcreve os clips primeiro (Transcrição).'); continue; }
      const plan = planAutoEdit(ctx.words, { fillers: a.fillers, restarts: a.restarts, retakes: a.retakes, pauses: a.pauses, gap: a.gap, duration: D() });
      if (!plan.ranges.length) { done.push('Montagem: nada para cortar'); continue; }
      applyCuts(P, plan.ranges, { uid });
      done.push(`Montagem automática: ${plan.ranges.length} corte(s), −${plan.removed.toFixed(1)} s`);
    } else if (a.op === 'captions') {
      P.captions = { ...(P.captions || { style: 'bold', size: 64 }), enabled: a.on };
      if (a.style) P.captions.style = a.style; if (a.words) P.captions.maxWords = a.words;
      done.push(a.on ? `Legendas ligadas${a.words ? ` (${a.words} palavras)` : ''}` : 'Legendas desligadas');
    } else if (a.op === 'speed') {
      const list = (a.target === 'todos' ? visual() : visual().filter(({ c }) => ctx.selected?.has(c.id))).filter(({ c }) => ctx.assetKind?.(c.assetId) !== 'image');
      if (!list.length) { skipped.push(a.target === 'todos' ? 'Não há vídeos.' : 'Seleciona primeiro os clips a acelerar ou abrandar.'); continue; }
      for (const { c } of list) c.speed = a.value;
      done.push(`Velocidade ${a.value}× em ${list.length} clip(s)`);
    } else if (a.op === 'music') {
      const mt = P.tracks.filter(t => t.role === 'music');
      if (a.volume != null) { if (!mt.some(t => t.clips.length)) skipped.push('Não há música no projeto.'); else { for (const t of mt) for (const c of t.clips) c.volume = a.volume; done.push(`Música a ${Math.round(a.volume * 100)}%`); } }
      if (a.duck != null) { P.duck = a.duck; if (a.level) P.duckLevel = a.level; done.push(a.duck ? 'A música baixa quando há fala' : 'A música já não baixa com a fala'); }
    } else if (a.op === 'format') {
      const [w, h] = RATIOS[a.ratio]; P.width = w; P.height = h;
      done.push(`Formato ${a.ratio} (${w}×${h})`);
    } else if (a.op === 'cut') {
      const L = D(); const s = Math.min(a.from, L), e = Math.min(a.to, L); if (e - s < 0.05) { skipped.push('O intervalo a cortar está fora do vídeo.'); continue; }
      applyCuts(P, [{ s, e }], { uid }); done.push(`Cortado de ${s.toFixed(1)} a ${e.toFixed(1)} s`);
    } else if (a.op === 'marker') {
      (P.markers ||= []).push({ id: uid(), t: a.at, label: a.label }); done.push(`Marcador aos ${a.at.toFixed(1)} s`);
    } else if (a.op === 'seek') { done.push(`Cursor aos ${a.at.toFixed(1)} s`); }
  }
  return { done, skipped };
}

// resumo do projeto para o modelo
export function projectSummary(P, { playhead = 0, selected = new Set(), assetName = () => '', hasWords = false } = {}) {
  const tr = P.tracks.map(t => `${t.kind}${t.role ? '/' + t.role : ''} «${t.name || ''}»: ${t.clips.length} clip(s)` + (t.kind === 'video' ? ` [${t.clips.slice(0, 8).map(c => `${assetName(c.assetId)} ${c.start.toFixed(1)}–${end(t, c).toFixed(1)} s${selected.has(c.id) ? ' (selecionado)' : ''}`).join(', ')}]` : t.kind === 'fx' ? ` [${t.clips.map(c => fxLabel(c.fx)).join(', ')}]` : t.kind === 'text' ? ` [${t.clips.slice(0, 6).map(c => `«${c.text.split('\n')[0].slice(0, 30)}»`).join(', ')}]` : '')).join('\n');
  return `Projeto «${P.name || ''}», ${P.width}×${P.height}, ${projectLength(P).toFixed(1)} s, cursor aos ${playhead.toFixed(1)} s. Legendas ${P.captions?.enabled ? 'ligadas' : 'desligadas'}. Transcrição ${hasWords ? 'disponível' : 'não feita'}.\nPistas:\n${tr}`;
}
export const GRADE_FX = GRADES;
