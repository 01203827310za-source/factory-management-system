// ============================================
// Phone notifications
//   GET  /api/notifications/public-key   the key a browser subscribes with
//   POST /api/notifications/subscribe    save this browser { endpoint, keys: { p256dh, auth } }
//   POST /api/notifications/unsubscribe  { endpoint }
//   POST /api/notifications/test         send a test to this user's phones
//   GET  /api/notifications/preview      today's report, as it would be sent
// Permission (rbacService): dashboard.view for all of them.
// ============================================

import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { publicKey, sendPush } from '../services/pushService';
import { dailyMessages, DAILY_HOUR } from '../services/notificationScheduler';

const router = Router();
router.use(authenticate);

router.get('/public-key', async (_req, res) => {
  try { res.json({ key: await publicKey(), daily_hour: DAILY_HOUR }); }
  catch (err) { console.error(err); res.status(500).json({ message: 'خطأ في الإشعارات' }); }
});

router.post('/subscribe', async (req: Request, res: Response) => {
  const endpoint = String(req.body?.endpoint ?? '');
  const p256dh = String(req.body?.keys?.p256dh ?? '');
  const auth = String(req.body?.keys?.auth ?? '');
  if (!/^https:\/\//.test(endpoint) || !p256dh || !auth) return res.status(400).json({ message: 'اشتراك غير صحيح' });
  const user_id = Number(req.user?.userId ?? 0);
  const user_agent = String(req.header('user-agent') ?? '').slice(0, 300);
  await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: { endpoint, p256dh, auth, user_id, user_agent },
    update: { p256dh, auth, user_id, user_agent },
  });
  res.status(201).json({ ok: true });
});

router.post('/unsubscribe', async (req: Request, res: Response) => {
  const endpoint = String(req.body?.endpoint ?? '');
  await prisma.pushSubscription.deleteMany({ where: { endpoint } });
  res.json({ ok: true });
});

router.post('/test', async (req: Request, res: Response) => {
  const sent = await sendPush(
    { title: '✅ الإشعارات شغالة', body: `هيوصلك كل يوم الساعة ${DAILY_HOUR} الصبح تقرير الأوردرات والمخزون، وتنبيه أول ما موديل يقرب يخلص.`, url: '/#dashboard', tag: 'test' },
    { userId: Number(req.user?.userId ?? 0) },
  );
  res.json({ sent });
});

router.get('/preview', async (_req, res) => {
  try { res.json(await dailyMessages()); }
  catch (err) { console.error(err); res.status(500).json({ message: 'خطأ في التقرير' }); }
});

export default router;
