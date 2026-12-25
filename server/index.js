// Casa Samadhi · servidor: web pública, reservas, gift cards y panel.
import express from 'express';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { turnosPage, thanksPage } from './lib/turnos-page.js';
import { saveImage, deleteImage, readImage } from './lib/images.js';
import { waitUntil } from '@vercel/functions';
import crypto from 'node:crypto';
import { config, ROOT } from './lib/config.js';
import { state, withState, kind, init, visits } from './lib/store.js';
import { sendEmail } from './lib/mail.js';
import { newPushKeys, sendPush } from './lib/push.js';
import { createPayment, readPayment } from './integrations/mercadopago.js';
import { handle, applyPayment, tick, addStaff, ApiError, bookingIcs, niftyBatch, niftyDone, googleJob, googleDone, mpTokenFor, mpAcctFor, saveVisit, VISIT_DAYS, addDays, dayKey, localNow, pushPending, pushTake, pushGone } from './core/spa-core.js';

// ── Contraseñas y sesiones ───────────────────────────────
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [alg, s, h] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !s || !h) return false;
  const a = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const COOKIE = 'casa_samadhi_panel', AGE = 12 * 3600;
const sign = (p) => { const b = Buffer.from(JSON.stringify(p)).toString('base64url'); return `${b}.${crypto.createHmac('sha256', config.sessionSecret).update(b).digest('base64url')}`; };
function verify(t) {
  const [b, mac] = String(t || '').split('.');
  if (!b || !mac) return null;
  const exp = crypto.createHmac('sha256', config.sessionSecret).update(b).digest('base64url');
  if (exp.length !== mac.length || !crypto.timingSafeEqual(Buffer.from(exp), Buffer.from(mac))) return null;
  const p = JSON.parse(Buffer.from(b, 'base64url').toString());
  return p.exp > Date.now() / 1000 ? p : null;
}
const CCOOKIE = 'casa_samadhi_cliente', CAGE = 30 * 24 * 3600;
const readCookie = (req, name = COOKIE) => (req.headers.cookie || '').split(';').map((x) => x.trim().split('=')).find(([k]) => k === name)?.[1];
const setCookie = (res, v, age, name = COOKIE) => res.append('Set-Cookie', `${name}=${v}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${age}${config.publicUrl.startsWith('https') ? '; Secure' : ''}`);

export const env = {
  now: () => Date.now(),
  publicUrl: config.publicUrl,
  mock: config.mp.mock,
  smtp: !!config.mail.smtpUrl,
  createPayment,
  sendEmail,
  hashPassword: async (pw) => hashPassword(pw),
  checkPassword: async (pw, h) => checkPassword(pw, h),
  saveImage,
  deleteImage,
  niftySend,
  visits,
  google: { details: googleDetails, search: googleSearch },
  googleKey: process.env.GOOGLE_PLACES_API_KEY || '',
};

