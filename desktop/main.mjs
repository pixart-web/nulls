// Nulls - Video Editor — processo principal da app desktop (Electron)
import { app, BrowserWindow, dialog, shell, Menu, ipcMain, desktopCapturer, session, globalShortcut, systemPreferences } from 'electron';
import fs from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
app.setName('Nulls - Video Editor');
let win = null, port = null, captureSource = null, captureAudio = false;

// Binários e modelos embutidos: no .app ficam em Contents/Resources/vendor; em desenvolvimento em ./vendor
const vendor = app.isPackaged ? path.join(process.resourcesPath, 'vendor') : path.join(HERE, '..', 'vendor');
if (fs.existsSync(vendor)) process.env.NULLS_VENDOR = vendor;
process.env.PATH = ['/opt/homebrew/bin', '/usr/local/bin', process.env.PATH].filter(Boolean).join(':');

function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 940, minWidth: 1100, minHeight: 680,
    title: 'Nulls - Video Editor', titleBarStyle: 'hiddenInset', backgroundColor: '#0c0d0f', show: false,
    webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(HERE, 'preload.cjs') },
  });
  win.loadURL(`http://127.0.0.1:${port}/`);
  win.once('ready-to-show', () => win.show());
  if (process.env.NULLS_SNAPSHOT) { // teste automático: captura a janela e fecha
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      if (process.env.NULLS_SNAPSHOT_HASH) await win.webContents.executeJavaScript(`location.hash=${JSON.stringify(process.env.NULLS_SNAPSHOT_HASH)}`);
      await new Promise(r => setTimeout(r, 2500));
      const img = await win.webContents.capturePage();
      fs.writeFileSync(process.env.NULLS_SNAPSHOT, img.toPNG());
      app.quit();
    }, 2500));
  }
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(`http://127.0.0.1:${port}`)) { e.preventDefault(); shell.openExternal(url); } });
  // descargas: pergunta onde guardar (comportamento por omissão do Electron)
  win.on('closed', () => { win = null; });
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu', label: 'Nulls' },
    { label: 'Ficheiro', submenu: [
      { label: 'Novo projeto', accelerator: 'CmdOrCtrl+N', click: () => win?.webContents.executeJavaScript("location.hash='#/'; setTimeout(()=>document.querySelector('#newP')?.click(),300)") },
      { label: 'Importar…', accelerator: 'CmdOrCtrl+I', click: () => win?.webContents.executeJavaScript("document.querySelector('#globalFile').click()") },
      { type: 'separator' },
      { label: 'Abrir pasta de exportações', click: () => shell.openPath(path.join(process.env.NULLS_DATA, 'outputs')) },
      { type: 'separator' }, { role: 'close', label: 'Fechar janela' },
    ] },
    { role: 'editMenu', label: 'Editar' },
    { label: 'Ver', submenu: [
      ...[['Início', '#/', '1'], ['Biblioteca', '#/library', '2'], ['Editor', '#/editor', '3'], ['Clips IA', '#/autoclip', '4'], ['Melhorar', '#/enhance', '5'], ['Gravar', '#/record', '6'], ['Converter', '#/convert', '7']].map(([l, h, k]) => ({ label: l, accelerator: `CmdOrCtrl+${k}`, click: () => win?.webContents.executeJavaScript(`location.hash='${h}'`) })),
      { type: 'separator' }, { role: 'reload', label: 'Recarregar' }, { role: 'toggleDevTools', label: 'Ferramentas de programador' }, { role: 'togglefullscreen', label: 'Ecrã inteiro' },
    ] },
    { role: 'windowMenu', label: 'Janela' },
  ]));
}

