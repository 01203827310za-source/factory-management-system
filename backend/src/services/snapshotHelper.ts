import { effectiveSales } from './readyStockPositions';
import { turkeyLiveValue } from '../services/turkeyValue';
import prisma from '../lib/prisma';
import { FuzzyKeyIndex } from '../utils/textMatch';
import { computeFabricPositions } from './fabricPositions';
import { holdsCollectedCash, leavesStock, outsideSlots, valueStockRow } from '../services/readyStockPositions';

export type SnapshotData = {
  total_current_assets: number;
  cash: number;
  fabric_assets: number;
  ready_stock_assets: number;
  accessories_assets: number;
  receivables: number;
  debts: number;
};

export async function computeSnapshot(seasonId: number): Promise<SnapshotData> {
  const [
    sales, expenses, debtsData, clientAccts, returns_,
    paymentLogs, fabric, readyStock, accessories,
    cuttingOrders, modelProds, cashAdjustmentRows, modelParts,
  ] = await Promise.all([
    prisma.sale.findMany({ where: { season_id: seasonId } }).then(effectiveSales),
    prisma.expenseRevenue.findMany({ where: { season_id: seasonId } }),
    prisma.debt.findMany({ where: { season_id: seasonId } }),
    prisma.clientAccount.findMany({ where: { season_id: seasonId } }),
    prisma.returnItem.findMany({ where: { season_id: seasonId } }),
    prisma.paymentLog.findMany({ where: { season_id: seasonId } }),
    prisma.fabricWarehouse.findMany({ where: { season_id: seasonId } }),
    prisma.readyStock.findMany({ where: { season_id: seasonId } }),
    prisma.accessoriesWarehouse.findMany({ where: { season_id: seasonId } }),
    prisma.cuttingOrder.findMany({ where: { season_id: seasonId } }),
    prisma.modelProduction.findMany({ where: { season_id: seasonId } }),
    prisma.cashAdjustment.findMany({ where: { season_id: seasonId } }),
    prisma.modelPart.findMany({ where: { season_id: seasonId }, include: { model: { select: { qty_from_cutting: true } } } }),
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
  const netCash  = totalIn - totalOut;

  const remainingDebts = debtsData.reduce((s, d) => s + d.remaining, 0);
  const dispatchedUncollected = sales
    .filter(s => s.order_status === 'تم الصرف')
    .reduce((s, sale) => s + Math.max(0, sale.remaining - sale.shipping_collected), 0);
  const moneyOwedToUs  =
    sales.filter(s => s.order_status === 'لم يتم الصرف').reduce((s, sale) => s + Math.max(0, sale.remaining), 0) +
    dispatchedUncollected +
    clientAccts.reduce((s, ca) => s + Math.max(0, ca.remaining), 0);

  const fabricValue = computeFabricPositions(fabric, cuttingOrders).reduce((s, p) => s + p.value, 0);

  const modelIndex = new FuzzyKeyIndex(['model', 'color']); // [model_code, color]
  const newProd: Record<string, number> = {};
  modelProds.forEach(mp => {
    const k = modelIndex.resolve([mp.model_code, mp.color || '']);
    newProd[k] = (newProd[k] || 0) + mp.qty_received;
  });
  const totalSalesQty: Record<string, number> = {};
  sales
    .filter(s => leavesStock(s))
    .forEach(s => {
      outsideSlots(s).forEach(({ code, qty, color }) => {
        if (code && qty > 0) {
          const k = modelIndex.resolve([code, color || '']);
          totalSalesQty[k] = (totalSalesQty[k] || 0) + qty;
        }
      });
    });
  const returnQty: Record<string, number> = {};
  returns_.forEach(r => {
    if (r.model_code) {
      const k = modelIndex.resolve([r.model_code, r.model_color || '']);
      returnQty[k] = (returnQty[k] || 0) + r.model_qty;
    }
  });
  let stockValue = 0;
  readyStock.forEach(rs => {
    const k        = modelIndex.resolve([rs.model_code, rs.color || '']);
    const actual   = Math.max(0, rs.opening_balance + (newProd[k] || 0) - (totalSalesQty[k] || 0) + (returnQty[k] || 0));
    // Physical (available + reserved) stock at recorded cost — reserved goods are still owned.
    stockValue     += valueStockRow(actual, rs.reserved_quantity, rs.cost_per_piece).physicalValue;
  });

  const accessoriesValue = accessories
    .reduce((s, a) => s + Math.max(0, a.qty_in - a.qty_consumed) * a.cost, 0);

  // Same definition as the dashboard (which writes the daily snapshots), so a period's start and end are
  // measured alike: cash in hand = every pound in − every pound out + cash-count reconciliations. Debts are an
  // obligation shown on their own and NOT subtracted (subtracting them here made "live" ~debts lower than
  // the stored snapshots and showed a false loss in «الربح حسب الفترة»).
  const cashAdjustments = cashAdjustmentRows.reduce((n, a) => n + a.amount, 0);
  const cash            = netCash + cashAdjustments;

  // Cut pieces not yet turned into models, and models still in production — as on the dashboard.
  const cutIndex  = new FuzzyKeyIndex(['exact', 'color']);
  const usedByKey = new Map<string, number>();
  modelParts.forEach(p => {
    const key = cutIndex.resolve([p.cut_number, p.color]);
    usedByKey.set(key, (usedByKey.get(key) || 0) + p.model.qty_from_cutting);
  });
  const cuttingInventoryValue = cuttingOrders.reduce((n, c) => {
    const used = usedByKey.get(cutIndex.resolve([c.cut_number, c.color])) || 0;
    return n + Math.max(0, c.total_pieces - used) * (c.cost_per_meter || 0);
  }, 0);
  const wipValue = modelProds
    .filter(mp => mp.status === 'قيد التشغيل')
    .reduce((n, mp) => n + mp.qty_received * ((mp as { cost_per_piece?: number }).cost_per_piece || 0), 0);

  const turkeyValue = (await turkeyLiveValue()).value; // same as the dashboard
  const totalCurrentAssets = cash + fabricValue + stockValue + accessoriesValue + cuttingInventoryValue + wipValue + moneyOwedToUs + turkeyValue;

  return {
    total_current_assets: totalCurrentAssets,
    cash,
    fabric_assets:       fabricValue,
    ready_stock_assets:  stockValue,
    accessories_assets:  accessoriesValue,
    receivables:         moneyOwedToUs,
    debts:               remainingDebts,
  };
}
