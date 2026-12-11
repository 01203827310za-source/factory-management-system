// ============================================
// تكلفة الموديلات
//   GET /api/model-costs              every model of the season: saved parts, suggestions from history, total, cost on the cards
//   PUT /api/model-costs/:code        save the parts; { apply_to_stock: true } also sets cost_per_piece on all its stock cards
// Permissions (rbacService): model_prod.view / model_prod.edit.
// Changing a card's cost affects pieces shipped from now on; what already shipped keeps the cost it left with.
// ============================================

import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { logAudit } from '../services/auditHelper';
import { getSeasonId, seasonWhere } from '../services/seasonContext';
import { buildModelCosts, overheadPerPiece, partsTotal, validateCostParts } from '../services/modelCosts';
import { saleSlots } from '../services/readyStockPositions';
import { cairoToday } from '../services/charity';

const router = Router();
router.use(authenticate);

export async function loadModelCosts(seasonId: number) {
  const where = seasonWhere(seasonId);
  const [cards, cuts, prods, purchases, expenses, saved] = await Promise.all([
    prisma.readyStock.findMany({ where, select: { model_code: true, product_name: true, cost_per_piece: true } }),
    prisma.cuttingOrder.findMany({ where, select: { cut_number: true, kg_consumed: true, total_pieces: true, color: true, material_type: true } }),
    prisma.modelProduction.findMany({ where, select: { cut_number: true, model_code: true, qty_received: true } }),
    prisma.fabricPurchase.findMany({ where, select: { quantity_kg: true, price_per_kg: true } }),
    prisma.expenseRevenue.findMany({ where: { ...where, amount_out: { gt: 0 } }, select: { statement: true, amount_out: true } }),
    prisma.modelCost.findMany({ where }),
  ]);
  return buildModelCosts({ cards, cuts, prods, purchases, expenses, saved });
}

router.get('/', async (req: Request, res: Response) => {
  try { res.json(await loadModelCosts(await getSeasonId(req))); }
  catch (err) { console.error('model costs failed', err); res.status(500).json({ message: 'خطأ في تحميل التكاليف' }); }
});

router.get('/overhead', async (req: Request, res: Response) => {
  try {
    const where = seasonWhere(await getSeasonId(req));
    const [expenses, sales, returns_] = await Promise.all([
      prisma.expenseRevenue.findMany({ where, select: { date: true, operation_type: true, statement: true, amount_out: true } }),
      prisma.sale.findMany({ where }),
      prisma.returnItem.findMany({ where, select: { date: true, model_qty: true } }),
    ]);
    res.json(overheadPerPiece({ expenses, sales, returns_, today: cairoToday(), slotsOf: saleSlots }));
  } catch (err) { console.error('overhead failed', err); res.status(500).json({ message: 'خطأ في حساب المصاريف' }); }
});

router.put('/:code', async (req: Request, res: Response) => {
  const code = String(req.params.code).trim();
  const v = validateCostParts(req.body ?? {});
  if (!v.ok) return res.status(400).json({ message: v.message });
  try {
    const seasonId = await getSeasonId(req);
    const cards = await prisma.readyStock.findMany({ where: { season_id: seasonId, model_code: code } });
    if (!cards.length) return res.status(404).json({ message: 'الموديل مش موجود في المخزون' });
    const user = req.user?.username ?? '';
    const before = await prisma.modelCost.findUnique({ where: { season_id_model_code: { season_id: seasonId, model_code: code } } });
    const total = partsTotal(v.value);
    const applied = req.body?.apply_to_stock === true;
    const row = await prisma.$transaction(async tx => {
      const saved = await tx.modelCost.upsert({
        where: { season_id_model_code: { season_id: seasonId, model_code: code } },
        create: { season_id: seasonId, model_code: code, ...v.value, updated_by: user },
        update: { ...v.value, updated_by: user },
      });
      if (applied) await tx.readyStock.updateMany({ where: { season_id: seasonId, model_code: code }, data: { cost_per_piece: total } });
      return saved;
    });
    logAudit({ user: req.user, module: 'ModelCosts', action: before ? 'UPDATE' : 'CREATE', record_id: row.id,
      before_data: before ?? undefined, after_data: { ...row, total, applied_to_stock: applied, cards: cards.length },
      description: `تكلفة الموديل ${code}: ${total}${applied ? ` — اتطبقت على ${cards.length} كارت مخزون (كانت ${[...new Set(cards.map(c => c.cost_per_piece))].join('/')})` : ''}` });
    res.json({ ...row, total, applied_to_stock: applied });
  } catch (err) {
    console.error('model cost save failed', err);
    res.status(500).json({ message: 'خطأ في حفظ التكلفة' });
  }
});

export default router;
