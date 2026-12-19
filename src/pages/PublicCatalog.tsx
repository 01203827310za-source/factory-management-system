import { useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, Minus, Plus, ShoppingBag, X, Flame, Sparkles } from 'lucide-react';

// The catalog shops open from a link — no login. Prices are per piece; orders go by the series (4 sizes).
// The order is sent to the factory's WhatsApp, where the deposit is asked and the order confirmed.

const API = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';
const ORIGIN = API.replace(/\/api\/?$/, '');
const SERIES = 4;
const fmt = (n: number) => n.toLocaleString('ar-EG');

interface CColor { color: string; low: boolean; pieces?: number; image?: string; sold_out?: boolean; }
interface CModel { code: string; name: string; price: number; colors: CColor[]; }
interface CDesign { code: string; title: string; model_code: string; color: string; low: boolean; pieces?: number; popular: boolean; is_new: boolean; image: string; group?: string; price?: number; sold_out?: boolean; }
interface Catalog { whatsapp: string; designs: CDesign[]; printable: CModel[]; ready: CModel[]; plain?: CModel[]; }
// fixed = the last pieces of a colour (under a series): the order is for exactly those, not a full series
interface Line { key: string; design: string | null; model: CModel; color: string; series: number; fixed?: number; }
const qty = (l: Pick<Line, 'series' | 'fixed'>) => l.fixed ?? l.series * SERIES;
const SOLD_OUT_MSG = 'اللون ده خلص يا قائد 🤍 اختار لون تاني، أو كلّمنا على الواتساب ونعرّفك أول ما يرجع.';
const piecesLabel = (n: number) => (n === 1 ? 'قطعة واحدة' : n === 2 ? 'قطعتين' : `${fmt(n)} قطع`);

const SWATCH: Record<string, string> = {
  'اسود': '#1c1c1c', 'ابيض': '#f4f4ef', 'شانيه': '#a8a8a8', 'بيرجاندي': '#6b1f2e', 'بني': '#6b4a32', 'لبني': '#a9c9e6',
  'كحلي': '#1f2a44', 'رمادي': '#9a9a9a', 'زيتي': '#5a5a32', 'بيج': '#d8c7a8', 'منت': '#b8e0d2', 'موف': '#9b7bb0',
};
const swatchOf = (c: string) => SWATCH[c.replace(/[ىي]/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, '')] ?? '#e5e7eb';

/** Search by the photo's number (136, T-136, ١٣٦) or by name — returns the code it points at, if any. */
const normQ = (q: string) => q.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).trim().toLowerCase();
function matchDesign(d: CDesign, modelName: string, q: string): boolean {
  if (!q) return true;
  const digits = q.replace(/\D/g, '');
  if (digits && q.replace(/^t-?/, '') === digits) return d.code.replace(/\D/g, '') === digits;
  return `${d.code} ${d.title} ${modelName} ${d.color}`.toLowerCase().includes(q);
}

/** Photos of one design in different colours (same group) become one card, in the order they came. */
function groupDesigns(designs: CDesign[]): CDesign[][] {
  const out = new Map<string, CDesign[]>();
  for (const d of designs) { const k = d.group ?? d.code; out.set(k, [...(out.get(k) ?? []), d]); }
  // inside a card, the last photo uploaded leads (T-105 before T-103)
  const n = (c: string) => Number(c.replace(/\D/g, '')) || 0;
  return spreadByPiece([...out.values()].map(g => g.sort((a, b) => n(b.code) - n(a.code))));
}

/** Most-ordered cards stay on top; the rest are spread so one piece (e.g. 6 new tracksuits) never comes in a row:
 *  each piece's cards take evenly spaced places down the list, in their own order. */
function spreadByPiece(cards: CDesign[][]): CDesign[][] {
  const top = cards.filter(g => g.some(d => d.popular)), rest = cards.filter(g => !g.some(d => d.popular));
  const byPiece = new Map<string, CDesign[][]>();
  rest.forEach(g => byPiece.set(g[0].model_code, [...(byPiece.get(g[0].model_code) ?? []), g]));
  const keyed: { g: CDesign[][][number]; at: number; i: number }[] = [];
  let i = 0;
  for (const gs of byPiece.values()) gs.forEach((g, j) => keyed.push({ g, at: (j + 0.5) / gs.length, i: i++ }));
  return [...top, ...keyed.sort((a, b) => a.at - b.at || a.i - b.i).map(k => k.g)];
}

