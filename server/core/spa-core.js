// Lógica de Casa Samadhi: servicios, disponibilidad, turnos con seña, gift cards, eventos y panel.
// Es código puro sobre un objeto de estado: lo usa el servidor (que lo guarda en SQLite) y la vista previa
// (que lo guarda en el navegador). Lo que toca el mundo exterior (Mercado Pago, emails, contraseñas)
// llega por `env`:
//   env.now() → ms · env.publicUrl · env.mock
//   env.createPayment({ kind, token, title, amount, email }) → Promise<url>
//   env.sendEmail({ template, to, subject, html }) → Promise
//   env.hashPassword(pw) / env.checkPassword(pw, hash)
//   env.visits.save(visita) / env.visits.list(desde) → pasos de cada visita por la reserva (van aparte del estado)
import { CATEGORIES, RESOURCES, SERVICES, SITE, HOURS, BOOKING, DEPOSIT_DEFAULT, PAYMENTS, GIFTCARDS, FAQ, FAQ_TRANSFER, TERMS, TERMS_TRANSFER, TERMS_WHO, PROS, WEBMASTER } from './defaults.js';
import { renderEmail, TEMPLATES, GROUPS, VARS, sampleContext, longDate } from './emails.js';

export const STATE_VERSION = 1;
export const EMAIL_DEFAULTS = { enabled: {}, custom: {}, pendingMinutes: 15, thanksHours: 20, giftExpiringDays: 30, dailyHour: 20, reviewUrl: 'https://g.page/r/Ccgo_c9ghAZpECE/review' };
/** Completa ajustes que faltan en estados guardados con versiones anteriores. */
function ensure(st) {
  st.settings.emails = { ...structuredClone(EMAIL_DEFAULTS), ...(st.settings.emails || {}) };
  for (const k of Object.keys(TEMPLATES)) if (st.settings.emails.enabled[k] === undefined) st.settings.emails.enabled[k] = true;
  st.meta = st.meta || { lastDaily: '' };
  st.customers = st.customers || [];
  st.resets = st.resets || [];
  st.crm = st.crm || {};
  st.ids.customer = st.ids.customer || 0;
  st.audit = st.audit || [];
  st.ids.audit = st.ids.audit || 0;
  st.cash = st.cash || { moves: [], closings: [] };
  st.ids.cash = st.ids.cash || 0;
  st.push = { keys: null, sent: 0, subs: [], ...(st.push || {}) };
  st.ids.alert = st.ids.alert || 0;
  st.integrations = st.integrations || {};
  st.integrations.google = { enabled: false, place_id: '', place_name: '', key: '', data: null, fetched_at: '', tried_at: '', last_error: '', ...(st.integrations.google || {}) };
  st.integrations.nifty = { enabled: false, url: '', secret: '', sent: 0, last_ok: '', last_error: '', fails: 0, retry_at: 0, ...(st.integrations.nifty || {}) };
  st.settings.pay = { ...structuredClone(PAYMENTS), ...(st.settings.pay || {}) };
  st.settings.tracking = { ga4: '', gtm: '', ...(st.settings.tracking || {}) };
  migrate(st);
}
/** Cambios de datos que se aplican una sola vez a estados ya guardados (no pisan lo que se edite después). */
const MIGRATIONS = {
  'wa-2026-11': (st) => {
    const site = st.settings.site;
    if (site.ritualsWhatsapp === undefined) site.ritualsWhatsapp = SITE.ritualsWhatsapp;
    if (digits(site.whatsapp) === digits(SITE.ritualsWhatsapp)) site.whatsapp = SITE.whatsapp;
    if (!site.eventsWhatsapp) site.eventsWhatsapp = SITE.eventsWhatsapp;
  },
  'sin-reiki-armonizacion-barras-2026-11': (st) => {
    const fuera = ['reiki', 'armonizacion', 'barras-de-access'];
    st.services = st.services.filter((s) => !fuera.includes(s.slug));
  },
  'alquiler-espacio-2026-11': (st) => {
    const cat = CATEGORIES.find((c) => c.key === 'espacio');
    if (!st.settings.categories.some((c) => c.key === 'espacio')) st.settings.categories.push(structuredClone(cat));
    if (st.services.some((s) => s.slug === 'alquiler-del-espacio')) return;
    const def = SERVICES.find((s) => s.slug === 'alquiler-del-espacio');
    st.ids.service = Math.max(st.ids.service || 0, ...st.services.map((s) => s.id));
    st.services.push({ id: ++st.ids.service, position: st.services.length, visible: true, featured: false, tag: '', short: '', includes: [], image: '', days: [], whatsapp: '', ...structuredClone(def) });
  },
  'faq-pagos-2026-11': (st) => {
    const faq = st.settings.content?.faq;
    if (!faq) return;
    const i = faq.findIndex((f) => f.q === '¿Cuánto es la seña y cómo se descuenta?');
    if (i < 0) return;
    const nuevas = FAQ.filter((f) => f.q === '¿Cuánto es la seña y cómo se paga?' || f.q === '¿Puedo reservar más de un servicio?');
    faq.splice(i, 1, ...nuevas);
  },
  'manicuria-carta-2026-11': (st) => {
    // Nueva carta de manicuría: actualiza los que siguen (mismo id), suma los nuevos y saca los que ya no están.
    const nuevos = SERVICES.filter((s) => s.category === 'manicuria');
    const antes = { 'soft-gel': ['soft-gel-sencillo'], 'retirado-de-esmalte': ['retirado-semi-capping'] };
    const viejos = st.services.filter((s) => s.category === 'manicuria');
    const conManicuria = prosAll(st).filter((p) => (p.services || []).some((id) => viejos.some((s) => s.id === id)));
    st.ids.service = Math.max(st.ids.service || 0, ...st.services.map((s) => s.id));
    const usados = new Set();
    nuevos.forEach((def) => {
      const prev = viejos.find((s) => !usados.has(s.id) && (s.slug === def.slug || (antes[def.slug] || []).includes(s.slug)));
      if (prev) {
        usados.add(prev.id);
        Object.assign(prev, { slug: def.slug, name: def.name, tag: def.tag || '', price: def.price, price_transfer: def.price_transfer ?? null, mode: def.mode, visible: true });
      } else {
        const s = { id: ++st.ids.service, position: 0, visible: true, featured: false, tag: '', short: '', includes: [], image: '', days: [], whatsapp: '', price_transfer: null, deposit: DEPOSIT_DEFAULT, ...structuredClone(def) };
        st.services.push(s); usados.add(s.id);
      }
    });
    for (const p of conManicuria) p.services = [...new Set([...p.services, ...usados])];
    for (const s of viejos) {
      if (usados.has(s.id)) continue;
      if (st.bookings.some((b) => b.service_id === s.id && ACTIVE.includes(b.status))) s.visible = false; // tiene turnos por delante: se oculta
      else {
        st.services = st.services.filter((x) => x.id !== s.id);
        for (const p of prosAll(st)) if (p.services) p.services = p.services.filter((id) => id !== s.id);
      }
    }
    // Orden: la manicuría en el orden de la carta, en el lugar donde estaba.
    const base = Math.min(...viejos.map((s) => s.position));
    const mani = nuevos.map((d) => st.services.find((s) => s.slug === d.slug));
    const hidden = st.services.filter((s) => s.category === 'manicuria' && !mani.includes(s));
    const otros = st.services.filter((s) => s.category !== 'manicuria').sort((a, b) => a.position - b.position);
    const antesM = otros.filter((s) => s.position < base), despues = otros.filter((s) => s.position >= base);
    [...antesM, ...mani, ...hidden, ...despues].forEach((s, i) => (s.position = i));
  },
  'rituales-terraza-2026-11': (st) => {
    // Precios nuevos de los rituales, y la terraza como único espacio para alquilar (el salón de arriba es solo manicuría y pedicuría).
    for (const slug of ['ritual-esencial', 'ritual-profundo', 'alquiler-del-espacio']) {
      const s = st.services.find((x) => x.slug === slug), def = SERVICES.find((x) => x.slug === slug);
      if (!s) continue;
      for (const k of ['name', 'tag', 'price', 'duration', 'short', 'includes', 'image']) s[k] = structuredClone(def[k]);
    }
    for (const key of ['manicuria', 'espacio']) {
      const c = st.settings.categories.find((x) => x.key === key), def = CATEGORIES.find((x) => x.key === key);
      if (c) Object.assign(c, { name: def.name, title: def.title, intro: def.intro });
    }
    const G = st.settings.giftcards;
    if (G?.amounts) G.amounts = G.amounts.map((a) => ({ 55000: 60000, 80000: 90000 })[a] || a);
    const faq = st.settings.content?.faq, nueva = FAQ.find((f) => f.q === '¿Hacen eventos privados?');
    const i = faq ? faq.findIndex((f) => f.q === nueva.q) : -1;
    if (i >= 0) faq[i] = { ...nueva };
  },
  'rituales-placas-2026-11': (st) => {
    // Las explicaciones de cada paso de los rituales, tal como están en las placas.
    for (const slug of ['ritual-esencial', 'ritual-profundo']) {
      const s = st.services.find((x) => x.slug === slug), def = SERVICES.find((x) => x.slug === slug);
      if (s) s.includes = structuredClone(def.includes);
    }
  },
  'profesionales-2026-11': (st) => addDefaultPros(st, new Date().toISOString()),
  'consultas-por-seccion-2026-12': (st) => {
    const site = st.settings.site;
    if (!site.headspaConsultas) site.headspaConsultas = SITE.headspaConsultas;
    if (!site.maniConsultas) site.maniConsultas = SITE.maniConsultas;
  },
  // Link de reseñas de Google de Casa Samadhi, para el email "Gracias por venir".
  'resena-google-2026-12': (st) => {
    st.settings.emails ||= {};
    if (!st.settings.emails.reviewUrl) st.settings.emails.reviewUrl = 'https://g.page/r/Ccgo_c9ghAZpECE/review';
  },
  // El espacio entre turnos pasó de ser uno general a uno por servicio: el que estaba cargado queda en cada servicio.
  'espacio-por-servicio-2026-12': (st) => {
    const g = Math.round(Number(st.settings.booking.gapMinutes) || 0);
    if (g > 0) for (const s of st.services) if (s.gapMinutes === undefined) s.gapMinutes = g;
    delete st.settings.booking.gapMinutes;
  },
  'webmaster-2026-11': (st) => addWebmaster(st, new Date().toISOString()),
  'comision-asesoras-2026-11': (st) => {
    // Las asesoras de la casa cobran el 40% de comisión (si todavía no tenían una cargada).
    for (const p of PROS) {
      const u = st.staff.find((x) => x.role === 'pro' && x.name.trim().toLowerCase() === p.name.toLowerCase());
      if (u && !(Number(u.pay?.percent) > 0)) u.pay = { type: 'comision', base: 0, ...(u.pay || {}), percent: p.percent };
    }
  },
  'trabajos-2026-11': (st) => {
    // Trabajos de ejemplo (antes y después) para los servicios de manicuría que todavía no tienen.
    if (!st.settings.site.worksBefore) st.settings.site.worksBefore = SITE.worksBefore;
    for (const def of SERVICES.filter((x) => x.works)) {
      const s = st.services.find((x) => x.slug === def.slug);
      if (s && !s.works?.length) s.works = structuredClone(def.works);
    }
  },
  'un-whatsapp-2026-11': (st) => {
    // Un solo WhatsApp en toda la web: se dejan de usar el de head spa, el de eventos y los propios de cada servicio.
    Object.assign(st.settings.site, { ritualsWhatsapp: '', eventsWhatsapp: '' });
    for (const s of st.services) s.whatsapp = '';
  },
  'sin-tarot-2026-11': (st) => {
    // Tarot y oráculo deja de ofrecerse, y con él la sección Terapias (era su único servicio).
    const s = st.services.find((x) => x.slug === 'tarot-y-oraculo');
    if (s) {
      if (st.bookings.some((b) => b.service_id === s.id && ACTIVE.includes(b.status))) s.visible = false;
      else { st.services = st.services.filter((x) => x.id !== s.id); for (const p of prosAll(st)) if (p.services) p.services = p.services.filter((id) => id !== s.id); }
    }
    if (!st.services.some((x) => x.category === 'terapias')) st.settings.categories = st.settings.categories.filter((c) => c.key !== 'terapias');
    const site = st.settings.site;
    if (site.announcement === 'Head spa · Manicuría · Terapias · Cafetería — Calle 47 N° 679, La Plata') site.announcement = SITE.announcement;
  },
  'sin-masoterapia-2026-11': (st) => {
    // La masoterapia relajante deja de ofrecerse: se saca (o se oculta si tiene turnos por delante).
    const s = st.services.find((x) => x.slug === 'masoterapia-relajante');
    if (!s) return;
    if (st.bookings.some((b) => b.service_id === s.id && ACTIVE.includes(b.status))) { s.visible = false; return; }
    st.services = st.services.filter((x) => x.id !== s.id);
    for (const p of prosAll(st)) if (p.services) p.services = p.services.filter((id) => id !== s.id);
  },
  'avisos-equipo-2026-11': (st) => {
    // Los avisos al equipo (turno nuevo, transferencias, cancelaciones) van al correo de la casa, si todavía no hay uno cargado.
    if (!st.settings.booking.staffEmails && !st.settings.site.email) st.settings.booking.staffEmails = BOOKING.staffEmails;
  },
  'sena-por-servicio-2026-12': (st) => {
    // La seña deja de ser un % general: cada servicio tiene su monto fijo (arranca en DEPOSIT_DEFAULT).
    for (const s of st.services) if (s.deposit === undefined || s.deposit === null) s.deposit = DEPOSIT_DEFAULT;
    if (st.settings.booking) delete st.settings.booking.depositPercent;
    for (const f of st.settings.content?.faq || []) if (f.a) f.a = f.a.replace('La seña es un porcentaje del servicio y se descuenta del total.', 'La seña es un monto fijo que depende del servicio (lo ves al reservar) y se descuenta del total.');
  },
  'descuento-transferencia-2026-12': (st) => {
    // Pagando por transferencia hay un descuento (settings.pay.transferDiscount): se suma a las preguntas y a los términos.
    if (st.settings.pay && st.settings.pay.transferDiscount === undefined) st.settings.pay.transferDiscount = PAYMENTS.transferDiscount;
    const C = st.settings.content;
    for (const f of C?.faq || []) if (f.a && !f.a.includes(FAQ_TRANSFER)) f.a = f.a.replace('lo confirmamos apenas la recibimos.', `lo confirmamos apenas la recibimos. ${FAQ_TRANSFER}`);
    if (C?.terms && !C.terms.includes(TERMS_TRANSFER)) C.terms = C.terms.replace('El resto se abona en la casa el día del turno.', `El resto se abona en la casa el día del turno.\n${TERMS_TRANSFER}`);
  },
  'terminos-correo-2026-12': (st) => {
    // En los términos no van la razón social ni el CUIT: va el correo de la casa.
    const C = st.settings.content;
    if (C?.terms) C.terms = C.terms.replace(/^Casa Samadhi · .*CUIT.*$/m, TERMS_WHO);
  },
  'sin-descuento-transferencia-2026-12': (st) => {
    // Se deja de ofrecer el descuento por transferencia: queda en 0 y sale de las preguntas y los términos.
    // Los turnos ya reservados conservan el precio con el que se reservaron.
    if (st.settings.pay) st.settings.pay.transferDiscount = 0;
    const C = st.settings.content;
    for (const f of C?.faq || []) if (f.a) f.a = f.a.replace(` ${FAQ_TRANSFER}`, '').replace(FAQ_TRANSFER, '');
    if (C?.terms) C.terms = C.terms.replace(`${TERMS_TRANSFER}\n`, '').replace(TERMS_TRANSFER, '');
  },
  'terminos-minutos-2026-12': (st) => {
    // Los términos dicen cuántos minutos se guarda el horario mientras se paga: los que están en Configuración.
    const C = st.settings.content, min = Number(st.settings.booking?.holdMinutes) || 30;
    if (C?.terms) C.terms = C.terms.replace('el horario queda reservado durante 30 minutos', `el horario queda reservado durante ${min} minutos`);
  },
};
/** El usuario web master (sin contraseña hasta que la defina). */
function addWebmaster(st, at) {
  if (st.staff.some((u) => u.email === WEBMASTER.email)) return;
  st.ids.staff = Math.max(st.ids.staff || 0, ...st.staff.map((u) => u.id || 0));
  st.staff.push({ id: ++st.ids.staff, email: WEBMASTER.email, name: WEBMASTER.name, role: 'webmaster', password_hash: null, created_at: at });
}
/** Suma a las asesoras de la casa (Trinidad) con los servicios de su sección, si todavía no están. */
function addDefaultPros(st, at) {
  st.ids.staff = Math.max(st.ids.staff || 0, ...st.staff.map((u) => u.id || 0));
  for (const p of PROS) {
    const ids = st.services.filter((s) => p.categories.includes(s.category) && s.mode !== 'menu').map((s) => s.id);
    const prev = st.staff.find((u) => u.role === 'pro' && u.name.trim().toLowerCase() === p.name.toLowerCase());
    if (prev) { prev.services = [...new Set([...(prev.services || []), ...ids])]; prev.specialty = prev.specialty || p.specialty; continue; }
    // Sin email ni contraseña: atiende turnos; el acceso al panel y la comisión se cargan en Panel → Asesoras.
    st.staff.push({ id: ++st.ids.staff, email: '', name: p.name, role: 'pro', password_hash: null, created_at: at, active: true, specialty: p.specialty, services: ids, pay: { type: 'comision', percent: p.percent || 0, base: 0 } });
  }
}
function migrate(st) {
  st.meta.migrations = st.meta.migrations || [];
  for (const [k, fn] of Object.entries(MIGRATIONS)) if (!st.meta.migrations.includes(k)) { fn(st); st.meta.migrations.push(k); }
}
/** WhatsApp de un servicio: hay un solo número para toda la casa (el del botón de WhatsApp). */
export function serviceWhatsapp(st) {
  return st.settings.site.whatsapp;
}
export const COLLECTIONS = ['settings', 'services', 'bookings', 'giftcards', 'blocks', 'events', 'withdrawals', 'emails', 'staff', 'payments', 'ids', 'meta', 'customers', 'resets', 'crm', 'audit', 'cash', 'integrations', 'push'];
export const ROLES = { webmaster: 'Web master', admin: 'Administración', staff: 'Recepción', pro: 'Asesora de belleza' };
/** Administración y web master tienen los mismos permisos en el panel. */
// Una asesora también puede ser administradora (is_admin): ve y maneja todo el panel, y sigue atendiendo turnos y cobrando comisión.
export const isAdminRole = (u) => u?.role === 'admin' || u?.role === 'webmaster' || (u?.role === 'pro' && !!u.is_admin);
export const BOOKING_STATUS = { pending_payment: 'Esperando seña', pending_transfer: 'Esperando transferencia', confirmed: 'Confirmado', completed: 'Realizado', cancelled: 'Cancelado', no_show: 'No vino', expired: 'Seña vencida', attention: 'Revisar' };
export const PAY_METHODS = { mp: 'Mercado Pago', transfer: 'Transferencia', local: 'En la casa', gift: 'Gift card', none: 'Sin seña' };
export const PAY_TYPES = { comision: 'Solo comisión', basico_comision: 'Básico + comisión' };
const ACTIVE = ['confirmed', 'pending_payment', 'pending_transfer', 'attention'];
const PENDING = ['pending_payment', 'pending_transfer'];
export const GIFT_STATUS = { pending_payment: 'Esperando pago', active: 'Activa', used: 'Usada', expired: 'Vencida', cancelled: 'Anulada' };

// ── Estado inicial ───────────────────────────────────────
export function seedState() {
  const st = {
    v: STATE_VERSION,
    settings: {
      site: { ...SITE }, booking: { ...BOOKING }, pay: structuredClone(PAYMENTS), hours: structuredClone(HOURS), giftcards: structuredClone(GIFTCARDS),
      resources: structuredClone(RESOURCES), categories: structuredClone(CATEGORIES), content: { faq: structuredClone(FAQ), terms: TERMS }, emails: structuredClone(EMAIL_DEFAULTS),
    },
    meta: { lastDaily: '', migrations: Object.keys(MIGRATIONS) }, customers: [], resets: [], crm: {}, audit: [], cash: { moves: [], closings: [] }, integrations: {}, push: { keys: null, sent: 0, subs: [] },
    services: [], bookings: [], giftcards: [], blocks: [], events: [], withdrawals: [], emails: [], staff: [], payments: [],
    ids: { service: 0, booking: 0, gift: 0, block: 0, event: 0, withdrawal: 0, email: 0, staff: 0, payment: 0, audit: 0, bookingNumber: 1000 },
  };
  SERVICES.forEach((s, i) => st.services.push({ id: ++st.ids.service, position: i, visible: true, featured: false, tag: '', short: '', includes: [], image: '', days: [], whatsapp: '', price_transfer: null, deposit: DEPOSIT_DEFAULT, works: [], ...structuredClone(s) }));
  addDefaultPros(st, new Date(0).toISOString());
  addWebmaster(st, new Date(0).toISOString());
  return st;
}

