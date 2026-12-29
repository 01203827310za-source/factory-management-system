import { useEffect, useRef, useState } from 'react';
import { Copy, Eye, EyeOff, RefreshCw, Upload, Flame } from 'lucide-react';
import { designsApi, type DesignView, type CatalogSettings, type CatalogPiece } from '../services/api';
import { useToast } from '../components/Toast';
import { useAuth } from '../contexts/AuthContext';

const API = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';
const ORIGIN = API.replace(/\/api\/?$/, '');
const fmt = (n: number) => n.toLocaleString('ar-EG');
const PIECES: { code: string; name: string }[] = [{ code: '1001', name: 'هودي' }, { code: '1002', name: 'راوند' }, { code: '1003', name: 'جاكيت' }, { code: '1006', name: 'بربري تطريز' }, { code: '1007', name: 'ريبرسنت' }, { code: '1008', name: 'فيك فريندز' }];
const PRICE_LABELS: Record<string, string> = {
  '1001': 'هودي مطبوع', '1002': 'راوند مطبوع', '1003': 'جاكيت مطبوع', '1006': 'بربري تطريز', '1007': 'ريبرسنت', '1008': 'فيك فريندز',
};

const PLAIN_LABELS: Record<string, string> = { '1001': 'هودي سادة', '1002': 'راوند سادة', '1003': 'جاكيت سادة', '1005': 'بنطلون سادة', '1004': 'ترنج سادة' };

