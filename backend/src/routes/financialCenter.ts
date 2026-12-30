import { effectiveSales } from '../services/readyStockPositions';
import { turkeyLiveValue } from '../services/turkeyValue';
import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { holdsCollectedCash, leavesStock, outsideSlots } from '../services/readyStockPositions';
import { authenticate } from '../middleware/auth';
import { FuzzyKeyIndex } from '../utils/textMatch';
import { computeFabricPositions } from '../services/fabricPositions';
import { getSeasonId, seasonWhere } from '../services/seasonContext';

const router = Router();
router.use(authenticate);

router.get('/', async (req: Request, res: Response) => {
  try {
    const seasonId = await getSeasonId(req);
    const [sales, expenses, debts, clientAccts, returns_, paymentLogs, fabric, readyStock, accessories, fixedAssets] = await Promise.all([
      prisma.sale.findMany({ where: seasonWhere(seasonId) }).then(effectiveSales),
      prisma.expenseRevenue.findMany({ where: seasonWhere(seasonId) }),
      prisma.debt.findMany({ where: seasonWhere(seasonId) }),
      prisma.clientAccount.findMany({ where: seasonWhere(seasonId) }),
      prisma.returnItem.findMany({ where: seasonWhere(seasonId) }),
      prisma.paymentLog.findMany({ where: seasonWhere(seasonId) }),
      prisma.fabricWarehouse.findMany({ where: seasonWhere(seasonId) }),
      prisma.readyStock.findMany({ where: seasonWhere(seasonId) }),
      prisma.accessoriesWarehouse.findMany({ where: seasonWhere(seasonId) }),
      prisma.fixedAsset.findMany(),
    ]);

    const depositIn   = sales.reduce((s, sale) => s + sale.deposit_paid, 0);
    // Cash in from dispatched orders = only what the shipping company actually paid,
    // never the full remaining invoice balance (see confirm-payout in sales.ts).
    const remainingIn = sales
      .filter(s => holdsCollectedCash(s.order_status))
      .reduce((s, sale) => s + sale.shipping_collected, 0);
    const clientPayIn = paymentLogs
      .filter(p => p.type === 'client_payment')
      .reduce((s, p) => s + p.amount, 0);
    const debtOut     = paymentLogs
      .filter(p => p.type === 'debt_payment')
      .reduce((s, p) => s + p.amount, 0);
    const refundOut   = returns_.reduce((s, r) => s + r.refund_amount, 0);

    const totalIn  = expenses.reduce((s, e) => s + e.amount_in, 0) + depositIn + remainingIn + clientPayIn;
    const totalOut = expenses.reduce((s, e) => s + e.amount_out, 0) + debtOut + refundOut;

    const remainingDebts = debts.reduce((s, d) => s + d.remaining, 0);
    const dispatchedUncollected = sales
      .filter(s => s.order_status === 'تم الصرف')
      .reduce((s, sale) => s + Math.max(0, sale.remaining - sale.shipping_collected), 0);
    const moneyOwedToUs  =
      sales.filter(s => s.order_status === 'لم يتم الصرف').reduce((s, sale) => s + Math.max(0, sale.remaining), 0) +
      dispatchedUncollected +
      clientAccts.reduce((s, ca) => s + Math.max(0, ca.remaining), 0);

    // Money actually in hand, including cash-count reconciliations (same rule as the Dashboard).
    const cashAdjustments = (await prisma.cashAdjustment.findMany({ where: seasonWhere(seasonId) })).reduce((n, x) => n + x.amount, 0);
    const cashAvailable = totalIn - totalOut + cashAdjustments;

    const cuttingOrders = await prisma.cuttingOrder.findMany({ where: seasonWhere(seasonId) });
    let fabricValue = 0;
    computeFabricPositions(fabric, cuttingOrders).forEach(({ row: f, available }) => {
      fabricValue += Math.max(0, available) * f.cost_per_kg;
    });

    const modelProds = await prisma.modelProduction.findMany({ where: seasonWhere(seasonId) });
    const modelIndex = new FuzzyKeyIndex(['model', 'color']); // [model_code, color]
    const newProd: Record<string, number> = {};
    modelProds.forEach(mp => {
      const key = modelIndex.resolve([mp.model_code, mp.color || '']);
      newProd[key] = (newProd[key] || 0) + mp.qty_received;
    });
    const totalSalesQty: Record<string, number> = {};
    // Only pieces that are really outside the sellable stock count as shipped (same rule as the Dashboard):
    // reservations, never-shipped cancellations and cancelled-and-returned goods do NOT reduce stock.
    sales.filter(s => leavesStock(s)).forEach(s => {
      outsideSlots(s).forEach(({ code, qty, color }) => {
        const key = modelIndex.resolve([code, color || '']);
        totalSalesQty[key] = (totalSalesQty[key] || 0) + qty;
      });
    });
    const returnQty: Record<string, number> = {};
    returns_.forEach(r => {
      if (r.model_code) {
        const key = modelIndex.resolve([r.model_code, r.model_color || '']);
        returnQty[key] = (returnQty[key] || 0) + r.model_qty;
      }
    });

    let stockValue = 0;
    readyStock.forEach(rs => {
      const key = modelIndex.resolve([rs.model_code, rs.color || '']);
      const actual = Math.max(0, rs.opening_balance + (newProd[key] || 0) - (totalSalesQty[key] || 0) + (returnQty[key] || 0));
      stockValue += actual * rs.cost_per_piece;
    });

    const accessoriesValue = accessories.reduce((s, a) => s + Math.max(0, a.qty_in - a.qty_consumed) * a.cost, 0);
    const turkeyValue = (await turkeyLiveValue()).value; // live turkeys bought with factory cash
    const totalCurrentAssets = fabricValue + stockValue + accessoriesValue + moneyOwedToUs + cashAvailable + turkeyValue;

    const totalFixedAssets = fixedAssets.reduce((s, a) => s + a.purchase_price, 0);
    const totalAssets      = totalCurrentAssets + totalFixedAssets;
    const netPosition      = totalAssets - remainingDebts;

    return res.json({
      fabric_value:         fabricValue,
      stock_value:          stockValue,
      accessories_value:    accessoriesValue,
      turkey_value:         turkeyValue,
      money_owed_to_us:     moneyOwedToUs,
      cash_available:       cashAvailable,
      total_current_assets: totalCurrentAssets,
      total_fixed_assets:   totalFixedAssets,
      total_assets:         totalAssets,
      total_debts:          remainingDebts,
      net_position:         netPosition,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'خطأ في حساب المركز المالي' });
  }
});

export default router;
