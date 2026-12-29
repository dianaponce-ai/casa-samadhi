import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedState, handle, tick, slotsFor, ApiError, googleJob, googleDone, pushTake, pushGone } from '../server/core/spa-core.js';

// Reloj fijo: martes 3 de noviembre de 2026, 9:00 en Argentina (12:00 UTC)
function makeEnv(start = Date.UTC(2026, 10, 3, 12, 0)) {
  let now = start; const sent = [];
  return { sent, advance: (ms) => (now += ms), now: () => now, publicUrl: 'http://test', mock: true,
    createPayment: async ({ kind, token }) => `#pago/${kind}/${token}`, sendEmail: async (m) => { sent.push(m); return 'ok'; },
    hashPassword: async (p) => 'x$' + p, checkPassword: async (p, h) => h === 'x$' + p };
}
// Estado inicial sin las asesoras de la casa, para los tests que arman su propio equipo.
const bare = () => { const st = seedState(); st.staff = []; st.ids.staff = 0; return st; };
const call = (st, env, method, path, body, staff) => handle(st, env, { method, path: path.split('?')[0], query: Object.fromEntries(new URLSearchParams(path.split('?')[1] || '')), body, staff }).then((r) => r.body);
const who = { name: 'Ana Prueba', email: 'ana@ejemplo.com', phone: '221 555 1234', accept: true };

test('disponibilidad respeta horario, anticipación y domingo cerrado', async () => {
  const st = seedState(), env = makeEnv();
  const r = await call(st, env, 'GET', '/api/availability?service=1&days=6');
  assert.equal(r.days[0].date, '2026-11-03');
  assert.equal(r.days[0].slots[0], '12:00'); // 9:00 + 3 h de anticipación
  assert.equal(r.days[0].slots.at(-1), '18:00'); // el ritual dura 60 min y se cierra a las 19
  assert.deepEqual(r.days.find((d) => d.date === '2026-11-08').slots, []); // domingo
});

test('reserva con seña: queda guardada, se confirma al pagar y el horario se ocupa', async () => {
  const st = seedState(), env = makeEnv();
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '10:00', ...who });
  assert.equal(r.booking.status, 'pending_payment');
  assert.equal(r.booking.deposit_due, 10000);
  await assert.rejects(call(st, env, 'POST', '/api/bookings', { service_id: 2, date: '2026-11-04', time: '10:30', ...who }), (e) => e instanceof ApiError && e.status === 409);
  const p = await call(st, env, 'POST', '/api/pay/simulate', { kind: 'booking', token: r.booking.token, result: 'approved' });
  assert.equal(p.booking.status, 'confirmed');
  assert.equal(p.booking.deposit_paid, 10000);
  assert.ok(env.sent.some((m) => m.template === 'booking_confirmed' && m.to === 'ana@ejemplo.com'));
  // La manicuría usa otro espacio: ese horario sigue libre para ella.
  assert.ok(slotsFor(st, env, st.services.find((s) => s.slug === 'dipping'), '2026-11-04').includes('10:00'));
});

test('la reserva sin pagar se libera al vencer el tiempo', async () => {
  const st = seedState(), env = makeEnv();
  await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '10:00', ...who });
  env.advance(31 * 60e3);
  await tick(st, env);
  assert.equal(st.bookings[0].status, 'expired');
  assert.ok(slotsFor(st, env, st.services[0], '2026-11-04').includes('10:00'));
});

test('gift card: se compra, se activa con el pago y paga un turno completo', async () => {
  const st = seedState(), env = makeEnv();
  const g = await call(st, env, 'POST', '/api/giftcards', { service_id: 1, buyer_name: 'Pedro Paz', buyer_email: 'pedro@ejemplo.com', accept: true });
  assert.equal(g.gift.code, null); // el código aparece recién pagada
  const paid = await call(st, env, 'POST', '/api/pay/simulate', { kind: 'gift', token: g.gift.token });
  assert.equal(paid.gift.status, 'active');
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-05', time: '11:00', ...who, gift_code: paid.gift.code.toLowerCase() });
  assert.equal(r.booking.status, 'confirmed');
  assert.equal(r.pay_url, null);
  assert.equal(st.giftcards[0].balance, 0);
  // Cancelar devuelve el saldo a la gift card.
  await call(st, env, 'POST', `/api/bookings/${r.booking.token}/cancel`, {});
  assert.equal(st.giftcards[0].balance, 60000);
});

test('bloqueos y panel', async () => {
  const st = bare(), env = makeEnv();
  await assert.rejects(call(st, env, 'GET', '/api/admin/dashboard'), (e) => e.status === 401);
  st.staff.push({ id: 1, email: 'a@a.com', name: 'A', role: 'admin', password_hash: 'x$clave' });
  const staff = st.staff[0];
  await call(st, env, 'POST', '/api/admin/blocks', { date: '2026-11-06', resource: 'all', reason: 'Feriado' }, staff);
  assert.deepEqual(slotsFor(st, env, st.services[0], '2026-11-06'), []);
  const b = await call(st, env, 'POST', '/api/admin/bookings', { service_id: 4, date: '2026-11-04', time: '15:00', name: 'Clienta de WhatsApp' }, staff);
  assert.equal(b.booking.status, 'confirmed');
  await assert.rejects(call(st, env, 'PUT', '/api/admin/settings/booking', { cancelHours: 48 }, { ...staff, role: 'staff' }), (e) => e.status === 403);
});

test('emails automáticos: seña pendiente, horario liberado, gracias, agenda diaria y prueba', async () => {
  const st = bare(), env = makeEnv();
  st.settings.booking.staffEmails = 'equipo@ejemplo.com';
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '10:00', ...who });
  env.advance(16 * 60e3); await tick(st, env);
  assert.ok(env.sent.some((m) => m.template === 'booking_pending'));
  env.advance(15 * 60e3); await tick(st, env);
  assert.ok(env.sent.some((m) => m.template === 'booking_expired'));
  // Apagar un email desde el panel hace que no se mande.
  st.staff.push({ id: 1, email: 'a@a.com', name: 'A', role: 'admin', password_hash: 'x$clave' });
  await call(st, env, 'PUT', '/api/admin/settings/emails', { enabled: { booking_thanks: false }, custom: { booking_confirmed: { subject: 'Listo {nombre}: {servicio}' } } }, st.staff[0]);
  const b = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '15:00', ...who });
  await call(st, env, 'POST', '/api/pay/simulate', { kind: 'booking', token: b.booking.token });
  assert.ok(env.sent.some((m) => m.subject === 'Listo Ana: Ritual esencial'));
  env.advance(3 * 864e5); await tick(st, env);
  assert.equal(st.bookings[1].status, 'completed');
  assert.ok(!env.sent.some((m) => m.template === 'booking_thanks'));
  env.advance(11 * 3600e3); await tick(st, env); // pasa las 20 h: sale la agenda de mañana
  assert.ok(env.sent.some((m) => m.template === 'staff_daily' && m.to === 'equipo@ejemplo.com'));
  const t = await call(st, env, 'POST', '/api/admin/emails/test', { template: 'all', to: 'yo@ejemplo.com' }, st.staff[0]);
  assert.equal(t.sent, 23);
  assert.ok(env.sent.filter((m) => m.to === 'yo@ejemplo.com').every((m) => m.subject.startsWith('[Prueba]')));
});

test('cuentas: registro, ingreso, mis turnos y el equipo entra al panel desde el mismo formulario', async () => {
  const st = seedState(), env = makeEnv();
  const reg = await handle(st, env, { method: 'POST', path: '/api/account/register', query: {}, body: { name: 'Ana Prueba', email: 'ana@ejemplo.com', phone: '221 555 1234', password: 'claveclave' } });
  assert.equal(reg.customerSession.customer_id, 1);
  const customer = st.customers[0];
  await handle(st, env, { method: 'POST', path: '/api/bookings', query: {}, body: { service_id: 1, date: '2026-11-04', time: '10:00', ...who }, customer });
  const me = (await handle(st, env, { method: 'GET', path: '/api/account/me', query: {}, body: {}, customer })).body;
  assert.equal(me.upcoming.length, 1);
  await assert.rejects(handle(st, env, { method: 'POST', path: '/api/account/login', query: {}, body: { email: 'ana@ejemplo.com', password: 'mal' } }), (e) => e.status === 401);
  st.staff.push({ id: 1, email: 'a@a.com', name: 'A', role: 'admin', password_hash: 'x$clave1234' });
  const s = await handle(st, env, { method: 'POST', path: '/api/account/login', query: {}, body: { email: 'a@a.com', password: 'clave1234' } });
  assert.equal(s.session.staff_id, 1);
});

test('recuperar contraseña por email (clienta y equipo)', async () => {
  const st = seedState(), env = makeEnv();
  st.customers = [{ id: 1, name: 'Ana', email: 'ana@ejemplo.com', phone: '', password_hash: 'x$vieja1234' }];
  const acct = (path, body, method = 'POST') => handle(st, env, { method, path, query: {}, body });
  assert.deepEqual((await acct('/api/account/forgot', { email: 'nadie@ejemplo.com' })).body, { ok: true });
  assert.equal(env.sent.length, 0);
  await acct('/api/account/forgot', { email: 'ana@ejemplo.com' });
  const link = env.sent.at(-1).html.match(/#clave\/([A-Za-z0-9]+)/)[1];
  const r = await acct('/api/account/reset', { token: link, password: 'nueva12345' });
  assert.equal(r.customerSession.customer_id, 1);
  assert.equal(st.customers[0].password_hash, 'x$nueva12345');
  await assert.rejects(acct('/api/account/reset', { token: link, password: 'otra123456' }), (e) => e.status === 410);
  st.staff.push({ id: 1, email: 'a@a.com', name: 'A', role: 'admin', password_hash: 'x$x' });
  await acct('/api/account/forgot', { email: 'a@a.com' });
  const t2 = env.sent.at(-1).html.match(/#clave\/([A-Za-z0-9]+)/)[1];
  env.advance(61 * 60e3);
  await assert.rejects(acct('/api/account/reset', { token: t2, password: 'clavelarga1' }), (e) => e.status === 410);
});

test('CRM: ficha de clienta, notas y la cuenta recuerda la última visita', async () => {
  const st = seedState(), env = makeEnv();
  const staff = { id: 1, name: 'Recepción', role: 'staff' };
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '10:00', ...who, notes: 'Presión suave' });
  await call(st, env, 'POST', '/api/pay/simulate', { kind: 'booking', token: r.booking.token, result: 'approved' });
  const id = st.bookings[0].id;
  env.advance(3 * 864e5);
  await call(st, env, 'PATCH', '/api/admin/bookings/' + id, { status: 'completed' }, staff);
  const list = await call(st, env, 'GET', '/api/admin/clients', undefined, staff);
  assert.equal(list.summary.total, 1);
  const c = list.clients[0];
  assert.equal(c.key, 'ana@ejemplo.com');
  assert.equal(c.visits, 1);
  assert.equal(c.spent, 60000);
  assert.equal(c.lastService, st.bookings[0].service_name);
  const saved = await call(st, env, 'PATCH', '/api/admin/clients/ficha', { key: c.key, notes: 'Le gusta la lavanda', tags: ['VIP'], birthday: '1990-11-20' }, staff);
  assert.equal(saved.crm.notes, 'Le gusta la lavanda');
  assert.deepEqual(saved.crm.tags, ['VIP']);
  assert.equal(saved.crm.updated_by, 'Recepción');
  assert.equal((await call(st, env, 'GET', '/api/admin/clients?segment=birthday', undefined, staff)).clients.length, 1);
  assert.equal((await call(st, env, 'GET', '/api/admin/clients?tag=VIP', undefined, staff)).clients.length, 1);
  // La clienta crea su cuenta con el mismo email: ve su última visita y lo que contó
  const acc = await call(st, env, 'POST', '/api/account/register', { name: 'Ana Prueba', email: 'ana@ejemplo.com', phone: '221 555 1234', password: 'clave-segura' });
  assert.equal(acc.stats.visits, 1);
  assert.equal(acc.stats.lastVisit.service_name, st.bookings[0].service_name);
  assert.equal(acc.stats.lastNotes, 'Presión suave');
});

test('reserva con varios servicios: una sola seña, no se superponen y se cancelan juntos', async () => {
  const st = seedState(), env = makeEnv();
  const mani = st.services.find((s) => s.slug === 'esmaltado-semipermanente');
  await assert.rejects(call(st, env, 'POST', '/api/bookings', { items: [{ service_id: 1, date: '2026-11-04', time: '10:00' }, { service_id: mani.id, date: '2026-11-04', time: '10:30' }], ...who }), (e) => e.status === 409);
  const r = await call(st, env, 'POST', '/api/bookings', { items: [{ service_id: 1, date: '2026-11-04', time: '10:00' }, { service_id: mani.id, date: '2026-11-04', time: '11:00' }], ...who });
  assert.equal(r.booking.items.length, 2);
  assert.equal(r.booking.price, 60000 + 20000);
  assert.equal(r.booking.deposit_due, 10000 + 10000);
  assert.equal(st.bookings[0].group, st.bookings[1].group);
  const p = await call(st, env, 'POST', '/api/pay/simulate', { kind: 'booking', token: r.booking.token });
  assert.equal(p.booking.status, 'confirmed');
  assert.deepEqual(st.bookings.map((b) => b.deposit_paid), [10000, 10000]);
  assert.equal(env.sent.filter((m) => m.template === 'booking_confirmed').length, 1); // un solo email para toda la reserva
  await call(st, env, 'POST', `/api/bookings/${r.booking.token}/cancel`, {});
  assert.deepEqual(st.bookings.map((b) => b.status), ['cancelled', 'cancelled']);
});

