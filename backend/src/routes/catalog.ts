// ============================================
// Catalog
//   PUBLIC (no login — the link shops open):
//     GET /api/public/catalog                      designs shown, printable plain pieces with colours in stock, ready models, WhatsApp
//     GET /api/public/catalog/designs/:code.jpg    a design's image
//   STAFF (sales.view / .create / .edit):
//     GET  /api/designs              every design with its orders, settings
//     POST /api/designs              { image: base64 JPEG, model_code, color, title? } → new code T-…
//     PUT  /api/designs/:id          { title?, active?, model_code?, color? }
//     PUT  /api/designs/settings     { whatsapp?, prices?, plain_prices? }
// The public answer holds no money figures but prices, and no stock counts — only which colours exist.
// ============================================

import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { logAudit } from '../services/auditHelper';
import { cairoToday } from '../services/charity';
import { computeStockPositions } from '../services/readyStockPositions';
import { normalizePhone } from '../services/customers';
import { catalogModels, designOffer, designStock, designStats, designViews, mergeSettings, nextDesignCode, nextPlainCode, stockFlips, withPlainPhotos, type CatalogSettings, type CatalogModel } from '../services/catalog';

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

async function views(sales: { designs: string; order_status: string; created_at: Date }[], settings: CatalogSettings, inStock: CatalogModel[]) {
  let designs = await prisma.design.findMany({ where: { plain: false }, select: { id: true, code: true, title: true, model_code: true, color: true, active: true, created_at: true, listed_at: true, out_of_stock: true, grp: true, price: true } });
  // A colour that ran out and came back: the photo shows again on its own, listed afresh.
  const flips = stockFlips(designs, inStock);
  if (flips.length) {
    const now = new Date();
    await Promise.all(flips.map(f => prisma.design.update({ where: { id: f.id }, data: f.relist ? { out_of_stock: false, listed_at: now } : { out_of_stock: true } })));
    const byId = new Map(flips.map(f => [f.id, f]));
    designs = designs.map(d => { const f = byId.get(d.id); return f ? { ...d, out_of_stock: f.out_of_stock, listed_at: f.relist ? now : d.listed_at } : d; });
  }
  return designViews(designs, designStats(sales, cairoToday(), settings.hide_after_days), cairoToday(), settings.hide_after_days);
}

const imageUrl = (code: string, v = 1) => `/api/public/catalog/designs/${encodeURIComponent(code)}.jpg${v > 1 ? `?v=${v}` : ''}`;
const plainPhotos = () => prisma.design.findMany({ where: { plain: true, active: true }, select: { id: true, code: true, model_code: true, color: true, created_at: true, image_v: true } });

// ---------- public ----------
export const publicCatalogRouter = Router();

