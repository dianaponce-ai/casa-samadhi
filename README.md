# Casa Samadhi · Café & Spa

Web de Casa Samadhi (Calle 47 N° 679, La Plata): head spa, masajes, manicuría, pedicuría, cafetería y eventos.
Mismo diseño que la tienda [Samadhi Style](https://github.com/dianaponce-ai/samadhi-store).

## Qué hace
- **Turnos online con seña**: la clienta elige servicio, día y horario libre, paga la seña con Mercado Pago y recibe la confirmación por email. Puede cancelar desde el link del email hasta 24 h antes.
- **Por WhatsApp**: los servicios sin precio fijo (por ejemplo, el alquiler de la terraza) se consultan con un botón que abre WhatsApp con el mensaje escrito.
- **Varios servicios en una reserva**: después de elegir el primero, "Agregar otro servicio" suma hasta 4 para el mismo día (por ejemplo head spa + manicuría), sin horarios superpuestos y con una sola seña.
- **Seña por Mercado Pago o transferencia**: con Mercado Pago se confirma sola al acreditarse. Con transferencia la clienta ve el alias/CBU (en la web y por email), el turno queda guardado (12 h por defecto, nunca después de 1 h antes del turno), avisa "Ya transferí" y el equipo la confirma desde el Resumen o el turno; ahí le llega la confirmación a la clienta y el aviso a la asesora. Datos bancarios en Panel → Configuración → Medios de pago.
- **Asesoras** (`/admin` → Asesoras, solo administración): ficha con datos personales, servicios que hace, acceso al panel y forma de pago (solo comisión, o básico + comisión). Los turnos se asignan solos a una asesora libre que haga el servicio (la clienta puede elegir con quién). Liquidación por mes: realizados, comisión ganada, básico, a cobrar y lo que viene. El porcentaje queda fijo en cada turno al realizarse.
- **Consultas por WhatsApp**: botones "Consultas Head Spa" (+54 9 11 4928-2503) y "Consultas Manicuría" (+54 9 2216 79-4673) en cada sección, en Visitanos, en el pie y en el menú del celular. Los números se cambian en Configuración → La casa.
- **Cobro de señas por asesora** (Asesoras → la ficha → Cobro de señas): cada asesora carga su Mercado Pago (Access Token de producción) y su cuenta para transferencias. La seña de un turno suyo va a su Mercado Pago o, por transferencia, la clienta ve los datos de ella. Si no tiene cuenta propia para transferencias, se usa la de la casa (Configuración → Medios de pago); sin Mercado Pago propio, ese turno solo se seña por transferencia. Si una reserva tiene servicios con asesoras distintas, cobra la casa. En cada turno del panel dice quién cobró la seña. Las gift cards online las cobra la asesora que se elija en Configuración → Gift cards. No hay Mercado Pago en el código ni en las variables del servidor.
- **Asesora que también es administradora**: en Asesoras → la ficha → **También es administradora**. Si ya es usuaria de Administración, en Usuarios → **Sumarla como asesora** (mantiene su usuario, contraseña e historial). Con su contraseña entra al panel completo, como Administración, y sigue atendiendo sus turnos y cobrando su comisión.
- **Usuario de asesora**: entra en `/admin` y ve solo sus turnos (sin el email de la clienta), su agenda, los servicios que hace con su comisión y sus comisiones del mes. Puede cancelar un turno suyo con motivo; le llega a la clienta y al equipo.
- **Cargar turnos desde el panel** (WhatsApp, teléfono o en la casa): botón **Cargar turno** en Agenda, en Turnos y (como **Nuevo turno**) en la ficha de cada clienta, que ya trae su nombre, teléfono y email. Se pueden sumar varios servicios para el mismo día (**+ Agregar otro servicio**): quedan como una sola reserva, sin horarios superpuestos, y la seña recibida se reparte entre los servicios. Las asesoras también cargan turnos desde **Mi agenda** o **Mis turnos**: siempre para ellas y solo con sus servicios.
- **Cancelar o eliminar turnos** (en cada turno del panel): **Cancelar** libera el horario y, si se tilda, le manda a la clienta el correo "Tu turno fue cancelado" con un mensaje opcional (el motivo interno queda solo en el historial); si pagó seña, queda marcada para devolver. **Eliminar** (solo administración) lo borra para siempre, por ejemplo un turno de prueba, sin avisarle; si tenía cobros en la caja, primero se borran ahí. En Nifty, un turno eliminado queda como cancelado.
- **Borrar asesoras y usuarios**: en Asesoras → la ficha → **Borrar asesora** (también borra su usuario del panel). Si tiene turnos por venir, primero se reasignan o cancelan; si tiene turnos realizados con comisión, se la da de baja en vez de borrarla. Sin asesoras para un servicio, el turnero lo sigue ofreciendo y el turno queda sin asignar. Los demás usuarios se eliminan en Usuarios. La cuenta web de una clienta (Mi cuenta) se borra desde su ficha en Clientas → **Borrar cuenta** (solo administración): ya no puede entrar, pero sus turnos, gift cards y ficha quedan.
- **Historial de cambios** (solo administración): quién hizo qué y cuándo — turnos cargados, cancelados, movidos o reasignados, transferencias confirmadas, precios, asesoras y configuración. También aparece en cada turno y en cada asesora.
- **Gift cards**: se compran online (un ritual o un monto), llegan por email con un código y se usan al reservar. También se pueden emitir en la casa desde el panel.
- **Mi cuenta**: las clientas se registran, ven sus próximos turnos, el historial y sus gift cards, cancelan y reservan de nuevo con los datos ya cargados. La web las recuerda: saluda por el nombre, muestra la última visita y el tratamiento favorito, ofrece "Repetir" lo último y completa la reserva con sus datos y lo que contaron la vez anterior (alergias, preferencias).
- **Clientas (CRM)**: ficha de cada clienta con nombre y apellido, celular, correo, cumpleaños, dónde vive, fotos de antes y después, visitas, gasto, ticket promedio, cada cuántos días vuelve, última visita y próximo turno, tratamientos que más hace, gift cards e historial completo. El equipo carga etiquetas (VIP, Frecuente, Sensible…), preferencias y notas internas, y puede dar de alta clientas que todavía no reservaron. Lo que la clienta carga en Mi cuenta (cumpleaños, dónde vive) queda en su ficha. Cada asesora ve sus clientas y les suma fotos. Filtros por frecuentes, nuevas, sin venir hace 60+ días y cumpleaños del mes, y WhatsApp directo desde la ficha.
- **Caja y facturación** (Panel → Administración): facturación del día por medio de pago (señas online, gift cards, cobros en la casa, ingresos y egresos cargados a mano), saldos por cobrar de los turnos del día, efectivo en caja y **cierre de caja** (efectivo contado, diferencia, retiro y fondo para el día siguiente). Facturación de los últimos 14 días. Solo administración reabre una caja cerrada. Desde cada turno se registra el cobro del saldo.
- **Horarios**: Panel → Turnos y servicios → Horarios y bloqueos es el horario general de la casa (días y franjas, cierres y salas), con un resumen de cuándo atiende cada asesora. Cada asesora carga sus días y horarios y sus días libres en **Mis días y horarios** (o administración desde su ficha). El turnero solo ofrece un horario si la casa está abierta y alguna asesora que hace el servicio trabaja y está libre; si alguien marca un día libre con turnos tomados, el panel los lista para reprogramarlos.
- **Tiempo libre entre turnos** (Servicios → el servicio → "Tiempo libre después"): minutos que quedan libres después de cada turno de ese servicio, en la misma sala o con la misma asesora (para preparar la sala o descansar). En 0 los turnos van pegados. No se aplica entre los servicios de una misma reserva.
- **Reseñas de Google** (Configuración → Reseñas de Google): la web muestra la nota, la cantidad de reseñas y las que trae Google de la ficha de la casa (hasta 5, las que tienen texto), con "Ver todas en Google" y "Dejar una reseña". Se actualizan solas cada 12 horas. Se carga la clave de Google Cloud (con **Places API (New)** activada; también puede ir como `GOOGLE_PLACES_API_KEY` en el servidor), se busca la ficha por nombre y se elige. Sin ficha o sin reseñas, la sección no aparece.
- **Google Analytics 4 y Google Tag Manager** (Configuración → Google Analytics y Tag Manager): se pega el ID (o el código entero) y la web los carga en todas las páginas. Los eventos de la reserva llegan con nombres de Google: `view_item`, `begin_checkout`, `turno_reservado`, `comprobante_enviado`, `purchase` (gift card) y `contacto_whatsapp` (en GA4 y en el dataLayer de Tag Manager).
- **Embudo de reservas** (Panel → Administración, solo administración): cuántas personas llegaron a cada paso (entraron, abrieron el turnero, miraron un servicio, buscaron horario, eligieron uno, tocaron reservar, reservaron, turno confirmado), dónde se quedaron y por qué no pudieron (sin horarios, horario ocupado, datos incompletos, pago no aprobado, error…), por canal y por campaña (`utm_campaign`). También lista las reservas que vencieron sin seña, para escribirles. Cada persona cuenta una vez por día y navegador, con un código al azar y sin sus datos; las filas (tabla `cs_visitas`) se borran a los 400 días.
- **Eventos intermedios para las campañas**: `AddToCart` (eligió un horario; en Google `add_to_cart`), `QuisoReservar` (tocó el botón de reservar; `quiso_reservar`) y `NoPudoReservar` (con el `motivo`; `no_pudo_reservar`). Salen una vez por visita y no cambian los que ya había: `InitiateCheckout` sigue saliendo cuando la reserva queda hecha y `Schedule` en la página de gracias.
- **Días extra de una asesora** (en sus días y horarios, o en Mis días y horarios): fechas puntuales en las que atiende aunque ese día de la semana no venga, solas o repetidas cada 1 a 4 semanas hasta una fecha (por ejemplo, sábados intercalados). Con horario propio o el de la casa, siempre dentro del horario de la casa.
- **Mi perfil** (botón en el menú de cada asesora, también de la que es administradora, y al tocar su nombre abajo a la izquierda): sus datos, servicios, forma de pago, cómo cobra las señas, sus números del mes y los turnos. Ahí sube o quita su foto; Administración también puede cambiarla desde la ficha de la asesora.
- **Ver como asesora** (Configuración → Asesoras de belleza → la ficha): Administración ve el panel tal como lo ve esa asesora, solo para mirar (no se puede cambiar nada), y vuelve a su usuario con "Volver a mi usuario". Queda en el Historial de cambios.
- **Páginas de gracias** (para medir conversiones): `/gracias-turno` al reservar (o al volver de pagar la seña; quien vuelve de Mercado Pago sin pagar ve su turno con el botón para pagar y no cuenta), `/gracias-comprobante` al subir el comprobante de la transferencia y `/gracias-whatsapp` al tocar un botón de WhatsApp (el chat se abre en otra pestaña; durante una reserva en curso no se cambia de página, solo sale el evento `Contact`). Disparan los eventos del Meta Pixel `Schedule` y `ComprobanteEnviado`, con `content_category` (`manicuria` o `rituales`) y `content_ids` (los servicios), para medir head spa y manicuría por separado. El código del turno no va en la dirección.
- **Comprobante de transferencia**: la clienta lo sube (foto o PDF) desde la página del turno; queda en el turno del panel.
- **Integración con Nifty** (Configuración): cada turno nuevo o que cambia se manda al embudo de Casa Samadhi en Nifty, firmado con la clave del cliente y sin datos de las clientas, con el canal de origen (Meta, Google u Otro, según los UTM, fbclid o gclid con los que llegó). En Vercel sale en el momento; en un servidor propio, cada minuto. Con reintentos.
- **Turnos en el calendario**: la página del turno y los emails traen Agregar a Google Calendar y el archivo .ics (Apple, Outlook). Desde el link del email la clienta cambia el día u horario o cancela.
- **Panel** (`/admin`, o desde el ícono de la persona en la web): menú a la izquierda en tres secciones — **Turnos** (agenda, turnos, horarios y bloqueos, servicios, gift cards, eventos), **CRM** (clientas, emails, arrepentimientos) y **Administración** (resumen, caja y facturación, asesoras de belleza, usuarios, configuración, historial).
- **Roles**: **Web master** y **Administración** ven todo; **Recepción** ve turnos, agenda, clientas, servicios, horarios, gift cards, eventos y la caja; cada **Asesora de belleza** ve sus turnos, sus clientas y sus comisiones. En Usuarios se crean todos los que hagan falta de cada rol (solo un web master crea otro web master). El web master (diana@nifty-agency.com) se crea sin contraseña: la define con "¿Olvidaste tu contraseña?", con `WEBMASTER_PASSWORD` en el `.env` o con `npm run create-admin`.
- **Avisos automáticos**: a la clienta, confirmación, recordatorio 24 h antes, cancelación, gift card comprada y recibida. Al **equipo** (casasamadhi.laplata@gmail.com, se cambia en Configuración → Avisos al equipo): "Tenés un turno nuevo", reservas por transferencia para verificar, cancelaciones y la agenda del día. A cada **asesora**, a su correo (en su ficha de Asesoras): cada turno suyo que se confirma, con su comisión, y los que se cancelan.
- **Alarma de turnos nuevos**: en el panel, botón **Activar alarma de turnos** (una vez en cada teléfono o computadora). Suena y muestra el turno cuando entra uno: a Administración, todos; a cada asesora, los suyos. Las reservas con Mercado Pago avisan al acreditarse la seña; quien carga un turno en el panel no recibe su propio aviso. Con el panel en pantalla consulta cada 20 segundos; si se permiten las notificaciones, también suena con el teléfono bloqueado (Web Push; las claves se crean solas). En iPhone hace falta agregar el panel a la pantalla de inicio y activarla desde ese ícono. Avisa mientras la sesión esté abierta (12 horas): al salir o vencer, deja de avisar hasta volver a entrar.
- Legales argentinos: Botón de arrepentimiento, leyenda AAIP y enlace a Defensa del Consumidor.

## Usuarios de prueba
| Rol | Email | Contraseña |
|---|---|---|
| Web master | webmaster@casasamadhi.demo | WebMaster.Samadhi26 |
| Administración | admin@casasamadhi.demo | CasaSamadhi.Admin26 |
| Recepción | recepcion@casasamadhi.demo | CasaSamadhi.Recep26 |
| Asesora de belleza | asesora@casasamadhi.demo | Asesora.Samadhi26 |
| Clienta | clienta@casasamadhi.demo | Clienta.Samadhi26 |

Se ingresa desde el ícono de la persona (**Mi cuenta**). Si alguien se olvida la contraseña (clienta o equipo), pide un link por email que vale 1 hora y se usa una sola vez: la clienta ve sus turnos y gift cards; el equipo entra al panel. También en `/admin`.
En la demo ya vienen cargados. En el servidor real se crean con `npm run demo-users` y **se borran antes de abrir al público** con `npm run demo-users -- --borrar`.

## Probarlo en tu compu
```bash
npm install
cp .env.example .env   # completá ADMIN_EMAIL y ADMIN_PASSWORD
npm start              # http://localhost:3001 y el panel en /admin
```
Mercado Pago se carga en la ficha de cada asesora (con `MP_SIMULADO=1` los pagos se simulan, para probar en tu compu); sin `SMTP_URL` los emails no salen pero se ven en el panel (sección Emails).

## Publicarlo
### En Vercel con Supabase (la versión real)
Vercel arma la web según haya o no base de datos (`npm run build:vercel`):
- **Con base de datos** (`POSTGRES_URL` o `DATABASE_URL`): la versión real. La web, el turnero, las páginas de gracias y el panel son archivos; `/api` y `/uploads` los atiende la función `api/index.js` (el mismo servidor). Los datos, las fotos y los comprobantes quedan en Postgres.
- **Sin base de datos**: la demo de siempre (datos de ejemplo en el navegador, pagos simulados).

Pasos:
1. En Vercel → el proyecto → **Storage** → **Connect Database** → **Supabase** (crear una nueva, región **South America (São Paulo)**, la misma que la función: `regions: gru1` en `vercel.json`) y conectarla a Production y Preview. Eso carga `POSTGRES_URL` sola, sin copiar claves.
2. En **Settings → Environment Variables** (Production):
   - `ADMIN_EMAIL` y `ADMIN_PASSWORD`: el primer usuario de administración (o `WEBMASTER_PASSWORD` para el web master).
   - `CRON_SECRET`: una frase larga al azar (protege las tareas programadas).
   - `SMTP_URL` y `MAIL_FROM`: para que salgan los emails.
   - `PUBLIC_URL`: el dominio con https (si no, se usa el dominio de producción del proyecto).
   - `SESSION_SECRET` es opcional: si falta, se crea una y queda en la base.
3. **Redeploy**. En el primer pedido se crean las tablas (`cs_state`, `cs_files`, `cs_kv`, `cs_visitas`, con RLS activado para que solo entre el servidor) con los servicios, las asesoras y la configuración inicial.
4. Mercado Pago: webhook `PUBLIC_URL/api/webhooks/mp` (evento Pagos). Nifty: Panel → Configuración → Integración con Nifty.

Cómo funciona sin un servidor siempre encendido: cada cambio se hace con un bloqueo de la base (dos reservas simultáneas nunca toman el mismo horario) y cada copia del servidor recarga si otra guardó algo. Los turnos van a Nifty **en el momento** en que cambian; las tareas (liberar reservas sin seña, recordatorios, gracias, vencimientos) corren con las visitas (como mucho una vez por minuto) y con el cron diario de `vercel.json` (en Vercel Pro se puede poner cada 5 minutos). Los comprobantes en PDF van hasta 3 MB (Vercel acepta pedidos de hasta 4,5 MB).
Copias de seguridad: Supabase las hace a diario en su plan Pro; en el gratis, conviene exportar la base de vez en cuando (Supabase → Database → Backups).
Para verificar el certificado de Supabase, cargá su certificado (Supabase → Database → SSL) en `DATABASE_CA`; sin eso la conexión va cifrada igual.
Pruebas contra Postgres: `TEST_DATABASE_URL=postgres://… npm test` (con una base vacía de prueba).

### En un servidor propio
Necesita Node 22 con disco (Railway, Render, un VPS…): sin `DATABASE_URL` guarda los turnos en `data/casa-samadhi.db` y las fotos en `data/uploads`. Completá el `.env`, configurá en Mercado Pago el webhook `PUBLIC_URL/api/webhooks/mp` (evento Pagos) y hacé copias de seguridad de la carpeta `data`. También funciona con `DATABASE_URL` (Postgres).

## Para revisar antes de abrir
- Horarios de atención (vienen de lunes a sábado de 10 a 19): Panel → Horarios y bloqueos.
- Duraciones de los servicios que no figuraban en Instagram (manicuría): Panel → Servicios.
- Seña de cada servicio (arranca en $ 10.000; 0 = sin seña): Panel → Servicios. Política de cancelación (24 h): Panel → Configuración.
- Razón social y CUIT en los términos: no se editan desde el panel; van en los textos guardados (`settings.content.terms`).
- Alias o CBU para las transferencias: Panel → Configuración → Medios de pago (sin eso, la web solo ofrece Mercado Pago).
- Cargar las asesoras con sus servicios y comisiones: Panel → Asesoras.