test('transferencia: queda guardado, la clienta avisa y la administración confirma', async () => {
  const st = seedState(), env = makeEnv();
  st.settings.pay = { ...st.settings.pay, alias: 'casa.samadhi.spa', holder: 'Casa Samadhi' };
  st.settings.booking.staffEmails = 'equipo@ejemplo.com';
  const admin = { id: 1, email: 'a@a.com', name: 'Admin', role: 'admin', password_hash: 'x$x' }; st.staff.push(admin);
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '10:00', ...who, pay_method: 'transfer' });
  assert.equal(r.booking.status, 'pending_transfer');
  assert.equal(r.booking.transfer.alias, 'casa.samadhi.spa');
  assert.equal(r.booking.transfer.amount, 10000);
  assert.ok(env.sent.some((m) => m.template === 'booking_transfer' && m.to === 'ana@ejemplo.com' && m.html.includes('casa.samadhi.spa')));
  assert.ok(env.sent.some((m) => m.template === 'staff_transfer' && m.to === 'equipo@ejemplo.com'));
  env.advance(2 * 3600e3); await tick(st, env);
  assert.equal(st.bookings[0].status, 'pending_transfer'); // se guarda 12 h, no 30 min
  assert.ok(!slotsFor(st, env, st.services[0], '2026-11-04').includes('10:00'));
  await call(st, env, 'POST', `/api/bookings/${r.booking.token}/transfer-sent`, { note: 'Desde Banco Provincia' });
  assert.ok(env.sent.filter((m) => m.template === 'staff_transfer').length === 2);
  const d = await call(st, env, 'GET', '/api/admin/dashboard', undefined, admin);
  assert.equal(d.transfers.length, 1);
  await call(st, env, 'PATCH', '/api/admin/bookings/' + st.bookings[0].id, { transfer: 'confirm' }, admin);
  assert.equal(st.bookings[0].status, 'confirmed');
  assert.equal(st.bookings[0].deposit_paid, 10000);
  assert.ok(env.sent.some((m) => m.template === 'booking_confirmed'));
  assert.ok(st.audit.some((a) => a.user === 'Admin' && a.action.includes('Confirmó la transferencia')));
});

test('asesoras: se asignan solas, ven solo lo suyo, pueden cancelar y cobran su comisión', async () => {
  const st = bare(), env = makeEnv();
  const admin = { id: 1, email: 'a@a.com', name: 'Admin', role: 'admin', password_hash: 'x$x' }; st.staff.push(admin); st.ids.staff = 1;
  const adm = (m, p, b) => call(st, env, m, '/api/admin' + p, b, admin);
  const ana = (await adm('POST', '/pros', { name: 'Ana Gómez', email: 'ana.pro@ejemplo.com', password: 'clave-de-ana', services: [1, 2, 3], pay: { type: 'comision', percent: 40 } })).pro;
  const sol = (await adm('POST', '/pros', { name: 'Sol Ruiz', services: [1], pay: { type: 'basico_comision', percent: 20, base: 300000 } })).pro;
  assert.equal(sol.has_access, false);
  // Dos turnos a la misma hora: una asesora cada uno. Un tercero ya no entra.
  const b1 = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '10:00', ...who });
  const b2 = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '10:00', ...who, email: 'otra@ejemplo.com' }).catch((e) => e);
  assert.equal(b2.status, 409); // la sala de head spa tiene capacidad 1
  st.settings.resources.find((r) => r.key === 'headspa').capacity = 3;
  const b3 = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '10:00', ...who, email: 'otra@ejemplo.com' });
  assert.notEqual(st.bookings[0].pro_id, st.bookings[1].pro_id);
  await assert.rejects(call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '10:00', ...who }), (e) => e.status === 409);
  for (const b of [b1, b3]) await call(st, env, 'POST', '/api/pay/simulate', { kind: 'booking', token: b.booking.token });
  // Ana entra con su usuario: ve solo lo suyo y no puede entrar a la configuración.
  const anaUser = st.staff.find((u) => u.id === ana.id);
  const proCall = (m, p, b) => call(st, env, m, '/api/admin' + p, b, anaUser);
  const mine = await proCall('GET', '/bookings');
  assert.ok(mine.bookings.every((b) => b.pro_id === ana.id) && mine.bookings.length === 1);
  assert.equal(mine.bookings[0].email, undefined);
  await assert.rejects(proCall('GET', '/settings'), (e) => e.status === 403);
  // Ve solo sus clientas (las que atendió o va a atender), no las de otras asesoras.
  const pc = await proCall('GET', '/clients');
  assert.ok(pc.clients.length >= 1);
  assert.ok(pc.clients.every((c) => st.bookings.some((b) => b.pro_id === ana.id && (b.email || '').toLowerCase() === c.key)));
  const ajena = st.bookings.find((b) => b.pro_id !== ana.id && b.email && !st.bookings.some((x) => x.pro_id === ana.id && x.email === b.email));
  if (ajena) await assert.rejects(proCall('GET', '/clients/ficha?key=' + encodeURIComponent(ajena.email)), (e) => e.status === 404);
  const other = st.bookings.find((b) => b.pro_id !== ana.id);
  await assert.rejects(proCall('GET', '/bookings/' + other.id), (e) => e.status === 404);
  await assert.rejects(proCall('PATCH', '/bookings/' + mine.bookings[0].id, { status: 'completed' }), (e) => e.status === 403);
  // Comisiones: 40% de 60.000 para Ana; básico + 20% para Sol.
  const c = await proCall('GET', '/commissions?month=2026-11');
  assert.equal(c.upcoming, 24000);
  env.advance(3 * 864e5); await tick(st, env);
  const c2 = await proCall('GET', '/commissions?month=2026-11');
  assert.equal(c2.earned, 24000);
  const list = await adm('GET', '/pros?month=2026-11');
  const solRow = list.pros.find((p) => p.id === sol.id);
  assert.equal(solRow.month.total, 300000 + 12000);
  // Si cambia el porcentaje, lo ya realizado queda con el de ese momento.
  await adm('PATCH', '/pros/' + ana.id, { pay: { type: 'comision', percent: 50 } });
  assert.equal((await proCall('GET', '/commissions?month=2026-11')).earned, 24000);
  // Cancelar un turno propio queda registrado con el motivo.
  const b4 = await call(st, env, 'POST', '/api/bookings', { service_id: 2, date: '2026-11-10', time: '15:00', ...who });
  await call(st, env, 'POST', '/api/pay/simulate', { kind: 'booking', token: b4.booking.token });
  const id4 = st.bookings.at(-1).id;
  await assert.rejects(proCall('PATCH', '/bookings/' + id4, { status: 'cancelled' }), (e) => e.status === 422);
  await proCall('PATCH', '/bookings/' + id4, { status: 'cancelled', reason: 'Estoy enferma' });
  assert.equal(st.bookings.at(-1).status, 'cancelled');
  const log = await adm('GET', '/audit?user=' + ana.id);
  assert.ok(log.audit.some((a) => a.action.includes('Canceló el turno') && a.action.includes('Estoy enferma')));
  assert.ok((await adm('GET', '/audit')).audit.some((a) => a.user === 'Admin' && a.action.includes('Creó la asesora Ana Gómez')));
});

test('transferencia: se guarda hasta 1 hora antes del turno y no se ofrece para turnos muy cercanos', async () => {
  const st = seedState(), env = makeEnv(); // martes 9:00
  st.settings.pay = { ...st.settings.pay, alias: 'casa.samadhi.spa' };
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-03', time: '17:00', ...who, pay_method: 'transfer' });
  assert.equal(r.booking.hold_until, new Date(Date.UTC(2026, 10, 3, 19, 0)).toISOString()); // 16:00 en Argentina
  st.settings.booking.minNoticeHours = 0;
  await assert.rejects(call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-03', time: '10:00', ...who, pay_method: 'transfer', email: 'otra@ejemplo.com' }), (e) => e.status === 422);
  assert.equal(st.bookings.length, 1);
});

test('migración de la carta de manicuría: actualiza, suma y saca servicios sin perder ids ni turnos', async () => {
  const st = bare(), env = makeEnv();
  // Estado viejo: la carta de octubre.
  st.services = st.services.filter((s) => s.category !== 'manicuria');
  const old = [['esmaltado-semipermanente', 'Esmaltado semipermanente', 16000], ['esmaltado-tradicional', 'Esmaltado tradicional', 10000], ['soft-gel-sencillo', 'Soft gel', 25000], ['soft-gel-complejo', 'Soft gel', 30000], ['retirado-semi-capping', 'Retirado de semi o capping', 5000]];
  for (const [slug, name, price] of old) st.services.push({ id: ++st.ids.service, position: st.services.length, slug, name, price, category: 'manicuria', resource: 'manicuria', mode: 'online', duration: 60, visible: true, tag: '', short: '', includes: [], image: '', days: [], whatsapp: '' });
  const semi = st.services.find((s) => s.slug === 'esmaltado-semipermanente'), trad = st.services.find((s) => s.slug === 'esmaltado-tradicional');
  st.bookings.push({ id: 1, service_id: trad.id, status: 'confirmed', start: '2026-11-10 10:00', duration: 45, resource: 'manicuria' });
  st.staff.push({ id: 1, role: 'pro', name: 'Sol', services: [semi.id, trad.id] });
  st.meta.migrations = st.meta.migrations.filter((k) => k !== 'manicuria-carta-2026-11');
  const site = await call(st, env, 'GET', '/api/site');
  const mani = site.services.filter((s) => s.category === 'manicuria');
  assert.deepEqual(mani.map((s) => s.name), ['Semipermanente', 'Soft gel', 'Dipping', 'Belleza de pies', 'Combo manos y pies', 'Pedicuría', 'Retirado de esmalte']);
  assert.equal(mani[0].id, semi.id);
  assert.equal(mani[0].price, 20000); assert.equal(mani[0].price_transfer, null); // el precio con transferencia se calcula con el descuento
  assert.ok(st.services.find((s) => s.id === trad.id && !s.visible), 'con turnos por delante se oculta');
  assert.ok(!st.services.some((s) => s.slug === 'soft-gel-complejo'));
  assert.ok(mani.every((s) => st.staff.find((u) => u.name === 'Sol').services.includes(s.id)), 'la manicura queda asignada a la carta nueva');
});

test('migración de rituales y terraza: precios nuevos, sin coworking ni salón para alquilar', async () => {
  const st = seedState(), env = makeEnv();
  const esencial = st.services.find((s) => s.slug === 'ritual-esencial'), alq = st.services.find((s) => s.slug === 'alquiler-del-espacio');
  Object.assign(esencial, { price: 55000 });
  Object.assign(alq, { name: 'Alquiler del espacio', includes: ['Talleres, clases, meriendas, reuniones y coworking'], image: 'media/espacio-taller.webp' });
  st.settings.giftcards.amounts = [45000, 55000, 80000, 100000];
  st.settings.content.faq.find((f) => f.q === '¿Hacen eventos privados?').a = 'meriendas, reuniones, talleres y coworking';
  st.meta.migrations = st.meta.migrations.filter((k) => k !== 'rituales-terraza-2026-11');
  const site = await call(st, env, 'GET', '/api/site');
  const svc = (slug) => site.services.find((s) => s.slug === slug);
  assert.equal(svc('ritual-esencial').price, 60000);
  assert.equal(svc('ritual-profundo').price, 90000);
  assert.equal(svc('alquiler-del-espacio').name, 'Alquiler de la terraza');
  assert.equal(svc('alquiler-del-espacio').image, '');
  assert.deepEqual(st.settings.giftcards.amounts, [45000, 60000, 90000, 100000]);
  assert.ok(!JSON.stringify(site).toLowerCase().includes('coworking'));
});

test('asesoras de la casa: Trinidad en head spa, también en estados guardados; manicuría sin asesora queda sin asignar', async () => {
  const st = seedState(), env = makeEnv();
  const pro = (n) => st.staff.find((u) => u.role === 'pro' && u.name === n);
  const ids = (cat) => st.services.filter((s) => s.category === cat && s.mode !== 'menu').map((s) => s.id).sort();
  assert.deepEqual([...pro('Trinidad').services].sort(), ids('rituales'));
  assert.equal(pro('Belén'), undefined);
  // La reserva se asigna sola a quien corresponde.
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: st.services.find((s) => s.slug === 'dipping').id, date: '2026-11-04', time: '10:00', ...who });
  assert.equal(st.bookings.find((b) => b.token === r.booking.token).pro_id, null);
  // Estado guardado sin asesoras: la migración las suma una sola vez.
  const old = bare(); old.meta.migrations = old.meta.migrations.filter((k) => k !== 'profesionales-2026-11');
  await call(old, env, 'GET', '/api/site');
  await call(old, env, 'GET', '/api/site');
  assert.equal(old.staff.filter((u) => u.role === 'pro').length, 1);
  assert.ok(old.staff.find((u) => u.name === 'Trinidad').services.length === 2);
});

test('trabajos (antes y después): ejemplos en manicuría, se suben, se ordenan y se borran', async () => {
  const st = bare(), env = { ...makeEnv(), saveImage: async (d, p) => `uploads/${p}-${d.length}.webp`, deleted: [] };
  env.deleteImage = async (f) => env.deleted.push(f);
  const admin = { id: 1, email: 'a@a.com', name: 'Admin', role: 'admin', password_hash: 'x$x' }; st.staff.push(admin); st.ids.staff = 1;
  const site = await call(st, env, 'GET', '/api/site');
  const semi = site.services.find((s) => s.slug === 'esmaltado-semipermanente');
  assert.equal(semi.works.length, 2);
  assert.ok(site.site.worksBefore.endsWith('antes.webp'));
  const img = 'data:image/webp;base64,AAAA';
  const r = await call(st, env, 'POST', `/api/admin/services/${semi.id}/works`, { after: img }, admin);
  assert.equal(r.service.works.length, 3);
  assert.equal(r.service.works[0].after, 'uploads/despues-27.webp'); // el más nuevo, primero
  assert.equal(r.service.works[0].before, '');
  // La web muestra hasta 8.
  for (let i = 0; i < 7; i++) await call(st, env, 'POST', `/api/admin/services/${semi.id}/works`, { after: img }, admin);
  assert.equal((await call(st, env, 'GET', '/api/site')).services.find((s) => s.id === semi.id).works.length, 8);
  const del = await call(st, env, 'DELETE', `/api/admin/services/${semi.id}/works/${r.service.works[0].id}`, undefined, admin);
  assert.equal(del.service.works.length, 9);
  assert.deepEqual(env.deleted, ['uploads/despues-27.webp']);
  const before = await call(st, env, 'PUT', '/api/admin/works-before', { image: img }, admin);
  assert.equal(st.settings.site.worksBefore, before.worksBefore);
});

