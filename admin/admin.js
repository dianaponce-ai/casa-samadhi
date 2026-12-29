// Panel de Casa Samadhi: agenda, turnos, servicios, horarios, gift cards, eventos y configuración.
// Se puede montar dentro de otra página (vista previa): window.__ADMIN_EMBED = { root, api, exit }.
const EMBED = window.__ADMIN_EMBED || null;
const ROOT = EMBED?.root || document;
const $ = (s, el = ROOT) => el.querySelector(s);
const $$ = (s, el = ROOT) => [...el.querySelectorAll(s)];
let ME = { role: 'admin' };
// Web master: los mismos permisos que administración. Una asesora que también es administradora ve el panel completo.
const isAdmin = () => ME.role === 'admin' || ME.role === 'webmaster' || (ME.role === 'pro' && !!ME.is_admin);
const isPro = () => ME.role === 'pro' && !ME.is_admin;
let embedHash = 'agenda';
const currentHash = () => (EMBED ? embedHash : location.hash.slice(1));
const navTo = (h) => { if (EMBED) { embedHash = h; route(); } else location.hash = h; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => '$ ' + Math.round(Number(n) || 0).toLocaleString('es-AR');
const num = (n) => Number(n || 0).toLocaleString('es-AR');
const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const capF = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const longDay = (k) => { const [y, m, d] = k.split('-').map(Number); return `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} de ${MONTHS[m - 1]}`; };
const shortWhen = (s) => { const [d, t] = s.split(' '); const [, m, dd] = d.split('-'); return `${dd}/${m} ${t}`; };
const at = (iso) => (iso ? new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' }) : '');
const todayKey = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const addDay = (k, n) => new Date(Date.parse(k + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

// ── Filtro por período ───────────────────────────────────
// El mismo en todas las secciones: botones rápidos, desde y hasta, y flechas para ir al período anterior o al siguiente.
const monthKey = () => todayKey().slice(0, 7);
const addMonth = (m, n) => { const [y, mm] = m.split('-').map(Number); return new Date(Date.UTC(y, mm - 1 + n, 1)).toISOString().slice(0, 7); };
const monthEnd = (m) => addDay(addMonth(m, 1) + '-01', -1);
const PRESETS = {
  ayer: ['Ayer', (t) => [addDay(t, -1), addDay(t, -1)]], hoy: ['Hoy', (t) => [t, t]], manana: ['Mañana', (t) => [addDay(t, 1), addDay(t, 1)]],
  semana: ['Esta semana', (t) => { const lun = addDay(t, -((new Date(t + 'T00:00:00Z').getUTCDay() + 6) % 7)); return [lun, addDay(lun, 6)]; }],
  prox7: ['Próximos 7 días', (t) => [t, addDay(t, 6)]], ult7: ['Últimos 7 días', (t) => [addDay(t, -6), t]], ult30: ['Últimos 30 días', (t) => [addDay(t, -29), t]], ult90: ['Últimos 90 días', (t) => [addDay(t, -89), t]],
  mes: ['Este mes', (t) => [t.slice(0, 7) + '-01', monthEnd(t.slice(0, 7))]], mesant: ['Mes pasado', (t) => { const m = addMonth(t.slice(0, 7), -1); return [m + '-01', monthEnd(m)]; }],
  meses12: ['Últimos 12 meses', (t) => [addMonth(t.slice(0, 7), -11) + '-01', monthEnd(t.slice(0, 7))]],
  proximos: ['Próximos', (t) => [t, '']], anteriores: ['Anteriores', (t) => ['', addDay(t, -1)]], todo: ['Todas las fechas', () => ['', '']],
};
let PERIODS = {}; // el último período elegido en cada sección
/** Período de una sección. Los botones rápidos se guardan por nombre, así "Hoy" sigue siendo hoy al día siguiente. */
function period(sec, def) {
  const p = PERIODS[sec] || (PERIODS[sec] = { key: def });
  if (!p.key) return p;
  const [from, to] = PRESETS[p.key][1](todayKey());
  return { key: p.key, from, to };
}
const periodQs = (p) => new URLSearchParams({ from: p.from, to: p.to }).toString();
const isMonth = (p) => !!p.from && p.from.endsWith('-01') && p.to === monthEnd(p.from.slice(0, 7));
function periodLabel({ from, to }) {
  if (!from && !to) return 'Todas las fechas';
  const year = todayKey().slice(0, 4), yr = (k) => (k.slice(0, 4) === year ? '' : ` de ${k.slice(0, 4)}`);
  const dm = (k) => `${Number(k.slice(8))} de ${MONTHS[Number(k.slice(5, 7)) - 1]}`;
  if (!to) return `Desde el ${dm(from)}${yr(from)}`;
  if (!from) return `Hasta el ${dm(to)}${yr(to)}`;
  if (from === to) return capF(longDay(from)) + yr(from);
  if (isMonth({ from, to })) return `${capF(MONTHS[Number(from.slice(5, 7)) - 1])} ${from.slice(0, 4)}`;
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))} al ${dm(to)}${yr(to)}`;
  return `${dm(from)}${from.slice(0, 4) === to.slice(0, 4) ? '' : ` de ${from.slice(0, 4)}`} al ${dm(to)}${from.slice(0, 4) === to.slice(0, 4) ? yr(to) : ` de ${to.slice(0, 4)}`}`;
}
/** El período anterior (-1) o el siguiente (1), del mismo largo. Un mes entero pasa al mes entero de al lado. */
function shiftPeriod({ from, to }, n) {
  if (isMonth({ from, to })) { const m = addMonth(from.slice(0, 7), n); return { from: m + '-01', to: monthEnd(m) }; }
  const len = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  return { from: addDay(from, n * len), to: addDay(to, n * len) };
}
/** Dibuja el filtro en `box`. open: se puede dejar una punta vacía (listas). onPick recibe el período elegido. */
function drawPeriod(box, p, { presets, open = false }, onPick) {
  const now = todayKey(), on = p.key || presets.find((k) => { const [f, t] = PRESETS[k][1](now); return f === p.from && t === p.to; });
  const full = p.from && p.to;
  box.className = 'period';
  box.innerHTML = `<div class="seg">${presets.map((k) => `<button type="button" data-pk="${k}" aria-pressed="${k === on}">${PRESETS[k][0]}</button>`).join('')}</div>
    <div class="period-dates"><label>Desde <input type="date" data-pf value="${p.from}"></label><label>Hasta <input type="date" data-pt value="${p.to}"></label><button type="button" class="btn sm primary" data-pgo>Ver</button></div>
    <div class="period-now">${full ? '<button type="button" class="btn sm" data-ps="-1" aria-label="Período anterior">←</button>' : ''}<span class="t">${esc(periodLabel(p))}</span>${full ? '<button type="button" class="btn sm" data-ps="1" aria-label="Período siguiente">→</button>' : ''}</div>`;
  const $f = box.querySelector('[data-pf]'), $t = box.querySelector('[data-pt]');
  const go = () => {
    let from = $f.value, to = $t.value;
    if (!open) { from = from || to; to = to || from; if (!from) return toast('Elegí desde y hasta qué día', true); }
    if ([from, to].some((d) => d && (d < '2020-01-01' || d > '2100-01-01'))) return toast('Revisá el año de las fechas', true);
    if (from && to && from > to) [from, to] = [to, from];
    if (!open && Date.parse(to) - Date.parse(from) >= 1100 * 864e5) return toast('Elegí un período de hasta 3 años', true);
    onPick({ from, to });
  };
  box.querySelector('[data-pgo]').onclick = go;
  for (const i of [$f, $t]) i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
  box.querySelectorAll('[data-pk]').forEach((b) => (b.onclick = () => { const [from, to] = PRESETS[b.dataset.pk][1](todayKey()); onPick({ key: b.dataset.pk, from, to }); }));
  box.querySelectorAll('[data-ps]').forEach((b) => (b.onclick = () => onPick(shiftPeriod(p, Number(b.dataset.ps)))));
}
/** Filtro de una sección: recuerda lo elegido y vuelve a cargar los datos. */
function mountPeriod(sec, def, opts, reload) {
  const box = $('#period');
  drawPeriod(box, period(sec, def), opts, (p) => { PERIODS[sec] = p; if (opts.keep) mountPeriod(sec, def, opts, reload); Promise.resolve(reload()).catch((e) => toast(e.message, true)); });
}
/** Agenda y caja llevan el período en la dirección: #caja/2026-12-28 o #caja/2026-12-22_2026-12-28. */
function hashPeriod(id) {
  let [from, to] = String(id || '').split('_').map((d) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? d : ''));
  from = from || todayKey(); to = to || from;
  return from > to ? { from: to, to: from } : { from, to };
}
const periodHash = ({ from, to }) => (from === to ? from : `${from}_${to}`);
const PAY_PRESETS = ['hoy', 'semana', 'ult7', 'mes', 'mesant'];
const LIST_PRESETS = ['todo', 'hoy', 'semana', 'ult7', 'mes', 'mesant'];
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

let toastT;
function toast(msg, bad = false) { const t = $('#toast'); t.textContent = msg; t.className = 'toast on' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => (t.className = 'toast'), 2600); }
async function api(path, { method = 'GET', body } = {}) {
  if (EMBED) return EMBED.api(path, { method, body });
  const res = await fetch('/api/admin' + path, { method, headers: { 'x-casa-admin': '1', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') { showLogin(); throw new Error(data.error || 'Tu sesión venció.'); }
  if (!res.ok) { const e = new Error(data.error || 'No se pudo completar. Probá de nuevo.'); e.data = data; throw e; }
  return data;
}
function confirmInline(anchor, message, onYes, yesLabel = 'Confirmar') {
  const box = document.createElement('div');
  box.className = 'confirm';
  box.innerHTML = `<span>${esc(message)}</span><button class="btn sm danger" data-yes>${esc(yesLabel)}</button><button class="btn sm" data-no>Cancelar</button>`;
  anchor.after(box); anchor.hidden = true;
  box.querySelector('[data-no]').onclick = () => { box.remove(); anchor.hidden = false; };
  box.querySelector('[data-yes]').onclick = async () => { box.querySelectorAll('button').forEach((b) => (b.disabled = true)); try { await onYes(); } finally { box.remove(); anchor.hidden = false; } };
}

// ── Sesión ───────────────────────────────────────────────
async function showLogin() {
  if (EMBED) return EMBED.exit();
  alarmStop();
  $('#app').hidden = true; $('#login').hidden = false;
  try { const r = await fetch('/api/admin/setup-needed').then((r) => r.json()); $('#lHint').hidden = !r.needed; } catch {}
  $('#lEmail').focus();
}
// Ojito: muestra u oculta la contraseña.
function showPass(on) { $('#lPass').type = on ? 'text' : 'password'; $('#lEye').setAttribute('aria-pressed', on); }
$('#lEye').addEventListener('click', () => showPass($('#lPass').type === 'password'));
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#lErr').textContent = '';
  try { await api('/login', { method: 'POST', body: { email: $('#lEmail').value, password: $('#lPass').value } }); $('#lPass').value = ''; showPass(false); boot(); } catch (err) { $('#lErr').textContent = err.message; }
});
$('#logout').addEventListener('click', async () => { await alarmLogout(); if (EMBED) return EMBED.exit(true); await api('/logout', { method: 'POST', body: {} }).catch(() => {}); location.href = '/'; });
ROOT.addEventListener('click', (e) => { const a = e.target.closest('a[href^="#"]'); if (a && EMBED) { e.preventDefault(); navTo(a.getAttribute('href').slice(1)); } });

// ── Navegación ───────────────────────────────────────────
// El menú de la izquierda, en tres secciones: Turnos, CRM y Administración.
// El menú de la izquierda, en cuatro grupos.
const NAV_GROUPS = [
  ['Administración', [['resumen', 'Resumen'], ['embudo', 'Embudo de reservas'], ['caja', 'Caja y facturación'], ['ganancias', 'Ganancias y pérdidas'], ['historial', 'Historial de cambios']]],
  ['Turnos y servicios', [['agenda', 'Agenda'], ['turnos', 'Turnos'], ['servicios', 'Servicios'], ['horarios', 'Horarios y bloqueos'], ['giftcards', 'Gift cards'], ['eventos', 'Eventos']]],
  ['CRM', [['clientas', 'Clientas'], ['emails', 'Emails'], ['arrepentimientos', 'Arrepentimientos']]],
  ['Configuración', [['configuracion', 'Configuración general'], ['asesoras', 'Asesoras de belleza'], ['usuarios', 'Usuarios']]],
];
const SECTIONS = NAV_GROUPS.flatMap(([, l]) => l);
const ADMIN_ONLY = new Set(['configuracion', 'usuarios', 'asesoras', 'asesora', 'historial', 'ganancias', 'embudo']);
// Lo que ve una asesora: solo sus turnos, sus servicios, sus comisiones y lo que hizo.
const PRO_SECTIONS = [['inicio', 'Inicio'], ['perfil', 'Mi perfil'], ['agenda', 'Mi agenda'], ['horarios', 'Mis días y horarios'], ['turnos', 'Mis turnos'], ['clientas', 'Mis clientas'], ['misservicios', 'Mis servicios'], ['comisiones', 'Mis comisiones'], ['actividad', 'Mi actividad']];
const PRO_ALLOWED = new Set([...PRO_SECTIONS.map(([k]) => k), 'turno', 'clienta']);
let attention = 0;
function renderNav(active) {
  const btn = ([k, l]) => `<button data-nav="${k}" ${k === active ? 'aria-current="page"' : ''}>${l}${k === 'resumen' && attention ? `<span class="count">${attention}</span>` : ''}</button>`;
  if (isPro()) $('#nav').innerHTML = PRO_SECTIONS.map(btn).join('');
  else $('#nav').innerHTML = (ME.role === 'pro' ? btn(['perfil', 'Mi perfil']) : '') + NAV_GROUPS.map(([g, l]) => { const items = l.filter(([k]) => isAdmin() || !ADMIN_ONLY.has(k)); return items.length ? `<div class="nav-group">${esc(g)}</div>${items.map(btn).join('')}` : ''; }).join('');
  $('#nav [aria-current]')?.scrollIntoView({ block: 'nearest' });
}
$('#nav').addEventListener('click', (e) => { const b = e.target.closest('[data-nav]'); if (b) navTo(b.dataset.nav); });
if (!EMBED) window.addEventListener('hashchange', route);
function route() {
  let [sec = isPro() ? 'inicio' : 'agenda', id] = currentHash().split('/');
  if (isPro() && !PRO_ALLOWED.has(sec)) sec = 'inicio';
  if (ADMIN_ONLY.has(sec) && !isAdmin()) sec = 'agenda';
  renderNav({ turno: 'turnos', giftcard: 'giftcards', clienta: 'clientas', asesora: 'asesoras' }[sec] || sec);
  const view = $('#view');
  view.innerHTML = '<p class="muted">Cargando…</p>';
  const fn = { agenda: () => viewAgenda(id), resumen: viewDashboard, turnos: viewBookings, turno: () => viewBooking(id), clientas: viewClients, clienta: () => viewClient(decodeURIComponent(id || '')), servicios: viewServices, horarios: () => (isPro() ? viewMySchedule() : viewHours()), giftcards: viewGifts, giftcard: () => viewGift(id), eventos: viewEvents, emails: viewEmails, arrepentimientos: viewWithdrawals, configuracion: viewSettings, usuarios: viewUsers,
    asesoras: viewPros, asesora: () => viewPro(id), caja: () => viewCash(id), ganancias: viewPnl, embudo: viewFunnel, historial: viewAudit, inicio: viewProHome, perfil: viewMyProfile, misservicios: viewProServices, comisiones: () => viewCommissions(id), actividad: viewProActivity }[sec] || viewAgenda;
  Promise.resolve(fn()).catch((err) => { view.innerHTML = `<div class="notice">${esc(err.message)}</div>`; });
  view.focus({ preventScroll: true });
  if (EMBED) EMBED.scrollTop?.(); else window.scrollTo(0, 0);
}
const STATUS = { pending_payment: 'Esperando seña', pending_transfer: 'Esperando transferencia', confirmed: 'Confirmado', completed: 'Realizado', cancelled: 'Cancelado', no_show: 'No vino', expired: 'Seña vencida', attention: 'Revisar' };
const GSTATUS = { pending_payment: 'Esperando pago', active: 'Activa', used: 'Usada', expired: 'Vencida', cancelled: 'Anulada' };
const pill = (s, map = STATUS) => `<span class="pill s-${s}">${esc(map[s] || s)}</span>`;
let SERVICES = null, RESOURCES = null;
async function services() { if (!SERVICES) { const r = await api('/services'); SERVICES = r.services; RESOURCES = r.resources; } return SERVICES; }

// ── Agenda ───────────────────────────────────────────────
let agendaPro = '';
const AGENDA_PRESETS = ['hoy', 'manana', 'semana', 'prox7', 'mes'];
const agendaHead = (a, sub) => `<div class="page-head"><div><h1>${isPro() ? 'Mi agenda' : 'Agenda'}</h1><div class="sub">${sub}</div></div>
      <div class="actions">${isPro() ? '' : `${a.pros?.length ? `<select id="agPro" aria-label="Asesora"><option value="">Todas las asesoras</option>${a.pros.map((p) => `<option value="${p.id}" ${String(p.id) === agendaPro ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : ''}`}<button class="btn primary" id="newBk">Cargar turno</button></div></div>
    <div id="period"></div>
    <div id="bkForm"></div>`;
const agendaTable = (list) => `<div class="tablewrap"><table><tr><th>Hora</th><th>Clienta</th><th>Servicio</th>${isPro() ? '' : '<th>Asesora</th>'}<th>Estado</th><th class="r">${isPro() ? 'Tu comisión' : 'Resta cobrar'}</th></tr>
      ${list.map((b) => `<tr class="click" data-href="turno/${b.id}"><td class="n">${b.start.slice(11)}</td><td>${esc(b.name)}<div class="small muted">${esc(b.phone)}</div></td><td>${esc(b.service_name)}</td>${isPro() ? '' : `<td>${esc(b.pro_name || '—')}</td>`}<td>${pill(b.status)}</td><td class="r n">${isPro() ? (b.status === 'cancelled' ? '—' : fmt(b.commission)) : b.price ? fmt(Math.max(0, b.price - b.deposit_paid - b.gift_applied)) : '—'}</td></tr>`).join('')}</table></div>`;
function wireAgenda(p) {
  drawPeriod($('#period'), p, { presets: AGENDA_PRESETS }, (x) => navTo('agenda/' + periodHash(x)));
  $$('tr[data-href]').forEach((tr) => (tr.onclick = () => navTo(tr.dataset.href)));
  if ($('#agPro')) $('#agPro').onchange = (e) => { agendaPro = e.target.value; viewAgenda(periodHash(p)); };
  const today = todayKey();
  $('#newBk').onclick = () => openManualBooking($('#bkForm'), p.from === p.to || p.from > today || p.to < today ? p.from : today);
}
/** Varios días juntos: los turnos agrupados por día. */
function viewAgendaRange(a, p) {
  const active = a.bookings.filter((b) => b.status !== 'cancelled');
  const blocks = a.blocks.filter((k) => !k.pro_id);
  const days = [...new Set([...a.bookings.map((b) => b.start.slice(0, 10)), ...blocks.map((k) => k.date)])].sort();
  const roomOf = (k) => (k.resource === 'all' ? 'toda la casa' : a.resources.find((x) => x.key === k.resource)?.name || '');
  $('#view').innerHTML = `${agendaHead(a, `${active.length} turno${active.length === 1 ? '' : 's'} en el período`)}
    ${days.length ? days.map((d) => { const l = a.bookings.filter((b) => b.start.startsWith(d)), n = l.filter((b) => b.status !== 'cancelled').length;
      return `<div class="card" style="margin-bottom:14px"><div class="day-head"><h2><a href="#agenda/${d}">${esc(periodLabel({ from: d, to: d }))}</a></h2><span class="small muted">${n} turno${n === 1 ? '' : 's'}</span></div>
        ${blocks.filter((k) => k.date === d).map((k) => `<p class="small muted" style="margin:0 0 8px">Bloqueado ${k.from ? `de ${k.from} a ${k.to}` : 'todo el día'} · ${esc(roomOf(k))}${k.reason ? ` · ${esc(k.reason)}` : ''}</p>`).join('')}
        ${l.length ? agendaTable(l) : ''}</div>`; }).join('') : '<div class="empty card">No hay turnos en este período.</div>'}`;
  wireAgenda(p);
}
async function viewAgenda(id) {
  const p = hashPeriod(id), date = p.from;
  const a = await api('/agenda?' + periodQs(p) + (agendaPro && !isPro() ? '&pro=' + agendaPro : ''));
  if (p.from !== p.to) return viewAgendaRange(a, p);
  const open = a.hours.length ? Math.min(...a.hours.map((w) => toMin(w.from))) : 9 * 60;
  const close = a.hours.length ? Math.max(...a.hours.map((w) => toMin(w.to))) : 19 * 60;
  const first = Math.min(open, ...a.bookings.map((b) => toMin(b.start.slice(11)))), last = Math.max(close, ...a.bookings.map((b) => toMin(b.start.slice(11)) + b.duration));
  const from = Math.floor(first / 60) * 60, to = Math.ceil(last / 60) * 60, PX = 1.1; // px por minuto
  const y = (m) => (m - from) * PX;
  const hoursLbl = []; for (let m = from; m <= to; m += 60) hoursLbl.push(`<span style="top:${y(m)}px">${String(m / 60).padStart(2, '0')}:00</span>`);
  const active = a.bookings.filter((b) => b.status !== 'cancelled');
  const cols = isPro() ? a.resources.filter((r) => a.bookings.some((b) => b.resource === r.key)) : a.resources;
  const resources = cols.length ? cols : a.resources.slice(0, 1);
  $('#view').innerHTML = `
    ${agendaHead(a, `${active.length} turno${active.length === 1 ? '' : 's'} · ${a.hours.length ? a.hours.map((w) => `${w.from} a ${w.to}`).join(' y ') : 'cerrado'}`)}
    <div class="agenda" style="--cols:${resources.length};--h:${y(to)}px;--hour:${60 * PX}px">
      <div class="colh"></div>${resources.map((r) => `<div class="colh">${esc(r.name)}${r.capacity > 1 ? ` · ${r.capacity} a la vez` : ''}</div>`).join('')}
      <div class="times">${hoursLbl.join('')}</div>
      ${resources.map((r) => {
        const bks = a.bookings.filter((b) => b.resource === r.key || (isPro() && resources.length === 1 && !cols.length));
        const blocks = a.blocks.filter((k) => k.resource === 'all' || k.resource === r.key);
        return `<div class="col">${!a.hours.length && !bks.length ? '<div class="closed">Cerrado</div>' : ''}
          ${blocks.map((k) => { const s = k.from ? toMin(k.from) : from, e = k.to ? toMin(k.to) : to; return `<div class="blk" style="top:${y(Math.max(from, s))}px;height:${(Math.min(to, e) - Math.max(from, s)) * PX}px">Bloqueado${k.reason ? ` · ${esc(k.reason)}` : ''}</div>`; }).join('')}
          ${bks.map((b, i) => { const s = toMin(b.start.slice(11)); const same = bks.filter((x, j) => j < i && toMin(x.start.slice(11)) < s + b.duration && s < toMin(x.start.slice(11)) + x.duration).length; return `<a class="ev s-${b.status}" href="#turno/${b.id}" style="top:${y(s)}px;height:${Math.max(26, b.duration * PX - 2)}px;${same ? `left:${4 + same * 18}px` : ''}"><b>${b.start.slice(11)} · ${esc(b.name)}</b>${esc(b.service_name)}${b.pro_name && !isPro() ? ` · ${esc(b.pro_name)}` : ''}${b.status !== 'confirmed' ? ` · ${esc(STATUS[b.status])}` : ''}</a>`; }).join('')}</div>`;
      }).join('')}
    </div>
    ${a.bookings.length ? `<div class="card" style="margin-top:14px"><h2>Lista del día</h2>${agendaTable(a.bookings)}</div>` : ''}`;
  wireAgenda(p);
}
const FREE_TIME = '__libre'; // opción "Otra hora (libre)" del panel de administración
/** Botón "Cargar turno": abre el formulario en `box` (agenda, turnos o ficha de la clienta). */
async function openManualBooking(box, date = todayKey(), client = {}) {
  manualBooking(box, date, await services(), client);
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function manualBooking(box, date, svcs, client = {}) {
  const list = svcs.filter((s) => s.duration > 0);
  if (!list.length) { box.innerHTML = `<div class="card" style="margin-bottom:14px"><p class="muted">${isPro() ? 'Todavía no tenés servicios asignados. Pedile a administración que te los cargue.' : 'No hay servicios con duración para cargar turnos.'}</p></div>`; return; }
  const svcOpts = list.map((s) => `<option value="${s.id}">${esc(s.name)}${s.tag && s.category === 'manicuria' ? ` · ${esc(s.tag)}` : ''} (${s.duration} min)</option>`).join('');
  const itemRow = (i) => `<div class="row mItem"><label class="fl"><span>Servicio${i ? ` ${i + 1}` : ''}</span><select class="mSvc">${svcOpts}</select></label>
      ${isPro() ? '' : '<label class="fl"><span>Asesora</span><select class="mPro"><option value="">La que esté libre</option></select></label>'}
      <label class="fl"><span>Hora</span><select class="mTime"></select>${isPro() ? '' : '<input type="time" class="mFree" step="300" hidden aria-label="Otra hora" style="margin-top:6px">'}</label><div class="fl" style="align-self:end${i ? '' : ';visibility:hidden'}"><button type="button" class="btn mDelItem" ${i ? '' : 'tabindex="-1" aria-hidden="true"'}>Quitar</button></div></div>`;
  box.innerHTML = `<div class="card form" style="margin-bottom:14px"><h2>Cargar turno (WhatsApp, teléfono o en la casa)</h2>
    <div class="row"><label class="fl"><span>Día</span><input type="date" id="mDate" value="${date}"></label></div>
    <div id="mItems">${itemRow(0)}</div>
    <div class="actions" style="margin:-4px 0 10px"><button type="button" class="btn" id="mAddItem">+ Agregar otro servicio</button><span class="help">Para la misma clienta, el mismo día (por ejemplo head spa + manicuría).</span></div>
    ${isPro() ? '' : '<p class="small muted" style="margin:-4px 0 10px">En Hora, <b>Otra hora (libre)</b> te deja cargar cualquier horario, por ejemplo 10:45, aunque se superponga con otro turno o quede fuera del horario. La web sigue ofreciendo a las clientas solo los horarios libres.</p>'}
    <div class="row"><label class="fl"><span>Nombre</span><input id="mName" value="${esc(client.name || '')}"></label><label class="fl"><span>Teléfono</span><input id="mPhone" inputmode="tel" value="${esc(client.phone || '')}"></label><label class="fl"><span>Email (opcional)</span><input id="mEmail" type="email" value="${esc(client.email || '')}"></label></div>
    <div class="row"><label class="fl"><span>Seña recibida ($)</span><input id="mDep" type="number" min="0" value="0"></label><label class="fl"><span>Cómo pagó la seña</span><select id="mPay"><option value="local">En la casa (efectivo o posnet)</option><option value="transfer">Transferencia</option><option value="mp">Mercado Pago</option></select></label><label class="fl"><span>Notas</span><input id="mNotes"></label></div>
    <label class="check"><input type="checkbox" id="mNotify"> Mandarle la confirmación por email</label>
    <label class="check"><input type="checkbox" id="mForce"> Cargar igual aunque el horario esté ocupado o fuera de horario</label>
    <p class="err" id="mErr"></p>
    <div class="actions"><button class="btn primary" id="mSave">Guardar turno</button><button class="btn" id="mCancel">Cancelar</button></div></div>`;
  const loadTimes = async (row, svcChanged) => {
    const sel = (c) => row.querySelector(c);
    const r = await api(`/slots?service=${sel('.mSvc').value}&date=${$('#mDate').value}&pro=${sel('.mPro')?.value || ''}`);
    if (svcChanged && sel('.mPro')) sel('.mPro').innerHTML = `<option value="">${r.pros.length ? 'La que esté libre' : 'Sin asesora asignada'}</option>${r.pros.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}`;
    const prev = sel('.mTime').value;
    if (isPro()) {
      sel('.mTime').innerHTML = r.slots.length ? r.slots.map((t) => `<option>${t}</option>`).join('') : '<option value="">Sin horarios libres</option>';
      if (!r.slots.length) sel('.mTime').insertAdjacentHTML('beforeend', Array.from({ length: 24 }, (_, i) => `<option>${String(8 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}</option>`).join(''));
    } else {
      // Administración: los horarios libres y, al final, "Otra hora (libre)" para cargar cualquier hora aunque se superponga.
      sel('.mTime').innerHTML = (r.slots.length ? r.slots.map((t) => `<option>${t}</option>`).join('') : '<option value="" disabled>Sin horarios libres</option>') + `<option value="${FREE_TIME}">Otra hora (libre)…</option>`;
      if (!r.slots.length) sel('.mTime').value = FREE_TIME;
    }
    if (prev && [...sel('.mTime').options].some((o) => o.value === prev && !o.disabled)) sel('.mTime').value = prev;
    showFree(row);
  };
  const showFree = (row) => {
    const free = row.querySelector('.mFree');
    if (free) free.hidden = row.querySelector('.mTime').value !== FREE_TIME;
  };
  const wire = (row) => {
    row.querySelector('.mSvc').onchange = () => loadTimes(row, true);
    row.querySelector('.mTime').onchange = () => { showFree(row); if (row.querySelector('.mFree') && !row.querySelector('.mFree').hidden) row.querySelector('.mFree').focus(); };
    if (row.querySelector('.mPro')) row.querySelector('.mPro').onchange = () => loadTimes(row, false);
    const del = row.querySelector('.mDelItem');
    if (row.previousElementSibling) del.onclick = () => row.parentNode.removeChild(row);
    loadTimes(row, true);
  };
  wire($('#mItems .mItem'));
  let n = 1;
  $('#mAddItem').onclick = () => {
    if ($$('#mItems .mItem').length >= 6) return toast('Hasta 6 servicios por turno');
    $('#mItems').insertAdjacentHTML('beforeend', itemRow(n++));
    wire($('#mItems .mItem:last-child'));
  };
  $('#mDate').onchange = () => $$('#mItems .mItem').forEach((row) => loadTimes(row, false));
  $('#mCancel').onclick = () => (box.innerHTML = '');
  $('#mSave').onclick = async () => {
    $('#mErr').textContent = '';
    const items = $$('#mItems .mItem').map((row) => {
      const free = row.querySelector('.mTime').value === FREE_TIME;
      return { service_id: Number(row.querySelector('.mSvc').value), pro_id: Number(row.querySelector('.mPro')?.value) || null, time: free ? row.querySelector('.mFree').value : row.querySelector('.mTime').value, ...(free ? { free: true } : {}) };
    });
    if (items.some((it) => it.free && !/^\d{2}:\d{2}$/.test(it.time))) { $('#mErr').textContent = 'Escribí la hora en "Otra hora".'; return; }
    try {
      const r = await api('/bookings', { method: 'POST', body: { items, date: $('#mDate').value, name: $('#mName').value, phone: $('#mPhone').value, email: $('#mEmail').value, deposit_paid: $('#mDep').value, pay_method: $('#mPay').value, notes: $('#mNotes').value, notify: $('#mNotify').checked, force: $('#mForce').checked } });
      const its = r.booking.items || [r.booking];
      toast(its.length > 1 ? `${its.length} turnos cargados (${its.map((b) => b.code).join(', ')})` : `Turno ${r.booking.code} cargado${r.booking.pro_name ? ` con ${r.booking.pro_name}` : ''}`);
      navTo('agenda/' + $('#mDate').value);
    } catch (e) { $('#mErr').textContent = e.message; }
  };
}

// ── Caja y facturación ───────────────────────────────────
const METHOD_OPTS = (sel = 'efectivo') => Object.entries({ efectivo: 'Efectivo', transferencia: 'Transferencia', mercadopago: 'Mercado Pago', debito: 'Débito', credito: 'Crédito' }).map(([k, l]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${l}</option>`).join('');
const CASH_PRESETS = ['hoy', 'ayer', 'semana', 'ult7', 'mes', 'mesant'];
const kpiCard = (l, v, sub = '', cls = '') => `<div class="card kpi ${cls}"><div class="l">${l}</div><div class="v">${v}</div>${sub ? `<div class="small muted">${sub}</div>` : ''}</div>`;
const methodTable = (r) => `<div class="card" style="margin-bottom:14px"><h2>Por medio de pago</h2><div class="tablewrap"><table><tr><th>Medio</th><th class="r">Ingresos</th><th class="r">Egresos</th><th class="r">Neto</th></tr>
      ${Object.entries(r.byMethod).map(([k, v]) => `<tr><td>${esc(r.methods[k] || k)}</td><td class="r n">${v.in ? fmt(v.in) : '—'}</td><td class="r n">${v.out ? fmt(v.out) : '—'}</td><td class="r n"><b>${fmt(v.in - v.out)}</b></td></tr>`).join('')}
      <tr><td><b>Total</b></td><td class="r n"><b>${fmt(r.income)}</b></td><td class="r n"><b>${fmt(r.expenses)}</b></td><td class="r n"><b>${fmt(r.net)}</b></td></tr></table></div></div>`;
const signed = (m) => `${m.type === 'out' ? '− ' : ''}${fmt(m.amount)}`;
/** Cobrar el saldo de un turno: queda en la caja de `date` (o en la de hoy). */
const wireCollect = (date, reload) => $$('[data-collect]').forEach((b) => (b.onclick = async () => { b.disabled = true; try { await api('/cash/moves', { method: 'POST', body: { ...(date ? { date } : {}), type: 'in', method: $(`[data-pm="${b.dataset.collect}"]`).value, amount: b.dataset.amt, booking_id: b.dataset.collect } }); toast('Cobro registrado'); reload(); } catch (err) { toast(err.message, true); b.disabled = false; } }));
/** Varios días juntos: solo totales y movimientos. La caja se abre y se cierra por día. */
function viewCashRange(r, p) {
  $('#view').innerHTML = `<div class="page-head"><div><h1>Caja y facturación</h1><div class="sub">Totales del período. Para cargar movimientos o cerrar la caja, entrá al día.</div></div></div><div id="period"></div>
    <div class="grid g4" style="margin-bottom:14px">
      ${kpiCard('Facturación del período', fmt(r.income), `${num(r.moves_in)} ingreso${r.moves_in === 1 ? '' : 's'}`, 'accent')}
      ${kpiCard('Egresos', fmt(r.expenses), r.expenses ? `${num(r.moves_out)} movimiento${r.moves_out === 1 ? '' : 's'}` : '')}
      ${kpiCard('Neto', fmt(r.net))}
      ${kpiCard('Saldos por cobrar', fmt(r.pending.reduce((a, b) => a + b.rest, 0)), `${num(r.pending.length)} turno${r.pending.length === 1 ? '' : 's'} del período`)}
    </div>
    ${methodTable(r)}
    <div class="grid g2">
      <div class="grid" style="align-content:start">
        <div class="card"><h2>${r.by === 'month' ? 'Mes a mes' : 'Día por día'}</h2><div class="tablewrap"><table><tr><th>${r.by === 'month' ? 'Mes' : 'Día'}</th><th class="r">Ingresos</th><th class="r">Egresos</th><th class="r">Neto</th><th></th></tr>
          ${r.series.map((x) => `<tr class="click" data-href="caja/${periodHash(x)}"><td class="n">${r.by === 'month' ? esc(periodLabel(x)) : dateOnly(x.from)}</td><td class="r n">${x.income ? fmt(x.income) : '—'}</td><td class="r n">${x.expenses ? fmt(x.expenses) : '—'}</td><td class="r n"><b>${fmt(x.net)}</b></td><td>${x.closed ? '<span class="pill s-completed">Cerrada</span>' : ''}</td></tr>`).join('')}</table></div></div>
      </div>
      <div class="grid" style="align-content:start">
        ${r.pending.length ? `<div class="card form"><h2>Saldos por cobrar</h2><p class="small muted">Turnos del período con saldo pendiente. Al cobrar queda en la caja de hoy y en el turno.</p><div class="tablewrap"><table>${r.pending.map((b) => `<tr><td class="n">${dateOnly(b.date)}<div class="small muted">${b.time}</div></td><td><a href="#turno/${b.id}">${esc(b.name)}</a><div class="small muted">${esc(b.service_name)}${b.pro_name ? ` · ${esc(b.pro_name)}` : ''}</div></td><td class="r n"><b>${fmt(b.rest)}</b></td><td class="r"><select data-pm="${b.id}" aria-label="Medio de pago">${METHOD_OPTS()}</select> <button class="btn sm primary" data-collect="${b.id}" data-amt="${b.rest}">Cobrar</button></td></tr>`).join('')}</table></div></div>` : ''}
        <div class="card"><h2>Movimientos del período</h2>${r.moves.length ? `<div class="tablewrap"><table>${r.moves.map((m) => `<tr><td class="n">${dateOnly(m.date)}</td><td>${esc(m.concept)}<div class="small muted">${esc(m.method_label)}${m.auto ? ' · online' : m.by ? ` · ${esc(m.by)}` : ''}</div></td><td class="r n ${m.type === 'out' ? 'warn' : ''}">${signed(m)}</td></tr>`).join('')}</table></div>${r.moves_in + r.moves_out > r.moves.length ? `<p class="small muted" style="margin-top:8px">Se muestran los últimos ${r.moves.length} de ${num(r.moves_in + r.moves_out)}. Los totales cuentan todos.</p>` : ''}` : '<p class="muted">No hay movimientos en este período.</p>'}</div>
      </div>
    </div>`;
  drawPeriod($('#period'), p, { presets: CASH_PRESETS }, (x) => navTo('caja/' + periodHash(x)));
  $$('tr[data-href]').forEach((tr) => (tr.onclick = () => navTo(tr.dataset.href)));
  wireCollect('', () => viewCash(periodHash(p)));
}
async function viewCash(id) {
  const p = hashPeriod(id);
  const r = await api('/cash?' + periodQs(p));
  if (p.from !== p.to) return viewCashRange(r, p);
  const d = r.date, closed = r.closing, isToday = d === r.today, kpi = kpiCard;
  $('#view').innerHTML = `<div class="page-head"><div><h1>Caja y facturación</h1><div class="sub">${esc(capF(longDay(d)))}${closed ? ' · <span class="pill s-completed">Caja cerrada</span>' : isToday ? ' · <span class="pill s-confirmed">Caja abierta</span>' : ''}</div></div>
      </div><div id="period"></div>
    <div class="grid g4" style="margin-bottom:14px">
      ${kpi('Facturación del día', fmt(r.income), `${r.moves.filter((m) => m.type === 'in').length} ingresos`, 'accent')}
      ${kpi('Egresos', fmt(r.expenses), r.expenses ? `${r.moves.filter((m) => m.type === 'out').length} movimientos` : '')}
      ${kpi('Neto', fmt(r.net))}
      ${kpi('Efectivo en caja', fmt(closed ? closed.counted : r.cash.expected), closed ? `contado al cierre · quedó ${fmt(closed.leaves)}` : `fondo ${fmt(r.cash.opening)} + ${fmt(r.cash.in)} − ${fmt(r.cash.out)}`)}
    </div>
    ${methodTable(r)}
    <div class="grid g2">
      <div class="grid" style="align-content:start">
        ${r.pending.length ? `<div class="card form"><h2>Saldos por cobrar</h2><p class="small muted">Turnos del día con saldo pendiente. Al cobrar queda en la caja y en el turno.</p><table>${r.pending.map((b) => `<tr><td class="n">${b.time}</td><td><a href="#turno/${b.id}">${esc(b.name)}</a><div class="small muted">${esc(b.service_name)}${b.pro_name ? ` · ${esc(b.pro_name)}` : ''}</div></td><td class="r n"><b>${fmt(b.rest)}</b></td><td class="r">${closed ? '' : `<select data-pm="${b.id}">${METHOD_OPTS()}</select> <button class="btn sm primary" data-collect="${b.id}" data-amt="${b.rest}">Cobrar</button>`}</td></tr>`).join('')}</table></div>` : ''}
        ${closed ? '' : `<div class="card form"><h2>Cargar movimiento</h2>
          <div class="row"><label class="fl"><span>Tipo</span><select id="mvType"><option value="in">Ingreso</option><option value="out">Egreso</option></select></label><label class="fl"><span>Medio</span><select id="mvMethod">${METHOD_OPTS()}</select></label><label class="fl"><span>Monto ($)</span><input id="mvAmt" type="number" min="0" inputmode="numeric"></label></div>
          <label class="fl"><span>Concepto</span><input id="mvConcept" placeholder="Ej.: venta de esmaltes, compra de insumos, fondo inicial, retiro"></label>
          <p class="err" id="mvErr"></p><div class="actions"><button class="btn primary" id="mvAdd">Cargar</button></div></div>`}
        ${closed ? `<div class="card form"><h2>Cierre de caja</h2><dl class="kv"><dt>Fondo inicial</dt><dd>${fmt(closed.opening)}</dd><dt>Entró en efectivo</dt><dd>${fmt(closed.cash_in)}</dd><dt>Salió en efectivo</dt><dd>${fmt(closed.cash_out)}</dd><dt>Esperado</dt><dd>${fmt(closed.expected)}</dd><dt>Contado</dt><dd><b>${fmt(closed.counted)}</b></dd><dt>Diferencia</dt><dd class="${closed.diff ? 'warn' : ''}">${closed.diff ? `${closed.diff > 0 ? 'Sobran' : 'Faltan'} ${fmt(Math.abs(closed.diff))}` : 'Sin diferencia'}</dd><dt>Retirado</dt><dd>${fmt(closed.withdrawn)}</dd><dt>Queda para mañana</dt><dd>${fmt(closed.leaves)}</dd>${closed.notes ? `<dt>Notas</dt><dd>${esc(closed.notes)}</dd>` : ''}<dt>Cerró</dt><dd>${esc(closed.by)} · ${at(closed.at)}</dd></dl>
          ${isAdmin() ? '<div class="actions"><button class="btn" id="cReopen">Reabrir caja</button></div>' : ''}</div>`
        : d <= r.today ? `<div class="card form"><h2>Cierre de caja</h2><p class="small muted">Contá el efectivo que hay en la caja. Lo que no retires queda como fondo para el día siguiente.</p>
          <dl class="kv"><dt>Fondo inicial</dt><dd>${fmt(r.cash.opening)}</dd><dt>Entró en efectivo</dt><dd>${fmt(r.cash.in)}</dd><dt>Salió en efectivo</dt><dd>${fmt(r.cash.out)}</dd><dt>Debería haber</dt><dd><b>${fmt(r.cash.expected)}</b></dd></dl>
          <div class="row"><label class="fl"><span>Efectivo contado ($)</span><input id="clCount" type="number" min="0" inputmode="numeric"></label><label class="fl"><span>Retiro ($)</span><input id="clOut" type="number" min="0" value="0" inputmode="numeric"></label></div>
          <label class="fl"><span>Notas (opcional)</span><input id="clNotes" placeholder="Ej.: faltan $500 de cambio"></label>
          <p class="small" id="clDiff"></p><p class="err" id="clErr"></p><div class="actions"><button class="btn primary" id="clGo">Cerrar caja</button></div></div>` : ''}
      </div>
      <div class="grid" style="align-content:start">
        <div class="card"><h2>Movimientos del día</h2>${r.moves.length ? `<div class="tablewrap"><table>${r.moves.map((m) => `<tr><td class="n">${esc((m.at ? new Date(m.at) : new Date()).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' }))}</td><td>${esc(m.concept)}<div class="small muted">${esc(m.method_label)}${m.auto ? ' · online' : m.by ? ` · ${esc(m.by)}` : ''}</div></td><td class="r n ${m.type === 'out' ? 'warn' : ''}">${signed(m)}</td><td class="r">${!m.auto && !closed ? `<button class="btn sm" data-mvdel="${m.id}" title="Borrar">✕</button>` : ''}</td></tr>`).join('')}</table></div>` : '<p class="muted">Todavía no hay movimientos este día.</p>'}</div>
        <div class="card"><h2>Facturación diaria</h2><div class="tablewrap"><table><tr><th>Día</th><th class="r">Ingresos</th><th class="r">Egresos</th><th class="r">Neto</th><th></th></tr>
          ${r.billing.map((x) => `<tr class="click" data-cd="${x.date}"><td class="n">${dateOnly(x.date)}</td><td class="r n">${x.income ? fmt(x.income) : '—'}</td><td class="r n">${x.expenses ? fmt(x.expenses) : '—'}</td><td class="r n"><b>${fmt(x.net)}</b></td><td>${x.closed ? '<span class="pill s-completed">Cerrada</span>' : ''}</td></tr>`).join('')}
          <tr><td><b>14 días</b></td><td class="r n"><b>${fmt(r.billing.reduce((a, x) => a + x.income, 0))}</b></td><td class="r n"><b>${fmt(r.billing.reduce((a, x) => a + x.expenses, 0))}</b></td><td class="r n"><b>${fmt(r.billing.reduce((a, x) => a + x.net, 0))}</b></td><td></td></tr></table></div></div>
      </div>
    </div>`;
  const go = (x) => navTo('caja/' + x);
  $$('[data-cd]').forEach((b) => (b.onclick = () => !b.disabled && go(b.dataset.cd)));
  drawPeriod($('#period'), p, { presets: CASH_PRESETS }, (x) => navTo('caja/' + periodHash(x)));
  const reload = () => viewCash(d);
  $('#mvAdd')?.addEventListener('click', async (e) => {
    e.target.disabled = true; $('#mvErr').textContent = '';
    try { await api('/cash/moves', { method: 'POST', body: { date: d, type: $('#mvType').value, method: $('#mvMethod').value, amount: $('#mvAmt').value, concept: $('#mvConcept').value } }); toast('Movimiento cargado'); reload(); }
    catch (err) { $('#mvErr').textContent = err.message; e.target.disabled = false; }
  });
  wireCollect(d, reload);
  $$('[data-mvdel]').forEach((b) => (b.onclick = (e) => confirmInline(e.target, '¿Borrar el movimiento?', async () => { try { await api('/cash/moves/' + b.dataset.mvdel, { method: 'DELETE' }); reload(); } catch (err) { toast(err.message, true); } }, 'Borrar')));
  const diff = () => { const v = $('#clCount')?.value; if (v === '' || v === undefined) { $('#clDiff').textContent = ''; return; } const df = Number(v) - r.cash.expected; $('#clDiff').textContent = df ? `${df > 0 ? 'Sobran' : 'Faltan'} ${fmt(Math.abs(df))} · quedan ${fmt(Number(v) - (Number($('#clOut').value) || 0))} para mañana` : `Sin diferencia · quedan ${fmt(Number(v) - (Number($('#clOut').value) || 0))} para mañana`; };
  $('#clCount')?.addEventListener('input', diff); $('#clOut')?.addEventListener('input', diff);
  $('#clGo')?.addEventListener('click', (e) => confirmInline(e.target, '¿Cerrar la caja de este día?', async () => {
    try { await api('/cash/close', { method: 'POST', body: { date: d, counted: $('#clCount').value, withdrawn: $('#clOut').value, notes: $('#clNotes').value } }); toast('Caja cerrada'); reload(); } catch (err) { $('#clErr').textContent = err.message; }
  }, 'Cerrar caja'));
  $('#cReopen')?.addEventListener('click', (e) => confirmInline(e.target, '¿Reabrir la caja de este día?', async () => { try { await api('/cash/reopen', { method: 'POST', body: { date: d } }); toast('Caja reabierta'); reload(); } catch (err) { toast(err.message, true); } }, 'Reabrir'));
}

// ── Ganancias y pérdidas ─────────────────────────────────
const monthName = (k) => { const [y, m] = k.split('-').map(Number); return `${capF(MONTHS[m - 1])} ${y}`; };
async function viewPnl() {
  const p = period('ganancias', 'meses12'), year = p.key === 'meses12';
  const r = await api('/pnl?' + (year ? 'months=12' : periodQs(p)));
  const cur = r.months[0], prev = r.months[1] || {};
  const delta = (a, b) => (b ? `${a >= b ? '▲' : '▼'} ${Math.abs(Math.round(((a - b) / b) * 100))}% vs. mes anterior` : '');
  const kpi = kpiCard, T = r.total;
  const money = (v) => (v ? fmt(v) : '—');
  $('#view').innerHTML = `<div class="page-head"><div><h1>Ganancias y pérdidas</h1><div class="sub">Ingresos: señas cobradas online, gift cards vendidas en la web y todo lo que entró por la caja. Egresos: lo que salió por la caja. El resultado también descuenta las comisiones de las asesoras.</div></div></div><div id="period"></div>
    <div class="grid g4" style="margin-bottom:14px">
      ${year ? `      ${kpi(`Resultado · ${monthName(cur.month)}`, fmt(cur.result), delta(cur.result, prev.result), 'accent')}
      ${kpi('Ingresos del mes', fmt(cur.income), delta(cur.income, prev.income))}
      ${kpi('Egresos del mes', fmt(cur.expenses), cur.commissions ? `+ ${fmt(cur.commissions)} de comisiones` : '')}
      ${kpi('Turnos realizados', cur.bookings, `${cur.clients} clientas · ${cur.booked} por venir`)}` : `
      ${kpi('Resultado del período', fmt(T.result), '', 'accent')}
      ${kpi('Ingresos', fmt(T.income))}
      ${kpi('Egresos', fmt(T.expenses), T.commissions ? `+ ${fmt(T.commissions)} de comisiones` : '')}
      ${kpi('Turnos realizados', T.bookings, `${T.clients} clienta${T.clients === 1 ? '' : 's'} · ${T.booked} por venir`)}`}
    </div>
    <div class="card tablewrap"><table class="pnl"><tr><th>Mes</th><th class="r">Turnos</th><th class="r">Total en turnos</th><th class="r">Clientas</th><th class="r">Ingresos totales</th><th class="r">Egresos totales</th><th class="r">Comisiones</th><th class="r">Resultado</th></tr>
      ${r.months.map((m) => `<tr class="${m.month === r.current ? 'cur' : ''}"><td><b>${monthName(m.month)}</b>${isMonth(m) ? '' : `<div class="small muted">${esc(periodLabel(m))}</div>`}${m.month === r.current ? ' <span class="pill s-confirmed">En curso</span>' : ''}</td><td class="r n">${m.bookings || '—'}</td><td class="r n">${money(m.turnover)}</td><td class="r n">${m.clients || '—'}</td><td class="r n">${money(m.income)}</td><td class="r n">${money(m.expenses)}</td><td class="r n">${money(m.commissions)}</td><td class="r n ${m.result < 0 ? 'warn' : ''}"><b>${m.result ? fmt(m.result) : '—'}</b></td></tr>`).join('')}
      <tr class="tot"><td><b>${year ? 'Total 12 meses' : 'Total del período'}</b></td><td class="r n"><b>${r.total.bookings}</b></td><td class="r n"><b>${fmt(r.total.turnover)}</b></td><td class="r n"><b>${r.total.clients}</b></td><td class="r n"><b>${fmt(r.total.income)}</b></td><td class="r n"><b>${fmt(r.total.expenses)}</b></td><td class="r n"><b>${fmt(r.total.commissions)}</b></td><td class="r n ${r.total.result < 0 ? 'warn' : ''}"><b>${fmt(r.total.result)}</b></td></tr></table></div>
    <p class="small muted" style="margin-top:10px">Turnos y total en turnos: los realizados en el mes (precio de lista). Clientas: distintas que vinieron ese mes; en el total, distintas en todo el período.${r.partial ? ' Si el período no toma un mes entero, el básico de las asesoras se cuenta proporcional a los días.' : ''} Para que los egresos estén completos, cargá los gastos en Caja y facturación.</p>`;
  mountPeriod('ganancias', 'meses12', { presets: ['meses12', 'hoy', 'semana', 'ult7', 'mes', 'mesant'] }, viewPnl);
}

// ── Embudo de reservas ───────────────────────────────────
const fnl = { canal: '' };
async function viewFunnel() {
  const r = await api(`/embudo?${periodQs(period('embudo', 'ult30'))}${fnl.canal ? `&canal=${fnl.canal}` : ''}`);
  const pct = (n) => (r.total ? `${Math.round((n / r.total) * 100)}%` : '—');
  const seg = (k, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-fnl="${k}:${v}" aria-pressed="${String(fnl[k]) === String(v)}">${l}</button>`).join('')}</div>`;
  const kpi = (l, v, sub, cls = '') => `<div class="card kpi ${cls}"><div class="l">${l}</div><div class="v">${num(v)}</div><div class="l">${sub}</div></div>`;
  const U = r.unpaid;
  $('#view').innerHTML = `<div class="page-head"><div><h1>Embudo de reservas</h1><div class="sub">Hasta dónde llegó cada persona que entró a reservar, y por qué no pudo.</div></div></div>
    <div id="period"></div>
    <div class="stats-filter" style="margin-bottom:14px">${seg('canal', [['', 'Todos'], ['Meta', 'Meta'], ['Google', 'Google'], ['Otro', 'Otros']])}</div>
    <div class="grid g4" style="margin-bottom:14px">
      ${kpi('Quisieron agendar y no confirmaron', r.wanted, 'buscaron día y horario', 'accent')}
      ${kpi('Tuvieron un problema', r.blocked, 'ver los motivos abajo')}
      ${kpi('Reservaron sin pagar la seña', U.total, 'reservas vencidas')}
      ${kpi('Escribieron por WhatsApp', r.whatsapp, 'sin turno confirmado en la web')}
    </div>
    ${r.total ? `<div class="card tablewrap" style="margin-bottom:14px"><h2>Paso a paso</h2><table class="fnl"><tr><th>Paso</th><th class="r">Personas</th><th></th><th class="r">Se quedaron acá</th></tr>
      ${r.steps.map((s) => `<tr><td>${esc(s.label)}</td><td class="r n"><b>${num(s.n)}</b></td><td class="fnl-bar"><span><i style="width:${r.total ? (s.n / r.total) * 100 : 0}%"></i></span><small>${pct(s.n)}</small></td><td class="r">${s.stayed ? `<b class="n">${num(s.stayed)}</b><div class="small muted">${esc(s.left)}</div>` : '<span class="muted">—</span>'}</td></tr>`).join('')}</table></div>
    <div class="card" style="margin-bottom:14px"><h2>Por qué no pudieron</h2>${r.reasons.length ? `<table>${r.reasons.map((x) => `<tr><td>${esc(x.label)}</td><td class="r n"><b>${num(x.n)}</b></td></tr>`).join('')}</table>` : '<p class="muted">Nadie tuvo problemas en este período.</p>'}</div>
    <div class="card tablewrap" style="margin-bottom:14px"><h2>Por campaña</h2><table><tr><th>Campaña</th><th class="r">Entraron</th><th class="r">Buscaron horario</th><th class="r">Quisieron reservar</th><th class="r">Con problemas</th><th class="r">Reservaron</th><th class="r">Confirmados</th></tr>
        ${r.campaigns.map((c) => `<tr><td>${esc(c.name || 'Sin nombre de campaña')}<div class="small muted">${esc(c.canal)}</div></td><td class="r n">${num(c.visits)}</td><td class="r n">${num(c.searched)}</td><td class="r n">${num(c.tried)}</td><td class="r n">${num(c.blocked)}</td><td class="r n">${num(c.booked)}</td><td class="r n"><b>${num(c.confirmed)}</b></td></tr>`).join('')}</table></div>` : '<div class="card" style="margin-bottom:14px"><p class="muted">Todavía no hay visitas medidas en este período. Los pasos se cuentan desde que se publicó esta sección.</p></div>'}
    <div class="card tablewrap"><h2>Reservaron y no pagaron la seña</h2>${U.list.length ? `<table>${U.list.map((b) => `<tr class="click" data-href="turno/${b.id}"><td>${esc(b.code)}</td><td>${esc(b.name)}<div class="small muted">${esc(b.phone)}</div></td><td>${esc(b.service)}<div class="small muted">${shortWhen(b.start)}</div></td><td class="r small muted">Reservó el ${at(b.created_at)}</td></tr>`).join('')}</table>${U.total > U.list.length ? `<p class="small muted" style="margin-top:8px">Se muestran las últimas ${U.list.length} de ${num(U.total)}.</p>` : ''}` : '<p class="muted">Ninguna reserva venció sin seña en este período.</p>'}</div>
    <p class="small muted" style="margin-top:10px">Cada persona se cuenta una vez por día y por navegador, sin guardar sus datos. El nombre de la campaña sale del utm_campaign del anuncio.</p>`;
  mountPeriod('embudo', 'ult30', { presets: ['hoy', 'ayer', 'ult7', 'ult30', 'ult90', 'mes', 'mesant'] }, viewFunnel);
  $$('[data-fnl]').forEach((b) => (b.onclick = () => { const [k, v] = b.dataset.fnl.split(':'); fnl[k] = v; viewFunnel().catch((e) => toast(e.message, true)); }));
  $$('tr[data-href]').forEach((tr) => (tr.onclick = () => navTo(tr.dataset.href)));
}

// ── Resumen ──────────────────────────────────────────────
async function viewDashboard() {
  const per = period('resumen', 'ult30');
  const d = await api('/dashboard?' + periodQs(per)), P = d.period, todays = d.todays.filter((b) => b.status !== 'cancelled').length;
  attention = d.attention.length + (d.transfers?.length || 0); renderNav('resumen');
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Resumen</h1><div class="sub">${esc(capF(longDay(d.today)))}</div></div><div class="actions"><a class="btn primary" href="#agenda">Ver la agenda</a></div></div>
    ${d.mp_missing ? '<div class="notice">Ninguna asesora tiene <b>Mercado Pago</b> cargado: las señas solo se pueden pagar por transferencia. Cargalo en Asesoras de belleza → la ficha → Cobro de señas.</div>' : ''}
    ${d.transfers?.length ? `<div class="card" style="margin-bottom:14px;border-color:var(--warn)"><h2>Transferencias por verificar</h2><table>${d.transfers.map((b) => `<tr class="click" data-href="turno/${b.id}"><td>${esc(b.code)}</td><td>${esc(b.name)}</td><td>${esc(b.service_name)} · ${shortWhen(b.start)}</td><td class="r n">${fmt(b.deposit_due)}</td><td>${b.transfer_notified ? '<span class="pill s-confirmed">Avisó que transfirió</span>' : '<span class="pill s-pending_transfer">Sin aviso</span>'}</td></tr>`).join('')}</table><p class="small muted" style="margin-top:8px">Abrí cada una para confirmarla cuando veas la plata en la cuenta.</p></div>` : ''}
    ${d.attention.length ? `<div class="card" style="margin-bottom:14px;border-color:var(--bad)"><h2>Para revisar</h2><table>${d.attention.map((b) => `<tr class="click" data-href="turno/${b.id}"><td>${esc(b.code)}</td><td>${esc(b.name)}</td><td>${esc(b.service_name)} · ${shortWhen(b.start)}</td><td>${b.status === 'attention' ? 'Pagó la seña fuera de término y el horario estaba ocupado' : `Cancelado con seña de ${fmt(b.deposit_paid)}: devolver o pasar a otra fecha`}</td></tr>`).join('')}</table></div>` : ''}
    <div class="card" style="margin-bottom:14px"><div class="day-head"><h2>Hoy</h2><span class="small muted">${num(todays)} turno${todays === 1 ? '' : 's'} hoy · ${num(d.week)} en los próximos 7 días${d.pending ? ` · ${num(d.pending)} esperando que paguen la seña` : ''}</span></div>${d.todays.length ? `<div class="tablewrap"><table>${d.todays.map((b) => `<tr class="click" data-href="turno/${b.id}"><td class="n">${b.start.slice(11)}</td><td>${esc(b.name)}</td><td>${esc(b.service_name)}</td><td>${pill(b.status)}</td></tr>`).join('')}</table></div>` : '<p class="muted">No hay turnos hoy.</p>'}</div>
    <div id="period"></div>
    <div class="grid g4">
      <div class="card kpi accent"><div class="l">Ingresos</div><div class="v">${fmt(P.income)}</div><div class="l">${P.expenses ? `egresos ${fmt(P.expenses)} · neto ${fmt(P.income - P.expenses)}` : 'online y en la caja'}</div></div>
      <div class="card kpi"><div class="l">Turnos</div><div class="v">${num(P.bookings)}</div><div class="l">${num(P.completed)} realizado${P.completed === 1 ? '' : 's'} · ${num(P.cancelled)} cancelado${P.cancelled === 1 ? '' : 's'} o no vino</div></div>
      <div class="card kpi"><div class="l">Señas cobradas</div><div class="v">${fmt(P.deposits)}</div><div class="l">${num(P.reserved)} reserva${P.reserved === 1 ? '' : 's'} hecha${P.reserved === 1 ? '' : 's'} en el período</div></div>
      <div class="card kpi"><div class="l">Gift cards vendidas</div><div class="v">${fmt(P.gifts)}</div><div class="l">${num(d.giftActive)} activas hoy · ${fmt(d.giftBalance)} por usar</div></div>
    </div>
    <div class="card" style="margin-top:14px"><h2>Servicios más pedidos en el período</h2>${P.top.length ? `<table>${P.top.map(([n, c]) => `<tr><td>${esc(n)}</td><td class="r n">${c}</td></tr>`).join('')}</table>` : '<p class="muted">No hay turnos en este período.</p>'}
      <div class="actions" style="margin-top:12px"><button class="btn sm" id="dTurnos">Ver los turnos del período</button><button class="btn sm" id="dCaja">Ver la caja del período</button></div></div>`;
  mountPeriod('resumen', 'ult30', { presets: ['hoy', 'ayer', 'semana', 'ult7', 'ult30', 'mes', 'mesant'] }, viewDashboard);
  $('#dTurnos').onclick = () => { PERIODS.turnos = { from: per.from, to: per.to }; navTo('turnos'); };
  $('#dCaja').onclick = () => navTo('caja/' + periodHash(per));
  $$('tr[data-href]').forEach((tr) => (tr.onclick = () => navTo(tr.dataset.href)));
}

// ── Turnos ───────────────────────────────────────────────
let PROS_CACHE = null;
async function prosList() { if (!PROS_CACHE) { try { PROS_CACHE = (await api('/agenda?date=' + todayKey())).pros || []; } catch { PROS_CACHE = []; } } return PROS_CACHE; }
async function viewBookings() {
  const pros = isPro() ? [] : await prosList();
  $('#view').innerHTML = `<div class="page-head"><div><h1>${isPro() ? 'Mis turnos' : 'Turnos'}</h1></div><div class="actions"><button class="btn primary" id="newBk">Cargar turno</button></div></div><div id="bkForm"></div><div id="period"></div>
    <div class="toolbar"><input id="bq" placeholder="Buscar por nombre${isPro() ? '' : ', email, teléfono'} o código"><select id="bs"><option value="">Todos los estados</option>${Object.entries(STATUS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
      ${pros.length ? `<select id="bp"><option value="">Todas las asesoras</option>${pros.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>` : ''}</div><div id="blist"><p class="muted">Cargando…</p></div>`;
  let lastQs = null;
  const load = async () => {
    const p = period('turnos', 'proximos');
    const qs = lastQs = new URLSearchParams({ q: $('#bq').value, status: $('#bs').value, pro: $('#bp')?.value || '', from: p.from, to: p.to, order: p.from ? 'asc' : 'desc' });
    const r = await api('/bookings?' + qs), S = r.summary;
    if (qs !== lastQs) return; // llegó tarde: ya se pidió otro filtro
    $('#blist').innerHTML = r.bookings.length ? `<div class="sumline"><span><b>${num(S.active)}</b> turno${S.active === 1 ? '' : 's'}</span><span><b>${num(S.completed)}</b> realizado${S.completed === 1 ? '' : 's'}</span><span><b>${num(S.cancelled)}</b> cancelado${S.cancelled === 1 ? '' : 's'} o no vino</span><span><b>${fmt(S.price)}</b> en servicios</span>${isPro() ? `<span><b>${fmt(S.commission)}</b> de comisión</span>` : `<span><b>${fmt(S.deposits)}</b> en señas</span>`}</div>
      <div class="card tablewrap"><table><tr><th>Código</th><th>Día y hora</th><th>Clienta</th><th>Servicio</th>${isPro() ? '' : '<th>Asesora</th>'}<th>Estado</th>${isPro() ? '<th class="r">Precio</th><th class="r">Tu comisión</th>' : '<th class="r">Precio</th><th class="r">Seña</th>'}</tr>
      ${r.bookings.map((b) => `<tr class="click" data-href="turno/${b.id}"><td>${esc(b.code)}</td><td class="n">${shortWhen(b.start)}</td><td>${esc(b.name)}<div class="small muted">${esc(b.phone)}</div></td><td>${esc(b.service_name)}${b.group ? ' <span class="pill" title="Reservado junto con otro servicio">+</span>' : ''}</td>${isPro() ? '' : `<td>${esc(b.pro_name || '—')}</td>`}<td>${pill(b.status)}${b.refund_pending ? ' <span class="pill s-attention">Devolver seña</span>' : ''}</td>
        ${isPro() ? `<td class="r n">${b.price ? fmt(b.price) : '—'}</td><td class="r n">${['cancelled', 'no_show'].includes(b.status) ? '—' : fmt(b.commission)}</td>` : `<td class="r n">${b.price ? fmt(b.price) : '—'}</td><td class="r n">${b.deposit_paid ? fmt(b.deposit_paid) : '—'}${b.pay_method_label && b.deposit_paid ? `<div class="small muted">${esc(b.pay_method_label)}</div>` : ''}</td>`}</tr>`).join('')}</table></div>${S.total > r.bookings.length ? `<p class="small muted" style="margin-top:8px">Se muestran ${r.bookings.length} de ${num(S.total)}. Los totales cuentan todos.</p>` : ''}` : '<div class="empty card">No hay turnos con ese filtro.</div>';
    $$('tr[data-href]').forEach((tr) => (tr.onclick = () => navTo(tr.dataset.href)));
  };
  let t; $('#bq').oninput = () => { clearTimeout(t); t = setTimeout(load, 250); };
  $('#bs').onchange = load; if ($('#bp')) $('#bp').onchange = load;
  $('#newBk').onclick = () => openManualBooking($('#bkForm'));
  mountPeriod('turnos', 'proximos', { presets: ['proximos', 'hoy', 'semana', 'prox7', 'mes', 'mesant', 'anteriores', 'todo'], open: true, keep: true }, load);
  load();
}
const historyList = (b) => `<ul class="history">${b.history.map((h) => `<li><span>${at(h.at)}</span><span>${esc(h.text)}</span></li>`).join('') || '<li class="muted">Sin movimientos.</li>'}</ul>`;
const auditList = (list) => (list?.length ? `<ul class="history">${list.map((a) => `<li><span>${at(a.at)}</span><span><b>${esc(a.user)}</b>${a.role_label ? ` <span class="muted small">(${esc(a.role_label)})</span>` : ''} · ${esc(a.action)}</span></li>`).join('')}</ul>` : '<p class="muted small">Sin cambios registrados.</p>');
/** Lo que ve una asesora de un turno suyo: los datos para atenderlo, su comisión y la opción de cancelarlo. */
async function viewProBooking(id) {
  const { booking: b, audit } = await api('/bookings/' + id);
  const canCancel = ['confirmed', 'pending_payment', 'pending_transfer', 'attention'].includes(b.status);
  $('#view').innerHTML = `
    <div class="page-head"><div><a class="small" href="#turnos">← Mis turnos</a><h1 style="margin-top:6px">Turno ${esc(b.code)}</h1><div class="sub">${pill(b.status)}</div></div>
      <div class="actions"><a class="btn" href="#agenda/${b.start.slice(0, 10)}">Ver en mi agenda</a></div></div>
    <div class="grid g2">
      <div class="card form"><h2>${esc(b.service_name)}</h2>
        <dl class="kv"><dt>Día y hora</dt><dd>${esc(capF(longDay(b.start.slice(0, 10))))} · ${b.start.slice(11)} h</dd><dt>Duración</dt><dd>${b.duration} min</dd>
          <dt>Clienta</dt><dd>${esc(b.name)}</dd><dt>Teléfono</dt><dd>${esc(b.phone || '—')}</dd>${b.notes ? `<dt>Notas</dt><dd>${esc(b.notes)}</dd>` : ''}
          <dt>Precio</dt><dd>${b.price ? fmt(b.price) : '—'}</dd><dt>Tu comisión</dt><dd><b>${['cancelled', 'no_show'].includes(b.status) ? '—' : `${fmt(b.commission)} (${b.percent}%)`}</b></dd></dl>
        ${canCancel ? `<h2 style="margin-top:8px">Cancelar el turno</h2>
          <label class="fl"><span>Motivo (queda registrado y le llega al equipo)</span><input id="pcReason" placeholder="Ej.: no puedo venir por enfermedad"></label>
          <p class="err" id="pcErr"></p><div class="actions"><button class="btn danger" id="pcBtn">Cancelar turno</button></div>
          <p class="small muted">A la clienta le llega un email avisándole. Para cambiar el horario u otro dato, hablá con administración.</p>` : ''}
      </div>
      <div class="card"><h2>Historial del turno</h2>${historyList(b)}<h2 style="margin-top:14px">Cambios registrados</h2>${auditList(audit)}</div>
    </div>`;
  $('#pcBtn')?.addEventListener('click', (e) => confirmInline(e.target, '¿Cancelar este turno? Se le avisa a la clienta.', async () => {
    $('#pcErr').textContent = '';
    try { await api('/bookings/' + b.id, { method: 'PATCH', body: { status: 'cancelled', reason: $('#pcReason').value } }); toast('Turno cancelado'); viewProBooking(b.id); } catch (err) { $('#pcErr').textContent = err.message; }
  }, 'Sí, cancelar'));
}
async function viewBooking(id) {
  if (isPro()) return viewProBooking(id);
  const { booking: b, emails, group, group_due, pros, audit } = await api('/bookings/' + id);
  const rest = Math.max(0, b.price - b.deposit_paid - b.gift_applied);
  const wa = `https://wa.me/549${String(b.phone).replace(/\D/g, '').replace(/^0/, '').replace(/^549?/, '')}`;
  const transfer = b.status === 'pending_transfer' || (b.status === 'expired' && b.pay_method === 'transfer');
  const active = ['confirmed', 'pending_payment', 'pending_transfer', 'attention'].includes(b.status);
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Turno ${esc(b.code)}</h1><div class="sub">${pill(b.status)} ${b.refund_pending ? '<span class="pill s-attention">Seña por devolver</span>' : ''} · ${b.source === 'panel' ? 'cargado en el panel' : 'reservado en la web'} el ${at(b.created_at)}</div></div>
      <div class="actions"><a class="btn" href="#agenda/${b.start.slice(0, 10)}">Ver en la agenda</a></div></div>
    ${transfer ? `<div class="card form" style="margin-bottom:14px;border-color:var(--warn)"><h2>Transferencia por verificar</h2>
      <p>${esc(b.name)} eligió pagar la seña por transferencia: <b>${fmt(group_due || b.deposit_due)}</b>${group.length > 1 ? ' por toda la reserva' : ''}.${b.transfer_notified ? ` <b>Avisó que ya transfirió</b> (${at(b.transfer_notified)}).` : ' Todavía no avisó que transfirió.'} ${b.status === 'expired' ? 'El plazo venció: si la plata llegó igual, confirmala y se revisa si el horario sigue libre.' : `El turno queda guardado hasta el ${at(b.hold_until)}`}</p>
      <div class="row"><label class="fl"><span>Monto recibido ($)</span><input id="tAmt" type="number" min="0" value="${group_due || b.deposit_due}"></label></div>
      <div class="actions"><button class="btn primary" id="tOk">Llegó la transferencia: confirmar</button><button class="btn danger" id="tNo">No llegó: cancelar</button></div>
      ${b.transfer_proof ? `<p><a class="btn" href="${IMG(b.transfer_proof)}" target="_blank" rel="noopener">Ver el comprobante que subió</a></p>` : '<p class="small muted">Todavía no subió el comprobante.</p>'}
      <p class="small muted">Al confirmar, a la clienta le llega el email de turno confirmado y a la asesora, el aviso de su turno.</p></div>` : ''}
    ${rest > (b.collected || 0) && ['confirmed', 'completed', 'attention'].includes(b.status) && !isPro() ? `<div class="card form" style="margin-bottom:14px"><h2>Cobrar en la casa</h2>
      <p class="small muted">Resta cobrar <b>${fmt(rest - (b.collected || 0))}</b>${b.collected ? ` (ya se cobraron ${fmt(b.collected)})` : ''}. Queda registrado en la caja del día.</p>
      <div class="row"><label class="fl"><span>Monto ($)</span><input id="coAmt" type="number" min="0" value="${rest - (b.collected || 0)}"></label><label class="fl"><span>Medio</span><select id="coMethod">${METHOD_OPTS()}</select></label></div>
      <div class="actions"><button class="btn primary" id="coGo">Registrar cobro</button><a class="btn" href="#caja">Ver la caja</a></div></div>` : ''}
    <div class="grid g2">
      <div class="card form"><h2>${esc(b.service_name)}</h2>
        ${group.length > 1 ? `<p class="small muted">Reservado junto con: ${group.filter((x) => x.id !== b.id).map((x) => `<a href="#turno/${x.id}">${esc(x.code)} · ${esc(x.service_name)} ${x.start.slice(11)} h</a>`).join(' · ')}</p>` : ''}
        <dl class="kv"><dt>Día y hora</dt><dd>${esc(capF(longDay(b.start.slice(0, 10))))} · ${b.start.slice(11)} h</dd><dt>Duración</dt><dd>${b.duration} min</dd>
          <dt>Precio</dt><dd>${b.price ? fmt(b.price) : '—'}${b.transfer_discount ? `<div class="small muted">con descuento por transferencia (− ${fmt(b.transfer_discount)})</div>` : ''}</dd>${b.gift_applied ? `<dt>Gift card</dt><dd>− ${fmt(b.gift_applied)} (${esc(b.gift_code)})</dd>` : ''}<dt>Seña pagada</dt><dd>${fmt(b.deposit_paid)}${b.pay_method_label && b.pay_method !== 'none' ? ` · ${esc(b.pay_method_label)}` : ''}${b.payment_id ? ` <span class="small muted">· pago ${esc(b.payment_id)}</span>` : ''}${b.deposit_due ? `<div class="small muted">La seña la cobra: ${esc(b.payee_label)}</div>` : ''}</dd>
          <dt>Resta cobrar en la casa</dt><dd><b>${fmt(rest)}</b></dd>
          ${b.pro_id ? `<dt>Comisión</dt><dd>${fmt(b.commission)} para ${esc(b.pro_name)} (${b.commission_percent ?? b.commission_percent_now}%${b.commission_percent != null ? ', fijada al realizarse' : ''})</dd>` : ''}</dl>
        <div class="row"><label class="fl"><span>Asesora</span><select id="bPro"><option value="">Sin asignar</option>${pros.map((p) => `<option value="${p.id}" ${p.id === b.pro_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
          <label class="fl"><span>Estado</span><select id="bStatus">${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${k === b.status ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
        <label class="fl"><span>Notas internas</span><input id="bNotes" value="${esc(b.notes)}"></label>
        <label class="fl" id="bReasonWrap" hidden><span>Motivo de la cancelación (queda registrado)</span><input id="bReason"></label>
        ${b.refund_pending ? '<label class="check"><input type="checkbox" id="bRefund" checked> La seña todavía no se devolvió ni se pasó a otro turno</label>' : ''}
        <label class="check"><input type="checkbox" id="bForce"> Asignar igual aunque la asesora tenga otro turno a esa hora</label>
        <p class="err" id="bErr"></p>
        <div class="actions"><button class="btn primary" id="bSave">Guardar</button></div>
        <h2 style="margin-top:8px">Reprogramar</h2>
        <div class="row"><label class="fl"><span>Día</span><input type="date" id="rDate" value="${b.start.slice(0, 10)}"></label><label class="fl"><span>Hora</span><select id="rTime"></select><input type="time" id="rFree" step="300" hidden aria-label="Otra hora" style="margin-top:6px"></label></div>
        <label class="check"><input type="checkbox" id="rNotify" ${b.email ? 'checked' : ''}> Avisarle por email</label><label class="check"><input type="checkbox" id="rForce"> Cargar igual aunque el horario esté ocupado</label>
        <p class="err" id="rErr"></p><div class="actions"><button class="btn" id="rSave">Cambiar horario</button></div>
      </div>
      <div class="card form"><h2>Clienta</h2>
        <dl class="kv"><dt>Nombre</dt><dd>${esc(b.name)}</dd><dt>Teléfono</dt><dd>${esc(b.phone)} ${b.phone ? `· <a href="${wa}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</dd><dt>Email</dt><dd>${b.email ? `<a href="mailto:${esc(b.email)}">${esc(b.email)}</a>` : '—'}</dd></dl>
        <h2>Historial</h2>${historyList(b)}
        <h2>Quién cambió qué</h2>${auditList(audit)}
        ${emails.length ? `<h2>Emails</h2><ul class="history">${emails.map((m) => `<li><span>${at(m.at)}</span><span>${esc(m.subject)} · <i>${esc(m.status)}</i></span></li>`).join('')}</ul>` : ''}
      </div>
    </div>
    ${active || isAdmin() ? `<div class="card form" style="margin-top:14px" id="cxCard"><h2>${active ? 'Cancelar o eliminar el turno' : 'Eliminar el turno'}</h2>
      ${active ? `<div class="row"><label class="fl"><span>Motivo (queda en el historial)</span><input id="cxReason" placeholder="Ej.: la clienta pidió cancelar"></label>
        <label class="fl"><span>Mensaje para la clienta (opcional, va en el correo)</span><textarea id="cxMsg" rows="2" placeholder="Ej.: Escribinos por WhatsApp y te damos otro horario."></textarea></label></div>
        <label class="check"><input type="checkbox" id="cxNotify" ${b.email ? 'checked' : 'disabled'}> ${b.email ? `Avisarle a la clienta por correo (${esc(b.email)}) que su turno fue cancelado` : 'La clienta no dejó correo: avisale por WhatsApp'}</label>
        ${b.deposit_paid ? `<p class="small muted">Pagó ${fmt(b.deposit_paid)} de seña: queda marcada como "seña por devolver" hasta que la resuelvas.</p>` : ''}
        <div class="actions"><button class="btn danger" id="cxGo">Cancelar turno</button></div>` : ''}
      ${isAdmin() ? `<p class="small muted" ${active ? 'style="margin-top:10px"' : ''}>Eliminar lo borra para siempre del panel, por ejemplo un turno de prueba. No le avisa a la clienta${active ? ': si querés avisarle, primero cancelalo' : ''}.</p>
        <div class="actions"><button class="btn danger" id="cxDel">Eliminar turno</button></div>` : ''}
      <p class="err" id="cxErr"></p></div>` : ''}`;
  $('#cxGo')?.addEventListener('click', (e) => confirmInline(e.target, $('#cxNotify').checked ? '¿Cancelar el turno y avisarle a la clienta?' : '¿Cancelar el turno sin avisarle?', async () => {
    $('#cxErr').textContent = '';
    try { await api('/bookings/' + b.id, { method: 'PATCH', body: { status: 'cancelled', reason: $('#cxReason').value, message: $('#cxMsg').value, notify: $('#cxNotify').checked } }); toast($('#cxNotify').checked ? 'Turno cancelado: le avisamos por correo' : 'Turno cancelado'); viewBooking(b.id); } catch (err) { $('#cxErr').textContent = err.message; }
  }, 'Sí, cancelar'));
  $('#cxDel')?.addEventListener('click', (e) => confirmInline(e.target, `¿Eliminar el turno ${b.code} para siempre?`, async () => {
    $('#cxErr').textContent = '';
    try { await api('/bookings/' + b.id, { method: 'DELETE' }); toast('Turno eliminado'); navTo('turnos'); } catch (err) { $('#cxErr').textContent = err.message; }
  }, 'Sí, eliminar'));
  const loadTimes = async () => {
    const r = await api(`/slots?service=${b.service_id}&date=${$('#rDate').value}&ignore=${b.id}${b.pro_id ? `&pro=${b.pro_id}` : ''}`);
    const cur = $('#rDate').value === b.start.slice(0, 10) ? b.start.slice(11) : '';
    const list = cur && !r.slots.includes(cur) ? [cur, ...r.slots] : r.slots;
    $('#rTime').innerHTML = (list.map((t) => `<option ${t === cur ? 'selected' : ''}>${t}</option>`).join('') || '<option value="" disabled>Sin horarios libres</option>') + `<option value="${FREE_TIME}">Otra hora (libre)…</option>`;
    if (!list.length) $('#rTime').value = FREE_TIME;
    $('#rFree').hidden = $('#rTime').value !== FREE_TIME;
  };
  $('#rTime').onchange = () => { $('#rFree').hidden = $('#rTime').value !== FREE_TIME; if (!$('#rFree').hidden) $('#rFree').focus(); };
  $('#rDate').onchange = loadTimes; loadTimes();
  $('#bStatus').onchange = () => ($('#bReasonWrap').hidden = $('#bStatus').value !== 'cancelled');
  $('#bSave').onclick = async () => {
    $('#bErr').textContent = '';
    try { await api('/bookings/' + b.id, { method: 'PATCH', body: { status: $('#bStatus').value, pro_id: Number($('#bPro').value) || null, force: $('#bForce').checked, reason: $('#bReason').value, notes: $('#bNotes').value, ...($('#bRefund') ? { refund_pending: $('#bRefund').checked } : {}) } }); toast('Guardado'); viewBooking(b.id); } catch (e) { $('#bErr').textContent = e.message; }
  };
  $('#rSave').onclick = async () => {
    $('#rErr').textContent = '';
    const free = $('#rTime').value === FREE_TIME, time = free ? $('#rFree').value : $('#rTime').value;
    if (free && !/^\d{2}:\d{2}$/.test(time)) { $('#rErr').textContent = 'Escribí la hora en "Otra hora".'; return; }
    try { await api('/bookings/' + b.id, { method: 'PATCH', body: { date: $('#rDate').value, time, notify: $('#rNotify').checked, force: $('#rForce').checked, ...(free ? { free: true } : {}) } }); toast('Turno reprogramado'); viewBooking(b.id); } catch (e) { $('#rErr').textContent = e.message; }
  };
  $('#coGo')?.addEventListener('click', async (e) => { e.target.disabled = true; try { await api('/cash/moves', { method: 'POST', body: { type: 'in', method: $('#coMethod').value, amount: $('#coAmt').value, booking_id: b.id } }); toast('Cobro registrado en la caja'); viewBooking(b.id); } catch (err) { toast(err.message, true); e.target.disabled = false; } });
  $('#tOk')?.addEventListener('click', async (e) => { e.target.disabled = true; try { await api('/bookings/' + b.id, { method: 'PATCH', body: { transfer: 'confirm', amount: $('#tAmt').value } }); toast('Transferencia confirmada: le avisamos a la clienta'); viewBooking(b.id); } catch (err) { toast(err.message, true); e.target.disabled = false; } });
  $('#tNo')?.addEventListener('click', (e) => confirmInline(e.target, '¿Cancelar la reserva porque no llegó la transferencia?', async () => { try { await api('/bookings/' + b.id, { method: 'PATCH', body: { transfer: 'reject' } }); toast('Reserva cancelada'); viewBooking(b.id); } catch (err) { toast(err.message, true); } }, 'Sí, cancelar'));
}

// ── Clientas (CRM) ───────────────────────────────────────
const cState = { q: '', segment: '', tag: '', sort: 'last' };
const dateOnly = (s) => { if (!s) return ''; const [y, m, d] = s.slice(0, 10).split('-'); return `${d}/${m}/${y.slice(2)}`; };
const daysAgo = (s) => { if (!s) return ''; const n = Math.round((Date.now() - Date.parse(s.slice(0, 10) + 'T12:00:00-03:00')) / 864e5); return n <= 0 ? 'hoy' : n === 1 ? 'ayer' : n < 60 ? `hace ${n} días` : `hace ${Math.round(n / 30)} meses`; };
async function viewClients() {
  $('#view').innerHTML = `<div class="page-head"><div><h1>${isPro() ? 'Mis clientas' : 'Clientas'}</h1><div class="sub">${isPro() ? 'Las clientas que atendiste o vas a atender: su ficha, sus preferencias y sus fotos de antes y después.' : 'Todo lo que sabemos de cada clienta: datos, visitas, gasto, tratamientos, preferencias, fotos de antes y después y notas del equipo.'}</div></div>${isPro() ? '' : '<div class="actions"><button class="btn primary" id="cNew">Nueva clienta</button></div>'}</div>
    <div class="card form" id="cNewBox" hidden style="margin-bottom:14px"><h2>Nueva clienta</h2>
      <div class="row"><label class="fl"><span>Nombre y apellido</span><input id="nc_name" autocomplete="off"></label><label class="fl"><span>Celular</span><input id="nc_phone" inputmode="tel"></label><label class="fl"><span>Correo</span><input id="nc_email" type="email"></label></div>
      <div class="row"><label class="fl"><span>Cumpleaños</span><input id="nc_bd" type="date"></label><label class="fl"><span>Dónde vive</span><input id="nc_addr" placeholder="Barrio o localidad (ej.: Centro, City Bell)"></label></div>
      <p class="err" id="ncErr"></p><div class="actions"><button class="btn primary" id="ncSave">Guardar clienta</button><button class="btn" id="ncCancel">Cancelar</button></div></div>
    <div id="period"></div>
    <div class="grid g4" id="csum" style="margin-bottom:14px"></div>
    <div class="toolbar"><input id="cq" placeholder="Buscar por nombre, email, celular o etiqueta" value="${esc(cState.q)}">
      <select id="cseg"><option value="">Todas</option><option value="loyal">Frecuentes (3+ visitas)</option><option value="new">Nuevas (0–1 visita)</option><option value="inactive">Sin venir hace 60+ días</option><option value="birthday">Cumplen este mes</option></select>
      <select id="ctag"><option value="">Cualquier etiqueta</option></select>
      <select id="csort"><option value="last">Última visita</option><option value="spent">Más gasto</option><option value="visits">Más visitas</option><option value="name">Nombre</option></select></div>
    <div id="clist"><p class="muted">Cargando…</p></div>`;
  $('#cseg').value = cState.segment; $('#csort').value = cState.sort;
  $('#cNew')?.addEventListener('click', () => { $('#cNewBox').hidden = false; $('#nc_name').focus(); });
  $('#ncCancel')?.addEventListener('click', () => { $('#cNewBox').hidden = true; });
  $('#ncSave')?.addEventListener('click', async (e) => {
    e.target.disabled = true; $('#ncErr').textContent = '';
    try { const r = await api('/clients', { method: 'POST', body: { name: $('#nc_name').value, phone: $('#nc_phone').value, email: $('#nc_email').value, birthday: $('#nc_bd').value, address: $('#nc_addr').value } }); toast('Clienta guardada'); navTo('clienta/' + encodeURIComponent(r.client.key)); }
    catch (err) { $('#ncErr').textContent = err.data?.errors ? Object.values(err.data.errors).filter(Boolean).join(' ') : err.message; e.target.disabled = false; }
  });
  const load = async () => {
    const p = period('clientas', 'todo');
    const r = await api('/clients?' + new URLSearchParams({ ...cState, from: p.from, to: p.to }));
    const tagSel = $('#ctag'); if (tagSel.options.length === 1) { tagSel.innerHTML += r.tags.map((t) => `<option>${esc(t)}</option>`).join(''); tagSel.value = cState.tag; }
    const S = r.summary, Q = r.period;
    $('#csum').innerHTML = Q ? kpiCard('Clientas en el período', num(Q.clients), 'con turnos esos días', 'accent') + kpiCard('Nuevas', num(Q.news), 'su primera visita fue en el período') + kpiCard('Visitas', num(Q.visits), 'turnos realizados') + kpiCard('Gastado', fmt(Q.spent), 'en turnos realizados') : `<div class="card kpi accent"><div class="l">Clientas</div><div class="v">${S.total}</div></div><div class="card kpi"><div class="l">Volvieron 2+ veces</div><div class="v">${S.returning}</div></div><div class="card kpi"><div class="l">Con cuenta en la web</div><div class="v">${S.withAccount}</div></div><div class="card kpi"><div class="l">Sin venir hace 60+ días</div><div class="v">${S.inactive}</div></div>`;
    $('#clist').innerHTML = r.clients.length ? `<div class="card tablewrap"><table><tr><th>Clienta</th><th>Contacto</th><th>Dónde vive</th><th>Lo que más se hace</th><th class="r">Visitas</th><th class="r">Gastado</th><th>Última visita</th><th>Próximo turno</th></tr>
      ${r.clients.map((c) => `<tr class="click" data-href="clienta/${encodeURIComponent(c.key)}"><td><b>${esc(c.name)}</b>${c.account ? ' <span class="pill s-active">Con cuenta</span>' : ''}${c.tags.map((t) => ` <span class="pill">${esc(t)}</span>`).join('')}${c.hasNotes ? ' <span class="small muted" title="Tiene notas">✎</span>' : ''}${c.photos ? ` <span class="small muted" title="Fotos de antes y después">📷 ${c.photos}</span>` : ''}</td><td>${esc(c.phone)}<div class="small muted">${esc(c.email)}</div></td><td>${esc(c.address || '—')}</td><td>${esc(c.top)}</td><td class="r n">${c.visits}</td><td class="r n">${c.spent ? fmt(c.spent) : '—'}</td><td class="n">${c.last ? `${dateOnly(c.last)}<div class="small muted">${daysAgo(c.last)}</div>` : '<span class="muted">—</span>'}</td><td class="n">${c.next ? shortWhen(c.next) : '<span class="muted">—</span>'}</td></tr>`).join('')}</table></div>
      <p class="small muted" style="margin-top:8px">${r.clients.length} de ${r.total} clientas${Q ? '. Visitas, gasto y última visita son los del período elegido' : ''}</p>` : '<div class="empty card">No hay clientas con ese filtro.</div>';
    $$('#clist tr[data-href]').forEach((tr) => (tr.onclick = () => navTo(tr.dataset.href)));
  };
  let t; $('#cq').oninput = () => { clearTimeout(t); t = setTimeout(() => { cState.q = $('#cq').value; load(); }, 250); };
  mountPeriod('clientas', 'todo', { presets: LIST_PRESETS, open: true, keep: true }, load);
  $('#cseg').onchange = (e) => { cState.segment = e.target.value; load(); };
  $('#ctag').onchange = (e) => { cState.tag = e.target.value; load(); };
  $('#csort').onchange = (e) => { cState.sort = e.target.value; load(); };
  load();
}
async function viewClient(key) {
  const d = await api('/clients/ficha?key=' + encodeURIComponent(key));
  const c = d.client, m = d.crm;
  const phone = String(c.phone || '').replace(/\D/g, '');
  const wa = phone ? `https://wa.me/${phone.startsWith('54') ? phone : '549' + phone}?text=${encodeURIComponent(`Hola ${c.name.split(' ')[0]}! Te escribimos de Casa Samadhi 🌿`)}` : '';
  const stat = (l, v, sub = '') => `<div class="card kpi"><div class="l">${l}</div><div class="v">${v}</div>${sub ? `<div class="small muted">${sub}</div>` : ''}</div>`;
  $('#view').innerHTML = `<div class="page-head"><div><a class="small" href="#clientas">← ${isPro() ? 'Mis clientas' : 'Clientas'}</a><h1 style="margin-top:6px">${esc(c.name)}</h1><div class="sub">${c.account ? `Con cuenta en la web desde ${dateOnly(c.account_since)}` : (c.manual ? 'Cargada en el panel' : 'Sin cuenta en la web (reservó como invitada)')}${c.first ? ` · Clienta desde ${dateOnly(c.first)}` : ''}</div></div>
      <div class="actions">${wa ? `<a class="btn" href="${wa}" target="_blank" rel="noopener">WhatsApp</a>` : ''}<button class="btn primary" id="newBk">Nuevo turno</button></div></div><div id="bkForm"></div>
    <div class="grid g4" style="margin-bottom:14px">
      ${stat('Visitas realizadas', c.visits, c.everyDays ? `vuelve cada ${c.everyDays} días aprox.` : '')}
      ${stat('Gastado en la casa', fmt(c.spent), c.visits ? `ticket promedio ${fmt(c.avgTicket)}` : '')}
      ${stat('Última visita', c.last ? dateOnly(c.last) : '—', c.last ? `${daysAgo(c.last)} · ${esc(c.lastService)}` : 'todavía no vino')}
      ${stat('Próximo turno', c.next ? shortWhen(c.next) : '—', c.next ? esc(c.nextService) : '')}
    </div>
    <div class="grid g2">
      <div class="grid" style="align-content:start">
        <div class="card form"><h2>Ficha</h2>
          ${isPro() ? `<dl class="kv"><dt>Celular</dt><dd>${esc(c.phone || '—')}</dd><dt>Correo</dt><dd>${esc(c.email || '—')}</dd><dt>Cumpleaños</dt><dd>${m.birthday ? dateOnly(m.birthday) : '—'}</dd><dt>Dónde vive</dt><dd>${esc(m.address || '—')}</dd><dt>Preferencias</dt><dd>${esc(m.preferences || '—')}</dd><dt>Notas</dt><dd>${esc(m.notes || '—')}</dd></dl>` : `
          <div class="row"><label class="fl"><span>Nombre y apellido</span><input id="crmName" value="${esc(m.name || c.name)}"></label></div>
          <div class="row"><label class="fl"><span>Celular</span><input id="crmPhone" inputmode="tel" value="${esc(m.phone || '')}"></label><label class="fl"><span>Correo</span><input id="crmEmail" type="email" value="${esc(m.email || '')}"></label></div>
          <div class="row"><label class="fl"><span>Cumpleaños</span><input type="date" id="crmBd" value="${esc(m.birthday)}"></label><label class="fl"><span>Dónde vive</span><input id="crmAddr" value="${esc(m.address || '')}" placeholder="Barrio o localidad"></label></div>
          <dl class="kv"><dt>Le gusta</dt><dd>${d.services.slice(0, 3).map((x) => `${esc(x.name)} (${x.n})`).join(' · ') || '—'}</dd></dl>
          <div class="fl"><span>Etiquetas</span><div class="chips">${d.tags.map((t) => `<label><input type="checkbox" data-tag="${esc(t)}" ${m.tags.includes(t) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</div></div>
          <label class="fl"><span>Preferencias (aromas, presión del masaje, alergias, bebida…)</span><textarea id="crmPref" rows="3" placeholder="Ej.: prefiere aceite de lavanda, presión suave, té verde sin azúcar">${esc(m.preferences)}</textarea></label>
          <label class="fl"><span>Notas del equipo (solo las ve el equipo)</span><textarea id="crmNotes" rows="5" placeholder="Lo que conviene recordar para la próxima visita">${esc(m.notes)}</textarea></label>
          <div class="actions"><span class="small muted" id="crmUpd">${m.updated_at ? `Actualizado ${at(m.updated_at)}${m.updated_by ? ' por ' + esc(m.updated_by) : ''}` : ''}</span><button class="btn primary" id="crmSave">Guardar ficha</button></div>`}
        </div>
        <div class="card form" id="phEd"><h2>Antes y después</h2>
          ${m.photos.length ? `<div class="cphotos">${m.photos.map((p) => `<figure class="cphoto"><div class="pair">${p.before ? `<img src="${IMG(p.before)}" alt="Antes"><span>Antes</span>` : ''}<img src="${IMG(p.after)}" alt="Después"><span class="r">Después</span></div><figcaption><b>${dateOnly(p.date)}</b>${p.note ? ` · ${esc(p.note)}` : ''}${p.by ? `<div class="small muted">${esc(p.by)}</div>` : ''}</figcaption>${isPro() ? '' : `<button class="btn sm danger" data-phdel="${esc(p.id)}">Borrar</button>`}</figure>`).join('')}</div>` : '<p class="muted small">Todavía no hay fotos. Sumá la del trabajo terminado y, si la tenés, la de antes.</p>'}
          <div class="row"><label class="fl"><span>Foto de después</span><input type="file" id="phAfter" accept="image/*"></label><label class="fl"><span>Foto de antes (opcional)</span><input type="file" id="phBefore" accept="image/*"></label></div>
          <div class="row"><label class="fl"><span>Fecha</span><input type="date" id="phDate" value="${todayKey()}"></label><label class="fl"><span>Qué se hizo (opcional)</span><input id="phNote" placeholder="Ej.: soft gel nude con glitter"></label></div>
          <p class="err" id="phErr"></p><div class="actions"><button class="btn primary" id="phAdd">Sumar fotos</button></div>
        </div>
        ${c.account && isAdmin() ? `<div class="card form"><h2>Cuenta en la web</h2><p class="small muted">${esc(c.email)} · desde ${dateOnly(c.account_since)}. Si la borrás, ya no puede entrar a Mi cuenta. Sus turnos, gift cards y esta ficha quedan.</p><div class="actions"><button class="btn danger" id="accDel">Borrar cuenta</button></div></div>` : ''}
        ${d.giftcards.length ? `<div class="card"><h2>Gift cards</h2><table>${d.giftcards.map((g) => `<tr class="click" data-href="giftcard/${g.id}"><td>${esc(g.code)}<div class="small muted">${g.role} · ${dateOnly(g.created_at)}</div></td><td>${esc(g.service_name || fmt(g.amount))}</td><td>${pill(g.status, GSTATUS)}</td><td class="r n">${g.status === 'active' ? fmt(g.balance) : ''}</td></tr>`).join('')}</table></div>` : ''}
      </div>
      <div class="card"><h2>Historial de turnos</h2>${d.bookings.length ? `<table>${d.bookings.map((b) => `<tr class="click" data-href="turno/${b.id}"><td class="n">${shortWhen(b.start)}<div class="small muted">${b.start.slice(0, 4)}</div></td><td>${esc(b.service_name)}${b.notes ? `<div class="small muted">“${esc(b.notes)}”</div>` : ''}</td><td>${pill(b.status)}</td><td class="r n">${b.price ? fmt(b.price) : '—'}</td></tr>`).join('')}</table>` : '<p class="muted">Sin turnos.</p>'}</div>
    </div>`;
  $$('#view tr[data-href]').forEach((tr) => (tr.onclick = () => navTo(tr.dataset.href)));
  $('#newBk').onclick = () => openManualBooking($('#bkForm'), todayKey(), { name: m.name || c.name, phone: m.phone || c.phone, email: m.email || c.email });
  $('#crmSave')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      await api('/clients/ficha', { method: 'PATCH', body: { key: c.key, name: $('#crmName').value, phone: $('#crmPhone').value, email: $('#crmEmail').value, address: $('#crmAddr').value, birthday: $('#crmBd').value, preferences: $('#crmPref').value, notes: $('#crmNotes').value, tags: $$('[data-tag]').filter((x) => x.checked).map((x) => x.dataset.tag) } });
      toast('Ficha guardada'); viewClient(key);
    } catch (err) { toast(err.message, true); e.target.disabled = false; }
  });
  // Fotos de antes y después
  $('#phAdd').onclick = async (e) => {
    const a = $('#phAfter').files[0], b = $('#phBefore').files[0];
    if (!a) { $('#phErr').textContent = 'Elegí la foto de después.'; return; }
    e.target.disabled = true; $('#phErr').textContent = '';
    try { await api('/clients/photos', { method: 'POST', body: { key: c.key, after: await shrinkImage(a), before: b ? await shrinkImage(b) : '', date: $('#phDate').value, note: $('#phNote').value } }); toast('Fotos guardadas'); viewClient(key); }
    catch (err) { $('#phErr').textContent = err.message; e.target.disabled = false; }
  };
  $('#accDel')?.addEventListener('click', (e) => confirmInline(e.target, '¿Borrar la cuenta web de esta clienta? Ya no va a poder entrar a Mi cuenta.', async () => { try { await api('/clients/account', { method: 'DELETE', body: { key: c.key } }); toast('Cuenta borrada'); } catch (err) { toast(err.message, true); return; } try { await viewClient(key); } catch { navTo('clientas'); } }, 'Sí, borrar'));
  $$('[data-phdel]').forEach((x) => (x.onclick = (ev) => { ev.preventDefault(); confirmInline(x, '¿Borrar estas fotos?', async () => { try { await api('/clients/photos', { method: 'DELETE', body: { key: c.key, id: x.dataset.phdel } }); toast('Fotos borradas'); viewClient(key); } catch (err) { $('#phErr').textContent = err.message; } }, 'Borrar'); }));
}


// ── Servicios ────────────────────────────────────────────
const MODES = { online: 'Reserva online con seña', whatsapp: 'Se coordina por WhatsApp', menu: 'Solo en la lista de precios' };
// Fotos: rutas de /media, fotos subidas (/uploads) o, en la demo, la foto misma.
const IMG = (u) => (window.__CASA_MEDIA ? window.__CASA_MEDIA(u) : /^(data:|https?:)/.test(u || '') ? u : '/' + String(u || '').replace(/^\//, ''));
/** Achica la foto en el navegador antes de subirla (lado mayor 1200 px, WEBP). */
async function shrinkImage(file, max = 1200) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/webp', 0.82);
  return url.startsWith('data:image/webp') ? url : c.toDataURL('image/jpeg', 0.85);
}
/** Trabajos (antes y después) del servicio que se está editando. */
function worksEditor(ed, r) {
  const works = ed.works || [], max = r.maxWorks || 24;
  return `<div class="card-sub" id="wEd"><h3>Trabajos · antes y después</h3>
    <p class="small muted">Se ven en miniatura en la web y en el turnero (hasta 8 en computadora y 4 en el celular), el más nuevo primero. Al tocarlos se comparan con la foto de "antes".</p>
    <div class="wthumbs">${works.map((w) => `<figure class="wthumb"><img src="${IMG(w.after)}" alt="">${w.before ? '<span class="pill">Antes propio</span>' : ''}<button class="btn sm danger" data-wdel="${esc(w.id)}">Borrar</button></figure>`).join('') || '<p class="muted small">Todavía no tiene trabajos.</p>'}</div>
    <div class="row wup"><label class="fl"><span>Foto del trabajo (después)</span><input type="file" id="wAfter" accept="image/*"></label>
      <label class="fl"><span>Foto de antes (opcional)</span><input type="file" id="wBefore" accept="image/*"><span class="help">Si no subís una, se usa la de "antes" para todos.</span></label></div>
    <div class="actions"><button class="btn primary" id="wAdd" ${works.length >= max ? 'disabled' : ''}>Sumar trabajo</button><span class="small muted">${works.length} de ${max}</span></div>
    <div class="wbefore"><img src="${IMG(r.worksBefore)}" alt="Foto de antes para todos"><div><b>Foto de "antes" para todos</b><p class="small muted">Es la que se compara con cada trabajo que no tiene la suya.</p><label class="btn sm"><input type="file" id="wAll" accept="image/*" hidden>Cambiar foto de antes</label></div></div>
    <p class="err" id="wErr"></p></div>`;
}
async function viewServices(editId = null) {
  SERVICES = null;
  const list = await services();
  const r = await api('/services');
  const cats = r.categories, res = r.resources;
  const ed = editId === 'new' ? { id: null, name: '', tag: '', short: '', includes: [], category: cats[0].key, resource: res[0].key, mode: 'online', duration: 60, price: '', deposit: 10000, image: '', visible: true, featured: false, days: [], whatsapp: '' } : list.find((s) => s.id === editId);
  $('#view').innerHTML = `<div class="page-head"><div><h1>Servicios</h1><div class="sub">${list.length} servicios · los precios y duraciones se ven en la web</div></div><div class="actions"><button class="btn primary" id="sNew">Nuevo servicio</button></div></div>
    ${ed ? `<div class="card form" id="sEd" style="margin-bottom:14px"><h2>${ed.id ? 'Editar servicio' : 'Nuevo servicio'}</h2>
      <div class="row"><label class="fl"><span>Nombre</span><input id="eName" value="${esc(ed.name)}"></label><label class="fl"><span>Etiqueta (opcional)</span><input id="eTag" value="${esc(ed.tag)}" placeholder="Head spa, Diseño sencillo…"></label></div>
      <div class="row"><label class="fl"><span>Sección de la web</span><select id="eCat">${cats.map((c) => `<option value="${c.key}" ${c.key === ed.category ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label class="fl"><span>Cómo se reserva</span><select id="eMode">${Object.entries(MODES).map(([k, l]) => `<option value="${k}" ${k === ed.mode ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="fl"><span>Dónde se hace</span><select id="eRes">${res.map((x) => `<option value="${x.key}" ${x.key === ed.resource ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><span class="help">Dos servicios del mismo espacio no se superponen.</span></label></div>
      <div class="row"><label class="fl"><span>Precio ($)</span><input id="ePrice" type="number" min="0" value="${ed.price ?? ''}" placeholder="Vacío = consultar"><span class="help">${r.transfer_discount ? `Con tarjeta. Con transferencia, la web muestra ${r.transfer_discount}% menos (se cambia en Configuración → Medios de pago).` : ''}</span></label><label class="fl"><span>Seña para reservar online ($)</span><input id="eDep" type="number" min="0" step="500" value="${ed.deposit ?? 10000}"><span class="help">Monto fijo que paga la clienta al reservar. 0 = sin seña. Si es más que el precio, se cobra el precio.</span></label><label class="fl"><span>Duración (minutos)</span><input id="eDur" type="number" min="0" step="5" value="${ed.duration}"></label><label class="fl"><span>Tiempo libre después (minutos)</span><input id="eGap" type="number" min="0" max="120" step="5" value="${ed.gapMinutes || 0}"><span class="help">Para preparar la sala o descansar antes del próximo turno (de la misma sala o asesora). 0 = turnos pegados.</span></label>
</div>
      <label class="fl"><span>Descripción corta</span><textarea id="eShort" rows="2">${esc(ed.short)}</textarea></label>
      ${ed.id ? worksEditor(ed, r) : '<p class="small muted">Guardá el servicio para poder sumarle trabajos de antes y después.</p>'}
      <label class="fl"><span>Qué incluye (uno por línea)</span><span class="help">Para sumar una explicación, escribí: Título — explicación. En el turnero se ve como en las placas.</span><textarea id="eInc" rows="6">${esc((ed.includes || []).join('\n'))}</textarea></label>
      <div class="row"><label class="fl"><span>Foto</span><select id="eImg"><option value="">Sin foto</option>${['headspa-ritual', 'headspa-agua', 'headspa-joya', 'camilla', 'manicuria-cafe', 'manicuria-lampara', 'espacio-taller', 'espacio-mesa', 'unas', 'barras-access', 'deco-cristal', 'cafeteria', 'cafe-plantas', 'vitrina'].map((f) => `<option value="media/${f}.webp" ${ed.image === `media/${f}.webp` ? 'selected' : ''}>${f}</option>`).join('')}${ed.image && !ed.image.startsWith('media/') ? `<option selected value="${esc(ed.image)}">${esc(ed.image)}</option>` : ''}</select></label>
        <div class="fl"><span>Días en que se ofrece</span><div class="chips">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label><input type="checkbox" data-day="${d}" ${!ed.days?.length || ed.days.includes(d) ? 'checked' : ''}> ${DAYS[d].slice(0, 3)}</label>`).join('')}</div></div></div>
      <label class="check"><input type="checkbox" id="eVis" ${ed.visible ? 'checked' : ''}> Visible en la web</label>
      <p class="err" id="eErr"></p>
      <div class="actions"><button class="btn primary" id="eSave">Guardar</button><button class="btn" id="eCancel">Cancelar</button>${ed.id ? '<button class="btn danger" id="eDel">Borrar</button>' : ''}</div></div>` : ''}
    ${cats.map((c) => { const items = list.filter((s) => s.category === c.key); return items.length ? `<div class="card" style="margin-bottom:14px"><h2>${esc(c.name)}</h2><div class="tablewrap"><table><tr><th>Servicio</th><th>Reserva</th><th class="r">Duración</th><th class="r">Precio</th><th></th></tr>
      ${items.map((s) => `<tr class="click" data-edit="${s.id}"><td>${esc(s.name)}${s.tag ? ` <span class="muted">· ${esc(s.tag)}</span>` : ''}${s.visible ? '' : ' <span class="pill">Oculto</span>'}</td><td>${MODES[s.mode]}</td><td class="r n">${s.duration ? s.duration + ' min' : '—'}</td><td class="r n">${s.price ? fmt(s.price) : 'Consultar'}${s.price && s.mode === 'online' && r.transfer_discount ? `<div class="small muted">Transf. ${fmt(s.price - Math.round(s.price * r.transfer_discount / 100))}</div>` : ''}</td>
        <td class="r"><button class="btn sm" data-move="${s.id}:-1" title="Subir">↑</button> <button class="btn sm" data-move="${s.id}:1" title="Bajar">↓</button></td></tr>`).join('')}</table></div></div>` : ''; }).join('')}`;
  $('#sNew').onclick = () => viewServices('new');
  $$('[data-edit]').forEach((tr) => (tr.onclick = (e) => { if (e.target.closest('[data-move]')) return; viewServices(Number(tr.dataset.edit)); }));
  $$('[data-move]').forEach((b) => (b.onclick = async () => {
    const [id, dir] = b.dataset.move.split(':').map(Number);
    const s = list.find((x) => x.id === id), same = list.filter((x) => x.category === s.category);
    const i = same.indexOf(s), j = i + dir;
    if (j < 0 || j >= same.length) return;
    const o = same[j];
    await api('/services/' + s.id, { method: 'PATCH', body: { position: o.position } });
    await api('/services/' + o.id, { method: 'PATCH', body: { position: s.position } });
    viewServices();
  }));
  if (!ed) return;
  $('#sEd').scrollIntoView({ block: 'start' });
  $('#eCancel').onclick = () => viewServices();
  // Trabajos: subir, borrar y cambiar la foto de "antes" para todos.
  const wBusy = (on) => { for (const b of ROOT.querySelectorAll('#wEd button, #wEd input')) b.disabled = on; };
  $('#wAdd')?.addEventListener('click', async () => {
    const a = $('#wAfter').files[0], b = $('#wBefore').files[0];
    if (!a) { $('#wErr').textContent = 'Elegí la foto del trabajo.'; return; }
    wBusy(true); $('#wErr').textContent = '';
    try { await api(`/services/${ed.id}/works`, { method: 'POST', body: { after: await shrinkImage(a), before: b ? await shrinkImage(b) : '' } }); toast('Trabajo sumado'); viewServices(ed.id); }
    catch (e) { $('#wErr').textContent = e.message; wBusy(false); }
  });
  ROOT.querySelectorAll('[data-wdel]').forEach((x) => (x.onclick = (e) => { e.preventDefault(); confirmInline(x, '¿Borrar este trabajo?', async () => { try { await api(`/services/${ed.id}/works/${x.dataset.wdel}`, { method: 'DELETE' }); toast('Trabajo borrado'); viewServices(ed.id); } catch (err) { $('#wErr').textContent = err.message; } }, 'Borrar'); }));
  $('#wAll')?.addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    wBusy(true);
    try { await api('/works-before', { method: 'PUT', body: { image: await shrinkImage(f) } }); toast('Foto de antes cambiada'); viewServices(ed.id); }
    catch (err) { $('#wErr').textContent = err.message; wBusy(false); }
  });
  $('#eSave').onclick = async () => {
    const days = $$('[data-day]').filter((c) => c.checked).map((c) => Number(c.dataset.day));
    const body = { name: $('#eName').value, tag: $('#eTag').value, category: $('#eCat').value, mode: $('#eMode').value, resource: $('#eRes').value, price: $('#ePrice').value, deposit: $('#eDep').value, duration: $('#eDur').value, gapMinutes: $('#eGap').value, short: $('#eShort').value, includes: $('#eInc').value, image: $('#eImg').value, visible: $('#eVis').checked, days: days.length === 7 ? [] : days };
    try { await (ed.id ? api('/services/' + ed.id, { method: 'PATCH', body }) : api('/services', { method: 'POST', body })); toast('Servicio guardado'); viewServices(); } catch (e) { $('#eErr').textContent = e.message; }
  };
  $('#eDel')?.addEventListener('click', (e) => confirmInline(e.target, '¿Borrar el servicio?', async () => { try { await api('/services/' + ed.id, { method: 'DELETE' }); toast('Borrado'); viewServices(); } catch (err) { $('#eErr').textContent = err.message; } }, 'Borrar'));
}

// ── Horarios, bloqueos y espacios ────────────────────────
// ── Horarios ─────────────────────────────────────────────
// 1) La casa abre ciertos días y horas. 2) Cada asesora elige sus días dentro de ese horario.
// 3) Los bloqueos cierran la casa (o una sala); los días libres, solo a una asesora.
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const hm = (t) => t.replace(/:00$/, '');
const fmtWins = (w) => (w && w.length ? w.map((x) => `${hm(x.from)} a ${hm(x.to)}`).join(' y ') : 'No');
const winHtml = (w) => `<span class="wk-win"><input type="time" value="${w.from}" data-f aria-label="Desde"> a <input type="time" value="${w.to}" data-t aria-label="Hasta"><button type="button" class="btn sm" data-rmwin title="Quitar franja">×</button></span>`;
function weekHtml(week, ref, { onLabel = 'Abre', offLabel = 'Cerrado' } = {}) {
  return `<div class="wk">${WEEK.map((d) => { const w = week[d] || []; return `<div class="wk-row ${w.length ? '' : 'off'}" data-day="${d}">
    <label class="wk-day"><input type="checkbox" data-on ${w.length ? 'checked' : ''}> <b>${capF(DAYS[d])}</b></label>
    <div class="wk-wins">${w.map(winHtml).join('')}<button type="button" class="btn sm" data-addwin>+ franja</button><span class="small muted wk-offl">${offLabel}</span></div>
    ${ref ? `<span class="small muted wk-ref">La casa: ${ref[d]?.length ? fmtWins(ref[d]) : 'cerrada'}</span>` : ''}</div>`; }).join('')}</div>`;
}
function bindWeek(box, ref) {
  box.addEventListener('click', (e) => {
    const row = e.target.closest('.wk-row'); if (!row) return;
    if (e.target.closest('[data-rmwin]')) { e.target.closest('.wk-win').remove(); if (!row.querySelector('.wk-win')) { row.classList.add('off'); row.querySelector('[data-on]').checked = false; } }
    if (e.target.closest('[data-addwin]')) { const last = [...row.querySelectorAll('.wk-win')].at(-1); e.target.closest('[data-addwin]').insertAdjacentHTML('beforebegin', winHtml(last ? { from: last.querySelector('[data-t]').value, to: '19:00' } : { from: '10:00', to: '19:00' })); }
  });
  box.addEventListener('change', (e) => {
    if (!e.target.matches('[data-on]')) return;
    const row = e.target.closest('.wk-row'), d = row.dataset.day;
    row.classList.toggle('off', !e.target.checked);
    if (e.target.checked && !row.querySelector('.wk-win')) { const base = ref?.[d]?.length ? ref[d] : [{ from: '10:00', to: '19:00' }]; row.querySelector('[data-addwin]').insertAdjacentHTML('beforebegin', base.map(winHtml).join('')); }
  });
}
const readWeek = (box) => Object.fromEntries(WEEK.map((d) => { const row = box.querySelector(`.wk-row[data-day="${d}"]`); return [d, row.querySelector('[data-on]').checked ? [...row.querySelectorAll('.wk-win')].map((w) => ({ from: w.querySelector('[data-f]').value, to: w.querySelector('[data-t]').value })).filter((w) => w.from && w.to) : []]; }));
/** Agrupa días seguidos con el mismo horario y motivo (se cargan día por día). */
function groupDays(list) {
  const out = [];
  for (const k of list) {
    const g = out.at(-1);
    if (g && addDay(g.to_date, 1) === k.date && g.from === k.from && g.to === k.to && g.reason === k.reason && g.resource === k.resource) { g.to_date = k.date; g.ids.push(k.id); }
    else out.push({ ...k, to_date: k.date, ids: [k.id] });
  }
  return out;
}
const rangeTxt = (g) => `${capF(longDay(g.date))}${g.to_date !== g.date ? ` al ${longDay(g.to_date)}` : ''}`;
const offForm = (id) => `<div class="off-form"><div class="row"><label class="fl"><span>Desde el día</span><input type="date" id="${id}D" value="${todayKey()}" min="${todayKey()}"></label><label class="fl"><span>Hasta el día (opcional)</span><input type="date" id="${id}T" min="${todayKey()}"></label></div>
  <div class="row"><label class="fl"><span>¿Todo el día?</span><select id="${id}All"><option value="1">Sí, todo el día</option><option value="0">No, solo un horario</option></select></label><label class="fl" data-hrs hidden><span>De</span><input type="time" id="${id}F"></label><label class="fl" data-hrs hidden><span>A</span><input type="time" id="${id}U"></label></div></div>`;
const bindOffForm = (box, id) => { box.querySelector(`#${id}All`).onchange = (e) => box.querySelectorAll('[data-hrs]').forEach((x) => (x.hidden = e.target.value === '1')); };

/** Días y horarios de una asesora: lo usa ella ("Mis días y horarios") y administración (en su ficha). */
async function renderSchedule(box, base, { self }) {
  const r = await api(base);
  const who = self ? 'Vos' : r.pro.name;
  box.innerHTML = `<div class="grid g2" style="align-items:start">
    <div class="card form" id="schWeek"><h2>${self ? 'Mis días y horarios' : `Días y horarios de ${esc(r.pro.name)}`}</h2>
      <p class="small muted">${self ? 'Marcá los días que vas a estar y en qué horario. El turnero solo ofrece turnos con vos en esos horarios.' : 'El turnero solo ofrece turnos con ella en estos días y horarios.'} Siempre dentro del horario de la casa.</p>
      <div class="seg"><label><input type="radio" name="schMode" value="1" ${r.follows ? 'checked' : ''}> Igual que el horario de la casa</label><label><input type="radio" name="schMode" value="0" ${r.follows ? '' : 'checked'}> ${self ? 'Mis propios días y horarios' : 'Días y horarios propios'}</label></div>
      <div id="schDays" ${r.follows ? 'hidden' : ''}>${weekHtml(r.follows ? r.house : r.week, r.house, { offLabel: 'No ' + (self ? 'vengo' : 'viene') })}</div>
      ${r.follows ? `<p class="small" id="schHouse">${WEEK.map((d) => `${capF(DAYS[d]).slice(0, 3)} ${r.house[d]?.length ? fmtWins(r.house[d]) : '—'}`).join(' · ')}</p>` : ''}
      <div class="actions"><button class="btn primary" id="schSave">Guardar horario</button></div>
      <div id="schConf">${conflictsHtml(r.conflicts, self)}</div>
    </div>
    <div class="card form" id="schExtra"><h2>${self ? 'Días extra que vengo' : 'Días extra'}</h2>
      <p class="small muted">Fechas puntuales en las que ${self ? 'venís' : 'viene'} aunque ese día de la semana no ${self ? 'vengas' : 'venga'}: por ejemplo, un sábado cada tanto. Siempre que la casa esté abierta ese día.</p>
      <div class="row"><label class="fl"><span>Día</span><input type="date" id="exD" value="${todayKey()}" min="${todayKey()}"></label>
        <label class="fl"><span>Se repite</span><select id="exEvery"><option value="0">Solo ese día</option><option value="1">Todas las semanas</option><option value="2">Cada 2 semanas (intercalado)</option><option value="3">Cada 3 semanas</option><option value="4">Cada 4 semanas</option></select></label>
        <label class="fl" id="exUntilBox" hidden><span>Hasta</span><input type="date" id="exUntil" min="${todayKey()}"></label></div>
      <div class="row"><label class="fl"><span>De (opcional)</span><input type="time" id="exF"></label><label class="fl"><span>A (opcional)</span><input type="time" id="exU"></label></div>
      <p class="small muted" style="margin-top:-6px">Sin horario, ${self ? 'venís' : 'viene'} en el horario de la casa de ese día.</p>
      <p class="err" id="exErr"></p><div class="actions"><button class="btn primary" id="exAdd">Sumar ${self ? 'día' : 'día extra'}</button></div>
      ${r.extra?.length ? `<table class="offs">${r.extra.map((x) => `<tr><td>${esc(capF(longDay(x.date)))}<div class="small muted">${x.from ? `de ${hm(x.from)} a ${hm(x.to)}` : 'Horario de la casa'}${x.note ? ` · ${esc(x.note)}` : ''}</div></td><td class="r"><button class="btn sm" data-exrm="${x.id}">Quitar</button></td></tr>`).join('')}</table>` : `<p class="small muted">${self ? 'No cargaste' : 'No tiene'} días extra.</p>`}
    </div>
    <div class="card form" id="schOff"><h2>${self ? 'Mis días libres' : 'Días libres y ausencias'}</h2>
      <p class="small muted">Vacaciones, un turno médico, un trámite… ${who} no ${self ? 'aparecés' : 'aparece'} en el turnero esos días u horas.</p>
      ${offForm('to')}
      <label class="fl"><span>Motivo (opcional, lo ve el equipo)</span><input id="toR" placeholder="Ej.: vacaciones"></label>
      <p class="err" id="toErr"></p><div class="actions"><button class="btn primary" id="toAdd">Marcar ${self ? 'que no voy a estar' : 'día libre'}</button></div>
      ${r.timeoff.length ? `<table class="offs">${groupDays(r.timeoff).map((g) => `<tr><td>${esc(rangeTxt(g))}<div class="small muted">${g.from ? `de ${hm(g.from)} a ${hm(g.to || '24:00')}` : 'Todo el día'}${g.reason ? ` · ${esc(g.reason)}` : ''}</div></td><td class="r"><button class="btn sm" data-offrm="${g.ids.join(',')}">Quitar</button></td></tr>`).join('')}</table>` : '<p class="muted small">No hay días libres cargados.</p>'}
    </div></div>`;
  const W = box.querySelector('#schDays');
  bindWeek(W, r.house); bindOffForm(box, 'to');
  box.querySelectorAll('[name="schMode"]').forEach((x) => (x.onchange = () => { W.hidden = x.value === '1' && x.checked; const hs = box.querySelector('#schHouse'); if (hs) hs.hidden = !W.hidden; }));
  const after = (x, msg) => { toast(msg); renderSchedule(box, base, { self }); if (x.conflicts?.length) setTimeout(() => box.querySelector('#schConf')?.scrollIntoView({ block: 'center' }), 200); };
  box.querySelector('#schSave').onclick = async (e) => {
    e.target.disabled = true;
    const follows = box.querySelector('[name="schMode"]:checked').value === '1';
    try { after(await api(base, { method: 'PUT', body: { follows, week: follows ? null : readWeek(W) } }), 'Horario guardado'); } catch (err) { toast(err.message, true); e.target.disabled = false; }
  };
  box.querySelector('#toAdd').onclick = async (e) => {
    const all = box.querySelector('#toAll').value === '1';
    box.querySelector('#toErr').textContent = ''; e.target.disabled = true;
    try { after(await api(base + '/timeoff', { method: 'POST', body: { date: box.querySelector('#toD').value, to_date: box.querySelector('#toT').value, from: all ? '' : box.querySelector('#toF').value, to: all ? '' : box.querySelector('#toU').value, reason: box.querySelector('#toR').value } }), 'Listo, quedó marcado'); }
    catch (err) { box.querySelector('#toErr').textContent = err.message; e.target.disabled = false; }
  };
  box.querySelector('#exEvery').onchange = (e) => { box.querySelector('#exUntilBox').hidden = e.target.value === '0'; };
  box.querySelector('#exAdd').onclick = async (e) => {
    box.querySelector('#exErr').textContent = ''; e.target.disabled = true;
    const every = box.querySelector('#exEvery').value;
    if (every !== '0' && !box.querySelector('#exUntil').value) { box.querySelector('#exErr').textContent = 'Elegí hasta cuándo se repite.'; e.target.disabled = false; return; }
    try { after(await api(base + '/extra', { method: 'POST', body: { date: box.querySelector('#exD').value, every, until: box.querySelector('#exUntil').value, from: box.querySelector('#exF').value, to: box.querySelector('#exU').value } }), 'Listo, quedó sumado'); }
    catch (err) { box.querySelector('#exErr').textContent = err.message; e.target.disabled = false; }
  };
  box.querySelectorAll('[data-exrm]').forEach((b) => (b.onclick = async () => { try { after(await api(`${base}/extra/${b.dataset.exrm}`, { method: 'DELETE' }), 'Quitado'); } catch (err) { toast(err.message, true); } }));
  box.querySelectorAll('[data-offrm]').forEach((b) => (b.onclick = async () => { try { after(await api(`${base}/timeoff/${b.dataset.offrm}`, { method: 'DELETE' }), 'Quitado'); } catch (err) { toast(err.message, true); } }));
}
function conflictsHtml(list, self) {
  if (!list?.length) return '';
  return `<div class="conf"><b>${list.length === 1 ? 'Hay 1 turno' : `Hay ${list.length} turnos`} en días u horarios en los que ${self ? 'no vas a estar' : 'no va a estar'}.</b> ${self ? 'Avisale a administración para reprogramarlos.' : 'Reprogramalos o asignáselos a otra asesora.'}
    <ul>${list.map((b) => `<li>${self ? '' : `<a href="#turno/${b.id}">`}${esc(shortWhen(b.start))} · ${esc(b.service_name)} · ${esc(b.name)}${self ? '' : '</a>'}</li>`).join('')}</ul></div>`;
}
async function viewMySchedule() {
  $('#view').innerHTML = '<div class="page-head"><div><h1>Mis días y horarios</h1><div class="sub">Lo que cargues acá define cuándo te pueden reservar en la web.</div></div></div><div id="schBox"></div>';
  renderSchedule($('#schBox'), '/schedule', { self: true });
}

/** Horarios y bloqueos de la casa (el general del spa), con el resumen de cada asesora. */
async function viewHours() {
  const [{ settings: S }, bl] = await Promise.all([api('/settings'), api('/blocks')]);
  const resName = (k) => (k === 'all' ? 'Toda la casa' : esc(S.resources.find((r) => r.key === k)?.name || k));
  $('#view').innerHTML = `<div class="page-head"><div><h1>Horarios y bloqueos</h1><div class="sub">El horario general del spa. Los turnos de la web salen de acá, combinado con los días y horarios de cada asesora.</div></div></div>
    <ol class="how"><li><b>La casa abre</b> estos días y horarios.</li><li><b>Cada asesora</b> elige sus días dentro de ese horario (en su panel, o en su ficha).</li><li><b>Los cierres</b> (feriados, vacaciones de la casa) cancelan todo ese día; los <b>días libres</b> de una asesora, solo sus turnos.</li></ol>
    <div class="grid g2" style="align-items:start">
      <div class="card form" id="houseWeek"><h2>1 · Horario de atención de la casa</h2>
        <p class="small muted">Marcá los días que abre. Para cortar al mediodía, sumá una segunda franja (por ejemplo 10 a 13 y 15 a 19).</p>
        ${weekHtml(S.hours, null, { offLabel: 'Cerrado' })}
        ${isAdmin() ? `<div class="actions"><button class="btn" id="hCopy" title="Copia el horario del lunes a los días que abre">Copiar el lunes a los demás días</button><button class="btn primary" id="hSave">Guardar horario</button></div>` : '<p class="small muted">Solo administración puede cambiar el horario de la casa.</p>'}
      </div>
      <div class="card form"><h2>2 · Asesoras</h2>
        <p class="small muted">Cuándo atiende cada una. Ellas lo cargan desde su panel (Mis días y horarios)${isAdmin() ? ' o lo editás desde su ficha' : ''}.</p>
        ${bl.pros.length ? `<div class="tablewrap"><table class="prosw"><tr><th>Asesora</th>${WEEK.map((d) => `<th>${capF(DAYS[d]).slice(0, 3)}</th>`).join('')}<th></th></tr>
          ${bl.pros.map((p) => `<tr><td><b>${esc(p.name)}</b><div class="small muted">${p.follows ? 'Igual que la casa' : 'Horario propio'}${p.timeoff ? ` · ${p.timeoff} día${p.timeoff === 1 ? '' : 's'} libre${p.timeoff === 1 ? '' : 's'}` : ''}</div></td>${WEEK.map((d) => `<td class="small ${p.week[d]?.length ? '' : 'muted'}">${p.week[d]?.length ? p.week[d].map((w) => `${hm(w.from)}–${hm(w.to)}`).join('<br>') : '—'}</td>`).join('')}<td class="r">${isAdmin() ? `<a class="btn sm" href="#asesora/${p.id}">Editar</a>` : ''}</td></tr>`).join('')}</table></div>` : '<p class="muted">Todavía no hay asesoras cargadas.</p>'}
      </div>
      <div class="card form" id="houseOff"><h2>3 · Cierres y bloqueos de la casa</h2>
        <p class="small muted">Feriados, vacaciones de la casa, un evento privado… En ese rango no se ofrecen turnos en la web.</p>
        ${offForm('hb')}
        <div class="row"><label class="fl"><span>Qué se cierra</span><select id="hbRes"><option value="all">Toda la casa</option>${S.resources.map((r) => `<option value="${r.key}">Solo ${esc(r.name)}</option>`).join('')}</select></label><label class="fl"><span>Motivo (solo lo ve el equipo)</span><input id="hbR" placeholder="Ej.: feriado"></label></div>
        <p class="err" id="hbErr"></p><div class="actions"><button class="btn primary" id="hbAdd">Cerrar esos días</button></div>
        ${bl.blocks.length ? `<table class="offs">${groupDays(bl.blocks).map((g) => `<tr><td>${esc(rangeTxt(g))}<div class="small muted">${g.from ? `de ${hm(g.from)} a ${hm(g.to || '24:00')}` : 'Todo el día'} · ${resName(g.resource)}${g.reason ? ` · ${esc(g.reason)}` : ''}</div></td><td class="r"><button class="btn sm" data-rmb="${g.ids.join(',')}">Quitar</button></td></tr>`).join('')}</table>` : '<p class="muted small">No hay cierres cargados.</p>'}
      </div>
      ${isAdmin() ? `<div class="card form"><h2>Salas</h2><p class="small muted">Cada servicio se hace en una sala. Si una sala atiende a dos personas a la vez (por ejemplo, dos manicuras), subí la capacidad.</p>
        <div id="resEd">${S.resources.map((r) => `<div class="row" data-res="${esc(r.key)}"><label class="fl"><span>Nombre</span><input value="${esc(r.name)}" data-rn></label><label class="fl"><span>A la vez</span><input type="number" min="1" max="20" value="${r.capacity}" data-rc></label></div>`).join('')}</div>
        <div class="actions"><button class="btn" id="resAdd">+ Sala</button><button class="btn primary" id="resSave">Guardar salas</button></div></div>` : ''}
    </div>`;
  const HW = $('#houseWeek');
  bindWeek(HW, null); bindOffForm(ROOT.querySelector('#houseOff') || $('#houseOff'), 'hb');
  if (!isAdmin()) HW.querySelectorAll('input, button').forEach((x) => (x.disabled = true));
  $('#hCopy')?.addEventListener('click', () => {
    const mon = readWeek(HW)[1];
    if (!mon.length) return toast('Primero cargá el horario del lunes', true);
    HW.querySelectorAll('.wk-row').forEach((row) => { if (row.dataset.day === '1' || !row.querySelector('[data-on]').checked) return; row.querySelectorAll('.wk-win').forEach((w) => w.remove()); row.querySelector('[data-addwin]').insertAdjacentHTML('beforebegin', mon.map(winHtml).join('')); });
    toast('Copiado: revisá y guardá');
  });
  $('#hSave')?.addEventListener('click', async () => { try { await api('/settings/hours', { method: 'PUT', body: readWeek(HW) }); toast('Horario de la casa guardado'); viewHours(); } catch (e) { toast(e.message, true); } });
  $('#hbAdd').onclick = async () => {
    const all = $('#hbAll').value === '1';
    $('#hbErr').textContent = '';
    try { await api('/blocks', { method: 'POST', body: { date: $('#hbD').value, to_date: $('#hbT').value, from: all ? '' : $('#hbF').value, to: all ? '' : $('#hbU').value, resource: $('#hbRes').value, reason: $('#hbR').value } }); toast('Listo, quedó cerrado'); viewHours(); } catch (e) { $('#hbErr').textContent = e.message; }
  };
  $$('[data-rmb]').forEach((b) => (b.onclick = async () => { await api('/blocks/' + b.dataset.rmb, { method: 'DELETE' }); toast('Quitado'); viewHours(); }));
  $('#resAdd')?.addEventListener('click', () => $('#resEd').insertAdjacentHTML('beforeend', '<div class="row" data-res=""><label class="fl"><span>Nombre</span><input data-rn></label><label class="fl"><span>A la vez</span><input type="number" min="1" value="1" data-rc></label></div>'));
  $('#resSave')?.addEventListener('click', async () => {
    const resources = $$('[data-res]').map((r) => ({ key: r.dataset.res, name: r.querySelector('[data-rn]').value, capacity: r.querySelector('[data-rc]').value }));
    try { await api('/settings/resources', { method: 'PUT', body: { resources } }); SERVICES = null; toast('Salas guardadas'); viewHours(); } catch (e) { toast(e.message, true); }
  });
}

// ── Gift cards ───────────────────────────────────────────
async function viewGifts() {
  const svcs = await services();
  $('#view').innerHTML = `<div class="page-head"><div><h1>Gift cards</h1></div><div class="actions"><button class="btn primary" id="gNew">Emitir gift card</button></div></div>
    <div id="gForm"></div><div id="period"></div>
    <div class="toolbar"><input id="gq" placeholder="Buscar por código o nombre"><select id="gs"><option value="">Todas</option>${Object.entries(GSTATUS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div><div id="glist"></div>`;
  const load = async () => {
    const p = period('giftcards', 'todo');
    const r = await api('/giftcards?' + new URLSearchParams({ q: $('#gq').value, status: $('#gs').value, from: p.from, to: p.to })), S = r.summary;
    $('#glist').innerHTML = r.giftcards.length ? `<div class="sumline"><span><b>${num(S.sold)}</b> vendida${S.sold === 1 ? '' : 's'}</span><span><b>${fmt(S.amount)}</b> en total</span><span><b>${fmt(S.balance)}</b> por usar</span></div><div class="card tablewrap"><table><tr><th>Código</th><th>Fecha</th><th>Compró</th><th>Para</th><th>Estado</th><th class="r">Valor</th><th class="r">Saldo</th><th>Vence</th></tr>
      ${r.giftcards.map((g) => `<tr class="click" data-href="giftcard/${g.id}"><td><code>${esc(g.code)}</code></td><td class="n">${at(g.paid_at || g.created_at).slice(0, 5)}</td><td>${esc(g.buyer_name)}<div class="small muted">${esc(g.buyer_email)}</div></td><td>${esc(g.to_name)}</td><td>${pill(g.status, GSTATUS)}</td><td class="r n">${esc(g.service_name || fmt(g.amount))}</td><td class="r n">${fmt(g.balance)}</td><td class="n">${g.expires_at ? new Date(g.expires_at).toLocaleDateString('es-AR') : '—'}</td></tr>`).join('')}</table></div>` : '<div class="empty card">No hay gift cards con ese filtro.</div>';
    $$('tr[data-href]').forEach((tr) => (tr.onclick = () => navTo(tr.dataset.href)));
  };
  let t; $('#gq').oninput = () => { clearTimeout(t); t = setTimeout(load, 250); };
  mountPeriod('giftcards', 'todo', { presets: LIST_PRESETS, open: true, keep: true }, load);
  $('#gs').onchange = load; load();
  $('#gNew').onclick = () => {
    $('#gForm').innerHTML = `<div class="card form" style="margin-bottom:14px"><h2>Emitir gift card (venta en la casa)</h2>
      <div class="row"><label class="fl"><span>Ritual</span><select id="nSvc"><option value="">Por monto</option>${svcs.filter((s) => s.price && s.mode === 'online' && s.category === 'rituales').map((s) => `<option value="${s.id}">${esc(s.name)} · ${fmt(s.price)}</option>`).join('')}</select></label><label class="fl"><span>Monto ($)</span><input id="nAmt" type="number" min="0"></label></div>
      <div class="row"><label class="fl"><span>Quién la compra</span><input id="nBuyer"></label><label class="fl"><span>Email (para mandársela)</span><input id="nEmail" type="email"></label><label class="fl"><span>Para quién</span><input id="nTo"></label></div>
      <label class="fl"><span>Dedicatoria</span><input id="nMsg" maxlength="240"></label>
      <p class="err" id="nErr"></p><div class="actions"><button class="btn primary" id="nSave">Emitir</button><button class="btn" id="nCancel">Cancelar</button></div></div>`;
    $('#nCancel').onclick = () => ($('#gForm').innerHTML = '');
    $('#nSave').onclick = async () => {
      try { const r = await api('/giftcards', { method: 'POST', body: { service_id: $('#nSvc').value || null, amount: $('#nAmt').value, buyer_name: $('#nBuyer').value, buyer_email: $('#nEmail').value, to_name: $('#nTo').value, message: $('#nMsg').value } }); toast(`Gift card ${r.gift.code} emitida`); navTo('giftcard/' + (await api('/giftcards?q=' + r.gift.code)).giftcards[0].id); } catch (e) { $('#nErr').textContent = e.message; }
    };
  };
}
async function viewGift(id) {
  const r = await api('/giftcards?q=');
  const g = r.giftcards.find((x) => x.id === Number(id));
  if (!g) throw new Error('No encontramos esa gift card.');
  $('#view').innerHTML = `<div class="page-head"><div><h1>Gift card ${esc(g.code)}</h1><div class="sub">${pill(g.status, GSTATUS)} · ${g.source === 'local' ? 'emitida en la casa' : 'comprada en la web'} el ${at(g.created_at)}</div></div><div class="actions"><a class="btn" href="#giftcards">Volver</a></div></div>
    <div class="grid g2">
      <div class="card form"><div class="gift-mini"><span class="small">GIFT CARD · ${esc(g.service_name || fmt(g.amount))}</span><span class="code">${esc(g.code)}</span><span>Saldo ${fmt(g.balance)}${g.expires_at ? ` · vence el ${new Date(g.expires_at).toLocaleDateString('es-AR')}` : ''}</span>${g.message ? `<i>“${esc(g.message)}”</i>` : ''}</div>
        <dl class="kv"><dt>Compró</dt><dd>${esc(g.buyer_name)} ${g.buyer_email ? `· ${esc(g.buyer_email)}` : ''}</dd><dt>Para</dt><dd>${esc(g.to_name || '—')} ${g.to_email ? `· ${esc(g.to_email)}` : ''}</dd>${g.payment_id ? `<dt>Pago</dt><dd>${esc(g.payment_id)}</dd>` : ''}</dl>
        ${g.status === 'active' ? `<h2>Usar en la casa</h2><div class="row"><label class="fl"><span>Monto a descontar ($)</span><input id="uAmt" type="number" min="1" max="${g.balance}" value="${g.balance}"></label><label class="fl"><span>Detalle</span><input id="uNote" placeholder="Ritual esencial 12/11"></label></div><div class="actions"><button class="btn primary" id="uSave">Descontar</button>${g.buyer_email ? '<button class="btn" id="uResend">Reenviar email</button>' : ''}</div>` : ''}
        <div class="row"><label class="fl"><span>Vencimiento</span><input type="date" id="uExp" value="${g.expires_at ? g.expires_at.slice(0, 10) : ''}"></label><label class="fl"><span>Estado</span><select id="uSt">${Object.entries(GSTATUS).map(([k, l]) => `<option value="${k}" ${k === g.status ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
        <div class="actions"><button class="btn" id="uUpd">Guardar cambios</button></div></div>
      <div class="card"><h2>Movimientos</h2><ul class="history">${g.history.map((h) => `<li><span>${at(h.at)}</span><span>${h.amount ? `${h.amount > 0 ? '+' : '−'} ${fmt(Math.abs(h.amount))} · ` : ''}${esc(h.note)}</span></li>`).join('')}</ul></div>
    </div>`;
  $('#uSave')?.addEventListener('click', async () => { try { await api(`/giftcards/${g.id}/redeem`, { method: 'POST', body: { amount: $('#uAmt').value, note: $('#uNote').value } }); toast('Descontado'); viewGift(g.id); } catch (e) { toast(e.message, true); } });
  $('#uResend')?.addEventListener('click', async () => { await api(`/giftcards/${g.id}/resend`, { method: 'POST', body: {} }); toast('Email reenviado'); });
  $('#uUpd').onclick = async () => { try { await api('/giftcards/' + g.id, { method: 'PATCH', body: { status: $('#uSt').value, expires_at: $('#uExp').value } }); toast('Guardado'); viewGift(g.id); } catch (e) { toast(e.message, true); } };
}

// ── Eventos ──────────────────────────────────────────────
async function viewEvents(editId = null) {
  const r = await api('/events?' + periodQs(period('eventos', 'todo')));
  const ed = editId === 'new' ? { title: '', date: todayKey(), from: '', to: '', price: '', description: '', active: true } : r.events.find((e) => e.id === editId);
  $('#view').innerHTML = `<div class="page-head"><div><h1>Eventos y talleres</h1><div class="sub">Los próximos se muestran en la web, en la sección Cafetería &amp; eventos. Se reservan por WhatsApp.</div></div><div class="actions"><button class="btn primary" id="evNew">Nuevo evento</button></div></div>
    ${ed ? `<div class="card form" style="margin-bottom:14px"><h2>${ed.id ? 'Editar' : 'Nuevo'} evento</h2>
      <label class="fl"><span>Título</span><input id="vT" value="${esc(ed.title)}" placeholder="Taller de skincare"></label>
      <div class="row"><label class="fl"><span>Fecha</span><input type="date" id="vD" value="${ed.date}"></label><label class="fl"><span>Desde</span><input type="time" id="vF" value="${ed.from}"></label><label class="fl"><span>Hasta</span><input type="time" id="vU" value="${ed.to}"></label><label class="fl"><span>Valor ($)</span><input type="number" id="vP" value="${ed.price ?? ''}"></label></div>
      <label class="fl"><span>Descripción</span><textarea id="vDs" rows="3">${esc(ed.description)}</textarea></label>
      <label class="check"><input type="checkbox" id="vA" ${ed.active ? 'checked' : ''}> Publicado</label><p class="err" id="vErr"></p>
      <div class="actions"><button class="btn primary" id="vSave">Guardar</button><button class="btn" id="vCancel">Cancelar</button>${ed.id ? '<button class="btn danger" id="vDel">Borrar</button>' : ''}</div></div>` : ''}
    <div id="period"></div>
    ${r.events.length ? `<div class="card tablewrap"><table><tr><th>Fecha</th><th>Evento</th><th>Horario</th><th class="r">Valor</th><th></th></tr>${r.events.map((e) => `<tr class="click" data-ev="${e.id}"><td class="n">${e.date.split('-').reverse().join('/')}</td><td>${esc(e.title)}</td><td>${e.from ? `${e.from}${e.to ? ` a ${e.to}` : ''}` : ''}</td><td class="r n">${e.price ? fmt(e.price) : ''}</td><td>${e.active ? '' : '<span class="pill">Oculto</span>'}</td></tr>`).join('')}</table></div>` : '<div class="empty card">Todavía no cargaste eventos. Por ejemplo: talleres de tarot, skincare, cerámica o meriendas.</div>'}`;
  mountPeriod('eventos', 'todo', { presets: ['todo', 'proximos', 'anteriores', 'mes', 'mesant'], open: true }, viewEvents);
  $('#evNew').onclick = () => viewEvents('new');
  $$('[data-ev]').forEach((tr) => (tr.onclick = () => viewEvents(Number(tr.dataset.ev))));
  if (!ed) return;
  $('#vCancel').onclick = () => viewEvents();
  $('#vSave').onclick = async () => {
    const body = { title: $('#vT').value, date: $('#vD').value, from: $('#vF').value, to: $('#vU').value, price: $('#vP').value, description: $('#vDs').value, active: $('#vA').checked };
    try { await (ed.id ? api('/events/' + ed.id, { method: 'PATCH', body }) : api('/events', { method: 'POST', body })); toast('Evento guardado'); viewEvents(); } catch (e) { $('#vErr').textContent = e.message; }
  };
  $('#vDel')?.addEventListener('click', (e) => confirmInline(e.target, '¿Borrar el evento?', async () => { await api('/events/' + ed.id, { method: 'DELETE' }); viewEvents(); }, 'Borrar'));
}

// ── Emails ───────────────────────────────────────────────
let mailTab = 'plantillas', mailSel = 'booking_confirmed', mailTo = '';
async function viewEmails() {
  const [T, L] = await Promise.all([api('/emails/templates'), api('/emails?' + periodQs(period('emails', 'todo')))]);
  const E = T.settings;
  const cur = T.templates.find((t) => t.key === mailSel) || T.templates[0];
  mailSel = cur.key;
  const tabs = `<div class="tabs"><button class="${mailTab === 'plantillas' ? 'on' : ''}" data-mt="plantillas">Plantillas<span class="c">${T.templates.length}</span></button><button class="${mailTab === 'enviados' ? 'on' : ''}" data-mt="enviados">Enviados<span class="c">${L.emails.length}</span></button><button class="${mailTab === 'ajustes' ? 'on' : ''}" data-mt="ajustes">Ajustes</button></div>`;
  const smtpNote = T.smtp === 'demo' ? '<div class="notice">Vista previa: las pruebas no salen a ningún correo, quedan en <b>Enviados</b> para que las veas. En la web publicada con SMTP_URL llegan de verdad.</div>'
    : T.smtp ? '' : '<div class="notice">Todavía no hay un servidor de correo configurado (SMTP_URL en el .env): los emails y las pruebas quedan registrados en <b>Enviados</b> pero no salen.</div>';
  let body = '';
  if (mailTab === 'plantillas') {
    body = `${smtpNote}
    <div class="card form" style="margin-bottom:14px"><h2>Mandarme una prueba</h2>
      <div class="row"><label class="fl"><span>Tu email</span><input id="tTo" type="email" value="${esc(mailTo || ME.email)}" placeholder="vos@ejemplo.com"></label>
      <div class="fl"><span>&nbsp;</span><div class="actions"><button class="btn primary" id="tOne">Probar “${esc(cur.label)}”</button><button class="btn" id="tAll">Mandarme los ${T.templates.length}</button></div></div></div>
      <p class="small muted">Las pruebas usan datos de ejemplo y llegan con “[Prueba]” en el asunto.</p><p class="small" id="tRes"></p></div>
    <div class="grid g2" style="grid-template-columns:minmax(260px,.8fr) 1.4fr;align-items:start">
      <div class="card">${Object.entries(T.groups).map(([g, gl]) => `<h2 style="margin-top:6px">${esc(gl)}</h2><div class="mail-list">${T.templates.filter((t) => t.group === g).map((t) => `
        <div class="mail-row" style="${t.key === cur.key ? 'background:var(--bg);margin:0 -10px;padding:12px 10px;border-radius:8px' : ''}">
          <label class="switch" title="${t.enabled ? 'Se envía' : 'Apagado'}"><input type="checkbox" data-en="${t.key}" ${t.enabled ? 'checked' : ''} ${isAdmin() ? '' : 'disabled'} aria-label="Enviar ${esc(t.label)}"><span></span></label>
          <button data-sel="${t.key}" style="text-align:left"><span class="ml-t">${esc(t.label)}${Object.keys(t.custom).length ? ' <span class="pill">editado</span>' : ''}</span><span class="ml-s">Para: ${esc(t.to)}</span></button><span></span></div>`).join('')}</div>`).join('')}</div>
      <div class="card form">
        <div><h2 style="margin-bottom:4px">${esc(cur.label)}</h2><p class="small muted" style="margin:0">Para: <b>${esc(cur.to)}</b>${cur.group === 'casa' ? ` (${esc(T.staffTo || 'cargá el email del equipo en Ajustes')})` : ''} · ${esc(cur.when)}</p></div>
        ${isAdmin() ? `<label class="fl"><span>Asunto</span><input id="eSub" value="${esc(cur.custom.subject || '')}" placeholder="${esc(cur.defaults.subject)}"></label>
        <label class="fl"><span>Título</span><input id="eTit" value="${esc(cur.custom.title || '')}" placeholder="${esc(cur.defaults.title)}"></label>
        <label class="fl"><span>Texto de apertura (vacío = el texto original)</span><textarea id="eIntro" rows="4" placeholder="Hola {nombre}, …">${esc(cur.custom.intro || '')}</textarea>
          <span class="help">Podés usar ${Object.entries(T.vars).map(([k, v]) => `<code title="${esc(v)}">${esc(k)}</code>`).join(' ')}. Los datos del turno, la gift card y los botones se agregan solos.</span></label>
        <div class="actions"><button class="btn primary" id="eSave">Guardar este email</button>${Object.keys(cur.custom).length ? '<button class="btn" id="eReset">Volver al texto original</button>' : ''}</div>` : ''}
        <div class="small muted">Vista previa con datos de ejemplo · <b id="pvSub">${esc(cur.subject)}</b></div>
        <iframe class="mail-frame" id="pv" sandbox="" title="Vista previa del email" style="width:100%;height:720px;border:1px solid var(--line);border-radius:8px;background:#f4efe6"></iframe>
      </div></div>`;
  } else if (mailTab === 'enviados') {
    body = `${smtpNote}<div id="period"></div><div class="grid g2"><div class="card"><div class="mail-list">${L.emails.length ? L.emails.map((m) => `<button class="mail-row" data-mail="${m.id}" style="grid-template-columns:1fr auto;text-align:left"><span><span class="ml-t">${esc(m.subject)}</span><span class="ml-s">${esc(L.templates[m.template]?.label || m.template)} · ${esc(m.to)} · ${at(m.at)}</span></span><span class="pill ${m.status === 'enviado' ? 's-confirmed' : m.status === 'error' ? 's-attention' : ''}">${esc(m.status)}</span></button>`).join('') : '<p class="muted">No hay emails enviados en estas fechas.</p>'}</div></div><div class="card" id="mailView"><p class="muted">Elegí un email para verlo.</p></div></div>`;
  } else {
    body = `<div class="card form" style="max-width:720px"><h2>Cuándo y a quién</h2>
      <label class="fl"><span>Emails del equipo (avisos de turnos, cancelaciones, gift cards y agenda diaria)</span><input id="sStaff" value="${esc(T.staffTo)}" placeholder="turnos@casasamadhi.com.ar, otra@…"><span class="help">Separalos con coma.</span></label>
      <label class="fl"><span>Link para dejar una reseña (va en “Gracias por venir”)</span><input id="sRev" type="url" value="${esc(E.reviewUrl)}" placeholder="https://g.page/r/…/review"><span class="help">En tu ficha de Google: Pedir reseñas → copiar el link.</span></label>
      <div class="row"><label class="fl"><span>“Falta pagar la seña” a los (minutos)</span><input id="sPend" type="number" min="5" max="120" value="${E.pendingMinutes}"></label>
        <label class="fl"><span>“Gracias por venir” a las (horas después)</span><input id="sThx" type="number" min="1" max="96" value="${E.thanksHours}"></label></div>
      <div class="row"><label class="fl"><span>Aviso de gift card por vencer (días antes)</span><input id="sExp" type="number" min="1" max="120" value="${E.giftExpiringDays}"></label>
        <label class="fl"><span>Hora de la “Agenda de mañana”</span><input id="sDaily" type="number" min="0" max="23" value="${E.dailyHour}"><span class="help">Hora de La Plata, de 0 a 23.</span></label></div>
      <p class="small muted">El recordatorio del turno se configura en Configuración → Reservas.</p>
      ${isAdmin() ? '<div class="actions"><button class="btn primary" id="sSave">Guardar ajustes</button></div>' : ''}</div>`;
  }
  $('#view').innerHTML = `<div class="page-head"><div><h1>Emails</h1><div class="sub">Los ${T.templates.length} emails que la web manda sola. Podés verlos, cambiarles el texto, apagarlos y mandarte una prueba.</div></div></div>${tabs}${body}`;
  $$('[data-mt]').forEach((b) => (b.onclick = () => { mailTab = b.dataset.mt; viewEmails(); }));
  if (mailTab === 'plantillas') {
    $('#pv').srcdoc = cur.html;
    $$('[data-sel]').forEach((b) => (b.onclick = () => { mailSel = b.dataset.sel; viewEmails(); }));
    $$('[data-en]').forEach((c) => (c.onchange = async () => { try { await api('/settings/emails', { method: 'PUT', body: { enabled: { [c.dataset.en]: c.checked } } }); toast(c.checked ? 'Se va a enviar' : 'Apagado: no se envía'); } catch (e) { toast(e.message, true); c.checked = !c.checked; } }));
    let pt;
    const preview = () => { clearTimeout(pt); pt = setTimeout(async () => { const r = await api('/emails/preview', { method: 'POST', body: { template: cur.key, subject: $('#eSub').value, title: $('#eTit').value, intro: $('#eIntro').value } }); $('#pv').srcdoc = r.html; $('#pvSub').textContent = r.subject; }, 300); };
    for (const id of ['#eSub', '#eTit', '#eIntro']) $(id)?.addEventListener('input', preview);
    $('#eSave')?.addEventListener('click', async () => { try { await api('/settings/emails', { method: 'PUT', body: { custom: { [cur.key]: { subject: $('#eSub').value, title: $('#eTit').value, intro: $('#eIntro').value } } } }); toast('Email guardado'); viewEmails(); } catch (e) { toast(e.message, true); } });
    $('#eReset')?.addEventListener('click', async () => { await api('/settings/emails', { method: 'PUT', body: { custom: { [cur.key]: {} } } }); toast('Volvió al texto original'); viewEmails(); });
    const test = async (template) => {
      mailTo = $('#tTo').value.trim();
      $('#tRes').textContent = 'Mandando…';
      try {
        const r = await api('/emails/test', { method: 'POST', body: { template, to: mailTo } });
        const ok = r.status.filter((s) => s === 'enviado').length;
        $('#tRes').textContent = T.smtp === 'demo' ? `Listo: ${r.sent} prueba${r.sent > 1 ? 's' : ''} en Enviados.` : ok === r.sent ? `Listo: ${r.sent} email${r.sent > 1 ? 's' : ''} enviado${r.sent > 1 ? 's' : ''} a ${mailTo}. Revisá también Spam.` : `Se registraron ${r.sent}, pero no salieron (${[...new Set(r.status)].join(', ')}). Revisá SMTP_URL.`;
      } catch (e) { $('#tRes').textContent = e.message; }
    };
    $('#tOne').onclick = () => test(cur.key);
    $('#tAll').onclick = () => test('all');
  } else if (mailTab === 'enviados') {
    mountPeriod('emails', 'todo', { presets: LIST_PRESETS, open: true }, viewEmails);
    $$('[data-mail]').forEach((b) => (b.onclick = async () => { const { email: m } = await api('/emails/' + b.dataset.mail); $('#mailView').innerHTML = `<h2>${esc(m.subject)}</h2><p class="small muted">Para ${esc(m.to)} · ${at(m.at)} · ${esc(m.status)}${m.error ? ` · ${esc(m.error)}` : ''}</p><iframe class="mail-frame" sandbox="" title="Vista del email" style="width:100%;height:720px;border:1px solid var(--line);border-radius:8px"></iframe>`; $('#mailView iframe').srcdoc = m.html; }));
  } else {
    $('#sSave')?.addEventListener('click', async () => {
      try { await api('/settings/emails', { method: 'PUT', body: { staffEmails: $('#sStaff').value, reviewUrl: $('#sRev').value, pendingMinutes: $('#sPend').value, thanksHours: $('#sThx').value, giftExpiringDays: $('#sExp').value, dailyHour: $('#sDaily').value } }); toast('Ajustes guardados'); } catch (e) { toast(e.message, true); }
    });
  }
}
async function viewWithdrawals() {
  const r = await api('/withdrawals?' + periodQs(period('arrepentimientos', 'todo')));
  $('#view').innerHTML = `<div class="page-head"><div><h1>Arrepentimientos</h1><div class="sub">Pedidos hechos con el Botón de arrepentimiento. Respondé dentro de las 48 horas hábiles.</div></div></div><div id="period"></div>
    ${r.withdrawals.length ? `<div class="card tablewrap"><table><tr><th>Código</th><th>Fecha</th><th>Nombre</th><th>Turno / gift card</th><th>Motivo</th><th>Estado</th></tr>${r.withdrawals.map((w) => `<tr><td><code>${esc(w.code)}</code></td><td class="n">${at(w.created_at)}</td><td>${esc(w.name)}<div class="small muted">${esc(w.email)}</div></td><td>${esc(w.ref)}</td><td>${esc(w.reason)}</td><td><select data-w="${w.id}">${['nuevo', 'en curso', 'resuelto'].map((s) => `<option ${s === w.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td></tr>`).join('')}</table></div>` : '<div class="empty card">No hay pedidos en estas fechas.</div>'}`;
  mountPeriod('arrepentimientos', 'todo', { presets: LIST_PRESETS, open: true }, viewWithdrawals);
  $$('[data-w]').forEach((s) => (s.onchange = async () => { await api('/withdrawals/' + s.dataset.w, { method: 'PATCH', body: { status: s.value } }); toast('Actualizado'); }));
}

// ── Configuración ────────────────────────────────────────
async function viewSettings() {
  const [{ settings: S }, NF, GG, PR] = await Promise.all([api('/settings'), api('/nifty').catch(() => null), api('/google').catch(() => null), api('/pros').catch(() => ({ pros: [] }))]);
  const mpPros = PR.pros.filter((x) => x.has_mp && x.active);
  const s = S.site, b = S.booking, g = S.giftcards, p = S.pay || {};
  const inp = (k, label, v, extra = '') => `<label class="fl"><span>${label}</span><input data-k="${k}" value="${esc(v)}" ${extra}></label>`;
  $('#view').innerHTML = `<div class="page-head"><div><h1>Configuración</h1></div><div class="actions"><button class="btn primary" id="setSave">Guardar cambios</button></div></div>
    <div class="grid g2">
      <div class="card form"><h2>La casa</h2>${inp('site.name', 'Nombre', s.name)}${inp('site.tagline', 'Frase', s.tagline)}${inp('site.announcement', 'Barra de anuncios', s.announcement)}
        <div class="row">${inp('site.address', 'Dirección', s.address)}${inp('site.city', 'Ciudad', s.city)}</div>
        <div class="row">${inp('site.whatsapp', 'WhatsApp de la casa', s.whatsapp)}</div>
        <div class="row">${inp('site.headspaConsultas', 'WhatsApp · Consultas Head Spa', s.headspaConsultas || '')}${inp('site.maniConsultas', 'WhatsApp · Consultas Manicuría', s.maniConsultas || '')}</div>
        <div class="row">${inp('site.instagram', 'Instagram', s.instagram)}${inp('site.email', 'Email de contacto', s.email, 'type="email"')}</div></div>
      <div class="card form"><h2>Reservas</h2>
        <div class="row">${inp('booking.minNoticeHours', 'Anticipación mínima (horas)', b.minNoticeHours, 'type="number" min="0"')}${inp('booking.maxDaysAhead', 'Hasta cuántos días adelante', b.maxDaysAhead, 'type="number" min="1"')}</div>
        <div class="row">${inp('booking.slotStep', 'Turnos cada (minutos)', b.slotStep, 'type="number" min="5" step="5"')}${inp('booking.holdMinutes', 'Minutos para pagar la seña', b.holdMinutes, 'type="number" min="10"')}${inp('booking.cancelHours', 'Cancelar online hasta (horas antes)', b.cancelHours, 'type="number" min="0"')}</div>
        <div class="row">${inp('booking.reminderHours', 'Recordatorio (horas antes)', b.reminderHours, 'type="number" min="0"')}</div>
        <div class="row">${inp('booking.staffEmails', 'Avisos al equipo a (turno nuevo, transferencias, cancelaciones; emails separados por coma)', b.staffEmails)}</div>
        <p class="small muted">Con seña en 0% los turnos online se confirman sin pagar nada. El tiempo libre entre turnos se carga en cada servicio (Servicios → el servicio).</p></div>
      ${NF ? `<div class="card form" id="nfCard"><h2>Integración con Nifty</h2>
        <p class="small muted">Cada turno (reservado, confirmado, realizado o cancelado) se manda al embudo de Casa Samadhi en Nifty, con el canal del que vino (Meta, Google u Otro). No se mandan datos de las clientas. La dirección y la clave se generan en Nifty: ficha del cliente → Embudo → Turnos → Conectar sistema de reservas.</p>
        <label class="check"><input type="checkbox" id="nfOn" ${NF.enabled ? 'checked' : ''}> Mandar los turnos a Nifty</label>
        <label class="fl"><span>Dirección</span><input id="nfUrl" value="${esc(NF.url || '')}" placeholder="https://nifty-agency.com/webhooks/turnos/47"></label>
        <label class="fl"><span>Clave</span><input id="nfKey" type="password" autocomplete="off" placeholder="${NF.has_secret ? 'Guardada (escribí una nueva para cambiarla)' : 'nft_…'}"></label>
        <p class="small">${NF.enabled ? `Enviados: <b>${NF.sent}</b> turnos${NF.last_ok ? ` · último envío ${at(NF.last_ok)}` : ''}${NF.pending ? ` · <b>${NF.pending}</b> por enviar (se mandan cada minuto)` : ' · todo al día'}` : 'Apagada.'}</p>
        ${NF.last_error ? `<p class="err">Último error: ${esc(NF.last_error)}</p>` : ''}<p class="err" id="nfErr"></p>
        <div class="actions"><button class="btn" id="nfTest">Probar conexión</button><button class="btn primary" id="nfSave">Guardar integración</button></div></div>` : ''}
      <div class="card form" id="trCard"><h2>Google Analytics y Tag Manager</h2>
        <p class="small muted">Pegá el ID (o el código entero que te da Google: se queda con el ID). La web los carga en todas las páginas: inicio, turnero y páginas de gracias. Los eventos de la reserva también llegan (ver servicio, elegir horario, quiso reservar, no pudo reservar, iniciar reserva, turno reservado, comprobante enviado, WhatsApp).</p>
        <div class="row">${inp('tracking.ga4', 'Google Analytics 4 · ID de medición', S.tracking?.ga4 || '', 'placeholder="G-XXXXXXXXXX"')}${inp('tracking.gtm', 'Google Tag Manager · ID del contenedor', S.tracking?.gtm || '', 'placeholder="GTM-XXXXXXX"')}</div>
        <p class="small muted">Si Analytics ya está configurado dentro de Tag Manager, cargá solo el de Tag Manager para no contar las visitas dos veces. Se guarda con "Guardar cambios".</p></div>
      ${GG ? `<div class="card form" id="ggCard"><h2>Reseñas de Google</h2>
        <p class="small muted">Muestra en la web las reseñas de la ficha de Casa Samadhi en Google (las 5 que da Google), con la nota y un botón para dejar una reseña. Se actualizan solas cada 12 horas. Hace falta una clave de Google Cloud con <b>Places API (New)</b> activada.</p>
        <label class="check"><input type="checkbox" id="ggOn" ${GG.enabled ? 'checked' : ''}> Mostrar las reseñas en la web</label>
        <label class="fl"><span>Clave de Google (API key)</span><input id="ggKey" type="password" autocomplete="off" placeholder="${GG.has_key ? 'Guardada (escribí una nueva para cambiarla)' : GG.env_key ? 'Cargada en el servidor' : 'AIza…'}"></label>
        <div class="row"><label class="fl"><span>Buscar la ficha en Google</span><input id="ggQ" value="Casa Samadhi La Plata"></label></div>
        <div class="actions" style="justify-content:flex-start"><button class="btn" id="ggFind">Buscar</button></div>
        <div id="ggRes"></div>
        <label class="fl"><span>Ficha elegida${GG.place_name ? ` · <b>${esc(GG.place_name)}</b>` : ''}</span><input id="ggId" value="${esc(GG.place_id || '')}" placeholder="Place ID (se completa al elegir la ficha)"></label>
        <p class="small">${GG.count ? `En Google: <b>${String(GG.rating.toFixed(1)).replace('.', ',')} ★</b> con ${GG.count} reseñas · en la web se ven ${GG.shown}${GG.fetched_at ? ` · actualizado ${at(GG.fetched_at)}` : ''}${GG.url ? ` · <a href="${esc(GG.url)}" target="_blank" rel="noopener">ver la ficha</a>` : ''}` : GG.place_id ? 'Todavía no se leyeron las reseñas de esta ficha.' : 'Todavía no se eligió la ficha.'}</p>
        ${GG.last_error ? `<p class="err">Último error: ${esc(GG.last_error)}</p>` : ''}<p class="err" id="ggErr"></p>
        <div class="actions"><button class="btn" id="ggRefresh">Actualizar ahora</button><button class="btn primary" id="ggSave">Guardar reseñas</button></div></div>` : ''}
      <div class="card form"><h2>Medios de pago de la seña</h2>
        <label class="check"><input type="checkbox" data-k="pay.mpEnabled" ${p.mpEnabled !== false ? 'checked' : ''}> Mercado Pago (se confirma solo al acreditarse)</label>
        <p class="small muted">La seña se cobra con el Mercado Pago de la asesora que atiende el turno: se carga en Asesoras de belleza → la ficha → Cobro de señas. ${mpPros.length ? `Lo tienen: ${mpPros.map((x) => esc(x.name)).join(', ')}.` : '<b>Todavía ninguna asesora lo tiene cargado.</b>'}</p>
        <label class="check"><input type="checkbox" data-k="pay.transferEnabled" ${p.transferEnabled ? 'checked' : ''}> Transferencia bancaria (la confirmás vos desde el turno o el Resumen)</label>
        <div class="row">${inp('pay.alias', 'Alias', p.alias)}${inp('pay.cbu', 'CBU / CVU (22 números)', p.cbu, 'inputmode="numeric"')}</div>
        <div class="row">${inp('pay.holder', 'Titular de la cuenta', p.holder)}${inp('pay.bank', 'Banco o billetera', p.bank)}${inp('pay.cuit', 'CUIT', p.cuit)}</div>
        <div class="row">${inp('pay.transferDiscount', 'Descuento por transferencia (%, 0 = sin descuento)', p.transferDiscount ?? 0, 'type="number" min="0" max="90"')}${inp('pay.transferHoldHours', 'Horas que se guarda el turno esperando la transferencia', p.transferHoldHours, 'type="number" min="1" max="72"')}</div>
        <p class="small muted">Esta es la cuenta de la casa. Si la asesora que atiende tiene su propia cuenta cargada en su ficha, la clienta ve la de ella. La clienta ve estos datos al reservar y en el email.</p></div>
      <div class="card form"><h2>Gift cards</h2><label class="check"><input type="checkbox" data-k="giftcards.enabled" ${g.enabled ? 'checked' : ''}> Vender gift cards en la web</label>
        <label class="fl"><span>Las cobra (Mercado Pago de)</span><select data-k="giftcards.payee_id"><option value="">Nadie: no se venden online</option>${mpPros.map((x) => `<option value="${x.id}" ${g.payee_id === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><span class="help">Solo aparecen las asesoras con Mercado Pago cargado. Sin nadie elegido, en la web no se venden (se pueden emitir en la casa y usar al reservar).</span></label>
        ${inp('giftcards.amounts', 'Montos sugeridos (separados por coma)', g.amounts.join(', '))}<div class="row">${inp('giftcards.min', 'Monto mínimo', g.min, 'type="number" min="0"')}${inp('giftcards.validityDays', 'Validez (días)', g.validityDays, 'type="number" min="7"')}</div></div>
    </div>`;
  $('#nfSave')?.addEventListener('click', async () => {
    $('#nfErr').textContent = '';
    try { await api('/nifty', { method: 'PUT', body: { enabled: $('#nfOn').checked, url: $('#nfUrl').value, ...($('#nfKey').value ? { secret: $('#nfKey').value } : {}) } }); toast('Integración guardada'); viewSettings(); } catch (e) { $('#nfErr').textContent = e.message; }
  });
  let ggName = GG?.place_name || '';
  $('#ggFind')?.addEventListener('click', async (e) => {
    e.target.disabled = true; $('#ggErr').textContent = ''; $('#ggRes').innerHTML = '';
    try {
      const r = await api('/google/search', { method: 'POST', body: { q: $('#ggQ').value, ...($('#ggKey').value ? { key: $('#ggKey').value } : {}) } });
      $('#ggRes').innerHTML = r.places.length ? `<table>${r.places.map((p) => `<tr><td><b>${esc(p.name)}</b><div class="small muted">${esc(p.address)}${p.count ? ` · ${String(p.rating.toFixed(1)).replace('.', ',')} ★ (${p.count})` : ' · sin reseñas'}</div></td><td class="r"><button class="btn sm" data-ggpick="${esc(p.id)}" data-ggname="${esc(p.name)}">Elegir</button></td></tr>`).join('')}</table>`
        : '<p class="small muted">Google no encontró ningún lugar con ese nombre. Probá con el nombre exacto de la ficha o con la dirección.</p>';
      $$('[data-ggpick]').forEach((b) => (b.onclick = () => { $('#ggId').value = b.dataset.ggpick; ggName = b.dataset.ggname; $('#ggRes').innerHTML = `<p class="small">Elegida: <b>${esc(ggName)}</b>. Tocá Guardar reseñas.</p>`; }));
    } catch (err) { $('#ggErr').textContent = err.message; }
    e.target.disabled = false;
  });
  $('#ggSave')?.addEventListener('click', async (e) => {
    e.target.disabled = true; $('#ggErr').textContent = '';
    try { await api('/google', { method: 'PUT', body: { enabled: $('#ggOn').checked, place_id: $('#ggId').value, place_name: ggName, ...($('#ggKey').value ? { key: $('#ggKey').value } : {}) } }); toast('Reseñas guardadas'); viewSettings(); }
    catch (err) { $('#ggErr').textContent = err.message; e.target.disabled = false; }
  });
  $('#ggRefresh')?.addEventListener('click', async (e) => {
    e.target.disabled = true; $('#ggErr').textContent = '';
    try { await api('/google/refresh', { method: 'POST', body: {} }); toast('Reseñas actualizadas'); viewSettings(); } catch (err) { $('#ggErr').textContent = err.message; e.target.disabled = false; }
  });
  $('#nfTest')?.addEventListener('click', async (e) => {
    e.target.disabled = true; $('#nfErr').textContent = '';
    try { await api('/nifty/test', { method: 'POST', body: {} }); toast('Nifty respondió bien'); } catch (err) { $('#nfErr').textContent = err.message; }
    e.target.disabled = false;
  });
  $('#setSave').onclick = async () => {
    const groups = { site: {}, booking: {}, pay: {}, giftcards: {}, tracking: {} };
    for (const el of $$('[data-k]')) { const [grp, k] = el.dataset.k.split('.'); groups[grp][k] = el.type === 'checkbox' ? el.checked : el.value; }
    groups.giftcards.amounts = String(groups.giftcards.amounts).split(/[,;\s]+/).map((x) => Number(x.replace(/\D/g, ''))).filter(Boolean);
    try { for (const [k, v] of Object.entries(groups)) await api('/settings/' + k, { method: 'PUT', body: v }); toast('Configuración guardada'); } catch (e) { toast(e.message, true); }
  };
}
async function viewUsers() {
  const r = await api('/users');
  $('#view').innerHTML = `<div class="page-head"><div><h1>Usuarios</h1><div class="sub">Quién entra al panel. <b>Web master</b> y <b>Administración</b> ven todo; <b>Recepción</b> ve turnos, agenda, clientas, servicios, horarios, gift cards y eventos; cada <b>Asesora de belleza</b> ve solo sus turnos, sus clientas y sus comisiones. Podés crear todos los usuarios que necesites de cada rol.</div></div></div>
    <div class="grid g2"><div class="card"><table>${r.users.map((u) => `<tr><td>${esc(u.name || '—')}<div class="small muted">${esc(u.email)}${u.has_password === false ? ' · sin contraseña todavía' : ''}</div></td><td>${esc(u.role_label)}</td><td class="r">${u.id === ME.id && u.role !== 'admin' ? '<span class="muted small">Vos</span>' : u.id === ME.id ? `<span class="muted small">Vos</span> <button class="btn sm" data-mkpro="${u.id}">Sumarme como asesora</button>` : u.role === 'pro' ? `<a class="small" href="#asesora/${u.id}">Ver en Asesoras</a>` : `${u.role === 'admin' ? `<button class="btn sm" data-mkpro="${u.id}">Sumarla como asesora</button> ` : ''}<button class="btn sm danger" data-rmu="${u.id}">Eliminar</button>`}</td></tr>`).join('')}</table></div>
      <div class="card form"><h2>Nuevo usuario</h2><label class="fl"><span>Nombre</span><input id="uN"></label><label class="fl"><span>Email</span><input id="uE" type="email"></label><label class="fl"><span>Contraseña (10+ caracteres)</span><input id="uP" type="password" autocomplete="new-password"></label>
        <label class="fl"><span>Rol</span><select id="uR">${Object.entries(r.roles).map(([k, l]) => `<option value="${k}" ${k === 'staff' ? 'selected' : ''}>${l}</option>`).join('')}</select><span class="help">Si es Asesora de belleza, después asignale sus servicios en Asesoras de belleza.</span></label><p class="err" id="uErr"></p><div class="actions"><button class="btn primary" id="uAdd">Crear usuario</button></div></div></div>`;
  $('#uAdd').onclick = async () => { try { const x = await api('/users', { method: 'POST', body: { name: $('#uN').value, email: $('#uE').value, password: $('#uP').value, role: $('#uR').value } }); toast('Usuario creado'); if (x.user.role === 'pro') navTo('asesora/' + x.user.id); else viewUsers(); } catch (e) { $('#uErr').textContent = e.message; } };
  $$('[data-mkpro]').forEach((b) => (b.onclick = (e) => confirmInline(e.target, 'Va a quedar como asesora y administradora, con el mismo usuario y contraseña. Después elegís sus servicios y su comisión en su ficha.', async () => {
    try { const r = await api('/users/' + b.dataset.mkpro + '/make-pro', { method: 'POST', body: {} }); toast('Ahora también es asesora'); if (r.user.id === ME.id) ME = r.user; navTo('asesora/' + r.user.id); } catch (err) { toast(err.message, true); }
  }, 'Sí, sumarla')));
  $$('[data-rmu]').forEach((b) => (b.onclick = (e) => confirmInline(e.target, '¿Eliminar este usuario? Ya no va a poder entrar al panel.', async () => { try { await api('/users/' + b.dataset.rmu, { method: 'DELETE' }); toast('Usuario eliminado'); viewUsers(); } catch (err) { toast(err.message, true); } }, 'Sí, eliminar')));
}

// ── Asesoras (administración) ───────────────────────
const payText = (p) => (p.type === 'basico_comision' ? `Básico ${fmt(p.base)} + ${p.percent}% de comisión` : `${p.percent}% de comisión`);
async function viewPros(editId = null) {
  const r = await api('/pros?' + periodQs(period('asesoras', 'mes')));
  const act = r.pros.filter((p) => p.active), off = r.pros.filter((p) => !p.active);
  const tot = act.reduce((a, p) => ({ total: a.total + p.month.total, projected: a.projected + p.month.projected, sales: a.sales + p.month.sales }), { total: 0, projected: 0, sales: 0 });
  $('#view').innerHTML = `<div class="page-head"><div><h1>Asesoras</h1><div class="sub">Quién hace cada servicio, sus datos, cómo se le paga y cuánto lleva cobrado. Cada una entra con su usuario y ve solo sus turnos y sus comisiones.</div></div>
      <div class="actions"><button class="btn primary" id="pNew">Nueva asesora</button></div></div>
    <div id="period"></div>
    <div id="pEd"></div>
    <div class="grid g4" style="margin-bottom:14px">
      <div class="card kpi accent"><div class="l">Asesoras activas</div><div class="v">${act.length}</div></div>
      <div class="card kpi"><div class="l">Servicios realizados en el período</div><div class="v">${fmt(tot.sales)}</div></div>
      <div class="card kpi"><div class="l">A pagar por lo realizado</div><div class="v">${fmt(tot.total)}</div><div class="l">básicos + comisiones</div></div>
      <div class="card kpi"><div class="l">Proyectado del período</div><div class="v">${fmt(tot.projected)}</div><div class="l">con los turnos que faltan</div></div>
    </div>
    ${r.pros.length ? `<div class="card tablewrap"><table><tr><th>Asesora</th><th>Servicios</th><th>Forma de pago</th><th class="r">Realizados</th><th class="r">Comisión ganada</th><th class="r">A cobrar</th><th class="r">Por venir</th></tr>
      ${[...act, ...off].map((p) => `<tr class="click" data-href="asesora/${p.id}"><td><b>${esc(p.name)}</b>${p.active ? '' : ' <span class="pill s-cancelled">De baja</span>'}${p.is_admin ? ' <span class="pill" title="También es administradora">Administradora</span>' : ''}${p.has_access ? '' : ' <span class="pill" title="No tiene usuario para entrar al panel">Sin acceso</span>'}${p.email ? '' : ' <span class="pill s-attention" title="Cargale un correo para que le lleguen sus turnos">Sin correo: no recibe avisos</span>'}<div class="small muted">${esc(p.specialty || p.phone || p.email)}</div></td>
        <td class="small">${esc(p.service_names.join(', ') || '—')}</td><td class="small">${esc(payText(p.pay))}</td><td class="r n">${p.month.done}</td><td class="r n">${fmt(p.month.earned)}</td><td class="r n"><b>${fmt(p.month.total)}</b></td><td class="r n">${p.month.next ? `${fmt(p.month.upcoming)}<div class="small muted">${p.month.next} turno${p.month.next === 1 ? '' : 's'}</div>` : '—'}</td></tr>`).join('')}</table></div>`
      : '<div class="empty card">Todavía no cargaste asesoras. Cuando las cargues con sus servicios, cada turno queda asignado a quien lo atiende y se calcula su comisión.</div>'}`;
  mountPeriod('asesoras', 'mes', { presets: PAY_PRESETS }, viewPros);
  $$('tr[data-href]').forEach((tr) => (tr.onclick = () => navTo(tr.dataset.href)));
  $('#pNew').onclick = () => proForm($('#pEd'), null, r);
  if (editId === 'new') proForm($('#pEd'), null, r);
}
/** Formulario de alta o edición: datos personales, acceso al panel, servicios y forma de pago. */
function proForm(box, p, meta) {
  const v = p || { name: '', email: '', phone: '', dni: '', cuit: '', birthday: '', address: '', alias: '', specialty: '', notes: '', services: [], pay: { type: 'comision', percent: 40, base: 0 }, active: true, has_access: false };
  const cats = { rituales: 'Head spa & masajes', manicuria: 'Manicuría', espacio: 'Alquiler de la terraza' };
  const byCat = {}; for (const s of meta.services) (byCat[s.category] = byCat[s.category] || []).push(s);
  const inp = (k, label, type = 'text', extra = '') => `<label class="fl"><span>${label}</span><input id="pf_${k}" type="${type}" value="${esc(v[k] || '')}" ${extra}></label>`;
  box.innerHTML = `<div class="card form" style="margin-bottom:14px" id="pfCard"><h2>${p ? `Editar a ${esc(p.name)}` : 'Nueva asesora'}</h2>
    <div class="grid g2" style="gap:18px">
      <div class="form"><h3 class="h3">Datos personales</h3>
        <div class="row">${inp('name', 'Nombre y apellido')}${inp('specialty', 'Especialidad (opcional)', 'text', 'placeholder="Ej.: Head spa y masajes"')}</div>
        <div class="row">${inp('phone', 'Celular', 'tel')}${inp('dni', 'DNI')}${inp('birthday', 'Cumpleaños', 'date')}</div>
        <div class="row">${inp('cuit', 'CUIT / CUIL')}${inp('alias', 'Alias o CBU para pagarle')}</div>
        ${inp('address', 'Dirección')}
        <label class="fl"><span>Notas internas</span><textarea id="pf_notes" rows="2">${esc(v.notes || '')}</textarea></label>
        <h3 class="h3">Correo y acceso al panel</h3>
        <p class="small muted">A su correo le llega cada turno suyo que se confirma ("Tenés un turno nuevo", con su comisión) y cada uno que se cancela. Con contraseña, además entra en /admin y ve solo sus turnos, los servicios que hace y sus comisiones.</p>
        <div class="row">${inp('email', 'Correo (avisos de turnos y usuario)', 'email', 'autocomplete="off"')}<label class="fl"><span>${v.has_access ? 'Nueva contraseña (opcional)' : 'Contraseña (10+ caracteres)'}</span><input id="pf_password" type="password" autocomplete="new-password" placeholder="${v.has_access ? 'Dejala vacía para no cambiarla' : 'Vacía = sin acceso por ahora'}"></label></div>
        ${v.has_access ? '<label class="check"><input type="checkbox" id="pf_noaccess"> Quitarle el acceso al panel</label>' : ''}
        <label class="check"><input type="checkbox" id="pf_admin" ${v.is_admin ? 'checked' : ''}> También es administradora</label>
        <p class="small muted" style="margin-top:-6px">Con su contraseña entra al panel completo, como Administración. Sigue atendiendo sus turnos y cobrando su comisión.</p>
        <h3 class="h3">Cobro de señas</h3>
        <p class="small muted">La seña de los turnos que atiende ella se cobra acá. Si no cargás nada, cobra la cuenta de la casa (la transferencia) y no se puede pagar con Mercado Pago.</p>
        <label class="fl"><span>Mercado Pago · Access Token de producción</span><input id="pf_mp" type="password" autocomplete="off" placeholder="${v.has_mp ? 'Cargado (escribí uno nuevo para cambiarlo)' : 'APP_USR-…'}"><span class="help">En Mercado Pago, con la cuenta de ella: Tus integraciones → tu aplicación → Credenciales de producción → Access Token.</span></label>
        ${v.has_mp ? '<label class="check"><input type="checkbox" id="pf_nomp"> Quitar su Mercado Pago</label>' : ''}
        <div class="row"><label class="fl"><span>Alias (transferencias)</span><input id="pf_b_alias" value="${esc(v.bank?.alias || '')}"></label><label class="fl"><span>CBU / CVU</span><input id="pf_b_cbu" inputmode="numeric" value="${esc(v.bank?.cbu || '')}"></label></div>
        <div class="row"><label class="fl"><span>Titular</span><input id="pf_b_holder" value="${esc(v.bank?.holder || '')}"></label><label class="fl"><span>Banco o billetera</span><input id="pf_b_bank" value="${esc(v.bank?.bank || '')}"></label><label class="fl"><span>CUIT</span><input id="pf_b_cuit" value="${esc(v.bank?.cuit || '')}"></label></div>
        ${p ? `<label class="check"><input type="checkbox" id="pf_active" ${v.active ? 'checked' : ''}> Activa (si la das de baja no se le asignan turnos nuevos ni puede entrar)</label>` : ''}
      </div>
      <div class="form"><h3 class="h3">Servicios que hace</h3>
        ${Object.entries(byCat).map(([c, list]) => `<div class="fl"><span>${esc(cats[c] || c)}</span><div class="chips">${list.map((s) => `<label><input type="checkbox" data-svc="${s.id}" ${v.services.includes(s.id) ? 'checked' : ''}> ${esc(s.name)}</label>`).join('')}</div></div>`).join('')}
        <p class="small muted">Un servicio con asesoras asignadas solo se puede reservar cuando alguna de ellas está libre, y el turno queda a nombre de quien lo atiende.</p>
        <h3 class="h3">Cómo se le paga</h3>
        <div class="seg" id="pf_type">${Object.entries(meta.pay_types).map(([k, l]) => `<button type="button" data-ptype="${k}" aria-pressed="${v.pay.type === k}">${esc(l)}</button>`).join('')}</div>
        <div class="row"><label class="fl"><span>Comisión por servicio realizado (%)</span><input id="pf_percent" type="number" min="0" max="100" step="0.5" value="${v.pay.percent}"></label>
          <label class="fl" id="pf_baseWrap" ${v.pay.type === 'basico_comision' ? '' : 'hidden'}><span>Básico mensual ($)</span><input id="pf_base" type="number" min="0" step="1000" value="${v.pay.base || ''}"></label></div>
        <p class="small muted" id="pf_example"></p>
      </div>
    </div>
    <p class="err" id="pfErr"></p>
    <div class="actions">${p && !p.has_bookings ? '' : ''}<button class="btn primary" id="pfSave">${p ? 'Guardar cambios' : 'Crear asesora'}</button><button class="btn" id="pfCancel">Cancelar</button></div></div>`;
  let type = v.pay.type;
  const example = () => {
    const pct = Number($('#pf_percent').value) || 0, base = Number($('#pf_base').value) || 0;
    const s = meta.services.find((x) => x.price && $$('[data-svc]').some((c) => c.checked && Number(c.dataset.svc) === x.id)) || meta.services.find((x) => x.price);
    $('#pf_example').textContent = s ? `Ejemplo: por un ${s.name} de ${fmt(s.price)} cobra ${fmt(Math.round(s.price * pct / 100))}${type === 'basico_comision' ? `, más el básico de ${fmt(base)} por mes` : ''}.` : '';
  };
  $$('[data-ptype]').forEach((b) => (b.onclick = () => { type = b.dataset.ptype; $$('[data-ptype]').forEach((x) => x.setAttribute('aria-pressed', x === b)); $('#pf_baseWrap').hidden = type !== 'basico_comision'; example(); }));
  ['pf_percent', 'pf_base'].forEach((id) => ($('#' + id).oninput = example));
  $$('[data-svc]').forEach((c) => (c.onchange = example));
  example();
  $('#pfCancel').onclick = () => { if (p) viewPro(p.id); else box.innerHTML = ''; };
  $('#pfSave').onclick = async (e) => {
    $('#pfErr').textContent = '';
    const body = { name: $('#pf_name').value, specialty: $('#pf_specialty').value, phone: $('#pf_phone').value, dni: $('#pf_dni').value, birthday: $('#pf_birthday').value, cuit: $('#pf_cuit').value, alias: $('#pf_alias').value, address: $('#pf_address').value, notes: $('#pf_notes').value,
      email: $('#pf_email').value, services: $$('[data-svc]').filter((c) => c.checked).map((c) => Number(c.dataset.svc)), pay: { type, percent: $('#pf_percent').value, base: $('#pf_base').value } };
    if ($('#pf_password').value) body.password = $('#pf_password').value;
    if ($('#pf_noaccess')?.checked) body.remove_access = true;
    if ($('#pf_active')) body.active = $('#pf_active').checked;
    body.is_admin = $('#pf_admin').checked;
    if ($('#pf_mp').value.trim()) body.mp_token = $('#pf_mp').value.trim();
    if ($('#pf_nomp')?.checked) body.clear_mp = true;
    body.bank = { alias: $('#pf_b_alias').value, cbu: $('#pf_b_cbu').value, holder: $('#pf_b_holder').value, bank: $('#pf_b_bank').value, cuit: $('#pf_b_cuit').value };
    e.target.disabled = true;
    try {
      const r = p ? await api('/pros/' + p.id, { method: 'PATCH', body }) : await api('/pros', { method: 'POST', body });
      PROS_CACHE = null; toast(p ? 'Cambios guardados' : 'Asesora creada'); navTo('asesora/' + r.pro.id); if (p) viewPro(p.id);
    } catch (err) { $('#pfErr').textContent = err.message; e.target.disabled = false; }
  };
  $('#pfCard').scrollIntoView({ block: 'start' });
}
async function viewPro(id) {
  const d = await api(`/pros/${id}?${periodQs(period('asesoras', 'mes'))}`);
  const p = d.pro, r = d.report;
  $('#view').innerHTML = `<div class="page-head"><div><a class="small" href="#asesoras">← Asesoras de belleza</a><div class="pro-title">${avatar(p, 'md')}<div><h1>${esc(p.name)}</h1><div class="actions" id="pPh" style="margin-top:6px"></div></div></div><div class="sub">${p.active ? '' : '<span class="pill s-cancelled">De baja</span> · '}${esc(p.specialty || 'Asesora')} · ${esc(payText(p.pay))}${p.has_access ? ` · entra como ${esc(p.email)}` : ' · sin acceso al panel'}${p.email ? ` · avisos a ${esc(p.email)}` : ' · <b>sin correo: no le llegan los avisos de sus turnos</b>'}</div></div>
      <div class="actions">${p.active ? '<button class="btn" id="pViewAs">Ver como asesora</button>' : ''}<button class="btn" id="pEdit">Editar</button><a class="btn" href="#turnos" id="pTurnos">Ver sus turnos</a><button class="btn danger" id="pDel">Borrar asesora</button></div></div>
    <div id="pEd"></div>
    <div id="period"></div>
    ${commissionCards(r)}
    <div class="grid g2" style="margin-top:14px">
      <div class="card">${commissionTable(r, true)}</div>
      <div class="grid" style="align-content:start">
        <div class="card"><h2>Datos</h2><dl class="kv"><dt>Celular</dt><dd>${esc(p.phone || '—')}</dd><dt>Email</dt><dd>${esc(p.email || '—')}</dd><dt>DNI</dt><dd>${esc(p.dni || '—')}</dd><dt>CUIT / CUIL</dt><dd>${esc(p.cuit || '—')}</dd><dt>Cumpleaños</dt><dd>${p.birthday ? esc(p.birthday.split('-').reverse().join('/')) : '—'}</dd><dt>Dirección</dt><dd>${esc(p.address || '—')}</dd><dt>Para pagarle</dt><dd>${esc(p.alias || '—')}</dd><dt>Servicios</dt><dd>${esc(p.service_names.join(', ') || '—')}</dd>${p.notes ? `<dt>Notas</dt><dd>${esc(p.notes)}</dd>` : ''}<dt>Alta</dt><dd>${at(p.created_at)}</dd></dl></div>
        <div class="card"><h2>Lo que hizo en el panel</h2>${auditList(d.audit)}</div>
      </div>
    </div>
    <div id="schBox" style="margin-top:14px"></div>`;
  renderSchedule($('#schBox'), `/pros/${id}/schedule`, { self: false });
  photoButtons($('#pPh'), `/pros/${id}/photo`, !!p.photo, () => { PROS_CACHE = null; viewPro(id); });
  mountPeriod('asesoras', 'mes', { presets: PAY_PRESETS }, () => viewPro(id));
  $$('tr[data-href]').forEach((tr) => (tr.onclick = () => navTo(tr.dataset.href)));
  $('#pEdit').onclick = () => proForm($('#pEd'), p, d);
  if ($('#pViewAs')) $('#pViewAs').onclick = async () => {
    if (!p.has_access) toast(`${p.name} todavía no tiene contraseña: igual podés ver cómo le quedaría el panel.`);
    try { const r = await api(`/pros/${p.id}/view-as`, { method: 'POST', body: {} }); switchUser(r.me, 'inicio'); } catch (err) { toast(err.message, true); }
  };
  $('#pDel').onclick = (e) => {
    if (p.keep?.active || p.keep?.done) return toast(p.keep.active ? `${p.name} tiene ${p.keep.active} turno${p.keep.active === 1 ? '' : 's'} por venir: reasignalos o cancelalos antes de borrarla.` : `${p.name} tiene turnos realizados con comisión: para no perder ese historial, dala de baja desde Editar (destildá "Activa").`, true);
    confirmInline(e.target, `¿Borrar a ${p.name}? También se borra su usuario del panel.`, async () => {
      try { await api('/pros/' + p.id, { method: 'DELETE' }); PROS_CACHE = null; toast(`${p.name} ya no está en Asesoras`); navTo('asesoras'); } catch (err) { toast(err.message, true); }
    }, 'Sí, borrar');
  };
}
function commissionCards(r) {
  return `<div class="grid g4">
    <div class="card kpi accent"><div class="l">A cobrar por lo realizado</div><div class="v">${fmt(r.total)}</div><div class="l">${r.base ? `básico ${fmt(r.base)}${r.base_partial ? ' (por los días)' : ''} + comisiones ${fmt(r.earned)}` : `${r.done} servicio${r.done === 1 ? '' : 's'} realizado${r.done === 1 ? '' : 's'}`}</div></div>
    <div class="card kpi"><div class="l">Comisiones ganadas</div><div class="v">${fmt(r.earned)}</div><div class="l">sobre ${fmt(r.sales)} en servicios</div></div>
    <div class="card kpi"><div class="l">Por venir en el período</div><div class="v">${fmt(r.upcoming)}</div><div class="l">${r.next} turno${r.next === 1 ? '' : 's'} confirmado${r.next === 1 ? '' : 's'}</div></div>
    <div class="card kpi"><div class="l">Si se hacen todos</div><div class="v">${fmt(r.projected)}</div><div class="l">${esc(payText(r.pay))}</div></div>
  </div>`;
}
function commissionTable(r, links) {
  return `<h2>Turnos · ${esc(periodLabel(r))}</h2>${r.rows.length ? `<div class="tablewrap"><table><tr><th>Día</th><th>Servicio</th><th>Clienta</th><th>Estado</th><th class="r">Precio</th><th class="r">Comisión</th></tr>
    ${r.rows.map((x) => `<tr ${links ? `class="click" data-href="turno/${x.id}"` : ''}><td class="n">${shortWhen(x.start)}</td><td>${esc(x.service_name)}</td><td>${esc(x.client)}</td><td>${pill(x.status)}</td><td class="r n">${x.price ? fmt(x.price) : '—'}</td><td class="r n">${x.counts === 'none' ? '<span class="muted">—</span>' : `${fmt(x.commission)}<div class="small muted">${x.percent}%${x.counts === 'upcoming' ? ' · por venir' : ''}</div>`}</td></tr>`).join('')}
    <tr><td colspan="5"><b>Total realizado</b></td><td class="r n"><b>${fmt(r.earned)}</b></td></tr>${r.base ? `<tr><td colspan="5">${r.base_partial ? 'Básico, proporcional a los días' : 'Básico'}</td><td class="r n">${fmt(r.base)}</td></tr><tr><td colspan="5"><b>A cobrar</b></td><td class="r n"><b>${fmt(r.total)}</b></td></tr>` : ''}</table></div>
    <p class="small muted" style="margin-top:8px">La comisión se calcula sobre el precio del servicio. Los cancelados y los que no vinieron no suman. Al realizarse, el turno guarda el porcentaje de ese momento.</p>` : '<p class="muted">No hay turnos en este período.</p>'}`;
}

// ── Historial de cambios ─────────────────────────────────
async function viewAudit() {
  const st = { user: '', q: '' };
  $('#view').innerHTML = `<div class="page-head"><div><h1>Historial de cambios</h1><div class="sub">Todo lo que hace cada usuario del panel: turnos cargados, cancelados o movidos, transferencias confirmadas, precios, asesoras y configuración.</div></div></div><div id="period"></div>
    <div class="toolbar"><select id="auU"><option value="">Todos los usuarios</option></select><input id="auQ" placeholder="Buscar (ej.: canceló, T-1042, precio)"></div><div id="auList"><p class="muted">Cargando…</p></div>`;
  const load = async () => {
    const p = period('historial', 'todo');
    const r = await api('/audit?' + new URLSearchParams({ ...st, from: p.from, to: p.to }));
    if ($('#auU').options.length === 1) { $('#auU').innerHTML += r.users.map((u) => `<option value="${u.id}">${esc(u.name)} · ${esc(u.role_label)}</option>`).join(''); $('#auU').value = st.user; }
    $('#auList').innerHTML = r.audit.length ? `<div class="card tablewrap"><table><tr><th>Cuándo</th><th>Quién</th><th>Qué hizo</th></tr>${r.audit.map((a) => `<tr ${a.booking_id ? `class="click" data-href="turno/${a.booking_id}"` : a.pro_id ? `class="click" data-href="asesora/${a.pro_id}"` : ''}><td class="n">${at(a.at)}</td><td><b>${esc(a.user)}</b><div class="small muted">${esc(a.role_label)}</div></td><td>${esc(a.action)}</td></tr>`).join('')}</table></div>` : '<div class="empty card">No hay cambios con ese filtro.</div>';
    $$('#auList tr[data-href]').forEach((tr) => (tr.onclick = () => navTo(tr.dataset.href)));
  };
  mountPeriod('historial', 'todo', { presets: ['todo', 'hoy', 'ayer', 'semana', 'ult7', 'mes', 'mesant'], open: true, keep: true }, load);
  $('#auU').onchange = (e) => { st.user = e.target.value; load(); };
  let t; $('#auQ').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { st.q = e.target.value; load(); }, 250); };
  load();
}

// ── Vistas de la asesora ─────────────────────────────
async function viewProHome() {
  const d = await api('/dashboard?' + periodQs(period('inicio', 'mes')));
  const m = d.month;
  $('#view').innerHTML = `<div class="page-head"><div><h1>Hola, ${esc((ME.name || '').split(' ')[0])}</h1><div class="sub">${esc(capF(longDay(d.today)))} · ${esc(payText(m.pay))}</div></div><div class="actions"><a class="btn primary" href="#agenda">Ver mi agenda</a></div></div>
    <div id="period"></div>
    ${commissionCards(m)}
    <div class="card" style="margin-top:14px"><h2>Tus próximos turnos</h2>${d.next.length ? `<div class="tablewrap"><table><tr><th>Día y hora</th><th>Servicio</th><th>Clienta</th><th>Estado</th><th class="r">Tu comisión</th></tr>${d.next.map((b) => `<tr class="click" data-href="turno/${b.id}"><td class="n">${shortWhen(b.start)}</td><td>${esc(b.service_name)}</td><td>${esc(b.name)}</td><td>${pill(b.status)}</td><td class="r n">${fmt(b.commission)}</td></tr>`).join('')}</table></div>` : '<p class="muted">No tenés turnos por delante.</p>'}</div>`;
  mountPeriod('inicio', 'mes', { presets: PAY_PRESETS }, viewProHome);
  $$('tr[data-href]').forEach((tr) => (tr.onclick = () => navTo(tr.dataset.href)));
}
async function viewProServices() {
  const r = await api('/services');
  $('#view').innerHTML = `<div class="page-head"><div><h1>Mis servicios</h1><div class="sub">Los servicios que atendés y lo que cobrás por cada uno · ${esc(payText(r.pay))}</div></div></div>
    ${r.services.length ? `<div class="card tablewrap"><table><tr><th>Servicio</th><th>Duración</th><th class="r">Precio</th><th class="r">Tu comisión</th></tr>${r.services.map((s) => `<tr><td>${esc(s.name)}<div class="small muted">${esc(r.categories.find((c) => c.key === s.category)?.name || '')}</div></td><td class="n">${s.duration ? `${s.duration} min` : '—'}</td><td class="r n">${s.price ? fmt(s.price) : 'Consultar'}</td><td class="r n"><b>${s.price ? fmt(s.commission) : '—'}</b></td></tr>`).join('')}</table></div>` : '<div class="empty card">Todavía no tenés servicios asignados. Hablá con administración.</div>'}`;
}
async function viewCommissions() {
  const r = await api('/commissions?' + periodQs(period('comisiones', 'mes')));
  $('#view').innerHTML = `<div class="page-head"><div><h1>Mis comisiones</h1><div class="sub">${esc(payText(r.pay))}</div></div></div>
    <div id="period"></div>
    ${commissionCards(r)}<div class="card" style="margin-top:14px">${commissionTable(r, true)}</div>`;
  mountPeriod('comisiones', 'mes', { presets: PAY_PRESETS }, viewCommissions);
  $$('tr[data-href]').forEach((tr) => (tr.onclick = () => navTo(tr.dataset.href)));
}
async function viewProActivity() {
  const r = await api('/audit?' + periodQs(period('actividad', 'todo')));
  $('#view').innerHTML = `<div class="page-head"><div><h1>Mi actividad</h1><div class="sub">Lo que hiciste desde tu usuario. La administración ve este mismo registro.</div></div></div><div id="period"></div><div class="card">${auditList(r.audit)}</div>`;
  mountPeriod('actividad', 'todo', { presets: LIST_PRESETS, open: true }, viewProActivity);
}

// ── Mi perfil (cada asesora) ────────────────────────────
/** Foto redonda de la asesora o, si no tiene, sus iniciales. */
const avatar = (p, cls = '') => p?.photo ? `<img class="avatar ${cls}" src="${IMG(p.photo)}" alt="Foto de ${esc(p.name || '')}">`
  : `<span class="avatar ini ${cls}" aria-hidden="true">${esc((p?.name || p?.email || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase())}</span>`;
/** Botones para subir o quitar una foto de perfil; `url` es el endpoint (POST con la foto, DELETE para quitarla). */
function photoButtons(box, url, has, done) {
  box.innerHTML = `<label class="btn sm">${has ? 'Cambiar foto' : 'Subir foto'}<input type="file" accept="image/*" hidden></label>${has ? '<button class="btn sm danger" data-rmph>Quitar foto</button>' : ''}`;
  box.querySelector('input').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { toast('Subiendo la foto…'); const r = await api(url, { method: 'POST', body: { image: await shrinkImage(f, 800) } }); toast('Foto guardada'); done(r); } catch (err) { toast(err.message, true); }
  };
  const rm = box.querySelector('[data-rmph]');
  if (rm) rm.onclick = (e) => confirmInline(e.target, '¿Quitar la foto?', async () => {
    try { const r = await api(url, { method: 'DELETE' }); toast('Foto quitada'); done(r); } catch (err) { toast(err.message, true); }
  }, 'Sí, quitar');
}
function setWhoami() {
  $('#whoami').innerHTML = ME.role === 'pro' ? `<a href="#perfil" class="who-link">${avatar(ME, 'sm')}<div>${esc(ME.name || ME.email)}<span>${esc(ME.role_label)}</span></div></a>` : `${esc(ME.name || ME.email)}<span>${esc(ME.role_label)}</span>`;
}
async function viewMyProfile() {
  const d = await api('/me/profile?' + periodQs(period('perfil', 'mes')));
  const p = d.pro, r = d.report, b = p.bank || {};
  const dd = (v) => esc(v || '—');
  const bankTxt = b.alias || b.cbu ? `<dl class="kv"><dt>Alias</dt><dd>${dd(b.alias)}</dd><dt>CBU / CVU</dt><dd>${dd(b.cbu)}</dd><dt>Titular</dt><dd>${dd(b.holder)}</dd><dt>Banco</dt><dd>${dd(b.bank)}</dd><dt>CUIT</dt><dd>${dd(b.cuit)}</dd></dl>`
    : '<p class="muted small" style="margin:0">No cargaste una cuenta propia: las transferencias de tus turnos van a la cuenta de la casa.</p>';
  $('#view').innerHTML = `<div class="profile-head card">
      ${avatar(p, 'lg')}
      <div class="ph-tx"><h1>${esc(p.name)}</h1><div class="sub">${esc(ME.role_label)}${p.specialty ? ' · ' + esc(p.specialty) : ''}</div>
        <div class="actions" id="phBtns" style="margin-top:12px"></div></div>
      <div class="ph-kpis"><div><b>${d.next}</b><span>turno${d.next === 1 ? '' : 's'} por venir</span></div><div><b>${d.services.length}</b><span>servicio${d.services.length === 1 ? '' : 's'}</span></div><div><b>${esc(payText(p.pay))}</b><span>forma de pago</span></div></div>
    </div>
    <div id="period"></div>
    ${commissionCards(r)}
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h2>Mis datos</h2><dl class="kv"><dt>Email</dt><dd>${dd(p.email)}</dd><dt>Celular</dt><dd>${dd(p.phone)}</dd><dt>DNI</dt><dd>${dd(p.dni)}</dd><dt>CUIT / CUIL</dt><dd>${dd(p.cuit)}</dd><dt>Cumpleaños</dt><dd>${p.birthday ? dateOnly(p.birthday) : '—'}</dd><dt>Dirección</dt><dd>${dd(p.address)}</dd><dt>Alias para cobrar</dt><dd>${dd(p.alias)}</dd></dl>
        <p class="muted small" style="margin:12px 0 0">Para cambiar tus datos, pedíselo a Administración.</p></div>
      <div class="grid" style="align-content:start">
        <div class="card"><h2>Mis servicios</h2>${d.services.length ? `<ul class="plain">${d.services.map((s) => `<li><span>${esc(s.name)}</span><span class="muted small">${s.duration ? s.duration + ' min · ' : ''}${s.price ? fmt(s.price) : ''}</span></li>`).join('')}</ul>` : '<p class="muted small" style="margin:0">Todavía no tenés servicios asignados.</p>'}</div>
        <div class="card"><h2>Cobro de señas</h2><dl class="kv"><dt>Mercado Pago</dt><dd>${p.has_mp ? '<span class="pill s-delivered">Conectado</span>' : '<span class="pill s-low">Sin conectar</span>'}</dd></dl>
          <h3 class="small" style="margin:14px 0 6px">Cuenta para transferencias</h3>${bankTxt}</div>
      </div>
    </div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card">${commissionTable(r, true)}</div>
      <div class="card"><h2>Accesos rápidos</h2><div class="actions"><a class="btn" href="#agenda">${isPro() ? 'Mi agenda' : 'Agenda'}</a>${isPro() ? '<a class="btn" href="#horarios">Mis días y horarios</a><a class="btn" href="#turnos">Mis turnos</a><a class="btn" href="#clientas">Mis clientas</a><a class="btn" href="#comisiones">Mis comisiones</a>' : `<a class="btn" href="#asesora/${p.id}">Mi ficha de asesora</a>`}</div></div>
    </div>`;
  if (!ME.viewing_as) photoButtons($('#phBtns'), '/me/photo', !!p.photo, (res) => { if (res.me) { ME = res.me; setWhoami(); } viewMyProfile(); });
  mountPeriod('perfil', 'mes', { presets: PAY_PRESETS }, viewMyProfile);
  $$('tr[data-href]').forEach((tr) => (tr.onclick = () => navTo(tr.dataset.href)));
}

// ── Ver como asesora ─────────────────────────────────────
/** Cambia el usuario con el que se ve el panel y vuelve a dibujar todo. */
function switchUser(me, to) {
  ME = me; SERVICES = null; PROS_CACHE = null; PERIODS = {};
  setWhoami(); renderViewAs();
  if (currentHash() === to) route(); else navTo(to);
}
/** Cartel fijo mientras alguien de administración mira el panel como una asesora. */
function renderViewAs() {
  alarmStart();
  let bar = document.getElementById('viewAs');
  document.body.classList.toggle('viewing', !!ME?.viewing_as);
  if (!ME?.viewing_as) { bar?.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'viewAs'; bar.className = 'viewas'; document.body.appendChild(bar); }
  bar.innerHTML = `<span>Estás viendo el panel como <b>${esc(ME.name)}</b> · solo para mirar</span><button class="btn sm" id="vaStop">Volver a mi usuario</button>`;
  bar.querySelector('#vaStop').onclick = async () => {
    try { const r = await api('/view-as/stop', { method: 'POST', body: {} }); const back = ME.id; switchUser(r.me, `asesora/${back}`); } catch (err) { toast(err.message, true); }
  };
}

// ── Alarma de turnos nuevos ──────────────────────────────
// Con el panel en pantalla pregunta cada 20 segundos y hace sonar la alarma. Si el teléfono da permiso, además llega una
// notificación (Web Push), que suena con la pantalla bloqueada o el panel en segundo plano. Se activa una vez por teléfono.
const AL = { on: false, timer: 0, last: null, busy: false, unlocked: false, push: '', audio: null, left: 0, list: [], open: false };
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }, del: (k) => { try { localStorage.removeItem(k); } catch {} } };
const AL_ON = 'casa-alarma', alLastKey = () => 'casa-alarma-visto-' + ME.id;
const alAllowed = () => !ME.viewing_as && (isAdmin() || ME.role === 'pro');
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const canPush = () => !EMBED && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
/** Arma un sonido WAV con las notas pedidas: [frecuencia, segundo en que empieza]. */
function wav(notes, secs) {
  const rate = 22050, n = Math.floor(rate * secs), v = new DataView(new ArrayBuffer(44 + n * 2));
  const txt = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  txt(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); txt(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); txt(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    let s = 0; const t = i / rate;
    for (const [f, at] of notes) if (t >= at) { const d = t - at; s += Math.min(1, d * 200) * Math.exp(-d * 5) * (Math.sin(2 * Math.PI * f * d) + 0.4 * Math.sin(4 * Math.PI * f * d)); }
    v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s * 0.6)) * 32767, true);
  }
  return URL.createObjectURL(new Blob([v.buffer], { type: 'audio/wav' }));
}
function alarmAudio() {
  if (AL.audio) return AL.audio;
  AL.silent = wav([], 0.05);
  AL.sound = wav([[880, 0], [1175, 0.18], [1568, 0.36], [880, 0.95], [1175, 1.13], [1568, 1.31]], 2.6);
  AL.audio = new Audio();
  AL.audio.onended = () => { if (AL.left > 0) { AL.left--; AL.audio.play().catch(() => {}); navigator.vibrate?.([300, 120, 300]); } };
  return AL.audio;
}
/** Los navegadores solo dejan sonar después de un toque: el primero que haga en el panel habilita el sonido. */
function alarmUnlock() {
  if (!AL.on || AL.unlocked) return;
  const a = alarmAudio(); AL.left = 0; a.src = AL.silent;
  a.play().then(() => { AL.unlocked = true; if (AL.list.length) ring(); }).catch(() => {});
}
document.addEventListener('click', alarmUnlock);
/** Suena `times` veces, o hasta que alguien toque el aviso. */
function ring(times = 6) {
  const a = alarmAudio(); a.src = AL.sound; AL.left = times - 1; AL.unlocked = true;
  navigator.vibrate?.([300, 120, 300]);
  return a.play().catch(() => { AL.unlocked = false; AL.left = 0; });
}
function hush() { AL.left = 0; AL.audio?.pause(); }
function alarmStop() { clearTimeout(AL.timer); AL.on = false; AL.last = null; AL.list = []; hush(); $('#alarm').hidden = true; $('#alarmNew').hidden = true; }
function alarmStart() {
  alarmStop();
  if (!ME.id || !alAllowed()) return;
  AL.on = store.get(AL_ON) === '1'; AL.open = false;
  renderAlarm();
  if (AL.on) { alarmPoll(); alarmPush(false); }
}
async function alarmPoll() {
  clearTimeout(AL.timer);
  if (!AL.on || AL.busy) return;
  const who = ME.id;
  if (!(EMBED && EMBED.root.host.hidden)) {
    AL.busy = true;
    try {
      if (AL.last === null) { const saved = store.get(alLastKey()); AL.last = saved === null ? null : Number(saved); }
      const r = await api('/alerts' + (AL.last === null ? '' : '?after=' + AL.last));
      if (AL.on && ME.id === who) {
        // Si la base se reinició, el número vuelve a empezar.
        AL.last = r.last; store.set(alLastKey(), r.last);
        if (r.alerts.length) { AL.list.push(...r.alerts); renderAlarmNew(); ring(); }
      }
    } catch {} finally { AL.busy = false; }
  }
  if (AL.on) { clearTimeout(AL.timer); AL.timer = setTimeout(alarmPoll, document.hidden ? 60e3 : 20e3); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && AL.on) alarmPoll(); });
if (!EMBED && 'serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => {
  if (e.data?.type === 'turno-nuevo' && AL.on) alarmPoll();
  if (e.data?.type === 'ver-turno') { alarmSeen(); navTo('turno/' + Number(e.data.id)); }
});
/** Registra este teléfono para las notificaciones. Con ask pide el permiso (tiene que venir de un toque). */
async function alarmPush(ask) {
  if (!canPush()) { AL.push = isIos() && !navigator.standalone ? 'ios' : 'no'; return renderAlarm(); }
  try {
    const perm = ask && Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    if (perm !== 'granted') { AL.push = perm === 'denied' ? 'denied' : 'ask'; return renderAlarm(); }
    const { key } = await api('/alerts');
    const reg = await navigator.serviceWorker.register('/panel-sw.js', { scope: '/admin' });
    const raw = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    if (!reg.active) await new Promise((ok) => { const w = reg.installing || reg.waiting; w.addEventListener('statechange', () => w.state === 'activated' && ok()); });
    let sub = await reg.pushManager.getSubscription();
    const old = sub?.options?.applicationServerKey && new Uint8Array(sub.options.applicationServerKey);
    if (old && (old.length !== raw.length || old.some((x, i) => x !== raw[i]))) { await sub.unsubscribe(); sub = null; }
    sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
    if (!AL.on) return;
    await api('/alerts/subscribe', { method: 'POST', body: sub.toJSON() });
    AL.push = 'ok';
  } catch (e) { console.warn('Notificaciones:', e.message); AL.push = 'error'; }
  renderAlarm();
}
async function alarmPushOff() {
  if (!canPush()) return;
  try {
    const sub = await (await navigator.serviceWorker.getRegistration('/admin'))?.pushManager.getSubscription();
    if (sub) { await api('/alerts/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }); await sub.unsubscribe(); }
  } catch {}
}
/** Al salir, este teléfono deja de avisar (al volver a entrar se activa solo). */
async function alarmLogout() { const on = AL.on; alarmStop(); if (on) await alarmPushOff(); }
const PUSH_TEXT = {
  '': 'Activando las notificaciones…',
  ok: 'También suena con el teléfono bloqueado o el panel en segundo plano, mientras tu sesión esté abierta.',
  ios: 'Por ahora suena solo con el panel en pantalla. Para que suene con el iPhone bloqueado: tocá Compartir, <b>Agregar a inicio</b>, abrí el panel desde ese ícono, entrá con tu usuario y activá la alarma ahí.',
  denied: 'Por ahora suena solo con el panel en pantalla: las notificaciones están bloqueadas para esta web. Habilitalas en los ajustes del navegador y volvé a entrar.',
  ask: 'Por ahora suena solo con el panel en pantalla. <button class="link" id="alAsk">Permitir notificaciones</button> para que suene con el teléfono bloqueado.',
  no: 'Suena mientras el panel está abierto en pantalla.',
  error: 'Por ahora suena solo con el panel en pantalla: no pudimos activar las notificaciones. <button class="link" id="alAsk">Probar de nuevo</button>',
};
function renderAlarm() {
  const el = $('#alarm');
  el.hidden = !alAllowed();
  el.innerHTML = !AL.on ? '<button class="alarm-btn off" id="alOn">🔔 Activar alarma de turnos</button>'
    : `${AL.open ? `<div class="alarm-box"><b>Alarma de turnos nuevos</b><p>${isPro() ? 'Suena cuando entra un turno para vos.' : 'Suena cuando entra un turno nuevo.'} ${PUSH_TEXT[AL.push] || ''}</p><div class="actions"><button class="btn sm" id="alTest">Probar sonido</button><button class="btn sm" id="alOff">Desactivar acá</button></div></div>` : ''}<button class="alarm-btn" id="alMenu" aria-expanded="${AL.open}" aria-label="Alarma de turnos activada" title="Alarma de turnos activada">🔔</button>`;
  const on = (id, fn) => { const b = $(id); if (b) b.onclick = fn; };
  on('#alOn', () => { store.set(AL_ON, '1'); store.del(alLastKey()); AL.last = null; AL.on = true; AL.open = true; renderAlarm(); ring(1); toast('Alarma activada: así va a sonar'); alarmPoll(); alarmPush(true); });
  on('#alMenu', () => { AL.open = !AL.open; renderAlarm(); });
  on('#alTest', () => ring(1));
  on('#alAsk', () => alarmPush(true));
  on('#alOff', async () => { store.set(AL_ON, '0'); alarmStop(); renderAlarm(); toast('Alarma desactivada en este dispositivo'); await alarmPushOff(); });
}
function alarmSeen() { hush(); AL.list = []; $('#alarmNew').hidden = true; }
function renderAlarmNew() {
  const el = $('#alarmNew'), l = AL.list, a = l[l.length - 1];
  el.hidden = false;
  el.innerHTML = `<div class="t">🔔 ${l.length > 1 ? `${l.length} turnos nuevos` : 'Turno nuevo'}</div>
    ${l.slice(-3).reverse().map((x) => `<p><b>${esc(x.name)}</b><br>${esc(x.service)}<br>${esc(x.when)}${x.pro ? ` · con ${esc(x.pro)}` : ''}${x.pending ? '<br><span class="muted">Esperando la transferencia de la seña</span>' : ''}</p>`).join('')}
    <div class="actions"><button class="btn primary" id="anGo">${l.length > 1 ? 'Ver turnos' : 'Ver turno'}</button><button class="btn" id="anOk">Listo</button></div>`;
  $('#anGo').onclick = () => { const to = l.length > 1 ? 'turnos' : 'turno/' + a.id; alarmSeen(); navTo(to); };
  $('#anOk').onclick = alarmSeen;
}

// ── Arranque ─────────────────────────────────────────────
async function boot() {
  try {
    const r = await api('/me');
    ME = r.me;
    $('#login').hidden = true; $('#app').hidden = false;
    setWhoami(); renderViewAs();
    SERVICES = null;
    PROS_CACHE = null;
    if (!isPro()) api('/dashboard').then((d) => { attention = d.attention.length + (d.transfers?.length || 0); renderNav(currentHash().split('/')[0] || 'agenda'); }).catch(() => {});
    route();
  } catch { showLogin(); }
}
if (EMBED?.manualBoot) window.__adminBoot = boot; else boot();
