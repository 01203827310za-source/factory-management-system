import { useEffect, useMemo, useState } from 'react';
import { turkeyApi, type TurkeyEntry, type TurkeySummary } from '../services/api';
import { useToast } from '../components/Toast';
import { Bird, Plus, Trash2, Edit2, RefreshCw } from 'lucide-react';

// Turkey flock page — paid from the factory cash (each entry keeps its own row in المصروفات والإيرادات), profit worked out here.
const ic = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400';
const lc = 'block text-xs font-semibold text-gray-600 mb-1';
const KINDS: TurkeyEntry['kind'][] = ['شراء', 'مصروف', 'نافق', 'بيع'];
const CATS = ['علف', 'علاج وتطعيم', 'عمالة', 'نقل', 'كهرباء ومياه', 'نشارة وفرشة', 'إيجار', 'أخرى'];
const KIND_STYLE: Record<string, string> = {
  'شراء': 'bg-blue-50 text-blue-700', 'مصروف': 'bg-amber-50 text-amber-700',
  'نافق': 'bg-red-50 text-red-700', 'بيع': 'bg-emerald-50 text-emerald-700',
};
const today = () => new Date().toISOString().slice(0, 10);
const blank = (): Omit<TurkeyEntry, 'id' | 'created_at'> => ({ date: today(), kind: 'مصروف', qty: 0, weight_kg: 0, amount: 0, category: 'علف', note: '' });
const n = (v: number, d = 0) => (Number(v) || 0).toLocaleString('ar-EG', { maximumFractionDigits: d });

function Stat({ label, value, sub, tone = 'text-gray-900' }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-3">
      <div className="text-xs text-gray-500">{label}</div>
      <div className={`text-lg font-bold mt-0.5 ${tone}`}>{value}</div>
      {sub && <div className="text-[11px] text-gray-400 mt-0.5">{sub}</div>}
    </div>
  );
}