test('migraciones: trabajos de ejemplo y sin masoterapia en estados guardados', async () => {
  const st = bare(), env = makeEnv();
  // Estado viejo: sin foto de antes, sin trabajos y con la masoterapia.
  delete st.settings.site.worksBefore;
  for (const s of st.services) s.works = [];
  st.services.push({ id: ++st.ids.service, slug: 'masoterapia-relajante', category: 'rituales', resource: 'headspa', mode: 'online', name: 'Masoterapia relajante', duration: 60, price: 45000, visible: true, position: 99, works: [] });
  st.meta.migrations = st.meta.migrations.filter((k) => !['trabajos-2026-11', 'sin-masoterapia-2026-11'].includes(k));
  const site = await call(st, env, 'GET', '/api/site');
  assert.ok(site.site.worksBefore.endsWith('antes.webp'));
  assert.equal(site.services.find((s) => s.slug === 'esmaltado-semipermanente').works.length, 2);
  assert.ok(!st.services.some((s) => s.slug === 'masoterapia-relajante'));
  assert.ok(!seedState().services.some((s) => s.slug === 'masoterapia-relajante'));
  assert.ok(['trabajos-2026-11', 'sin-masoterapia-2026-11'].every((k) => st.meta.migrations.includes(k)));
});

test('sin tarot ni sección Terapias, también en estados guardados', async () => {
  assert.ok(!seedState().services.some((s) => s.slug === 'tarot-y-oraculo'));
  assert.ok(!seedState().settings.categories.some((c) => c.key === 'terapias'));
  const st = bare(), env = makeEnv();
  st.settings.categories.push({ key: 'terapias', name: 'Terapias', title: 'Terapias holísticas', intro: '' });
  st.services.push({ id: ++st.ids.service, slug: 'tarot-y-oraculo', category: 'terapias', resource: 'terapias', mode: 'whatsapp', name: 'Tarot y oráculo', duration: 45, price: null, visible: true, position: 50 });
  st.settings.site.announcement = 'Head spa · Manicuría · Terapias · Cafetería — Calle 47 N° 679, La Plata';
  st.meta.migrations = st.meta.migrations.filter((k) => k !== 'sin-tarot-2026-11');
  const site = await call(st, env, 'GET', '/api/site');
  assert.ok(!site.services.some((s) => s.slug === 'tarot-y-oraculo'));
  assert.ok(!site.categories.some((c) => c.key === 'terapias'));
  assert.ok(!site.site.announcement.includes('Terapias'));
});

test('un solo WhatsApp en toda la web', async () => {
  const st = bare(), env = makeEnv();
  Object.assign(st.settings.site, { ritualsWhatsapp: '11 4928-2503', eventsWhatsapp: '221 000-0000' });
  st.services[0].whatsapp = '11 1111-1111';
  st.meta.migrations = st.meta.migrations.filter((k) => k !== 'un-whatsapp-2026-11');
  const site = await call(st, env, 'GET', '/api/site');
  assert.equal(site.site.ritualsWhatsapp, '');
  assert.equal(site.site.eventsWhatsapp, '');
  assert.ok(site.services.every((s) => s.whatsapp === undefined));
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: st.services[0].id, date: '2026-11-04', time: '10:00', ...who });
  assert.equal(r.booking.whatsapp, st.settings.site.whatsapp);
});

test('la clienta cambia su turno desde el link y lo agrega al calendario', async () => {
  const st = bare(), env = makeEnv();
  const svc = st.services.find((s) => s.slug === 'ritual-esencial');
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: svc.id, date: '2026-11-05', time: '10:00', ...who });
  await call(st, env, 'POST', '/api/pay/simulate', { kind: 'booking', token: r.booking.token, result: 'approved' });
  let b = (await call(st, env, 'GET', '/api/bookings/' + r.booking.token)).booking;
  assert.equal(b.can_reschedule, true);
  assert.ok(b.calendar.google.startsWith('https://calendar.google.com/calendar/render?action=TEMPLATE'));
  assert.ok(b.calendar.google.includes('dates=20261105T130000Z/20261105T140000Z')); // 10 h en La Plata = 13 h UTC
  assert.ok(b.calendar.ics.endsWith(`/api/bookings/${r.booking.token}/calendar.ics`));
  // Disponibilidad sin contar su propio turno: el mismo día a las 10:30 aparece libre.
  const av = await call(st, env, 'GET', `/api/availability?service=${svc.id}&from=2026-11-05&days=1&ignore=${r.booking.token}`);
  assert.ok(av.days[0].slots.includes('10:30'));
  env.sent.length = 0;
  b = (await call(st, env, 'POST', `/api/bookings/${r.booking.token}/reschedule`, { date: '2026-11-06', time: '11:00' })).booking;
  assert.equal(b.start, '2026-11-06 11:00');
  assert.ok(env.sent.some((m) => m.template === 'booking_rescheduled' && m.to === who.email && m.html.includes('calendar.google.com')));
  assert.ok(st.bookings[0].history.some((h) => h.text.includes('La clienta cambió el turno')));
  // Un horario ocupado no se puede tomar.
  await call(st, env, 'POST', '/api/bookings', { service_id: svc.id, date: '2026-11-07', time: '10:00', ...who, email: 'otra@ejemplo.com' });
  await assert.rejects(call(st, env, 'POST', `/api/bookings/${r.booking.token}/reschedule`, { date: '2026-11-07', time: '10:00' }), (e) => e.status === 409);
  // El .ics y el email de confirmación con el link para cambiarlo.
  const { bookingIcs } = await import('../server/core/spa-core.js');
  const ics = bookingIcs(st, env, st.bookings[0]);
  assert.ok(ics.includes('DTSTART:20261106T140000Z') && ics.includes('BEGIN:VALARM'));
  // Con menos de las horas de cancelación, ya no se puede cambiar.
  env.advance(3 * 864e5);
  assert.equal((await call(st, env, 'GET', '/api/bookings/' + r.booking.token)).booking.can_reschedule, false);
});

test('roles: web master, administración, recepción y asesora de belleza', async () => {
  const st = seedState(), env = makeEnv();
  const wm = st.staff.find((u) => u.role === 'webmaster');
  assert.equal(wm.email, 'diana@nifty-agency.com');
  assert.equal(wm.password_hash, null); // la define con "¿Olvidaste tu contraseña?"
  // Sin contraseña no entra.
  await assert.rejects(call(st, env, 'POST', '/api/account/login', { email: wm.email, password: 'cualquier-cosa' }), (e) => e.status === 401);
  wm.password_hash = 'x$clave-web-master';
  const admin = { id: 900, email: 'adm@ejemplo.com', name: 'Adm', role: 'admin', password_hash: 'x$x' }; st.staff.push(admin);
  // El web master tiene los permisos de administración.
  assert.ok((await call(st, env, 'GET', '/api/admin/users', undefined, wm)).roles.webmaster);
  // Administración crea usuarios de cada rol, salvo web master.
  const roles = (await call(st, env, 'GET', '/api/admin/users', undefined, admin)).roles;
  assert.deepEqual(Object.keys(roles), ['admin', 'staff', 'pro']);
  await assert.rejects(call(st, env, 'POST', '/api/admin/users', { email: 'otro@ejemplo.com', password: 'clave-larga-1', role: 'webmaster' }, admin), (e) => e.status === 422);
  const ase = (await call(st, env, 'POST', '/api/admin/users', { name: 'Sofía', email: 'sofia@ejemplo.com', password: 'clave-larga-1', role: 'pro' }, admin)).user;
  assert.equal(ase.role_label, 'Asesora de belleza');
  assert.ok(st.staff.find((u) => u.id === ase.id).services);
  // Solo un web master quita a otro web master.
  await assert.rejects(call(st, env, 'DELETE', '/api/admin/users/' + wm.id, undefined, admin), (e) => e.status === 403);
  const wm2 = (await call(st, env, 'POST', '/api/admin/users', { email: 'otro.wm@ejemplo.com', password: 'clave-larga-1', role: 'webmaster' }, wm)).user;
  assert.equal(wm2.role, 'webmaster');
  // Recepción no entra a Usuarios.
  await assert.rejects(call(st, env, 'GET', '/api/admin/users', undefined, { id: 901, role: 'staff', name: 'R', password_hash: 'x$x' }), (e) => e.status === 403 || e.status === 401);
});

test('CRM: alta de clienta, datos, dónde vive, fotos de antes y después y lo que carga ella', async () => {
  const st = bare(), env = { ...makeEnv(), saveImage: async (d, p) => `uploads/${p}-${d.length}.webp`, deleteImage: async () => {} };
  const admin = { id: 1, email: 'a@a.com', name: 'Admin', role: 'admin', password_hash: 'x$x' }; st.staff.push(admin); st.ids.staff = 1;
  const adm = (m, p, b) => call(st, env, m, '/api/admin' + p, b, admin);
  const r = await adm('POST', '/clients', { name: 'Marta López', phone: '221 555 7788', email: 'marta@ejemplo.com', birthday: '1988-03-14', address: 'City Bell' });
  assert.equal(r.client.key, 'marta@ejemplo.com');
  assert.equal(r.crm.address, 'City Bell');
  await assert.rejects(adm('POST', '/clients', { name: 'Marta Otra', email: 'marta@ejemplo.com' }), (e) => e.status === 409);
  // Aparece en la lista aunque no tenga turnos, y se busca por dónde vive.
  assert.equal((await adm('GET', '/clients?q=city bell')).clients.length, 1);
  // Se editan los datos sin perder nada.
  await adm('PATCH', '/clients/ficha', { key: 'marta@ejemplo.com', name: 'Marta B. López', address: 'Gonnet', notes: 'Le gusta el té' });
  const img = 'data:image/webp;base64,AAAA';
  let d = await adm('POST', '/clients/photos', { key: 'marta@ejemplo.com', after: img, before: img, note: 'Soft gel nude' });
  assert.equal(d.crm.photos.length, 1);
  assert.equal(d.crm.name, 'Marta B. López');
  assert.equal(d.crm.address, 'Gonnet');
  assert.equal(d.crm.notes, 'Le gusta el té');
  d = await adm('DELETE', '/clients/photos', { key: 'marta@ejemplo.com', id: d.crm.photos[0].id });
  assert.equal(d.crm.photos.length, 0);
  // La clienta con cuenta carga su cumpleaños y dónde vive: queda en la ficha.
  const reg = await handle(st, env, { method: 'POST', path: '/api/account/register', query: {}, body: { name: 'Ana Prueba', email: 'ana@ejemplo.com', phone: '221 555 1234', password: 'claveclave' } });
  const customer = st.customers.find((c) => c.id === reg.customerSession.customer_id);
  await handle(st, env, { method: 'PATCH', path: '/api/account/me', query: {}, body: { birthday: '1992-07-01', address: 'La Plata centro' }, customer });
  const f = await adm('GET', '/clients/ficha?key=ana@ejemplo.com');
  assert.equal(f.crm.birthday, '1992-07-01');
  assert.equal(f.crm.address, 'La Plata centro');
});

test('caja: facturación del día, cobro del saldo, egresos y cierre de caja', async () => {
  const st = bare(), env = makeEnv();
  const admin = { id: 1, email: 'a@a.com', name: 'Admin', role: 'admin', password_hash: 'x$x' }; st.staff.push(admin); st.ids.staff = 1;
  const rec = { id: 2, email: 'r@a.com', name: 'Recepción', role: 'staff', password_hash: 'x$x' }; st.staff.push(rec); st.ids.staff = 2;
  const adm = (m, p, b, who = admin) => call(st, env, m, '/api/admin' + p, b, who);
  // Una seña pagada online hoy (3/11) entra sola en la facturación.
  const svc = st.services.find((s) => s.slug === 'ritual-esencial');
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: svc.id, date: '2026-11-03', time: '15:00', ...who });
  await call(st, env, 'POST', '/api/pay/simulate', { kind: 'booking', token: r.booking.token, result: 'approved' });
  let c = await adm('GET', '/cash?date=2026-11-03');
  assert.equal(c.income, 10000);
  assert.equal(c.byMethod.mercadopago.in, 10000);
  assert.equal(c.pending[0].rest, 50000); // saldo por cobrar en la casa
  // Recepción cobra el saldo en efectivo y carga un egreso.
  c = await adm('POST', '/cash/moves', { date: '2026-11-03', type: 'in', method: 'efectivo', amount: 50000, booking_id: st.bookings[0].id }, rec);
  assert.equal(c.pending.length, 0);
  c = await adm('POST', '/cash/moves', { date: '2026-11-03', type: 'out', method: 'efectivo', amount: 5000, concept: 'Insumos' }, rec);
  assert.equal(c.income, 60000);
  assert.equal(c.expenses, 5000);
  assert.equal(c.cash.expected, 45000);
  await assert.rejects(adm('POST', '/cash/moves', { type: 'in', method: 'efectivo', amount: 100 }, rec), (e) => e.status === 422); // sin concepto
  // Cierre: faltan $1.000, se retiran $38.000 y quedan $6.000 de fondo para mañana.
  c = await adm('POST', '/cash/close', { date: '2026-11-03', counted: 44000, withdrawn: 38000 }, rec);
  assert.equal(c.closing.diff, -1000);
  assert.equal(c.closing.leaves, 6000);
  await assert.rejects(adm('POST', '/cash/moves', { date: '2026-11-03', type: 'in', method: 'efectivo', amount: 100, concept: 'x' }, rec), (e) => e.status === 409);
  assert.equal((await adm('GET', '/cash?date=2026-11-04')).cash.opening, 6000);
  // Solo administración reabre.
  await assert.rejects(adm('POST', '/cash/reopen', { date: '2026-11-03' }, rec), (e) => e.status === 403);
  c = await adm('POST', '/cash/reopen', { date: '2026-11-03' });
  assert.equal(c.closing, null);
  const g = await adm('GET', '/cash?date=2026-11-03');
  assert.ok(g.billing.length === 14 && g.billing[0].income === 60000);
});

test('Trinidad con 40% de comisión, también en estados guardados', async () => {
  const pct = (st, n) => st.staff.find((u) => u.name === n).pay.percent;
  const st = seedState();
  assert.equal(pct(st, 'Trinidad'), 40);
  const old = seedState(), env = makeEnv();
  for (const u of old.staff.filter((x) => x.role === 'pro')) u.pay = { type: 'comision', percent: 0, base: 0 };
  old.meta.migrations = old.meta.migrations.filter((k) => k !== 'comision-asesoras-2026-11');
  await call(old, env, 'GET', '/api/site');
  assert.equal(pct(old, 'Trinidad'), 40);
});