// ── Utilidades ───────────────────────────────────────────
export class ApiError extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }
const fail = (status, msg, extra) => { throw new ApiError(status, msg, extra); };
const AR_OFFSET = 3 * 3600e3; // Argentina: UTC−3 todo el año
const pad = (n) => String(n).padStart(2, '0');
export const localNow = (env) => new Date(env.now() - AR_OFFSET); // usar con getters UTC
export const dayKey = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const addDays = (key, n) => dayKey(new Date(Date.parse(key + 'T00:00:00Z') + n * 864e5));
export const weekday = (key) => new Date(key + 'T00:00:00Z').getUTCDay();
const toMin = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + (m || 0); };
const toHHMM = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
export const localToMs = (s) => Date.parse(s.replace(' ', 'T') + ':00Z') + AR_OFFSET; // 'YYYY-MM-DD HH:MM' hora argentina → ms
const msToLocal = (ms) => { const d = new Date(ms - AR_OFFSET); return `${dayKey(d)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
const iso = (env) => new Date(env.now()).toISOString();
const digits = (s) => String(s || '').replace(/\D/g, '');
const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(s || '').trim());
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

// ── Período de fechas (el filtro del panel) ──────────────
// Todas las secciones reciben from y to (AAAA-MM-DD, incluidos los dos). month=AAAA-MM sigue andando: es el mes entero.
const isDay = (s) => isDate(s) && Number.isFinite(Date.parse(s + 'T00:00:00Z')) && addDays(s, 0) === s;
const monthRange = (m) => { const [y, mm] = m.split('-').map(Number); return { from: `${m}-01`, to: dayKey(new Date(Date.UTC(y, mm, 0))) }; };
const spanDays = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
/** Período con las dos puntas. Con una sola fecha es ese día; sin fechas, `def`. */
function rangeOf(q, def) {
  let from = isDay(q.from) ? q.from : '', to = isDay(q.to) ? q.to : '';
  if (!from && !to) {
    if (isDay(q.date)) return { from: q.date, to: q.date };
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(q.month || '') ? monthRange(q.month) : def;
  }
  from = from || to; to = to || from;
  if (from > to) [from, to] = [to, from];
  if (spanDays(from, to) > 1100) fail(422, 'Elegí un período de hasta 3 años.');
  return { from, to };
}
/** Filtro para listas, con puntas opcionales: sin from ni to entra todo. */
function inRange(q) {
  let from = isDay(q.from) ? q.from : '', to = isDay(q.to) ? q.to : '';
  if (from && to && from > to) [from, to] = [to, from];
  return (day) => (!from || day >= from) && (!to || day <= to);
}
const hasRange = (q) => isDay(q.from) || isDay(q.to);
const thisMonth = (env) => monthRange(dayKey(localNow(env)).slice(0, 7));
/** Meses que toca un período, cada uno recortado a sus días dentro del período. */
function monthsIn({ from, to }) {
  const out = [];
  for (let k = from.slice(0, 7); k <= to.slice(0, 7);) {
    const m = monthRange(k), a = from > m.from ? from : m.from, b = to < m.to ? to : m.to;
    out.push({ month: k, from: a, to: b, share: spanDays(a, b) / spanDays(m.from, m.to) });
    k = addDays(m.to, 1).slice(0, 7);
  }
  return out;
}
const isTime = (s) => /^\d{2}:\d{2}$/.test(String(s || ''));
const clean = (s, n = 200) => String(s ?? '').trim().slice(0, n);
const fmtMoney = (n) => '$ ' + Math.round(Number(n) || 0).toLocaleString('es-AR');
const randomCode = (n, abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789') => { let s = ''; const a = new Uint32Array(n); crypto.getRandomValues(a); for (const x of a) s += abc[x % abc.length]; return s; };
const token = () => randomCode(28, 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789');
const slugify = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'servicio';
/** Porcentaje de descuento por pagar con transferencia (Configuración → Medios de pago; 0 = sin descuento). */
const transferPct = (st) => (transferAvailable(st) ? Math.min(90, Math.max(0, Number(st.settings.pay.transferDiscount ?? PAYMENTS.transferDiscount) || 0)) : 0);
/** Seña de un servicio: su monto fijo (o el de por defecto), nunca más que el precio. */
export const depositOf = (s) => { const price = Number(s.price) || 0, d = s.deposit ?? DEPOSIT_DEFAULT; return price ? Math.min(price, Math.max(0, Math.round(Number(d) || 0))) : 0; };
const errs = (e) => { const keys = Object.keys(e).filter((k) => e[k]); if (keys.length) fail(422, e[keys[0]], { errors: e }); };

// ── Disponibilidad ───────────────────────────────────────
const blocking = (b, nowMs) => b.status === 'confirmed' || b.status === 'attention' || (PENDING.includes(b.status) && Date.parse(b.hold_until) > nowMs);
function capacityOf(st, resource) { return Math.max(1, Number(st.settings.resources.find((r) => r.key === resource)?.capacity) || 1); }

// ── Asesoras ────────────────────────────────────────
// Son usuarios del panel con rol 'pro'. Si un servicio tiene asesoras asignados, solo se puede
// reservar cuando al menos uno de ellos está libre; el turno queda a nombre de esa persona.
export const prosAll = (st) => st.staff.filter((u) => u.role === 'pro');
export const prosFor = (st, service) => prosAll(st).filter((u) => u.active !== false && (u.services || []).includes(service.id));
const proName = (st, id) => st.staff.find((u) => u.id === id)?.name || '';
/** Minutos libres que quedan después de un servicio (se cargan en cada servicio). No se aplican dentro de una misma reserva de varios servicios. */
const gapMin = (s) => Math.min(120, Math.max(0, Math.round(Number(s?.gapMinutes) || 0)));
const gapAfter = (st, b) => gapMin(st.services.find((s) => s.id === b.service_id));
/** ¿Un turno de [startMin, startMin+dur) (con `gap` libres después) choca con el turno b, contando el tiempo libre de cada uno? */
const clashes = (st, b, startMin, dur, gap, group) => {
  const same = group && b.group === group, from = toMin(b.start.slice(11));
  return startMin < from + b.duration + (same ? 0 : gapAfter(st, b)) && from < startMin + dur + (same ? 0 : gap);
};
function proFree(st, nowMs, proId, date, startMin, dur, ignoreId = null, group = null, gap = 0) {
  return !st.bookings.some((b) => b.pro_id === proId && b.id !== ignoreId && b.start.startsWith(date) && blocking(b, nowMs) && clashes(st, b, startMin, dur, gap, group));
}
// ── Horario de cada asesora ──────────────────────────────
// Cada asesora sigue el horario de la casa (schedule = null) o tiene el suyo: { 0..6: [{ from, to }] }.
// Sus días libres son bloqueos con pro_id. La casa siempre es el límite: fuera del horario de la casa no hay turnos.
const proWeek = (st, p) => (p.schedule ? p.schedule : st.settings.hours);
// Días extra: fechas puntuales en las que atiende aunque ese día de la semana no venga (por ejemplo, un sábado cada tanto).
// Sin horario propio, ese día atiende en el horario de la casa.
const extraWins = (st, p, date) => (p.extra || []).filter((x) => x.date === date).flatMap((x) => (x.from ? [{ from: x.from, to: x.to }] : st.settings.hours[weekday(date)] || []));
function proWorks(st, p, date, startMin, dur) {
  const wins = [...(proWeek(st, p)[weekday(date)] || []), ...extraWins(st, p, date)];
  if (!wins.some((w) => toMin(w.from) <= startMin && startMin + dur <= toMin(w.to))) return false;
  return !st.blocks.some((k) => k.pro_id === p.id && k.date === date && (!k.from || (startMin < (k.to ? toMin(k.to) : 24 * 60) && toMin(k.from) < startMin + dur)));
}
/** Valida una semana de horarios: hasta 3 franjas por día, de HH:MM a HH:MM. */
function weekInput(body) {
  const out = {};
  for (let d = 0; d <= 6; d++) {
    const list = Array.isArray(body?.[d]) ? body[d] : [];
    out[d] = list.filter((w) => w && w.from && w.to).slice(0, 3).map((w) => {
      if (!isTime(w.from) || !isTime(w.to) || w.from >= w.to) fail(422, `Revisá el horario del ${DAY_NAMES[d]}.`);
      return { from: w.from, to: w.to };
    }).sort((a, b) => a.from.localeCompare(b.from));
  }
  return out;
}
const DAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
/** Lo que ve y edita cada asesora (y administración desde su ficha). */
function scheduleView(st, env, p) {
  const today = dayKey(localNow(env));
  return { pro: { id: p.id, name: p.name }, follows: !p.schedule, week: proWeek(st, p), house: st.settings.hours,
    timeoff: st.blocks.filter((k) => k.pro_id === p.id && k.date >= today).sort((a, b) => (a.date + a.from).localeCompare(b.date + b.from)),
    extra: (p.extra || []).filter((x) => x.date >= today).sort((a, b) => a.date.localeCompare(b.date)) };
}
/** Turnos que la asesora tiene en días u horarios en los que ya no va a estar. */
function scheduleConflicts(st, env, p) {
  const nowKey = msToLocal(env.now());
  return st.bookings.filter((b) => b.pro_id === p.id && ACTIVE.includes(b.status) && b.start >= nowKey && !proWorks(st, p, b.start.slice(0, 10), toMin(b.start.slice(11)), b.duration))
    .sort((a, b) => a.start.localeCompare(b.start)).map((b) => ({ id: b.id, code: b.code, start: b.start, name: b.name, service_name: b.service_name }));
}
async function scheduleRoute(st, env, method, sub, body, p, staff) {
  const who = staff.name || staff.email, own = staff.id === p.id ? 'su' : `el de ${p.name}`;
  if (method === 'GET' && !sub[0]) return { ...scheduleView(st, env, p), conflicts: scheduleConflicts(st, env, p) };
  if (method === 'PUT' && !sub[0]) {
    p.schedule = body.follows ? null : weekInput(body.week);
    audit(st, env, staff, `Cambió ${own} horario: ${p.schedule ? Object.entries(p.schedule).filter(([, w]) => w.length).map(([d, w]) => `${DAY_NAMES[d].slice(0, 3)} ${w.map((x) => `${x.from}-${x.to}`).join(' y ')}`).join(' · ') || 'sin días' : 'igual que la casa'}`);
    return { ...scheduleView(st, env, p), conflicts: scheduleConflicts(st, env, p) };
  }
  if (method === 'POST' && sub[0] === 'timeoff') {
    if (!isDate(body.date)) fail(422, 'Elegí el día.');
    const to = body.to_date && isDate(body.to_date) ? body.to_date : body.date;
    if (to < body.date || addDays(body.date, 120) < to) fail(422, 'Revisá el rango de días (máximo 4 meses).');
    if ((body.from && !isTime(body.from)) || (body.to && !isTime(body.to)) || (body.from && body.to && body.from >= body.to)) fail(422, 'Revisá el horario.');
    if (body.date < dayKey(localNow(env))) fail(422, 'Elegí un día de hoy en adelante.');
    for (let d = body.date; d <= to; d = addDays(d, 1)) st.blocks.push({ id: ++st.ids.block, date: d, from: body.from || '', to: body.to || '', resource: 'pro', pro_id: p.id, reason: clean(body.reason, 120) });
    audit(st, env, staff, `${staff.id === p.id ? 'Marcó' : `Marcó para ${p.name}`} ${body.from ? `ausencia el ${body.date} de ${body.from} a ${body.to || 'cierre'}` : `día${to !== body.date ? 's' : ''} libre${to !== body.date ? 's' : ''} ${body.date}${to !== body.date ? ` a ${to}` : ''}`}${body.reason ? ` (${clean(body.reason, 120)})` : ''}`);
    return { ...scheduleView(st, env, p), conflicts: scheduleConflicts(st, env, p) };
  }
  // Días extra (fechas puntuales): uno solo o repetido cada N semanas hasta una fecha.
  if (method === 'POST' && sub[0] === 'extra') {
    if (!isDate(body.date)) fail(422, 'Elegí el día.');
    if (body.date < dayKey(localNow(env))) fail(422, 'Elegí un día de hoy en adelante.');
    if ((body.from && !isTime(body.from)) || (body.to && !isTime(body.to)) || (!!body.from !== !!body.to) || (body.from && body.from >= body.to)) fail(422, 'Revisá el horario (de y a), o dejalo vacío para el horario de la casa.');
    const wd = weekday(body.date), house = st.settings.hours[wd] || [];
    if (!house.length) fail(422, `La casa está cerrada los ${DAY_NAMES[wd]}: primero hay que abrirla ese día en Horarios y bloqueos.`);
    if (body.from && !house.some((w) => w.from <= body.from && body.to <= w.to)) fail(422, `Ese horario queda fuera del horario de la casa de los ${DAY_NAMES[wd]} (${house.map((w) => `${w.from} a ${w.to}`).join(' y ')}).`);
    const every = [0, 1, 2, 3, 4].includes(Number(body.every)) ? Number(body.every) : 0;
    const until = every && isDate(body.until) ? body.until : body.date;
    if (until < body.date || addDays(body.date, 366) < until) fail(422, 'Revisá hasta cuándo se repite (máximo un año).');
    p.extra = (p.extra || []).filter((x) => x.date >= dayKey(localNow(env)));
    const added = [];
    for (let d = body.date; d <= until; d = addDays(d, 7 * (every || 1))) {
      if (p.extra.some((x) => x.date === d && x.from === (body.from || ''))) continue;
      const x = { id: ++st.ids.block, date: d, from: body.from || '', to: body.to || '', note: clean(body.note, 120) };
      p.extra.push(x); added.push(x);
      if (!every) break;
    }
    if (p.extra.length > 120) fail(422, 'Son demasiados días extra: borrá algunos o elegí un rango más corto.');
    if (!added.length) fail(409, 'Ese día ya estaba cargado.');
    audit(st, env, staff, `${staff.id === p.id ? 'Sumó' : `Sumó para ${p.name}`} ${added.length === 1 ? 'el día extra' : `${added.length} días extra`} ${added.map((x) => x.date).join(', ')}${body.from ? ` de ${body.from} a ${body.to}` : ''}`);
    return { ...scheduleView(st, env, p), conflicts: scheduleConflicts(st, env, p) };
  }
  if (method === 'DELETE' && sub[0] === 'extra' && sub[1]) {
    const ids = String(sub[1]).split(',').map(Number);
    const gone = (p.extra || []).filter((x) => ids.includes(x.id));
    if (!gone.length) fail(404, 'No encontramos ese día extra.');
    p.extra = p.extra.filter((x) => !gone.includes(x));
    audit(st, env, staff, `Quitó ${gone.length === 1 ? 'el día extra' : 'los días extra'} ${gone.map((x) => x.date).join(', ')}${staff.id === p.id ? '' : ` de ${p.name}`}`);
    return { ...scheduleView(st, env, p), conflicts: scheduleConflicts(st, env, p) };
  }
  if (method === 'DELETE' && sub[0] === 'timeoff' && sub[1]) {
    const ids = String(sub[1]).split(',').map(Number);
    const gone = st.blocks.filter((k) => ids.includes(k.id) && k.pro_id === p.id);
    if (!gone.length) fail(404, 'No encontramos ese día libre.');
    st.blocks = st.blocks.filter((k) => !gone.includes(k));
    audit(st, env, staff, `Quitó ${gone.length === 1 ? 'el día libre' : 'los días libres'} ${gone[0].date}${gone.length > 1 ? ` a ${gone.at(-1).date}` : ''}${staff.id === p.id ? '' : ` de ${p.name}`}`);
    return { ...scheduleView(st, env, p), conflicts: scheduleConflicts(st, env, p) };
  }
  fail(404, 'No existe esa ruta.');
}
/** Elige quién atiende: la asesora pedida si está libre, o la que tenga menos turnos ese día. */
function pickPro(st, env, service, date, time, { pro = null, ignoreId = null, group = null } = {}) {
  const pros = prosFor(st, service);
  if (!pros.length) return null;
  const nowMs = env.now(), t = toMin(time), dur = Math.max(5, Number(service.duration) || 60);
  const free = pros.filter((p) => (!pro || p.id === Number(pro)) && proWorks(st, p, date, t, dur) && proFree(st, nowMs, p.id, date, t, dur, ignoreId, group, gapMin(service)));
  const load = (p) => st.bookings.filter((b) => b.pro_id === p.id && b.start.startsWith(date) && blocking(b, nowMs)).length;
  return free.sort((a, b) => load(a) - load(b))[0] || null;
}

/** Horarios libres de un servicio para un día. `ignoreId`: turno que se está reprogramando. `pro`: con quién. */
export function slotsFor(st, env, service, date, { ignoreId = null, staff = false, pro = null, group = null } = {}) {
  const B = st.settings.booking;
  const nowMs = env.now();
  const today = dayKey(localNow(env));
  if (!staff && (date < today || date > addDays(today, B.maxDaysAhead))) return [];
  const wd = weekday(date);
  if (service.days?.length && !service.days.includes(wd)) return [];
  const windows = st.settings.hours[wd] || [];
  const dur = Math.max(5, Number(service.duration) || 60);
  const step = Math.max(5, Number(B.slotStep) || 30);
  const cap = capacityOf(st, service.resource);
  const gap = gapMin(service);
  const taken = st.bookings.filter((b) => b.id !== ignoreId && b.resource === service.resource && b.start.startsWith(date) && blocking(b, nowMs));
  const blocks = st.blocks.filter((k) => !k.pro_id && k.date === date && (k.resource === 'all' || k.resource === service.resource))
    .map((k) => [k.from ? toMin(k.from) : 0, k.to ? toMin(k.to) : 24 * 60]);
  const minStart = nowMs + (staff ? 0 : Number(B.minNoticeHours) || 0) * 3600e3;
  const pros = service.id ? prosFor(st, service) : [];
  const cands = pros.length ? (pro ? pros.filter((p) => p.id === Number(pro)) : pros) : null;
  if (cands && !cands.length) return [];
  const out = [];
  for (const w of windows) {
    for (let t = toMin(w.from); t + dur <= toMin(w.to); t += step) {
      const s = `${date} ${toHHMM(t)}`;
      if (localToMs(s) < minStart) continue;
      const overlaps = (r) => t < r[1] && r[0] < t + dur;
      if (blocks.some(overlaps)) continue;
      if (taken.filter((b) => clashes(st, b, t, dur, gap, group)).length >= cap) continue;
      if (cands && !cands.some((p) => proWorks(st, p, date, t, dur) && proFree(st, nowMs, p.id, date, t, dur, ignoreId, group, gap))) continue;
      out.push(toHHMM(t));
    }
  }
  return out;
}

export function availability(st, env, serviceId, from, days = 14, pro = null, ignoreToken = '') {
  const own = ignoreToken ? st.bookings.find((b) => b.token === String(ignoreToken)) : null;
  const s = st.services.find((x) => x.id === Number(serviceId) && x.visible && x.mode === 'online');
  if (!s) fail(404, 'Ese servicio no se reserva online. Escribinos por WhatsApp.');
  const today = dayKey(localNow(env));
  const start = isDate(from) && from > today ? from : today;
  const n = Math.min(62, Math.max(1, Number(days) || 14));
  const out = [];
  for (let i = 0; i < n; i++) { const d = addDays(start, i); out.push({ date: d, slots: slotsFor(st, env, s, d, { pro: Number(pro) || own?.pro_id || null, ignoreId: own?.id || null }) }); }
  return { service_id: s.id, days: out, maxDate: addDays(today, st.settings.booking.maxDaysAhead) };
}

// ── Vistas públicas ──────────────────────────────────────
const MAX_WORKS_PUBLIC = 8; // la web muestra hasta 8 (el celular, hasta 4)
export const MAX_WORKS = 24;
/** Precio pagando por transferencia, o null si no hay descuento. */
const transferPrice = (st, s) => (transferPct(st) && s.mode === 'online' && s.price ? s.price - Math.round(s.price * transferPct(st) / 100) : null);
const publicService = (st, s) => ({ id: s.id, slug: s.slug, category: s.category, name: s.name, tag: s.tag, short: s.short, includes: s.includes, duration: s.duration, price: s.price, price_transfer: transferPrice(st, s), deposit: depositOf(s), mode: s.mode, image: s.image,
  works: (s.works || []).slice(0, MAX_WORKS_PUBLIC).map((w) => ({ id: w.id, after: w.after, before: w.before || '' })), featured: !!s.featured,
  pros: prosFor(st, s).map((p) => ({ id: p.id, name: p.name, photo: p.photo || '', specialty: p.specialty || '' })) });
// ── Cuenta que cobra la seña ─────────────────────────────
// Cada asesora puede tener su Mercado Pago y su cuenta para transferencias: la seña de un turno suyo va ahí.
// Si no los tiene cargados (o la reserva tiene servicios con asesoras distintas), cobra la cuenta de la casa.
const BANK_FIELDS = ['alias', 'cbu', 'holder', 'bank', 'cuit'];
const hasBank = (x) => !!(x && (x.alias || x.cbu));
const payeeOf = (st, b) => (b?.payee_id ? st.staff.find((u) => u.id === b.payee_id && u.role === 'pro') || null : null);
/** Quién cobra la seña de una reserva nueva: la asesora de todos sus servicios, si tiene Mercado Pago o cuenta propia. */
function payeeFor(st, list) {
  const ids = [...new Set(list.map((b) => b.pro_id || 0))];
  const p = ids.length === 1 && ids[0] ? st.staff.find((u) => u.id === ids[0] && u.role === 'pro') : null;
  return p && (p.mp_token || hasBank(p.bank)) ? p : null;
}
/** Token de Mercado Pago para leer un pago: el de la asesora (acct = "pro-ID") o vacío para la casa. */
export function mpTokenFor(st, acct) {
  const m = /^pro-(\d+)$/.exec(String(acct || ''));
  if (!m) return null;
  return st.staff.find((u) => u.id === Number(m[1]) && u.role === 'pro')?.mp_token || null;
}
/** El mismo dato, a partir de la reserva o la gift card (para la vuelta del checkout). */
export function mpAcctFor(st, kind, token) {
  const x = (kind === 'gift' ? st.giftcards : st.bookings).find((y) => y.token === String(token || ''));
  const p = x && payeeOf(st, x);
  return p?.mp_token ? `pro-${p.id}` : '';
}
const mpAccount = (st, b) => { const p = payeeOf(st, b); return p?.mp_token ? { accessToken: p.mp_token, acct: `pro-${p.id}` } : {}; };
// Mercado Pago se carga en la ficha de cada asesora (no hay cuenta general). En la vista previa los pagos son simulados.
const mpReady = (st, env, b) => !!env.mock || !!payeeOf(st, b)?.mp_token;
const anyProMp = (st) => prosAll(st).some((p) => p.active !== false && p.mp_token);
/** La asesora que cobra las gift cards que se compran en la web (Configuración → Gift cards). */
const giftPayee = (st) => { const id = st.settings.giftcards.payee_id; return id ? st.staff.find((u) => u.id === id && u.role === 'pro' && u.mp_token) || null : null; };
const giftOnline = (st, env) => !!env.mock || !!giftPayee(st);
const transferOn = (P) => !!(P.transferEnabled && (P.alias || P.cbu));
/** ¿Alguien puede recibir transferencias? (la casa o alguna asesora con su cuenta) */
const transferAvailable = (st) => transferOn(st.settings.pay) || (!!st.settings.pay.transferEnabled && prosAll(st).some((p) => p.active !== false && hasBank(p.bank)));
const mpOn = (P) => P.mpEnabled !== false;
export function publicSite(st, env) {
  const S = st.settings;
  const today = dayKey(localNow(env));
  return {
    site: S.site,
    categories: S.categories,
    services: st.services.filter((s) => s.visible).sort((a, b) => a.position - b.position).map((s) => publicService(st, s)),
    hours: S.hours,
    booking: { cancelHours: S.booking.cancelHours, maxDaysAhead: S.booking.maxDaysAhead, holdMinutes: S.booking.holdMinutes,
      pay: { mp: mpOn(S.pay) && (!!env.mock || anyProMp(st)), transfer: transferAvailable(st), transferHoldHours: S.pay.transferHoldHours, transferDiscount: transferPct(st) } },
    // Sin una asesora con Mercado Pago que las cobre, las gift cards no se venden online (se siguen usando al reservar).
    giftcards: { ...S.giftcards, enabled: !!S.giftcards.enabled && giftOnline(st, env) },
    events: st.events.filter((e) => e.active && e.date >= today).sort((a, b) => (a.date + a.from).localeCompare(b.date + b.from)),
    faq: S.content.faq,
    terms: S.content.terms,
    reviews: googlePublic(st),
    // Google Analytics 4 y Google Tag Manager (Configuración → Medición): la web los carga si están.
    tracking: { ga4: S.tracking?.ga4 || '', gtm: S.tracking?.gtm || '' },
    mock: !!env.mock,
  };
}
/** Los turnos que se reservaron juntos (varios servicios en una misma reserva). */
export const groupOf = (st, b) => (b.group ? st.bookings.filter((x) => x.group === b.group) : [b]).sort((a, c) => a.start.localeCompare(c.start) || a.id - c.id);
const sum = (list, k) => list.reduce((a, x) => a + (Number(x[k]) || 0), 0);
/** Categoría y slug del servicio de un turno (para los eventos del Meta Pixel: separan head spa de manicuría). */
const svcMeta = (st, id) => { const s = st.services.find((x) => x.id === id); return { category: s?.category || '', slug: s?.slug || '' }; };
/** Una reserva vista como un todo: suma precios y señas y lista cada servicio. Es lo que ven la clienta y los emails. */
function groupView(st, b) {
  const list = groupOf(st, b);
  const act = list.find((x) => ACTIVE.includes(x.status)) || list.find((x) => x.status === 'completed') || list[0];
  return {
    ...act, id: list[0].id, code: list[0].code, token: list[0].token, start: list[0].start, service_id: list[0].service_id,
    service_name: list.map((x) => x.service_name).join(' + '),
    duration: sum(list, 'duration'), price: sum(list, 'price'), transfer_discount: sum(list, 'transfer_discount'), deposit: sum(list, 'deposit'), deposit_due: sum(list, 'deposit_due'), deposit_paid: sum(list, 'deposit_paid'), gift_applied: sum(list, 'gift_applied'),
    pro_name: [...new Set(list.map((x) => x.pro_name).filter(Boolean))].join(' y '),
    items: list.map((x) => ({ id: x.id, code: x.code, service_name: x.service_name, ...svcMeta(st, x.service_id), start: x.start, duration: x.duration, price: x.price, pro_name: x.pro_name || '', status: x.status, status_label: BOOKING_STATUS[x.status] })),
  };
}
/** Datos para transferir la seña: los de la asesora que cobra (si los tiene) o los de la casa. */
function payInfo(st, b = null) {
  const p = b && payeeOf(st, b);
  if (p && hasBank(p.bank)) return { ...Object.fromEntries(BANK_FIELDS.map((k) => [k, p.bank[k] || ''])), pro_name: p.name };
  const P = st.settings.pay;
  return { alias: P.alias, cbu: P.cbu, holder: P.holder, bank: P.bank, cuit: P.cuit };
}
function publicBooking(st, env, b) {
  const g = groupView(st, b);
  return {
    code: g.code, token: g.token, status: g.status, status_label: BOOKING_STATUS[g.status], service_name: g.service_name, start: g.start, when: longDate(g.start), duration: g.duration,
    price: g.price, transfer_discount: g.transfer_discount, deposit: g.deposit, deposit_due: g.deposit_due, deposit_paid: g.deposit_paid, gift_applied: g.gift_applied, name: g.name, email: g.email, pro_name: g.pro_name,
    items: g.items.map(({ id, ...it }) => ({ ...it, when: longDate(it.start) })),
    whatsapp: serviceWhatsapp(st, st.services.find((s) => s.id === g.service_id)),
    pay_method: g.pay_method || '', pay_method_label: PAY_METHODS[g.pay_method] || '',
    transfer: g.status === 'pending_transfer' ? { ...payInfo(st, b), amount: g.deposit_due, notified: !!g.transfer_notified, has_proof: !!b.transfer_proof, can_mp: mpOn(st.settings.pay) && mpReady(st, env, b) } : null,
    hold_until: g.hold_until, pay_url: g.status === 'pending_payment' ? g.pay_url : null,
    can_cancel: ACTIVE.includes(g.status) && g.status !== 'attention' && localToMs(g.start) - env.now() > st.settings.booking.cancelHours * 3600e3,
    // Cambiar de día u horario: un solo servicio, confirmado y con la anticipación de la política de cancelación.
    can_reschedule: g.status === 'confirmed' && g.items.length === 1 && localToMs(g.start) - env.now() > st.settings.booking.cancelHours * 3600e3,
    service_id: g.service_id,
    calendar: ['confirmed', 'pending_transfer', 'attention'].includes(g.status) ? calendarLinks(st, env, b) : null,
  };
}
function publicGift(g) {
  return { token: g.token, status: g.status, status_label: GIFT_STATUS[g.status], amount: g.amount, balance: g.balance, service_name: g.service_name, buyer_name: g.buyer_name, to_name: g.to_name, message: g.message,
    code: g.status === 'pending_payment' ? null : g.code, expires_at: g.expires_at, pay_url: g.status === 'pending_payment' ? g.pay_url : null };
}

// ── Emails ───────────────────────────────────────────────
async function sendEmail(st, env, template, to, ctx, ref = {}) {
  if (!to) return;
  ensure(st);
  const E = st.settings.emails;
  if (E.enabled[template] === false && !ref.test) return;
  const svc = ctx.booking && st.services.find((s) => s.id === ctx.booking.service_id);
  const site = svc ? { ...st.settings.site, whatsapp: serviceWhatsapp(st, svc) } : st.settings.site;
  if (ctx.booking?.token && !ctx.cal) ctx = { ...ctx, cal: calendarLinks(st, env, ctx.booking) };
  let { subject, html } = renderEmail(template, { site, cancelHours: st.settings.booking.cancelHours, home: env.publicUrl + '/', reviewUrl: E.reviewUrl, pay: payInfo(st, ctx.booking?.token ? st.bookings.find((x) => x.token === ctx.booking.token) || ctx.booking : null), ...ctx }, E.custom[template] || {});
  if (ref.test) subject = '[Prueba] ' + subject;
  const id = ++st.ids.email;
  const row = { id, at: iso(env), template, to, subject, html, status: 'enviando', ...ref };
  st.emails.push(row);
  if (st.emails.length > 600) st.emails.splice(0, st.emails.length - 600);
  try { const r = await env.sendEmail({ template, to, subject, html }); row.status = r === 'sin-smtp' ? 'sin configurar' : 'enviado'; } catch (e) { row.status = 'error'; row.error = String(e.message || e).slice(0, 200); }
}
export const staffTo = (st) => st.settings.booking.staffEmails || st.settings.site.email || '';
const bookingLink = (env, b) => `${env.publicUrl}/turnos#turno/${b.token}`;
// ── Agregar al calendario ────────────────────────────────
const calStamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** Links para agendar el turno: Google Calendar y un archivo .ics (Apple, Outlook y el resto). */
export function calendarLinks(st, env, b) {
  const g = groupView(st, b), site = st.settings.site;
  const from = localToMs(g.start), to = from + (Number(g.duration) || 60) * 60e3;
  const title = `${g.service_name} · Casa Samadhi`;
  const details = `Código ${g.code}${g.pro_name ? ` · Te atiende ${g.pro_name}` : ''}. Ver, cambiar o cancelar: ${bookingLink(env, b)}`;
  const where = `Casa Samadhi, ${site.address}, ${site.city}`;
  const google = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${calStamp(from)}/${calStamp(to)}&details=${encodeURIComponent(details)}&location=${encodeURIComponent(where)}&ctz=America/Argentina/Buenos_Aires`;
  return { google, ics: `${env.publicUrl}/api/bookings/${b.token}/calendar.ics` };
}
/** El turno como evento de calendario (.ics), con un aviso 2 horas antes. */
export function bookingIcs(st, env, b) {
  const g = groupView(st, b), site = st.settings.site;
  const from = localToMs(g.start), to = from + (Number(g.duration) || 60) * 60e3;
  const t = (s) => String(s || '').replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Casa Samadhi//Turnos//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${g.code}-${b.token.slice(0, 8)}@casasamadhi`, `DTSTAMP:${calStamp(env.now())}`, `DTSTART:${calStamp(from)}`, `DTEND:${calStamp(to)}`,
    `SUMMARY:${t(`${g.service_name} · Casa Samadhi`)}`, `LOCATION:${t(`Casa Samadhi, ${site.address}, ${site.city}`)}`,
    `DESCRIPTION:${t(`Código ${g.code}${g.pro_name ? ` · Te atiende ${g.pro_name}` : ''}. Ver, cambiar o cancelar: ${bookingLink(env, b)}`)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', `DESCRIPTION:${t(`Turno en Casa Samadhi: ${g.service_name}`)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n') + '\r\n';
}
const giftLink = (env, g) => `${env.publicUrl}/#gift/${g.token}`;
/** Email a la clienta sobre la reserva completa (una sola vez aunque tenga varios servicios). */
const mailClient = (st, env, template, b, extra = {}) => { const g = groupView(st, b); return sendEmail(st, env, template, g.email, { booking: g, link: bookingLink(env, g), ...extra }, { booking_id: g.id }); };
const mailTeam = (st, env, template, b, extra = {}) => { const g = groupView(st, b); return sendEmail(st, env, template, staffTo(st), { booking: g, ...extra }, { booking_id: g.id }); };
/** Aviso a cada asesora por sus turnos de la reserva. */
async function mailPros(st, env, template, list) {
  for (const x of list) {
    const p = x.pro_id && st.staff.find((u) => u.id === x.pro_id);
    if (p?.email && p.active !== false) await sendEmail(st, env, template, p.email, { booking: x, pro: { name: p.name }, commission: commissionOf(st, x) }, { booking_id: x.id });
  }
}

// ── Turnos ───────────────────────────────────────────────
function findGift(st, env, code) {
  const c = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!c) return null;
  const g = st.giftcards.find((x) => x.code.replace(/[^A-Z0-9]/g, '') === c);
  if (!g || g.status === 'pending_payment' || g.status === 'cancelled') fail(422, 'No encontramos esa gift card. Revisá el código.', { errors: { gift_code: 'No encontramos esa gift card. Revisá el código.' } });
  if (g.status === 'expired' || Date.parse(g.expires_at) < env.now()) fail(422, 'Esa gift card está vencida.', { errors: { gift_code: 'Esa gift card está vencida.' } });
  if (g.balance <= 0) fail(422, 'Esa gift card ya no tiene saldo.', { errors: { gift_code: 'Esa gift card ya no tiene saldo.' } });
  return g;
}
function refundGift(st, b) {
  if (!b.gift_applied || !b.gift_id) return;
  const g = st.giftcards.find((x) => x.id === b.gift_id);
  if (g) { g.balance += b.gift_applied; if (g.status === 'used') g.status = 'active'; g.history.push({ at: new Date().toISOString(), amount: b.gift_applied, note: `Devuelto por turno ${b.code}` }); }
  b.gift_applied = 0;
}
const svcLabel = (s) => s.name + (s.tag && s.category === 'manicuria' ? ` · ${s.tag}` : '');

/** Descuento por transferencia: baja el precio del turno (sobre lo que no cubre la gift card). La seña no cambia, salvo que supere el precio nuevo. */
function applyTransferDiscount(st, b) {
  const off = Math.round((b.price - b.gift_applied) * transferPct(st) / 100);
  if (!off) return;
  b.without_transfer = { price: b.price, deposit: b.deposit, deposit_due: b.deposit_due }; // por si después paga con Mercado Pago
  b.transfer_discount = off;
  b.price -= off;
  b.deposit = Math.min(b.deposit, b.price);
  b.deposit_due = Math.max(0, b.deposit - b.gift_applied);
}

/**
 * Reserva desde la web. Acepta uno o varios servicios (`items`, hasta 4) que se pagan con una sola seña,
 * por Mercado Pago (`pay_method: 'mp'`) o por transferencia (`'transfer'`).
 */
async function createBooking(st, env, body, customer = null) {
  const raw = Array.isArray(body.items) && body.items.length ? body.items : [{ service_id: body.service_id, date: body.date, time: body.time, pro_id: body.pro_id }];
  if (raw.length > 4) fail(422, 'Podés reservar hasta 4 servicios juntos.');
  const items = raw.map((it) => {
    const s = st.services.find((x) => x.id === Number(it?.service_id) && x.visible);
    if (!s) fail(404, 'Elegí un servicio.');
    if (s.mode !== 'online') fail(422, `${s.name} se coordina por WhatsApp.`);
    if (!isDate(it.date) || !isTime(it.time)) fail(422, 'Elegí el día y el horario.');
    return { s, date: it.date, time: it.time, pro: Number(it.pro_id) || null };
  });
  const e = {
    name: clean(body.name).length < 3 ? 'Escribí tu nombre y apellido.' : '',
    email: !isEmail(body.email) ? 'Revisá el email: ahí te llega la confirmación.' : '',
    phone: digits(body.phone).length < 8 ? 'Dejanos un teléfono con WhatsApp.' : '',
    accept: !body.accept ? 'Para reservar tenés que aceptar las condiciones.' : '',
  };
  errs(e);
  // Una misma persona no puede estar en dos servicios a la vez.
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], c = items[j];
    if (a.date === c.date && toMin(a.time) < toMin(c.time) + c.s.duration && toMin(c.time) < toMin(a.time) + a.s.duration) fail(409, `${a.s.name} y ${c.s.name} se superponen. Elegí otro horario para uno de los dos.`, { taken: true });
  }
  const P = st.settings.pay;
  let gift = null, giftLeft = 0;
  const total = items.reduce((a, it) => a + (Number(it.s.price) || 0), 0);
  if (clean(body.gift_code)) { gift = findGift(st, env, body.gift_code); giftLeft = Math.min(gift.balance, total); }
  const giftTotal = giftLeft;
  const group = items.length > 1 ? `G-${randomCode(8)}` : null;
  const made = [];
  try {
    for (const it of items) {
      if (!slotsFor(st, env, it.s, it.date, { pro: it.pro, group }).includes(it.time)) fail(409, items.length > 1 ? `El horario de ${it.s.name} se acaba de ocupar. Elegí otro, por favor.` : 'Ese horario se acaba de ocupar. Elegí otro, por favor.', { taken: true });
      const pro = pickPro(st, env, it.s, it.date, it.time, { pro: it.pro, group });
      const price = Number(it.s.price) || 0;
      const deposit = depositOf(it.s);
      const giftApplied = Math.min(giftLeft, price); giftLeft -= giftApplied;
      const b = {
        id: ++st.ids.booking, code: `T-${++st.ids.bookingNumber}`, token: token(), group, service_id: it.s.id, service_name: svcLabel(it.s), resource: it.s.resource,
        pro_id: pro?.id || null, pro_name: pro?.name || '',
        start: `${it.date} ${it.time}`, duration: Number(it.s.duration) || 60, price, deposit, deposit_due: Math.max(0, deposit - giftApplied), deposit_paid: 0, gift_id: giftApplied ? gift.id : null, gift_code: giftApplied ? gift.code : '', gift_applied: giftApplied,
        name: clean(body.name, 80), email: clean(body.email, 120).toLowerCase(), phone: clean(body.phone, 40), notes: clean(body.notes, 500),
        status: 'confirmed', source: 'web', created_at: iso(env), customer_id: customer?.id || null, pay_method: 'none',
        hold_until: iso(env), reminded: false, refund_pending: false, pay_url: null, payment_id: null, history: [],
      };
      b.attr = originInput(body.origen); // de dónde vino la clienta (para el embudo de Nifty y las campañas)
      if (isVisitId(body.visita)) b.visit = body.visita; // para saber si esa visita terminó en un turno confirmado
      st.bookings.push(b); made.push(b);
    }
  } catch (err) {
    for (const b of made) st.bookings.splice(st.bookings.indexOf(b), 1);
    throw err;
  }
  if (gift && giftTotal) { gift.balance -= giftTotal; if (gift.balance <= 0) gift.status = 'used'; gift.history.push({ at: iso(env), amount: -giftTotal, note: `Turno ${made[0].code}` }); }
  let due = sum(made, 'deposit_due');
  const lead = made[0];
  const payee = payeeFor(st, made);
  if (payee) for (const b of made) b.payee_id = payee.id;
  if (due > 0) {
    const canTransfer = !!P.transferEnabled && (hasBank(payee?.bank) || transferOn(P));
    const canMp = mpOn(P) && mpReady(st, env, lead);
    if (body.pay_method === 'transfer' && !canTransfer && canMp && transferPct(st)) {
      // La clienta vio el precio con descuento por transferencia, pero quien la atiende no puede recibirla: que elija de nuevo, sin cobrarle otro precio.
      for (const b of made) { refundGift(st, b); st.bookings.splice(st.bookings.indexOf(b), 1); }
      fail(422, 'Este turno no se puede pagar por transferencia. Elegí Mercado Pago para reservarlo.', { errors: { pay_method: 'No disponible' }, motivo: 'sin_cobro' });
    }
    const method = body.pay_method === 'transfer' && canTransfer ? 'transfer' : canMp ? 'mp' : canTransfer ? 'transfer' : '';
    if (!method) {
      // Nadie puede cobrar esta seña online (la asesora no tiene Mercado Pago ni cuenta, y la casa tampoco): no se reserva.
      for (const b of made) { refundGift(st, b); st.bookings.splice(st.bookings.indexOf(b), 1); }
      fail(409, 'Por ahora este turno no se puede señar online. Escribinos por WhatsApp y te lo reservamos.', { motivo: 'sin_cobro' });
    }
    let holdUntil = env.now() + (Number(st.settings.booking.holdMinutes) || 30) * 60e3;
    if (method === 'transfer') {
      // La transferencia tiene que llegar antes del turno: se guarda hasta X horas o hasta 1 hora antes, lo que pase primero.
      holdUntil = Math.min(env.now() + (Number(P.transferHoldHours) || 12) * 3600e3, localToMs(lead.start) - 3600e3);
      if (holdUntil < env.now() + 30 * 60e3) {
        for (const b of made) { refundGift(st, b); st.bookings.splice(st.bookings.indexOf(b), 1); }
        fail(422, mpOn(P) ? 'El turno es muy pronto para esperar una transferencia: pagá la seña con Mercado Pago.' : 'El turno es muy pronto para esperar una transferencia: elegí un horario más adelante o escribinos por WhatsApp.', { errors: { pay_method: 'Muy pronto para transferir' }, motivo: 'muy_pronto' });
      }
    }
    if (method === 'transfer') { for (const b of made) applyTransferDiscount(st, b); due = sum(made, 'deposit_due'); }
    for (const b of made) Object.assign(b, { status: method === 'transfer' ? 'pending_transfer' : 'pending_payment', pay_method: method, hold_until: new Date(holdUntil).toISOString() });
    if (method === 'mp') {
      const url = await env.createPayment({ kind: 'booking', token: lead.token, title: `Seña · ${made.map((b) => b.service_name).join(' + ')} · ${longDate(lead.start)}`, amount: due, email: lead.email, ref: lead.code, ...mpAccount(st, lead) });
      for (const b of made) b.pay_url = url;
    } else {
      for (const b of made) b.history.push({ at: iso(env), text: `Reservado: seña de ${fmtMoney(due)} por transferencia, a verificar${b.transfer_discount ? ` · descuento por transferencia ${fmtMoney(b.transfer_discount)}` : ''}` });
      await mailClient(st, env, 'booking_transfer', lead, { holdUntil: longDate(msToLocal(Date.parse(lead.hold_until))) });
      await mailTeam(st, env, 'staff_transfer', lead);
      alertNew(st, env, made);
    }
  } else {
    for (const b of made) { b.pay_method = giftTotal ? 'gift' : 'none'; b.history.push({ at: iso(env), text: giftTotal ? 'Confirmado con gift card' : 'Confirmado sin seña' }); }
    alertNew(st, env, made);
    await confirmEmails(st, env, lead);
  }
  return { booking: publicBooking(st, env, lead), pay_url: lead.pay_url };
}
/** Confirmación: email a la clienta, al equipo (si no lo confirmó el equipo mismo) y a cada asesora. */
async function confirmEmails(st, env, b, { byStaff = false } = {}) {
  const list = groupOf(st, b).filter((x) => x.status === 'confirmed');
  await mailClient(st, env, 'booking_confirmed', b);
  if (!byStaff) await mailTeam(st, env, 'booking_staff', b);
  await mailPros(st, env, 'pro_booking', list);
}
/** Cancela un turno o, con `whole`, toda la reserva. */
async function cancelBooking(st, env, b, by, { whole = false, reason = '', notify = true, message = '' } = {}) {
  const list = (whole ? groupOf(st, b) : [b]).filter((x) => ACTIVE.includes(x.status));
  if (!list.length) fail(409, 'Ese turno ya no está activo.');
  for (const x of list) {
    x.status = 'cancelled';
    x.refund_pending = x.deposit_paid > 0;
    refundGift(st, x);
    x.history.push({ at: iso(env), text: `Cancelado por ${by}${reason ? `: ${reason}` : ''}` });
  }
  const g = list.length > 1 ? groupView(st, list[0]) : { ...list[0], items: null };
  if (notify && g.email) await sendEmail(st, env, 'booking_cancelled', g.email, { booking: g, message }, { booking_id: list[0].id });
  if (by === 'la clienta') await sendEmail(st, env, 'staff_cancelled', staffTo(st), { booking: g }, { booking_id: list[0].id });
  await mailPros(st, env, 'pro_cancelled', list);
  return list;
}
/** La administración confirma que llegó la transferencia (o que no llegó). */
async function settleTransfer(st, env, b, staff, ok, amount = null) {
  const list = groupOf(st, b).filter((x) => x.status === 'pending_transfer' || (x.status === 'expired' && x.pay_method === 'transfer'));
  if (!list.length) fail(409, 'Esta reserva no está esperando una transferencia.');
  const who = staff.name || staff.email;
  if (!ok) {
    for (const x of list) x.status = 'confirmed'; // para poder cancelarlos con el flujo normal
    await cancelBooking(st, env, list[0], who, { whole: true, reason: 'no se recibió la transferencia' });
    return;
  }
  const due = sum(list, 'deposit_due');
  const got = amount === null || amount === '' ? due : Math.max(0, Math.round(Number(amount) || 0));
  for (const x of list) {
    const free = x.status === 'pending_transfer' || slotsFor(st, env, { ...(st.services.find((s) => s.id === x.service_id) || x), duration: x.duration, resource: x.resource, days: [] }, x.start.slice(0, 10), { ignoreId: x.id, staff: true, pro: x.pro_id, group: x.group }).includes(x.start.slice(11));
    x.deposit_paid = due ? Math.round(got * (x.deposit_due / due)) : 0; x.deposit_at = iso(env);
    x.status = free ? 'confirmed' : 'attention';
    x.history.push({ at: iso(env), text: free ? `Transferencia recibida (${fmtMoney(x.deposit_paid)}), confirmada por ${who}` : `Transferencia recibida fuera de término y el horario ya estaba ocupado (${who}): reprogramar o devolver` });
  }
  if (list.every((x) => x.status === 'confirmed')) await confirmEmails(st, env, list[0], { byStaff: true });
}