publicCatalogRouter.get('/', async (_req, res) => {
  try {
    const seasonId = await activeSeasonId();
    const settings = await loadSettings();
    if (!seasonId) return res.json({ designs: [], printable: [], ready: [], plain: [], whatsapp: settings.whatsapp });
    const { stock, sales } = await stockColors(seasonId);
    const named = (ms: CatalogModel[]) => ms.map(m => ({ ...m, name: settings.names[m.code] ?? m.name }));
    const dStock = designStock(stock, settings.on_order);   // tracksuits are made to order: their photos never read «خلص»
    const printable = named(catalogModels(settings.printable, dStock, settings.prices));
    const printableAll = named(catalogModels(settings.printable, dStock, settings.prices, true));   // + colours that ran out («خلص»)
    // A photo shows one piece in one colour: it is sold as it is, and only while that piece has that colour in stock.
    const photos = await plainPhotos();
    const versions = new Map((await prisma.design.findMany({ where: { image_v: { gt: 1 } }, select: { code: true, image_v: true } })).map(d => [d.code, d.image_v]));
    const shown = (await views(sales, settings, printable)).filter(v => v.shown)
      .map(v => ({ v, offer: designOffer(v, printableAll) })).filter(x => x.offer);
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({
      whatsapp: settings.whatsapp,
      designs: shown.map(({ v: d, offer }) => ({ code: d.code, title: d.title, model_code: d.model_code, color: offer!.color, low: offer!.low, pieces: offer!.pieces, sold_out: offer!.sold_out || undefined, popular: d.popular, is_new: d.age_days < 3, image: imageUrl(d.code, versions.get(d.code)), group: (d as { grp?: string }).grp || d.code, price: (d as { price?: number | null }).price ?? undefined })),
      printable,
      ready: catalogModels(settings.ready, stock, settings.prices),
      plain: withPlainPhotos(catalogModels(settings.plain, stock, settings.plain_prices, true), photos, c => imageUrl(c, versions.get(c)))
        .map(m => ({ ...m, name: `${m.name} سادة` })),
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
    const { stock, sales } = seasonId ? await stockColors(seasonId) : { stock: [], sales: [] };
    // every colour the piece has a stock card for (to pick the photo's colour), and what is in stock now
    const pieces = settings.printable.map(code => {
      const rows = stock.filter(s => s.code === code);
      return { code, name: rows[0]?.name ?? code, colors: rows.map(r => ({ color: r.color, available: r.available })) };
    });
    const inStock = catalogModels(settings.printable, designStock(stock, settings.on_order), settings.prices);
    const designs = (await views(sales, settings, inStock)).map(d => ({ ...d, in_stock: !!designOffer(d, inStock) }));
    const plain_pieces = settings.plain.map(code => {
      const rows = stock.filter(s => s.code === code);
      return { code, name: rows[0]?.name ?? code, colors: rows.map(r => ({ color: r.color, available: r.available })) };
    });
    res.json({ settings, pieces, plain_pieces, designs, plain_photos: await plainPhotos() });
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
  const mime = isPng ? 'image/png' : isWebp ? 'image/webp' : 'image/jpeg';
  // A better photo for an existing design: same code (orders keep pointing at it), new picture.
  const replace = String(req.body?.replace_code ?? '').trim();
  if (replace) {
    const old = await prisma.design.findUnique({ where: { code: replace }, select: { id: true, image_v: true } });
    if (!old) return res.status(404).json({ message: `مفيش صورة بالرقم ${replace}` });
    const d = await prisma.design.update({ where: { id: old.id }, data: { image: buf, mime, image_v: old.image_v + 1 }, select: { id: true, code: true, model_code: true, color: true, plain: true, image_v: true } });
    logAudit({ user: req.user, module: 'Catalog', action: 'UPDATE', record_id: d.id, after_data: d, description: `صورة جديدة بدل القديمة ${d.code}` });
    return res.status(200).json(d);
  }
  const model_code = String(req.body?.model_code ?? '').trim();
  const settings = await loadSettings();
  const plain = req.body?.plain === true;
  if (plain ? !settings.plain.includes(model_code) : !settings.printable.includes(model_code)) return res.status(400).json({ message: 'اختار القطعة اللي في الصورة' });
  const color = String(req.body?.color ?? '').trim().slice(0, 40);
  if (!color) return res.status(400).json({ message: 'اختار لون القطعة اللي في الصورة' });
  // Same design, another colour: join the group of an existing photo (its code, e.g. T-104).
  let grp = '';
  const joinCode = String(req.body?.group ?? '').trim();
  if (joinCode && !plain) {
    const g = await prisma.design.findUnique({ where: { code: joinCode }, select: { code: true, grp: true, model_code: true } });
    if (!g) return res.status(404).json({ message: `مفيش تصميم بالرقم ${joinCode}` });
    if (g.model_code !== model_code) return res.status(400).json({ message: 'التصميم ده على قطعة تانية' });
    grp = g.grp || g.code;
  }
  try {
    const codes = (await prisma.design.findMany({ select: { code: true } })).map(d => d.code);
    const code = plain ? nextPlainCode(codes) : nextDesignCode(codes);
    const d = await prisma.design.create({
      data: { code, title: String(req.body?.title ?? '').slice(0, 120), model_code, color, plain, grp, price: Number(req.body?.price) > 0 ? Math.round(Number(req.body.price)) : null, image: buf, mime, created_by: req.user?.username ?? '' },
      select: { id: true, code: true, title: true, model_code: true, color: true, plain: true },
    });
    logAudit({ user: req.user, module: 'Catalog', action: 'CREATE', record_id: d.id, after_data: d, description: d.plain ? `صورة سادة ${d.code}` : `تصميم جديد ${d.code}` });
    res.status(201).json(d);
  } catch (err) {
    console.error('design upload failed', err);
    res.status(500).json({ message: 'خطأ في رفع التصميم' });
  }
});

designsRouter.put('/settings', async (req: Request, res: Response) => {
  const cur = await loadSettings();
  const next = { ...cur, prices: { ...cur.prices }, plain_prices: { ...cur.plain_prices } };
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
  if (req.body?.hide_after_days !== undefined) {
    const n = Number(req.body.hide_after_days);
    if (!Number.isInteger(n) || n < 3) return res.status(400).json({ message: 'عدد الأيام لازم يكون ٣ أو أكتر' });
    next.hide_after_days = n;
  }
  if (req.body?.plain_prices && typeof req.body.plain_prices === 'object') {
    for (const [k, v] of Object.entries(req.body.plain_prices as Record<string, unknown>)) {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) return res.status(400).json({ message: `سعر غير صحيح: ${k}` });
      next.plain_prices[k] = n;
    }
  }
  await prisma.appSetting.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, value: JSON.stringify(next) }, update: { value: JSON.stringify(next) } });
  logAudit({ user: req.user, module: 'Catalog', action: 'UPDATE', record_id: SETTINGS_KEY, before_data: cur, after_data: next, description: 'إعدادات الكتالوج' });
  res.json(next);
});

designsRouter.put('/:id', async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const data: { title?: string; active?: boolean; model_code?: string; color?: string; listed_at?: Date } = {};
  if (typeof req.body?.color === 'string' && req.body.color.trim()) data.color = req.body.color.trim().slice(0, 40);
  if (typeof req.body?.title === 'string') data.title = req.body.title.slice(0, 120);
  if (typeof req.body?.model_code === 'string') {
    if (!(await loadSettings()).printable.includes(req.body.model_code)) return res.status(400).json({ message: 'قطعة غير صحيحة' });
    data.model_code = req.body.model_code;
  }
  if (typeof req.body?.active === 'boolean') data.active = req.body.active;
  // «اظهار» brings it back for a fresh no-orders window (else a photo hidden for no orders stays hidden)
  if (data.active === true) data.listed_at = new Date();
  try {
    const d = await prisma.design.update({ where: { id }, data, select: { id: true, code: true, title: true, model_code: true, color: true, active: true } });
    logAudit({ user: req.user, module: 'Catalog', action: 'UPDATE', record_id: id, after_data: d, description: `تصميم ${d.code}${data.active === false ? ' اتشال من الكتالوج' : data.active ? ' رجع للكتالوج' : ''}` });
    res.json(d);
  } catch {
    res.status(404).json({ message: 'التصميم مش موجود' });
  }
});
