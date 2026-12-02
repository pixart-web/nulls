// Marcas: identidades por cliente (logótipo, cores, fontes, vocabulário, intro/final, música, estilo de legendas)
import { $, api, esc, toast, store, loadBrands, loadProjects, confirmDlg, modal, h } from '../core.js';

let cur = null;
export async function mount(el) {
  await Promise.all([loadBrands(), loadProjects()]);
  cur = store.brands[0]?.id || null;
  const render = () => {
    const b = store.brands.find(x => x.id === cur);
    const opt = (kind, val, label) => `<option value="">— nenhum —</option>${store.assets.filter(a => kind.includes(a.kind) && a.status === 'ready').map(a => `<option value="${a.id}" ${val === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}`;
    el.innerHTML = `<div class="page"><div class="page-head"><div><h1>Marcas</h1><p>Identidades por cliente, aplicadas a um projeto ou a vários de uma vez.</p></div><button class="btn primary" id="newB">+ Nova marca</button></div>
      <div style="display:grid;grid-template-columns:220px 1fr;gap:18px;align-items:start">
        <div style="display:grid;gap:4px">${store.brands.map(x => `<button class="btn ${x.id === cur ? 'primary' : 'ghost'}" style="justify-content:flex-start" data-b="${x.id}"><span style="width:12px;height:12px;border-radius:3px;background:${x.colors?.[1] || '#888'}"></span>${esc(x.name)}</button>`).join('') || '<p class="muted">Sem marcas.</p>'}</div>
        ${b ? `<div class="panel-box" id="form">
          <div class="grid2"><label class="field"><span>Nome do cliente / marca</span><input type="text" data-f="name" value="${esc(b.name)}"></label>
          <label class="field"><span>Estilo de legendas</span><select data-f="captionStyle">${['bold', 'clean', 'box', 'karaoke', 'minimal'].map(s => `<option ${b.captionStyle === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label></div>
          <div class="row"><label class="field"><span>Cor do texto</span><input type="color" data-c="0" value="${b.colors?.[0] || '#ffffff'}"></label><label class="field"><span>Cor de destaque</span><input type="color" data-c="1" value="${b.colors?.[1] || '#f5b83d'}"></label><label class="field"><span>Cor extra</span><input type="color" data-c="2" value="${b.colors?.[2] || '#1a1c21'}"></label></div>
          <div class="grid2"><label class="field"><span>Logótipo (imagem PNG com transparência)</span><select data-f="logoId">${opt(['image'], b.logoId)}</select></label>
          <label class="field"><span>Posição do logótipo</span><select data-f="logoPos">${[['tr', 'Canto sup. direito'], ['tl', 'Canto sup. esquerdo'], ['br', 'Canto inf. direito'], ['bl', 'Canto inf. esquerdo']].map(([v, l]) => `<option value="${v}" ${b.logoPos === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
          <div class="grid2"><label class="field"><span>Introdução (vídeo ou imagem)</span><select data-f="introId">${opt(['video', 'image'], b.introId)}</select></label>
          <label class="field"><span>Final / outro</span><select data-f="outroId">${opt(['video', 'image'], b.outroId)}</select></label></div>
          <div class="grid2"><label class="field"><span>Música de fundo</span><select data-f="musicId">${opt(['audio'], b.musicId)}</select></label>
          <label class="field"><span>Volume da música (%)</span><input type="number" data-n="musicVolume" value="${Math.round((b.musicVolume ?? 0.35) * 100)}" min="0" max="100"></label></div>
          <label class="field"><span>Fontes preferidas (nomes do sistema)</span><input type="text" data-f="fonts" value="${esc(b.fonts || '')}" placeholder="ex.: Futura-Bold, Avenir-Book"></label>
          <label class="field"><span>Vocabulário (nomes e termos para a transcrição acertar)</span><textarea data-f="vocabulary" rows="3" placeholder="ex.: Nulls, Pixart, nomes de pessoas, produtos…">${esc(b.vocabulary || '')}</textarea></label>
          <div class="row"><button class="btn primary" id="applyB">Aplicar a projetos…</button><span class="spacer"></span><button class="btn danger" id="delB">Apagar marca</button></div>
        </div>` : '<div class="empty-state"><h3>Cria a primeira marca</h3><p>Logótipo, cores, intro, final, música e estilo de legendas do cliente, aplicados com um clique.</p></div>'}
      </div></div>`;
    el.querySelector('#newB').onclick = async () => { const nb = await api('/api/brands', { method: 'POST', body: { name: 'Nova marca' } }); await loadBrands(); cur = nb.id; render(); };
    el.querySelectorAll('[data-b]').forEach(x => x.onclick = () => { cur = x.dataset.b; render(); });
    const form = el.querySelector('#form'); if (!form) return;
    const saveB = async patch => { Object.assign(b, patch); await api(`/api/brands/${b.id}`, { method: 'PUT', body: b }); await loadBrands(); };
    form.onchange = async e => {
      const t = e.target;
      if (t.dataset.f) { await saveB({ [t.dataset.f]: t.value || null }); if (t.dataset.f === 'name') render(); }
      if (t.dataset.n) await saveB({ [t.dataset.n]: Number(t.value) / 100 });
      if (t.dataset.c) { const colors = [...(b.colors || ['#ffffff', '#f5b83d', '#1a1c21'])]; colors[t.dataset.c] = t.value; await saveB({ colors }); }
      toast('Marca guardada');
    };
    form.querySelector('#delB').onclick = async () => { if (await confirmDlg('Apagar marca?', b.name, 'Apagar', true)) { await api(`/api/brands/${b.id}`, { method: 'DELETE' }); await loadBrands(); cur = store.brands[0]?.id; render(); } };
    form.querySelector('#applyB').onclick = async () => {
      const body = h(`<div style="display:grid;gap:6px;max-height:50vh;overflow:auto">${store.projects.map(p => `<label class="check"><input type="checkbox" value="${p.id}"> ${esc(p.name)} <span class="muted">${p.width}×${p.height}</span></label>`).join('') || '<span class="muted">Sem projetos.</span>'}</div>`);
      const ids = await modal({ title: `Aplicar "${b.name}"`, body, actions: [{ label: 'Cancelar', value: null }, { label: 'Aplicar', primary: true, onClick: m => [...m.querySelectorAll('input:checked')].map(i => i.value) }] });
      if (!ids?.length) return;
      await api(`/api/brands/${b.id}/apply`, { method: 'POST', body: { projectIds: ids } });
      toast(`Marca aplicada a ${ids.length} projeto(s)`);
    };
  };
  render();
}
