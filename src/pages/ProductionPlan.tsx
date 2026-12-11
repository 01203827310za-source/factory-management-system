import { useEffect, useState } from 'react';
import { RefreshCw, Scissors } from 'lucide-react';
import { productionPlanApi, type ProductionPlan as Plan, type PlanLine } from '../services/api';
import { useToast } from '../components/Toast';

const fmt = (n: number) => n.toLocaleString('ar-EG');
const WINDOWS = [7, 14, 30];
const COVERS = [14, 21, 30];

function coverText(l: PlanLine) {
  if (l.cover_days === null) return '—';
  if (l.cover_days === 0) return l.available > 0 ? 'أقل من يوم' : 'خلص';
  return `${fmt(l.cover_days)} يوم`;
}
function coverClass(l: PlanLine) {
  if (l.cover_days === null) return 'text-gray-400';
  if (l.cover_days <= 3) return 'text-red-600 font-bold';
  if (l.cover_days <= 10) return 'text-amber-600 font-bold';
  return 'text-gray-700';
}

export default function ProductionPlan() {
  const toast = useToast();
  const [windowDays, setWindowDays] = useState(14);
  const [coverDays, setCoverDays] = useState(21);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try { setPlan(await productionPlanApi.get(windowDays, coverDays)); }
    catch (e: unknown) { toast('error', e instanceof Error ? e.message : 'خطأ في التحميل'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [windowDays, coverDays]);

  const Select = ({ label, value, options, unit, onChange }: { label: string; value: number; options: number[]; unit: string; onChange: (v: number) => void }) => (
    <label className="flex items-center gap-2 text-sm text-gray-600">
      {label}
      <select value={value} onChange={e => onChange(Number(e.target.value))}
        className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400">
        {options.map(o => <option key={o} value={o}>{fmt(o)} {unit}</option>)}
      </select>
    </label>
  );

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">✂️ خطة الإنتاج</h1>
          <p className="text-sm text-gray-500">تقص إيه وكام من كل لون، على حسب سرعة البيع والمخزن المتاح</p>
        </div>
        <button onClick={load} disabled={loading} className="p-2 text-gray-500 hover:bg-gray-100 rounded-lg" title="تحديث">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="bg-white border border-gray-200 rounded-xl p-4 flex flex-wrap gap-4 items-center">
        <Select label="احسب على البيع في آخر" value={windowDays} options={WINDOWS} unit="يوم" onChange={setWindowDays} />
        <Select label="والمخزن يكفي" value={coverDays} options={COVERS} unit="يوم" onChange={setCoverDays} />
      </div>

      {plan && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-center">
              <p className="text-[11px] text-blue-600">محتاج تقص</p>
              <p className="text-xl font-bold text-blue-700">{fmt(plan.total_to_cut)} قطعة</p>
              <p className="text-[10px] text-blue-500">{fmt(plan.total_to_cut / 4)} سرية</p>
            </div>
            <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 text-center">
              <p className="text-[11px] text-gray-600">البيع محسوب من</p>
              <p className="text-sm font-bold text-gray-800 mt-1">آخر {fmt(plan.window_days)} يوم</p>
              <p className="text-[10px] text-gray-500">بعد طرح المرتجعات</p>
            </div>
          </div>

          <p className="text-xs text-gray-500 leading-relaxed">
            لكل لون: سرعة البيع في اليوم × {fmt(plan.cover_days)} يوم + الأوردرات المستنية − المتاح دلوقتي، ومقرّبة لسرية كاملة.
            الحسبة على اللي اتباع، مش اللي هيتباع — لو جاي موسم أو إعلان كبير زوّد عليها.
          </p>

          {plan.fabric.length > 0 && (
            <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-200">
                <h3 className="font-bold text-gray-800">🧵 القماش اللي التشغيلة دي محتاجاه</h3>
                <p className="text-[11px] text-gray-500">كيلو القطعة من «تكلفة الموديلات» لو محفوظ، وإلا متوسط القصات اللي فاتت</p>
              </div>
              <table className="w-full text-sm table-fixed">
                <thead>
                  <tr className="text-[11px] text-gray-500">
                    <th className="text-right font-normal px-3 py-1.5">اللون</th>
                    <th className="text-center font-normal py-1.5">محتاج</th>
                    <th className="text-center font-normal py-1.5">في المخزن</th>
                    <th className="text-center font-normal py-1.5">اشتري</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.fabric.map(f => (
                    <tr key={f.color} className="border-t border-gray-100">
                      <td className="px-3 py-2 font-medium text-gray-800">{f.color}</td>
                      <td className="text-center py-2">{fmt(f.needed_kg)} ك</td>
                      <td className="text-center py-2 text-gray-600">{fmt(f.available_kg)} ك</td>
                      <td className="text-center py-2">{f.short_kg > 0
                        ? <span className="inline-block px-2 py-0.5 rounded-lg bg-red-50 text-red-700 font-bold">{fmt(f.short_kg)} ك</span>
                        : <span className="text-emerald-600 text-xs">كفاية ✓</span>}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-gray-200 bg-gray-50 font-bold">
                    <td className="px-3 py-2">الإجمالي</td>
                    <td className="text-center py-2">{fmt(Math.round(plan.fabric.reduce((n, f) => n + f.needed_kg, 0)))} ك</td>
                    <td className="text-center py-2">{fmt(Math.round(plan.fabric.reduce((n, f) => n + f.available_kg, 0)))} ك</td>
                    <td className="text-center py-2 text-red-700">{fmt(Math.round(plan.fabric.reduce((n, f) => n + f.short_kg, 0)))} ك</td>
                  </tr>
                </tbody>
              </table>
              {plan.models_without_kg.length > 0 && (
                <p className="text-[11px] text-amber-700 px-4 py-2 border-t border-gray-100">مش محسوب: {plan.models_without_kg.join('، ')} — اكتب كيلو القطعة في «تكلفة الموديلات»</p>
              )}
            </div>
          )}

          {plan.models.length === 0 && <p className="text-center text-gray-400 py-10">مفيش بيع في الفترة دي</p>}

          <div className="space-y-4">
            {plan.models.map(m => (
              <div key={m.code} className="bg-white border border-gray-200 rounded-xl overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 bg-gray-50 border-b border-gray-200">
                  <h3 className="font-bold text-gray-800">{m.name} <span className="text-xs text-gray-400 font-normal">{m.code}</span></h3>
                  {m.to_cut > 0
                    ? <span className="inline-flex items-center gap-1 text-sm font-bold text-blue-700"><Scissors size={14} /> {fmt(m.to_cut)} قطعة{m.fabric_kg > 0 && <span className="text-[11px] font-normal text-gray-500">≈ {fmt(m.fabric_kg)} ك قماش</span>}</span>
                    : <span className="text-xs text-emerald-600">كفاية ✓</span>}
                </div>
                <table className="w-full text-sm table-fixed">
                  <thead>
                    <tr className="text-[11px] text-gray-500">
                      <th className="text-right font-normal px-3 py-1.5 w-[22%]">اللون</th>
                      <th className="text-center font-normal py-1.5">اتباع</th>
                      <th className="text-center font-normal py-1.5">المتاح</th>
                      <th className="text-center font-normal py-1.5">يكفي</th>
                      <th className="text-center font-normal py-1.5 w-[22%]">قص</th>
                    </tr>
                  </thead>
                  <tbody>
                    {m.lines.map(l => (
                      <tr key={l.key} className="border-t border-gray-100">
                        <td className="px-3 py-2 font-medium text-gray-800 truncate">{l.color || '—'}</td>
                        <td className="text-center py-2 text-gray-700">
                          {fmt(l.net)}
                          {l.returned > 0 && <span className="block text-[10px] text-gray-400">رجع {fmt(l.returned)}</span>}
                        </td>
                        <td className="text-center py-2 text-gray-700">
                          {fmt(l.available)}
                          {l.pending > 0 && <span className="block text-[10px] text-red-500">ناقص {fmt(l.pending)}</span>}
                        </td>
                        <td className={`text-center py-2 ${coverClass(l)}`}>{coverText(l)}</td>
                        <td className="text-center py-2">
                          {l.to_cut > 0
                            ? <span className="inline-block min-w-[3rem] px-2 py-0.5 rounded-lg bg-blue-50 text-blue-700 font-bold">{fmt(l.to_cut)}</span>
                            : <span className="text-gray-300">—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>

          {plan.idle.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
              <h3 className="font-bold text-amber-800 text-sm mb-1">💡 واقف — ما تقصش منه، ركّز تبيعه</h3>
              <p className="text-xs text-amber-700 mb-3">ما اتباعش منه ولا قطعة في آخر {fmt(plan.window_days)} يوم</p>
              <div className="flex flex-wrap gap-2">
                {plan.idle.map(l => (
                  <span key={l.key} className="text-xs bg-white border border-amber-200 rounded-lg px-2.5 py-1 text-gray-700">
                    {l.name} {l.color} — <b>{fmt(l.available)}</b> قطعة{l.unit_cost ? ` ≈ ${fmt(Math.round(l.available * l.unit_cost))} ج` : ''}
                  </span>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