test('ganancias y pérdidas: mes a mes con turnos, clientas, ingresos, egresos y comisiones', async () => {
  const st = bare(), env = makeEnv();
  const admin = { id: 1, email: 'a@a.com', name: 'Admin', role: 'admin', password_hash: 'x$x' }; st.staff.push(admin); st.ids.staff = 1;
  const pro = { id: 2, name: 'Tri', role: 'pro', active: true, services: [], pay: { type: 'comision', percent: 40, base: 0 } }; st.staff.push(pro);
  const adm = (m, p, b, who = admin) => call(st, env, m, '/api/admin' + p, b, who);
  const svc = st.services.find((s) => s.slug === 'ritual-esencial');
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: svc.id, date: '2026-11-04', time: '10:00', ...who });
  await call(st, env, 'POST', '/api/pay/simulate', { kind: 'booking', token: r.booking.token, result: 'approved' });
  Object.assign(st.bookings[0], { status: 'completed', pro_id: pro.id, pro_name: pro.name });
  await adm('POST', '/cash/moves', { date: '2026-11-03', type: 'in', method: 'efectivo', amount: 50000, booking_id: st.bookings[0].id });
  await adm('POST', '/cash/moves', { date: '2026-11-03', type: 'out', method: 'efectivo', amount: 5000, concept: 'Insumos' });
  const p = await adm('GET', '/pnl?months=3');
  const nov = p.months.find((m) => m.month === '2026-11');
  assert.equal(p.months.length, 3);
  assert.equal(nov.bookings, 1);
  assert.equal(nov.clients, 1);
  assert.equal(nov.turnover, 60000);
  assert.equal(nov.income, 10000 + 50000);
  assert.equal(nov.expenses, 5000);
  assert.equal(nov.commissions, 24000);
  assert.equal(nov.result, 60000 - 5000 - 24000);
  assert.equal(p.total.result, nov.result);
  // Recepción no lo ve.
  await assert.rejects(adm('GET', '/pnl', undefined, { id: 3, role: 'staff', name: 'R', password_hash: 'x$x' }), (e) => e.status === 403 || e.status === 401);
});

test('horario de cada asesora: sus días y franjas, sus días libres y los turnos que quedan afuera', async () => {
  const st = seedState(), env = makeEnv(); // martes 3/11/2026
  const admin = { id: 900, email: 'a@a.com', name: 'Admin', role: 'admin', password_hash: 'x$x' }; st.staff.push(admin);
  const tri = st.staff.find((u) => u.name === 'Trinidad'); tri.password_hash = 'x$x';
  const svc = st.services.find((s) => s.slug === 'ritual-esencial');
  const slots = (date) => call(st, env, 'GET', `/api/availability?service=${svc.id}&from=${date}&days=1`).then((r) => r.days[0].slots);
  // Por defecto sigue el horario de la casa (10 a 19).
  assert.ok((await slots('2026-11-05')).includes('10:00'));
  // Un turno el jueves a las 11 con Trinidad.
  await call(st, env, 'POST', '/api/bookings', { service_id: svc.id, date: '2026-11-05', time: '11:00', ...who });
  await call(st, env, 'POST', '/api/pay/simulate', { kind: 'booking', token: st.bookings[0].token, result: 'approved' });
  // Ella misma carga su horario: martes a sábado de 14 a 19 (el jueves a la mañana ya no está).
  const me = (m, p, b) => call(st, env, m, '/api/admin' + p, b, tri);
  const week = { 0: [], 1: [], 2: [{ from: '14:00', to: '19:00' }], 3: [{ from: '14:00', to: '19:00' }], 4: [{ from: '14:00', to: '19:00' }], 5: [{ from: '14:00', to: '19:00' }], 6: [{ from: '14:00', to: '19:00' }] };
  let r = await me('PUT', '/schedule', { follows: false, week });
  assert.equal(r.follows, false);
  assert.equal(r.conflicts.length, 1); // el turno del jueves 11 h quedó afuera: hay que reprogramarlo
  const thu = await slots('2026-11-05');
  assert.ok(!thu.includes('10:00') && thu.includes('14:00') && !thu.includes('18:30'));
  assert.equal((await slots('2026-11-09')).length, 0); // lunes: no trabaja
  // Día libre el viernes.
  r = await me('POST', '/schedule/timeoff', { date: '2026-11-06', reason: 'Turno médico' });
  assert.equal(r.timeoff.length, 1);
  assert.equal((await slots('2026-11-06')).length, 0);
  // Los días libres de las asesoras no se mezclan con los bloqueos de la casa.
  const bl = await call(st, env, 'GET', '/api/admin/blocks', undefined, admin);
  assert.equal(bl.blocks.length, 0);
  assert.equal(bl.pros.find((p) => p.name === 'Trinidad').timeoff, 1);
  // Administración lo edita desde su ficha: vuelve al horario de la casa.
  r = await call(st, env, 'PUT', `/api/admin/pros/${tri.id}/schedule`, { follows: true }, admin);
  assert.equal(r.follows, true);
  assert.equal(r.conflicts.length, 0);
  // El día libre sigue: se quita.
  r = await call(st, env, 'DELETE', `/api/admin/pros/${tri.id}/schedule/timeoff/${r.timeoff[0].id}`, undefined, admin);
  assert.equal(r.timeoff.length, 0);
  assert.ok((await slots('2026-11-06')).includes('10:00'));
});

test('Nifty: arma el lote sin datos personales, con el canal; reintenta si falla; el comprobante queda en el turno', async () => {
  const { niftyBatch, niftyDone } = await import('../server/core/spa-core.js');
  const st = bare(), env = { ...makeEnv(), saveImage: async (d, p, o) => `uploads/${p}-${o?.pdf ? 'pdf' : 'img'}.bin` };
  const admin = { id: 1, email: 'a@a.com', name: 'Admin', role: 'admin', password_hash: 'x$x' }; st.staff.push(admin); st.ids.staff = 1;
  const svc = st.services.find((s) => s.slug === 'ritual-esencial');
  st.settings.pay = { ...st.settings.pay, transferEnabled: true, alias: 'casa.samadhi' };
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: svc.id, date: '2026-11-05', time: '10:00', ...who, pay_method: 'transfer', origen: { canal: 'Meta', fuente: 'instagram', campania: 'Head spa', pagina: 'turnero' } });
  assert.equal(niftyBatch(st, env), null); // apagada
  await assert.rejects(call(st, env, 'PUT', '/api/admin/nifty', { enabled: true, url: 'http://ejemplo.com/x', secret: 'nft_' + 'a'.repeat(48) }, admin), (e) => e.status === 422); // tiene que ser https
  await call(st, env, 'PUT', '/api/admin/nifty', { enabled: true, url: 'https://nifty-agency.com/webhooks/turnos/47', secret: 'nft_' + 'a'.repeat(48) }, admin);
  const v = await call(st, env, 'GET', '/api/admin/nifty', undefined, admin);
  assert.equal(v.has_secret, true); assert.equal(v.secret, undefined); // la clave no se devuelve
  let job = niftyBatch(st, env);
  const t = JSON.parse(job.body).turnos[0];
  assert.deepEqual([t.codigo, t.estado, t.canal, t.fuente, t.campania, t.origen, t.fecha, t.hora], [r.booking.code, 'pendiente', 'Meta', 'instagram', 'Head spa', 'turnero', '2026-11-05', '10:00']);
  assert.ok(!job.body.includes(who.email) && !job.body.includes(who.name) && !job.body.includes('555')); // sin datos personales
  // Falla: reintenta más tarde
  niftyDone(st, env, job, { ok: false, error: 'HTTP 500' });
  assert.equal(niftyBatch(st, env), null);
  env.advance(3 * 60e3);
  job = niftyBatch(st, env); niftyDone(st, env, job, { ok: true });
  assert.equal(niftyBatch(st, env), null); // al día
  // Sube el comprobante: queda en el turno y el turno cambia → vuelve a mandarse
  const tr = await call(st, env, 'POST', `/api/bookings/${r.booking.token}/transfer-sent`, { comprobante: 'data:application/pdf;base64,JVBERi0=' });
  assert.equal(tr.booking.transfer.has_proof, true);
  assert.equal(st.bookings[0].transfer_proof, 'uploads/comprobante-pdf.bin');
  await call(st, env, 'PATCH', `/api/admin/bookings/${st.bookings[0].id}`, { transfer: 'confirm', amount: 10000 }, admin);
  job = niftyBatch(st, env);
  assert.equal(JSON.parse(job.body).turnos[0].estado, 'confirmado');
  assert.equal(JSON.parse(job.body).turnos[0].sena, 10000);
});

test('cancelar con aviso (y mensaje) o sin aviso; eliminar turnos; en Nifty quedan como cancelados', async () => {
  const { niftyBatch, niftyDone } = await import('../server/core/spa-core.js');
  const st = seedState(), env = { ...makeEnv(), deleteImage: async (r) => env.deleted.push(r), deleted: [] };
  const admin = { id: 900, email: 'adm@ejemplo.com', name: 'Adm', role: 'admin', password_hash: 'x$x' }, recep = { id: 901, email: 'rec@ejemplo.com', name: 'Rec', role: 'staff', password_hash: 'x$x' };
  st.staff.push(admin, recep);
  const book = async (time, extra = {}) => (await call(st, env, 'POST', '/api/admin/bookings', { service_id: 1, date: '2026-11-05', time, name: 'Ana Prueba', email: 'ana@ejemplo.com', phone: '221 555 1234', ...extra }, admin)).booking;
  // Cancelar avisando, con mensaje para la clienta
  const a = await book('10:00');
  env.sent.length = 0;
  await call(st, env, 'PATCH', `/api/admin/bookings/${a.id}`, { status: 'cancelled', reason: 'pidió cancelar', message: 'Escribinos y te damos otro horario.', notify: true }, recep);
  const m = env.sent.find((x) => x.template === 'booking_cancelled');
  assert.equal(m.to, 'ana@ejemplo.com');
  assert.ok(m.html.includes('Escribinos y te damos otro horario.') && !m.html.includes('pidió cancelar')); // el motivo interno no va en el correo
  assert.equal(st.bookings.find((x) => x.id === a.id).status, 'cancelled');
  // Cancelar sin avisar
  const b = await book('12:00');
  env.sent.length = 0;
  await call(st, env, 'PATCH', `/api/admin/bookings/${b.id}`, { status: 'cancelled', notify: false }, admin);
  assert.ok(!env.sent.some((x) => x.template === 'booking_cancelled'));
  // Eliminar: solo administración; si tiene cobros en la caja, primero se borran
  await call(st, env, 'PUT', '/api/admin/nifty', { enabled: true, url: 'https://nifty-agency.com/webhooks/turnos/47', secret: 'nft_' + 'a'.repeat(48) }, admin);
  const c = await book('15:00');
  niftyDone(st, env, niftyBatch(st, env), { ok: true }); // Nifty ya los tiene
  st.bookings.find((x) => x.id === c.id).transfer_proof = 'uploads/comprobante-x.png';
  await assert.rejects(call(st, env, 'DELETE', `/api/admin/bookings/${c.id}`, undefined, recep), (e) => e.status === 403);
  await call(st, env, 'POST', '/api/admin/cash/moves', { type: 'in', method: 'efectivo', amount: 5000, booking_id: c.id }, admin);
  await assert.rejects(call(st, env, 'DELETE', `/api/admin/bookings/${c.id}`, undefined, admin), (e) => e.status === 409);
  st.cash.moves = [];
  env.sent.length = 0;
  await call(st, env, 'DELETE', `/api/admin/bookings/${c.id}`, undefined, admin);
  assert.ok(!st.bookings.some((x) => x.id === c.id));
  assert.deepEqual(env.deleted, ['uploads/comprobante-x.png']);
  assert.equal(env.sent.length, 0); // eliminar no manda correos
  assert.ok(slotsFor(st, env, st.services[0], '2026-11-05').includes('15:00')); // el horario queda libre
  const job = niftyBatch(st, env);
  const t = JSON.parse(job.body).turnos.find((x) => x.codigo === c.code);
  assert.equal(t.estado, 'cancelado');
  niftyDone(st, env, job, { ok: true });
  assert.equal(niftyBatch(st, env), null);
  assert.ok(st.audit.some((x) => x.action.startsWith(`Eliminó el turno ${c.code}`)));
});

test('borrar asesoras: con turnos por venir o realizados no; con solo cancelados sí (y su usuario)', async () => {
  const st = seedState(), env = makeEnv();
  const admin = { id: 900, email: 'adm@ejemplo.com', name: 'Adm', role: 'admin', password_hash: 'x$x' }; st.staff.push(admin);
  const tri = st.staff.find((u) => u.name === 'Trinidad');
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-05', time: '10:00', ...who });
  assert.equal(st.bookings[0].pro_id, tri.id);
  await assert.rejects(call(st, env, 'DELETE', `/api/admin/pros/${tri.id}`, undefined, admin), (e) => e.status === 409 && /por venir/.test(e.message));
  await call(st, env, 'POST', `/api/bookings/${r.booking.token}/cancel`, {});
  await call(st, env, 'DELETE', `/api/admin/pros/${tri.id}`, undefined, admin);
  assert.ok(!st.staff.some((u) => u.role === 'pro'));
  assert.equal(st.bookings[0].pro_id, null);
  assert.equal(st.bookings[0].pro_name, 'Trinidad'); // en el historial sigue figurando
  // Sin asesoras, el turnero sigue ofreciendo horarios (el turno queda sin asignar).
  assert.ok(slotsFor(st, env, st.services[0], '2026-11-05').includes('10:00'));
  // Una asesora con turnos realizados no se borra: se da de baja.
  const p = (await call(st, env, 'POST', '/api/admin/pros', { name: 'Sofía', services: [1], pay: { type: 'comision', percent: 40 } }, admin)).pro;
  st.bookings.push({ ...st.bookings[0], id: 999, pro_id: p.id, status: 'completed' });
  await assert.rejects(call(st, env, 'DELETE', `/api/admin/pros/${p.id}`, undefined, admin), (e) => e.status === 409 && /dala de baja/.test(e.message));
});