// ── Gift cards ───────────────────────────────────────────
function newGiftCode(st) { let c; do { c = `CS-${randomCode(4)}-${randomCode(4)}`; } while (st.giftcards.some((g) => g.code === c)); return c; }
async function createGift(st, env, body, { staff = null } = {}) {
  const G = st.settings.giftcards;
  if (!G.enabled && !staff) fail(403, 'Las gift cards no están disponibles en este momento.');
  let amount = Math.round(Number(body.amount) || 0), serviceName = '';
  if (body.service_id) {
    const s = st.services.find((x) => x.id === Number(body.service_id) && x.visible && x.price);
    if (!s) fail(422, 'Elegí un ritual o un monto.');
    amount = s.price; serviceName = s.name;
  }
  const e = {
    amount: !(amount >= (staff ? 1000 : Number(G.min) || 0)) ? `El monto mínimo es ${fmtMoney(G.min)}.` : amount > 2000000 ? 'Ese monto es demasiado alto.' : '',
    buyer_name: clean(body.buyer_name).length < 3 ? 'Escribí tu nombre.' : '',
    buyer_email: !staff && !isEmail(body.buyer_email) ? 'Revisá tu email: ahí te mandamos la gift card.' : '',
    to_email: body.send_to_recipient && !isEmail(body.to_email) ? 'Revisá el email de quien la recibe.' : '',
    accept: !staff && !body.accept ? 'Tenés que aceptar las condiciones.' : '',
  };
  errs(e);
  const g = {
    id: ++st.ids.gift, code: newGiftCode(st), token: token(), amount, balance: amount, service_id: body.service_id ? Number(body.service_id) : null, service_name: serviceName,
    buyer_name: clean(body.buyer_name, 80), buyer_email: clean(body.buyer_email, 120).toLowerCase(), to_name: clean(body.to_name, 80), to_email: clean(body.to_email, 120).toLowerCase(),
    message: clean(body.message, 240), send_to_recipient: !!body.send_to_recipient, status: staff ? 'active' : 'pending_payment', source: staff ? 'local' : 'web',
    created_at: iso(env), paid_at: staff ? iso(env) : null, expires_at: null, pay_url: null, payment_id: null, history: [],
  };
  if (staff) { g.expires_at = new Date(env.now() + G.validityDays * 864e5).toISOString(); g.history.push({ at: iso(env), amount, note: `Emitida en el local por ${staff.name || staff.email}` }); }
  if (!staff) {
    if (!giftOnline(st, env)) fail(409, 'Por ahora las gift cards se compran en la casa o por WhatsApp.');
    const p = giftPayee(st); if (p) g.payee_id = p.id;
  }
  st.giftcards.push(g);
  if (!staff) g.pay_url = await env.createPayment({ kind: 'gift', token: g.token, title: `Gift card Casa Samadhi · ${serviceName || fmtMoney(amount)}`, amount, email: g.buyer_email, ref: g.code, ...mpAccount(st, g) });
  else if (g.buyer_email) await giftEmails(st, env, g);
  return { gift: publicGift(g), pay_url: g.pay_url };
}
async function giftEmails(st, env, g) {
  await sendEmail(st, env, 'giftcard_buyer', g.buyer_email, { gift: g, link: giftLink(env, g) }, { gift_id: g.id });
  if (g.send_to_recipient && g.to_email) await sendEmail(st, env, 'giftcard_recipient', g.to_email, { gift: g, link: giftLink(env, g) }, { gift_id: g.id });
}

// ── Pagos (Mercado Pago o simulado) ──────────────────────
/** Resultado de un pago: lo llama el webhook de Mercado Pago, la vuelta del checkout o el pago simulado. */
export async function applyPayment(st, env, { kind, token: tk, status, amount, payment_id }) {
  st.payments.push({ id: ++st.ids.payment, at: iso(env), kind, token: tk, status, amount, payment_id });
  if (st.payments.length > 1000) st.payments.splice(0, st.payments.length - 1000);
  if (kind === 'booking') {
    const b = st.bookings.find((x) => x.token === tk);
    if (!b) return { ok: false };
    const list = groupOf(st, b);
    if (b.payment_id && b.payment_id === payment_id) return { ok: true, booking: publicBooking(st, env, b) };
    if (status !== 'approved') { for (const x of list) x.history.push({ at: iso(env), text: `Pago ${status}` }); return { ok: true, booking: publicBooking(st, env, b) }; }
    const open = list.filter((x) => PENDING.includes(x.status) || x.status === 'expired');
    if (open.length) {
      const due = sum(open, 'deposit_due'), got = Number(amount) || due;
      for (const x of open) {
        x.payment_id = payment_id || null; x.pay_method = 'mp';
        x.deposit_paid = due ? Math.round(got * (x.deposit_due / due)) : 0; x.deposit_at = iso(env);
        if (x.status === 'expired') {
          // Pagó después de que venció la reserva: si el horario sigue libre lo confirmamos; si no, queda para revisar.
          const s = st.services.find((y) => y.id === x.service_id);
          const free = s && slotsFor(st, env, { ...s, duration: x.duration, resource: x.resource }, x.start.slice(0, 10), { ignoreId: x.id, staff: true, pro: x.pro_id, group: x.group }).includes(x.start.slice(11));
          x.status = free ? 'confirmed' : 'attention';
          x.history.push({ at: iso(env), text: free ? 'Seña acreditada fuera de término; el horario seguía libre.' : 'Seña acreditada fuera de término y el horario ya estaba ocupado: hay que reprogramar o devolver.' });
        } else { x.status = 'confirmed'; x.history.push({ at: iso(env), text: `Seña acreditada por Mercado Pago (${fmtMoney(x.deposit_paid)})` }); }
      }
      alertNew(st, env, open);
      if (open.some((x) => x.status === 'attention')) await mailTeam(st, env, 'staff_attention', b);
      else await confirmEmails(st, env, b);
    }
    return { ok: true, booking: publicBooking(st, env, b) };
  }
  if (kind === 'gift') {
    const g = st.giftcards.find((x) => x.token === tk);
    if (!g) return { ok: false };
    if (status === 'approved' && g.status === 'pending_payment') {
      g.status = 'active'; g.paid_at = iso(env); g.payment_id = payment_id || null;
      g.expires_at = new Date(env.now() + st.settings.giftcards.validityDays * 864e5).toISOString();
      g.history.push({ at: iso(env), amount: g.amount, note: 'Pagada online' });
      await giftEmails(st, env, g);
      await sendEmail(st, env, 'staff_giftcard', staffTo(st), { gift: g }, { gift_id: g.id });
    }
    return { ok: true, gift: publicGift(g) };
  }
  return { ok: false };
}

// ── Tareas periódicas (cada minuto) ──────────────────────
export async function tick(st, env) {
  ensure(st);
  const now = env.now();
  const E = st.settings.emails;
  let changed = false;
  const lead = (b) => !b.group || groupOf(st, b)[0].id === b.id;
  for (const b of st.bookings) {
    if (b.status === 'pending_payment' && !b.pending_mailed && Date.parse(b.hold_until) > now && now - Date.parse(b.created_at) > E.pendingMinutes * 60e3) {
      for (const x of groupOf(st, b)) x.pending_mailed = true;
      changed = true;
      await mailClient(st, env, 'booking_pending', b, { holdUntil: msToLocal(Date.parse(b.hold_until)).slice(11) });
    }
    if (PENDING.includes(b.status) && Date.parse(b.hold_until) < now) {
      const list = groupOf(st, b).filter((x) => PENDING.includes(x.status));
      for (const x of list) { x.status = 'expired'; refundGift(st, x); x.history.push({ at: iso(env), text: x.pay_method === 'transfer' ? 'Venció el plazo para recibir la transferencia' : 'Venció el tiempo para pagar la seña' }); }
      changed = true;
      await mailClient(st, env, 'booking_expired', b);
    }
    const startMs = localToMs(b.start);
    if (b.status === 'confirmed' && !b.reminded && startMs > now && startMs - now < st.settings.booking.reminderHours * 3600e3 && now - Date.parse(b.created_at) > 6 * 3600e3) {
      b.reminded = true; changed = true;
      if (lead(b)) { for (const x of groupOf(st, b)) x.reminded = true; await mailClient(st, env, 'booking_reminder', b); }
    }
    if (b.status === 'confirmed' && startMs + b.duration * 60e3 + 12 * 3600e3 < now) { complete(st, b); changed = true; }
    if (b.status === 'completed' && !b.thanked && b.email && startMs + b.duration * 60e3 + E.thanksHours * 3600e3 < now && now - startMs < 7 * 864e5) {
      b.thanked = true; changed = true;
      if (lead(b)) { for (const x of groupOf(st, b)) x.thanked = true; await mailClient(st, env, 'booking_thanks', b); }
    }
  }
  for (const g of st.giftcards) {
    if (g.status === 'active' && g.expires_at && Date.parse(g.expires_at) < now) { g.status = 'expired'; changed = true; }
    if (g.status === 'pending_payment' && Date.parse(g.created_at) < now - 3 * 864e5) { g.status = 'cancelled'; changed = true; }
    if (g.status === 'active' && !g.expiring_mailed && g.balance > 0 && g.buyer_email && g.expires_at && Date.parse(g.expires_at) - now < E.giftExpiringDays * 864e5) {
      g.expiring_mailed = true; changed = true;
      await sendEmail(st, env, 'giftcard_expiring', g.buyer_email, { gift: g, link: giftLink(env, g) }, { gift_id: g.id });
    }
  }
  // Agenda de mañana para el equipo, una vez por día a la hora elegida.
  const ln = localNow(env), today = dayKey(ln);
  if (ln.getUTCHours() >= E.dailyHour && st.meta.lastDaily !== today && staffTo(st)) {
    st.meta.lastDaily = today; changed = true;
    const day = addDays(today, 1);
    const list = st.bookings.filter((b) => b.start.startsWith(day) && ['confirmed', 'attention'].includes(b.status)).sort((a, b) => a.start.localeCompare(b.start));
    await sendEmail(st, env, 'staff_daily', staffTo(st), { day, list });
  }
  return changed;
}

// ── Comisiones ───────────────────────────────────────────
const payOf = (p) => ({ type: 'comision', percent: 0, base: 0, ...(p?.pay || {}) });
/** Porcentaje que cobra la asesora por un turno: el que tenía al realizarse, o el actual si todavía no se hizo. */
const percentOf = (st, b) => (b.commission_percent ?? payOf(st.staff.find((u) => u.id === b.pro_id)).percent) || 0;
export const commissionOf = (st, b) => (b.pro_id ? Math.round((Number(b.price) || 0) * percentOf(st, b) / 100) : 0);
/** Marca un turno como realizado y deja fija la comisión de ese momento. */
function complete(st, b) {
  b.status = 'completed';
  if (b.pro_id && b.commission_percent == null) b.commission_percent = payOf(st.staff.find((u) => u.id === b.pro_id)).percent || 0;
}
/** Liquidación de una asesora en un mes ('AAAA-MM'): lo realizado, lo que viene y el total a cobrar. */
/** Básico de una asesora en un período: el mes entero, o la parte proporcional a los días. Desde el mes en que se sumó. */
function basePay(p, months) {
  const pay = payOf(p);
  if (pay.type !== 'basico_comision') return 0;
  return Math.round(months.reduce((a, m) => a + (!p.created_at || p.created_at.slice(0, 7) <= m.month ? (Number(pay.base) || 0) * m.share : 0), 0));
}
/** Turnos y comisiones de una asesora en un período ({ from, to }; un mes "AAAA-MM" también sirve). */
export function commissionReport(st, env, proId, period) {
  const p = st.staff.find((u) => u.id === proId && u.role === 'pro');
  if (!p) fail(404, 'No encontramos a esa asesora.');
  const { from, to } = period?.from ? period : rangeOf({ month: period }, thisMonth(env));
  const pay = payOf(p), inside = inRange({ from, to });
  const rows = st.bookings.filter((b) => b.pro_id === p.id && inside(b.start.slice(0, 10)) && b.status !== 'expired').sort((a, b) => a.start.localeCompare(b.start))
    .map((b) => {
      const counts = b.status === 'completed' ? 'earned' : ACTIVE.includes(b.status) ? 'upcoming' : 'none';
      return { id: b.id, code: b.code, start: b.start, service_name: b.service_name, client: b.name, price: b.price, status: b.status, status_label: BOOKING_STATUS[b.status], percent: percentOf(st, b), commission: counts === 'none' ? 0 : commissionOf(st, b), counts };
    });
  const earned = rows.filter((r) => r.counts === 'earned').reduce((a, r) => a + r.commission, 0);
  const upcoming = rows.filter((r) => r.counts === 'upcoming').reduce((a, r) => a + r.commission, 0);
  const months = monthsIn({ from, to }), base = basePay(p, months);
  return { from, to, base_partial: base > 0 && months.some((m) => m.share < 1), pro: { id: p.id, name: p.name }, pay: { ...pay, label: PAY_TYPES[pay.type] }, rows, done: rows.filter((r) => r.counts === 'earned').length, next: rows.filter((r) => r.counts === 'upcoming').length,
    sales: rows.filter((r) => r.counts === 'earned').reduce((a, r) => a + r.price, 0), earned, upcoming, base, total: base + earned, projected: base + earned + upcoming };
}

// ── Historial de cambios ─────────────────────────────────
/** Deja registrado quién hizo qué en el panel. */
function audit(st, env, staff, action, ref = {}) {
  st.audit = st.audit || [];
  st.ids.audit = (st.ids.audit || 0) + 1;
  st.audit.push({ id: st.ids.audit, at: iso(env), user_id: staff?.id || null, user: staff?.name || staff?.email || 'Sistema', role: staff?.role || '', action: clean(action, 400), ...ref });
  if (st.audit.length > 5000) st.audit.splice(0, st.audit.length - 5000);
}
const auditView = (a) => ({ ...a, role_label: ROLES[a.role] || '' });