/** The current offer — the strip announces it and the cart applies it. */
const OFFER = { over: 20000, pct: 2 };

/** A moving strip at the very top with the current offer (text slides from left to right, Arabic-style ticker). */
function OfferTicker({ text }: { text: string }) {
  const items = Array.from({ length: 12 }, (_, i) => <span key={i} className="px-8 shrink-0">{text}</span>);
  return (
    <div className="bg-orange-500 text-white text-sm font-bold py-2 overflow-hidden" dir="ltr" aria-label={text}>
      <style>{`@keyframes bax-ticker{from{transform:translateX(-50%)}to{transform:translateX(0)}}
        .bax-ticker{animation:bax-ticker 28s linear infinite}
        @media (prefers-reduced-motion: reduce){.bax-ticker{animation:none}}`}</style>
      <div className="bax-ticker flex w-max whitespace-nowrap" dir="rtl">{items}</div>
    </div>
  );
}

/** One design: the chosen colour big, a small photo of every colour under it — tap one and it becomes the big one. */
function DesignCard({ designs, model, onOrder, focus }: { designs: CDesign[]; model: CModel; onOrder: (d: CDesign) => void; focus?: string }) {
  const [i, setI] = useState(() => Math.max(0, designs.findIndex(x => x.code === focus)));
  const strip = useRef<HTMLDivElement>(null);
  // RTL strips scroll with negative offsets in modern browsers — work with the absolute position
  const goTo = (j: number, smooth = true) => {
    const el = strip.current; if (!el) return;
    const sign = getComputedStyle(el).direction === 'rtl' ? -1 : 1;
    el.scrollTo({ left: sign * j * el.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
    setI(j);
  };
  const onScroll = () => {
    const el = strip.current; if (!el || !el.clientWidth) return;
    const j = Math.round(Math.abs(el.scrollLeft) / el.clientWidth);
    if (j !== i && j >= 0 && j < designs.length) setI(j);
  };
  useEffect(() => { const j = designs.findIndex(x => x.code === focus); if (j >= 0) goTo(j, false); }, [focus, designs]);
  // auto-play: every 3s move to the next colour, looping — every card, on screen or not;
  // it waits 6s after the customer touches/swipes so it never fights their hand
  const pausedUntil = useRef(0);
  useEffect(() => {
    if (designs.length < 2) return;
    const t = setInterval(() => {
      if (Date.now() < pausedUntil.current || document.hidden) return;
      const el = strip.current; if (!el || !el.clientWidth) return;
      const cur = Math.round(Math.abs(el.scrollLeft) / el.clientWidth);
      goTo((cur + 1) % designs.length);
    }, 3000);
    return () => clearInterval(t);
  }, [designs.length]);
  const hold = () => { pausedUntil.current = Date.now() + 6000; };
  const thumbs = useRef<HTMLDivElement>(null);
  // keep the selected colour's thumbnail in sight while swiping (sideways only — never moves the page)
  useEffect(() => {
    const box = thumbs.current, t = box?.children[i] as HTMLElement | undefined;
    if (!box || !t) return;
    const br = box.getBoundingClientRect(), tr = t.getBoundingClientRect();
    if (tr.left < br.left || tr.right > br.right) box.scrollBy({ left: tr.left + tr.width / 2 - (br.left + br.width / 2), behavior: 'smooth' });
  }, [i]);
  const d = designs[Math.min(i, designs.length - 1)];
  const popular = designs.some(x => x.popular);
  return (
    <div className="text-right bg-white rounded-xl border border-gray-200 overflow-hidden">
      <div className="relative bg-gray-100">
        {/* swipe sideways between the colours; tap the photo to order the one showing */}
        <div ref={strip} onScroll={onScroll} onTouchStart={hold} onPointerDown={hold} onWheel={hold} className="flex overflow-x-auto snap-x snap-mandatory items-center [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {designs.map((x, j) => (
            <button key={x.code} type="button" onClick={() => onOrder(x)} className="relative shrink-0 w-full snap-center block">
              {/* the photo's own shape: a portrait shows tall, a front+back photo shows wide — nothing cropped */}
              <img src={`${ORIGIN}${x.image}`} alt={x.code} loading={j === 0 ? 'eager' : 'lazy'} className={`w-full h-auto block ${x.sold_out ? 'opacity-60' : ''}`} />
              {x.sold_out && <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 mx-auto w-fit bg-red-600/90 text-white text-lg font-bold rounded-xl px-5 py-2 shadow">خلص يا قائد</span>}
            </button>
          ))}
        </div>
        {popular && <span className="absolute top-2 right-2 inline-flex items-center gap-0.5 text-[11px] bg-orange-500 text-white rounded-full px-2 py-0.5 pointer-events-none"><Flame size={11} /> الأكتر طلبًا</span>}
        {!popular && <span className="absolute top-2 right-2 inline-flex items-center gap-0.5 text-[11px] bg-emerald-600 text-white rounded-full px-2 py-0.5 pointer-events-none"><Sparkles size={11} /> جديد</span>}
        {designs.length > 1 && (
          <div className="absolute bottom-2 inset-x-0 flex justify-center gap-1.5 pointer-events-none">
            {designs.map((x, j) => <span key={x.code} className={`h-1.5 rounded-full transition-all ${j === i ? 'w-4 bg-white' : 'w-1.5 bg-white/60'} shadow`} />)}
          </div>
        )}
      </div>
      {designs.length > 1 && (
        <div ref={thumbs} className="flex gap-2 px-3 pt-3 overflow-x-auto">
          {designs.map((x, j) => (
            <button key={x.code} type="button" onClick={() => { hold(); goTo(j); }} className="shrink-0 text-center">
              <img src={`${ORIGIN}${x.image}`} alt={x.color} loading="lazy"
                className={`w-20 h-20 object-contain bg-gray-100 rounded-lg border-2 ${j === i ? 'border-[#1e3a5f]' : 'border-gray-200'} ${x.sold_out ? 'opacity-40' : ''}`} />
              <span className={`block text-xs mt-0.5 ${j === i ? 'font-bold text-[#1e3a5f]' : 'text-gray-600'}`}>{x.color}{x.sold_out ? ' • خلص' : ''}</span>
            </button>
          ))}
        </div>
      )}
      <div className="px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <span className="font-bold text-gray-800">{model.name}</span>
          <span className="font-bold text-[#1e3a5f] whitespace-nowrap">{fmt(d.price ?? model.price)} ج</span>
        </div>
        {d.low && <p className="text-xs text-amber-600 mt-0.5">{d.pieces ? `${piecesLabel(d.pieces)} بس من اللون ده` : 'آخر قطع'}</p>}
        <div className="flex items-center justify-between mt-1">
          <span className="text-xs text-gray-400">{d.code}</span>
          <button type="button" onClick={() => onOrder(d)} className="text-xs text-white bg-[#1e3a5f] rounded-lg px-3 py-1">اطلب</button>
        </div>
      </div>
    </div>
  );
}

