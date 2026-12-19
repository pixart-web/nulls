// Exportação da linha de tempo em XML Final Cut Pro 7 (xmeml v5) — importável no Premiere Pro e no DaVinci Resolve
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function toXmeml(project, getAsset, { mediaRoot } = {}) {
  const fps = Math.round(project.fps || 30);
  const fr = s => Math.round(s * fps);
  const rate = `<rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>`;
  const files = new Map();
  const fileXml = a => {
    if (files.has(a.id)) return `<file id="file-${a.id}"/>`;
    files.set(a.id, true);
    const p = mediaRoot ? path.join(mediaRoot, path.basename(a.path)) : a.path;
    const dur = fr(a.info?.duration || 10);
    return `<file id="file-${a.id}"><name>${esc(a.name)}</name><pathurl>${esc(pathToFileURL(p).href)}</pathurl>${rate}<duration>${dur}</duration>` +
      `<media>${a.info?.width ? `<video><samplecharacteristics>${rate}<width>${a.info.displayWidth}</width><height>${a.info.height}</height></samplecharacteristics></video>` : ''}` +
      `${a.info?.audio ? `<audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>${a.info.audio.channels || 2}</channelcount></audio>` : ''}</media></file>`;
  };
  const clipItem = (c, kind, idx) => {
    const a = getAsset(c.assetId); if (!a) return '';
    const sp = c.speed || 1, len = (c.out - c.in) / sp;
    const filters = sp !== 1 ? `<filter><effect><name>Time Remap</name><effectid>timeremap</effectid><effectcategory>motion</effectcategory><effecttype>motion</effecttype><mediatype>video</mediatype>` +
      `<parameter><parameterid>speed</parameterid><name>speed</name><value>${Math.round(sp * 100)}</value></parameter></effect></filter>` : '';
    const vol = kind === 'audio' && (c.volume ?? 1) !== 1 ? `<filter><effect><name>Audio Levels</name><effectid>audiolevels</effectid><effectcategory>audiolevels</effectcategory><effecttype>audiolevels</effecttype><mediatype>audio</mediatype><parameter><parameterid>level</parameterid><name>Level</name><value>${c.volume}</value></parameter></effect></filter>` : '';
    return `<clipitem id="${kind}-${c.id}-${idx}"><name>${esc(a.name)}</name><enabled>TRUE</enabled><duration>${fr(a.info?.duration || len)}</duration>${rate}` +
      `<start>${fr(c.start)}</start><end>${fr(c.start + len)}</end><in>${fr(c.in)}</in><out>${fr(c.out)}</out>${fileXml(a)}${filters}${vol}</clipitem>`;
  };
  const vTracks = project.tracks.filter(t => t.kind === 'video').map(t => `<track>${t.clips.map((c, i) => clipItem(c, 'video', i)).join('')}<enabled>${t.hidden ? 'FALSE' : 'TRUE'}</enabled><locked>${t.locked ? 'TRUE' : 'FALSE'}</locked></track>`).join('');
  const aSrc = [...project.tracks.filter(t => t.kind === 'video'), ...project.tracks.filter(t => t.kind === 'audio')];
  const aTracks = aSrc.map(t => `<track>${t.clips.filter(c => getAsset(c.assetId)?.info?.audio).map((c, i) => clipItem(c, 'audio', i)).join('')}<enabled>${t.muted ? 'FALSE' : 'TRUE'}</enabled></track>`).join('');
  const markers = (project.markers || []).map(m => `<marker><name>${esc(m.label || 'Marcador')}</name><comment>${esc(m.label || '')}</comment><in>${fr(m.t)}</in><out>-1</out></marker>`).join('');
  const dur = Math.max(1, ...project.tracks.filter(t => t.kind !== 'fx').flatMap(t => t.clips.map(c => t.kind === 'text' ? c.start + c.dur : c.start + (c.out - c.in) / (c.speed || 1))));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="5"><sequence id="seq-${project.id}"><name>${esc(project.name)}</name><duration>${fr(dur)}</duration>${rate}` +
    `<timecode>${rate}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>${markers}` +
    `<media><video><format><samplecharacteristics>${rate}<width>${project.width}</width><height>${project.height}</height><pixelaspectratio>square</pixelaspectratio></samplecharacteristics></format>${vTracks}</video>` +
    `<audio><numOutputChannels>2</numOutputChannels>${aTracks}</audio></media></sequence></xmeml>\n`;
}