// ── Panel: helpers ───────────────────────────────────────
const needAdmin = (staff) => { if (!isAdminRole(staff)) fail(403, 'Esta sección es solo para administración.'); };
const roleLabel = (u) => (u.role === 'pro' && u.is_admin ? `${ROLES.pro} · ${ROLES.admin}` : ROLES[u.role]);
const staffView = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, is_admin: u.role === 'pro' && !!u.is_admin, role_label: roleLabel(u), created_at: u.created_at, has_password: !!u.password_hash, photo: u.role === 'pro' ? u.photo || '' : '' });
const PRO_FIELDS = ['phone', 'dni', 'cuit', 'birthday', 'address', 'alias', 'specialty', 'notes'];
const proView = (st, u) => ({ id: u.id, name: u.name, email: u.email || '', role: u.role, is_admin: !!u.is_admin, active: u.active !== false, has_access: !!u.password_hash, created_at: u.created_at,
  ...Object.fromEntries(PRO_FIELDS.map((k) => [k, u[k] || ''])), services: u.services || [], pay: { ...payOf(u), label: PAY_TYPES[payOf(u).type] },
  service_names: (u.services || []).map((id) => st.services.find((s) => s.id === id)?.name).filter(Boolean), color: u.color || '', keep: proKeep(st, u),
  has_mp: !!u.mp_token, bank: Object.fromEntries(BANK_FIELDS.map((k) => [k, u.bank?.[k] || ''])), photo: u.photo || '' });
/** Cambia (o quita, sin imagen) la foto de perfil de una asesora. */
async function setProPhoto(env, p, image) {
  if (image && !env.saveImage) fail(501, 'Este servidor no puede guardar fotos.');
  const old = p.photo;
  p.photo = image ? await env.saveImage(image, 'asesora') : '';
  if (old) await env.deleteImage?.(old);
  return p.photo;
}
/** Todo lo de una asesora para "Mi perfil": sus datos, servicios, forma de pago, cuentas y el mes. */
/** Totales de una lista de turnos, para el filtro por período. Los cancelados y los que no vinieron no suman plata. */
function bookingsSummary(st, list) {
  const ok = list.filter((b) => !['cancelled', 'no_show', 'expired'].includes(b.status));
  return { total: list.length, active: ok.length, completed: list.filter((b) => b.status === 'completed').length, cancelled: list.length - ok.length,
    price: sum(ok, 'price'), deposits: sum(ok, 'deposit_paid'), commission: ok.reduce((a, b) => a + commissionOf(st, b), 0) };
}
function myProfile(st, env, p, period) {
  const svcs = (p.services || []).map((id) => st.services.find((s) => s.id === id)).filter(Boolean)
    .map((s) => ({ id: s.id, name: svcLabel(s), category: s.category, duration: s.duration, price: s.price }));
  return { pro: proView(st, p), services: svcs, report: commissionReport(st, env, p.id, period),
    next: st.bookings.filter((b) => b.pro_id === p.id && ACTIVE.includes(b.status) && b.start >= msToLocal(env.now())).length };
}
/** Lo que impide borrar a una asesora: turnos por venir y turnos realizados (con comisión). */
const proKeep = (st, p) => ({ active: st.bookings.filter((b) => b.pro_id === p.id && ACTIVE.includes(b.status)).length, done: st.bookings.filter((b) => b.pro_id === p.id && ['completed', 'no_show'].includes(b.status)).length });
async function proInput(st, env, body, prev = null) {
  const u = prev ? { ...prev } : { role: 'pro', active: true, services: [], pay: { type: 'comision', percent: 40, base: 0 } };
  if (body.name !== undefined) u.name = clean(body.name, 80);
  if (!u.name || u.name.length < 2) fail(422, 'Escribí el nombre de la asesora.');
  for (const k of PRO_FIELDS) if (body[k] !== undefined) u[k] = clean(body[k], k === 'notes' ? 1000 : 160);
  if (body.email !== undefined) {
    const email = String(body.email || '').toLowerCase().trim();
    if (email && !isEmail(email)) fail(422, 'Revisá el email.');
    if (email && st.staff.some((x) => x.email === email && x.id !== u.id)) fail(409, 'Ya hay un usuario con ese email.');
    u.email = email;
  }
  if (body.services !== undefined) u.services = [...new Set((body.services || []).map(Number).filter((id) => st.services.some((s) => s.id === id)))];
  if (body.pay !== undefined) {
    const type = PAY_TYPES[body.pay?.type] ? body.pay.type : 'comision';
    const percent = Math.max(0, Math.min(100, Number(body.pay?.percent) || 0));
    const base = type === 'basico_comision' ? Math.max(0, Math.round(Number(body.pay?.base) || 0)) : 0;
    if (type === 'basico_comision' && !base) fail(422, 'Escribí el básico mensual.');
    u.pay = { type, percent, base };
  }
  if (body.active !== undefined) u.active = !!body.active;
  if (body.is_admin !== undefined) u.is_admin = !!body.is_admin;
  // Cobro de señas: su Mercado Pago (Access Token de producción) y su cuenta para transferencias.
  if (body.mp_token !== undefined && String(body.mp_token).trim()) {
    const t = String(body.mp_token).trim();
    if (!/^(APP_USR|TEST)-[A-Za-z0-9-]{20,}$/.test(t)) fail(422, 'Revisá el Access Token de Mercado Pago: empieza con APP_USR-.');
    u.mp_token = t;
  }
  if (body.clear_mp) u.mp_token = '';
  if (body.bank !== undefined) {
    const k = Object.fromEntries(BANK_FIELDS.map((f) => [f, clean(body.bank?.[f], f === 'holder' || f === 'bank' ? 80 : 40)]));
    if (k.cbu && !/^\d{22}$/.test(k.cbu.replace(/\D/g, ''))) fail(422, 'El CBU/CVU de la asesora tiene que tener 22 números.');
    if (k.cbu) k.cbu = k.cbu.replace(/\D/g, '');
    u.bank = k;
  }
  if (body.password) {
    if (String(body.password).length < 10) fail(422, 'La contraseña necesita al menos 10 caracteres.');
    if (!u.email) fail(422, 'Para darle acceso al panel necesita un email.');
    u.password_hash = await env.hashPassword(String(body.password));
  }
  if (body.remove_access) u.password_hash = null;
  return u;
}
function serviceInput(st, body, prev = {}) {
  const s = { ...prev };
  for (const k of ['name', 'tag', 'short', 'image']) if (body[k] !== undefined) s[k] = clean(body[k], k === 'short' ? 600 : 200);
  if (body.category !== undefined) { if (!st.settings.categories.some((c) => c.key === body.category)) fail(422, 'Elegí una sección.'); s.category = body.category; }
  if (body.resource !== undefined) { if (!st.settings.resources.some((r) => r.key === body.resource)) fail(422, 'Elegí dónde se hace.'); s.resource = body.resource; }
  if (body.mode !== undefined) { if (!['online', 'whatsapp', 'menu'].includes(body.mode)) fail(422, 'Modo inválido.'); s.mode = body.mode; }
  if (body.duration !== undefined) s.duration = Math.max(0, Math.min(480, Math.round(Number(body.duration) || 0)));
  if (body.gapMinutes !== undefined) s.gapMinutes = gapMin({ gapMinutes: body.gapMinutes });
  if (body.price !== undefined) s.price = body.price === '' || body.price === null ? null : Math.max(0, Math.round(Number(body.price) || 0));
  if (body.deposit !== undefined) s.deposit = body.deposit === '' || body.deposit === null ? DEPOSIT_DEFAULT : Math.max(0, Math.round(Number(body.deposit) || 0));
  if (s.deposit === undefined) s.deposit = DEPOSIT_DEFAULT;
  if (body.includes !== undefined) s.includes = (Array.isArray(body.includes) ? body.includes : String(body.includes).split('\n')).map((x) => clean(x, 240)).filter(Boolean).slice(0, 12);
  if (body.days !== undefined) s.days = (body.days || []).map(Number).filter((d) => d >= 0 && d <= 6);
  for (const k of ['visible', 'featured']) if (body[k] !== undefined) s[k] = !!body[k];
  if (body.position !== undefined) s.position = Number(body.position) || 0;
  if (!s.name) fail(422, 'Ponele un nombre al servicio.');
  if (s.mode === 'online' && !(s.duration > 0)) fail(422, 'Para reservar online el servicio necesita una duración.');
  if (s.mode === 'online' && !s.price) fail(422, 'Para reservar online con seña el servicio necesita un precio. Si no tiene precio fijo, elegí "Por WhatsApp".');
  return s;
}
const adminBooking = (b) => ({ ...b, status_label: BOOKING_STATUS[b.status], pay_method_label: PAY_METHODS[b.pay_method] || '' });
/** A quién le llegó (o le llega) la seña, para mostrarlo en el turno del panel. */
const payeeLabel = (st, b) => { const p = payeeOf(st, b); if (!p) return 'la casa'; const mp = !!p.mp_token, bank = hasBank(p.bank);
  return b.pay_method === 'mp' ? (mp ? `${p.name} (su Mercado Pago)` : 'la casa (Mercado Pago de la casa)') : b.pay_method === 'transfer' ? (bank ? `${p.name} (su cuenta)` : 'la casa (cuenta de la casa)') : p.name; };
const adminBookingFull = (st, b) => ({ ...adminBooking(b), payee_label: payeeLabel(st, b), commission: commissionOf(st, b), commission_percent_now: percentOf(st, b), collected: (st.cash?.moves || []).filter((m) => m.booking_id === b.id && m.type === 'in').reduce((a, m) => a + m.amount, 0) });
/** Lo que ve una asesora de un turno suyo: sin email ni datos de pago de la clienta. */
const proBooking = (st, b) => ({ id: b.id, code: b.code, start: b.start, duration: b.duration, service_name: b.service_name, resource: b.resource, status: b.status, status_label: BOOKING_STATUS[b.status],
  name: b.name, phone: b.phone, notes: b.notes, price: b.price, commission: commissionOf(st, b), percent: percentOf(st, b), history: b.history, pro_id: b.pro_id, pro_name: b.pro_name });

function dashboard(st, env, q = {}) {
  const today = dayKey(localNow(env));
  const in7 = addDays(today, 7);
  const active = (b) => ['confirmed', 'attention', 'pending_payment', 'completed'].includes(b.status);
  const { from, to } = rangeOf(q, { from: addDays(today, -29), to: today }), inside = inRange({ from, to });
  const todays = st.bookings.filter((b) => b.start.startsWith(today) && b.status !== 'expired').sort((a, b) => a.start.localeCompare(b.start));
  const inPeriod = st.bookings.filter((b) => b.status !== 'expired' && inside(b.start.slice(0, 10)));
  const money = totals(cashMoves(st, from, to));
  return {
    today, todays: todays.map(adminBooking),
    week: st.bookings.filter((b) => b.start.slice(0, 10) >= today && b.start.slice(0, 10) < in7 && active(b)).length,
    attention: st.bookings.filter((b) => b.status === 'attention' || (b.status === 'cancelled' && b.refund_pending)).map(adminBooking),
    transfers: st.bookings.filter((b) => b.status === 'pending_transfer' && (!b.group || groupOf(st, b)[0].id === b.id)).map((b) => { const g = groupView(st, b); return { ...adminBooking(b), service_name: g.service_name, deposit_due: g.deposit_due }; }),
    pending: st.bookings.filter((b) => b.status === 'pending_payment').length,
    period: {
      from, to,
      bookings: inPeriod.filter(active).length, completed: inPeriod.filter((b) => b.status === 'completed').length, cancelled: inPeriod.filter((b) => ['cancelled', 'no_show'].includes(b.status)).length,
      reserved: st.bookings.filter((b) => inside(localDay(b.created_at)) && active(b)).length,
      income: money.income, expenses: money.expenses,
      deposits: st.bookings.filter((b) => b.deposit_paid && inside(localDay(b.deposit_at || b.created_at))).reduce((a, b) => a + b.deposit_paid, 0),
      gifts: st.giftcards.filter((g) => g.paid_at && inside(localDay(g.paid_at))).reduce((a, g) => a + g.amount, 0),
      top: Object.entries(inPeriod.filter(active).reduce((m, b) => ((m[b.service_name] = (m[b.service_name] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).slice(0, 6),
    },
    giftBalance: st.giftcards.filter((g) => g.status === 'active').reduce((a, g) => a + g.balance, 0),
    giftActive: st.giftcards.filter((g) => g.status === 'active').length,
    mp_missing: !env.mock && mpOn(st.settings.pay) && !anyProMp(st),
  };
}
// ── Clientas (CRM) ───────────────────────────────────────
// Cada clienta se identifica por su email (o por su celular si reservó sin email).
const clientKey = (b) => (b.email ? String(b.email).toLowerCase() : 'tel:' + digits(b.phone));
const CRM_TAGS = ['VIP', 'Frecuente', 'Nueva', 'Cumpleaños', 'Regalo', 'Sensible', 'Embarazada', 'No contactar'];
/** Una fila por clienta. `only` deja contar una parte de los turnos (por ejemplo, los de un período). */
function clientRows(st, env, only = null) {
  const map = new Map();
  const nowKey = msToLocal(env.now());
  for (const b of [...st.bookings].sort((a, b) => a.start.localeCompare(b.start))) {
    if (b.status === 'expired' || (only && !only(b))) continue;
    const k = clientKey(b);
    if (k === 'tel:') continue;
    const c = map.get(k) || { key: k, email: b.email || '', name: b.name, phone: b.phone, visits: 0, upcoming: 0, cancelled: 0, noShows: 0, spent: 0, services: {}, first: '', last: '', lastService: '', next: '', nextService: '', bookings: 0 };
    c.name = b.name || c.name; c.phone = b.phone || c.phone; c.bookings++;
    if (b.status === 'completed') { c.visits++; c.spent += b.price; if (!c.first) c.first = b.start; c.last = b.start; c.lastService = b.service_name; }
    if (b.status === 'cancelled') c.cancelled++;
    if (b.status === 'no_show') c.noShows++;
    if (ACTIVE.includes(b.status) && b.start >= nowKey.slice(0, 10)) { c.upcoming++; if (!c.next) { c.next = b.start; c.nextService = b.service_name; } }
    c.services[b.service_name] = (c.services[b.service_name] || 0) + 1;
    map.set(k, c);
  }
  // Clientas cargadas a mano o con cuenta en la web, aunque todavía no tengan turnos.
  const blank = (k, m) => ({ key: k, email: m.email || '', name: m.name || '', phone: m.phone || '', visits: 0, upcoming: 0, cancelled: 0, noShows: 0, spent: 0, services: {}, first: '', last: '', lastService: '', next: '', nextService: '', bookings: 0 });
  for (const [k, m] of Object.entries(st.crm)) if (m.manual && !map.has(k)) map.set(k, blank(k, m));
  for (const cu of st.customers) { const k = String(cu.email || '').toLowerCase(); if (k && !map.has(k)) map.set(k, blank(k, cu)); }
  return [...map.values()].map((c) => {
    const crm = st.crm[c.key] || {};
    const acc = st.customers.find((x) => x.email === (crm.email || c.email));
    // Lo que se edita en la ficha (o carga la clienta en su cuenta) manda sobre lo que vino en los turnos.
    return { ...c, name: crm.name || c.name || acc?.name || '', phone: crm.phone || c.phone || acc?.phone || '', email: crm.email || c.email,
      top: Object.entries(c.services).sort((a, b) => b[1] - a[1])[0]?.[0] || '', account: !!acc, tags: crm.tags || [],
      birthday: crm.birthday || acc?.birthday || '', address: crm.address || acc?.address || '', photos: (crm.photos || []).length, hasNotes: !!crm.notes, manual: !!crm.manual };
  });
}
function clients(st, env, q = {}, mine = null) {
  let list = clientRows(st, env);
  if (q.q) { const t = String(q.q).toLowerCase(); list = list.filter((c) => (c.name + ' ' + c.email + ' ' + c.phone + ' ' + c.address + ' ' + c.tags.join(' ')).toLowerCase().includes(t)); }
  if (q.tag) list = list.filter((c) => c.tags.includes(q.tag));
  const nowKey = msToLocal(env.now()).slice(0, 10);
  if (q.segment === 'inactive') list = list.filter((c) => c.last && !c.next && c.last.slice(0, 10) < addDays(nowKey, -60));
  if (q.segment === 'birthday') { const m = nowKey.slice(5, 7); list = list.filter((c) => c.birthday && c.birthday.slice(5, 7) === m); }
  if (q.segment === 'new') list = list.filter((c) => c.visits <= 1);
  if (q.segment === 'loyal') list = list.filter((c) => c.visits >= 3);
  // Con un período: las que tienen turnos esos días, con sus visitas y su gasto de esos días.
  const period = hasRange(q), inside = inRange(q);
  if (period) {
    const rows = new Map(clientRows(st, env, (b) => inside(b.start.slice(0, 10)) && (!mine || mine(b)) && !['cancelled', 'no_show'].includes(b.status)).filter((c) => c.bookings).map((c) => [c.key, c]));
    list = list.filter((c) => rows.has(c.key)).map((c) => { const p = rows.get(c.key); return { ...c, visits: p.visits, spent: p.spent, top: p.top, last: p.last, next: p.next, isNew: !!c.first && inside(c.first.slice(0, 10)) }; });
  }
  const sorts = { last: (a, b) => (b.last || b.next).localeCompare(a.last || a.next), spent: (a, b) => b.spent - a.spent, visits: (a, b) => b.visits - a.visits, name: (a, b) => a.name.localeCompare(b.name) };
  list.sort(sorts[q.sort] || sorts.last);
  const all = clientRows(st, env);
  return { clients: list.slice(0, 500), total: all.length, tags: CRM_TAGS,
    period: period ? { clients: list.length, visits: sum(list, 'visits'), spent: sum(list, 'spent'), news: list.filter((c) => c.isNew).length } : null,
    summary: { total: all.length, withAccount: all.filter((c) => c.account).length, returning: all.filter((c) => c.visits >= 2).length, inactive: all.filter((c) => c.last && !c.next && c.last.slice(0, 10) < addDays(nowKey, -60)).length, spent: all.reduce((a, c) => a + c.spent, 0) } };
}
function clientDetail(st, env, key) {
  const k = String(key || '').toLowerCase();
  const row = clientRows(st, env).find((c) => c.key === k);
  if (!row) fail(404, 'No encontramos esa clienta.');
  const list = st.bookings.filter((b) => clientKey(b) === k && b.status !== 'expired').sort((a, b) => b.start.localeCompare(a.start));
  const done = list.filter((b) => b.status === 'completed').map((b) => b.start.slice(0, 10)).sort();
  const gaps = done.slice(1).map((d, i) => (Date.parse(d) - Date.parse(done[i])) / 864e5);
  const acc = st.customers.find((x) => x.email === row.email);
  const gifts = st.giftcards.filter((g) => g.status !== 'pending_payment' && row.email && (g.buyer_email === row.email || g.to_email === row.email));
  const crm = st.crm[k] || {};
  return {
    client: { ...row, account_since: acc?.created_at || '', avgTicket: row.visits ? Math.round(row.spent / row.visits) : 0, everyDays: gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : 0 },
    crm: { notes: crm.notes || '', preferences: crm.preferences || '', birthday: row.birthday, address: row.address, name: row.name, phone: row.phone, email: row.email, tags: crm.tags || [], photos: crm.photos || [], updated_at: crm.updated_at || '', updated_by: crm.updated_by || '' },
    services: Object.entries(row.services).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })),
    bookings: list.map(adminBooking),
    giftcards: gifts.map((g) => ({ id: g.id, code: g.code, amount: g.amount, balance: g.balance, status: g.status, status_label: GIFT_STATUS[g.status], service_name: g.service_name, role: g.to_email === row.email ? 'Recibida' : 'Comprada', created_at: g.created_at })),
    tags: CRM_TAGS,
  };
}
function saveClient(st, env, key, body, staff) {
  const k = String(key || '').toLowerCase();
  if (!clientRows(st, env).some((c) => c.key === k)) fail(404, 'No encontramos esa clienta.');
  const cur = st.crm[k] || {};
  const bd = String(body.birthday || '').slice(0, 10);
  const u = { ...cur };
  if (body.name !== undefined) { if (clean(body.name).length < 3) fail(422, 'Escribí el nombre y apellido.'); u.name = clean(body.name, 80); }
  if (body.phone !== undefined) { if (body.phone && digits(body.phone).length < 8) fail(422, 'Revisá el celular.'); u.phone = clean(body.phone, 40); }
  if (body.email !== undefined) { if (body.email && !isEmail(body.email)) fail(422, 'Revisá el correo.'); u.email = clean(body.email, 120).toLowerCase(); }
  if (body.address !== undefined) u.address = clean(body.address, 160);
  if (body.notes !== undefined) u.notes = clean(body.notes, 2000);
  if (body.preferences !== undefined) u.preferences = clean(body.preferences, 500);
  if (body.birthday !== undefined) u.birthday = /^\d{4}-\d{2}-\d{2}$/.test(bd) ? bd : '';
  if (Array.isArray(body.tags)) u.tags = [...new Set(body.tags.map((t) => clean(t, 30)).filter(Boolean))].slice(0, 12);
  st.crm[k] = { notes: '', preferences: '', birthday: '', tags: [], ...u, updated_at: iso(env), updated_by: staff?.name || staff?.email || '' };
  return clientDetail(st, env, k);
}
/** Alta de una clienta desde el panel (por ejemplo, alguien que reservó por teléfono o vino sin turno). */
function createClient(st, env, body, staff) {
  const email = clean(body.email, 120).toLowerCase(), phone = clean(body.phone, 40);
  const e = { name: clean(body.name).length < 3 ? 'Escribí el nombre y apellido.' : '', email: email && !isEmail(email) ? 'Revisá el correo.' : '', phone: !email && digits(phone).length < 8 ? 'Dejá un celular o un correo.' : '' };
  errs(e);
  const k = email || 'tel:' + digits(phone);
  if (clientRows(st, env).some((c) => c.key === k)) fail(409, 'Ya hay una clienta con ese correo o celular.', { key: k });
  st.crm[k] = { manual: true, name: clean(body.name, 80), phone, email, address: clean(body.address, 160), birthday: /^\d{4}-\d{2}-\d{2}$/.test(String(body.birthday || '')) ? body.birthday : '', notes: '', preferences: '', tags: [], photos: [], created_at: iso(env), updated_at: iso(env), updated_by: staff?.name || staff?.email || '' };
  return clientDetail(st, env, k);
}
/** Borra la cuenta de la web de una clienta (solo administración). Ya no puede entrar a Mi cuenta; sus turnos, gift cards y ficha quedan. */
function deleteClientAccount(st, env, key) {
  const k = String(key || '').toLowerCase();
  const row = clientRows(st, env).find((c) => c.key === k);
  if (!row) fail(404, 'No encontramos esa clienta.');
  const emails = new Set([k, String(row.email || '').toLowerCase()].filter(Boolean));
  const acc = st.customers.find((x) => emails.has(String(x.email || '').toLowerCase()));
  if (!acc) fail(404, 'Esta clienta no tiene cuenta en la web.');
  st.customers = st.customers.filter((x) => x !== acc);
  st.resets.filter((r) => r.email === acc.email).forEach((r) => (r.used = true));
  return { ok: true, email: acc.email, name: acc.name || row.name };
}
export const MAX_CLIENT_PHOTOS = 60;
/** Fotos de antes y después de una clienta (la de antes es opcional). */
async function addClientPhoto(st, env, body, staff) {
  const k = String(body.key || '').toLowerCase();
  if (!clientRows(st, env).some((c) => c.key === k)) fail(404, 'No encontramos esa clienta.');
  if (!env.saveImage) fail(501, 'Este servidor no puede guardar fotos.');
  const m = st.crm[k] = { notes: '', preferences: '', birthday: '', tags: [], ...(st.crm[k] || {}) };
  m.photos = m.photos || [];
  if (m.photos.length >= MAX_CLIENT_PHOTOS) fail(422, `Llegaste al máximo de ${MAX_CLIENT_PHOTOS} fotos para esta clienta. Borrá alguna vieja.`);
  const p = { id: 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), after: await env.saveImage(body.after, 'clienta'), before: body.before ? await env.saveImage(body.before, 'clienta-antes') : '',
    note: clean(body.note, 160), date: isDate(body.date) ? body.date : dayKey(localNow(env)), by: staff?.name || staff?.email || '', at: iso(env) };
  m.photos.unshift(p);
  return clientDetail(st, env, k);
}
async function removeClientPhoto(st, env, body) {
  const k = String(body.key || '').toLowerCase(), m = st.crm[k];
  const i = (m?.photos || []).findIndex((p) => p.id === body.id);
  if (i < 0) fail(404, 'No encontramos esa foto.');
  const [p] = m.photos.splice(i, 1);
  for (const f of [p.after, p.before]) if (f) await env.deleteImage?.(f);
  return clientDetail(st, env, k);
}

// ── Caja y facturación ───────────────────────────────────
// Facturación del día: señas cobradas online, gift cards vendidas en la web, cobros en la casa e ingresos/egresos cargados a mano.
// Caja: el efectivo del local (lo que quedó del cierre anterior + lo que entra − lo que sale) y su cierre.
export const CASH_METHODS = { efectivo: 'Efectivo', transferencia: 'Transferencia', mercadopago: 'Mercado Pago', debito: 'Débito', credito: 'Crédito' };
const cashOf = (st) => (st.cash = st.cash || { moves: [], closings: [] });
const closingOf = (st, date) => cashOf(st).closings.find((c) => c.date === date && !c.reopened_at);
const localDay = (isoStr) => (isoStr ? msToLocal(Date.parse(isoStr)).slice(0, 10) : '');
function openingFor(st, date) {
  const prev = cashOf(st).closings.filter((c) => c.date < date && !c.reopened_at).sort((a, b) => b.date.localeCompare(a.date))[0];
  return prev ? prev.leaves : 0;
}
/** Lo que entró solo (sin pasar por la caja del local): señas y gift cards pagadas online en esos días. */
function onlineIncome(st, from, to = from) {
  const out = [];
  for (const b of st.bookings) {
    if (!b.deposit_paid || !['mp', 'transfer'].includes(b.pay_method)) continue;
    const date = localDay(b.deposit_at || b.created_at);
    if (date < from || date > to) continue;
    out.push({ id: 'b' + b.id, date, type: 'in', auto: true, at: b.deposit_at || b.created_at, amount: b.deposit_paid, method: b.pay_method === 'mp' ? 'mercadopago' : 'transferencia', concept: `Seña ${b.code} · ${b.service_name} · ${b.name}`, booking_id: b.id });
  }
  for (const g of st.giftcards) {
    const date = g.paid_at && g.payment_id ? localDay(g.paid_at) : '';
    if (!date || date < from || date > to) continue;
    out.push({ id: 'g' + g.id, date, type: 'in', auto: true, at: g.paid_at, amount: g.amount, method: 'mercadopago', concept: `Gift card ${g.code} · ${g.buyer_name}` });
  }
  return out;
}
const restOf = (b) => Math.max(0, (Number(b.price) || 0) - (b.deposit_paid || 0) - (b.gift_applied || 0));
const collectedOf = (st, b) => cashOf(st).moves.filter((m) => m.booking_id === b.id && m.type === 'in').reduce((a, m) => a + m.amount, 0);
/** Todos los movimientos de un período, online y de la caja, del más viejo al más nuevo. */
const cashMoves = (st, from, to = from) => [...onlineIncome(st, from, to), ...cashOf(st).moves.filter((m) => m.date >= from && m.date <= to)]
  .sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at));
