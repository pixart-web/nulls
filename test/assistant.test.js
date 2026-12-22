// Assistente de edição: regras em português, validação do que vem do modelo e aplicação ao projeto
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruleIntents, validateActions, applyActions, projectSummary, catalogText, ACTIONS } from '../public/js/shared/assistant.js';

let n = 0; const uid = () => 'u' + (++n);
const proj = () => ({ id: 'p', name: 'Teste', width: 1920, height: 1080, fps: 30, tracks: [
  { id: 't1', kind: 'text', name: 'Texto', clips: [] },
  { id: 'v1', kind: 'video', name: 'Vídeo 1', clips: [{ id: 'a', assetId: 'va', start: 0, in: 0, out: 4 }, { id: 'b', assetId: 'img', start: 4, in: 0, out: 3 }, { id: 'c', assetId: 'vb', start: 7, in: 0, out: 5 }] },
  { id: 'm', kind: 'audio', role: 'music', name: 'Música', clips: [{ id: 'mu', assetId: 'song', start: 0, in: 0, out: 12, volume: 1 }] },
] });
const ctx = (extra = {}) => ({ uid, playhead: 2, selected: new Set(['a']), words: [], assetKind: id => (id === 'img' ? 'image' : 'video'), ...extra });

test('regras: pedidos comuns em português', () => {
  const ops = m => ruleIntents(m).map(a => a.op);
  assert.deepEqual(ops('Põe legendas de 2 palavras'), ['captions']);
  assert.equal(ruleIntents('Põe legendas de 2 palavras')[0].words, 2);
  assert.equal(ruleIntents('tira as legendas')[0].on, false);
  assert.deepEqual(ruleIntents('Transições suaves em todos os cortes')[0], { op: 'transitions', type: 'dissolve', dur: 0.6 });
  assert.equal(ruleIntents('transições aleatórias')[0].type, 'random');
  assert.deepEqual(ops('Efeito chuva em todo o vídeo'), ['effect']);
  assert.equal(ruleIntents('aplica um efeito de neve')[0].fx, 'snow');
  assert.deepEqual(ruleIntents('Título «Bem-vindos» no início')[0].text, 'Bem-vindos');
  assert.equal(ruleIntents('Título «Bem-vindos» no início')[0].at, 0);
  assert.deepEqual(ruleIntents('Passa para formato vertical')[0], { op: 'format', ratio: '9:16' });
  const mu = ruleIntents('Música mais baixa quando falo')[0];
  assert.equal(mu.op, 'music'); assert.equal(mu.volume, 0.35);
  assert.deepEqual(ops('Tira as pausas e os silêncios'), ['autoedit']);
  assert.deepEqual(ruleIntents('corta de 2 a 3,5 s')[0], { op: 'cut', from: 2, to: 3.5 });
  assert.deepEqual(ops('olá, como estás?'), []);
});

test('validação: só ações e valores do catálogo', () => {
  const v = validateActions([{ op: 'effect', fx: 'nao-existe' }, { op: 'apagar_tudo' }, { op: 'speed', value: 99 }, { op: 'format', ratio: '3:2' }, { op: 'title', text: '' }, { op: 'cut', from: 5, to: 2 }, { op: 'effect', fx: 'vhs', amount: 7 }]);
  assert.deepEqual(v.map(a => a.op), ['speed', 'effect']);
  assert.equal(v[0].value, 4); assert.equal(v[1].amount, 1);
  assert.ok(catalogText().includes('transitions') && Object.keys(ACTIONS).length >= 12);
});

test('aplicar: título, efeito, transições, animação, música, formato, corte, legendas', () => {
  const P = proj();
  const r = applyActions(P, validateActions([
    { op: 'title', text: 'Olá', kind: 'titulo' }, { op: 'effect', fx: 'rain' }, { op: 'transitions', type: 'dissolve', dur: 0.5 },
    { op: 'animate', target: 'imagens', in: 'fade' }, { op: 'kenburns', target: 'imagens' }, { op: 'music', volume: 0.3, duck: true },
    { op: 'format', ratio: '9:16' }, { op: 'captions', on: true, words: 2 }, { op: 'speed', value: 2, target: 'selecionados' },
  ]), ctx());
  assert.equal(r.skipped.length, 0, r.skipped.join('; '));
  assert.equal(r.done.length, 10);
  assert.equal(P.tracks.find(t => t.kind === 'text').clips[0].text, 'Olá');
  assert.equal(P.tracks.find(t => t.kind === 'text').clips[0].start, 2, 'no cursor');
  const fx = P.tracks.find(t => t.kind === 'fx'); assert.equal(fx.clips[0].fx, 'rain'); assert.equal(fx.clips[0].dur, 12);
  const v = P.tracks.find(t => t.id === 'v1').clips;
  assert.equal(v[0].transition, undefined); assert.equal(v[1].transition.type, 'dissolve'); assert.equal(v[2].transition.dur, 0.5);
  assert.equal(v[1].anim.in, 'fade'); assert.equal(v[1].keyframes.scale.length, 2); assert.equal(v[0].anim, undefined, 'só a imagem');
  assert.equal(v[0].speed, 2); assert.equal(v[2].speed, undefined, 'só o selecionado');
  assert.equal(P.tracks.find(t => t.role === 'music').clips[0].volume, 0.3); assert.equal(P.duck, true);
  assert.deepEqual([P.width, P.height], [1080, 1920]);
  assert.equal(P.captions.enabled, true); assert.equal(P.captions.maxWords, 2);
  const s = projectSummary(P, { playhead: 1, selected: new Set(['a']), assetName: id => id });
  assert.ok(s.includes('1080×1920') && s.includes('(selecionado)') && s.includes('Chuva'));
});

test('aplicar: corte fecha o espaço; montagem sem transcrição explica o que falta', () => {
  const P = proj();
  const r = applyActions(P, validateActions([{ op: 'cut', from: 1, to: 2 }, { op: 'autoedit' }]), ctx());
  assert.equal(r.done.length, 1); assert.match(r.skipped[0], /transcrição/);
  const ends = P.tracks.find(t => t.id === 'v1').clips.map(c => c.start + (c.out - c.in));
  assert.ok(Math.abs(Math.max(...ends) - 11) < 0.01, `duração 11 s: ${ends}`);
  const r2 = applyActions(proj(), validateActions([{ op: 'speed', value: 2 }]), ctx({ selected: new Set() }));
  assert.match(r2.skipped[0], /Seleciona/);
});
