// GET /api/production-plan?window=14&cover=21 — what to cut next, and the fabric it takes (read-only).
// Permission: model_prod.view.
import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { getSeasonId, seasonWhere } from '../services/seasonContext';
import { computeStockPositions } from '../services/readyStockPositions';
import { computeFabricPositions } from '../services/fabricPositions';
import { buildProductionPlan } from '../services/productionPlan';
import { fabricNeeds } from '../services/modelCosts';
import { loadModelCosts } from './modelCosts';
import { cairoToday } from '../services/charity';

const router = Router();
router.use(authenticate);

router.get('/', async (req: Request, res: Response) => {
  try {
    const seasonId = await getSeasonId(req);
    const where = seasonWhere(seasonId);
    const [sales, readyStock, modelProds, returns_, fabric, cuts, costs] = await Promise.all([
      prisma.sale.findMany({ where, orderBy: { id: 'asc' } }),
      prisma.readyStock.findMany({ where }),
      prisma.modelProduction.findMany({ where }),
      prisma.returnItem.findMany({ where }),
      prisma.fabricWarehouse.findMany({ where }),
      prisma.cuttingOrder.findMany({ where }),
      loadModelCosts(seasonId),
    ]);
    const ctx = computeStockPositions({ readyStock, modelProds, sales, returns_ });
    const plan = buildProductionPlan({ ctx, sales, returns_, today: cairoToday(), windowDays: req.query.window, coverDays: req.query.cover });

    // kg per piece: the owner's saved model cost first, else the suggestion (past cuts, or the base model it is made like).
    const kgByCode = new Map(costs.map(c => [c.code.trim(), (c.saved?.kg_per_piece || c.suggested.kg_per_piece) || 0]));
    const kgOf = (code: string) => kgByCode.get(code.trim()) ?? 0;
    const models = plan.models.map(m => ({
      ...m,
      kg_per_piece: kgOf(m.code),
      fabric_kg: Math.round(m.to_cut * kgOf(m.code) * 10) / 10,
      lines: m.lines.map(l => ({ ...l, fabric_kg: Math.round(l.to_cut * kgOf(l.code) * 10) / 10 })),
    }));
    const fabricAvailable = computeFabricPositions(fabric, cuts).map(p => ({ color: p.row.color, available: p.available }));
    const fabricList = fabricNeeds(
      plan.models.flatMap(m => m.lines.map(l => ({ code: l.code, color: l.color, pieces: l.to_cut }))),
      kgOf, fabricAvailable,
    );
    res.json({ ...plan, models, fabric: fabricList, models_without_kg: models.filter(m => m.to_cut > 0 && !m.kg_per_piece).map(m => m.name) });
  } catch (err) {
    console.error('production plan failed', err);
    res.status(500).json({ message: 'خطأ في حساب خطة الإنتاج' });
  }
});

export default router;
