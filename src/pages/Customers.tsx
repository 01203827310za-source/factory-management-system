import { useEffect, useMemo, useState } from 'react';
import { MessageCircle, RefreshCw, Search, Star, PhoneCall, PackageCheck, Users } from 'lucide-react';
import { customersApi, type CustomerRow, type FeedbackRow } from '../services/api';
import { useToast } from '../components/Toast';
import { useAuth } from '../contexts/AuthContext';

// The messages that open in WhatsApp. Written the way the owner talks to the shops.
const REORDER_MSG = 'إيه الأخبار يا حبيبي ❤️\nما كلمتنيش من آخر أوردر، طمني عليك.\nإيه رأيك في الشغل؟ ولو فيه أي مشكلة أو ملاحظة، قولي عليها عشان نقدر نطور من نفسنا ❤️';
const FEEDBACK_MSG = 'أهلاً بحضرتك ❤️\nنتمنى تكون استلمت الأوردر بالسلامة.\n\nحابين نعرف رأيك في الأوردر من حيث الخامة، الجودة، المقاسات والتقفيل، وهل واجهتك أي مشكلة في أي قطعة أو في الأوردر بشكل عام؟\n\nلو فيه أي ملاحظة ياريت تبلغنا بيها بكل صراحة، رأيك يهمنا وهدفنا دايماً نطور من نفسنا ونكون عند حسن ظنكم ❤️\n\nشكراً لثقتك في BAX.';

const REORDER_STATUSES = ['اتبعتله', 'رد', 'طلب', 'مش مهتم'];
const FEEDBACK_STATUSES = ['اتبعتله', 'رأيه كويس', 'عنده مشكلة', 'ما ردش'];
const STATUS_STYLE: Record<string, string> = {
  'اتبعتله': 'bg-blue-50 text-blue-700 border-blue-200',
  'رد': 'bg-amber-50 text-amber-700 border-amber-200',
  'طلب': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'مش مهتم': 'bg-red-50 text-red-700 border-red-200',
  'رأيه كويس': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'عنده مشكلة': 'bg-red-50 text-red-700 border-red-200',
  'ما ردش': 'bg-gray-100 text-gray-600 border-gray-200',
};
const SEGMENT_LABEL: Record<CustomerRow['segment'], { label: string; cls: string }> = {
  active: { label: 'نشط', cls: 'bg-emerald-50 text-emerald-700' },
  followup: { label: 'محتاج متابعة', cls: 'bg-amber-50 text-amber-700' },
  dormant: { label: 'نايم', cls: 'bg-red-50 text-red-700' },
};

const fmt = (n: number) => n.toLocaleString('ar-EG');
// The factory's chats are on WhatsApp Business. On Android, open that app directly (package com.whatsapp.w4b);
// if it isn't installed Chrome falls back to wa.me. Elsewhere (PC, iPhone) wa.me is the only way.
const isAndroid = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
const waLink = (phone: string, text: string) => {
  const web = `https://wa.me/2${phone}?text=${encodeURIComponent(text)}`;
  if (!isAndroid) return web;
  return `intent://send?phone=2${phone}&text=${encodeURIComponent(text)}#Intent;scheme=whatsapp;package=com.whatsapp.w4b;S.browser_fallback_url=${encodeURIComponent(web)};end`;
};
type Tab = 'today' | 'feedback' | 'all';

function StatusPill({ status }: { status?: string }) {
  if (!status) return <span className="text-[11px] px-2 py-0.5 rounded-full border bg-white text-gray-400 border-gray-200">لسه</span>;
  return <span className={`text-[11px] px-2 py-0.5 rounded-full border ${STATUS_STYLE[status] ?? 'bg-gray-50 text-gray-600 border-gray-200'}`}>{status}</span>;
}

/** Status chips + optional note. Saving appends a follow-up row; nothing else changes. */
function FollowUp({ statuses, current, onSave, disabled }: {
  statuses: string[]; current?: string; disabled: boolean;
  onSave: (status: string, note: string) => Promise<void>;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!picked) return;
    setSaving(true);
    try { await onSave(picked, note); setPicked(null); setNote(''); }
    finally { setSaving(false); }
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {statuses.map(s => (
          <button key={s} disabled={disabled} onClick={() => setPicked(picked === s ? null : s)}
            className={`text-xs px-2.5 py-1 rounded-full border transition-colors disabled:opacity-40
              ${picked === s ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]' : current === s ? STATUS_STYLE[s] : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'}`}>
            {s}
          </button>
        ))}
      </div>
      {picked && (
        <div className="flex gap-2">
          <input value={note} onChange={e => setNote(e.target.value)} placeholder="ملاحظة (قال إيه؟ مشكلة؟ طلب إيه؟)"
            className="flex-1 border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
          <button onClick={save} disabled={saving} className="px-3 py-1.5 text-sm bg-[#1e3a5f] text-white rounded-lg hover:bg-[#16304d] disabled:opacity-50">
            {saving ? '...' : 'حفظ'}
          </button>
        </div>
      )}
    </div>
  );
}

