// ============================================
// Catalog
//   PUBLIC (no login — the link shops open):
//     GET /api/public/catalog                      designs shown, printable plain pieces with colours in stock, ready models, WhatsApp
//     GET /api/public/catalog/designs/:code.jpg    a design's image
//   STAFF (sales.view / .create / .edit):
//     GET  /api/designs              every design with its orders, settings
//     POST /api/designs              { image: base64 JPEG, title? } → new code T-…
//     PUT  /api/designs/:id          { title?, active? }
//     PUT  /api/designs/settings     { whatsapp?, prices? }
// The public answer holds no money figures but prices, and no stock counts — only which colours exist.
// ============================================

import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { logAudit } from '../services/auditHelper';
import { cairoToday } from '../services/charity';
import { computeStockPositions } from '../services/readyStockPositions';
import { normalizePhone } from '../services/customers';
import { catalogModels, designStats, designViews, mergeSettings, nextDesignCode, type CatalogSettings } from '../services/catalog';

const SETTINGS_KEY = 'catalog_settings';

async function loadSettings(): Promise<CatalogSettings> {
  const row = await prisma.appSetting.findUnique({ where: { key: SETTINGS_KEY } });
  try { return mergeSettings(row ? JSON.parse(row.value) : {}); } catch { return mergeSettings({}); }
}

async function activeSeasonId() {
  const s = await prisma.season.findFirst({ where: { is_active: true } });
  return s?.id ?? null;
}

async function stockColors(seasonId: number) {
  const where = { season_id: seasonId };
  const [sales, readyStock, modelProds, returns_] = await Promise.all([
    prisma.sale.findMany({ where, orderBy: { id: 'asc' } }),
    prisma.readyStock.findMany({ where }),
    prisma.modelProduction.findMany({ where }),
    prisma.returnItem.findMany({ where }),
  ]);
  const ctx = computeStockPositions({ readyStock, modelProds, sales, returns_ });
  const byKey = new Map<string, { code: string; name: string; color: string; available: number }>();
  for (const p of ctx.positions) {
    const k = p.key;
    const r = byKey.get(k) ?? { code: p.row.model_code.trim(), name: p.row.product_name || p.row.model_code, color: (p.row.color || '').trim(), available: 0 };
    r.available += Math.max(0, p.available);
    byKey.set(k, r);
  }
  return { stock: [...byKey.values()], sales };
}

async function views(sales: { designs: string; order_status: string; created_at: Date }[], settings: CatalogSettings) {
  const designs = await prisma.design.findMany({ select: { id: true, code: true, title: true, model_code: true, active: true, created_at: true } });
  return designViews(designs, designStats(sales, cairoToday(), settings.hide_after_days), cairoToday(), settings.hide_after_days);
}

// ---------- public ----------
export const publicCatalogRouter = Router();

publicCatalogRouter.get('/', async (_req, res) => {
  try {
    const seasonId = await activeSeasonId();
    const settings = await loadSettings();
    if (!seasonId) return res.json({ designs: [], printable: [], ready: [], whatsapp: settings.whatsapp });
    const { stock, sales } = await stockColors(seasonId);
    const printable = catalogModels(settings.printable, stock, settings.prices);
    // A photo shows one piece (hoodie, round…): it is offered on that piece, and only while that piece has colours in stock.
    const shown = (await views(sales, settings)).filter(v => v.shown && printable.some(m => m.code === v.model_code));
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({
      whatsapp: settings.whatsapp,
      designs: shown.map(d => ({ code: d.code, title: d.title, model_code: d.model_code, popular: d.popular, is_new: d.age_days < 3, image: `/api/public/catalog/designs/${encodeURIComponent(d.code)}.jpg` })),
      printable,
      ready: catalogModels(settings.ready, stock, settings.prices),
    });
  } catch (err) {
    console.error('public catalog failed', err);
    res.status(500).json({ message: 'الكتالوج مش متاح دلوقتي' });
  }
});