test('avisos de turno nuevo: al correo de la casa y a la asesora que lo atiende', async () => {
  const st = seedState(), env = makeEnv();
  assert.equal(st.settings.booking.staffEmails, 'casasamadhi.laplata@gmail.com');
  // En una base ya publicada sin correo del equipo, la migración lo carga (sin pisar uno que ya esté).
  const { ensure } = await import('../server/core/spa-core.js').then((m) => ({ ensure: m.handle }));
  const old = seedState(); old.settings.booking.staffEmails = ''; old.meta.migrations = old.meta.migrations.filter((k) => k !== 'avisos-equipo-2026-11');
  await ensure(old, env, { method: 'GET', path: '/api/site', query: {}, body: {} });
  assert.equal(old.settings.booking.staffEmails, 'casasamadhi.laplata@gmail.com');
  const mine = seedState(); mine.settings.booking.staffEmails = 'otro@ejemplo.com'; mine.meta.migrations = mine.meta.migrations.filter((k) => k !== 'avisos-equipo-2026-11');
  await ensure(mine, env, { method: 'GET', path: '/api/site', query: {}, body: {} });
  assert.equal(mine.settings.booking.staffEmails, 'otro@ejemplo.com');
  // Trinidad con correo: al confirmarse la seña le llega su turno; al equipo, "Tenés un turno nuevo".
  st.staff.find((u) => u.name === 'Trinidad').email = 'trinidad@ejemplo.com';
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '10:00', ...who });
  await call(st, env, 'POST', '/api/pay/simulate', { kind: 'booking', token: r.booking.token, result: 'approved' });
  const team = env.sent.find((m) => m.template === 'booking_staff'), pro = env.sent.find((m) => m.template === 'pro_booking');
  assert.equal(team.to, 'casasamadhi.laplata@gmail.com');
  assert.match(team.subject, /^Tenés un turno nuevo/);
  assert.equal(pro.to, 'trinidad@ejemplo.com');
  assert.match(pro.html, /Tenés un turno nuevo/);
});

test('la web sin JavaScript (Google, revisión de anuncios): links reales de WhatsApp y de reservar, sin "#"', async () => {
  const { readFileSync } = await import('node:fs');
  const { SITE } = await import('../server/core/defaults.js');
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(!/href="#"/.test(html), 'no quedan links "#"');
  const num = '549' + SITE.whatsapp.replace(/\D/g, '').replace(/^0/, '');
  const was = [...html.matchAll(/href="(https:\/\/wa\.me\/[^"?]+)/g)].map((m) => m[1]);
  assert.ok(was.length >= 4);
  const ok = [num, '549' + SITE.headspaConsultas.replace(/\D/g, '').replace(/^549?/, ''), '549' + SITE.maniConsultas.replace(/\D/g, '').replace(/^549?/, '')].map((n) => 'https://wa.me/' + n);
  assert.ok(was.every((u) => ok.includes(u)), 'los WhatsApp del HTML son el de la casa o los de consultas');
  assert.ok(was.includes(ok[1]) && was.includes(ok[2]), 'están los botones de consultas de head spa y manicuría');
  assert.ok(html.includes('href="/turnos" data-book>Reservar turno</a>'));
  assert.ok(html.includes('href="/turnos?seccion=manicuria" data-book-cat="manicuria">Reservar manicuría</a>'));
  assert.ok(!/<button[^>]*data-book[\s>]/.test(html), 'los Reservar son links, no botones');
});

test('administración borra la cuenta web de una clienta: ya no entra, pero quedan sus turnos y su ficha', async () => {
  const st = seedState(), env = makeEnv();
  await handle(st, env, { method: 'POST', path: '/api/account/register', query: {}, body: { name: 'Ana Prueba', email: 'ana@ejemplo.com', phone: '221 555 1234', password: 'claveclave' } });
  await handle(st, env, { method: 'POST', path: '/api/bookings', query: {}, body: { service_id: 1, date: '2026-11-04', time: '10:00', ...who }, customer: st.customers[0] });
  const admin = { id: 90, email: 'adm@x.com', name: 'Adm', role: 'admin' }, recep = { id: 91, email: 'r@x.com', name: 'Rec', role: 'staff' };
  st.staff.push(admin, recep);
  await assert.rejects(call(st, env, 'DELETE', '/api/admin/clients/account', { key: 'ana@ejemplo.com' }, recep), (e) => e.status === 403);
  const r = await call(st, env, 'DELETE', '/api/admin/clients/account', { key: 'ana@ejemplo.com' }, admin);
  assert.equal(r.email, 'ana@ejemplo.com');
  assert.equal(st.customers.length, 0);
  await assert.rejects(handle(st, env, { method: 'POST', path: '/api/account/login', query: {}, body: { email: 'ana@ejemplo.com', password: 'claveclave' } }), (e) => e.status === 401);
  const f = await call(st, env, 'GET', '/api/admin/clients/ficha?key=ana@ejemplo.com', {}, admin);
  assert.equal(f.client.account, false);
  assert.equal(f.bookings.length, 1);
  assert.ok(st.audit.some((a) => a.action.includes('Borró la cuenta web')));
  await assert.rejects(call(st, env, 'DELETE', '/api/admin/clients/account', { key: 'ana@ejemplo.com' }, admin), (e) => e.status === 404);
});

test('tiempo libre entre turnos por servicio: lo deja después de cada turno, salvo dentro de una misma reserva', async () => {
  const st = bare(), env = makeEnv();
  const adm = { id: 99, email: 'adm@x.com', name: 'Adm', role: 'admin' };
  const slots = async (id = 1) => (await call(st, env, 'GET', `/api/availability?service=${id}&days=2`)).days[1].slots;
  await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '12:00', ...who });
  const sinEspacio = await slots();
  assert.ok(sinEspacio.includes('11:00') && sinEspacio.includes('13:00'));
  // El ritual esencial (1) deja 15 minutos después; el profundo (2), nada.
  await call(st, env, 'PATCH', '/api/admin/services/1', { gapMinutes: 15 }, adm);
  assert.equal(st.services.find((s) => s.id === 1).gapMinutes, 15);
  const conEspacio = await slots();
  assert.ok(!conEspacio.includes('13:00') && conEspacio.includes('13:30')); // después del turno de las 12
  assert.ok(!conEspacio.includes('11:00') && conEspacio.includes('10:30')); // uno nuevo de 11 a 12 necesita 15' libres después
  const profundo = await slots(2); // dura 90' y no deja tiempo libre
  assert.ok(!profundo.includes('13:00') && profundo.includes('10:30'));
  // Dos servicios seguidos de la misma clienta en la misma reserva siguen pudiendo ir pegados.
  const g = await call(st, env, 'POST', '/api/bookings', { items: [{ service_id: 1, date: '2026-11-05', time: '10:00' }, { service_id: 2, date: '2026-11-05', time: '11:00' }], ...who });
  assert.equal(g.booking.items.length, 2);
  await call(st, env, 'PATCH', '/api/admin/services/1', { gapMinutes: 999 }, adm);
  assert.equal(st.services.find((s) => s.id === 1).gapMinutes, 120);
  // Un estado con el espacio general de antes: pasa a cada servicio.
  const old = bare(); old.settings.booking.gapMinutes = 10; old.meta.migrations = old.meta.migrations.filter((k) => k !== 'espacio-por-servicio-2026-12');
  await call(old, env, 'GET', '/api/site');
  assert.ok(old.services.every((s) => s.gapMinutes === 10));
  assert.equal(old.settings.booking.gapMinutes, undefined);
});

test('reseñas de Google: se eligen en el panel, se leen de la ficha y la web muestra las que tienen texto', async () => {
  const st = seedState(), env = makeEnv();
  const adm = { id: 99, email: 'adm@x.com', name: 'Adm', role: 'admin' }, recep = { id: 98, email: 'r@x.com', name: 'R', role: 'staff' };
  const calls = [];
  const place = { id: 'ChIJcasa123456', displayName: { text: 'Casa Samadhi' }, formattedAddress: 'Calle 47 679, La Plata', rating: 4.8, userRatingCount: 37, googleMapsUri: 'https://maps.google.com/?cid=1',
    reviews: [
      { rating: 5, text: { text: 'Hermoso lugar, el head spa es increíble.' }, relativePublishTimeDescription: 'hace 2 semanas', authorAttribution: { displayName: 'Lucía F.', uri: 'https://www.google.com/maps/contrib/1' } },
      { rating: 4, relativePublishTimeDescription: 'hace un mes', authorAttribution: { displayName: 'Sin texto' } },
    ] };
  env.google = {
    search: async (q, key) => (calls.push(['search', q, key]), { ok: true, places: [place] }),
    details: async (id, key) => (calls.push(['details', id, key]), { ok: true, place }),
  };
  const key = 'AIzaSyD-ejemploDeClave1234567890abcdef';
  assert.equal((await call(st, env, 'GET', '/api/site')).reviews, null);
  await assert.rejects(call(st, env, 'GET', '/api/admin/google', {}, recep), (e) => e.status === 403);
  await assert.rejects(call(st, env, 'PUT', '/api/admin/google', { enabled: true }, adm), (e) => e.status === 422);
  const found = await call(st, env, 'POST', '/api/admin/google/search', { q: 'Casa Samadhi La Plata', key }, adm);
  assert.equal(found.places[0].id, 'ChIJcasa123456');
  const v = await call(st, env, 'PUT', '/api/admin/google', { enabled: true, place_id: found.places[0].id, place_name: 'Casa Samadhi', key }, adm);
  assert.equal(v.count, 37);
  assert.equal(v.has_key, true);
  assert.ok(!JSON.stringify(v).includes(key)); // la clave no vuelve al panel
  const site = await call(st, env, 'GET', '/api/site');
  assert.equal(site.reviews.rating, 4.8);
  assert.equal(site.reviews.reviews.length, 1); // la que no tiene texto no se muestra
  assert.equal(site.reviews.reviews[0].author, 'Lucía F.');
  assert.ok(site.reviews.write_url.includes('ChIJcasa123456'));
  assert.ok(!JSON.stringify(site).includes(key));
  // Se vuelve a pedir a las 12 horas; si falla, se reintenta en una hora y se siguen mostrando las últimas.
  assert.equal(googleJob(st, env), null);
  env.advance(12 * 3600e3 + 1);
  const job = googleJob(st, env);
  assert.equal(job.place_id, 'ChIJcasa123456');
  googleDone(st, env, job, { ok: false, error: 'HTTP 403' });
  assert.equal((await call(st, env, 'GET', '/api/admin/google', {}, adm)).last_error, 'HTTP 403');
  assert.equal((await call(st, env, 'GET', '/api/site')).reviews.count, 37);
  assert.equal(googleJob(st, env), null);
  env.advance(3600e3 + 1);
  assert.ok(googleJob(st, env));
  // Apagadas, la web no las muestra.
  await call(st, env, 'PUT', '/api/admin/google', { enabled: false }, adm);
  assert.equal((await call(st, env, 'GET', '/api/site')).reviews, null);
});

test('asesora que también es administradora: ve todo el panel y sigue atendiendo sus turnos', async () => {
  const st = seedState(), env = makeEnv();
  const adm = { id: 900, email: 'adm@x.com', name: 'Adm', role: 'admin', password_hash: 'x$x' }; st.staff.push(adm);
  const tri = st.staff.find((u) => u.name === 'Trinidad');
  await call(st, env, 'PATCH', `/api/admin/pros/${tri.id}`, { email: 'trini@ejemplo.com', password: 'claveclave10' }, adm);
  const me = st.staff.find((u) => u.id === tri.id);
  // Como asesora sola: no entra a lo de administración.
  await assert.rejects(call(st, env, 'GET', '/api/admin/settings', {}, me), (e) => e.status === 403 || e.status === 404);
  await assert.rejects(call(st, env, 'GET', '/api/admin/pros', {}, me), (e) => e.status === 403 || e.status === 404);
  // Recepción no puede hacerla administradora.
  await assert.rejects(call(st, env, 'PATCH', `/api/admin/pros/${tri.id}`, { is_admin: true }, { id: 901, email: 'r@x.com', role: 'staff' }), (e) => e.status === 403);
  const r = await call(st, env, 'PATCH', `/api/admin/pros/${tri.id}`, { is_admin: true }, adm);
  assert.equal(r.pro.is_admin, true);
  assert.ok(st.audit.some((a) => a.action.includes('ahora también es administradora')));
  const me2 = st.staff.find((u) => u.id === tri.id);
  const who = (await call(st, env, 'GET', '/api/admin/me', {}, me2)).me;
  assert.equal(who.is_admin, true);
  assert.equal(who.role_label, 'Asesora de belleza · Administración');
  assert.ok((await call(st, env, 'GET', '/api/admin/settings', {}, me2)).settings);
  assert.ok((await call(st, env, 'GET', '/api/admin/pros', {}, me2)).pros.length >= 1);
  assert.ok(Array.isArray((await call(st, env, 'GET', '/api/admin/users', {}, me2)).users));
  // Sigue siendo asesora: le tocan los turnos de head spa.
  await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-05', time: '10:00', name: 'Ana Prueba', email: 'ana@ejemplo.com', phone: '221 555 1234', accept: true });
  assert.equal(st.bookings.at(-1).pro_id, tri.id);
  // Se le puede sacar.
  await call(st, env, 'PATCH', `/api/admin/pros/${tri.id}`, { is_admin: false }, adm);
  await assert.rejects(call(st, env, 'GET', '/api/admin/settings', {}, st.staff.find((u) => u.id === tri.id)), (e) => e.status === 403 || e.status === 404);
});