/** A small photo of the plain piece in that colour (or a colour swatch until one is uploaded), with the name under it. */
function ColorTile({ c, selected, onClick, size = 'md' }: { c: CColor; selected?: boolean; onClick?: () => void; size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'w-14 h-14' : 'w-20 h-20';
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} className={`flex flex-col items-center gap-1 ${onClick ? 'cursor-pointer' : ''}`}>
      <span className={`${box} relative rounded-xl overflow-hidden border-2 ${selected ? 'border-[#1e3a5f] ring-2 ring-[#1e3a5f]/30' : 'border-gray-200'} block ${c.sold_out ? 'opacity-50' : ''}`}>
        {c.sold_out && <span className="absolute inset-x-0 bottom-0 bg-red-600/90 text-white text-[10px] text-center z-10">خلص</span>}
        {c.image
          ? <img src={`${ORIGIN}${c.image}`} alt={c.color} loading="lazy" className="w-full h-full object-cover" />
          : <span className="block w-full h-full" style={{ background: swatchOf(c.color) }} />}
      </span>
      <span className={`text-xs ${selected ? 'font-bold text-[#1e3a5f]' : 'text-gray-700'}`}>{c.color}</span>
      {c.sold_out && <span className="text-[10px] text-red-600 -mt-1">خلص يا قائد</span>}
      {c.low && <span className="text-[10px] text-amber-600 -mt-1">{c.pieces ? `${piecesLabel(c.pieces)} بس` : 'آخر قطع'}</span>}
    </Tag>
  );
}

function Stepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="inline-flex items-center border border-gray-300 rounded-lg overflow-hidden">
      <button type="button" aria-label="أقل" onClick={() => onChange(Math.max(1, value - 1))} className="px-2.5 py-1.5 hover:bg-gray-100"><Minus size={14} /></button>
      <span className="px-3 text-sm font-bold min-w-[2.5rem] text-center">{fmt(value)}</span>
      <button type="button" aria-label="أكتر" onClick={() => onChange(value + 1)} className="px-2.5 py-1.5 hover:bg-gray-100"><Plus size={14} /></button>
    </div>
  );
}

/** One colour the shop can pick in the order sheet (a design photo in that colour, or a plain colour). */
interface Opt { key: string; color: string; image?: string; design: string | null; model: CModel; sold_out?: boolean; pieces?: number; }

/** The order sheet: every colour of the piece/design in one list — the shop picks as many colours as it wants, each with its series. */
function Picker({ title, options, preselect, note, onAdd, onClose }: {
  title: string; options: Opt[]; preselect?: string; note?: string;
  onAdd: (lines: Omit<Line, 'key'>[]) => void; onClose: () => void;
}) {
  const [qty, setQty] = useState<Record<string, number>>(() => {
    const o = options.find(x => x.key === preselect && !x.sold_out);
    return o ? { [o.key]: 1 } : {};
  });
  const chosen = options.filter(o => !o.sold_out && (qty[o.key] ?? 0) > 0);
  const pcs = (o: Opt) => (o.pieces != null ? o.pieces : (qty[o.key] ?? 0) * SERIES);
  const totalPcs = chosen.reduce((n, o) => n + pcs(o), 0);
  const total = chosen.reduce((n, o) => n + pcs(o) * o.model.price, 0);
  const set = (k: string, v: number) => setQty(q => ({ ...q, [k]: Math.max(0, v) }));
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" dir="rtl">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl p-4 space-y-3 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-gray-800">{title}</h3>
          <button onClick={onClose} aria-label="إغلاق" className="p-1.5 hover:bg-gray-100 rounded-full"><X size={18} /></button>
        </div>
        {note && <p className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-700">{note}</p>}
        <p className="text-base font-bold text-[#1e3a5f]">اختار الألوان وعدد السريات يا قائد 👇</p>
        <p className="text-xs text-gray-500 -mt-2">تقدر تختار أكتر من لون — السرية {SERIES} قطع ({SERIES} مقاسات)</p>
        <div className="divide-y divide-gray-100">
          {options.map(o => {
            const q = qty[o.key] ?? 0;
            return (
              <div key={o.key} className={`flex items-center gap-3 py-2.5 ${o.sold_out ? 'opacity-50' : ''}`}>
                <span className="w-14 h-14 rounded-lg overflow-hidden border border-gray-200 shrink-0 bg-gray-100">
                  {o.image ? <img src={`${ORIGIN}${o.image}`} alt={o.color} className="w-full h-full object-cover" />
                    : <span className="block w-full h-full" style={{ background: swatchOf(o.color) }} />}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-gray-800">{o.color}</p>
                  <p className="text-xs text-gray-500">{fmt(o.model.price)} ج القطعة{o.design ? ` • ${o.design}` : ''}</p>
                </div>
                {o.sold_out ? <span className="text-xs text-red-600 font-bold">خلص يا قائد</span>
                  : o.pieces != null ? (
                    <button type="button" onClick={() => set(o.key, q ? 0 : 1)}
                      className={`text-xs rounded-lg px-3 py-1.5 border ${q ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]' : 'border-amber-400 text-amber-700'}`}>
                      {q ? `✓ ${piecesLabel(o.pieces)}` : `خد ${piecesLabel(o.pieces)} (آخر المتاح)`}
                    </button>
                  ) : (
                    <div className="inline-flex items-center border border-gray-300 rounded-lg overflow-hidden">
                      <button type="button" aria-label="أقل" onClick={() => set(o.key, q - 1)} className="px-2.5 py-1.5 hover:bg-gray-100"><Minus size={14} /></button>
                      <span className={`px-2 text-sm font-bold min-w-[2.25rem] text-center ${q ? 'text-[#1e3a5f]' : 'text-gray-300'}`}>{fmt(q)}</span>
                      <button type="button" aria-label="أكتر" onClick={() => set(o.key, q + 1)} className="px-2.5 py-1.5 hover:bg-gray-100"><Plus size={14} /></button>
                    </div>
                  )}
              </div>
            );
          })}
        </div>
        <button disabled={!chosen.length} onClick={() => {
            onAdd(chosen.map(o => ({ design: o.design, model: o.model, color: o.color, series: o.pieces != null ? 1 : qty[o.key], fixed: o.pieces })));
            onClose();
          }}
          className="w-full py-3 rounded-xl bg-[#1e3a5f] text-white font-bold disabled:opacity-40">
          {chosen.length ? `أضف للطلب — ${fmt(totalPcs)} قطعة • ${fmt(total)} ج` : 'اختار اللون يا قائد'}
        </button>
      </div>
    </div>
  );
}