function WhatsAppButton({ phone, text, onOpen }: { phone: string; text: string; onOpen?: () => void }) {
  return (
    <a href={waLink(phone, text)} target={isAndroid ? undefined : '_blank'} rel="noopener noreferrer" onClick={onOpen}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm bg-green-600 text-white rounded-lg hover:bg-green-700 shrink-0">
      <MessageCircle size={15} /> واتساب
    </a>
  );
}

function CustomerCard({ c, canWrite, onContact }: {
  c: CustomerRow; canWrite: boolean;
  onContact: (c: CustomerRow, status: string, note: string) => Promise<void>;
}) {
  const seg = SEGMENT_LABEL[c.segment];
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-bold text-gray-800 truncate">{c.name || 'بدون اسم'}</h3>
            {c.vip && <span className="inline-flex items-center gap-0.5 text-[11px] px-1.5 py-0.5 rounded bg-yellow-50 text-yellow-700 border border-yellow-200"><Star size={11} /> VIP</span>}
            <span className={`text-[11px] px-1.5 py-0.5 rounded ${seg.cls}`}>{seg.label}</span>
          </div>
          <p className="text-xs text-gray-500 mt-0.5" dir="ltr" style={{ textAlign: 'right' }}>{c.phone}</p>
        </div>
        <WhatsAppButton phone={c.phone} text={REORDER_MSG}
          onOpen={() => { if (canWrite && c.reorder?.status !== 'اتبعتله') onContact(c, 'اتبعتله', '').catch(() => undefined); }} />
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="bg-gray-50 rounded-lg py-1.5"><p className="text-[10px] text-gray-500">اشترى بـ</p><p className="text-sm font-bold text-gray-800">{fmt(c.total)}</p></div>
        <div className="bg-gray-50 rounded-lg py-1.5"><p className="text-[10px] text-gray-500">أوردرات</p><p className="text-sm font-bold text-gray-800">{fmt(c.orders)}</p></div>
        <div className="bg-gray-50 rounded-lg py-1.5"><p className="text-[10px] text-gray-500">آخر طلب من</p><p className="text-sm font-bold text-gray-800">{fmt(c.days_since)} يوم</p></div>
      </div>

      <div className="text-xs text-gray-600 space-y-1">
        {c.models && <p>بياخد: <span className="text-gray-800">{c.models}</span></p>}
        {c.returned_pieces > 0 && <p className="text-red-600">رجّع {fmt(c.returned_pieces)} قطعة قبل كده — اسأله ليه</p>}
        {c.at_courier > 0 && <p className="text-amber-700">عنده {fmt(c.at_courier)} بوليصة لسه عند شركة الشحن</p>}
      </div>

      <div className="flex items-center gap-2 text-xs text-gray-500">
        <span>آخر متابعة:</span><StatusPill status={c.reorder?.status} />
        {c.reorder && <span>{c.reorder.at}{c.reorder.by ? ` — ${c.reorder.by}` : ''}</span>}
      </div>
      {c.reorder?.note && <p className="text-xs bg-gray-50 border border-gray-100 rounded-lg px-2.5 py-1.5 text-gray-700">{c.reorder.note}</p>}

      {canWrite && <FollowUp statuses={REORDER_STATUSES} current={c.reorder?.status} disabled={false}
        onSave={(status, note) => onContact(c, status, note)} />}
    </div>
  );
}

