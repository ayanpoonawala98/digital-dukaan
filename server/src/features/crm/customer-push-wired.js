import { sendPush } from '../../shared/safe-push.js';
import webpush from 'web-push';
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:noreply@digitalshop.website', process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
}
export const pushConfigured = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
export const sendWebPush = (sub, payload) => sendPush(sub, payload, { TTL: 60 * 60 * 24 });
