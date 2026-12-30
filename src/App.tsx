import { useCallback, useEffect, useState } from 'react';
import type { Page } from './types';
import Sidebar from './components/Sidebar';
import { ToastProvider } from './components/Toast';
import Dashboard from './pages/Dashboard';
import Sales from './pages/Sales';
import Customers from './pages/Customers';
import ProductionPlan from './pages/ProductionPlan';
import ModelCosts from './pages/ModelCosts';
import CatalogAdmin from './pages/CatalogAdmin';
import PublicCatalog from './pages/PublicCatalog';
import Expenses from './pages/Expenses';
import ReadyStock from './pages/ReadyStock';
import FabricWarehouse from './pages/FabricWarehouse';
import Accessories from './pages/Accessories';
import Cutting from './pages/Cutting';
import ModelProduction from './pages/ModelProduction';
import ClientAccounts from './pages/ClientAccounts';
import Debts from './pages/Debts';
import UsersPage from './pages/Users';
import FixedAssets from './pages/FixedAssets';
import Turkey from './pages/Turkey';
import FinancialCenter from './pages/FinancialCenter';
import Reports from './pages/Reports';
import Login from './pages/Login';
import Payroll from './pages/Payroll';
import AuditLog from './pages/AuditLog';
import AiAssistant from './pages/AiAssistant';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { Menu, LogOut, User, ChevronDown, KeyRound, Lock, Home, CalendarDays, Plus, Check } from 'lucide-react';
import { authApi } from './services/api';
import { useToast } from './components/Toast';
import Modal from './components/Modal';
import { SeasonProvider, useSeason } from './contexts/SeasonContext';

type ExtendedPage = Page | 'users' | 'accessDenied';

function getPageFromHash(): ExtendedPage {
  if (typeof window === 'undefined') return 'dashboard';
  const hash = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  switch (hash) {
    case 'sales': return 'sales';
    case 'customers': return 'customers';
    case 'catalog-admin': return 'catalogAdmin';
    case 'expenses': return 'expenses';
    case 'ready-stock': return 'readyStock';
    case 'fabric': return 'fabric';
    case 'accessories': return 'accessories';
    case 'cutting': return 'cutting';
    case 'model-prod': return 'modelProd';
    case 'production-plan': return 'productionPlan';
    case 'model-costs': return 'modelCosts';
    case 'client-accounts': return 'clientAccts';
    case 'debts': return 'debts';
    case 'financial-center': return 'financialCenter';
    case 'fixed-assets': return 'fixedAssets';
    case 'turkey': return 'turkey';
    case 'reports': return 'reports';
    case 'payroll': return 'payroll';
    case 'audit-log': return 'auditLog';
    case 'ai-assistant': return 'aiAssistant';
    case 'users': return 'users';
    case 'access-denied':
    case 'accessdenied':
    case '403': return 'accessDenied';
    default: return 'dashboard';
  }
}

function toHash(page: ExtendedPage) {
  switch (page) {
    case 'readyStock': return '#ready-stock';
    case 'modelProd': return '#model-prod';
    case 'productionPlan': return '#production-plan';
    case 'modelCosts': return '#model-costs';
    case 'catalogAdmin': return '#catalog-admin';
    case 'clientAccts': return '#client-accounts';
    case 'financialCenter': return '#financial-center';
    case 'fixedAssets': return '#fixed-assets';
    case 'turkey': return '#turkey';
    case 'auditLog': return '#audit-log';
    case 'aiAssistant': return '#ai-assistant';
    case 'accessDenied': return '#access-denied';
    case 'users': return '#users';
    default: return `#${page}`;
  }
}

const FIRST_ALLOWED_PAGE_ORDER: ExtendedPage[] = [
  'dashboard',
  'fabric',
  'readyStock',
  'cutting',
  'modelProd',
  'productionPlan',
  'modelCosts',
  'sales',
  'customers',
  'catalogAdmin',
  'expenses',
  'debts',
  'clientAccts',
  'accessories',
  'fixedAssets',
  'turkey',
  'reports',
  'users',
  'aiAssistant',
  'financialCenter',
  'payroll',
  'auditLog',
];

