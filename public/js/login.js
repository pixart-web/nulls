const f = document.getElementById('f'), err = document.getElementById('err');
f.onsubmit = async e => {
  e.preventDefault(); err.hidden = true;
  const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: document.getElementById('email').value, password: document.getElementById('pw').value }) });
  if (r.ok) location.href = '/'; else { err.textContent = (await r.json().catch(() => ({}))).error || 'Não foi possível entrar'; err.hidden = false; }
};