/** Shrinks a photo to ≤1080px JPEG so the catalog loads fast on a phone. */
async function compress(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    const scale = Math.min(1, 1080 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

export default function CatalogAdmin() {
  const toast = useToast();
  const { can } = useAuth();
  const [designs, setDesigns] = useState<DesignView[]>([]);
  const [settings, setSettings] = useState<CatalogSettings | null>(null);
  const [whatsapp, setWhatsapp] = useState('');
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [hideDays, setHideDays] = useState('');
  const [plainPrices, setPlainPrices] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(0);
  const [piece, setPiece] = useState('1001');
  const [color, setColor] = useState('');
  const [pieces, setPieces] = useState<CatalogPiece[]>([]);
  const [plainPieces, setPlainPieces] = useState<CatalogPiece[]>([]);
  const [plainPhotos, setPlainPhotos] = useState<{ id: number; code: string; model_code: string; color: string }[]>([]);
  const [plainPiece, setPlainPiece] = useState('1001');
  const [plainColor, setPlainColor] = useState('');
  const plainRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const link = `${window.location.origin}/#catalog`;

  const load = async () => {
    setLoading(true);
    try {
      const r = await designsApi.list();
      setDesigns(r.designs); setPieces(r.pieces ?? []); setPlainPieces(r.plain_pieces ?? []); setPlainPhotos(r.plain_photos ?? []); setSettings(r.settings); setWhatsapp(r.settings.whatsapp);
      setPrices(Object.fromEntries(Object.entries(r.settings.prices).map(([k, v]) => [k, String(v)])));
      setHideDays(String(r.settings.hide_after_days ?? ''));
      setHideDays(String(r.settings.hide_after_days ?? ''));
      setPlainPrices(Object.fromEntries(Object.entries(r.settings.plain_prices ?? {}).map(([k, v]) => [k, String(v)])));
    } catch (e: unknown) { toast('error', e instanceof Error ? e.message : 'خطأ في التحميل'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const upload = async (files: FileList | null) => {
    if (!files?.length || !color) return;
    let done = 0;
    setUploading(files.length);
    for (const f of Array.from(files)) {
      try { const img = await compress(f); const d = await designsApi.upload(img, piece, color); done++; toast('success', `اتضاف ${d.code}`); }
      catch (e: unknown) { toast('error', `${f.name}: ${e instanceof Error ? e.message : 'خطأ'}`); }
      setUploading(n => n - 1);
    }
    if (fileRef.current) fileRef.current.value = '';
    if (done) load();
  };

  const uploadPlain = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f || !plainColor) return;
    setUploading(1);
    try { const img = await compress(f); await designsApi.upload(img, plainPiece, plainColor, '', true); toast('success', `اتحطت صورة ${plainColor}`); load(); }
    catch (e: unknown) { toast('error', e instanceof Error ? e.message : 'خطأ'); }
    finally { setUploading(0); if (plainRef.current) plainRef.current.value = ''; }
  };

  const saveSettings = async () => {
    try {
      await designsApi.saveSettings({ whatsapp, prices: Object.fromEntries(Object.entries(prices).map(([k, v]) => [k, Number(v) || 0])), plain_prices: Object.fromEntries(Object.entries(plainPrices).map(([k, v]) => [k, Number(v) || 0])), ...(Number(hideDays) >= 3 ? { hide_after_days: Number(hideDays) } : {}) });
      toast('success', 'اتحفظت إعدادات الكتالوج'); load();
    } catch (e: unknown) { toast('error', e instanceof Error ? e.message : 'خطأ في الحفظ'); }
  };

  const toggle = async (d: DesignView) => {
    try { await designsApi.update(d.id, { active: !d.active }); load(); }
    catch (e: unknown) { toast('error', e instanceof Error ? e.message : 'خطأ'); }
  };

  const shown = designs.filter(d => d.shown && d.in_stock).length;

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">🛍️ الكتالوج</h1>
          <p className="text-sm text-gray-500">التصميمات اللي المحلات بتشوفها وتطلب منها</p>
        </div>
        <button onClick={load} disabled={loading} className="p-2 text-gray-500 hover:bg-gray-100 rounded-lg" title="تحديث">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex-1 min-w-0">
          <p className="font-bold text-gray-800 text-sm">لينك الكتالوج — حطه في البايو والحالات والجروب</p>
          <p className="text-xs text-gray-600 truncate" dir="ltr" style={{ textAlign: 'right' }}>{link}</p>
        </div>
        <div className="flex gap-2 shrink-0">
          <button onClick={() => navigator.clipboard.writeText(link).then(() => toast('success', 'اتنسخ اللينك'))} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm bg-[#1e3a5f] text-white rounded-lg"><Copy size={14} /> انسخ</button>
          <a href={link} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 text-sm border border-blue-300 text-blue-700 rounded-lg">افتحه</a>
        </div>
      </div>

      {can('sales.create') && (
        <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-2">
          <p className="font-bold text-gray-800 text-sm">ارفع تصميمات جديدة</p>
          <p className="text-xs text-gray-500">صورة القطعة عليها الطباعة. اختار القطعة ولونها، وبعدين الصور (ممكن كذا صورة بنفس اللون مرة واحدة) — كل صورة بتاخد رقم لوحدها (T-101، T-102…) وبتتباع بلونها بس. اكتب الرقم ده في الأوردر لما حد يطلبه.</p>
          <div className="flex flex-wrap gap-2">
            {PIECES.map(p => (
              <button key={p.code} type="button" onClick={() => { setPiece(p.code); setColor(''); }}
                className={`px-4 py-1.5 rounded-lg border text-sm ${piece === p.code ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}>{p.name}</button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {(pieces.find(p => p.code === piece)?.colors ?? []).map(c => (
              <button key={c.color} type="button" onClick={() => setColor(c.color)}
                className={`px-3 py-1 rounded-full border text-xs ${color === c.color ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}>
                {c.color} <span className="opacity-70">({fmt(c.available)})</span>
              </button>
            ))}
          </div>
          <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={e => upload(e.target.files)} />
          <button onClick={() => fileRef.current?.click()} disabled={uploading > 0 || !color} className="inline-flex items-center gap-1.5 px-4 py-2 text-sm bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50">
            <Upload size={15} /> {uploading > 0 ? `بيترفع... (${fmt(uploading)})` : color ? `اختار صور ${PIECES.find(p => p.code === piece)?.name} ${color}` : 'اختار اللون الأول'}
          </button>
        </div>
      )}

      {can('sales.create') && (
        <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-2">
          <p className="font-bold text-gray-800 text-sm">صور السادة — صورة صغيرة فوق كل لون في تبويب «السادة»</p>
          <p className="text-xs text-gray-500">اختار القطعة واللون وارفع صورة واحدة. لو رفعت صورة تانية لنفس اللون، الأحدث هي اللي بتظهر.</p>
          <div className="flex flex-wrap gap-2">
            {plainPieces.map(p => (
              <button key={p.code} type="button" onClick={() => { setPlainPiece(p.code); setPlainColor(''); }}
                className={`px-4 py-1.5 rounded-lg border text-sm ${plainPiece === p.code ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}>{p.name}</button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {(plainPieces.find(p => p.code === plainPiece)?.colors ?? []).map(c => {
              const has = plainPhotos.find(x => x.model_code === plainPiece && x.color.replace(/[ىي]/g, 'ي').replace(/ة/g, 'ه') === c.color.replace(/[ىي]/g, 'ي').replace(/ة/g, 'ه'));
              return (
                <button key={c.color} type="button" onClick={() => setPlainColor(c.color)}
                  className={`px-3 py-1 rounded-full border text-xs ${plainColor === c.color ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}>
                  {c.color} {has ? '📷' : ''}
                </button>
              );
            })}
          </div>
          <input ref={plainRef} type="file" accept="image/*" className="hidden" onChange={e => uploadPlain(e.target.files)} />
          <button onClick={() => plainRef.current?.click()} disabled={uploading > 0 || !plainColor} className="inline-flex items-center gap-1.5 px-4 py-2 text-sm bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50">
            <Upload size={15} /> {plainColor ? `ارفع صورة ${plainPieces.find(p => p.code === plainPiece)?.name ?? ''} ${plainColor}` : 'اختار اللون الأول'}
          </button>
        </div>
      )}

      <div>
        <p className="text-sm text-gray-600 mb-2">{fmt(shown)} تصميم ظاهر من {fmt(designs.length)} — اللي ما اتطلبش في آخر {fmt(settings?.hide_after_days ?? 14)} يوم بيستخبى لوحده</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {designs.map(d => (
            <div key={d.id} className={`bg-white rounded-xl border overflow-hidden ${d.shown ? 'border-gray-200' : 'border-gray-200 opacity-60'}`}>
              <div className="relative aspect-square bg-gray-100">
                <img src={`${ORIGIN}/api/public/catalog/designs/${encodeURIComponent(d.code)}.jpg`} alt={d.code} loading="lazy" className="w-full h-full object-cover" />
                {d.popular && <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 text-[10px] bg-orange-500 text-white rounded-full px-1.5 py-0.5"><Flame size={10} /> الأكتر</span>}
              </div>
              <div className="p-2 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-gray-800">{d.code} <span className="text-[11px] font-normal text-gray-500">{PIECES.find(p => p.code === d.model_code)?.name ?? '—'} {d.color}</span></span>
                  {can('sales.edit') && (
                    <button onClick={() => toggle(d)} title={d.active ? 'شيله من الكتالوج' : 'رجّعه'} className="p-1 text-gray-500 hover:bg-gray-100 rounded">
                      {d.active ? <Eye size={15} /> : <EyeOff size={15} />}
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-gray-500">{fmt(d.orders_recent)} أوردر في آخر {fmt(settings?.hide_after_days ?? 14)} يوم • {fmt(d.orders_total)} كلهم</p>
                {!d.shown && <p className="text-[11px] text-red-600">{d.hidden_reason === 'manual' ? 'مشلته بإيدك' : 'مستخبي — ما اتطلبش'}</p>}
                {d.shown && !d.in_stock && <p className="text-[11px] text-amber-600">مستخبي — اللون خلص من المخزن</p>}
              </div>
            </div>
          ))}
        </div>
        {!loading && designs.length === 0 && <p className="text-center text-gray-400 py-10">لسه مفيش تصميمات — ارفع أول صورة</p>}
      </div>

      {settings && can('sales.edit') && (
        <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
          <p className="font-bold text-gray-800 text-sm">إعدادات الكتالوج</p>
          <label className="block">
            <span className="text-xs text-gray-600">رقم الواتساب اللي الطلبات توصله</span>
            <input value={whatsapp} onChange={e => setWhatsapp(e.target.value)} placeholder="01XXXXXXXXX" inputMode="tel"
              className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm" dir="ltr" />
          </label>
          <label className="block">
            <span className="text-xs text-gray-600">التصميم اللي ما اتطلبش كام يوم يستخبى لوحده</span>
            <input type="number" min="3" value={hideDays} onChange={e => setHideDays(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm" />
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {Object.keys(PRICE_LABELS).map(code => (
              <label key={code} className="block">
                <span className="text-xs text-gray-600">{PRICE_LABELS[code]} (القطعة)</span>
                <input type="number" min="0" value={prices[code] ?? ''} onChange={e => setPrices(p => ({ ...p, [code]: e.target.value }))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm" />
              </label>
            ))}
          </div>
          <p className="text-xs font-bold text-gray-700 pt-1">أسعار السادة (القطعة) — القطعة اللي سعرها فاضي أو صفر مش بتظهر في تبويب السادة</p>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {Object.entries(PLAIN_LABELS).map(([code, label]) => (
              <label key={code} className="block">
                <span className="text-xs text-gray-600">{label}</span>
                <input type="number" min="0" value={plainPrices[code] ?? ''} onChange={e => setPlainPrices(p => ({ ...p, [code]: e.target.value }))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm" />
              </label>
            ))}
          </div>
          <button onClick={saveSettings} className="px-4 py-2 text-sm bg-[#1e3a5f] text-white rounded-lg">احفظ</button>
        </div>
      )}
    </div>
  );
}