export default function PublicCatalog() {
  const [data, setData] = useState<Catalog | null>(null);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState<{ title: string; options: Opt[]; preselect?: string; note?: string } | null>(null);
  const [notice, setNotice] = useState('');
  const [piece, setPiece] = useState('');
  const [query, setQuery] = useState('');
  const q = normQ(query);
  const [tab, setTab] = useState<'designs' | 'plain'>('designs');
  const [cart, setCart] = useState<Line[]>([]);
  const [showCart, setShowCart] = useState(false);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');

  useEffect(() => {
    document.title = 'BAX — كتالوج الجملة';
    fetch(`${API}/public/catalog`).then(r => r.ok ? r.json() : Promise.reject()).then(setData).catch(() => setError('الكتالوج مش متاح دلوقتي، جرّب كمان شوية'));
  }, []);

  const add = (l: Omit<Line, 'key'>) => setCart(prev => {
    const key = `${l.design ?? ''}|${l.model.code}|${l.color}`;
    const found = prev.find(x => x.key === key);
    if (found) return l.fixed !== undefined ? prev : prev.map(x => x.key === key ? { ...x, series: x.series + l.series } : x);
    return [...prev, { ...l, key }];
  });
  const total = useMemo(() => cart.reduce((n, l) => n + qty(l) * l.model.price, 0), [cart]);
  const piecesCount = cart.reduce((n, l) => n + qty(l), 0);
  // the offer in the top strip: 2% off any invoice over 20,000
  const discount = total > OFFER.over ? Math.round(total * OFFER.pct / 100) : 0;
  const net = total - discount;

  const message = () => [
    'أهلاً، عايز أطلب من الكتالوج:',
    ...cart.map(l => `• ${l.model.name} ${l.color}${l.design ? ` (${l.design})` : ''} — ${l.fixed !== undefined ? `${l.fixed === 1 ? 'قطعة واحدة' : l.fixed === 2 ? 'قطعتين' : `${l.fixed} قطع`} (آخر المتاح)` : `${l.series} سرية`} (${qty(l)} قطعة × ${l.model.price})`),
    ...(discount
      ? [`الإجمالي: ${total.toLocaleString('en-US')} ج`, `خصم ${OFFER.pct}٪ (فاتورة فوق ${OFFER.over.toLocaleString('en-US')}): -${discount.toLocaleString('en-US')} ج`, `الإجمالي بعد الخصم: ${net.toLocaleString('en-US')} ج + الشحن`]
      : [`الإجمالي: ${total.toLocaleString('en-US')} ج + الشحن`]),
    name.trim() ? `الاسم / المحل: ${name.trim()}` : '',
    city.trim() ? `المحافظة: ${city.trim()}` : '',
  ].filter(Boolean).join('\n');
  const waHref = data?.whatsapp ? `https://wa.me/2${data.whatsapp}?text=${encodeURIComponent(message())}` : '';

  const plain = data?.plain ?? [];
  const showDesigns = !!data && data.designs.length > 0 && (tab === 'designs' || plain.length === 0);
  const showPlain = plain.length > 0 && (tab === 'plain' || !data || data.designs.length === 0);

  if (error) return <div dir="rtl" className="min-h-screen flex items-center justify-center p-6 text-gray-500">{error}</div>;
  if (!data) return <div dir="rtl" className="min-h-screen flex items-center justify-center text-gray-400">جاري التحميل...</div>;

  return (
    <div dir="rtl" className="min-h-screen bg-gray-50 pb-40">
      <header className="bg-[#1e3a5f] text-white px-4 py-5">
        <div className="max-w-5xl mx-auto">
          <h1 className="text-2xl font-bold">BAX</h1>
          <p className="text-sm text-white/80 mt-0.5">كتالوج الجملة للمحلات — اختار الموديل واللون وعدد السريات، والطلب يوصلنا على الواتساب</p>
        </div>
      </header>

      {notice && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-6" onClick={() => setNotice('')}>
          <div className="bg-white rounded-2xl p-5 max-w-sm text-center space-y-3" onClick={e => e.stopPropagation()}>
            <p className="text-gray-800 leading-7">{notice}</p>
            <button onClick={() => setNotice('')} className="w-full py-2.5 rounded-xl bg-[#1e3a5f] text-white font-bold">تمام</button>
          </div>
        </div>
      )}
      <main className="max-w-5xl mx-auto px-4 py-5 space-y-6">
        {(plain.length > 0 && data.designs.length > 0) && (
          <div className="grid grid-cols-2 gap-2 bg-white border border-gray-200 rounded-2xl p-1.5 sticky top-2 z-30 shadow-sm">
            {([['designs', 'الموديلات'], ['plain', 'السادة']] as const).map(([k, label]) => (
              <button key={k} onClick={() => setTab(k)}
                className={`py-2.5 rounded-xl font-bold ${tab === k ? 'bg-[#1e3a5f] text-white' : 'text-gray-600'}`}>{label}</button>
            ))}
          </div>
        )}
        {showDesigns && (
          <section>
            <div className="relative mb-3">
              <input value={query} onChange={e => setQuery(e.target.value)} inputMode="search"
                placeholder="دوّر برقم الموديل (مثلاً 136) أو الاسم"
                className="w-full border border-gray-300 rounded-xl px-4 py-2.5 pl-10 text-sm bg-white" />
              {query && <button type="button" onClick={() => setQuery('')} aria-label="مسح" className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 text-gray-400"><X size={16} /></button>}
            </div>
            <div className="flex flex-wrap gap-2 mb-3">
              {[{ code: '', name: 'الكل', price: 0 }, ...data.printable.filter(m => data.designs.some(d => d.model_code === m.code))].map(m => (
                <button key={m.code} onClick={() => setPiece(m.code)}
                  className={`px-3 py-1.5 rounded-full border text-sm ${piece === m.code ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]' : 'bg-white border-gray-300 text-gray-700'}`}>
                  {m.name}{m.price ? <span className="text-xs opacity-75"> • {fmt(m.price)} ج</span> : null}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {groupDesigns(data.designs.filter(d => !piece || d.model_code === piece)).map(g => {
                const model = data.printable.find(m => m.code === g[0].model_code);
                if (!model) return null;
                const hit = q ? g.find(x => matchDesign(x, model.name, q)) : undefined;
                if (q && !hit) return null;
                return <DesignCard key={g[0].group ?? g[0].code} designs={g} model={model} focus={hit?.code} onOrder={d => setPicking({
                  title: `${model.name}${g[0].title ? ` — ${g[0].title}` : ''}`,
                  options: g.map(x => ({ key: x.code, color: x.color, image: x.image, design: x.code, model: { ...model, price: x.price ?? model.price }, sold_out: x.sold_out, pieces: x.pieces ?? undefined })),
                  preselect: d.code, note: d.sold_out ? SOLD_OUT_MSG : undefined,
                })} />;
              })}
            </div>
          </section>
        )}

        {showPlain && (
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {plain.map(m => (
              <button key={m.code} onClick={() => setPicking({ title: m.name, options: m.colors.map(c => ({ key: c.color, color: c.color, image: c.image, design: null, model: m, sold_out: c.sold_out, pieces: c.pieces ?? undefined })) })} className="text-right bg-white rounded-xl border border-gray-200 p-4 hover:shadow-md transition">
                <div className="flex items-start justify-between gap-3">
                  <span className="font-bold text-gray-800 text-lg">{m.name}</span>
                  <span className="font-bold text-[#1e3a5f] whitespace-nowrap">{fmt(m.price)} ج <span className="text-xs text-gray-400 font-normal">القطعة</span></span>
                </div>
                <div className="flex flex-wrap gap-3 mt-3">
                  {m.colors.map(c => <ColorTile key={c.color} c={c} size="sm" />)}
                </div>
                <div className="mt-3 text-left"><span className="text-xs text-white bg-[#1e3a5f] rounded-lg px-4 py-1.5">اطلب</span></div>
              </button>
            ))}
          </section>
        )}

        {data.designs.length === 0 && plain.length === 0 && <p className="text-center text-gray-400 py-16">الكتالوج بيتجهز — ارجع كمان شوية</p>}
      </main>

      {picking && <Picker {...picking} onAdd={ls => ls.forEach(add)} onClose={() => setPicking(null)} />}

      {/* pinned to the bottom while scrolling: the cart (once something is in it), and the offer strip under it */}
      <div className="fixed bottom-0 inset-x-0 z-40 shadow-lg">
      {cart.length > 0 && (
        <div className="bg-white border-t border-gray-200">
          <div className="max-w-5xl mx-auto px-4 py-3">
            {showCart && (
              <div className="space-y-2 mb-3 max-h-[50vh] overflow-y-auto">
                {cart.map(l => (
                  <div key={l.key} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate">{l.model.name} {l.color}{l.design ? ` (${l.design})` : ''}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      {l.fixed !== undefined
                        ? <span className="text-xs text-amber-700 bg-amber-50 rounded-lg px-2 py-1">{piecesLabel(l.fixed)}</span>
                        : <Stepper value={l.series} onChange={v => setCart(prev => prev.map(x => x.key === l.key ? { ...x, series: v } : x))} />}
                      <button aria-label="شيل" onClick={() => setCart(prev => prev.filter(x => x.key !== l.key))} className="p-1 text-gray-400 hover:text-red-600"><X size={16} /></button>
                    </div>
                  </div>
                ))}
                {discount > 0
                  ? <p className="text-sm font-bold text-green-700 bg-green-50 rounded-lg px-3 py-2">🎉 خصم {OFFER.pct}٪: -{fmt(discount)} ج — الإجمالي بعد الخصم {fmt(net)} ج</p>
                  : total > 0 && <p className="text-xs text-orange-700 bg-orange-50 rounded-lg px-3 py-2">فاضلك {fmt(OFFER.over - total + 1)} ج وتاخد خصم {OFFER.pct}٪ على الفاتورة كلها</p>}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <input value={name} onChange={e => setName(e.target.value)} placeholder="اسمك / اسم المحل" className="border border-gray-300 rounded-lg px-3 py-2 text-sm" />
                  <input value={city} onChange={e => setCity(e.target.value)} placeholder="المحافظة" className="border border-gray-300 rounded-lg px-3 py-2 text-sm" />
                </div>
              </div>
            )}
            <div className="flex items-center gap-3">
              <button onClick={() => setShowCart(s => !s)} className="flex items-center gap-2 text-sm text-gray-700 min-w-0">
                <ShoppingBag size={18} />
                <span className="truncate">{fmt(piecesCount)} قطعة • {discount > 0 && <s className="text-gray-400 ml-1">{fmt(total)}</s>}<b>{fmt(net)} ج</b>{discount > 0 && <span className="text-green-700 font-bold"> (خصم {OFFER.pct}٪)</span>}</span>
              </button>
              {waHref
                ? <a href={waHref} target="_blank" rel="noopener noreferrer" className="mr-auto inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-green-600 text-white font-bold text-sm whitespace-nowrap"><MessageCircle size={16} /> اطلب على واتساب</a>
                : <span className="mr-auto text-xs text-gray-400">رقم الطلب لسه ما اتحطش</span>}
            </div>
          </div>
        </div>
      )}
      <OfferTicker text={`🔥 خصم ${OFFER.pct.toLocaleString('ar-EG')}٪ على أي فاتورة فوق ${(OFFER.over / 1000).toLocaleString('ar-EG')} ألف جنيه`} />
      </div>
    </div>
  );
}
