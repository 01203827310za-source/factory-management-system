import { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { notificationsApi } from '../services/api';
import { useToast } from './Toast';

// Turns phone notifications on for THIS browser (Web Push). Shown on the dashboard.
type State = 'loading' | 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on';

const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

function keyToBytes(base64: string): Uint8Array {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

export default function NotificationsCard() {
  const toast = useToast();
  const [state, setState] = useState<State>('loading');
  const [busy, setBusy] = useState(false);
  const [hour, setHour] = useState(10);

  useEffect(() => {
    (async () => {
      if (!supported()) { setState(isIos() && !isStandalone() ? 'ios-install' : 'unsupported'); return; }
      if (Notification.permission === 'denied') { setState('denied'); return; }
      const reg = await navigator.serviceWorker.getRegistration('/');
      const sub = await reg?.pushManager.getSubscription();
      setState(sub ? 'on' : 'off');
    })().catch(() => setState('off'));
  }, []);

  const turnOn = async () => {
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { setState(perm === 'denied' ? 'denied' : 'off'); return; }
      const { key, daily_hour } = await notificationsApi.publicKey();
      setHour(daily_hour);
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription()
        ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(key) as BufferSource });
      await notificationsApi.subscribe(sub.toJSON());
      setState('on');
      await notificationsApi.test();
      toast('success', 'الإشعارات اتفعلت — هيوصلك إشعار تجربة دلوقتي');
    } catch (e: unknown) {
      toast('error', e instanceof Error ? e.message : 'ما قدرناش نفعّل الإشعارات');
    } finally { setBusy(false); }
  };

  const turnOff = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration('/');
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await notificationsApi.unsubscribe(sub.endpoint); await sub.unsubscribe(); }
      setState('off');
      toast('success', 'الإشعارات اتقفلت على الجهاز ده');
    } catch (e: unknown) {
      toast('error', e instanceof Error ? e.message : 'خطأ');
    } finally { setBusy(false); }
  };

  const test = async () => {
    setBusy(true);
    try {
      const { sent } = await notificationsApi.test();
      toast(sent ? 'success' : 'error', sent ? 'اتبعت إشعار تجربة' : 'مفيش جهاز مفعّل عليه الإشعارات');
    } finally { setBusy(false); }
  };

  if (state === 'loading') return null;

  return (
    <div className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center gap-3 ${state === 'on' ? 'bg-emerald-50 border-emerald-200' : 'bg-blue-50 border-blue-200'}`}>
      <div className="flex items-start gap-3 flex-1 min-w-0">
        {state === 'on' ? <Bell className="text-emerald-600 shrink-0" size={22} /> : <BellOff className="text-blue-600 shrink-0" size={22} />}
        <div className="min-w-0">
          <p className="font-bold text-gray-800 text-sm">
            {state === 'on' ? 'الإشعارات شغالة على الجهاز ده' : 'فعّل إشعارات المصنع على الموبايل'}
          </p>
          <p className="text-xs text-gray-600 mt-0.5">
            {state === 'ios-install' ? 'على الآيفون: افتح السيستم من Safari ← زرار المشاركة ← "إضافة إلى الشاشة الرئيسية"، وافتحه من الأيقونة وفعّل من هنا.'
              : state === 'unsupported' ? 'المتصفح ده مش بيدعم الإشعارات — افتح السيستم من Chrome على الموبايل.'
              : state === 'denied' ? 'الإشعارات مقفولة للموقع ده من إعدادات المتصفح — افتحها من علامة القفل جنب العنوان ← الأذونات ← الإشعارات.'
              : `كل يوم الساعة ${hour} الصبح: الأوردرات اللي في التجهيز ونصايح المخزون، وتنبيه أول ما موديل يقرب يخلص.`}
          </p>
        </div>
      </div>
      {state === 'off' && (
        <button onClick={turnOn} disabled={busy} className="px-4 py-2 text-sm bg-[#1e3a5f] text-white rounded-lg hover:bg-[#16304d] disabled:opacity-50 shrink-0">
          {busy ? '...' : '🔔 فعّل الإشعارات'}
        </button>
      )}
      {state === 'on' && (
        <div className="flex gap-2 shrink-0">
          <button onClick={test} disabled={busy} className="px-3 py-1.5 text-sm border border-emerald-300 text-emerald-700 rounded-lg hover:bg-emerald-100 disabled:opacity-50">جرّب</button>
          <button onClick={turnOff} disabled={busy} className="px-3 py-1.5 text-sm border border-gray-300 text-gray-600 rounded-lg hover:bg-gray-50 disabled:opacity-50">اقفل</button>
        </div>
      )}
    </div>
  );
}
