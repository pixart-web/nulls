// Processo Electron à parte para renderizar uma cena HTML quando o Nulls corre fora da app (npm start, testes).
// Também captura sites (vídeo de lançamento). Uso: electron desktop/scene-worker.mjs <job.json>
import { app } from 'electron';
import fs from 'node:fs';
import { renderInElectron, captureInElectron } from '../lib/scene-render.js';

app.dock?.hide();
app.disableHardwareAcceleration();
app.on('window-all-closed', () => { });
app.whenReady().then(async () => {
  try {
    const job = JSON.parse(fs.readFileSync(process.argv[process.argv.length - 1], 'utf8'));
    if (job.kind === 'capture') await captureInElectron(job);
    else await renderInElectron(job, { onProgress: p => process.stdout.write(`progress ${p.toFixed(3)}\n`) });
    app.exit(0);
  } catch (e) { process.stderr.write(`Error: ${e.message}\n`); app.exit(1); }
});