test('cobro de señas por asesora: su Mercado Pago y su cuenta; sin cuenta propia, cobra la casa', async () => {
  const st = seedState(), env = { ...makeEnv(), mock: false };
  const pays = [];
  env.createPayment = async (o) => (pays.push(o), `https://mp.test/${o.acct || 'casa'}`);
  const adm = { id: 900, email: 'adm@x.com', name: 'Adm', role: 'admin', password_hash: 'x$x' }; st.staff.push(adm);
  const tri = st.staff.find((u) => u.name === 'Trinidad');
  // Sin Mercado Pago en ninguna asesora: la web no lo ofrece y, sin transferencia, no se puede señar online.
  assert.equal((await call(st, env, 'GET', '/api/site')).booking.pay.mp, false);
  await assert.rejects(call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '10:00', ...who }), (e) => e.status === 409);
  assert.equal(st.bookings.length, 0);
  assert.ok((await call(st, env, 'GET', '/api/admin/dashboard', {}, adm)).mp_missing);
  await assert.rejects(call(st, env, 'PATCH', `/api/admin/pros/${tri.id}`, { mp_token: 'cualquiera' }, adm), (e) => e.status === 422);
  const r = await call(st, env, 'PATCH', `/api/admin/pros/${tri.id}`, { mp_token: 'APP_USR-1234567890-abcdefghijklmnopqrstuvwxyz', bank: { alias: 'trini.samadhi', holder: 'Trinidad P.', cbu: '' } }, adm);
  assert.equal(r.pro.has_mp, true);
  assert.ok(!JSON.stringify(r).includes('APP_USR')); // el token no vuelve al panel
  assert.equal((await call(st, env, 'GET', '/api/site')).booking.pay.mp, true);
  // Seña con Mercado Pago: va a la cuenta de Trinidad.
  const b1 = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '10:00', ...who });
  assert.equal(pays.at(-1).accessToken, 'APP_USR-1234567890-abcdefghijklmnopqrstuvwxyz');
  assert.equal(pays.at(-1).acct, `pro-${tri.id}`);
  assert.equal(b1.pay_url, `https://mp.test/pro-${tri.id}`);
  const full = await call(st, env, 'GET', `/api/admin/bookings/${st.bookings[0].id}`, {}, adm);
  assert.equal(full.booking.payee_label, 'Trinidad (su Mercado Pago)');
  // Transferencia: la clienta ve el alias de Trinidad (aunque la casa no tenga cuenta cargada).
  st.settings.pay.transferEnabled = true;
  const b2 = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-05', time: '10:00', ...who, pay_method: 'transfer' });
  assert.equal(b2.booking.transfer.alias, 'trini.samadhi');
  assert.equal(b2.booking.transfer.pro_name, 'Trinidad');
  assert.ok(env.sent.some((m) => m.html.includes('trini.samadhi')));
  // Manicuría no tiene asesora con cuenta: cobra la casa (sin Mercado Pago de la casa, solo transferencia con sus datos).
  st.settings.pay.alias = 'casa.samadhi';
  const mani = st.services.find((s) => s.slug === 'dipping');
  const b3 = await call(st, env, 'POST', '/api/bookings', { service_id: mani.id, date: '2026-11-04', time: '10:00', ...who });
  assert.equal(b3.booking.transfer.alias, 'casa.samadhi');
  // Gift cards: no se venden online hasta elegir quién las cobra.
  st.settings.giftcards.enabled = true;
  assert.equal((await call(st, env, 'GET', '/api/site')).giftcards.enabled, false);
  await assert.rejects(call(st, env, 'PUT', '/api/admin/settings/giftcards', { payee_id: 99999 }, adm), (e) => e.status === 422);
  await call(st, env, 'PUT', '/api/admin/settings/giftcards', { payee_id: tri.id }, adm);
  assert.equal((await call(st, env, 'GET', '/api/site')).giftcards.enabled, true);
  await call(st, env, 'POST', '/api/giftcards', { amount: 50000, buyer_name: 'Ana Prueba', buyer_email: 'ana@ejemplo.com', accept: true });
  assert.equal(pays.at(-1).kind, 'gift');
  assert.equal(pays.at(-1).acct, `pro-${tri.id}`);
});

test('Google Analytics y Tag Manager: se cargan en Configuración y la web recibe solo los IDs', async () => {
  const st = seedState(), env = makeEnv();
  const adm = { id: 900, email: 'adm@x.com', name: 'Adm', role: 'admin' };
  assert.deepEqual((await call(st, env, 'GET', '/api/site')).tracking, { ga4: '', gtm: '' });
  await call(st, env, 'PUT', '/api/admin/settings/tracking', { ga4: 'g-ab12cd34ef', gtm: '<!-- Google Tag Manager --><script>(function(w,d,s,l,i){})(window,document,"script","dataLayer","GTM-K9X2LMP");</script>' }, adm);
  assert.deepEqual((await call(st, env, 'GET', '/api/site')).tracking, { ga4: 'G-AB12CD34EF', gtm: 'GTM-K9X2LMP' });
  await assert.rejects(call(st, env, 'PUT', '/api/admin/settings/tracking', { ga4: 'UA-12345-1' }, adm), (e) => e.status === 422);
  await assert.rejects(call(st, env, 'PUT', '/api/admin/settings/tracking', { gtm: 'hola' }, adm), (e) => e.status === 422);
  await assert.rejects(call(st, env, 'PUT', '/api/admin/settings/tracking', { ga4: '' }, { id: 1, email: 'r@x.com', role: 'staff' }), (e) => e.status === 403);
  await call(st, env, 'PUT', '/api/admin/settings/tracking', { ga4: '', gtm: '' }, adm);
  assert.deepEqual((await call(st, env, 'GET', '/api/site')).tracking, { ga4: '', gtm: '' });
});

test('sumar como asesora a alguien de Administración: mismo usuario, queda asesora y administradora', async () => {
  const st = seedState(), env = makeEnv();
  const web = { id: 900, email: 'web@x.com', name: 'Web', role: 'webmaster', password_hash: 'x$x' }; st.staff.push(web);
  const belu = { id: 901, email: 'belen@ejemplo.com', name: 'Belén', role: 'admin', password_hash: 'x$clave12345' }; st.staff.push(belu);
  const recep = { id: 902, email: 'r@x.com', name: 'Rec', role: 'staff', password_hash: 'x$x' }; st.staff.push(recep);
  await assert.rejects(call(st, env, 'POST', '/api/admin/users/902/make-pro', {}, web), (e) => e.status === 409);
  await assert.rejects(call(st, env, 'POST', '/api/admin/users/901/make-pro', {}, recep), (e) => e.status === 403);
  const r = await call(st, env, 'POST', '/api/admin/users/901/make-pro', {}, web);
  assert.equal(r.user.role, 'pro');
  assert.equal(r.user.is_admin, true);
  assert.equal(r.user.role_label, 'Asesora de belleza · Administración');
  const u = st.staff.find((x) => x.id === 901);
  assert.equal(u.password_hash, 'x$clave12345'); // misma contraseña
  assert.ok(st.audit.some((a) => a.action.includes('como asesora')));
  // Aparece en Asesoras y sigue viendo todo el panel.
  assert.ok((await call(st, env, 'GET', '/api/admin/pros', {}, web)).pros.some((p) => p.id === 901 && p.is_admin));
  assert.ok((await call(st, env, 'GET', '/api/admin/settings', {}, u)).settings);
  // Se le asignan servicios y le tocan turnos.
  const mani = st.services.find((s) => s.slug === 'dipping');
  await call(st, env, 'PATCH', '/api/admin/pros/901', { services: [mani.id], pay: { type: 'comision', percent: 40 } }, web);
  await call(st, env, 'POST', '/api/bookings', { service_id: mani.id, date: '2026-11-04', time: '10:00', ...who });
  assert.equal(st.bookings.at(-1).pro_id, 901);
  // No se repite.
  await assert.rejects(call(st, env, 'POST', '/api/admin/users/901/make-pro', {}, web), (e) => e.status === 409);
});

test('días extra de una asesora: un sábado puntual o intercalado, dentro del horario de la casa', async () => {
  const st = seedState(), env = makeEnv(); // martes 3/11/2026
  const adm = { id: 900, email: 'adm@x.com', name: 'Adm', role: 'admin' };
  const tri = st.staff.find((u) => u.name === 'Trinidad');
  const lv = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, d >= 1 && d <= 5 ? [{ from: '10:00', to: '19:00' }] : []]));
  await call(st, env, 'PUT', `/api/admin/pros/${tri.id}/schedule`, { follows: false, week: lv }, adm);
  const sat = (d) => slotsFor(st, env, st.services[0], d);
  assert.deepEqual(sat('2026-11-07'), []); // no viene los sábados
  // Sábados intercalados (cada 2 semanas) hasta el 5/12, de 10 a 14.
  const r = await call(st, env, 'POST', `/api/admin/pros/${tri.id}/schedule/extra`, { date: '2026-11-07', every: 2, until: '2026-12-05', from: '10:00', to: '14:00' }, adm);
  assert.deepEqual(r.extra.map((x) => x.date), ['2026-11-07', '2026-11-21', '2026-12-05']);
  assert.equal(sat('2026-11-07')[0], '10:00');
  assert.equal(sat('2026-11-07').at(-1), '13:00'); // el ritual dura 1 h y ese día se va a las 14
  assert.deepEqual(sat('2026-11-14'), []);
  assert.ok(sat('2026-11-21').length);
  // Un sábado suelto sin horario: viene en el horario de la casa.
  await call(st, env, 'POST', `/api/admin/pros/${tri.id}/schedule/extra`, { date: '2026-11-28' }, adm);
  assert.equal(sat('2026-11-28').at(-1), '18:00');
  // El domingo la casa está cerrada; un horario fuera del de la casa tampoco.
  await assert.rejects(call(st, env, 'POST', `/api/admin/pros/${tri.id}/schedule/extra`, { date: '2026-11-08' }, adm), (e) => e.status === 422);
  await assert.rejects(call(st, env, 'POST', `/api/admin/pros/${tri.id}/schedule/extra`, { date: '2026-11-14', from: '08:00', to: '12:00' }, adm), (e) => e.status === 422);
  // La reserva de ese sábado queda con ella.
  await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-07', time: '11:00', ...who });
  assert.equal(st.bookings.at(-1).pro_id, tri.id);
  // Si se quita el día, el turno aparece como para reprogramar.
  const id = st.staff.find((u) => u.id === tri.id).extra.find((x) => x.date === '2026-11-07').id;
  const after = await call(st, env, 'DELETE', `/api/admin/pros/${tri.id}/schedule/extra/${id}`, undefined, adm);
  assert.equal(after.conflicts.length, 1);
  assert.ok(st.audit.some((a) => a.action.includes('días extra')));
});

test('gracias por venir: muestra el link de reseñas de Google como texto', async () => {
  const { renderEmail } = await import('../server/core/emails.js');
  const st = seedState();
  const R = 'https://g.page/r/Ccgo_c9ghAZpECE/review';
  assert.equal(st.settings.emails.reviewUrl, R);
  const { html } = renderEmail('booking_thanks', { site: st.settings.site, home: 'https://x/', reviewUrl: R, booking: { name: 'Ana Pérez', service_name: 'Ritual' } });
  assert.ok(html.includes(`>${R}</a>`));
  assert.ok(html.includes('Dejar una reseña'));
});

test('mi perfil: la asesora ve lo suyo y cambia su foto; administración también puede', async () => {
  const deleted = [];
  const st = bare(), env = { ...makeEnv(), saveImage: async (d, p) => `uploads/${p}-${d.length}.webp`, deleteImage: async (f) => { deleted.push(f); } };
  const admin = { id: 1, email: 'a@a.com', name: 'Admin', role: 'admin', password_hash: 'x$x' }; st.staff.push(admin);
  const svc = st.services[0];
  const pro = { id: 2, email: 't@t.com', name: 'Trini', role: 'pro', active: true, password_hash: 'x$x', services: [svc.id], phone: '221 555', pay: { type: 'comision', percent: 40, base: 0 }, mp_token: 'SECRETO' };
  const otra = { id: 3, email: 'b@b.com', name: 'Belu', role: 'pro', active: true, password_hash: 'x$x', services: [] };
  st.staff.push(pro, otra); st.ids.staff = 3;
  const p = await call(st, env, 'GET', '/api/admin/me/profile', undefined, pro);
  assert.equal(p.pro.name, 'Trini'); assert.equal(p.pro.phone, '221 555'); assert.equal(p.pro.has_mp, true);
  assert.ok(!JSON.stringify(p).includes('SECRETO'));
  assert.deepEqual(p.services.map((s) => s.id), [svc.id]);
  assert.ok(p.report);
  const r = await call(st, env, 'POST', '/api/admin/me/photo', { image: 'data:image/webp;base64,AAAA' }, pro);
  assert.ok(r.pro.photo.startsWith('uploads/asesora')); assert.equal(r.me.photo, pro.photo);
  await call(st, env, 'POST', '/api/admin/me/photo', { image: 'data:image/webp;base64,BBBBBB' }, pro);
  assert.equal(deleted.length, 1); // la vieja se borra
  await call(st, env, 'DELETE', '/api/admin/me/photo', undefined, pro);
  assert.equal(pro.photo, '');
  // Una asesora no toca la foto de otra; administración sí.
  await assert.rejects(call(st, env, 'POST', '/api/admin/pros/3/photo', { image: 'data:x' }, pro));
  await call(st, env, 'POST', '/api/admin/pros/3/photo', { image: 'data:image/webp;base64,CC' }, admin);
  assert.ok(otra.photo);
  // Administración no tiene "Mi perfil" de asesora.
  await assert.rejects(call(st, env, 'GET', '/api/admin/me/profile', undefined, admin));
});

test('ver como asesora: administración mira el panel de una asesora, solo para mirar, y vuelve', async () => {
  const st = bare(), env = makeEnv();
  const admin = { id: 1, email: 'a@a.com', name: 'Admin', role: 'admin', password_hash: 'x$x' };
  const pro = { id: 2, email: 't@t.com', name: 'Trini', role: 'pro', active: true, is_admin: true, services: [], pay: { type: 'comision', percent: 40, base: 0 } };
  const rec = { id: 3, email: 'r@r.com', name: 'Rece', role: 'reception', password_hash: 'x$x' };
  st.staff.push(admin, pro, rec); st.ids.staff = 3;
  const req = (method, path, staff, viewer, body = {}) => handle(st, env, { method, path: '/api/admin' + path, query: {}, body, staff, viewer });
  // Recepción no puede.
  await assert.rejects(req('POST', '/pros/2/view-as', rec));
  const r = await req('POST', '/pros/2/view-as', admin);
  assert.deepEqual(r.session, { staff_id: 2, as: 1 });
  // Ya como la asesora (aunque no tenga contraseña y sea administradora, se ve como asesora).
  const me = await req('GET', '/me', pro, admin);
  assert.equal(me.body.me.is_admin, false); assert.equal(me.body.me.viewing_as.by, 'Admin');
  const dash = await req('GET', '/dashboard', pro, admin);
  assert.equal(dash.status, 200); assert.ok(dash.body.month); // el inicio de la asesora
  await assert.rejects(req('POST', '/me/photo', pro, admin, { image: 'x' }), /solo para mirar/);
  // Si el que mira ya no es de administración, se corta.
  await assert.rejects(req('GET', '/me', pro, rec));
  const back = await req('POST', '/view-as/stop', pro, admin);
  assert.deepEqual(back.session, { staff_id: 1 }); assert.equal(back.body.me.id, 1);
  assert.ok(st.audit.some((a) => a.action === 'Miró el panel como Trini'));
});