publicCatalogRouter.get('/designs/:file', async (req, res) => {
  const code = String(req.params.file).replace(/\.jpe?g$/i, '');
  const d = await prisma.design.findUnique({ where: { code } });
  if (!d) return res.status(404).end();
  res.setHeader('Content-Type', d.mime || 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.end(Buffer.from(d.image));
});

// ---------- staff ----------
export const designsRouter = Router();
designsRouter.use(authenticate);

designsRouter.get('/', async (_req, res) => {
  try {
    const settings = await loadSettings();
    const seasonId = await activeSeasonId();
    const sales = seasonId ? await prisma.sale.findMany({ where: { season_id: seasonId }, select: { designs: true, order_status: true, created_at: true } }) : [];
    res.json({ settings, designs: await views(sales, settings) });
  } catch (err) {
    console.error('designs list failed', err);
    res.status(500).json({ message: 'خطأ في تحميل التصميمات' });
  }
});

designsRouter.post('/', async (req: Request, res: Response) => {
  const raw = String(req.body?.image ?? '').replace(/^data:image\/\w+;base64,/, '');
  const buf = Buffer.from(raw, 'base64');
  if (buf.length < 1000) return res.status(400).json({ message: 'الصورة مش واضحة' });
  if (buf.length > 1_500_000) return res.status(400).json({ message: 'الصورة كبيرة — صغّرها' });
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
  const isPng = buf[0] === 0x89 && buf[1] === 0x50;
  const isWebp = buf.slice(8, 12).toString() === 'WEBP';
  if (!isJpeg && !isPng && !isWebp) return res.status(400).json({ message: 'الصورة لازم تكون JPG أو PNG' });
  const model_code = String(req.body?.model_code ?? '').trim();
  const settings = await loadSettings();
  if (!settings.printable.includes(model_code)) return res.status(400).json({ message: 'اختار القطعة اللي في الصورة (هودي / راوند / جاكيت)' });
  try {
    const codes = (await prisma.design.findMany({ select: { code: true } })).map(d => d.code);
    const code = nextDesignCode(codes);
    const d = await prisma.design.create({
      data: { code, title: String(req.body?.title ?? '').slice(0, 120), model_code, image: buf, mime: isPng ? 'image/png' : isWebp ? 'image/webp' : 'image/jpeg', created_by: req.user?.username ?? '' },
      select: { id: true, code: true, title: true, model_code: true },
    });
    logAudit({ user: req.user, module: 'Catalog', action: 'CREATE', record_id: d.id, after_data: d, description: `تصميم جديد ${d.code}` });
    res.status(201).json(d);
  } catch (err) {
    console.error('design upload failed', err);
    res.status(500).json({ message: 'خطأ في رفع التصميم' });
  }
});

designsRouter.put('/settings', async (req: Request, res: Response) => {
  const cur = await loadSettings();
  const next = { ...cur };
  if (req.body?.whatsapp !== undefined) {
    const p = normalizePhone(String(req.body.whatsapp));
    if (!p) return res.status(400).json({ message: 'رقم الواتساب غير صحيح' });
    next.whatsapp = p;
  }
  if (req.body?.prices && typeof req.body.prices === 'object') {
    for (const [k, v] of Object.entries(req.body.prices as Record<string, unknown>)) {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) return res.status(400).json({ message: `سعر غير صحيح: ${k}` });
      next.prices[k] = n;
    }
  }
  await prisma.appSetting.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, value: JSON.stringify(next) }, update: { value: JSON.stringify(next) } });
  logAudit({ user: req.user, module: 'Catalog', action: 'UPDATE', record_id: SETTINGS_KEY, before_data: cur, after_data: next, description: 'إعدادات الكتالوج' });
  res.json(next);
});

designsRouter.put('/:id', async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const data: { title?: string; active?: boolean; model_code?: string } = {};
  if (typeof req.body?.title === 'string') data.title = req.body.title.slice(0, 120);
  if (typeof req.body?.model_code === 'string') {
    if (!(await loadSettings()).printable.includes(req.body.model_code)) return res.status(400).json({ message: 'قطعة غير صحيحة' });
    data.model_code = req.body.model_code;
  }
  if (typeof req.body?.active === 'boolean') data.active = req.body.active;
  try {
    const d = await prisma.design.update({ where: { id }, data, select: { id: true, code: true, title: true, model_code: true, active: true } });
    logAudit({ user: req.user, module: 'Catalog', action: 'UPDATE', record_id: id, after_data: d, description: `تصميم ${d.code}${data.active === false ? ' اتشال من الكتالوج' : data.active ? ' رجع للكتالوج' : ''}` });
    res.json(d);
  } catch {
    res.status(404).json({ message: 'التصميم مش موجود' });
  }
});
