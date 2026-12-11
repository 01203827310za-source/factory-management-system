// GET /api/production-plan?window=14&cover=21 — what to cut next (read-only). Permission: model_prod.view.
import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { getSeasonId, seasonWhere } from '../services/seasonContext';
import { computeStockPositions } from '../services/readyStockPositions';
import { buildProductionPlan } from '../services/productionPlan';
import { cairoToday } from '../services/charity';

const router = Router();
router.use(authenticate);

router.get('/', async (req: Request, res: Response) => {
  try {
    const seasonId = await getSeasonId(req);
    const where = seasonWhere(seasonId);
    const [sales, readyStock, modelProds, returns_] = await Promise.all([
      prisma.sale.findMany({ where, orderBy: { id: 'asc' } }),
      prisma.readyStock.findMany({ where }),
      prisma.modelProduction.findMany({ where }),
      prisma.returnItem.findMany({ where }),
    ]);
    const ctx = computeStockPositions({ readyStock, modelProds, sales, returns_ });
    res.json(buildProductionPlan({ ctx, sales, returns_, today: cairoToday(), windowDays: req.query.window, coverDays: req.query.cover }));
  } catch (err) {
    console.error('production plan failed', err);
    res.status(500).json({ message: 'خطأ في حساب خطة الإنتاج' });
  }
});

export default router;