// Google (Places API, la versión nueva): datos y reseñas de la ficha, y búsqueda para elegirla en el panel.
async function googleCall(url, key, fieldMask, init = {}) {
  try {
    const r = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': fieldMask, ...(init.headers || {}) }, signal: AbortSignal.timeout(15000) });
    const d = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, d } : { ok: false, error: `HTTP ${r.status}${d.error?.message ? ' · ' + d.error.message : ''}` };
  } catch (e) { return { ok: false, error: e.name === 'TimeoutError' ? 'no respondió a tiempo' : e.message }; }
}
async function googleDetails(placeId, key) {
  const r = await googleCall(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=es&regionCode=AR`, key, 'id,displayName,formattedAddress,rating,userRatingCount,googleMapsUri,reviews');
  return r.ok ? { ok: true, place: r.d } : r;
}
async function googleSearch(q, key) {
  const r = await googleCall('https://places.googleapis.com/v1/places:searchText', key, 'places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount',
    { method: 'POST', body: JSON.stringify({ textQuery: q, languageCode: 'es', regionCode: 'AR' }) });
  return r.ok ? { ok: true, places: r.d.places || [] } : r;
}

// Nifty: envío firmado (sha256 HMAC del cuerpo con la clave del cliente).
async function niftySend(url, secret, body) {
  try {
    const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nifty-Signature': sig, 'User-Agent': 'Casa Samadhi' }, body, signal: AbortSignal.timeout(15000) });
    const d = await r.json().catch(() => ({}));
    return r.ok && d.ok !== false ? { ok: true } : { ok: false, error: `HTTP ${r.status}${d.error ? ' · ' + d.error : ''}` };
  } catch (e) { return { ok: false, error: e.name === 'TimeoutError' ? 'no respondió a tiempo' : e.message }; }
}

// ── App ──────────────────────────────────────────────────
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'SAMEORIGIN' }); next(); });
// Las fotos de los trabajos viajan como data URL: esas rutas del panel aceptan hasta 12 MB; el resto, 100 KB.
const bigJson = express.json({ limit: '12mb' }), smallJson = express.json({ limit: '100kb' });
app.use((req, res, next) => (/^\/api\/admin\/(services\/\d+\/works|works-before|clients\/photos)|^\/api\/bookings\/[A-Za-z0-9]+\/transfer-sent$/.test(req.path) ? bigJson : smallJson)(req, res, next));

// Límite simple por IP para lo que crea cosas (reservas, gift cards, ingreso al panel).
const hits = new Map();
function limit(max, minutes) {
  return (req, res, next) => {
    const k = req.ip + req.path, now = Date.now();
    const a = (hits.get(k) || []).filter((t) => now - t < minutes * 60e3);
    if (a.length >= max) return res.status(429).json({ error: 'Demasiados intentos seguidos. Esperá unos minutos.' });
    a.push(now); hits.set(k, a); next();
  };
}
app.use(['/api', '/uploads'], (req, res, next) => startup().then(() => next(), next));
app.post(['/api/bookings', '/api/giftcards', '/api/withdrawals'], limit(20, 15));
app.post('/api/bookings/:token/transfer-sent', limit(10, 15));
app.post(['/api/admin/login', '/api/account/login'], limit(10, 15));
app.post('/api/account/register', limit(8, 60));
app.post(['/api/account/forgot', '/api/account/reset'], limit(6, 30));

// Embudo de reservas: el paso al que llegó una visita. No usa el estado, así no espera ni frena a las reservas.
// El límite es alto porque en el celular muchas personas comparten la misma IP.
app.post('/api/visita', limit(600, 15), async (req, res, next) => { try { res.json(await saveVisit(env, req.body)); } catch (e) { next(e); } });

// Webhook de Mercado Pago: se consulta el pago a Mercado Pago (no se confía en lo que llega).
// Se responde al terminar: en Vercel la función se congela apenas responde.
app.post('/api/webhooks/mp', async (req, res) => {
  try {
    const id = req.body?.data?.id || req.query['data.id'] || req.query.id;
    // acct: la seña se cobró con el Mercado Pago de una asesora (se lee con su token).
    const acct = String(req.query.acct || '');
    const key = acct ? await withState((st) => mpTokenFor(st, acct), false) : '';
    if (id && !(req.body?.type && req.body.type !== 'payment') && (!acct || key)) {
      const p = await readPayment(id, key || '');
      if (p) { await withState((st) => applyPayment(st, env, p)); await sendAlerts(); }
    }
  } catch (e) { console.error('Webhook MP:', e.message); }
  res.sendStatus(200);
});
// Vuelta del checkout: confirma enseguida sin esperar al webhook.
app.post('/api/pay/confirm', async (req, res, next) => {
  try {
    const acct = await withState((st) => mpAcctFor(st, req.body?.kind, req.body?.token), false);
    const key = acct ? await withState((st) => mpTokenFor(st, acct), false) : '';
    const p = await readPayment(String(req.body?.payment_id || ''), key || '');
    if (!p || p.kind !== req.body?.kind || p.token !== req.body?.token) return res.json({ ok: false });
    const out = await withState((st) => applyPayment(st, env, p));
    alertsSoon();
    res.json(out);
  } catch (e) { next(e); }
});

// Agregar al calendario (Apple, Outlook…): el turno como archivo .ics.
app.get('/api/bookings/:token/calendar.ics', async (req, res, next) => {
  try {
    const ics = await withState((st) => { const b = st.bookings.find((x) => x.token === req.params.token); return b && { code: b.code, text: bookingIcs(st, env, b) }; }, false);
    if (!ics) return res.status(404).send('No encontramos ese turno.');
    res.type('text/calendar; charset=utf-8').set('Content-Disposition', `attachment; filename="turno-${ics.code}.ics"`).send(ics.text);
  } catch (e) { next(e); }
});
// Tareas programadas (Vercel Cron): libera reservas vencidas, manda recordatorios y los turnos a Nifty.
app.get('/api/cron', async (req, res, next) => {
  if (config.cronSecret && req.get('authorization') !== `Bearer ${config.cronSecret}`) return res.status(401).json({ error: 'No autorizado.' });
  try { res.json({ ok: true, ...(await maintain(true)) }); } catch (e) { next(e); }
});
app.use('/api', async (req, res, next) => {
  try {
    const p = verify(readCookie(req));
    const pc = verify(readCookie(req, CCOOKIE));
    // Las acciones de la cuenta solo aceptan JSON (protección contra envíos desde otros sitios).
    if (req.path.startsWith('/account') && req.method !== 'GET' && !String(req.get('content-type') || '').includes('application/json')) return res.status(403).json({ error: 'Pedido rechazado.' });
    if (req.path.startsWith('/admin') && !['GET', 'HEAD'].includes(req.method) && !['/admin/login'].includes(req.path) && req.get('x-casa-admin') !== '1') return res.status(403).json({ error: 'Pedido rechazado.' });
    const write = req.method !== 'GET';
    const out = await withState((st) => {
      // Quién está logueado se busca dentro del bloqueo, con los datos al día.
      const staff = p ? st.staff.find((u) => u.id === p.uid) : null;
      // "Ver como asesora": la sesión guarda también quién de administración está mirando.
      const viewer = p?.as ? st.staff.find((u) => u.id === p.as) || { id: p.as, missing: true } : null;
      const customer = pc ? (st.customers || []).find((c) => c.id === pc.cid) : null;
      return handle(st, env, { method: req.method, path: '/api' + req.path, query: req.query, body: req.body, staff, viewer, customer, sessionExp: p?.exp });
    }, write);
    if (write) alertsSoon();
    // En Vercel: después de responder, manda a Nifty lo que cambió y corre las tareas pendientes.
    if (config.serverless) waitUntil(maintain(write).catch((e) => console.error('Tareas:', e.message)));
    if (out.session !== undefined) setCookie(res, out.session ? sign({ uid: out.session.staff_id, ...(out.session.as ? { as: out.session.as } : {}), exp: Math.floor(Date.now() / 1000) + AGE }) : '', out.session ? AGE : 0);
    if (out.customerSession !== undefined) setCookie(res, out.customerSession ? sign({ cid: out.customerSession.customer_id, exp: Math.floor(Date.now() / 1000) + CAGE }) : '', out.customerSession ? CAGE : 0, CCOOKIE);
    res.status(out.status).json(out.body);
  } catch (e) { next(e); }
});

// Fotos subidas y comprobantes (en la base de datos o en DATA_DIR/uploads). Los nombres llevan una parte al azar.
app.get('/uploads/:name', async (req, res, next) => {
  try {
    const f = await readImage(req.params.name);
    if (!f) return res.status(404).send('No encontramos esa foto.');
    res.type(f.type).set('Cache-Control', 'public, max-age=2592000, immutable').send(f.data);
  } catch (e) { next(e); }
});
app.use('/admin', express.static(path.join(ROOT, 'admin'), { index: 'index.html' }));
// Turnero en su propia dirección (/turnos, el link para Instagram): la misma página, a pantalla completa y directo en la reserva.
// Páginas de gracias: al reservar, al enviar el comprobante de la transferencia y al tocar un botón de WhatsApp.
app.get(['/gracias-turno', '/gracias-comprobante', '/gracias-whatsapp'], (req, res) => res.type('html').send(thanksPage(readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8'), req.path.endsWith('comprobante') ? 'comprobante' : req.path.endsWith('whatsapp') ? 'whatsapp' : 'turno')));
app.get('/turnos', (req, res) => {
  const [p, q = ''] = req.originalUrl.split('?');
  if (p.endsWith('/')) return res.redirect(302, '/turnos' + (q ? '?' + q : '')); // /turnos/ → /turnos
  res.type('html').send(turnosPage(readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8')));
});
app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'], maxAge: '1h' }));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof ApiError) return res.status(err.status).json({ error: err.message, ...(err.extra || {}) });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'No pudimos leer los datos enviados.' });
  console.error(err);
  res.status(500).json({ error: err.message?.startsWith('Mercado Pago') ? err.message : 'Algo salió mal. Probá de nuevo en un momento.' });
});

// Al arrancar: primer usuario del panel desde .env y contraseña inicial del web master (si todavía no tiene una).
// Se hace una vez por copia del servidor, antes del primer pedido a la API (en Vercel, la base puede tardar en responder).
let started = null;
function startup() {
  started ||= (async () => {
    await init();
    if (!state.staff.some((u) => u.role === 'admin') && config.adminEmail && config.adminPassword) {
      const made = await withState(async (st) => { if (st.staff.some((u) => u.role === 'admin')) return false; await addStaff(st, env, { email: config.adminEmail, password: config.adminPassword, name: 'Administración', role: 'admin' }); return true; });
      if (made) console.log(`Usuario del panel creado: ${config.adminEmail}`);
    }
    // Claves de las notificaciones de turnos nuevos: se crean una vez y quedan guardadas.
    if (!state.push?.keys) await withState((st) => { st.push = { sent: 0, subs: [], ...(st.push || {}) }; st.push.keys ||= newPushKeys(); });
    if (config.webmasterPassword && config.webmasterPassword.length >= 10 && state.staff.some((x) => x.role === 'webmaster' && !x.password_hash)) {
      await withState(async (st) => { const u = st.staff.find((x) => x.role === 'webmaster' && !x.password_hash); if (u) { u.password_hash = hashPassword(config.webmasterPassword); console.log(`Contraseña del web master cargada: ${u.email}`); } });
    }
  })().catch((e) => { started = null; throw e; });
  return started;
}
if (!config.serverless) await startup();
// Nifty: los turnos nuevos o que cambiaron (el envío va fuera del bloqueo, para no frenar las reservas).
async function sendNifty() {
  const job = await withState((st) => niftyBatch(st, env), false);
  if (!job) return 0;
  const res = await niftySend(job.url, job.secret, job.body);
  await withState((st) => niftyDone(st, env, job, res));
  return res.ok ? job.sent.length : 0;
}
// Alarma de turnos nuevos: notificaciones a los teléfonos del equipo (fuera del bloqueo, para no frenar las reservas).
async function sendAlerts() {
  try {
    if (!(await withState((st) => pushPending(st), false))) return;
    const t = await withState((st) => pushTake(st, env));
    if (!t?.jobs.length) return;
    const gone = (await Promise.all(t.jobs.map((j) => sendPush(j, t.keys)))).filter(Boolean);
    if (gone.length) await withState((st) => pushGone(st, gone));
  } catch (e) { console.error('Alarma de turnos:', e.message); }
}
/** Manda los avisos sin demorar la respuesta (en Vercel la función sigue viva hasta que terminan). */
function alertsSoon() { const p = sendAlerts(); if (config.serverless) waitUntil(p); }
// Reseñas de Google: se piden fuera del bloqueo, cada 12 horas como mucho.
async function refreshGoogle(force = false) {
  const job = await withState((st) => googleJob(st, env, force), false);
  if (!job) return false;
  const res = await googleDetails(job.place_id, job.key);
  await withState((st) => googleDone(st, env, job, res));
  return res.ok;
}
// Tareas: libera reservas sin seña, manda recordatorios, vence gift cards.
// Con Postgres se hace con el bloqueo de la base (otra copia del servidor puede estar haciendo lo mismo).
const runTick = () => withState((st) => tick(st, env).then((changed) => ({ save: changed })), kind === 'pg');
let lastTick = 0;
/** Tareas pendientes. En Vercel corre después de cada pedido (las tareas, como mucho una vez por minuto) y con el cron. */
export async function maintain(force = false) {
  const out = {};
  if (force || Date.now() - lastTick > 60e3) { lastTick = Date.now(); await runTick(); out.tareas = true; }
  if (force) out.nifty = await sendNifty();
  else await sendNifty();
  if (force) await visits.prune(addDays(dayKey(localNow(env)), -VISIT_DAYS)).catch((e) => console.error('Visitas:', e.message));
  out.google = await refreshGoogle().catch((e) => (console.error('Google:', e.message), false));
  return out;
}
if (!config.serverless) {
  setInterval(() => sendNifty().catch((e) => console.error('Nifty:', e.message)), 60e3).unref();
  setInterval(() => runTick().catch((e) => console.error('Tareas:', e.message)), 60e3).unref();
  setInterval(() => refreshGoogle().catch((e) => console.error('Google:', e.message)), 10 * 60e3).unref();
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  app.listen(config.port, () => {
    console.log(`Casa Samadhi en ${config.publicUrl} (puerto ${config.port})`);
    if (config.mp.mock) console.log('· MP_SIMULADO=1: los pagos de Mercado Pago son simulados.');
    if (!config.mail.smtpUrl) console.log('· Sin SMTP_URL: los emails quedan registrados en el panel pero no se envían.');
    if (config.ephemeralSecret) console.log('· Falta SESSION_SECRET: las sesiones del panel se cierran al reiniciar.');
  });
}
export { app };
