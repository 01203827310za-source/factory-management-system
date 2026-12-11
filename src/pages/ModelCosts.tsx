import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Save } from 'lucide-react';
import { modelCostsApi, type CostParts, type ModelCostRow, type Overhead } from '../services/api';
import { useToast } from '../components/Toast';
import { useAuth } from '../contexts/AuthContext';

const fmt = (n: number, d = 0) => n.toLocaleString('ar-EG', { maximumFractionDigits: d });
const FIELDS: { key: keyof CostParts; label: string; hint: string; step: string }[] = [
  { key: 'kg_per_piece', label: 'قماش للقطعة (كيلو)', hint: 'من القصات اللي فاتت', step: '0.01' },
  { key: 'fabric_price_per_kg', label: 'سعر كيلو القماش', hint: 'متوسط مشتريات القماش', step: '1' },
  { key: 'labor', label: 'مصنعية (قص + خياطة)', hint: '', step: '1' },
  { key: 'printing', label: 'طباعة / تطريز', hint: '', step: '1' },
  { key: 'accessories', label: 'إكسسوار (سوست، أكياس، تيكت)', hint: '', step: '1' },
  { key: 'other', label: 'حاجات تانية', hint: '', step: '1' },
];
const total = (p: CostParts) => Math.round((p.kg_per_piece * p.fabric_price_per_kg + p.labor + p.printing + p.accessories + p.other) * 100) / 100;

function ModelCard({ row, canEdit, onSaved, overhead }: { row: ModelCostRow; canEdit: boolean; onSaved: () => void; overhead: number | null }) {
  const toast = useToast();
  const start: CostParts = row.saved ?? row.suggested;
  const [parts, setParts] = useState<Record<keyof CostParts, string>>(() =>
    Object.fromEntries(FIELDS.map(f => [f.key, String(start[f.key] ?? 0)])) as Record<keyof CostParts, string>);
  const [saving, setSaving] = useState(false);
  const values = useMemo(() => Object.fromEntries(FIELDS.map(f => [f.key, Number(parts[f.key]) || 0])) as unknown as CostParts, [parts]);
  const t = total(values);
  const diff = row.card_cost !== null ? Math.round(t - row.card_cost) : null;

  const save = async (apply: boolean) => {
    setSaving(true);
    try {
      await modelCostsApi.save(row.code, { ...values, apply_to_stock: apply });
      toast('success', apply ? `اتحفظت واتطبقت على مخزون ${row.name}: ${fmt(t, 2)} ج` : 'اتحفظت التكلفة');
      onSaved();
    } catch (e: unknown) { toast('error', e instanceof Error ? e.message : 'خطأ في الحفظ'); }
    finally { setSaving(false); }
  };

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-bold text-gray-800">{row.name} <span className="text-xs text-gray-400 font-normal">{row.code}</span></h3>
          <p className="text-xs text-gray-500 mt-0.5">
            {row.saved ? `محفوظة ${row.saved.updated_at}${row.saved.updated_by ? ` — ${row.saved.updated_by}` : ''}` : 'لسه ما اتحفظتش — القماش مقترح، والباقي اكتبه'}
          </p>
        </div>
        <div className="text-left shrink-0">
          <p className="text-[11px] text-gray-500">تكلفة القطعة</p>
          <p className="text-xl font-bold text-[#1e3a5f]">{fmt(t, 2)} ج</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {FIELDS.map(f => (
          <label key={f.key} className="block">
            <span className="text-xs text-gray-600">{f.label}</span>
            <input type="number" inputMode="decimal" min="0" step={f.step} value={parts[f.key]} disabled={!canEdit}
              onChange={e => setParts(p => ({ ...p, [f.key]: e.target.value }))}
              className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:bg-gray-50" />
            {f.hint && <span className="text-[10px] text-gray-400">
              {f.hint}{f.key === 'kg_per_piece' && row.suggested.kg_basis.pieces ? ` (${fmt(row.suggested.kg_basis.kg, 1)} كيلو لـ ${fmt(row.suggested.kg_basis.pieces)} قطعة)` : ''}
              {' — '}المقترح {fmt(row.suggested[f.key], 2)}
            </span>}
          </label>
        ))}
      </div>

      <div className="text-xs text-gray-600 bg-gray-50 rounded-lg px-3 py-2">
        قماش {fmt(values.kg_per_piece * values.fabric_price_per_kg, 2)} + مصنعية {fmt(values.labor)} + طباعة {fmt(values.printing)} + إكسسوار {fmt(values.accessories)}{values.other ? ` + تانية ${fmt(values.other)}` : ''}
        <span className="block mt-1">
          التكلفة على كروت المخزون دلوقتي: <b>{row.card_cost !== null ? `${fmt(row.card_cost)} ج` : row.card_costs.map(c => fmt(c)).join(' / ') + ' ج (مختلفة بين الألوان)'}</b>
          {diff !== null && diff !== 0 && <span className={diff > 0 ? 'text-red-600' : 'text-emerald-700'}> — الحقيقية {diff > 0 ? 'أعلى' : 'أقل'} بـ {fmt(Math.abs(diff))} ج</span>}
        </span>
        {overhead !== null && <span className="block mt-1 text-[#1e3a5f]">+ مصاريف التشغيل {fmt(overhead)} ج = <b>{fmt(Math.round(t + overhead))} ج</b> — ده أقل سعر يغطي القطعة</span>}
      </div>

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <button onClick={() => save(true)} disabled={saving} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm bg-[#1e3a5f] text-white rounded-lg hover:bg-[#16304d] disabled:opacity-50">
            <Save size={14} /> احفظ وطبّق على المخزون
          </button>
          <button onClick={() => save(false)} disabled={saving} className="px-3 py-1.5 text-sm border border-gray-300 text-gray-600 rounded-lg hover:bg-gray-50 disabled:opacity-50">
            احفظ بس
          </button>
        </div>
      )}
    </div>
  );
}

