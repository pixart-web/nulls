// Localização dos binários: usa os embutidos em vendor/ (app 100% autónoma) e recorre ao PATH só em último caso.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VENDOR = process.env.NULLS_VENDOR || path.join(ROOT, 'vendor');
const pick = name => { const p = path.join(VENDOR, 'bin', name); return fs.existsSync(p) ? p : name; };

export const BIN = {
  ffmpeg: pick('ffmpeg'),
  ffprobe: pick('ffprobe'),
  whisper: pick('whisper-cli'),
  helper: pick('nulls-helper'),
};
export const MODELS_DIR = path.join(VENDOR, 'models');
export const isBundled = name => path.isAbsolute(BIN[name]);
