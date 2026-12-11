// ============================================
// Runs inside the API process: every 15 minutes it checks
//   • the daily report (orders in preparation + stock advice) — once a day from DAILY_HOUR Cairo time
//   • low stock — an item that just became low is announced at once, then not again for a day
// Nothing is computed when nobody has turned notifications on.
// ============================================

import prisma from '../lib/prisma';
import { cairoToday } from './charity';
import { computeStockPositions } from './readyStockPositions';
import { lowStock, lowStockAlert, preparingMessage, preparingOrders, stockAdviceMessage, stockLines } from './stockAlerts';
import { sendPush } from './pushService';
import { buildProductionPlan, planSummary } from './productionPlan';
import { lateWaybills, lateWaybillsMessage } from './lateWaybills';

export const DAILY_HOUR = Number(process.env.NOTIFY_DAILY_HOUR ?? 10); // 10 AM Cairo
const TICK_MS = 15 * 60_000;
const LOW_REPEAT_MS = 24 * 3600_000;

const cairoHour = (now = new Date()) => new Date(now.getTime() + 2 * 3600_000).getUTCHours();

export async function snapshot() {
  const season = await prisma.season.findFirst({ where: { is_active: true } });
  if (!season) return null;
  const where = { season_id: season.id };
  const [sales, readyStock, modelProds, returns_, moves] = await Promise.all([
    prisma.sale.findMany({ where, orderBy: { id: 'asc' } }),
    prisma.readyStock.findMany({ where }),
    prisma.modelProduction.findMany({ where }),
    prisma.returnItem.findMany({ where }),
    prisma.inventoryMovement.findMany({ where: { ...where, movement_type: 'SHIP' }, select: { sale_id: true, movement_type: true, created_at: true } }),
  ]);
  const ctx = computeStockPositions({ readyStock, modelProds, sales, returns_ });
  const today = cairoToday();
  const plan = buildProductionPlan({ ctx, sales, returns_, today });
  return { today, lines: stockLines(ctx, sales, today), orders: preparingOrders(ctx, sales, today), plan, late: lateWaybills(sales, moves, today) };
}

export async function dailyMessages() {
  const s = await snapshot();
  if (!s) return [];
  return [preparingMessage(s.orders), stockAdviceMessage(s.lines, planSummary(s.plan)), lateWaybillsMessage(s.late)].filter((m): m is NonNullable<typeof m> => !!m);
}

async function runDaily(today: string) {
  const done = await prisma.notificationLog.findFirst({ where: { kind: 'daily', key: today } });
  if (done) return;
  // Log first so a crash mid-send never sends the report twice.
  const log = await prisma.notificationLog.create({ data: { kind: 'daily', key: today } });
  let sent = 0;
  for (const m of await dailyMessages()) sent += await sendPush(m);
  await prisma.notificationLog.update({ where: { id: log.id }, data: { sent_to: sent } });
}

async function runLowStock() {
  const s = await snapshot();
  if (!s) return;
  const low = lowStock(s.lines);
  if (!low.length) return;
  const since = new Date(Date.now() - LOW_REPEAT_MS);
  const recent = await prisma.notificationLog.findMany({
    where: { kind: 'low_stock', key: { in: low.map(l => l.key) }, sent_at: { gte: since } },
    select: { key: true },
  });
  const already = new Set(recent.map(r => r.key));
  const fresh = low.filter(l => !already.has(l.key));
  const msg = lowStockAlert(fresh);
  if (!msg) return;
  await prisma.notificationLog.createMany({ data: fresh.map(l => ({ kind: 'low_stock', key: l.key })) });
  await sendPush(msg);
}

export async function tick(now = new Date()) {
  const subs = await prisma.pushSubscription.count();
  if (!subs) return;
  if (cairoHour(now) >= DAILY_HOUR) await runDaily(cairoToday(now));
  await runLowStock();
}

let started = false;
export function startNotificationScheduler() {
  if (started || process.env.NODE_ENV === 'test') return;
  started = true;
  const run = () => tick().catch(err => console.error('notification tick failed', err));
  setTimeout(run, 60_000);
  setInterval(run, TICK_MS);
}