function totals(moves) {
  const byMethod = Object.fromEntries(Object.keys(CASH_METHODS).map((k) => [k, { in: 0, out: 0 }]));
  let income = 0, expenses = 0;
  for (const m of moves) { (byMethod[m.method] ||= { in: 0, out: 0 })[m.type] += m.amount; if (m.type === 'in') income += m.amount; else expenses += m.amount; }
  return { byMethod, income, expenses, net: income - expenses };
}
const moveView = (m) => ({ ...m, method_label: CASH_METHODS[m.method] || m.method });
/** Turnos de esos días con saldo por cobrar en la casa. */
const pendingOf = (st, from, to = from) => st.bookings.filter((b) => { const d = b.start.slice(0, 10); return d >= from && d <= to && ['confirmed', 'completed', 'attention'].includes(b.status) && restOf(b) > collectedOf(st, b); })
  .sort((a, b) => a.start.localeCompare(b.start)).map((b) => ({ id: b.id, code: b.code, date: b.start.slice(0, 10), time: b.start.slice(11), name: b.name, service_name: b.service_name, pro_name: b.pro_name || '', status: b.status, rest: restOf(b) - collectedOf(st, b) }));
export function cashDay(st, env, date) {
  const all = cashMoves(st, date), t = totals(all);
  const opening = openingFor(st, date);
  const cashIn = t.byMethod.efectivo.in, cashOut = t.byMethod.efectivo.out;
  return { date, methods: CASH_METHODS, moves: all.map(moveView), ...t,
    cash: { opening, in: cashIn, out: cashOut, expected: opening + cashIn - cashOut }, pending: pendingOf(st, date), closing: closingOf(st, date) || null,
    history: cashOf(st).closings.filter((x) => !x.reopened_at).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10) };
}
/** Facturación de varios días juntos: totales, por medio de pago y por día (por mes si son más de 62 días). */
export function cashRange(st, env, { from, to }) {
  const all = cashMoves(st, from, to), by = spanDays(from, to) > 62 ? 'month' : 'day';
  const groups = by === 'month' ? monthsIn({ from, to }).map((m) => ({ from: m.from, to: m.to }))
    : Array.from({ length: spanDays(from, to) }, (_, i) => ({ from: addDays(from, i), to: addDays(from, i) }));
  const keyOf = (d) => (by === 'month' ? d.slice(0, 7) : d), moves = new Map();
  for (const m of all) { const k = keyOf(m.date); if (!moves.has(k)) moves.set(k, []); moves.get(k).push(m); }
  const MAX = 300;
  return { from, to, methods: CASH_METHODS, ...totals(all), moves: all.slice(-MAX).reverse().map(moveView), moves_in: all.filter((m) => m.type === 'in').length, moves_out: all.filter((m) => m.type === 'out').length,
    by, series: groups.map((g) => { const t = totals(moves.get(keyOf(g.from)) || []); return { ...g, income: t.income, expenses: t.expenses, net: t.net, closed: by === 'day' && !!closingOf(st, g.from) }; }).reverse(), pending: pendingOf(st, from, to) };
}
/** Facturación de los últimos días (para la tabla de la caja). */
function billing(st, env, until, days = 14) {
  const out = [];
  for (let i = 0; i < days; i++) { const d = addDays(until, -i); const r = cashDay(st, env, d); out.push({ date: d, income: r.income, expenses: r.expenses, net: r.net, closed: !!r.closing, byMethod: Object.fromEntries(Object.entries(r.byMethod).map(([k, v]) => [k, v.in - v.out])) }); }
  return out;
}
async function cashRoute(st, env, method, A, q, body, staff) {
  const who = staff.name || staff.email;
  const today = dayKey(localNow(env));
  if (method === 'GET' && !A[1]) {
    const { from, to } = rangeOf(q, { from: today, to: today });
    return from === to ? { ...cashDay(st, env, from), billing: billing(st, env, from), today } : { ...cashRange(st, env, { from, to }), today };
  }
  if (method === 'POST' && A[1] === 'moves') {
    const date = isDate(body.date) ? body.date : today;
    if (closingOf(st, date)) fail(409, 'La caja de ese día ya está cerrada. Si hace falta, pedile a administración que la reabra.');
    const amount = Math.round(Number(body.amount) || 0);
    if (!(amount > 0)) fail(422, 'Escribí el monto.');
    if (!CASH_METHODS[body.method]) fail(422, 'Elegí el medio de pago.');
    const type = body.type === 'out' ? 'out' : 'in';
    const b = body.booking_id ? st.bookings.find((x) => x.id === Number(body.booking_id)) : null;
    if (body.booking_id && !b) fail(404, 'No encontramos ese turno.');
    const concept = clean(body.concept, 160) || (b ? `Saldo ${b.code} · ${b.service_name} · ${b.name}` : '');
    if (!concept) fail(422, 'Escribí el concepto (por ejemplo: insumos, retiro, venta de productos).');
    const m = { id: ++st.ids.cash, date, at: iso(env), type, method: body.method, amount, concept, booking_id: b?.id || null, by: who };
    cashOf(st).moves.push(m);
    if (b) b.history.push({ at: iso(env), text: `Cobrado en la casa: ${fmtMoney(amount)} (${CASH_METHODS[m.method]}) por ${who}` });
    audit(st, env, staff, `Caja ${date}: ${type === 'in' ? 'ingreso' : 'egreso'} de ${fmtMoney(amount)} (${CASH_METHODS[m.method]}) · ${concept}`);
    return cashDay(st, env, date);
  }
  if (method === 'DELETE' && A[1] === 'moves' && A[2]) {
    const i = cashOf(st).moves.findIndex((m) => m.id === Number(A[2]));
    if (i < 0) fail(404, 'No encontramos ese movimiento.');
    const m = cashOf(st).moves[i];
    if (closingOf(st, m.date)) fail(409, 'La caja de ese día ya está cerrada.');
    if (!isAdminRole(staff) && m.by !== who) fail(403, 'Solo administración puede borrar movimientos de otra persona.');
    cashOf(st).moves.splice(i, 1);
    audit(st, env, staff, `Caja ${m.date}: borró ${m.type === 'in' ? 'el ingreso' : 'el egreso'} de ${fmtMoney(m.amount)} · ${m.concept}`);
    return cashDay(st, env, m.date);
  }
  if (method === 'POST' && A[1] === 'close') {
    const date = isDate(body.date) ? body.date : today;
    if (closingOf(st, date)) fail(409, 'La caja de ese día ya está cerrada.');
    if (date > today) fail(422, 'No se puede cerrar una caja de un día que todavía no llegó.');
    const d = cashDay(st, env, date);
    const counted = Math.max(0, Math.round(Number(body.counted) || 0)), withdrawn = Math.max(0, Math.round(Number(body.withdrawn) || 0));
    if (body.counted === '' || body.counted === undefined || body.counted === null) fail(422, 'Contá el efectivo de la caja y escribí el total.');
    if (withdrawn > counted) fail(422, 'No se puede retirar más de lo que hay en la caja.');
    const c = { id: ++st.ids.cash, date, at: iso(env), by: who, opening: d.cash.opening, cash_in: d.cash.in, cash_out: d.cash.out, expected: d.cash.expected, counted, diff: counted - d.cash.expected, withdrawn, leaves: counted - withdrawn,
      income: d.income, expenses: d.expenses, net: d.net, byMethod: Object.fromEntries(Object.entries(d.byMethod).map(([k, v]) => [k, v.in - v.out])), notes: clean(body.notes, 500) };
    cashOf(st).closings.push(c);
    audit(st, env, staff, `Cerró la caja del ${date}: esperado ${fmtMoney(c.expected)}, contado ${fmtMoney(counted)}${c.diff ? ` (diferencia ${c.diff > 0 ? '+' : '−'}${fmtMoney(Math.abs(c.diff))})` : ''}, retiró ${fmtMoney(withdrawn)}`);
    return cashDay(st, env, date);
  }
  if (method === 'POST' && A[1] === 'reopen') {
    needAdmin(staff);
    const c = closingOf(st, String(body.date || ''));
    if (!c) fail(404, 'Esa caja no está cerrada.');
    c.reopened_at = iso(env); c.reopened_by = who;
    audit(st, env, staff, `Reabrió la caja del ${c.date}`);
    return cashDay(st, env, c.date);
  }
  fail(404, 'No existe esa ruta.');
}

// ── Ganancias y pérdidas (mes a mes) ─────────────────────
// Ingresos: señas cobradas online, gift cards vendidas en la web y todo lo que entró por la caja.
// Egresos: lo que salió por la caja. Comisiones: de los turnos realizados (más el básico de quien lo tenga).
/** Los últimos `months` meses o, con `period`, los meses que toca ese período (cada uno solo con sus días dentro del período). */
export function profitAndLoss(st, env, months = 12, period = null) {
  const now = dayKey(localNow(env)).slice(0, 7);
  const [y, m] = now.split('-').map(Number);
  const range = period || { from: `${dayKey(new Date(Date.UTC(y, m - months, 1))).slice(0, 7)}-01`, to: monthRange(now).to };
  const parts = monthsIn(range), inside = inRange(range);
  const keys = parts.map((p) => p.month);
  const rows = Object.fromEntries(keys.map((k) => [k, { month: k, bookings: 0, booked: 0, cancelled: 0, clients: new Set(), turnover: 0, income: 0, expenses: 0, commissions: 0 }]));
  for (const b of st.bookings) {
    if (inside(b.start.slice(0, 10))) {
      const r = rows[b.start.slice(0, 7)];
      if (b.status === 'completed') { r.bookings++; r.turnover += Number(b.price) || 0; r.clients.add(clientKey(b)); r.commissions += commissionOf(st, b); }
      else if (ACTIVE.includes(b.status)) r.booked++;
      else if (['cancelled', 'no_show'].includes(b.status)) r.cancelled++;
    }
    if (b.deposit_paid && ['mp', 'transfer'].includes(b.pay_method)) { const d = localDay(b.deposit_at || b.created_at); if (inside(d)) rows[d.slice(0, 7)].income += b.deposit_paid; }
  }
  for (const g of st.giftcards) { if (g.paid_at && g.payment_id) { const d = localDay(g.paid_at); if (inside(d)) rows[d.slice(0, 7)].income += g.amount; } }
  for (const m of cashOf(st).moves) if (inside(m.date)) { const d = rows[m.date.slice(0, 7)]; d[m.type === 'in' ? 'income' : 'expenses'] += m.amount; }
  // Básico de las asesoras que lo tienen (proporcional a los días si el mes no entra entero).
  for (const p of prosAll(st)) if (p.active !== false) for (const part of parts) rows[part.month].commissions += basePay(p, [part]);
  const list = keys.map((k) => { const r = rows[k]; return { ...r, from: parts.find((p) => p.month === k).from, to: parts.find((p) => p.month === k).to, clients: r.clients.size, result: r.income - r.expenses - r.commissions }; });
  const total = list.reduce((a, r) => ({ bookings: a.bookings + r.bookings, booked: a.booked + r.booked, turnover: a.turnover + r.turnover, income: a.income + r.income, expenses: a.expenses + r.expenses, commissions: a.commissions + r.commissions, result: a.result + r.result }),
    { bookings: 0, booked: 0, turnover: 0, income: 0, expenses: 0, commissions: 0, result: 0 });
  // Clientas distintas en todo el período (no la suma de cada mes).
  total.clients = new Set(st.bookings.filter((b) => b.status === 'completed' && inside(b.start.slice(0, 10))).map(clientKey)).size;
  return { ...range, months: list.reverse(), total, current: now, partial: parts.some((p) => p.share < 1) };
}

// ── Origen de la reserva ─────────────────────────────────
// La web guarda de dónde llegó la clienta (UTM, fbclid, gclid): Meta, Google u Otro, más la fuente y la campaña.
function originInput(o) {
  if (!o || typeof o !== 'object') return { canal: 'Otro', fuente: '', campania: '', pagina: 'web' };
  const canal = ['Meta', 'Google', 'Otro'].includes(o.canal) ? o.canal : 'Otro';
  return { canal, fuente: clean(o.fuente, 60), campania: clean(o.campania, 120), pagina: o.pagina === 'turnero' ? 'turnero' : 'web' };
}

// ── Embudo de reservas ───────────────────────────────────
// Hasta dónde llegó cada visita y, si no pudo reservar, por qué. La web manda el paso con un código al azar del
// navegador (dura 24 h): sin nombre, teléfono ni IP. Se guarda aparte del estado, una fila por visita.
const VISIT_STEPS = [
  { n: 1, label: 'Entraron a la web o al turnero', left: 'Se fueron sin abrir el turnero' },
  { n: 2, label: 'Abrieron el turnero', left: 'No eligieron ningún servicio' },
  { n: 3, label: 'Miraron un servicio', left: 'No buscaron día y horario' },
  { n: 4, label: 'Buscaron día y horario', left: 'No eligieron un horario' },
  { n: 5, label: 'Eligieron un horario', left: 'No completaron sus datos' },
  { n: 6, label: 'Tocaron el botón de reservar', left: 'La reserva no se completó' },
  { n: 7, label: 'Hicieron la reserva', left: 'No se confirmó (falta la seña o está pendiente)' },
];
const VISIT_REASONS = {
  sin_horarios: 'No había horarios libres', horario_ocupado: 'El horario se ocupó mientras reservaba', datos: 'Le faltó completar o corregir un dato',
  sin_cobro: 'No había cómo pagar la seña online', muy_pronto: 'El turno era muy pronto para transferir', gift: 'Problema con la gift card',
  pago: 'Volvió de Mercado Pago sin que se aprobara el pago', error: 'Falló la web o la conexión',
};
export const VISIT_DAYS = 400; // cuánto se guardan
const isVisitId = (v) => typeof v === 'string' && /^[a-z0-9]{12,32}$/.test(v);
/** Valida lo que manda la web. `orden` numera los avisos de una visita, por si llegan cruzados. */
export function visitInput(env, body) {
  const paso = Number(body?.paso), orden = Number(body?.orden);
  if (!isVisitId(body?.id) || !Number.isInteger(paso) || paso < 1 || paso > VISIT_STEPS.length || !Number.isInteger(orden) || orden < 1 || orden > 1e6) fail(422, 'Visita inválida.');
  const o = originInput(body.origen);
  return { id: body.id, day: dayKey(localNow(env)), canal: o.canal, campania: o.campania, paso, orden, motivo: Object.hasOwn(VISIT_REASONS, body.motivo) ? body.motivo : '', whatsapp: body.whatsapp === true };
}
export async function saveVisit(env, body) {
  const v = visitInput(env, body);
  if (env.visits) await env.visits.save(v);
  return { ok: true };
}
/** Cuántas visitas llegaron a cada paso, dónde se quedaron y por qué no pudieron, por canal y campaña. */
async function funnelReport(st, env, q) {
  const days = [7, 30, 90].includes(Number(q.days)) ? Number(q.days) : 30;
  const canal = ['Meta', 'Google', 'Otro'].includes(q.canal) ? q.canal : '';
  const today = dayKey(localNow(env));
  const { from, to } = rangeOf(q, { from: addDays(today, 1 - days), to: today }), inside = inRange({ from, to });
  const rows = (env.visits ? await env.visits.list(from) : []).filter((v) => v.day <= to && (!canal || v.canal === canal));
  const paid = new Set(st.bookings.filter((b) => b.visit && (['confirmed', 'completed', 'no_show', 'attention'].includes(b.status) || b.deposit_paid > 0)).map((b) => b.visit));
  const done = (v) => paid.has(v.id);
  const count = (list, fn) => list.reduce((a, v) => a + (fn(v) ? 1 : 0), 0);
  const open = rows.filter((v) => !done(v));
  const reasons = Object.entries(VISIT_REASONS).map(([key, label]) => ({ key, label, n: count(open, (v) => v.motivo === key) })).filter((x) => x.n).sort((a, b) => b.n - a.n);
  const camps = new Map();
  for (const v of rows) { const k = JSON.stringify([v.canal, v.campania]); if (!camps.has(k)) camps.set(k, []); camps.get(k).push(v); }
  // Reservas web que vencieron sin seña: salen de los turnos, así que cuentan también las de antes de medir los pasos.
  const seen = new Set();
  const unpaid = st.bookings.filter((b) => {
    if (b.status !== 'expired' || b.source !== 'web' || !inside(localDay(b.created_at)) || (canal && (b.attr?.canal || 'Otro') !== canal)) return false;
    const k = b.group || b.code; if (seen.has(k)) return false; seen.add(k); return true;
  }).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return {
    canal, from, to, total: rows.length,
    steps: [...VISIT_STEPS.map((s) => ({ label: s.label, n: count(rows, (v) => v.paso >= s.n || done(v)), left: s.left, stayed: count(open, (v) => v.paso === s.n) })), { label: 'Turno confirmado', n: count(rows, done), left: '', stayed: 0 }],
    wanted: count(open, (v) => v.paso >= 4), blocked: count(open, (v) => v.motivo), reasons, whatsapp: count(open, (v) => v.whatsapp),
    campaigns: [...camps].map(([k, l]) => { const [c, name] = JSON.parse(k); return { canal: c, name, visits: l.length, searched: count(l, (v) => v.paso >= 4 || done(v)), tried: count(l, (v) => v.paso >= 6 || done(v)), blocked: count(l, (v) => v.motivo && !done(v)), booked: count(l, (v) => v.paso >= 7 || done(v)), confirmed: count(l, done) }; }).sort((a, b) => b.visits - a.visits).slice(0, 30),
    unpaid: { total: unpaid.length, list: unpaid.slice(0, 30).map((b) => { const g = groupView(st, b); return { id: b.id, code: b.code, name: b.name, phone: b.phone, service: g.service_name, start: b.start, created_at: b.created_at }; }) },
  };
}

// ── Integración con Nifty (embudo del cliente) ───────────
// Cada turno nuevo o que cambia se manda a Nifty, firmado con la clave del cliente, sin datos de la clienta.
// Se envía fuera del bloqueo (server/index.js cada minuto): niftyBatch arma el lote y niftyDone anota el resultado.
const NIFTY_STATUS = { pending_payment: 'pendiente', pending_transfer: 'pendiente', confirmed: 'confirmado', attention: 'confirmado', completed: 'realizado', cancelled: 'cancelado', expired: 'vencido', no_show: 'no_vino' };
const niftySig = (b) => [b.status, b.start, b.price, b.deposit_paid, b.service_name].join('|');
function niftyTurno(st, env, b) {
  const s = st.services.find((x) => x.id === b.service_id);
  return { codigo: b.code, estado: NIFTY_STATUS[b.status] || 'pendiente', servicio: b.service_name, categoria: s?.category || '', fecha: b.start.slice(0, 10), hora: b.start.slice(11),
    reservado: msToLocal(Date.parse(b.created_at)) + ':00', precio: Number(b.price) || 0, sena: Number(b.deposit_paid) || 0,
    canal: b.attr?.canal || 'Otro', fuente: b.attr?.fuente || '', campania: b.attr?.campania || '', origen: b.source === 'panel' ? 'panel' : b.attr?.pagina || 'web' };
}
const niftyOn = (st) => { const N = st.integrations?.nifty; return !!(N && N.enabled && N.url && N.secret); };
/** Lote de turnos para mandar (hasta 100), o null si no hay nada o todavía no toca reintentar. */
export function niftyBatch(st, env) {
  ensure(st);
  const N = st.integrations.nifty;
  if (!niftyOn(st) || env.now() < (N.retry_at || 0)) return null;
  const desde = new Date(env.now() - 400 * 864e5).toISOString();
  const list = st.bookings.filter((b) => b.created_at >= desde && b.nifty_sig !== niftySig(b)).slice(0, 100);
  const gone = (N.deleted || []).slice(0, 100); // turnos eliminados del panel: en Nifty quedan como cancelados
  if (!list.length && !gone.length) return null;
  return { url: N.url, secret: N.secret, body: JSON.stringify({ turnos: [...list.map((b) => niftyTurno(st, env, b)), ...gone] }), sent: list.map((b) => [b.id, niftySig(b)]), gone: gone.map((t) => t.codigo) };
}
/** Anota el resultado de un envío: si salió bien, esos turnos quedan al día; si no, reintenta más tarde (hasta 1 hora). */
export function niftyDone(st, env, job, res) {
  ensure(st);
  const N = st.integrations.nifty;
  if (res.ok) {
    for (const [id, sig] of job.sent) { const b = st.bookings.find((x) => x.id === id); if (b) b.nifty_sig = sig; }
    if (job.gone?.length) N.deleted = (N.deleted || []).filter((t) => !job.gone.includes(t.codigo));
    Object.assign(N, { sent: (N.sent || 0) + job.sent.length + (job.gone?.length || 0), last_ok: iso(env), last_error: '', fails: 0, retry_at: 0 });
  } else {
    N.fails = (N.fails || 0) + 1;
    Object.assign(N, { last_error: `${new Date(env.now()).toISOString().slice(0, 16).replace('T', ' ')} · ${res.error || 'Nifty no respondió'}`, retry_at: env.now() + Math.min(60, 2 ** Math.min(N.fails, 6)) * 60e3 });
  }
  return { save: true };
}
function niftyView(st, env) {
  const N = st.integrations.nifty, desde = new Date(env.now() - 400 * 864e5).toISOString();
  return { enabled: !!N.enabled, url: N.url, has_secret: !!N.secret, sent: N.sent || 0, last_ok: N.last_ok, last_error: N.last_error,
    pending: N.enabled ? st.bookings.filter((b) => b.created_at >= desde && b.nifty_sig !== niftySig(b)).length + (N.deleted || []).length : 0, can_send: !!env.niftySend };
}
async function niftyRoute(st, env, method, A, body, staff) {
  needAdmin(staff);
  const N = st.integrations.nifty;
  if (method === 'GET') return niftyView(st, env);
  if (method === 'PUT') {
    if (body.url !== undefined) {
      const u = String(body.url || '').trim();
      if (u && !/^https:\/\/[^\s]+$/.test(u) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(u)) fail(422, 'La dirección tiene que empezar con https://');
      N.url = u;
    }
    if (body.secret) { const k = String(body.secret).trim(); if (k.length < 20) fail(422, 'Revisá la clave: es la que te dio Nifty (empieza con nft_).'); N.secret = k; }
    if (body.enabled !== undefined) N.enabled = !!body.enabled;
    if (N.enabled && (!N.url || !N.secret)) fail(422, 'Para activarla cargá la dirección y la clave que te da Nifty.');
    Object.assign(N, { fails: 0, retry_at: 0 });
    audit(st, env, staff, `Cambió la integración con Nifty (${N.enabled ? 'activa' : 'apagada'})`);
    return niftyView(st, env);
  }
  if (method === 'POST' && A[1] === 'test') {
    if (!N.url || !N.secret) fail(422, 'Cargá la dirección y la clave primero.');
    if (!env.niftySend) fail(501, 'En la vista previa no se envía nada a Nifty.');
    const r = await env.niftySend(N.url, N.secret, JSON.stringify({ turnos: [], prueba: true }));
    if (!r.ok) fail(502, `Nifty respondió: ${r.error}`);
    N.last_error = '';
    return { ok: true, ...niftyView(st, env) };
  }
  fail(404, 'No existe esa ruta.');
}

// ── Reseñas de Google ────────────────────────────────────
// Se leen de la ficha de Google (Places API) con la clave que se carga en el panel, y se guardan:
// la web las muestra desde acá y se actualizan cada 12 horas (fuera del bloqueo, como Nifty).
const GOOGLE_TTL = 12 * 3600e3, GOOGLE_RETRY = 3600e3;
const googleKey = (st, env) => st.integrations.google.key || env.googleKey || '';
const googleOn = (st, env) => { const G = st.integrations.google; return !!(G.enabled && G.place_id && googleKey(st, env)); };
/** Lo que hay que pedirle a Google, o null si está al día (o apagado). */
export function googleJob(st, env, force = false) {
  ensure(st);
  const G = st.integrations.google;
  if (!googleOn(st, env) || !env.google) return null;
  const last = Date.parse(G.tried_at || '') || 0;
  if (!force && env.now() - last < (G.last_error ? GOOGLE_RETRY : GOOGLE_TTL)) return null;
  return { place_id: G.place_id, key: googleKey(st, env) };
}
/** Anota lo que respondió Google: `res` es { ok, place } o { ok: false, error }. */
export function googleDone(st, env, job, res) {
  ensure(st);
  const G = st.integrations.google;
  G.tried_at = iso(env);
  if (!res.ok) { G.last_error = res.error || 'Google no respondió'; return; }
  const p = res.place || {};
  G.last_error = ''; G.fetched_at = iso(env);
  if (p.displayName?.text) G.place_name = p.displayName.text;
  G.data = {
    name: p.displayName?.text || G.place_name || '', address: p.formattedAddress || '',
    rating: Number(p.rating) || 0, count: Number(p.userRatingCount) || 0, url: p.googleMapsUri || '',
    reviews: (p.reviews || []).map((r) => ({
      author: r.authorAttribution?.displayName || 'Usuario de Google', author_url: r.authorAttribution?.uri || '', photo: r.authorAttribution?.photoUri || '',
      rating: Number(r.rating) || 0, text: clean(r.text?.text || r.originalText?.text || '', 1500), when: r.relativePublishTimeDescription || '', at: r.publishTime || '', url: r.googleMapsUri || '',
    })).filter((r) => r.rating),
  };
}
/** Lo que ve la web: nada si está apagado o la ficha todavía no tiene reseñas. */
function googlePublic(st) {
  const G = st.integrations?.google, d = G?.data;
  if (!G?.enabled || !G.place_id || !d || !d.count) return null;
  return { rating: d.rating, count: d.count, url: d.url, write_url: `https://search.google.com/local/writereview?placeid=${encodeURIComponent(G.place_id)}`,
    reviews: d.reviews.filter((r) => r.text).slice(0, 5) };
}
function googleView(st, env) {
  const G = st.integrations.google;
  return { enabled: !!G.enabled, place_id: G.place_id, place_name: G.place_name, has_key: !!G.key, env_key: !G.key && !!env.googleKey,
    rating: G.data?.rating || 0, count: G.data?.count || 0, shown: googlePublic(st)?.reviews.length || 0, url: G.data?.url || '',
    fetched_at: G.fetched_at, last_error: G.last_error, can_fetch: !!env.google };
}
async function googleRoute(st, env, method, A, body, staff) {
  needAdmin(staff);
  const G = st.integrations.google;
  if (method === 'GET') return googleView(st, env);
  if (method === 'PUT') {
    if (body.key !== undefined && String(body.key).trim()) { const k = String(body.key).trim(); if (!/^[A-Za-z0-9_-]{30,60}$/.test(k)) fail(422, 'Revisá la clave: es la de Google Cloud (empieza con AIza).'); G.key = k; }
    if (body.clear_key) G.key = '';
    if (body.place_id !== undefined) {
      const id = String(body.place_id || '').trim();
      if (id && !/^[A-Za-z0-9_-]{10,300}$/.test(id)) fail(422, 'Revisá el identificador de la ficha (Place ID).');
      if (id !== G.place_id) Object.assign(G, { place_id: id, place_name: clean(body.place_name, 120), data: null, fetched_at: '', tried_at: '', last_error: '' });
    }
    if (body.enabled !== undefined) G.enabled = !!body.enabled;
    if (G.enabled && (!G.place_id || !googleKey(st, env))) fail(422, 'Para mostrarlas cargá la clave de Google y elegí la ficha de Casa Samadhi.');
    audit(st, env, staff, `Cambió las reseñas de Google (${G.enabled ? 'se muestran' : 'apagadas'})`);
    if (G.enabled && !G.data && env.google) { const job = googleJob(st, env, true); if (job) googleDone(st, env, job, await env.google.details(job.place_id, job.key)); }
    return googleView(st, env);
  }
  if (method === 'POST' && A[1] === 'search') {
    const q = clean(body.q, 120);
    if (q.length < 3) fail(422, 'Escribí el nombre del lugar (por ejemplo, Casa Samadhi La Plata).');
    if (body.key && String(body.key).trim()) G.key = String(body.key).trim();
    if (!googleKey(st, env)) fail(422, 'Primero cargá la clave de Google.');
    if (!env.google) fail(501, 'En la vista previa no se consulta a Google.');
    const r = await env.google.search(q, googleKey(st, env));
    if (!r.ok) fail(502, `Google respondió: ${r.error}`);
    return { places: (r.places || []).slice(0, 8).map((p) => ({ id: p.id, name: p.displayName?.text || '', address: p.formattedAddress || '', rating: Number(p.rating) || 0, count: Number(p.userRatingCount) || 0 })) };
  }
  if (method === 'POST' && A[1] === 'refresh') {
    if (!G.place_id || !googleKey(st, env)) fail(422, 'Cargá la clave y elegí la ficha primero.');
    if (!env.google) fail(501, 'En la vista previa no se consulta a Google.');
    const job = googleJob(st, env, true) || { place_id: G.place_id, key: googleKey(st, env) };
    const res = await env.google.details(job.place_id, job.key);
    googleDone(st, env, job, res);
    if (!res.ok) fail(502, `Google respondió: ${res.error}`);
    return googleView(st, env);
  }
  fail(404, 'No existe esa ruta.');
}