test('turnero: cada servicio trae sus asesoras con foto para elegir', async () => {
  const st = bare(), env = makeEnv();
  const svc = st.services.find((s) => s.mode === 'online');
  st.staff.push({ id: 2, name: 'Trini', role: 'pro', active: true, services: [svc.id], photo: 'uploads/asesora-1.webp', specialty: 'Head spa', mp_token: 'SECRETO' });
  const site = await call(st, env, 'GET', '/api/site');
  const s = site.services.find((x) => x.id === svc.id);
  assert.deepEqual(s.pros, [{ id: 2, name: 'Trini', photo: 'uploads/asesora-1.webp', specialty: 'Head spa' }]);
  assert.ok(!JSON.stringify(site).includes('SECRETO'));
});

test('seña por servicio: monto fijo, $ 10.000 por defecto, se cambia en el servicio y nunca supera el precio', async () => {
  const st = seedState(), env = makeEnv();
  const admin = { id: 99, email: 'a@a.com', name: 'Admin', role: 'admin', password_hash: 'x$x' }; st.staff.push(admin);
  assert.ok(st.services.every((s) => s.deposit === 10000));
  const pub = await call(st, env, 'GET', '/api/site');
  assert.equal(pub.booking.depositPercent, undefined);
  assert.equal(pub.services.find((s) => s.id === 1).deposit, 10000);
  assert.equal(pub.services.find((s) => s.slug === 'retirado-de-esmalte').deposit, 5000); // vale $ 5.000: la seña no pasa del precio
  await call(st, env, 'PATCH', '/api/admin/services/1', { deposit: 25000 }, admin);
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '10:00', ...who });
  assert.equal(r.booking.deposit_due, 25000);
  assert.ok(st.audit.some((a) => a.action.includes('seña $')));
  await call(st, env, 'PATCH', '/api/admin/services/2', { deposit: 0 }, admin);
  const r2 = await call(st, env, 'POST', '/api/bookings', { service_id: 2, date: '2026-11-05', time: '10:00', ...who });
  assert.equal(r2.booking.deposit_due, 0);
  assert.equal(r2.booking.status, 'confirmed');
});

test('migración: los servicios guardados sin seña quedan con $ 10.000 y se saca el % general', async () => {
  const st = seedState(), env = makeEnv();
  for (const s of st.services) delete s.deposit;
  st.settings.booking.depositPercent = 30;
  st.meta.migrations = st.meta.migrations.filter((k) => k !== 'sena-por-servicio-2026-12');
  await call(st, env, 'GET', '/api/site');
  assert.ok(st.services.every((s) => s.deposit === 10000));
  assert.equal(st.settings.booking.depositPercent, undefined);
});

test('cargar turno en el panel: varios servicios juntos, una reserva, la seña se reparte', async () => {
  const st = bare(), env = makeEnv();
  const admin = { id: 1, email: 'a@a.com', name: 'Admin', role: 'admin', password_hash: 'x$x' }; st.staff.push(admin); st.ids.staff = 1;
  const mani = st.services.find((s) => s.slug === 'esmaltado-semipermanente');
  const base = { date: '2026-11-04', name: 'Ana Prueba', phone: '221 555 1234', deposit_paid: 70000, pay_method: 'transfer' };
  await assert.rejects(call(st, env, 'POST', '/api/admin/bookings', { ...base, items: [{ service_id: 1, time: '10:00' }, { service_id: mani.id, time: '10:30' }] }, admin), (e) => e.status === 409 && /se superponen/.test(e.message));
  const r = await call(st, env, 'POST', '/api/admin/bookings', { ...base, items: [{ service_id: 1, time: '10:00' }, { service_id: mani.id, time: '11:00' }] }, admin);
  assert.equal(r.booking.items.length, 2);
  assert.equal(st.bookings.length, 2);
  assert.ok(st.bookings[0].group && st.bookings[0].group === st.bookings[1].group);
  assert.deepEqual(st.bookings.map((b) => b.deposit_paid), [60000, 10000]); // cubre el ritual y lo que sobra va al segundo
  assert.ok(st.bookings.every((b) => b.source === 'panel' && b.status === 'confirmed' && b.pay_method === 'transfer'));
  // Un solo servicio, como antes.
  const one = await call(st, env, 'POST', '/api/admin/bookings', { service_id: 2, date: '2026-11-05', time: '12:00', name: 'Bea' }, admin);
  assert.equal(one.booking.group, null);
  assert.equal(one.booking.pay_method, 'none');
  // Si el segundo está ocupado, no queda cargado ninguno.
  const n = st.bookings.length;
  await assert.rejects(call(st, env, 'POST', '/api/admin/bookings', { date: '2026-11-05', name: 'Caro', items: [{ service_id: mani.id, time: '10:00' }, { service_id: 1, time: '12:00' }] }, admin), (e) => e.status === 409);
  assert.equal(st.bookings.length, n);
});

test('cargar turno: una asesora carga turnos suyos, solo con sus servicios', async () => {
  const st = bare(), env = makeEnv();
  const pro = { id: 2, email: 't@t.com', name: 'Trini', role: 'pro', active: true, password_hash: 'x$x', services: [1, 2], pay: { type: 'comision', percent: 40, base: 0 } }; st.staff.push(pro); st.ids.staff = 2;
  const sl = await call(st, env, 'GET', '/api/admin/slots?service=1&date=2026-11-04', undefined, pro);
  assert.ok(sl.slots.includes('10:00'));
  await assert.rejects(call(st, env, 'GET', '/api/admin/slots?service=3&date=2026-11-04', undefined, pro), (e) => e.status === 404);
  const r = await call(st, env, 'POST', '/api/admin/bookings', { date: '2026-11-04', name: 'Ana Prueba', items: [{ service_id: 1, time: '10:00', pro_id: 99 }] }, pro);
  assert.equal(st.bookings[0].pro_id, 2); // siempre para ella, aunque mande otra
  assert.equal(r.booking.items.length, 1);
  await assert.rejects(call(st, env, 'POST', '/api/admin/bookings', { date: '2026-11-05', name: 'Ana', items: [{ service_id: 3, time: '10:00' }] }, pro), (e) => e.status === 403);
  assert.ok(st.audit.some((a) => a.action.startsWith('Cargó el turno') && a.user === 'Trini'));
});

test('cargar turno: administración elige "Otra hora (libre)" aunque se superponga; la web y las asesoras no', async () => {
  const st = bare(), env = makeEnv();
  const admin = { id: 1, email: 'a@a.com', name: 'Admin', role: 'admin', password_hash: 'x$x' };
  const pro = { id: 2, email: 't@t.com', name: 'Trini', role: 'pro', active: true, password_hash: 'x$x', services: [1, 2], pay: { type: 'comision', percent: 40, base: 0 } };
  st.staff.push(admin, pro); st.ids.staff = 2;
  await call(st, env, 'POST', '/api/admin/bookings', { service_id: 1, date: '2026-11-04', time: '10:00', name: 'Ana' }, admin);
  // 10:45 no es un horario de la grilla y se pisa con el turno de las 10.
  assert.ok(!(await call(st, env, 'GET', '/api/admin/slots?service=1&date=2026-11-04', undefined, admin)).slots.includes('10:45'));
  await assert.rejects(call(st, env, 'POST', '/api/admin/bookings', { date: '2026-11-04', name: 'Bea', items: [{ service_id: 1, time: '10:45' }] }, admin), (e) => e.status === 409);
  const r = await call(st, env, 'POST', '/api/admin/bookings', { date: '2026-11-04', name: 'Bea', items: [{ service_id: 1, time: '10:45', free: true }] }, admin);
  assert.equal(r.booking.start, '2026-11-04 10:45');
  // Reprogramar a una hora libre también.
  await call(st, env, 'PATCH', `/api/admin/bookings/${r.booking.id}`, { date: '2026-11-04', time: '10:50', free: true }, admin);
  assert.equal(st.bookings.find((b) => b.id === r.booking.id).start, '2026-11-04 10:50');
  await assert.rejects(call(st, env, 'PATCH', `/api/admin/bookings/${r.booking.id}`, { date: '2026-11-04', time: '10:55' }, admin), (e) => e.status === 409);
  // Una asesora sola no puede saltear la grilla con "free".
  await assert.rejects(call(st, env, 'POST', '/api/admin/bookings', { date: '2026-11-04', name: 'Caro', items: [{ service_id: 1, time: '10:45', free: true }] }, pro), (e) => e.status === 409);
  // La web sigue ofreciendo solo los horarios libres de la grilla.
  const web = await call(st, env, 'GET', '/api/availability?service=1&days=2');
  assert.ok(web.days.every((d) => d.slots.every((t) => /:(00|30)$/.test(t))));
  await assert.rejects(call(st, env, 'POST', '/api/bookings', { service_id: 2, date: '2026-11-05', time: '10:45', free: true, ...who }), (e) => e.status === 409);
});

test('alarma de turnos: avisa a administración y a la asesora del turno, una sola vez y sin el que lo cargó', async () => {
  const st = bare(), env = makeEnv();
  st.staff = [{ id: 1, name: 'Admin', email: 'a@a.com', role: 'admin', password_hash: 'x$1' }, { id: 2, name: 'Ana', email: 'p@a.com', role: 'pro', services: [1], password_hash: 'x$1' }, { id: 3, name: 'Bea', email: 'b@a.com', role: 'pro', services: [2], password_hash: 'x$1' }, { id: 4, name: 'Rec', email: 'r@a.com', role: 'staff', password_hash: 'x$1' }];
  st.ids.staff = 4;
  const [admin, ana, bea, rec] = st.staff;
  const alerts = async (u, after = 0) => (await call(st, env, 'GET', '/api/admin/alerts?after=' + after, {}, u)).alerts;
  // Con Mercado Pago avisa recién cuando se acredita la seña.
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '10:00', ...who });
  assert.equal((await alerts(admin)).length, 0);
  await call(st, env, 'POST', '/api/pay/simulate', { kind: 'booking', token: r.booking.token, result: 'approved' });
  const [a] = await alerts(admin);
  assert.equal(a.name, 'Ana Prueba'); assert.equal(a.pro, 'Ana');
  assert.equal((await alerts(ana)).length, 1);
  assert.equal((await alerts(bea)).length, 0);
  assert.equal((await alerts(admin, a.n)).length, 0);
  await assert.rejects(alerts(rec), (e) => e.status === 403);
  // Cargado en el panel: le avisa a la asesora, no a quien lo cargó.
  await call(st, env, 'POST', '/api/admin/bookings', { items: [{ service_id: 1, time: '15:00', pro_id: 2 }], date: '2026-11-04', name: 'Otra Clienta' }, admin);
  assert.equal((await alerts(admin, a.n)).length, 0);
  assert.equal((await alerts(ana, a.n)).length, 1);
});

test('alarma de turnos: notificaciones solo a sesiones abiertas y servicios conocidos', async () => {
  const st = bare(), env = makeEnv();
  st.staff = [{ id: 1, name: 'Admin', email: 'a@a.com', role: 'admin', password_hash: 'x$1' }, { id: 2, name: 'Ana', email: 'p@a.com', role: 'pro', services: [1], password_hash: 'x$1' }];
  st.push.keys = { publicKey: 'pub', privateKey: 'priv' };
  const keys = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) }, now = env.now() / 1000;
  const on = (staff, endpoint, exp) => handle(st, env, { method: 'POST', path: '/api/admin/alerts/subscribe', query: {}, body: { endpoint, keys }, staff, sessionExp: exp });
  await assert.rejects(on(st.staff[0], 'https://169.254.169.254/x', now + 9999), (e) => e.status === 422);
  await assert.rejects(on(st.staff[0], 'https://fcm.googleapis.com.malo.com/x', now + 9999), (e) => e.status === 422);
  await on(st.staff[0], 'https://fcm.googleapis.com/fcm/send/admin', now + 9999);
  await on(st.staff[1], 'https://web.push.apple.com/vencida', now - 1);
  await on(st.staff[1], 'https://web.push.apple.com/ana', now + 9999);
  await call(st, env, 'POST', '/api/admin/bookings', { items: [{ service_id: 1, time: '15:00', pro_id: 2 }], date: '2026-11-04', name: 'Otra Clienta' }, st.staff[0]);
  const t = pushTake(st, env);
  assert.deepEqual(t.jobs.map((j) => j.sub.endpoint), ['https://web.push.apple.com/ana']);
  assert.match(t.jobs[0].data.title, /Otra Clienta/);
  assert.equal(pushTake(st, env), null);
  pushGone(st, ['https://web.push.apple.com/ana']);
  assert.equal(st.push.subs.length, 1);
});

