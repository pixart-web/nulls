// Janela do teleponto: texto a deslizar, controlado pela vista Gravar (BroadcastChannel) ou pelo teclado.
// Na app para Mac a janela fica por cima de tudo e é excluída das gravações de ecrã (setContentProtection).
const $ = s => document.querySelector(s);
const ch = new BroadcastChannel('nulls-prompter');
let cfg = { text: '', speed: 1, size: 44, mirror: false, follow: false };
let y = 0, playing = false, last = 0, level = 0, mic = null, analyser = null, buf = null;
const BASE = 34; // px/s a 1×, para tamanho 44

function apply() {
  const t = $('#text'); t.textContent = cfg.text; t.style.fontSize = cfg.size + 'px';
  $('#empty').hidden = !!cfg.text.trim();
  $('#spd').textContent = cfg.speed.toFixed(1).replace('.', ',') + '×';
  $('#follow').classList.toggle('on', cfg.follow); $('#lvl').hidden = !cfg.follow;
  if (cfg.follow) startMic(); else stopMic();
  draw();
}
function draw() {
  const top = innerHeight * 0.38 - cfg.size * 0.7;
  const max = $('#text').scrollHeight; if (y > max) { y = max; setPlaying(false); }
  $('#text').style.transform = `translateY(${top - y}px)${cfg.mirror ? ' scaleX(-1)' : ''}`;
}
function setPlaying(v) { playing = v; $('#play').textContent = v ? '❚❚ Pausa' : '▶ Iniciar'; $('#play').classList.toggle('on', v); last = performance.now(); ch.postMessage({ type: 'state', playing, y }); }
function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (playing) {
    if (analyser) { analyser.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v; level = level * 0.8 + Math.sqrt(s / buf.length) * 0.2; $('#lvl i').style.width = Math.min(100, level * 900) + '%'; }
    const talking = !cfg.follow || level > 0.012;
    if (talking) { y += BASE * cfg.speed * (cfg.size / 44) * dt; draw(); }
  }
  requestAnimationFrame(tick);
}
async function startMic() {
  if (mic) return;
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const ac = new AudioContext(); analyser = ac.createAnalyser(); analyser.fftSize = 1024; buf = new Float32Array(analyser.fftSize);
    ac.createMediaStreamSource(mic).connect(analyser);
  } catch { cfg.follow = false; mic = null; apply(); }
}
function stopMic() { mic?.getTracks().forEach(t => t.stop()); mic = null; analyser = null; }

ch.onmessage = ({ data: m }) => {
  if (m.type === 'config') { cfg = { ...cfg, ...m.cfg }; apply(); }
  else if (m.type === 'play') setPlaying(true);
  else if (m.type === 'pause') setPlaying(false);
  else if (m.type === 'reset') { y = 0; draw(); setPlaying(false); }
  else if (m.type === 'ping') ch.postMessage({ type: 'state', playing, y });
};
const speed = d => { cfg.speed = Math.round(Math.min(4, Math.max(0.2, cfg.speed + d)) * 10) / 10; apply(); ch.postMessage({ type: 'speed', speed: cfg.speed }); };
$('#play').onclick = () => setPlaying(!playing);
$('#back').onclick = () => { y = 0; draw(); };
$('#slow').onclick = () => speed(-0.1); $('#fast').onclick = () => speed(0.1);
$('#follow').onclick = () => { cfg.follow = !cfg.follow; apply(); };
addEventListener('keydown', e => {
  if (e.key === ' ') { e.preventDefault(); setPlaying(!playing); }
  else if (e.key === 'ArrowRight') speed(0.1); else if (e.key === 'ArrowLeft') speed(-0.1);
  else if (e.key === 'ArrowUp') { y = Math.max(0, y - cfg.size * 3); draw(); } else if (e.key === 'ArrowDown') { y += cfg.size * 3; draw(); }
  else if (e.key === 'Escape') window.close();
});
addEventListener('wheel', e => { y = Math.max(0, y + e.deltaY); draw(); }, { passive: true });
addEventListener('resize', draw);
fetch('/api/prompter').then(r => r.json()).then(c => { cfg = { ...cfg, ...c }; apply(); }).catch(apply);
requestAnimationFrame(t => { last = t; tick(t); });