// ── Alarma de turnos nuevos ──────────────────────────────
// Suena en el panel de administración y de la asesora del turno. Cada reserva que entra recibe un número (alert_n):
// el panel abierto pregunta qué hay después del último que vio y, además, se manda una notificación (Web Push) a los
// teléfonos que la activaron, para que suene con la pantalla bloqueada. Una reserva con Mercado Pago avisa al pagarse la seña.
const ALERT_HOURS = 12;
const hearsAlerts = (u) => isAdminRole(u) || u?.role === 'pro';
/** Marca una reserva como nueva para la alarma (una sola vez). `by`: quien la cargó en el panel, que no necesita el aviso. */
function alertNew(st, env, list, by = null) {
  const fresh = list.filter((b) => !b.alert_n);
  if (!fresh.length) return;
  const n = (st.ids.alert = (st.ids.alert || 0) + 1);
  for (const b of fresh) Object.assign(b, { alert_n: n, alert_at: iso(env), alert_by: by?.id || null });
}
/** Los avisos posteriores a `after` que le tocan a este usuario: administración, todos; una asesora, los suyos. */
function alertsFor(st, env, u, after) {
  const since = new Date(env.now() - ALERT_HOURS * 3600e3).toISOString();
  const byN = new Map();
  for (const b of st.bookings) {
    if (!(b.alert_n > after) || b.alert_at < since || !ACTIVE.includes(b.status) || b.alert_by === u.id) continue;
    if (!isAdminRole(u) && b.pro_id !== u.id) continue;
    byN.set(b.alert_n, [...(byN.get(b.alert_n) || []), b]);
  }
  return [...byN].sort(([a], [c]) => a - c).map(([n, l]) => {
    l.sort((a, c) => a.start.localeCompare(c.start));
    return { n, id: l[0].id, name: l[0].name, service: l.map((b) => b.service_name).join(' + '), start: l[0].start, when: longDate(l[0].start), pro: isAdminRole(u) ? [...new Set(l.map((b) => b.pro_name).filter(Boolean))].join(', ') : '', pending: l[0].status === 'pending_transfer' };
  });
}
// Solo se mandan avisos a los servicios de notificaciones de los navegadores (Chrome, Safari, Firefox y Edge).
const PUSH_HOSTS = /(^|\.)(googleapis\.com|google\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
function pushSub(b) {
  let u; try { u = new URL(String(b?.endpoint || '')); } catch { u = null; }
  const p256dh = String(b?.keys?.p256dh || ''), auth = String(b?.keys?.auth || '');
  if (!u || u.protocol !== 'https:' || u.port || !PUSH_HOSTS.test(u.hostname) || u.href.length > 1000 || !/^[\w-]{80,100}={0,2}$/.test(p256dh) || !/^[\w-]{20,30}={0,2}$/.test(auth)) fail(422, 'Este navegador no permite avisos con el panel cerrado.');
  return { endpoint: u.href, keys: { p256dh, auth } };
}
function alertsRoute(st, env, method, A, q, body, staff, sessionExp) {
  if (!hearsAlerts(staff)) fail(403, 'La alarma de turnos es para administración y asesoras.');
  if (method === 'GET' && !A[1]) return { last: st.ids.alert, key: st.push.keys?.publicKey || '', alerts: q.after === undefined ? [] : alertsFor(st, env, staff, Number(q.after) || 0) };
  // El aviso vale mientras dure la sesión de ese teléfono; al volver a entrar, el panel lo renueva.
  if (method === 'POST' && A[1] === 'subscribe') {
    const s = pushSub(body);
    const rest = st.push.subs.filter((x) => x.endpoint !== s.endpoint);
    const mine = rest.filter((x) => x.staff_id === staff.id).slice(-9);
    st.push.subs = [...rest.filter((x) => x.staff_id !== staff.id), ...mine, { ...s, staff_id: staff.id, exp: Number(sessionExp) || 0 }];
    return { ok: true };
  }
  if (method === 'POST' && A[1] === 'unsubscribe') {
    st.push.subs = st.push.subs.filter((x) => x.endpoint !== String(body.endpoint || ''));
    return { ok: true };
  }
  fail(404, 'No existe esa ruta.');
}
export const pushPending = (st) => !!st.push?.keys && (st.ids.alert || 0) > (st.push.sent || 0);
/** Avisos para mandar a los teléfonos. Quedan marcados como enviados en el momento, así dos copias del servidor no los repiten. */
export function pushTake(st, env) {
  ensure(st);
  if (!pushPending(st)) return null;
  const after = st.push.sent || 0;
  st.push.sent = st.ids.alert;
  st.push.subs = st.push.subs.filter((s) => s.exp * 1000 > env.now());
  const jobs = [];
  for (const s of st.push.subs) {
    const u = st.staff.find((x) => x.id === s.staff_id && x.active !== false);
    if (!hearsAlerts(u)) continue;
    for (const a of alertsFor(st, env, u, after)) jobs.push({ sub: { endpoint: s.endpoint, keys: s.keys }, data: { n: a.n, id: a.id, title: `Turno nuevo · ${a.name}`, body: `${a.service}\n${a.when}${a.pro ? ` · con ${a.pro}` : ''}${a.pending ? '\nEsperando la transferencia de la seña' : ''}` } });
  }
  return { keys: st.push.keys, jobs };
}
/** Saca los teléfonos que ya no aceptan avisos. */
export function pushGone(st, endpoints) { st.push.subs = st.push.subs.filter((s) => !endpoints.includes(s.endpoint)); }

// ── Router ───────────────────────────────────────────────
/**
 * req: { method, path, query, body, staff } · devuelve { status, body, session? }
 * `session`: { staff_id } para iniciar sesión del panel, null para cerrarla.
 */
export async function handle(st, env, req) {
  const { method, path } = req;
  const q = req.query || {};
  const body = req.body || {};
  const seg = path.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  const ok = (b) => ({ status: 200, body: b });
  const ok2 = (r) => ({ status: 200, ...r });

  // Públicas
  ensure(st);
  if (method === 'GET' && path === '/api/site') return ok(publicSite(st, env));
  if (method === 'GET' && path === '/api/availability') return ok(availability(st, env, q.service, q.from, q.days, q.pro, q.ignore));
  if (method === 'POST' && path === '/api/visita') return ok(await saveVisit(env, body));
  if (method === 'POST' && path === '/api/bookings') return ok(await createBooking(st, env, body, req.customer));
  if (seg[0] === 'bookings' && seg[1]) {
    const b = st.bookings.find((x) => x.token === seg[1]);
    if (!b) fail(404, 'No encontramos ese turno.');
    if (method === 'GET' && !seg[2]) return ok({ booking: publicBooking(st, env, b) });
    // La clienta cambia el día o el horario desde el link del correo (con la misma asesora).
    if (method === 'POST' && seg[2] === 'reschedule') {
      if (!publicBooking(st, env, b).can_reschedule) fail(409, `Este turno ya no se puede cambiar online (faltan menos de ${st.settings.booking.cancelHours} horas o tiene más de un servicio). Escribinos por WhatsApp.`);
      const date = String(body.date || ''), time = String(body.time || '');
      const s = st.services.find((x) => x.id === b.service_id);
      if (!s || !isDate(date) || !/^\d{2}:\d{2}$/.test(time)) fail(422, 'Elegí el día y el horario.');
      if (!slotsFor(st, env, { ...s, duration: b.duration, resource: b.resource }, date, { ignoreId: b.id, pro: b.pro_id, group: b.group }).includes(time)) fail(409, 'Ese horario ya no está libre. Elegí otro.', { taken: true });
      const prev = b.start;
      b.start = `${date} ${time}`; b.reminded = false;
      b.history.push({ at: iso(env), text: `La clienta cambió el turno de ${prev} a ${b.start}` });
      if (b.email) await sendEmail(st, env, 'booking_rescheduled', b.email, { booking: b, link: bookingLink(env, b) }, { booking_id: b.id });
      await mailTeam(st, env, 'staff_rescheduled', b, { prev });
      return ok({ booking: publicBooking(st, env, b) });
    }
    if (method === 'POST' && seg[2] === 'cancel') {
      if (!publicBooking(st, env, b).can_cancel) fail(409, `Faltan menos de ${st.settings.booking.cancelHours} horas: para cancelar escribinos por WhatsApp.`);
      await cancelBooking(st, env, b, 'la clienta', { whole: true });
      return ok({ booking: publicBooking(st, env, b) });
    }
    // La clienta avisa que ya transfirió: le llega al equipo para verificarla.
    if (method === 'POST' && seg[2] === 'transfer-sent') {
      const list = groupOf(st, b).filter((x) => x.status === 'pending_transfer');
      if (!list.length) fail(409, 'Esta reserva no está esperando una transferencia.');
      // La clienta sube el comprobante (foto o PDF): queda en el turno para que el equipo lo verifique.
      if (body.comprobante) {
        if (!env.saveImage) fail(501, 'Este servidor no puede guardar archivos.');
        const f = await env.saveImage(body.comprobante, 'comprobante', { pdf: true });
        for (const x of list) { x.transfer_proof = f; x.history.push({ at: iso(env), text: 'La clienta subió el comprobante de la transferencia' }); }
        if (list[0].transfer_notified) await mailTeam(st, env, 'staff_transfer', b, { notified: true, note: 'Subió el comprobante: está en el turno, en el panel.' });
      }
      if (!list[0].transfer_notified) {
        for (const x of list) { x.transfer_notified = iso(env); x.history.push({ at: iso(env), text: 'La clienta avisó que ya transfirió' + (clean(body.note) ? `: ${clean(body.note, 200)}` : '') }); }
        await mailTeam(st, env, 'staff_transfer', b, { notified: true, note: clean(body.note, 200) || (body.comprobante ? 'Subió el comprobante: está en el turno, en el panel.' : '') });
      }
      return ok({ booking: publicBooking(st, env, b) });
    }
    // Prefiere pagar con Mercado Pago una reserva que estaba por transferencia.
    if (method === 'POST' && seg[2] === 'pay-mp') {
      const list = groupOf(st, b).filter((x) => x.status === 'pending_transfer');
      if (!list.length || !mpOn(st.settings.pay) || !mpReady(st, env, list[0])) fail(409, 'Esta reserva no se puede pagar con Mercado Pago.');
      const due = list.reduce((a, x) => a + (x.without_transfer || x).deposit_due, 0); // el descuento es solo por transferencia
      const url = await env.createPayment({ kind: 'booking', token: list[0].token, title: `Seña · ${list.map((x) => x.service_name).join(' + ')} · ${longDate(list[0].start)}`, amount: due, email: list[0].email, ref: list[0].code, ...mpAccount(st, list[0]) });
      const hold = new Date(Math.max(Date.parse(list[0].hold_until), env.now() + (Number(st.settings.booking.holdMinutes) || 30) * 60e3)).toISOString();
      for (const x of list) { if (x.without_transfer) { Object.assign(x, x.without_transfer, { transfer_discount: 0 }); delete x.without_transfer; } Object.assign(x, { status: 'pending_payment', pay_method: 'mp', pay_url: url, hold_until: hold }); x.history.push({ at: iso(env), text: 'Cambió a pagar con Mercado Pago' }); }
      return ok({ booking: publicBooking(st, env, b), pay_url: url });
    }
  }
  if (method === 'POST' && path === '/api/giftcards/check') {
    const g = findGift(st, env, body.code);
    return ok({ code: g.code, balance: g.balance, expires_at: g.expires_at });
  }
  if (method === 'POST' && path === '/api/giftcards') return ok(await createGift(st, env, body));
  if (method === 'GET' && seg[0] === 'giftcards' && seg[1]) {
    const g = st.giftcards.find((x) => x.token === seg[1]);
    if (!g) fail(404, 'No encontramos esa gift card.');
    return ok({ gift: publicGift(g) });
  }
  if (method === 'POST' && path === '/api/withdrawals') {
    const e = { name: clean(body.name).length < 3 ? 'Escribí tu nombre y apellido.' : '', email: !isEmail(body.email) ? 'Revisá el email.' : '', ref: clean(body.ref).length < 3 ? 'Escribí el código de tu turno o de tu gift card.' : '' };
    errs(e);
    const w = { id: ++st.ids.withdrawal, code: `ARR-${randomCode(6)}`, name: clean(body.name, 80), email: clean(body.email, 120).toLowerCase(), ref: clean(body.ref, 40).toUpperCase(), reason: clean(body.reason, 500), status: 'nuevo', created_at: iso(env) };
    st.withdrawals.push(w);
    await sendEmail(st, env, 'withdrawal', w.email, { w });
    await sendEmail(st, env, 'staff_withdrawal', staffTo(st), { w });
    return ok({ code: w.code });
  }
  if (method === 'POST' && path === '/api/pay/simulate') {
    if (!env.mock) fail(404, 'No existe esa ruta.');
    const kind = body.kind === 'gift' ? 'gift' : 'booking';
    const item = (kind === 'gift' ? st.giftcards : st.bookings).find((x) => x.token === body.token);
    if (!item) fail(404, 'No encontramos el pago.');
    const amount = kind === 'gift' ? item.amount : sum(groupOf(st, item), 'deposit_due');
    return ok(await applyPayment(st, env, { kind, token: body.token, status: body.result === 'rejected' ? 'rejected' : 'approved', amount, payment_id: 'SIM-' + randomCode(8, '0123456789') }));
  }

  // Mi cuenta (clientas)
  if (seg[0] === 'account') return ok2(await accountRoute(st, env, method, seg[1], body, { ...req, query: q }));

  // Panel
  if (seg[0] !== 'admin') fail(404, 'No existe esa ruta.');
  const A = seg.slice(1);
  if (method === 'GET' && A[0] === 'setup-needed') return ok({ needed: st.staff.length === 0 });
  if (method === 'POST' && A[0] === 'login') {
    const u = st.staff.find((x) => x.email && x.email === String(body.email || '').toLowerCase().trim());
    if (!u || !u.password_hash || u.active === false || !(await env.checkPassword(String(body.password || ''), u.password_hash))) fail(401, 'Email o contraseña incorrectos.');
    audit(st, env, u, 'Ingresó al panel');
    return { status: 200, body: { me: staffView(u) }, session: { staff_id: u.id } };
  }
  if (method === 'POST' && A[0] === 'logout') return { status: 200, body: { ok: true }, session: null };
  // "Ver como asesora": se ve como asesora aunque también sea administradora.
  const staff = req.viewer && req.staff?.is_admin ? { ...req.staff, is_admin: false } : req.staff;
  // "Ver como asesora": alguien de administración mira el panel tal como lo ve una asesora, solo para mirar.
  const viewer = req.viewer || null;
  if (viewer) {
    if (viewer.missing || viewer.active === false || !isAdminRole(viewer)) fail(401, 'Tu sesión venció. Volvé a entrar.');
    if (method === 'POST' && A[0] === 'view-as' && A[1] === 'stop') return { status: 200, body: { me: staffView(viewer) }, session: { staff_id: viewer.id } };
    if (!staff || staff.role !== 'pro') return { status: 200, body: { me: staffView(viewer) }, session: { staff_id: viewer.id } };
    if (method !== 'GET') fail(403, `Estás viendo el panel como ${staff.name}: es solo para mirar. Tocá “Volver a mi usuario” para hacer cambios.`);
  }
  if (!staff || staff.active === false || (staff.role === 'pro' && !staff.password_hash && !viewer)) fail(401, 'Tu sesión venció. Volvé a entrar.');
  if (method === 'GET' && A[0] === 'me' && !A[1]) return ok({ me: { ...staffView(staff), ...(viewer ? { viewing_as: { by: viewer.name || viewer.email } } : {}) } });
  // Mi perfil: cada asesora ve todo lo suyo y cambia su foto.
  if (A[0] === 'me' && (A[1] === 'profile' || A[1] === 'photo')) {
    const p = st.staff.find((u) => u.id === staff.id && u.role === 'pro');
    if (!p) fail(404, 'Tu usuario no es de una asesora.');
    const period = rangeOf(q, thisMonth(env));
    if (method === 'GET' && A[1] === 'profile') return ok(myProfile(st, env, p, period));
    if (A[1] === 'photo' && (method === 'POST' || method === 'DELETE')) {
      if (method === 'POST' && !body.image) fail(422, 'Elegí una foto.');
      await setProPhoto(env, p, method === 'POST' ? body.image : '');
      audit(st, env, p, method === 'POST' ? 'Cambió su foto de perfil' : 'Quitó su foto de perfil');
      return ok({ ...myProfile(st, env, p, period), me: staffView(p) });
    }
  }
  // Alarma de turnos nuevos: lo que entró desde el último aviso y los teléfonos que avisan con el panel cerrado.
  if (A[0] === 'alerts') return ok(alertsRoute(st, env, method, A, q, body, staff, req.sessionExp));
  // Las asesoras solo ven sus turnos, sus servicios y sus comisiones.
  // (salvo la que también es administradora: esa ve todo).
  if (staff.role === 'pro' && !staff.is_admin) return ok(await proRoute(st, env, method, A, q, body, staff));
  const who = staff.name || staff.email;
  if (method === 'GET' && A[0] === 'dashboard') return ok(dashboard(st, env, q));

  if (A[0] === 'agenda' && method === 'GET') {
    const today = dayKey(localNow(env)), { from, to } = rangeOf(q, { from: today, to: today }), inside = inRange({ from, to });
    return ok({ date: from, from, to, resources: st.settings.resources, hours: st.settings.hours[weekday(from)] || [],
      bookings: st.bookings.filter((b) => inside(b.start.slice(0, 10)) && b.status !== 'expired' && (!Number(q.pro) || b.pro_id === Number(q.pro))).sort((a, b) => a.start.localeCompare(b.start)).map(adminBooking),
      blocks: st.blocks.filter((k) => inside(k.date)), pros: prosAll(st).filter((p) => p.active !== false).map((p) => ({ id: p.id, name: p.name, color: p.color || '' })) });
  }
  if (A[0] === 'slots' && method === 'GET') {
    const s = st.services.find((x) => x.id === Number(q.service));
    if (!s) fail(404, 'Elegí un servicio.');
    return ok({ slots: slotsFor(st, env, s, q.date, { ignoreId: Number(q.ignore) || null, staff: true, pro: Number(q.pro) || null }), pros: prosFor(st, s).map((p) => ({ id: p.id, name: p.name })) });
  }
  if (A[0] === 'bookings') {
    if (method === 'GET' && !A[1]) {
      let list = st.bookings.filter((b) => b.status !== 'expired' || q.status === 'expired');
      if (q.status) list = list.filter((b) => b.status === q.status);
      const inside = inRange(q);
      list = list.filter((b) => inside(b.start.slice(0, 10)));
      if (q.q) { const t = String(q.q).toLowerCase(); list = list.filter((b) => `${b.code} ${b.name} ${b.email} ${b.phone} ${b.service_name} ${b.pro_name || ''}`.toLowerCase().includes(t)); }
      if (Number(q.pro)) list = list.filter((b) => b.pro_id === Number(q.pro));
      return ok({ summary: bookingsSummary(st, list), bookings: list.sort((a, b) => (q.order === 'asc' ? a.start.localeCompare(b.start) : b.start.localeCompare(a.start))).slice(0, 400).map(adminBooking) });
    }
    if (method === 'POST' && !A[1]) {
      const made = await panelBookings(st, env, staff, body);
      return ok({ booking: { ...adminBooking(made[0]), items: made.map(adminBooking) } });
    }
    const b = st.bookings.find((x) => x.id === Number(A[1]));
    if (!b) fail(404, 'No encontramos ese turno.');
    if (method === 'GET') {
      const s = st.services.find((x) => x.id === b.service_id);
      const grp = groupOf(st, b);
      return ok({ booking: adminBookingFull(st, b), emails: st.emails.filter((m) => grp.some((x) => x.id === m.booking_id)).map(({ html, ...m }) => m),
        group: grp.length > 1 ? grp.map((x) => ({ id: x.id, code: x.code, start: x.start, service_name: x.service_name, pro_name: x.pro_name || '', status: x.status, deposit_due: x.deposit_due })) : [],
        group_due: sum(grp.filter((x) => x.status === 'pending_transfer'), 'deposit_due'),
        pros: (s ? prosFor(st, s) : []).concat(b.pro_id && !(s ? prosFor(st, s) : []).some((p) => p.id === b.pro_id) ? st.staff.filter((p) => p.id === b.pro_id) : []).map((p) => ({ id: p.id, name: p.name })),
        audit: st.audit.filter((a) => grp.some((x) => x.id === a.booking_id)).slice(-50).reverse().map(auditView) });
    }
    // Eliminar un turno para siempre (por ejemplo, los de prueba). Solo administración. No le avisa a la clienta:
    // para avisarle, primero se cancela. Si ya tiene cobros en la caja, hay que borrarlos antes (así la caja no queda descuadrada).
    if (method === 'DELETE') {
      needAdmin(staff);
      if (cashOf(st).moves.some((m) => m.booking_id === b.id)) fail(409, 'Este turno tiene cobros registrados en la caja: borralos primero desde Caja y facturación.');
      refundGift(st, b);
      if (b.transfer_proof && env.deleteImage) await env.deleteImage(b.transfer_proof);
      // En Nifty el turno ya figuraba: queda como cancelado.
      if (niftyOn(st) && b.nifty_sig) { const N = st.integrations.nifty; (N.deleted ||= []).push({ ...niftyTurno(st, env, b), estado: 'cancelado' }); }
      st.bookings.splice(st.bookings.indexOf(b), 1);
      audit(st, env, staff, `Eliminó el turno ${b.code} (${b.service_name} · ${b.start} · ${b.name} · ${BOOKING_STATUS[b.status]})`);
      return ok({ ok: true });
    }
    if (method === 'PATCH') {
      const changes = [];
      if (body.transfer === 'confirm' || body.transfer === 'reject') {
        await settleTransfer(st, env, b, staff, body.transfer === 'confirm', body.amount ?? null);
        audit(st, env, staff, body.transfer === 'confirm' ? `Confirmó la transferencia de ${b.code}${b.group ? ' (reserva conjunta)' : ''}` : `Rechazó la transferencia de ${b.code}: no llegó`, { booking_id: b.id });
        return ok({ booking: adminBookingFull(st, b) });
      }
      if (body.pro_id !== undefined && (Number(body.pro_id) || null) !== b.pro_id) {
        const pid = Number(body.pro_id) || null;
        const p = pid ? prosAll(st).find((x) => x.id === pid) : null;
        if (pid && !p) fail(422, 'Elegí una asesora.');
        if (p && !body.force && !proFree(st, env.now(), p.id, b.start.slice(0, 10), toMin(b.start.slice(11)), b.duration, b.id, b.group, gapAfter(st, b))) fail(409, `${p.name} ya tiene otro turno a esa hora. Si igual querés asignárselo, marcá "Cargar igual".`, { taken: true });
        const before = b.pro_name || 'nadie';
        b.pro_id = p?.id || null; b.pro_name = p?.name || '';
        if (b.status !== 'completed') b.commission_percent = null;
        b.history.push({ at: iso(env), text: `Asesora: ${before} → ${b.pro_name || 'nadie'} (${who})` });
        changes.push(`asesora ${before} → ${b.pro_name || 'nadie'}`);
        if (p && b.status === 'confirmed') await mailPros(st, env, 'pro_booking', [b]);
      }
      if (body.date || body.time) {
        const s = st.services.find((x) => x.id === b.service_id) || { ...b, days: [] };
        const date = body.date || b.start.slice(0, 10), time = body.time || b.start.slice(11);
        if (!isTime(time)) fail(422, 'Elegí la hora.');
        if (!body.force && body.free !== true && !slotsFor(st, env, { ...s, duration: b.duration, resource: b.resource }, date, { ignoreId: b.id, staff: true, pro: b.pro_id, group: b.group }).includes(time)) fail(409, 'Ese horario está ocupado (o la asesora no está libre) o queda fuera del horario de atención.', { taken: true });
        b.history.push({ at: iso(env), text: `Reprogramado de ${b.start} a ${date} ${time} por ${who}` });
        changes.push(`horario ${b.start} → ${date} ${time}`);
        b.start = `${date} ${time}`; b.reminded = false;
        if (b.status === 'attention') b.status = 'confirmed';
        if (b.email && body.notify) await sendEmail(st, env, 'booking_rescheduled', b.email, { booking: b, link: bookingLink(env, b) }, { booking_id: b.id });
      }
      if (body.status && body.status !== b.status) {
        if (!BOOKING_STATUS[body.status]) fail(422, 'Estado inválido.');
        const from = BOOKING_STATUS[b.status];
        if (body.status === 'cancelled') await cancelBooking(st, env, b, who, { reason: clean(body.reason, 200), notify: body.notify !== false, message: clean(body.message, 400) });
        else { b.history.push({ at: iso(env), text: `${from} → ${BOOKING_STATUS[body.status]} (${who})` }); if (body.status === 'completed') complete(st, b); else b.status = body.status; }
        changes.push(`estado ${from} → ${BOOKING_STATUS[body.status]}`);
      }
      if (body.notes !== undefined && clean(body.notes, 500) !== b.notes) { b.notes = clean(body.notes, 500); changes.push('notas'); }
      if (body.refund_pending !== undefined && !!body.refund_pending !== b.refund_pending) { b.refund_pending = !!body.refund_pending; if (!b.refund_pending) b.history.push({ at: iso(env), text: `Seña resuelta (${who})` }); changes.push(b.refund_pending ? 'seña por devolver' : 'seña resuelta'); }
      if (body.deposit_paid !== undefined && Math.max(0, Number(body.deposit_paid) || 0) !== b.deposit_paid) { b.deposit_paid = Math.max(0, Number(body.deposit_paid) || 0); changes.push(`seña ${fmtMoney(b.deposit_paid)}`); }
      if (changes.length) audit(st, env, staff, `Turno ${b.code} (${b.name}): ${changes.join(' · ')}`, { booking_id: b.id });
      return ok({ booking: adminBookingFull(st, b) });
    }
  }
  if (A[0] === 'clients' && method === 'GET' && !A[1]) return ok(clients(st, env, q));
  if (A[0] === 'clients' && A[1] === 'ficha' && method === 'GET') return ok(clientDetail(st, env, q.key));
  if (A[0] === 'cash') return ok(await cashRoute(st, env, method, A, q, body, staff));
  if (A[0] === 'nifty') return ok(await niftyRoute(st, env, method, A, body, staff));
  if (A[0] === 'google') return ok(await googleRoute(st, env, method, A, body, staff));
  if (A[0] === 'embudo' && method === 'GET') { needAdmin(staff); return ok(await funnelReport(st, env, q)); }
  if (A[0] === 'pnl' && method === 'GET') { needAdmin(staff); return ok(profitAndLoss(st, env, Math.min(36, Math.max(1, Number(q.months) || 12)), rangeOf(q, null))); }
  if (A[0] === 'clients' && method === 'POST' && !A[1]) { const r = createClient(st, env, body, staff); audit(st, env, staff, `Cargó a la clienta ${r.client.name}`); return ok(r); }
  if (A[0] === 'clients' && A[1] === 'photos' && method === 'POST') { const r = await addClientPhoto(st, env, body, staff); audit(st, env, staff, `Sumó fotos de antes y después a ${r.client.name}`); return ok(r); }
  if (A[0] === 'clients' && A[1] === 'photos' && method === 'DELETE') { const r = await removeClientPhoto(st, env, body); audit(st, env, staff, `Borró una foto de ${r.client.name}`); return ok(r); }
  if (A[0] === 'clients' && A[1] === 'account' && method === 'DELETE') { needAdmin(staff); const r = deleteClientAccount(st, env, body.key || q.key); audit(st, env, staff, `Borró la cuenta web de ${r.name} (${r.email})`); return ok(r); }
  if (A[0] === 'clients' && A[1] === 'ficha' && method === 'PATCH') { const r = saveClient(st, env, body.key, body, staff); audit(st, env, staff, `Editó la ficha de ${r.client.name}`); return ok(r); }


  // Trabajos (antes y después) de un servicio: se suben desde el panel y se ven en la web y el turnero.
  if (A[0] === 'works-before' && method === 'PUT') {
    if (!env.saveImage) fail(501, 'Este servidor no puede guardar fotos.');
    const prev = st.settings.site.worksBefore;
    st.settings.site.worksBefore = await env.saveImage(body.image, 'antes');
    if (prev && prev !== SITE.worksBefore) await env.deleteImage?.(prev);
    audit(st, env, staff, 'Cambió la foto de "antes" de los trabajos');
    return ok({ worksBefore: st.settings.site.worksBefore });
  }
  if (A[0] === 'services' && A[2] === 'works') {
    const s = st.services.find((x) => x.id === Number(A[1]));
    if (!s) fail(404, 'No encontramos ese servicio.');
    s.works = s.works || [];
    if (method === 'POST') {
      if (!env.saveImage) fail(501, 'Este servidor no puede guardar fotos.');
      if (s.works.length >= MAX_WORKS) fail(422, `Llegaste al máximo de ${MAX_WORKS} trabajos para este servicio. Borrá alguno viejo para sumar otro.`);
      const w = { id: 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), after: await env.saveImage(body.after, 'despues'), before: body.before ? await env.saveImage(body.before, 'antes') : '', created_at: iso(env) };
      s.works.unshift(w); // el más nuevo, primero
      audit(st, env, staff, `Sumó un trabajo (antes y después) a ${s.name}`);
      return ok({ service: s });
    }
    if (method === 'DELETE' && A[3]) {
      const i = s.works.findIndex((w) => w.id === A[3]);
      if (i < 0) fail(404, 'No encontramos ese trabajo.');
      const [w] = s.works.splice(i, 1);
      for (const f of [w.after, w.before]) if (f) await env.deleteImage?.(f);
      audit(st, env, staff, `Borró un trabajo de ${s.name}`);
      return ok({ service: s });
    }
  }
  if (A[0] === 'services') {
    if (method === 'GET') return ok({ services: [...st.services].sort((a, b) => a.position - b.position), categories: st.settings.categories, resources: st.settings.resources, worksBefore: st.settings.site.worksBefore || '', maxWorks: MAX_WORKS, transfer_discount: transferPct(st) });
    if (method === 'POST' && !A[1]) {
      const s = serviceInput(st, { mode: 'online', duration: 60, visible: true, category: st.settings.categories[0].key, resource: st.settings.resources[0].key, ...body }, { includes: [], days: [], tag: '', short: '', image: '', whatsapp: '', featured: false });
      s.id = ++st.ids.service; s.position = st.services.length; s.slug = slugify(s.name) + (st.services.some((x) => x.slug === slugify(s.name)) ? '-' + s.id : '');
      st.services.push(s);
      audit(st, env, staff, `Creó el servicio ${s.name}${s.price ? ` (${fmtMoney(s.price)})` : ''}`);
      return ok({ service: s });
    }
    const i = st.services.findIndex((x) => x.id === Number(A[1]));
    if (i < 0) fail(404, 'No encontramos ese servicio.');
    if (method === 'PATCH') {
      const prev = st.services[i];
      st.services[i] = serviceInput(st, body, prev);
      const n = st.services[i], diff = [];
      if (prev.price !== n.price) diff.push(`precio ${prev.price ? fmtMoney(prev.price) : '—'} → ${n.price ? fmtMoney(n.price) : '—'}`);
      if ((prev.deposit ?? DEPOSIT_DEFAULT) !== (n.deposit ?? DEPOSIT_DEFAULT)) diff.push(`seña ${fmtMoney(prev.deposit ?? DEPOSIT_DEFAULT)} → ${fmtMoney(n.deposit ?? DEPOSIT_DEFAULT)}`);
      if (prev.duration !== n.duration) diff.push(`duración ${prev.duration} → ${n.duration} min`);
      if (prev.visible !== n.visible) diff.push(n.visible ? 'visible' : 'oculto');
      if (prev.name !== n.name) diff.push(`nombre "${prev.name}" → "${n.name}"`);
      if (prev.mode !== n.mode) diff.push(`modo ${prev.mode} → ${n.mode}`);
      audit(st, env, staff, `Editó el servicio ${n.name}${diff.length ? ': ' + diff.join(' · ') : ''}`);
      return ok({ service: n });
    }
    if (method === 'DELETE') {
      if (st.bookings.some((b) => b.service_id === st.services[i].id && ACTIVE.includes(b.status))) fail(409, 'Tiene turnos por delante. Ocultalo en vez de borrarlo.');
      const [gone] = st.services.splice(i, 1);
      for (const p of prosAll(st)) if (p.services) p.services = p.services.filter((id) => id !== gone.id);
      audit(st, env, staff, `Borró el servicio ${gone.name}`);
      return ok({ ok: true });
    }
  }

  if (A[0] === 'blocks') {
    if (method === 'GET') {
      const today = dayKey(localNow(env));
      // También se devuelve el horario de cada asesora, para verlo junto al de la casa.
      const pros = prosAll(st).filter((p) => p.active !== false).map((p) => ({ id: p.id, name: p.name, specialty: p.specialty || '', follows: !p.schedule, week: proWeek(st, p), timeoff: st.blocks.filter((k) => k.pro_id === p.id && k.date >= today).length }));
      return ok({ blocks: st.blocks.filter((k) => !k.pro_id && k.date >= today).sort((a, b) => (a.date + a.from).localeCompare(b.date + b.from)), resources: st.settings.resources, pros });
    }
    if (method === 'POST') {
      if (!isDate(body.date)) fail(422, 'Elegí el día.');
      const to = body.to_date && isDate(body.to_date) ? body.to_date : body.date;
      if (to < body.date || addDays(body.date, 92) < to) fail(422, 'Revisá el rango de días (máximo 3 meses).');
      if ((body.from && !isTime(body.from)) || (body.to && !isTime(body.to)) || (body.from && body.to && body.from >= body.to)) fail(422, 'Revisá el horario.');
      const res = body.resource === 'all' || st.settings.resources.some((r) => r.key === body.resource) ? body.resource : 'all';
      const made = [];
      for (let d = body.date; d <= to; d = addDays(d, 1)) { const k = { id: ++st.ids.block, date: d, from: body.from || '', to: body.to || '', resource: res, reason: clean(body.reason, 120) }; st.blocks.push(k); made.push(k); }
      audit(st, env, staff, `Bloqueó ${body.date}${to !== body.date ? ` a ${to}` : ''}${body.from ? ` de ${body.from} a ${body.to || 'cierre'}` : ''}${body.reason ? ` (${clean(body.reason, 120)})` : ''}`);
      return ok({ blocks: made });
    }
    if (method === 'DELETE') {
      const ids = String(A[1] || '').split(',').map(Number);
      const gone = st.blocks.filter((k) => ids.includes(k.id) && !k.pro_id);
      st.blocks = st.blocks.filter((k) => !gone.includes(k));
      if (gone.length) audit(st, env, staff, `Quitó el bloqueo del ${gone[0].date}${gone.length > 1 ? ` al ${gone.at(-1).date}` : ''}`);
      return ok({ ok: true });
    }
  }

  if (A[0] === 'giftcards') {
    if (method === 'GET' && !A[1]) {
      let list = [...st.giftcards];
      if (q.status) list = list.filter((g) => g.status === q.status);
      if (q.q) { const t = String(q.q).toLowerCase(); list = list.filter((g) => `${g.code} ${g.buyer_name} ${g.buyer_email} ${g.to_name} ${g.to_email}`.toLowerCase().includes(t)); }
      const inside = inRange(q);
      list = list.filter((g) => inside(localDay(g.paid_at || g.created_at)));
      const sold = list.filter((g) => !['pending_payment', 'cancelled'].includes(g.status));
      return ok({ summary: { total: list.length, sold: sold.length, amount: sum(sold, 'amount'), balance: sum(list.filter((g) => g.status === 'active'), 'balance') }, giftcards: list.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 400).map((g) => ({ ...g, status_label: GIFT_STATUS[g.status] })) });
    }
    if (method === 'POST' && !A[1]) { const r = await createGift(st, env, body, { staff }); audit(st, env, staff, `Emitió la gift card ${st.giftcards.at(-1).code} por ${fmtMoney(st.giftcards.at(-1).amount)}`); return ok(r); }
    const g = st.giftcards.find((x) => x.id === Number(A[1]));
    if (!g) fail(404, 'No encontramos esa gift card.');
    if (method === 'POST' && A[2] === 'redeem') {
      const amount = Math.round(Number(body.amount) || 0);
      if (g.status !== 'active') fail(409, 'La gift card no está activa.');
      if (!(amount > 0) || amount > g.balance) fail(422, `El monto tiene que ser entre $ 1 y ${fmtMoney(g.balance)}.`);
      g.balance -= amount; if (g.balance <= 0) g.status = 'used';
      g.history.push({ at: iso(env), amount: -amount, note: clean(body.note, 120) || `Usada en el local (${staff.name || staff.email})` });
      audit(st, env, staff, `Descontó ${fmtMoney(amount)} de la gift card ${g.code}`);
      return ok({ gift: { ...g, status_label: GIFT_STATUS[g.status] } });
    }
    if (method === 'PATCH') {
      if (body.status && GIFT_STATUS[body.status]) { g.history.push({ at: iso(env), amount: 0, note: `${GIFT_STATUS[g.status]} → ${GIFT_STATUS[body.status]} (${staff.name || staff.email})` }); audit(st, env, staff, `Gift card ${g.code}: ${GIFT_STATUS[g.status]} → ${GIFT_STATUS[body.status]}`); g.status = body.status; }
      if (body.expires_at && isDate(body.expires_at)) { g.expires_at = body.expires_at + 'T23:59:00.000Z'; audit(st, env, staff, `Gift card ${g.code}: vence el ${body.expires_at}`); }
      return ok({ gift: { ...g, status_label: GIFT_STATUS[g.status] } });
    }
    if (method === 'POST' && A[2] === 'resend') { await giftEmails(st, env, g); audit(st, env, staff, `Reenvió la gift card ${g.code}`); return ok({ ok: true }); }
  }

  if (A[0] === 'events') {
    if (method === 'GET') return ok({ events: st.events.filter((e) => inRange(q)(e.date)).sort((a, b) => b.date.localeCompare(a.date)) });
    const input = (e) => {
      const ev = { ...e };
      for (const k of ['title', 'description', 'image', 'from', 'to']) if (body[k] !== undefined) ev[k] = clean(body[k], k === 'description' ? 1200 : 200);
      if (body.date !== undefined) ev.date = body.date;
      if (body.price !== undefined) ev.price = body.price === '' || body.price === null ? null : Math.max(0, Math.round(Number(body.price) || 0));
      if (body.active !== undefined) ev.active = !!body.active;
      if (!ev.title) fail(422, 'Ponele un título.');
      if (!isDate(ev.date)) fail(422, 'Elegí la fecha.');
      return ev;
    };
    if (method === 'POST') { const ev = input({ id: ++st.ids.event, active: true, from: '', to: '', price: null, description: '', image: '' }); st.events.push(ev); audit(st, env, staff, `Creó el evento ${ev.title} (${ev.date})`); return ok({ event: ev }); }
    const i = st.events.findIndex((x) => x.id === Number(A[1]));
    if (i < 0) fail(404, 'No encontramos ese evento.');
    if (method === 'PATCH') { st.events[i] = input(st.events[i]); audit(st, env, staff, `Editó el evento ${st.events[i].title}`); return ok({ event: st.events[i] }); }
    if (method === 'DELETE') { const [ev] = st.events.splice(i, 1); audit(st, env, staff, `Borró el evento ${ev.title}`); return ok({ ok: true }); }
  }

  if (A[0] === 'settings') {
    if (method === 'GET') return ok({ settings: st.settings, roles: ROLES });
    if (method === 'PUT' && A[1]) {
      needAdmin(staff);
      const key = A[1];
      const S = st.settings;
      if (key === 'site') { for (const k of Object.keys(SITE)) if (body[k] !== undefined) S.site[k] = clean(body[k], 300); }
      else if (key === 'tracking') {
        ensure(st);
        // Acepta el ID solo o el código entero que da Google (se queda con el ID).
        const pick = (v, re) => { const t = String(v || '').trim(); if (!t) return ''; const m = t.toUpperCase().match(re); return m ? m[0] : null; };
        if (body.ga4 !== undefined) { const v = pick(body.ga4, /G-[A-Z0-9]{4,15}/); if (v === null) fail(422, 'Revisá el ID de Google Analytics: empieza con G- (por ejemplo G-AB12CD34EF).'); S.tracking.ga4 = v; }
        if (body.gtm !== undefined) { const v = pick(body.gtm, /GTM-[A-Z0-9]{4,12}/); if (v === null) fail(422, 'Revisá el ID de Google Tag Manager: empieza con GTM- (por ejemplo GTM-ABC1234).'); S.tracking.gtm = v; }
      }
      else if (key === 'pay') {
        ensure(st);
        for (const k of ['alias', 'cbu', 'holder', 'bank', 'cuit']) if (body[k] !== undefined) S.pay[k] = clean(body[k], 120);
        for (const k of ['mpEnabled', 'transferEnabled']) if (body[k] !== undefined) S.pay[k] = !!body[k];
        if (body.transferDiscount !== undefined) S.pay.transferDiscount = Math.max(0, Math.min(90, Math.round(Number(body.transferDiscount) || 0)));
        if (body.transferHoldHours !== undefined) S.pay.transferHoldHours = Math.max(1, Math.min(72, Math.round(Number(body.transferHoldHours) || 12)));
        if (S.pay.cbu && !/^\d{22}$/.test(S.pay.cbu.replace(/\D/g, ''))) fail(422, 'El CBU/CVU tiene que tener 22 números.');
        if (!S.pay.mpEnabled && !transferOn(S.pay)) fail(422, 'Dejá al menos un medio de pago: Mercado Pago o transferencia con alias o CBU.');
      }
      else if (key === 'booking') {
        const n = (k, min, max) => { if (body[k] !== undefined) S.booking[k] = Math.max(min, Math.min(max, Math.round(Number(body[k]) || 0))); };
        n('minNoticeHours', 0, 168); n('maxDaysAhead', 1, 365); n('slotStep', 5, 120); n('holdMinutes', 10, 240); n('cancelHours', 0, 168); n('reminderHours', 0, 72);
        if (body.staffEmails !== undefined) S.booking.staffEmails = clean(body.staffEmails, 300);
      } else if (key === 'hours') {
        const h = {};
        for (let d = 0; d < 7; d++) {
          const list = (body[d] || []).filter((w) => isTime(w.from) && isTime(w.to));
          if (list.some((w) => w.from >= w.to)) fail(422, 'Revisá los horarios: la hora de cierre tiene que ser después de la de apertura.');
          h[d] = list.map((w) => ({ from: w.from, to: w.to }));
        }
        S.hours = h;
      } else if (key === 'giftcards') {
        if (body.enabled !== undefined) S.giftcards.enabled = !!body.enabled;
        if (body.amounts !== undefined) S.giftcards.amounts = (body.amounts || []).map((x) => Math.round(Number(x) || 0)).filter((x) => x > 0).slice(0, 8);
        if (body.min !== undefined) S.giftcards.min = Math.max(0, Math.round(Number(body.min) || 0));
        if (body.payee_id !== undefined) {
          const id = Number(body.payee_id) || 0;
          if (id && !prosAll(st).some((p) => p.id === id && p.mp_token)) fail(422, 'Elegí una asesora que tenga Mercado Pago cargado en su ficha.');
          S.giftcards.payee_id = id || null;
        }
        if (body.validityDays !== undefined) S.giftcards.validityDays = Math.max(7, Math.min(730, Math.round(Number(body.validityDays) || 180)));
      } else if (key === 'resources') {
        const list = (body.resources || []).map((r) => ({ key: slugify(r.key || r.name), name: clean(r.name, 60), capacity: Math.max(1, Math.min(20, Math.round(Number(r.capacity) || 1))) })).filter((r) => r.name);
        if (!list.length) fail(422, 'Tiene que haber al menos un espacio.');
        S.resources = list;
      } else if (key === 'emails') {
        ensure(st);
        const E = S.emails;
        const n = (k, min, max) => { if (body[k] !== undefined) E[k] = Math.max(min, Math.min(max, Math.round(Number(body[k]) || 0))); };
        n('pendingMinutes', 5, 120); n('thanksHours', 1, 96); n('giftExpiringDays', 1, 120); n('dailyHour', 0, 23);
        if (body.reviewUrl !== undefined) E.reviewUrl = /^https?:\/\//.test(String(body.reviewUrl).trim()) || !String(body.reviewUrl).trim() ? clean(body.reviewUrl, 400) : fail(422, 'El link de reseñas tiene que empezar con https://');
        if (body.enabled) for (const [k, v] of Object.entries(body.enabled)) if (TEMPLATES[k]) E.enabled[k] = !!v;
        if (body.custom) for (const [k, v] of Object.entries(body.custom)) if (TEMPLATES[k]) {
          const c = { subject: clean(v?.subject, 200), title: clean(v?.title, 120), intro: clean(v?.intro, 1500) };
          if (c.subject || c.title || c.intro) E.custom[k] = c; else delete E.custom[k];
        }
        if (body.staffEmails !== undefined) S.booking.staffEmails = clean(body.staffEmails, 300);
      } else if (key === 'content') {
        if (body.faq !== undefined) S.content.faq = (body.faq || []).map((x) => ({ q: clean(x.q, 200), a: clean(x.a, 1500) })).filter((x) => x.q && x.a);
        if (body.terms !== undefined) S.content.terms = String(body.terms).slice(0, 20000);
        if (body.categories !== undefined) for (const c of body.categories) { const t = S.categories.find((x) => x.key === c.key); if (t) { t.title = clean(c.title, 80) || t.title; t.intro = clean(c.intro, 400); } }
      } else fail(404, 'No existe esa configuración.');
      audit(st, env, staff, `Cambió la configuración: ${{ site: 'datos de la casa', pay: 'medios de pago', booking: 'reservas', hours: 'horarios de atención', giftcards: 'gift cards', resources: 'espacios', emails: 'emails', content: 'textos de la web' }[key] || key}`);
      return ok({ settings: S });
    }
  }

  if (A[0] === 'emails' && A[1] === 'templates' && method === 'GET') {
    ensure(st);
    const E = st.settings.emails;
    const site = { ...st.settings.site, publicUrl: env.publicUrl, reviewUrl: E.reviewUrl };
    return ok({ smtp: env.smtp ?? null, groups: GROUPS, vars: VARS, settings: { ...E, enabled: undefined, custom: undefined }, staffTo: staffTo(st),
      templates: Object.entries(TEMPLATES).map(([key, t]) => {
        const r = renderEmail(key, { ...sampleContext(key, site, env.now()), site }, E.custom[key] || {});
        return { key, group: t.group, label: t.label, to: t.to, when: t.when, enabled: E.enabled[key] !== false, custom: E.custom[key] || {}, defaults: r.defaults, subject: r.subject, html: r.html };
      }) });
  }
  if (A[0] === 'emails' && A[1] === 'preview' && method === 'POST') {
    if (!TEMPLATES[body.template]) fail(404, 'No existe ese email.');
    const site = { ...st.settings.site, publicUrl: env.publicUrl, reviewUrl: st.settings.emails?.reviewUrl || '' };
    const r = renderEmail(body.template, { ...sampleContext(body.template, site, env.now()), site }, { subject: clean(body.subject, 200), title: clean(body.title, 120), intro: clean(body.intro, 1500) });
    return ok({ subject: r.subject, html: r.html });
  }
  if (A[0] === 'emails' && A[1] === 'test' && method === 'POST') {
    if (!TEMPLATES[body.template] && body.template !== 'all') fail(404, 'No existe ese email.');
    if (!isEmail(body.to)) fail(422, 'Escribí el email al que querés mandar la prueba.');
    const site = { ...st.settings.site, publicUrl: env.publicUrl };
    const keys = body.template === 'all' ? Object.keys(TEMPLATES) : [body.template];
    for (const k of keys) await sendEmail(st, env, k, String(body.to).trim(), { ...sampleContext(k, site, env.now()), link: env.publicUrl + '/' }, { test: true });
    const last = st.emails.slice(-keys.length);
    return ok({ sent: keys.length, status: last.map((m) => m.status), subjects: last.map((m) => m.subject) });
  }
  if (A[0] === 'emails' && method === 'GET') {
    if (A[1]) { const m = st.emails.find((x) => x.id === Number(A[1])); if (!m) fail(404, 'No encontramos ese email.'); return ok({ email: m }); }
    return ok({ emails: [...st.emails].reverse().filter((m) => inRange(q)(localDay(m.at))).slice(0, 200).map(({ html, ...m }) => m), templates: Object.fromEntries(Object.entries(TEMPLATES).map(([k, t]) => [k, { label: t.label, to: t.to }])) });
  }
  if (A[0] === 'withdrawals') {
    if (method === 'GET') return ok({ withdrawals: [...st.withdrawals].reverse().filter((w) => inRange(q)(localDay(w.created_at))) });
    if (method === 'PATCH') { const w = st.withdrawals.find((x) => x.id === Number(A[1])); if (!w) fail(404, 'No encontrado.'); if (body.status) { w.status = clean(body.status, 20); audit(st, env, staff, `Arrepentimiento ${w.code}: ${w.status}`); } return ok({ withdrawal: w }); }
  }
  if (A[0] === 'users') {
    needAdmin(staff);
    // Se pueden crear usuarios con cualquiera de los roles; solo un web master crea (o quita) otro web master.
    const creatable = { ...(staff.role === 'webmaster' ? { webmaster: ROLES.webmaster } : {}), admin: ROLES.admin, staff: ROLES.staff, pro: ROLES.pro };
    if (method === 'GET') return ok({ users: st.staff.filter((u) => u.role !== 'pro' || u.password_hash).map(staffView), roles: creatable });
    if (method === 'POST' && !A[1]) {
      const email = String(body.email || '').toLowerCase().trim();
      if (!isEmail(email)) fail(422, 'Revisá el email.');
      if (String(body.password || '').length < 10) fail(422, 'La contraseña necesita al menos 10 caracteres.');
      if (!creatable[body.role]) fail(422, body.role === 'webmaster' ? 'Solo un web master puede crear otro web master.' : 'Elegí un rol.');
      if (st.staff.some((u) => u.email === email)) fail(409, 'Ya hay un usuario con ese email.');
      const u = { id: ++st.ids.staff, email, name: clean(body.name, 80), role: body.role, password_hash: await env.hashPassword(String(body.password)), created_at: iso(env) };
      // Una asesora nueva atiende turnos: se le asignan los servicios y la comisión en Asesoras de belleza.
      if (u.role === 'pro') Object.assign(u, { active: true, specialty: clean(body.specialty, 80), services: [], pay: { type: 'comision', percent: 0, base: 0 } });
      st.staff.push(u);
      audit(st, env, staff, `Creó el usuario ${u.email} (${ROLES[u.role]})`);
      return ok({ user: staffView(u) });
    }
    // Sumar como asesora a alguien de Administración: mismo usuario, contraseña e historial; queda asesora y administradora.
    if (method === 'POST' && A[1] && A[2] === 'make-pro') {
      const u = st.staff.find((x) => x.id === Number(A[1]));
      if (!u) fail(404, 'No encontramos ese usuario.');
      if (u.role !== 'admin') fail(409, u.role === 'pro' ? 'Ya es asesora: se maneja en Asesoras de belleza.' : 'Solo se puede sumar como asesora a alguien de Administración.');
      const name = clean(body.name, 80) || u.name || u.email.split('@')[0];
      if (name.length < 2) fail(422, 'Escribí el nombre de la asesora.');
      if (prosAll(st).some((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase())) fail(409, `Ya hay una asesora que se llama ${name}. Si es la misma persona, borrá una de las dos fichas o cambiale el nombre.`);
      Object.assign(u, { role: 'pro', is_admin: true, name, active: true, specialty: clean(body.specialty, 80), services: [], pay: { type: 'comision', percent: 0, base: 0 } });
      audit(st, env, staff, `Sumó a ${name} (${u.email}) como asesora; sigue siendo administradora`, { pro_id: u.id });
      return ok({ user: staffView(u) });
    }
    if (method === 'DELETE') {
      const i = st.staff.findIndex((u) => u.id === Number(A[1]));
      if (i < 0) fail(404, 'No encontrado.');
      if (st.staff[i].id === staff.id) fail(409, 'No podés borrar tu propio usuario.');
      if (st.staff[i].role === 'webmaster' && staff.role !== 'webmaster') fail(403, 'Solo un web master puede quitar a otro web master.');
      if (isAdminRole(st.staff[i]) && st.staff.filter((u) => isAdminRole(u) && u.password_hash).length === 1 && st.staff[i].password_hash) fail(409, 'Tiene que quedar al menos un usuario de administración.');
      if (st.staff[i].role === 'pro') fail(409, 'A las asesoras se las da de baja desde Asesoras.');
      const [gone] = st.staff.splice(i, 1);
      audit(st, env, staff, `Quitó el acceso de ${gone.email}`);
      return ok({ ok: true });
    }
  }

  // Asesoras: ficha, servicios que hace, forma de pago y liquidación de comisiones (solo administración).
  if (A[0] === 'pros' && A[1] && A[2] === 'view-as' && method === 'POST') {
    needAdmin(staff);
    const p = st.staff.find((x) => x.id === Number(A[1]) && x.role === 'pro');
    if (!p) fail(404, 'No encontramos esa asesora.');
    if (p.active === false) fail(422, `${p.name} está dada de baja.`);
    audit(st, env, staff, `Miró el panel como ${p.name}`, { pro_id: p.id });
    return { status: 200, body: { me: { ...staffView(p), viewing_as: { by: staff.name || staff.email } } }, session: { staff_id: p.id, as: staff.id } };
  }
  if (A[0] === 'pros' && A[1] && A[2] === 'photo' && (method === 'POST' || method === 'DELETE')) {
    needAdmin(staff);
    const p = st.staff.find((x) => x.id === Number(A[1]) && x.role === 'pro');
    if (!p) fail(404, 'No encontramos esa asesora.');
    if (method === 'POST' && !body.image) fail(422, 'Elegí una foto.');
    await setProPhoto(env, p, method === 'POST' ? body.image : '');
    audit(st, env, staff, `${method === 'POST' ? 'Cambió' : 'Quitó'} la foto de ${p.name}`, { pro_id: p.id });
    return ok({ pro: proView(st, p) });
  }
  if (A[0] === 'pros' && A[1] && A[2] === 'schedule') {
    needAdmin(staff);
    const p = prosAll(st).find((x) => x.id === Number(A[1]));
    if (!p) fail(404, 'No encontramos esa asesora.');
    return ok(await scheduleRoute(st, env, method, A.slice(3), body, p, staff));
  }
  if (A[0] === 'pros') {
    needAdmin(staff);
    const period = rangeOf(q, thisMonth(env));
    if (method === 'GET' && !A[1]) {
      const list = prosAll(st).sort((a, b) => (b.active !== false) - (a.active !== false) || a.name.localeCompare(b.name));
      return ok({ ...period, pay_types: PAY_TYPES, services: [...st.services].sort((a, b) => a.position - b.position).map((s) => ({ id: s.id, name: svcLabel(s), category: s.category, price: s.price, mode: s.mode })),
        pros: list.map((p) => { const r = commissionReport(st, env, p.id, period); return { ...proView(st, p), month: { done: r.done, next: r.next, sales: r.sales, earned: r.earned, upcoming: r.upcoming, base: r.base, total: r.total, projected: r.projected } }; }) });
    }
    if (method === 'POST' && !A[1]) {
      const u = await proInput(st, env, body);
      u.id = ++st.ids.staff; u.created_at = iso(env); u.role = 'pro';
      st.staff.push(u);
      audit(st, env, staff, `Creó la asesora ${u.name} · ${PAY_TYPES[u.pay.type]} ${u.pay.percent}%${u.pay.base ? ` + básico ${fmtMoney(u.pay.base)}` : ''}${u.password_hash ? ' · con acceso al panel' : ''}${u.is_admin ? ' · también administradora' : ''}`, { pro_id: u.id });
      return ok({ pro: proView(st, u) });
    }
    const i = st.staff.findIndex((u) => u.id === Number(A[1]) && u.role === 'pro');
    if (i < 0) fail(404, 'No encontramos a esa asesora.');
    const p = st.staff[i];
    if (method === 'GET') return ok({ pro: proView(st, p), report: commissionReport(st, env, p.id, period), pay_types: PAY_TYPES,
      services: [...st.services].sort((a, b) => a.position - b.position).map((s) => ({ id: s.id, name: svcLabel(s), category: s.category, price: s.price, mode: s.mode })),
      audit: st.audit.filter((a) => a.user_id === p.id || a.pro_id === p.id).slice(-200).reverse().map(auditView) });
    if (method === 'PATCH') {
      const before = proView(st, p);
      const u = await proInput(st, env, body, p);
      st.staff[i] = u;
      const diff = [];
      if (before.name !== u.name) diff.push(`nombre ${before.name} → ${u.name}`);
      if (JSON.stringify(before.pay) !== JSON.stringify(proView(st, u).pay)) diff.push(`pago ${before.pay.label} ${before.pay.percent}%${before.pay.base ? ` + ${fmtMoney(before.pay.base)}` : ''} → ${PAY_TYPES[u.pay.type]} ${u.pay.percent}%${u.pay.base ? ` + ${fmtMoney(u.pay.base)}` : ''}`);
      if (before.services.join() !== (u.services || []).join()) diff.push(`servicios: ${proView(st, u).service_names.join(', ') || 'ninguno'}`);
      if (before.active !== (u.active !== false)) diff.push(u.active !== false ? 'reactivada' : 'dada de baja');
      if (body.password) diff.push('nueva contraseña');
      if (body.remove_access) diff.push('sin acceso al panel');
      if (before.has_mp !== !!u.mp_token || JSON.stringify(before.bank) !== JSON.stringify(proView(st, u).bank)) diff.push('cuentas para cobrar señas');
      if (!!before.is_admin !== !!u.is_admin) diff.push(u.is_admin ? 'ahora también es administradora' : 'ya no es administradora');
      if (PRO_FIELDS.some((k) => (before[k] || '') !== (u[k] || '')) || before.email !== (u.email || '')) diff.push('datos personales');
      if (body.name !== undefined) for (const b of st.bookings) if (b.pro_id === u.id) b.pro_name = u.name;
      audit(st, env, staff, `Editó a ${u.name}${diff.length ? ': ' + diff.join(' · ') : ''}`, { pro_id: u.id });
      return ok({ pro: proView(st, u) });
    }
    if (method === 'DELETE') {
      const keep = proKeep(st, p);
      if (keep.active) fail(409, `Tiene ${keep.active} turno${keep.active === 1 ? '' : 's'} por venir: reasignalos a otra asesora (o cancelalos) antes de borrarla.`);
      if (keep.done) fail(409, `Tiene ${keep.done} turno${keep.done === 1 ? '' : 's'} realizado${keep.done === 1 ? '' : 's'} con comisión: dala de baja en vez de borrarla, así queda su historial.`);
      // Los turnos cancelados o vencidos que tenía quedan sin asesora (con su nombre en el historial).
      for (const b of st.bookings) if (b.pro_id === p.id) { b.pro_id = null; b.history.push({ at: iso(env), text: `Se borró la asesora ${p.name}` }); }
      st.blocks = st.blocks.filter((k) => k.pro_id !== p.id);
      st.staff.splice(i, 1);
      audit(st, env, staff, `Borró la asesora ${p.name}`);
      return ok({ ok: true });
    }
  }

  // Historial de cambios del panel (solo administración).
  if (A[0] === 'audit' && method === 'GET') {
    needAdmin(staff);
    let list = [...st.audit].reverse();
    if (Number(q.user)) list = list.filter((a) => a.user_id === Number(q.user));
    if (q.q) { const t = String(q.q).toLowerCase(); list = list.filter((a) => `${a.user} ${a.action}`.toLowerCase().includes(t)); }
    const inside = inRange(q);
    list = list.filter((a) => inside(localDay(a.at)));
    return ok({ audit: list.slice(0, 500).map(auditView), users: st.staff.map((u) => ({ id: u.id, name: u.name || u.email, role_label: roleLabel(u) })) });
  }
  fail(404, 'No existe esa ruta.');
}

