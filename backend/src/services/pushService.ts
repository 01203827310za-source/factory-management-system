// ============================================
// Web Push: the server's own keys (made once, kept in app_settings) and sending to every subscribed phone.
// A subscription the browser has dropped (404/410) is deleted.
// ============================================

import webpush from 'web-push';
import prisma from '../lib/prisma';
import type { PushMessage } from './stockAlerts';

let configured: { publicKey: string } | null = null;

export async function vapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const envPub = process.env.VAPID_PUBLIC_KEY, envPriv = process.env.VAPID_PRIVATE_KEY;
  if (envPub && envPriv) return { publicKey: envPub, privateKey: envPriv };
  const rows = await prisma.appSetting.findMany({ where: { key: { in: ['vapid_public', 'vapid_private'] } } });
  const pub = rows.find(r => r.key === 'vapid_public')?.value;
  const priv = rows.find(r => r.key === 'vapid_private')?.value;
  if (pub && priv) return { publicKey: pub, privateKey: priv };
  const keys = webpush.generateVAPIDKeys();
  // createMany+skipDuplicates: if two instances race, the first pair wins and both re-read it.
  await prisma.appSetting.createMany({
    data: [{ key: 'vapid_public', value: keys.publicKey }, { key: 'vapid_private', value: keys.privateKey }],
    skipDuplicates: true,
  });
  const again = await prisma.appSetting.findMany({ where: { key: { in: ['vapid_public', 'vapid_private'] } } });
  return { publicKey: again.find(r => r.key === 'vapid_public')!.value, privateKey: again.find(r => r.key === 'vapid_private')!.value };
}

async function ensureConfigured() {
  if (configured) return configured;
  const k = await vapidKeys();
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:factory@example.com', k.publicKey, k.privateKey);
  configured = { publicKey: k.publicKey };
  return configured;
}

export async function publicKey(): Promise<string> {
  return (await ensureConfigured()).publicKey;
}

/** Sends to every subscription (or one user's). Returns how many phones got it. */
export async function sendPush(msg: PushMessage, opts: { userId?: number } = {}): Promise<number> {
  await ensureConfigured();
  const subs = await prisma.pushSubscription.findMany({ where: opts.userId ? { user_id: opts.userId } : {} });
  let sent = 0;
  const payload = JSON.stringify(msg);
  await Promise.all(subs.map(async s => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 12 * 3600 });
      sent++;
    } catch (err: unknown) {
      const code = (err as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
      else console.error('push failed', code ?? err);
    }
  }));
  return sent;
}