export default function Turkey() {
  const toast = useToast();
  const [entries, setEntries] = useState<TurkeyEntry[]>([]);
  const [s, setS] = useState<TurkeySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(blank());
  const [editId, setEditId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDel, setConfirmDel] = useState<number | null>(null);

  const load = async () => {
    setLoading(true);
    try { const r = await turkeyApi.getAll(); setEntries(r.entries); setS(r.summary); }
    catch { toast('error', 'خطأ في تحميل البيانات'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const set = (k: keyof ReturnType<typeof blank>, v: string | number) => setForm(f => ({ ...f, [k]: v }));
  const needsQty = form.kind !== 'مصروف';
  const needsAmount = form.kind !== 'نافق';

  const save = async () => {
    setSaving(true);
    try {
      const data = { ...form, qty: needsQty ? Number(form.qty) : 0, amount: needsAmount ? Number(form.amount) : 0,
        weight_kg: form.kind === 'بيع' ? Number(form.weight_kg) : 0, category: form.kind === 'مصروف' ? form.category : '' };
      if (editId) await turkeyApi.update(editId, data); else await turkeyApi.add(data);
      toast('success', editId ? 'اتعدّل' : 'اتسجّل');
      setForm({ ...blank(), kind: form.kind, category: form.category }); setEditId(null); await load();
    } catch (e: any) { toast('error', e?.message || 'خطأ في الحفظ'); }
    finally { setSaving(false); }
  };

  const remove = async (id: number) => {
    try { await turkeyApi.delete(id); toast('success', 'اتمسح'); setConfirmDel(null); await load(); }
    catch { toast('error', 'خطأ في المسح'); }
  };

  const startEdit = (e: TurkeyEntry) => {
    setEditId(e.id);
    setForm({ date: e.date, kind: e.kind, qty: e.qty, weight_kg: e.weight_kg, amount: e.amount, category: e.category || 'علف', note: e.note });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cats = useMemo(() => Object.entries(s?.expenses_by_category || {}).sort((a, b) => b[1] - a[1]), [s]);
  const profitTone = (v: number) => (v >= 0 ? 'text-emerald-600' : 'text-red-600');

  return (
    <div className="space-y-4" dir="rtl">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bird className="text-amber-600" size={24} />
          <div>
            <h1 className="text-xl font-bold text-gray-900">الديوك الرومي</h1>
            <p className="text-xs text-gray-500">الفلوس من خزنة المصنع: كل شراء أو مصروف أو بيع بيتسجّل لوحده في «المصروفات والإيرادات» باسم «ديوك رومي»، والديوك العايشة بتتحسب من أصول المصنع</p>
          </div>
        </div>
        <button onClick={load} className="p-2 rounded-lg hover:bg-gray-100" title="تحديث"><RefreshCw size={18} /></button>
      </div>

      {s && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label="عايشين دلوقتي" value={n(s.alive)} sub={`اتشرى ${n(s.bought)} · نفق ${n(s.dead)} · اتباع ${n(s.sold)}`} />
            <Stat label="نسبة النافق" value={`${n(s.mortality_pct, 1)}٪`} tone={s.mortality_pct > 5 ? 'text-red-600' : 'text-gray-900'} />
            <Stat label="اتصرف لحد دلوقتي" value={`${n(s.total_cost)} ج`} sub={`شراء ${n(s.purchase_cost)} + مصاريف ${n(s.expenses)}`} />
            <Stat label="تكلفة الديك الواحد" value={`${n(s.cost_per_survivor)} ج`} sub="كل المصاريف ÷ اللي عايشين واللي اتباعوا" />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label="البيع" value={`${n(s.revenue)} ج`} sub={s.sold ? `متوسط ${n(s.avg_price_per_bird)} ج للديك${s.sold_kg ? ` · ${n(s.avg_price_per_kg, 1)} ج للكيلو` : ''}` : 'لسه ما اتباعش'} />
            <Stat label="مكسب اللي اتباع" value={`${n(s.profit_on_sold)} ج`} tone={profitTone(s.profit_on_sold)} sub={`تكلفتهم ${n(s.cost_of_sold)} ج`} />
            <Stat label="الفلوس: داخل − خارج" value={`${n(s.cash_profit)} ج`} tone={profitTone(s.cash_profit)} sub={s.alive ? `ولسه في الديوك ${n(s.remaining_cost)} ج تكلفة` : undefined} />
            <Stat label="تبيع الباقي بكام علشان تقفل" value={s.alive ? `${n(s.breakeven_per_remaining)} ج` : '—'} sub={s.alive ? 'للديك، علشان ترجّع كل اللي اتصرف' : undefined} />
          </div>
          {cats.length > 0 && (
            <div className="bg-white rounded-xl border border-gray-200 p-3">
              <div className="text-xs font-semibold text-gray-600 mb-2">المصاريف حسب النوع</div>
              <div className="flex flex-wrap gap-2">
                {cats.map(([c, v]) => (
                  <span key={c} className="text-xs bg-amber-50 text-amber-800 rounded-full px-3 py-1">{c}: {n(v)} ج ({s.expenses ? n((v / s.expenses) * 100) : 0}٪)</span>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <div className="bg-white rounded-xl border border-gray-200 p-4">
        <div className="text-sm font-bold text-gray-800 mb-3">{editId ? 'تعديل حركة' : 'حركة جديدة'}</div>
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3 items-end">
          <div>
            <label className={lc}>النوع</label>
            <select className={ic} value={form.kind} onChange={e => set('kind', e.target.value)}>
              {KINDS.map(k => <option key={k}>{k}</option>)}
            </select>
          </div>
          <div>
            <label className={lc}>التاريخ</label>
            <input type="date" className={ic} value={form.date} onChange={e => set('date', e.target.value)} />
          </div>
          {form.kind === 'مصروف' && (
            <div>
              <label className={lc}>نوع المصروف</label>
              <select className={ic} value={form.category} onChange={e => set('category', e.target.value)}>
                {CATS.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
          )}
          {needsQty && (
            <div>
              <label className={lc}>العدد</label>
              <input type="number" min="0" className={ic} value={form.qty || ''} onChange={e => set('qty', e.target.value)} />
            </div>
          )}
          {form.kind === 'بيع' && (
            <div>
              <label className={lc}>الوزن كيلو (اختياري)</label>
              <input type="number" min="0" step="0.1" className={ic} value={form.weight_kg || ''} onChange={e => set('weight_kg', e.target.value)} />
            </div>
          )}
          {needsAmount && (
            <div>
              <label className={lc}>{form.kind === 'بيع' ? 'المبلغ اللي اتقبض' : 'المبلغ'}</label>
              <input type="number" min="0" className={ic} value={form.amount || ''} onChange={e => set('amount', e.target.value)} />
            </div>
          )}
          <div className="col-span-2 md:col-span-2">
            <label className={lc}>ملاحظة</label>
            <input className={ic} value={form.note} onChange={e => set('note', e.target.value)} />
          </div>
          <div className="col-span-2 md:col-span-6 flex gap-2">
            <button onClick={save} disabled={saving} className="flex items-center gap-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg px-4 py-2">
              <Plus size={16} /> {editId ? 'حفظ التعديل' : 'سجّل'}
            </button>
            {editId && <button onClick={() => { setEditId(null); setForm(blank()); }} className="text-sm text-gray-600 px-3">إلغاء</button>}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-gray-600 text-xs">
            <tr>
              <th className="p-2 text-right">التاريخ</th><th className="p-2 text-right">النوع</th><th className="p-2 text-right">العدد</th>
              <th className="p-2 text-right">الوزن</th><th className="p-2 text-right">المبلغ</th><th className="p-2 text-right">التفاصيل</th><th className="p-2"></th>
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan={7} className="p-6 text-center text-gray-400">بيحمّل...</td></tr>}
            {!loading && entries.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-gray-400">لسه مفيش حركات — ابدأ بتسجيل الشراء</td></tr>}
            {[...entries].reverse().map(e => (
              <tr key={e.id} className="border-t border-gray-100">
                <td className="p-2 whitespace-nowrap">{e.date}</td>
                <td className="p-2"><span className={`text-xs rounded-full px-2 py-0.5 ${KIND_STYLE[e.kind]}`}>{e.kind}</span></td>
                <td className="p-2">{e.qty ? n(e.qty) : '—'}</td>
                <td className="p-2">{e.weight_kg ? `${n(e.weight_kg, 1)} ك` : '—'}</td>
                <td className="p-2 font-semibold">{e.amount ? `${n(e.amount)} ج` : '—'}</td>
                <td className="p-2 text-gray-500">{[e.category, e.note].filter(Boolean).join(' — ')}</td>
                <td className="p-2 whitespace-nowrap">
                  {confirmDel === e.id ? (
                    <span className="text-xs">متأكد؟ <button onClick={() => remove(e.id)} className="text-red-600 font-semibold mx-1">امسح</button><button onClick={() => setConfirmDel(null)} className="text-gray-500">لا</button></span>
                  ) : (
                    <>
                      <button onClick={() => startEdit(e)} className="p-1 text-gray-500 hover:text-blue-600"><Edit2 size={15} /></button>
                      <button onClick={() => setConfirmDel(e.id)} className="p-1 text-gray-500 hover:text-red-600"><Trash2 size={15} /></button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
