// GET /api/late-waybills — orders shipped with the courier whose money is late (sales.view).
import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { getSeasonId, seasonWhere } from '../services/seasonContext';
import { cairoToday } from '../services/charity';
import { LATE_AFTER_DAYS, lateWaybills } from '../services/lateWaybills';

const router = Router();
router.use(authenticate);

router.get('/', async (req: Request, res: Response) => {
  try {
    const where = seasonWhere(await getSeasonId(req));
    const [sales, moves] = await Promise.all([
      prisma.sale.findMany({ where: { ...where, order_status: 'لم يتم الصرف' } }),
      prisma.inventoryMovement.findMany({ where: { ...where, movement_type: 'SHIP' }, select: { sale_id: true, movement_type: true, created_at: true } }),
    ]);
    res.json({ after_days: LATE_AFTER_DAYS, items: lateWaybills(sales, moves, cairoToday()) });
  } catch (err) {
    console.error('late waybills failed', err);
    res.status(500).json({ message: 'خطأ في تحميل البوالص' });
  }
});

export default router;