function FeedbackCard({ f, canWrite, onFeedback }: {
  f: FeedbackRow; canWrite: boolean;
  onFeedback: (f: FeedbackRow, status: string, note: string) => Promise<void>;
}) {
  return (
    <div className={`bg-white border rounded-xl p-4 shadow-sm space-y-3 ${f.feedback ? 'border-gray-200 opacity-80' : 'border-emerald-200'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-bold text-gray-800 truncate">{f.name || 'بدون اسم'}</h3>
          <p className="text-xs text-gray-500 mt-0.5">أوردر {f.order_number} • {fmt(f.invoice_value)} ج • اتحصّل {f.collected_date}</p>
          {f.models && <p className="text-xs text-gray-600 mt-0.5">{f.models}</p>}
        </div>
        <WhatsAppButton phone={f.phone} text={FEEDBACK_MSG}
          onOpen={() => { if (canWrite && !f.feedback) onFeedback(f, 'اتبعتله', '').catch(() => undefined); }} />
      </div>
      <div className="flex items-center gap-2 text-xs text-gray-500">
        <span>رأيه:</span><StatusPill status={f.feedback?.status} />
        {f.feedback && <span>{f.feedback.at}{f.feedback.by ? ` — ${f.feedback.by}` : ''}</span>}
      </div>
      {f.feedback?.note && <p className="text-xs bg-gray-50 border border-gray-100 rounded-lg px-2.5 py-1.5 text-gray-700">{f.feedback.note}</p>}
      {canWrite && <FollowUp statuses={FEEDBACK_STATUSES} current={f.feedback?.status} disabled={false}
        onSave={(status, note) => onFeedback(f, status, note)} />}
    </div>
  );
}

export default function Customers() {
  const toast = useToast();
  const { can } = useAuth();
  const canWrite = can('sales.create');
  const [loading, setLoading] = useState(true);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [feedback, setFeedback] = useState<FeedbackRow[]>([]);
  const [tab, setTab] = useState<Tab>('today');
  const [search, setSearch] = useState('');
  const [segment, setSegment] = useState<'' | CustomerRow['segment'] | 'vip'>('');
  const [showAnswered, setShowAnswered] = useState(false);
  const [showSent, setShowSent] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await customersApi.list();
      setCustomers(data.customers);
      setFeedback(data.feedback);
    } catch (e: unknown) { toast('error', e instanceof Error ? e.message : 'خطأ في التحميل'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const recordReorder = async (c: CustomerRow, status: string, note: string) => {
    try {
      await customersApi.addContact({ phone: c.phone, kind: 'reorder', status, note });
      const today = new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);
      setCustomers(prev => prev.map(x => x.phone === c.phone ? { ...x, due_today: false, reorder: { status, note, at: today, by: '' } } : x));
      if (status !== 'اتبعتله' || note) toast('success', 'اتسجلت المتابعة');
    } catch (e: unknown) { toast('error', e instanceof Error ? e.message : 'خطأ في الحفظ'); throw e; }
  };
  const recordFeedback = async (f: FeedbackRow, status: string, note: string) => {
    try {
      await customersApi.addContact({ phone: f.phone, kind: 'feedback', sale_id: f.sale_id, status, note });
      const today = new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);
      setFeedback(prev => prev.map(x => x.sale_id === f.sale_id ? { ...x, feedback: { status, note, at: today, by: '' } } : x));
      if (status !== 'اتبعتله' || note) toast('success', 'اتسجل رأيه');
    } catch (e: unknown) { toast('error', e instanceof Error ? e.message : 'خطأ في الحفظ'); throw e; }
  };

  const dueToday = useMemo(() => customers.filter(c => c.due_today), [customers]);
  const waitingFeedback = useMemo(() => feedback.filter(f => !f.feedback), [feedback]);
  const sentReorder = useMemo(() => customers.filter(c => !c.due_today && c.reorder?.status === 'اتبعتله'), [customers]);
  const problems = useMemo(() => feedback.filter(f => f.feedback?.status === 'عنده مشكلة'), [feedback]);
  const counts = useMemo(() => ({
    active: customers.filter(c => c.segment === 'active').length,
    dormant: customers.filter(c => c.segment === 'dormant').length,
    dormantValue: customers.filter(c => c.segment === 'dormant').reduce((n, c) => n + c.total, 0),
  }), [customers]);

  const allFiltered = useMemo(() => {
    let r = customers;
    if (segment === 'vip') r = r.filter(c => c.vip);
    else if (segment) r = r.filter(c => c.segment === segment);
    if (search.trim()) {
      const q = search.trim();
      r = r.filter(c => c.name.includes(q) || c.phone.includes(q.replace(/\D/g, '') || q));
    }
    return r;
  }, [customers, segment, search]);

  const feedbackShown = showAnswered ? feedback.filter(f => f.feedback) : waitingFeedback;
  const todayShown = showSent ? sentReorder : dueToday;

  const tabs: { key: Tab; label: string; count: number; icon: React.ReactNode }[] = [
    { key: 'today', label: 'كلّم النهارده', count: dueToday.length, icon: <PhoneCall size={15} /> },
    { key: 'feedback', label: 'استلموا — خد رأيهم', count: waitingFeedback.length, icon: <PackageCheck size={15} /> },
    { key: 'all', label: 'كل العملاء', count: customers.length, icon: <Users size={15} /> },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">🤝 العملاء</h1>
          <p className="text-sm text-gray-500">المحلات بتتعمل لوحدها من الأوردرات — كلّمهم، خد رأيهم، وسجّل اللي قالوه</p>
        </div>
        <button onClick={load} disabled={loading} className="p-2 text-gray-500 hover:bg-gray-100 rounded-lg" title="تحديث">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-center">
          <p className="text-[11px] text-blue-600">محلات تتكلم النهارده</p>
          <p className="text-lg font-bold text-blue-700">{fmt(dueToday.length)}</p>
        </div>
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-center">
          <p className="text-[11px] text-emerald-600">استلموا ومستنيين رأيهم</p>
          <p className="text-lg font-bold text-emerald-700">{fmt(waitingFeedback.length)}</p>
        </div>
        <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 text-center">
          <p className="text-[11px] text-gray-600">نشط (آخر أسبوعين)</p>
          <p className="text-lg font-bold text-gray-800">{fmt(counts.active)}</p>
        </div>
        <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-center">
          <p className="text-[11px] text-red-600">نايم (+45 يوم)</p>
          <p className="text-lg font-bold text-red-700">{fmt(counts.dormant)}</p>
          <p className="text-[10px] text-red-500">اشتروا قبل كده بـ {fmt(counts.dormantValue)}</p>
        </div>
      </div>

      {problems.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">
          ⚠️ {fmt(problems.length)} عميل قالوا عندهم مشكلة في آخر شهر — {problems.slice(0, 3).map(p => `${p.name}${p.feedback?.note ? `: ${p.feedback.note}` : ''}`).join(' • ')}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {tabs.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg whitespace-nowrap border
              ${tab === t.key ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]' : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'}`}>
            {t.icon} {t.label}
            <span className={`text-[11px] px-1.5 rounded-full ${tab === t.key ? 'bg-white/20' : 'bg-gray-100'}`}>{fmt(t.count)}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-center text-gray-400 py-10">جاري التحميل...</p>
      ) : tab === 'today' ? (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-gray-500">{showSent
              ? 'اللي اتبعتلهم ولسه ما ردوش — لما يرد سجّل قال إيه.'
              : 'محلات ما طلبتش من أسبوعين أو أكتر ومفيش ليها بوليصة عند شركة الشحن — مترتبة من اللي اشترى أكتر. دوس واتساب والرسالة تتفتح جاهزة، والمحل يتشال من القايمة على طول.'}</p>
            <label className="flex items-center gap-1.5 text-xs text-gray-600 whitespace-nowrap">
              <input type="checkbox" checked={showSent} onChange={e => setShowSent(e.target.checked)} /> اللي اتبعتلهم ({fmt(sentReorder.length)})
            </label>
          </div>
          {todayShown.length === 0
            ? <p className="text-center text-gray-400 py-10">{showSent ? 'مفيش حد مستني رد' : 'مفيش حد محتاج يتكلم النهارده 👌'}</p>
            : <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{todayShown.map(c => <CustomerCard key={c.phone} c={c} canWrite={canWrite} onContact={recordReorder} />)}</div>}
        </>
      ) : tab === 'feedback' ? (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-gray-500">{showAnswered ? 'اللي اتبعتلهم — لما يرد سجّل رأيه.' : 'أي أوردر اتشحن وفلوسه اتحصلت في آخر 30 يوم بيظهر هنا لوحده. دوس واتساب، والعميل يتشال من القايمة على طول.'}</p>
            <label className="flex items-center gap-1.5 text-xs text-gray-600 whitespace-nowrap">
              <input type="checkbox" checked={showAnswered} onChange={e => setShowAnswered(e.target.checked)} /> اللي اتبعتلهم ({fmt(feedback.length - waitingFeedback.length)})
            </label>
          </div>
          {feedbackShown.length === 0
            ? <p className="text-center text-gray-400 py-10">مفيش حد مستني رأيه دلوقتي 👌</p>
            : <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{feedbackShown.map(f => <FeedbackCard key={f.sale_id} f={f} canWrite={canWrite} onFeedback={recordFeedback} />)}</div>}
        </>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="بحث بالاسم أو الرقم..."
                className="w-full pr-10 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
            </div>
            <select value={segment} onChange={e => setSegment(e.target.value as typeof segment)}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400">
              <option value="">كل العملاء</option>
              <option value="vip">⭐ VIP</option>
              <option value="active">نشط</option>
              <option value="followup">محتاج متابعة</option>
              <option value="dormant">نايم</option>
            </select>
          </div>
          <p className="text-xs text-gray-500">{fmt(allFiltered.length)} عميل • مترتبين من اللي اشترى أكتر</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{allFiltered.map(c => <CustomerCard key={c.phone} c={c} canWrite={canWrite} onContact={recordReorder} />)}</div>
        </>
      )}
    </div>
  );
}