// ── Panel de las asesoras ───────────────────────────
// Ven solo sus turnos (sin email de la clienta), los servicios que hacen y sus comisiones. Pueden cancelar un turno suyo.
/**
 * Carga uno o varios turnos desde el panel (WhatsApp, teléfono o en la casa). Varios servicios = una sola reserva, el mismo día.
 * me: si es una asesora, los carga para ella y solo con sus servicios.
 */
async function panelBookings(st, env, staff, body, { me = null } = {}) {
  const who = staff.name || staff.email;
  const raw = Array.isArray(body.items) && body.items.length ? body.items : [{ service_id: body.service_id, pro_id: body.pro_id, time: body.time, duration: body.duration }];
  if (raw.length > 6) fail(422, 'Se pueden cargar hasta 6 servicios juntos.');
  if (clean(body.name).length < 2) fail(422, 'Escribí el nombre.');
  if (!isDate(body.date)) fail(422, 'Elegí el día.');
  const items = raw.map((it) => {
    const s = st.services.find((x) => x.id === Number(it.service_id));
    if (!s) fail(422, 'Elegí un servicio.');
    if (me && !(me.services || []).includes(s.id)) fail(403, `${svcLabel(s)} no está entre tus servicios.`);
    if (!isTime(it.time)) fail(422, raw.length > 1 ? `Elegí la hora de ${svcLabel(s)}.` : 'Elegí el día y la hora.');
    const pro = me ? me.id : Number(it.pro_id) || null;
    if (pro && !prosAll(st).some((p) => p.id === pro)) fail(422, 'Elegí una asesora.');
    // "Otra hora (libre)": administración y recepción cargan cualquier hora aunque se superponga. Una asesora (me) no.
    const free = !me && it.free === true;
    return { s, time: it.time, pro, free, duration: Math.max(5, Math.min(480, Math.round(Number(it.duration) || Number(s.duration) || 60))) };
  });
  // Una misma persona no puede estar en dos servicios a la vez.
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], c = items[j];
    if (toMin(a.time) < toMin(c.time) + c.duration && toMin(c.time) < toMin(a.time) + a.duration) fail(409, `${svcLabel(a.s)} y ${svcLabel(c.s)} se superponen. Cambiá la hora de uno de los dos.`, { taken: true });
  }
  const group = items.length > 1 ? `G-${randomCode(8)}` : null;
  let depLeft = Math.max(0, Math.round(Number(body.deposit_paid) || 0));
  const payMethod = PAY_METHODS[body.pay_method] ? body.pay_method : 'local';
  const made = [];
  try {
    for (const [i, it] of items.entries()) {
      if (!body.force && !it.free && !slotsFor(st, env, { ...it.s, duration: it.duration }, body.date, { staff: true, pro: it.pro, group }).includes(it.time)) {
        fail(409, `${items.length > 1 ? `El horario de ${svcLabel(it.s)} está ocupado` : 'Ese horario está ocupado'} (o ${me ? 'no estás libre' : 'la asesora no está libre'}) o queda fuera del horario de atención. Si igual querés cargarlo, marcá "Cargar igual".`, { taken: true });
      }
      const pro = it.pro ? st.staff.find((p) => p.id === it.pro) : pickPro(st, env, it.s, body.date, it.time, { group });
      const price = Number(it.s.price) || 0;
      // La seña recibida se reparte servicio por servicio (lo que sobra queda en el último).
      const dep = i === items.length - 1 ? depLeft : Math.min(depLeft, price);
      depLeft -= dep;
      const b = {
        id: ++st.ids.booking, code: `T-${++st.ids.bookingNumber}`, token: token(), group, service_id: it.s.id, service_name: svcLabel(it.s), resource: it.s.resource,
        pro_id: pro?.id || null, pro_name: pro?.name || '',
        start: `${body.date} ${it.time}`, duration: it.duration, price, deposit: 0, deposit_due: 0, deposit_paid: dep, deposit_at: dep ? iso(env) : null, gift_id: null, gift_code: '', gift_applied: 0,
        name: clean(body.name, 80), email: clean(body.email, 120).toLowerCase(), phone: clean(body.phone, 40), notes: clean(body.notes, 500), status: 'confirmed', source: 'panel', created_at: iso(env),
        pay_method: dep ? payMethod : 'none',
        hold_until: iso(env), reminded: false, refund_pending: false, pay_url: null, payment_id: null, history: [{ at: iso(env), text: `Cargado en el panel por ${who}` }],
      };
      const cust = b.email && (st.customers || []).find((c) => c.email === b.email);
      if (cust) b.customer_id = cust.id;
      st.bookings.push(b); made.push(b);
    }
  } catch (err) {
    for (const b of made) st.bookings.splice(st.bookings.indexOf(b), 1);
    throw err;
  }
  for (const b of made) audit(st, env, staff, `Cargó el turno ${b.code}: ${b.service_name} · ${b.start}${b.pro_name ? ` · con ${b.pro_name}` : ''} · ${b.name}`, { booking_id: b.id });
  alertNew(st, env, made, staff);
  if (made[0].email && body.notify) await mailClient(st, env, 'booking_confirmed', made[0]);
  await mailPros(st, env, 'pro_booking', me ? [] : made);
  return made;
}
async function proRoute(st, env, method, A, q, body, me) {
  const mine = (b) => b.pro_id === me.id;
  const who = me.name || me.email;
  if (A[0] === 'schedule') return scheduleRoute(st, env, method, A.slice(1), body, me, me);
  // Sus clientas: ve la ficha y suma fotos de antes y después; no edita los datos.
  if (A[0] === 'clients') {
    const keys = new Set(st.bookings.filter((b) => mine(b) && b.status !== 'expired').map(clientKey));
    const own = (k) => { if (!keys.has(String(k || '').toLowerCase())) fail(404, 'No encontramos esa clienta.'); };
    if (method === 'GET' && !A[1]) { const r = clients(st, env, q, mine); const list = r.clients.filter((c) => keys.has(c.key)); return { ...r, clients: list, total: list.length, summary: { ...r.summary, total: list.length } }; }
    if (method === 'GET' && A[1] === 'ficha') { own(q.key); return clientDetail(st, env, q.key); }
    if (method === 'POST' && A[1] === 'photos') { own(body.key); const r = await addClientPhoto(st, env, body, me); audit(st, env, me, `Sumó fotos de antes y después a ${r.client.name}`); return r; }
  }
  if (method === 'GET' && A[0] === 'dashboard') {
    const today = dayKey(localNow(env));
    const r = commissionReport(st, env, me.id, rangeOf(q, thisMonth(env)));
    const next = st.bookings.filter((b) => mine(b) && b.start.slice(0, 10) >= today && ACTIVE.includes(b.status)).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 12);
    return { today, next: next.map((b) => proBooking(st, b)), month: { done: r.done, next: r.next, sales: r.sales, earned: r.earned, upcoming: r.upcoming, base: r.base, total: r.total, projected: r.projected, pay: r.pay, from: r.from, to: r.to, base_partial: r.base_partial } };
  }
  if (method === 'GET' && A[0] === 'agenda') {
    const today = dayKey(localNow(env)), { from, to } = rangeOf(q, { from: today, to: today }), inside = inRange({ from, to });
    return { date: from, from, to, resources: st.settings.resources, hours: st.settings.hours[weekday(from)] || [], blocks: st.blocks.filter((k) => inside(k.date)), pros: [],
      bookings: st.bookings.filter((b) => mine(b) && inside(b.start.slice(0, 10)) && b.status !== 'expired').sort((a, b) => a.start.localeCompare(b.start)).map((b) => proBooking(st, b)) };
  }
  // Carga turnos suyos (WhatsApp, teléfono o en la casa), con sus servicios.
  if (A[0] === 'slots' && method === 'GET') {
    const s = st.services.find((x) => x.id === Number(q.service) && (me.services || []).includes(x.id));
    if (!s) fail(404, 'Elegí uno de tus servicios.');
    return { slots: slotsFor(st, env, s, q.date, { staff: true, pro: me.id }), pros: [] };
  }
  if (A[0] === 'bookings' && method === 'POST' && !A[1]) {
    const made = await panelBookings(st, env, me, body, { me });
    return { booking: { ...proBooking(st, made[0]), items: made.map((b) => proBooking(st, b)) } };
  }
  if (A[0] === 'bookings' && method === 'GET' && !A[1]) {
    let list = st.bookings.filter((b) => mine(b) && b.status !== 'expired');
    if (q.status) list = list.filter((b) => b.status === q.status);
    const inside = inRange(q);
    list = list.filter((b) => inside(b.start.slice(0, 10)));
    if (q.q) { const t = String(q.q).toLowerCase(); list = list.filter((b) => `${b.code} ${b.name} ${b.service_name}`.toLowerCase().includes(t)); }
    return { summary: bookingsSummary(st, list), bookings: list.sort((a, b) => (q.order === 'asc' ? a.start.localeCompare(b.start) : b.start.localeCompare(a.start))).slice(0, 400).map((b) => proBooking(st, b)) };
  }
  if (A[0] === 'bookings' && A[1]) {
    const b = st.bookings.find((x) => x.id === Number(A[1]) && mine(x));
    if (!b) fail(404, 'No encontramos ese turno entre los tuyos.');
    if (method === 'GET') return { booking: proBooking(st, b), audit: st.audit.filter((a) => a.booking_id === b.id).slice(-30).reverse().map(auditView) };
    if (method === 'PATCH') {
      if (body.status !== 'cancelled' || Object.keys(body).some((k) => !['status', 'reason'].includes(k))) fail(403, 'Desde tu usuario solo podés cancelar un turno. Para otros cambios hablá con administración.');
      if (!ACTIVE.includes(b.status)) fail(409, 'Ese turno ya no está activo.');
      const reason = clean(body.reason, 200);
      if (reason.length < 3) fail(422, 'Contanos por qué se cancela (queda registrado).');
      await cancelBooking(st, env, b, who, { reason });
      audit(st, env, me, `Canceló el turno ${b.code} (${b.service_name} · ${b.start} · ${b.name}): ${reason}`, { booking_id: b.id });
      await sendEmail(st, env, 'staff_cancelled', staffTo(st), { booking: { ...b, items: null }, by: who, reason }, { booking_id: b.id });
      return { booking: proBooking(st, b) };
    }
  }
  if (method === 'GET' && A[0] === 'services') {
    const pay = payOf(me);
    return { services: st.services.filter((s) => (me.services || []).includes(s.id)).sort((a, b) => a.position - b.position).map((s) => ({ id: s.id, name: svcLabel(s), category: s.category, duration: s.duration, price: s.price, mode: s.mode, commission: Math.round((Number(s.price) || 0) * (pay.percent || 0) / 100) })),
      categories: st.settings.categories, resources: st.settings.resources, pay: { ...pay, label: PAY_TYPES[pay.type] } };
  }
  if (method === 'GET' && A[0] === 'commissions') return commissionReport(st, env, me.id, rangeOf(q, thisMonth(env)));
  if (method === 'GET' && A[0] === 'audit') return { audit: st.audit.filter((a) => a.user_id === me.id && inRange(q)(localDay(a.at))).slice(-200).reverse().map(auditView) };
  fail(403, 'Tu usuario de asesora no tiene acceso a esta sección.');
}