ipcMain.handle('pick-folder', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
ipcMain.handle('reveal', (_, p) => { if (typeof p === 'string' && p.startsWith(process.env.NULLS_DATA)) shell.showItemInFolder(p); });
ipcMain.handle('get-sources', async () => {
  const s = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } });
  return s.map(x => ({ id: x.id, name: x.name, thumb: x.thumbnail.toDataURL() }));
});
// monitor de cliques/teclas durante a gravação (nulls-helper input-monitor)
let inputProc = null, inputEvents = [];
const helperPath = () => path.join(process.env.NULLS_VENDOR || '', 'bin', 'nulls-helper');
ipcMain.handle('input-start', () => new Promise(resolve => {
  inputEvents = []; inputProc?.kill();
  try { inputProc = spawn(helperPath(), ['input-monitor'], { stdio: ['pipe', 'pipe', 'ignore'] }); } catch { return resolve({ ok: false }); }
  let buf = '', done = false;
  inputProc.stdout.on('data', d => { buf += d; const lines = buf.split('\n'); buf = lines.pop(); for (const l of lines) { try { const e = JSON.parse(l); if (e.ready && !done) { done = true; resolve({ ok: true }); } else if (e.error && !done) { done = true; resolve({ ok: false, error: e.error }); } else if (e.t) inputEvents.push(e); } catch { } } });
  inputProc.on('exit', () => { if (!done) { done = true; resolve({ ok: false, error: 'permission' }); } });
  setTimeout(() => { if (!done) { done = true; resolve({ ok: false, error: 'timeout' }); } }, 4000);
}));
ipcMain.handle('input-stop', (_, sourceId) => {
  inputProc?.stdin.end(); inputProc = null;
  let bounds = null;
  try { bounds = JSON.parse(execFileSync(helperPath(), ['bounds', sourceId || 'screen:0:0'], { encoding: 'utf8' })); } catch { }
  return { events: inputEvents, bounds };
});
// teleponto: janela sempre por cima e excluída das capturas de ecrã
let prompterWin = null;
ipcMain.handle('prompter-open', () => {
  if (prompterWin) { prompterWin.show(); prompterWin.focus(); return true; }
  prompterWin = new BrowserWindow({ width: 900, height: 360, minWidth: 420, minHeight: 200, title: 'Teleponto', titleBarStyle: 'hiddenInset', backgroundColor: '#08090a', alwaysOnTop: true, webPreferences: { contextIsolation: true, sandbox: true } });
  prompterWin.setContentProtection(true);
  prompterWin.setAlwaysOnTop(true, 'floating'); prompterWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  prompterWin.loadURL(`http://127.0.0.1:${port}/prompter.html`);
  prompterWin.webContents.on('will-navigate', e => e.preventDefault());
  prompterWin.on('closed', () => { prompterWin = null; });
  return true;
});
ipcMain.handle('prompter-close', () => { prompterWin?.close(); });
ipcMain.handle('set-capture-source', (_, id, audio) => { captureSource = id; captureAudio = !!audio; });

app.whenReady().then(async () => {
  process.env.NULLS_DATA = path.join(app.getPath('userData'), 'data');
  process.env.PORT = '0'; // porta livre aleatória, só em 127.0.0.1
  try { port = await (await import('../server.js')).ready; }
  catch (e) { dialog.showErrorBox('O Nulls não arrancou', String(e?.stack || e)); return app.quit(); }
  // permissões: câmara, microfone e captura de ecrã só para a própria app
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, perm, cb) => cb(['media', 'display-capture', 'clipboard-sanitized-write', 'fullscreen'].includes(perm)));
  ses.setDisplayMediaRequestHandler(async (req, cb) => {
    const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
    const src = sources.find(s => s.id === captureSource) || sources[0];
    cb({ video: src, ...(captureAudio ? { audio: 'loopback' } : {}) });
  }, { useSystemPicker: false });
  if (process.platform === 'darwin') { systemPreferences.askForMediaAccess?.('microphone').catch(() => { }); }
  buildMenu(); createWindow();
  globalShortcut.register('CommandOrControl+Shift+R', () => win?.webContents.send('rec-toggle'));
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
