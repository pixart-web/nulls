// Biblioteca local de efeitos sonoros, sintetizados com o FFmpeg na primeira utilização (sem descargas nem licenças).
import fs from 'node:fs';
import path from 'node:path';
import { run } from './pipeline.js';
import { BIN } from './bin.js';

const N = '2*mod(abs(sin(t*12989.8)*43758.5453),1)-1'; // ruído branco por hash do tempo (aevalsrc)
export const SFX = [
  { id: 'whoosh', name: 'Whoosh', cat: 'Transições', d: 0.9, expr: `(${N})*pow(sin(PI*t/0.9),3)`, af: 'bandpass=f=900:t=h:w=1400,bandpass=f=1100:t=h:w=1800,volume=6' },
  { id: 'swoosh', name: 'Swoosh rápido', cat: 'Transições', d: 0.45, expr: `(${N})*pow(sin(PI*t/0.45),2)`, af: 'highpass=f=1200,lowpass=f=7000,volume=4' },
  { id: 'riser', name: 'Subida (riser)', cat: 'Transições', d: 3, expr: `0.5*sin(2*PI*(150*t+300*t*t))*t/3+0.4*(${N})*pow(t/3,2)`, af: 'highpass=f=100,volume=1.6' },
  { id: 'downer', name: 'Descida', cat: 'Transições', d: 1.6, expr: `0.7*sin(2*PI*(900*t-250*t*t))*exp(-1.2*t)`, af: 'lowpass=f=4000' },
  { id: 'impact', name: 'Impacto grave', cat: 'Impactos', d: 1.8, expr: `0.9*sin(2*PI*(45+60*exp(-8*t))*t)*exp(-2.5*t)+0.5*(${N})*exp(-30*t)`, af: 'lowpass=f=2500,acompressor=threshold=-12dB:ratio=4,volume=1.4' },
  { id: 'hit', name: 'Batida seca', cat: 'Impactos', d: 0.5, expr: `0.8*sin(2*PI*(80+200*exp(-40*t))*t)*exp(-9*t)+0.4*(${N})*exp(-60*t)`, af: 'lowpass=f=5000' },
  { id: 'pop', name: 'Pop', cat: 'Interface', d: 0.18, expr: `0.8*sin(2*PI*(350+900*exp(-35*t))*t)*exp(-28*t)`, af: 'highpass=f=150' },
  { id: 'click', name: 'Clique', cat: 'Interface', d: 0.06, expr: `(${N})*exp(-350*t)`, af: 'bandpass=f=3000:t=h:w=3000,volume=2' },
  { id: 'ding', name: 'Ding', cat: 'Interface', d: 1.6, expr: `0.5*sin(2*PI*880*t)*exp(-3*t)+0.25*sin(2*PI*1760*t)*exp(-4.5*t)+0.12*sin(2*PI*2640*t)*exp(-6*t)`, af: 'anull' },
  { id: 'notify', name: 'Notificação', cat: 'Interface', d: 0.7, expr: `0.5*sin(2*PI*660*t)*exp(-9*t)*lt(t,0.18)+0.5*sin(2*PI*990*(t-0.15))*exp(-7*(t-0.15))*gte(t,0.15)`, af: 'anull' },
  { id: 'success', name: 'Sucesso', cat: 'Interface', d: 1.2, expr: `0.35*(sin(2*PI*523.25*t)*exp(-5*t)+gte(t,0.1)*sin(2*PI*659.25*(t-0.1))*exp(-5*(t-0.1))+gte(t,0.2)*sin(2*PI*783.99*(t-0.2))*exp(-3*(t-0.2)))`, af: 'anull' },
  { id: 'error', name: 'Erro', cat: 'Interface', d: 0.5, expr: `0.35*sgn(sin(2*PI*150*t))*lt(mod(t,0.25),0.18)`, af: 'lowpass=f=2500' },
  { id: 'shutter', name: 'Obturador', cat: 'Objetos', d: 0.3, expr: `(${N})*(exp(-120*t)+0.7*gte(t,0.09)*exp(-150*(t-0.09)))`, af: 'bandpass=f=2500:t=h:w=4000,volume=2' },
  { id: 'typing', name: 'Teclado', cat: 'Objetos', d: 2.5, expr: `(${N})*exp(-300*mod(t*(7+3*sin(t*5)),1)/7)*gt(sin(t*37)+sin(t*23),-1.2)`, af: 'bandpass=f=2800:t=h:w=3500,volume=1.5' },
  { id: 'tick', name: 'Relógio (tique-taque)', cat: 'Objetos', d: 4, expr: `(${N})*exp(-500*mod(t,0.5))*(0.6+0.4*lt(mod(t,1),0.5))`, af: 'bandpass=f=4000:t=h:w=2000,volume=3' },
  { id: 'heartbeat', name: 'Batimento cardíaco', cat: 'Ambiente', d: 3, expr: `sin(2*PI*55*t)*(exp(-25*mod(t,1))+0.7*exp(-25*mod(t-0.25,1))*gte(mod(t,1),0.25))`, af: 'lowpass=f=300,volume=1.5' },
  { id: 'sparkle', name: 'Brilho mágico', cat: 'Ambiente', d: 1.5, expr: `0.25*(sin(2*PI*2093*t)*exp(-6*mod(t,0.17))+sin(2*PI*2637*t)*exp(-6*mod(t+0.08,0.13)))*exp(-1.2*t)`, af: 'aecho=0.8:0.6:60:0.4' },
  { id: 'glitch', name: 'Glitch digital', cat: 'Ambiente', d: 0.8, expr: `0.5*sgn(sin(2*PI*(200+1800*lt(mod(t*13,1),0.4))*t))*gt(sin(t*71),-0.3)`, af: 'acrusher=bits=6:samples=4,volume=0.6' },
  { id: 'wind', name: 'Vento', cat: 'Ambiente', d: 6, expr: `(${N})*(0.5+0.5*sin(2*PI*0.3*t))`, af: 'lowpass=f=500,bandpass=f=350:t=h:w=500,volume=4' },
  { id: 'drone', name: 'Tensão (drone)', cat: 'Ambiente', d: 8, expr: `0.25*(sin(2*PI*55*t)+0.6*sin(2*PI*82.4*t+sin(t))+0.3*sin(2*PI*110.5*t))*min(1,t/2)*min(1,(8-t)/2)`, af: 'lowpass=f=900,aecho=0.8:0.7:400:0.3' },
];

export async function ensureSfx(dir, sid) {
  const s = SFX.find(x => x.id === sid); if (!s) throw new Error('Efeito desconhecido');
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, `${s.id}.wav`);
  if (fs.existsSync(out)) return out;
  const r = await run(BIN.ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', `aevalsrc='${s.expr}':s=48000:d=${s.d}`, '-af', `${s.af},afade=t=out:st=${Math.max(0, s.d - 0.05)}:d=0.05,alimiter=limit=0.9,aformat=channel_layouts=stereo`, out]);
  if (r.code !== 0) throw new Error('Não consegui criar o efeito: ' + r.stderr.slice(0, 200));
  return out;
}