// ── Cuentas de clientas ──────────────────────────────────
const customerView = (c) => ({ id: c.id, name: c.name, email: c.email, phone: c.phone, birthday: c.birthday || '', address: c.address || '', created_at: c.created_at });
/** Turnos y gift cards de una clienta: los suyos y los que reservó con el mismo email sin cuenta. */
function accountData(st, env, c) {
  // Una reserva con varios servicios se muestra una sola vez.
  const mine = st.bookings.filter((b) => b.customer_id === c.id || b.email === c.email).filter((b) => b.status !== 'expired' && (!b.group || groupOf(st, b)[0].id === b.id));
  const nowKey = msToLocal(env.now());
  const upcoming = mine.filter((b) => b.start >= nowKey.slice(0, 10) && ACTIVE.includes(groupView(st, b).status)).sort((a, b) => a.start.localeCompare(b.start));
  const past = mine.filter((b) => !upcoming.includes(b)).sort((a, b) => b.start.localeCompare(a.start)).slice(0, 30);
  const gifts = st.giftcards.filter((g) => g.status !== 'pending_payment' && (g.buyer_email === c.email || g.to_email === c.email)).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const done = mine.filter((b) => b.status === 'completed' && b.start <= nowKey).sort((a, b) => b.start.localeCompare(a.start));
  const last = done[0];
  const lastNotes = [...mine].sort((a, b) => b.created_at.localeCompare(a.created_at)).find((b) => b.notes)?.notes || '';
  const fav = Object.entries(done.reduce((m, b) => ((m[b.service_name] = (m[b.service_name] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  return { customer: customerView(c), upcoming: upcoming.map((b) => publicBooking(st, env, b)), past: past.map((b) => publicBooking(st, env, b)), giftcards: gifts.map(publicGift),
    stats: { visits: done.length, lastVisit: last ? { start: last.start, when: longDate(last.start), service_name: last.service_name } : null, favorite: fav, lastNotes } };
}
async function accountRoute(st, env, method, action, body, req) {
  const email = String(body.email || '').toLowerCase().trim();
  if (method === 'POST' && action === 'register') {
    const e = {
      name: clean(body.name).length < 3 ? 'Escribí tu nombre y apellido.' : '',
      email: !isEmail(email) ? 'Revisá el email.' : st.customers.some((c) => c.email === email) || st.staff.some((u) => u.email === email) ? 'Ya hay una cuenta con ese email. Ingresá con tu contraseña.' : '',
      phone: digits(body.phone).length < 8 ? 'Dejanos un celular con WhatsApp.' : '',
      password: String(body.password || '').length < 8 ? 'La contraseña necesita al menos 8 caracteres.' : '',
    };
    errs(e);
    const c = { id: ++st.ids.customer, name: clean(body.name, 80), email, phone: clean(body.phone, 40), password_hash: await env.hashPassword(String(body.password)), created_at: iso(env) };
    st.customers.push(c);
    return { body: accountData(st, env, c), customerSession: { customer_id: c.id } };
  }
  if (method === 'POST' && action === 'login') {
    const pw = String(body.password || '');
    const c = st.customers.find((x) => x.email === email);
    if (c && await env.checkPassword(pw, c.password_hash)) return { body: accountData(st, env, c), customerSession: { customer_id: c.id } };
    // El equipo también puede entrar desde acá: se abre el panel.
    const u = st.staff.find((x) => x.email === email && x.password_hash && x.active !== false);
    if (u && await env.checkPassword(pw, u.password_hash)) return { body: { staff: staffView(u) }, session: { staff_id: u.id } };
    fail(401, 'Email o contraseña incorrectos.');
  }
  if (method === 'POST' && action === 'logout') return { body: { ok: true }, customerSession: null };
  // Recuperar contraseña: siempre responde lo mismo, exista o no la cuenta (así no se puede averiguar quién está registrado).
  if (method === 'POST' && action === 'forgot') {
    if (!isEmail(email)) fail(422, 'Escribí el email de tu cuenta.', { errors: { email: 'Escribí el email de tu cuenta.' } });
    const person = st.customers.find((x) => x.email === email) || st.staff.find((x) => x.email === email);
    if (person) {
      const recent = st.resets.filter((r) => r.email === email && Date.parse(r.created_at) > env.now() - 15 * 60e3).length;
      if (recent < 3) {
        const tk = token() + token();
        st.resets = st.resets.filter((r) => Date.parse(r.expires_at) > env.now() && !r.used).slice(-200);
        st.resets.push({ token: tk, email, kind: st.staff.includes(person) ? 'staff' : 'customer', created_at: iso(env), expires_at: new Date(env.now() + 3600e3).toISOString(), used: false });
        await sendEmail(st, env, 'password_reset', email, { person: { name: person.name || '', staff: st.staff.includes(person) }, resetLink: `${env.publicUrl}/#clave/${tk}` });
      }
    }
    return { body: { ok: true } };
  }
  if (action === 'reset') {
    const r = st.resets.find((x) => x.token === String(body.token || req.query?.token || ''));
    const valid = r && !r.used && Date.parse(r.expires_at) > env.now();
    if (method === 'GET') return { body: { valid: !!valid } };
    if (method !== 'POST') fail(404, 'No existe esa ruta.');
    if (!valid) fail(410, 'El link venció o ya se usó. Pedí uno nuevo desde "¿Te olvidaste la contraseña?".');
    const pw = String(body.password || '');
    if (pw.length < (r.kind === 'staff' ? 10 : 8)) fail(422, `La contraseña necesita al menos ${r.kind === 'staff' ? 10 : 8} caracteres.`, { errors: { password: `Al menos ${r.kind === 'staff' ? 10 : 8} caracteres.` } });
    r.used = true;
    st.resets.filter((x) => x.email === r.email).forEach((x) => (x.used = true));
    if (r.kind === 'staff') {
      const u = st.staff.find((x) => x.email === r.email); if (!u) fail(410, 'La cuenta ya no existe.');
      u.password_hash = await env.hashPassword(pw);
      return { body: { staff: staffView(u) }, session: { staff_id: u.id } };
    }
    const c = st.customers.find((x) => x.email === r.email); if (!c) fail(410, 'La cuenta ya no existe.');
    c.password_hash = await env.hashPassword(pw);
    return { body: accountData(st, env, c), customerSession: { customer_id: c.id } };
  }
  const c = req.customer;
  if (!c) fail(401, 'Ingresá a tu cuenta.');
  if (method === 'GET' && action === 'me') return { body: accountData(st, env, c) };
  if (method === 'PATCH' && action === 'me') {
    if (body.name !== undefined) { if (clean(body.name).length < 3) fail(422, 'Escribí tu nombre y apellido.'); c.name = clean(body.name, 80); }
    if (body.phone !== undefined) { if (digits(body.phone).length < 8) fail(422, 'Revisá el celular.'); c.phone = clean(body.phone, 40); }
    if (body.birthday !== undefined) c.birthday = /^\d{4}-\d{2}-\d{2}$/.test(String(body.birthday)) ? body.birthday : '';
    if (body.address !== undefined) c.address = clean(body.address, 160);
    // Lo que carga la clienta también queda en su ficha del CRM.
    if (body.birthday !== undefined || body.address !== undefined) { const k = c.email.toLowerCase(); st.crm[k] = { notes: '', preferences: '', tags: [], ...(st.crm[k] || {}), birthday: c.birthday || '', address: c.address || '', updated_at: iso(env), updated_by: 'la clienta' }; }
    if (body.password) {
      if (!(await env.checkPassword(String(body.current || ''), c.password_hash))) fail(422, 'La contraseña actual no es correcta.');
      if (String(body.password).length < 8) fail(422, 'La contraseña nueva necesita al menos 8 caracteres.');
      c.password_hash = await env.hashPassword(String(body.password));
    }
    return { body: accountData(st, env, c) };
  }
  fail(404, 'No existe esa ruta.');
}
export async function addCustomer(st, env, { email, password, name, phone = '' }) {
  ensure(st);
  const c = { id: ++st.ids.customer, name, email: String(email).toLowerCase().trim(), phone, password_hash: await env.hashPassword(String(password)), created_at: iso(env) };
  st.customers.push(c);
  return c;
}

/** Crea un usuario del panel (para el primer arranque o el script create-admin). */
export async function addStaff(st, env, { email, password, name = '', role = 'admin', services, pay, specialty }) {
  const u = { id: ++st.ids.staff, email: String(email).toLowerCase().trim(), name, role, password_hash: await env.hashPassword(String(password)), created_at: iso(env) };
  if (role === 'pro') Object.assign(u, { active: true, specialty: specialty || '', pay: pay || { type: 'comision', percent: 40, base: 0 },
    services: (services || []).map((x) => (typeof x === 'number' ? x : st.services.find((s) => s.slug === x)?.id)).filter(Boolean) });
  st.staff.push(u);
  return u;
}