export default function ModelCosts() {
  const toast = useToast();
  const { can } = useAuth();
  const [rows, setRows] = useState<ModelCostRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const [overhead, setOverhead] = useState<Overhead | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [list, oh] = await Promise.all([modelCostsApi.list(), modelCostsApi.overhead().catch(() => null)]);
      setRows(list); setOverhead(oh); setVersion(v => v + 1);
    }
    catch (e: unknown) { toast('error', e instanceof Error ? e.message : 'خطأ في التحميل'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">💰 تكلفة الموديلات</h1>
          <p className="text-sm text-gray-500">تكلفة القطعة الحقيقية من قماش ومصنعية وطباعة وإكسسوار</p>
        </div>
        <button onClick={load} disabled={loading} className="p-2 text-gray-500 hover:bg-gray-100 rounded-lg" title="تحديث">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>
      {overhead && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-bold text-gray-800 text-sm">مصاريف التشغيل على القطعة</p>
              <p className="text-xs text-gray-600 mt-0.5">إيجار ومرتبات ومواصلات وإعلانات وغيره — آخر {fmt(overhead.days)} يوم: {fmt(overhead.expenses)} ج ÷ {fmt(overhead.pieces)} قطعة اتباعت (بعد المرتجع)</p>
            </div>
            <p className="text-2xl font-bold text-[#1e3a5f] shrink-0">{overhead.per_piece !== null ? `${fmt(overhead.per_piece)} ج` : '—'}</p>
          </div>
          {overhead.top.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2">
              {overhead.top.map(t => <span key={t.statement} className="text-[11px] bg-white border border-blue-100 rounded px-2 py-0.5 text-gray-600">{t.statement}: {fmt(t.amount)}</span>)}
            </div>
          )}
          <p className="text-[11px] text-gray-500 mt-2">بيتحسب لوحده كل يوم من المصروفات. مش بيدخل في تكلفة القطعة على المخزون (عشان المصروف ما يتحسبش مرتين) — بس لازم السعر يغطيه. المرتبات اللي مش متسجلة في المصروفات مش محسوبة.</p>
        </div>
      )}
      <p className="text-xs text-gray-500 leading-relaxed bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
        المقترح بس للقماش: الكيلو من القصات اللي فاتت، وسعره من مشتريات القماش. المصنعية والطباعة والإكسسوار اكتبهم إنت — مش متسجلين في السيستم بالقطعة. «احفظ وطبّق» بيغيّر تكلفة القطعة على كل ألوان الموديل في المخزون، فالربح يتحسب صح من دلوقتي — الأوردرات اللي اتشحنت قبل كده بتفضل بتكلفتها القديمة.
      </p>
      {loading && !rows.length ? <p className="text-center text-gray-400 py-10">جاري التحميل...</p> : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {rows.map(r => <ModelCard key={`${r.code}-${version}`} row={r} canEdit={can('model_prod.edit')} onSaved={load} overhead={overhead?.per_piece ?? null} />)}
        </div>
      )}
    </div>
  );
}
