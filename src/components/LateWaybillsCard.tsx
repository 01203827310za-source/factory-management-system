import { useEffect, useState } from 'react';
import { Truck } from 'lucide-react';
import { lateWaybillsApi, type LateWaybill } from '../services/api';

// Dashboard: orders with the courier whose money is late. Hidden when there are none.
const fmt = (n: number) => n.toLocaleString('ar-EG');

export default function LateWaybillsCard() {
  const [items, setItems] = useState<LateWaybill[]>([]);
  const [after, setAfter] = useState(10);
  useEffect(() => {
    lateWaybillsApi.list().then(r => { setItems(r.items); setAfter(r.after_days); }).catch(() => undefined);
  }, []);
  if (!items.length) return null;
  const total = items.reduce((n, i) => n + i.due, 0);
  return (
    <div className="rounded-xl border border-orange-200 bg-orange-50 p-4 space-y-2">
      <div className="flex items-center gap-2">
        <Truck className="text-orange-600 shrink-0" size={20} />
        <p className="font-bold text-gray-800 text-sm">{fmt(items.length)} بوليصة متأخرة عند شركة الشحن — {fmt(total)} ج</p>
      </div>
      <p className="text-xs text-gray-600">اتشحنت من {fmt(after)} أيام أو أكتر وفلوسها لسه ما وصلتش — اسأل شركة الشحن عليها قبل ما ترجع مرتجع.</p>
      <div className="space-y-1.5">
        {items.slice(0, 8).map(i => (
          <div key={i.sale_id} className="flex items-center justify-between gap-2 bg-white rounded-lg px-3 py-2 text-sm border border-orange-100">
            <div className="min-w-0">
              <p className="font-medium text-gray-800 truncate">{i.order_number} — {i.client}</p>
              <p className="text-[11px] text-gray-500">بوليصة {i.shipping_number || '—'} • اتشحنت {i.shipped_on}</p>
            </div>
            <div className="text-left shrink-0">
              <p className="font-bold text-orange-700">{fmt(i.due)} ج</p>
              <p className="text-[11px] text-red-600">بقاله {fmt(i.days)} يوم</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