test('embudo de reservas: pasos, motivos, campañas y turnos confirmados', async () => {
  const st = seedState(), env = makeEnv(), rows = [];
  env.visits = { save: async (v) => { const o = rows.find((x) => x.id === v.id); if (o) Object.assign(o, v); else rows.push(v); }, list: async (from) => rows.filter((v) => v.day >= from) };
  const adm = { id: 900, email: 'adm@x.com', name: 'Adm', role: 'admin' };
  const origen = { canal: 'Meta', fuente: 'instagram', campania: 'Head spa' }, id = (n) => 'visita000000' + n;
  const go = (n, paso, more = {}) => call(st, env, 'POST', '/api/visita', { id: id(n), paso, orden: 1, origen, ...more });
  await go(1, 1);
  await go(2, 4, { motivo: 'sin_horarios' });
  await go(3, 6, { motivo: 'inventado', whatsapp: true, origen: { canal: 'Google' } });
  await go(4, 7); await go(5, 7);
  const book = (n, time) => call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time, ...who, origen, visita: id(n) });
  const paid = await book(4, '10:00'); await book(5, '12:00');
  await call(st, env, 'POST', '/api/pay/simulate', { kind: 'booking', token: paid.booking.token });
  let r = await call(st, env, 'GET', '/api/admin/embudo?days=7', null, adm);
  assert.deepEqual(r.steps.map((s) => s.n), [5, 4, 4, 4, 3, 3, 2, 1]);
  assert.deepEqual(r.steps.map((s) => s.stayed), [1, 0, 0, 1, 0, 1, 1, 0]);
  assert.deepEqual([r.wanted, r.blocked, r.whatsapp, r.unpaid.total], [3, 1, 1, 0]);
  assert.deepEqual(r.reasons.map((x) => [x.key, x.n]), [['sin_horarios', 1]]);
  assert.deepEqual(r.campaigns.map((c) => [c.canal, c.name, c.visits, c.booked, c.confirmed]), [['Meta', 'Head spa', 4, 2, 1], ['Google', '', 1, 0, 0]]);
  assert.equal((await call(st, env, 'GET', '/api/admin/embudo?canal=Google', null, adm)).total, 1);
  // La que no pagó vence y aparece para escribirle.
  env.advance(3 * 3600e3); await tick(st, env);
  r = await call(st, env, 'GET', '/api/admin/embudo?days=7&canal=Meta', null, adm);
  assert.deepEqual([r.unpaid.total, r.unpaid.list[0].name], [1, who.name]);
  await assert.rejects(go(6, 9), (e) => e.status === 422);
  await assert.rejects(call(st, env, 'POST', '/api/visita', { id: '<b>', paso: 1, orden: 1 }), (e) => e.status === 422);
  await assert.rejects(call(st, env, 'GET', '/api/admin/embudo', null, { id: 1, email: 'r@x.com', role: 'staff' }), (e) => e.status === 403);
});

test('descuento por transferencia: precios, reserva, vuelta a Mercado Pago y panel', async () => {
  const st = seedState(), env = makeEnv();
  const price = async () => (await call(st, env, 'GET', '/api/site')).services.find((s) => s.id === 1).price_transfer;
  assert.equal(await price(), null); // sin cuenta para recibir transferencias no se ofrece
  Object.assign(st.settings.pay, { transferEnabled: true, alias: 'casa.samadhi', transferDiscount: 10 });
  const site = await call(st, env, 'GET', '/api/site');
  assert.equal(site.booking.pay.transferDiscount, 10);
  assert.ok(site.services.filter((s) => s.mode === 'online').every((s) => s.price_transfer === s.price * 0.9));
  assert.equal(site.services.find((s) => s.mode === 'whatsapp').price_transfer, null);

  // Con Mercado Pago, el precio de siempre.
  const mp = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-04', time: '10:00', ...who });
  assert.equal(mp.booking.price, 60000); assert.equal(mp.booking.transfer_discount, 0);
  // Con transferencia baja el precio y la seña no cambia; el email lo dice.
  const tr = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-05', time: '10:00', ...who, pay_method: 'transfer' });
  assert.equal(tr.booking.price, 54000); assert.equal(tr.booking.transfer_discount, 6000); assert.equal(tr.booking.transfer.amount, 10000);
  assert.match(env.sent.find((m) => m.template === 'booking_transfer').html, /Con descuento por transferencia/);
  // Si después paga con Mercado Pago, vuelve al precio completo.
  const back = await call(st, env, 'POST', `/api/bookings/${tr.booking.token}/pay-mp`, {});
  assert.equal(back.booking.price, 60000); assert.equal(back.booking.transfer_discount, 0); assert.equal(back.booking.deposit_due, 10000);

  // Seña igual al precio: también baja, y se restaura.
  const ret = st.services.find((s) => s.slug === 'retirado-de-esmalte');
  const r = await call(st, env, 'POST', '/api/bookings', { items: [{ service_id: ret.id, date: '2026-11-06', time: '10:00' }, { service_id: 1, date: '2026-11-06', time: '12:00' }], ...who, pay_method: 'transfer' });
  assert.equal(r.booking.price, 58500); assert.equal(r.booking.transfer.amount, 14500);
  assert.equal((await call(st, env, 'POST', `/api/bookings/${r.booking.token}/pay-mp`, {})).booking.deposit_due, 15000);

  // En 0 no hay descuento.
  st.settings.pay.transferDiscount = 0;
  assert.equal(await price(), null);
  assert.equal((await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-07', time: '10:00', ...who, pay_method: 'transfer' })).booking.price, 60000);
});

test('descuento por transferencia con gift card: sobre lo que falta pagar, y sin duplicar el saldo si la reserva falla', async () => {
  const st = seedState(), env = makeEnv();
  Object.assign(st.settings.pay, { transferEnabled: true, alias: 'casa.samadhi', transferDiscount: 10 });
  const g = await call(st, env, 'POST', '/api/giftcards', { service_id: 1, buyer_name: 'Pedro Paz', buyer_email: 'pedro@ejemplo.com', accept: true });
  const code = (await call(st, env, 'POST', '/api/pay/simulate', { kind: 'gift', token: g.gift.token })).gift.code;
  st.giftcards[0].balance = 5000;
  // Turno muy cercano: no se puede transferir y el saldo vuelve una sola vez.
  st.settings.booking.minNoticeHours = 0;
  await assert.rejects(call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-03', time: '10:00', ...who, gift_code: code, pay_method: 'transfer' }), (e) => e.status === 422);
  assert.equal(st.giftcards[0].balance, 5000);
  const r = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-05', time: '10:00', ...who, gift_code: code, pay_method: 'transfer' });
  assert.equal(r.booking.transfer_discount, 5500); assert.equal(r.booking.price, 54500); assert.equal(r.booking.transfer.amount, 5000);
});

test('sin descuento por transferencia: se apaga y sale de los textos guardados; lo ya reservado no cambia', async () => {
  const st = seedState(), env = makeEnv();
  Object.assign(st.settings.pay, { transferEnabled: true, alias: 'casa.samadhi' });
  const limpio = await call(st, env, 'GET', '/api/site');
  assert.equal(limpio.booking.pay.transferDiscount, 0); assert.equal(limpio.booking.pay.transfer, true);
  assert.ok(limpio.services.every((s) => s.price_transfer === null));
  assert.doesNotMatch(JSON.stringify([limpio.faq, limpio.terms]), /descuento/i);

  // Un estado guardado con el descuento del 10% y sus textos, y un turno reservado con él.
  st.settings.pay.transferDiscount = 10;
  st.meta.migrations = st.meta.migrations.filter((k) => !['descuento-transferencia-2026-12', 'sin-descuento-transferencia-2026-12'].includes(k));
  st.meta.migrations.push('sin-descuento-transferencia-2026-12'); // todavía sin aplicar: solo se suman los textos
  const antes = await call(st, env, 'GET', '/api/site');
  assert.match(JSON.stringify(antes.faq), /tenés un descuento/); assert.match(antes.terms, /El descuento por transferencia/);
  const tr = await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-05', time: '10:00', ...who, pay_method: 'transfer' });
  assert.equal(tr.booking.price, 54000);

  st.meta.migrations = st.meta.migrations.filter((k) => k !== 'sin-descuento-transferencia-2026-12');
  const despues = await call(st, env, 'GET', '/api/site');
  assert.deepEqual([despues.faq, despues.terms, despues.booking.pay], [limpio.faq, limpio.terms, limpio.booking.pay]);
  assert.equal((await call(st, env, 'GET', `/api/bookings/${tr.booking.token}`)).booking.price, 54000);
  assert.equal((await call(st, env, 'POST', '/api/bookings', { service_id: 1, date: '2026-11-07', time: '10:00', ...who, pay_method: 'transfer' })).booking.price, 60000);
});

test('términos: sin razón social ni CUIT, con el correo de la casa, también en estados guardados', async () => {
  const st = bare(), env = makeEnv();
  const nuevo = (await call(st, env, 'GET', '/api/site')).terms;
  const linea = 'Casa Samadhi · casasamadhi.laplata@gmail.com · Calle 47 N° 679, La Plata, Provincia de Buenos Aires.';
  assert.ok(nuevo.includes(linea));
  st.settings.content.terms = nuevo.replace(linea, 'Casa Samadhi · [Razón social] · CUIT [completar] · Calle 47 N° 679, La Plata, Provincia de Buenos Aires.');
  st.meta.migrations = st.meta.migrations.filter((k) => k !== 'terminos-correo-2026-12');
  assert.equal((await call(st, env, 'GET', '/api/site')).terms, nuevo);
});

test('términos: los minutos que se guarda el horario son los de la configuración', async () => {
  const st = bare(), env = makeEnv();
  st.settings.booking.holdMinutes = 60;
  assert.match(st.settings.content.terms, /reservado durante 30 minutos/);
  st.meta.migrations = st.meta.migrations.filter((k) => k !== 'terminos-minutos-2026-12');
  const { terms } = await call(st, env, 'GET', '/api/site');
  assert.match(terms, /reservado durante 60 minutos/); assert.doesNotMatch(terms, /30 minutos/);
});

test('filtro por período: caja, agenda, turnos, resumen, ganancias, comisiones y clientas suman solo las fechas elegidas', async () => {
  const st = bare(), env = makeEnv();
  st.staff.push({ id: 1, email: 'a@a.com', name: 'A', role: 'admin', password_hash: 'x$clave' },
    { id: 2, email: 'p@a.com', name: 'Pía', role: 'pro', active: true, password_hash: 'x$clave', services: [1], pay: { type: 'basico_comision', percent: 40, base: 300000 }, created_at: '2026-01-05T12:00:00.000Z' });
  st.ids.staff = 2;
  const [admin, pia] = st.staff, get = (p, who = admin) => call(st, env, 'GET', '/api/admin' + p, null, who);
  let id = 900;
  // La seña del día 2 entra a las 23:30 de La Plata, que en UTC ya es el día 3.
  const add = (day, extra = {}) => st.bookings.push({ id: ++id, code: 'T-' + id, token: 't' + id, service_id: 1, service_name: 'Ritual', resource: 'spa', start: `2026-11-${day} 10:00`, duration: 60, price: 50000, deposit: 10000, deposit_due: 10000, deposit_paid: 10000, gift_applied: 0,
    pay_method: 'transfer', name: 'C' + id, email: `c${id}@x.com`, phone: '2215551234', status: 'completed', source: 'panel', created_at: `2026-11-${day}T12:00:00.000Z`, pro_id: 2, pro_name: 'Pía', commission_percent: 40, history: [], ...extra });
  add('01'); add('02', { deposit_at: '2026-11-03T02:30:00.000Z' }); add('03'); add('05', { status: 'confirmed', deposit_paid: 0, pay_method: 'none' }); add('03', { status: 'cancelled', deposit_paid: 0 });
  await call(st, env, 'POST', '/api/admin/cash/moves', { date: '2026-11-02', type: 'out', method: 'efectivo', amount: 4000, concept: 'Insumos' }, admin);

  // Dos días
  const cash = await get('/cash?from=2026-11-02&to=2026-11-03');
  assert.deepEqual([cash.income, cash.expenses, cash.net], [20000, 4000, 16000]);
  assert.deepEqual(cash.series.map((x) => [x.from, x.income]), [['2026-11-03', 10000], ['2026-11-02', 10000]]);
  assert.equal(cash.pending.length, 2);
  // Un día, como siempre, con la caja para cerrar; al revés, se ordena solo.
  const day = await get('/cash?date=2026-11-02');
  assert.equal(day.income, 10000); assert.equal(day.cash.expected, -4000);
  assert.equal((await get('/cash?from=2026-11-03&to=2026-11-02')).income, 20000);
  // La suma de los días da el período.
  const month = await get('/cash?from=2026-11-01&to=2026-11-30');
  let sumDays = 0; for (const x of month.series) sumDays += (await get('/cash?date=' + x.from)).income;
  assert.equal(month.income, sumDays);
  assert.equal((await get('/cash?from=2026-01-01&to=2026-12-31')).series.length, 12); // un año va mes a mes
  await assert.rejects(get('/cash?from=2020-01-01&to=2026-12-31'), (e) => e.status === 422);

  assert.deepEqual((await get('/agenda?from=2026-11-02&to=2026-11-05')).bookings.map((b) => b.start.slice(8, 10)), ['02', '03', '03', '05']);
  assert.equal((await get('/agenda?from=2026-11-02&to=2026-11-05', pia)).bookings.length, 4);
  const list = await get('/bookings?from=2026-11-02&to=2026-11-03');
  assert.deepEqual([list.summary.total, list.summary.active, list.summary.price, list.summary.deposits], [3, 2, 100000, 20000]);

  const dash = (await get('/dashboard?from=2026-11-02&to=2026-11-03')).period;
  assert.deepEqual([dash.income, dash.expenses, dash.bookings, dash.deposits], [20000, 4000, 2, 20000]);

  // Comisiones: el básico es proporcional a los días (3 de 30) y entero en el mes completo.
  const com = await get('/commissions?from=2026-11-01&to=2026-11-03', pia);
  assert.deepEqual([com.done, com.earned, com.base, com.base_partial], [3, 60000, 30000, true]);
  assert.equal((await get('/commissions?month=2026-11', pia)).base, 300000);
  assert.equal((await get('/pros?from=2026-11-01&to=2026-11-03')).pros[0].month.total, 90000);
  const pnl = await get('/pnl?from=2026-11-01&to=2026-11-03');
  assert.deepEqual([pnl.total.income, pnl.total.expenses, pnl.total.commissions, pnl.total.result], [30000, 4000, 90000, -64000]);
  const year = await get('/pnl?months=12');
  assert.equal(year.months.length, 12); assert.equal(year.months[0].month, '2026-11'); assert.equal(year.months.at(-1).month, '2025-12');

  const cl = await get('/clients?from=2026-11-02&to=2026-11-03');
  assert.deepEqual([cl.clients.length, cl.period.visits, cl.period.spent, cl.period.news], [2, 2, 100000, 2]);
  assert.equal((await get('/clients')).period, null);
  // Los movimientos del panel, por la fecha de La Plata.
  assert.equal((await get('/audit?from=2026-11-04')).audit.length, 0);
  assert.ok((await get('/audit?to=2026-11-03')).audit.length > 0);
});