function hasExplicitHash() {
  return typeof window !== 'undefined' && window.location.hash.replace(/^#\/?/, '').trim().length > 0;
}

function pagePermission(page: ExtendedPage) {
  const permissions: Partial<Record<ExtendedPage, string>> = {
    dashboard: 'dashboard.view',
    sales: 'sales.view',
    customers: 'sales.view',
    catalogAdmin: 'sales.view',
    expenses: 'expenses.view',
    readyStock: 'ready_stock.view',
    fabric: 'fabric.view',
    accessories: 'accessories.view',
    cutting: 'cutting.view',
    modelProd: 'model_prod.view',
    productionPlan: 'model_prod.view',
    modelCosts: 'model_prod.view',
    clientAccts: 'client_accounts.view',
    debts: 'debts.view',
    financialCenter: 'financial_center.view',
    fixedAssets: 'assets.view',
    turkey: 'assets.view',
    reports: 'reports.view',
    payroll: 'payroll.view',
    auditLog: 'audit_log.view',
    aiAssistant: 'ai_assistant.view',
    users: 'users.view',
  };
  return permissions[page];
}

function findFirstAllowedPage(can: (permission: string) => boolean): ExtendedPage | null {
  return FIRST_ALLOWED_PAGE_ORDER.find(page => {
    const permission = pagePermission(page);
    return !!permission && can(permission);
  }) ?? null;
}

function PageRenderer({ page }: { page: ExtendedPage }) {
  switch (page) {
    case 'dashboard': return <Dashboard />;
    case 'sales': return <Sales />;
    case 'customers': return <Customers />;
    case 'catalogAdmin': return <CatalogAdmin />;
    case 'expenses': return <Expenses />;
    case 'readyStock': return <ReadyStock />;
    case 'fabric': return <FabricWarehouse />;
    case 'accessories': return <Accessories />;
    case 'cutting': return <Cutting />;
    case 'modelProd': return <ModelProduction />;
    case 'productionPlan': return <ProductionPlan />;
    case 'modelCosts': return <ModelCosts />;
    case 'clientAccts': return <ClientAccounts />;
    case 'debts': return <Debts />;
    case 'financialCenter': return <FinancialCenter />;
    case 'fixedAssets': return <FixedAssets />;
    case 'turkey': return <Turkey />;
    case 'reports': return <Reports />;
    case 'payroll': return <Payroll />;
    case 'auditLog': return <AuditLog />;
    case 'aiAssistant': return <AiAssistant />;
    case 'users': return <UsersPage />;
    default: return <Dashboard />;
  }
}

function AccessDeniedScreen({
  onGoHome,
  onGoBack,
  message,
}: {
  onGoHome: () => void;
  onGoBack: () => void;
  message?: string;
}) {
  return (
    <div className="flex min-h-[65vh] items-center justify-center px-4">
      <div className="w-full max-w-xl rounded-3xl border border-gray-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-red-50 text-red-600">
          <Lock size={30} />
        </div>
        <h1 className="text-2xl font-bold text-gray-800">🔒 ليس لديك صلاحية للوصول لهذه الصفحة</h1>
        <p className="mt-3 text-sm leading-7 text-gray-600">{message ?? 'يرجى التواصل مع مدير النظام إذا كنت تحتاج هذه الصلاحية.'}</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <button
            onClick={onGoHome}
            className="flex items-center justify-center gap-2 rounded-xl bg-[#1e3a5f] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#16304d]"
          >
            <Home size={16} /> العودة للرئيسية
          </button>
          <button
            onClick={onGoBack}
            className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
          >
            رجوع
          </button>
        </div>
      </div>
    </div>
  );
}

function SeasonSelector() {
  const { seasons, currentSeason, currentSeasonId, switchSeason, createSeason, activateSeason, refreshSeasons } = useSeason();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', year: new Date().getFullYear(), type: '', activate: true });

  useEffect(() => {
    if (seasons.length === 0) refreshSeasons().catch(() => undefined);
  }, [refreshSeasons, seasons.length]);

  const handleCreate = async () => {
    if (!form.name.trim() || !form.year) {
      toast('error', 'اسم الموسم والسنة مطلوبان');
      return;
    }
    setSaving(true);
    try {
      const season = await createSeason(form);
      switchSeason(season.id);
      toast('success', `${season.name} created successfully. The new season is empty.`);
      setCreateOpen(false);
      setOpen(false);
      setForm({ name: '', year: new Date().getFullYear(), type: '', activate: true });
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'خطأ في إنشاء الموسم');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed top-4 left-4 z-30">
      <div className="relative">
        <button
          onClick={() => setOpen(!open)}
          className="flex min-w-44 items-center justify-between gap-3 rounded-xl bg-white px-3 py-2 text-sm shadow-md transition hover:bg-gray-50"
        >
          <span className="flex items-center gap-2 text-gray-700">
            <CalendarDays size={16} className="text-[#1e3a5f]" />
            <span className="text-right">
              <span className="block text-[10px] leading-3 text-gray-400">الموسم الحالي</span>
              <span className="block font-semibold text-gray-800">{currentSeason?.name ?? '...'}</span>
            </span>
          </span>
          <ChevronDown size={14} className="text-gray-400" />
        </button>

        {open && (
          <div className="absolute left-0 top-full mt-1 w-56 rounded-xl border border-gray-100 bg-white py-1 shadow-lg">
            {seasons.map(season => (
              <button
                key={season.id}
                onClick={() => { switchSeason(season.id); setOpen(false); }}
                className="flex w-full items-center gap-2 px-3 py-2 text-right text-sm text-gray-700 transition hover:bg-gray-50"
              >
                <Check size={15} className={season.id === currentSeasonId ? 'text-green-600' : 'text-transparent'} />
                <span className="flex-1">{season.name}</span>
                {season.is_active && <span className="rounded bg-green-50 px-1.5 py-0.5 text-[10px] text-green-700">Active</span>}
              </button>
            ))}
            <div className="my-1 border-t border-gray-100" />
            <button
              onClick={() => { setCreateOpen(true); setOpen(false); }}
              className="flex w-full items-center gap-2 px-3 py-2 text-sm font-semibold text-[#1e3a5f] transition hover:bg-gray-50"
            >
              <Plus size={15} /> إنشاء موسم جديد
            </button>
            {currentSeason && !currentSeason.is_active && (
              <button
                onClick={() => activateSeason(currentSeason.id).then(() => toast('success', 'تم تفعيل الموسم'))}
                className="flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 transition hover:bg-gray-50"
              >
                <Check size={15} /> تفعيل الموسم المحدد
              </button>
            )}
          </div>
        )}
      </div>

      <Modal isOpen={createOpen} onClose={() => setCreateOpen(false)} title="إنشاء موسم جديد">
        <div className="space-y-4 p-1">
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">Season Name</label>
            <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="w-full rounded-xl border border-gray-200 px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Year</label>
              <input type="number" value={form.year} onChange={e => setForm({ ...form, year: Number(e.target.value) })} className="w-full rounded-xl border border-gray-200 px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Type</label>
              <input value={form.type} onChange={e => setForm({ ...form, type: e.target.value })} className="w-full rounded-xl border border-gray-200 px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]" />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={form.activate} onChange={e => setForm({ ...form, activate: e.target.checked })} />
            Activate after creation
          </label>
          <div className="flex gap-3 pt-2">
            <button onClick={handleCreate} disabled={saving} className="flex-1 rounded-xl bg-[#1e3a5f] py-2.5 text-white transition hover:bg-[#16304d] disabled:opacity-60">
              {saving ? 'Saving...' : 'Create Season'}
            </button>
            <button onClick={() => setCreateOpen(false)} className="flex-1 rounded-xl border border-gray-200 py-2.5 transition hover:bg-gray-50">Cancel</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function AppContent() {
  const { user, isLoading, isAuthenticated, logout, isAdmin, can } = useAuth();
  const { currentSeasonId } = useSeason();
  const toast = useToast();
  const [currentPage, setCurrentPage] = useState<ExtendedPage>(() => getPageFromHash());
  const [previousPage, setPreviousPage] = useState<ExtendedPage>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [changePassModal, setChangePassModal] = useState(false);
  const [passForm, setPassForm] = useState({ current: '', next: '', confirm: '' });
  const [passLoading, setPassLoading] = useState(false);
  const permissionsLoading = isAuthenticated && !Array.isArray(user?.permissions);
  const authReady = !isLoading && !permissionsLoading;
  const firstAllowedPage = authReady && isAuthenticated ? findFirstAllowedPage(can) : null;
  const hasNoViewPermissions = authReady && isAuthenticated && !firstAllowedPage;
  const accessDeniedMessage = hasNoViewPermissions ? 'لم يقم مدير النظام بمنحك أي صلاحيات.' : undefined;

  const showAccessDenied = useCallback((fromPage?: ExtendedPage) => {
    setPreviousPage(prev => {
      const sourcePage = fromPage ?? currentPage;
      return sourcePage === 'accessDenied' ? prev : sourcePage;
    });
    setCurrentPage('accessDenied');
    if (window.location.hash !== '#access-denied') {
      window.location.hash = '#access-denied';
    }
  }, [currentPage]);

  useEffect(() => {
    if (!authReady || !isAuthenticated) return;

    const syncFromHash = () => {
      const shouldRedirectAfterLogin = sessionStorage.getItem('redirect_after_login') === '1';
      if (shouldRedirectAfterLogin) {
        sessionStorage.removeItem('redirect_after_login');
      }

      if (shouldRedirectAfterLogin || !hasExplicitHash()) {
        if (firstAllowedPage) {
          setPreviousPage(firstAllowedPage);
          setCurrentPage(firstAllowedPage);
          window.location.hash = toHash(firstAllowedPage);
        } else {
          showAccessDenied(currentPage);
        }
        return;
      }

      const hashPage = getPageFromHash();
      if (hashPage === 'accessDenied') {
        setCurrentPage('accessDenied');
        return;
      }

      const permission = pagePermission(hashPage);
      if (permission && can(permission)) {
        setCurrentPage(hashPage);
      } else {
        showAccessDenied(hashPage);
      }
    };

    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, [authReady, can, currentPage, firstAllowedPage, isAuthenticated, showAccessDenied]);

  useEffect(() => {
    const handleForbidden = (event: Event) => {
      if (!authReady || !isAuthenticated) return;

      const permission = (event as CustomEvent<{ permission?: string }>).detail?.permission;
      if (permission && !permission.endsWith('.view')) return;

      showAccessDenied(currentPage);
    };

    window.addEventListener('rbac-forbidden', handleForbidden);
    return () => window.removeEventListener('rbac-forbidden', handleForbidden);
  }, [authReady, currentPage, isAuthenticated, showAccessDenied]);

  const navigateToPage = (page: ExtendedPage) => {
    if (page === 'accessDenied' || !authReady) return;

    const permission = pagePermission(page);
    const hasAccess = !!permission && can(permission);

    if (!hasAccess) {
      showAccessDenied(currentPage);
      return;
    }

    setPreviousPage(currentPage === 'accessDenied' ? previousPage : currentPage);
    setCurrentPage(page);
    window.location.hash = toHash(page);
  };

  const handleGoHome = () => {
    if (firstAllowedPage) {
      navigateToPage(firstAllowedPage);
    } else {
      showAccessDenied(currentPage);
    }
  };

  const handleGoBack = () => {
    const fallbackPage = previousPage === 'accessDenied' ? firstAllowedPage ?? 'accessDenied' : previousPage;
    navigateToPage(fallbackPage);
  };

  const handleChangePassword = async () => {
    if (!passForm.next || !passForm.current) { toast('error', 'يرجى ملء جميع الحقول'); return; }
    if (passForm.next !== passForm.confirm) { toast('error', 'كلمة المرور الجديدة غير متطابقة'); return; }
    if (passForm.next.length < 6) { toast('error', 'كلمة المرور يجب أن تكون 6 أحرف على الأقل'); return; }
    setPassLoading(true);
    try {
      await authApi.changePassword(passForm.current, passForm.next);
      toast('success', 'تم تغيير كلمة المرور بنجاح');
      setChangePassModal(false);
      setPassForm({ current: '', next: '', confirm: '' });
    } catch (err: unknown) {
      toast('error', err instanceof Error ? err.message : 'خطأ');
    } finally {
      setPassLoading(false);
    }
  };

  // Loading screen
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0f2744] flex items-center justify-center">
        <div className="text-center text-white">
          <div className="w-12 h-12 border-4 border-white/30 border-t-white rounded-full animate-spin mx-auto mb-4" />
          <p>جارٍ التحميل...</p>
        </div>
      </div>
    );
  }

  // Login screen
  if (!isAuthenticated) return <Login />;

  const permission = pagePermission(currentPage);
  const hasAccess = currentPage === 'accessDenied' || (!!permission && can(permission));

  return (
    <div className="min-h-screen bg-gray-100" dir="rtl">
      <Sidebar
        currentPage={currentPage}
        onNavigate={page => navigateToPage(page as ExtendedPage)}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
        globalSearch={globalSearch}
        onSearchChange={setGlobalSearch}
        isAdmin={isAdmin}
        onUsersPage={() => navigateToPage('users')}
      />

      {/* Mobile header toggle */}
      <button
        onClick={() => setSidebarOpen(!sidebarOpen)}
        className="fixed top-4 right-4 z-30 lg:hidden p-2.5 bg-[#1e3a5f] text-white rounded-lg shadow-lg"
      >
        <Menu size={20} />
      </button>

      {/* User info bar - top left */}
      <div className="fixed top-4 left-1/2 -translate-x-1/2 z-30">
        <div className="relative">
          <button
            onClick={() => setUserMenuOpen(!userMenuOpen)}
            className="flex items-center gap-2 bg-white shadow-md rounded-xl px-3 py-2 text-sm hover:bg-gray-50 transition"
          >
            <div className="w-7 h-7 bg-[#1e3a5f] rounded-full flex items-center justify-center text-white text-xs font-bold">
              {user?.full_name?.[0] || 'U'}
            </div>
            <div className="text-right hidden sm:block">
              <div className="font-semibold text-gray-800 text-xs">{user?.full_name}</div>
              <div className="text-gray-400 text-xs">{user?.role === 'admin' ? 'مدير' : user?.role === 'manager' ? 'مشرف' : 'مشاهد'}</div>
            </div>
            <ChevronDown size={14} className="text-gray-400" />
          </button>

          {userMenuOpen && (
            <div className="absolute left-0 top-full mt-1 w-48 bg-white rounded-xl shadow-lg border border-gray-100 py-1 z-40">
              <div className="px-3 py-2 border-b border-gray-100">
                <div className="font-semibold text-gray-800 text-sm">{user?.full_name}</div>
                <div className="text-gray-400 text-xs">@{user?.username}</div>
              </div>
              <button
                onClick={() => { setChangePassModal(true); setUserMenuOpen(false); }}
                className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 transition"
              >
                <KeyRound size={15} /> تغيير كلمة المرور
              </button>
              {can('users.view') && (
                <button
                  onClick={() => { navigateToPage('users'); setUserMenuOpen(false); }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 transition"
                >
                  <User size={15} /> إدارة المستخدمين
                </button>
              )}
              <button
                onClick={() => { logout(); setUserMenuOpen(false); }}
                className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50 transition"
              >
                <LogOut size={15} /> تسجيل الخروج
              </button>
            </div>
          )}
        </div>
      </div>

      <SeasonSelector />

      {/* Main Content */}
      <main className="lg:mr-64 min-h-screen transition-all">
        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto pt-16 lg:pt-8">
          {hasAccess ? (
            currentPage === 'accessDenied' ? (
              <AccessDeniedScreen onGoHome={handleGoHome} onGoBack={handleGoBack} message={accessDeniedMessage} />
            ) : (
              <PageRenderer key={`${currentPage}-${currentSeasonId ?? 'none'}`} page={currentPage} />
            )
          ) : (
            <AccessDeniedScreen onGoHome={handleGoHome} onGoBack={handleGoBack} message={accessDeniedMessage} />
          )}
        </div>
      </main>

      {/* Change Password Modal */}
      <Modal isOpen={changePassModal} onClose={() => setChangePassModal(false)} title="تغيير كلمة المرور">
        <div className="space-y-4 p-1">
          {['current', 'next', 'confirm'].map((field) => (
            <div key={field}>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {field === 'current' ? 'كلمة المرور الحالية' : field === 'next' ? 'كلمة المرور الجديدة' : 'تأكيد كلمة المرور'}
              </label>
              <input
                type="password"
                value={passForm[field as keyof typeof passForm]}
                onChange={e => setPassForm({ ...passForm, [field]: e.target.value })}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
              />
            </div>
          ))}
          <div className="flex gap-3 pt-2">
            <button onClick={handleChangePassword} disabled={passLoading} className="flex-1 bg-[#1e3a5f] text-white py-2.5 rounded-xl hover:bg-[#16304d] transition disabled:opacity-60">
              {passLoading ? 'جارٍ الحفظ...' : 'تغيير'}
            </button>
            <button onClick={() => setChangePassModal(false)} className="flex-1 border border-gray-200 py-2.5 rounded-xl hover:bg-gray-50 transition">إلغاء</button>
          </div>
        </div>
      </Modal>

      {/* Click outside to close user menu */}
      {userMenuOpen && <div className="fixed inset-0 z-20" onClick={() => setUserMenuOpen(false)} />}
    </div>
  );
}

export default function App() {
  // The shops' catalog link (#catalog) opens without login.
  if (typeof window !== 'undefined' && /^#\/?catalog$/i.test(window.location.hash)) return <PublicCatalog />;
  return (
    <AuthProvider>
      <ToastProvider>
        <SeasonProvider>
          <AppContent />
        </SeasonProvider>
      </ToastProvider>
    </AuthProvider>
  );
}
