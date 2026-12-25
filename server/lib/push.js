// Notificaciones (Web Push) de la alarma de turnos nuevos.
import * as webpush from 'web-push';
import { config } from './config.js';

/** Par de claves con el que los navegadores reconocen a Casa Samadhi. */
export const newPushKeys = () => webpush.generateVAPIDKeys();

/** Manda un aviso. Devuelve el endpoint si ese teléfono ya no acepta notificaciones. */
export async function sendPush({ sub, data }, keys) {
  try {
    const subject = config.publicUrl.startsWith('https') ? config.publicUrl : 'mailto:hola@casasamadhi.com.ar';
    await webpush.sendNotification(sub, JSON.stringify(data), { vapidDetails: { subject, ...keys }, TTL: 4 * 3600, urgency: 'high', timeout: 10000 });
  } catch (e) {
    if (e.statusCode === 404 || e.statusCode === 410) return sub.endpoint;
    console.error('Alarma de turnos:', e.statusCode || '', e.message);
  }
  return null;
}
