import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowUpDown,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  CreditCard,
  FileCheck2,
  GripVertical,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Package,
  Repeat,
  RotateCcw,
  Settings,
  Tag,
  Undo2,
  Users,
  Wallet,
} from 'lucide-react';
import { GoogleMeetIcon } from '../components/ui/BrandChannelIcon';
import { BrandLogo } from '../components/brand/BrandLogo';
import { SaleAlerts } from '../components/admin/SaleAlerts';
import { PageSkeleton } from '../components/ui/PageSkeleton';
import { useAuth } from '../context/AuthContext';
import { BottomSheet } from '../components/ui/BottomSheet';
import { PushOptInPrompt } from '../components/ui/PushOptInPrompt';
import { apiFetch } from '../lib/api';

interface SidebarIntegrations {
  google: {
    oauthAppConfigured: boolean;
    connected: boolean;
    googleEmail: string | null;
  };
  gateways: Array<{
    name: string;
    label: string;
    configured: boolean;
    mode: string;
  }>;
}

interface AdminNavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  end: boolean;
  isNotifications?: true;
  isRefunds?: true;
  integrationKey?: 'google' | 'gateway';
}

const ADMIN_NAV_ORDER_KEY = 'cim_admin_nav_order_v2';

const DEFAULT_ADMIN_NAV: AdminNavItem[] = [
  { to: '/studio-elo-7k9m', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/studio-elo-7k9m/clientes', label: 'Clientes', icon: Users, end: false },
  { to: '/studio-elo-7k9m/assinaturas', label: 'Assinaturas', icon: Repeat, end: false },
  { to: '/studio-elo-7k9m/mentorias', label: 'Agenda 1:1', icon: Calendar, end: false },
  { to: '/studio-elo-7k9m/certificados', label: 'Certificados', icon: Award, end: false },
  { to: '/studio-elo-7k9m/produtos', label: 'Pacotes & Cursos', icon: Package, end: false },
  { to: '/studio-elo-7k9m/cupons', label: 'Cupons', icon: Tag, end: false },
  { to: '/studio-elo-7k9m/conteudos', label: 'Conteúdos', icon: BookOpen, end: false },
  { to: '/studio-elo-7k9m/financeiro', label: 'Financeiro', icon: CreditCard, end: false },
  { to: '/studio-elo-7k9m/reembolsos', label: 'Reembolsos', icon: Undo2, end: false, isRefunds: true },
  { to: '/studio-elo-7k9m/notificacoes', label: 'Notificações', icon: Bell, end: false, isNotifications: true },
  { to: '/studio-elo-7k9m/avisos', label: 'Avisos', icon: Megaphone, end: false },
  { to: '/studio-elo-7k9m/auditoria', label: 'Auditoria', icon: FileCheck2, end: false },
  { to: '/studio-elo-7k9m/configuracoes', label: 'Configurações', icon: Settings, end: false },
  {
    to: '/studio-elo-7k9m/configuracoes?integracao=google',
    label: 'Google Meet',
    icon: ({ className }) => <GoogleMeetIcon size={17} className={className} />,
    end: false,
    integrationKey: 'google',
  },
  {
    to: '/studio-elo-7k9m/gateways',
    label: 'Gateway de Pagamento',
    icon: Wallet,
    end: false,
    integrationKey: 'gateway',
  },
];

const DEFAULT_ORDER = DEFAULT_ADMIN_NAV.map((item) => item.to);

function loadSavedNavOrder(): string[] {
  try {
    const raw = localStorage.getItem(ADMIN_NAV_ORDER_KEY);
    if (!raw) return DEFAULT_ORDER;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_ORDER;
    const validKeys = new Set(DEFAULT_ORDER);
    const cleaned = parsed.filter((k): k is string => typeof k === 'string' && validKeys.has(k));
    const missing = DEFAULT_ORDER.filter((k) => !cleaned.includes(k));
    return [...cleaned, ...missing];
  } catch {
    return DEFAULT_ORDER;
  }
}

const MOBILE_QUICK_NAV = [
  { to: '/studio-elo-7k9m', label: 'Painel', icon: BarChart3, end: true },
  { to: '/studio-elo-7k9m/clientes', label: 'Clientes', icon: Users, end: false },
  { to: '/studio-elo-7k9m/mentorias', label: 'Agenda', icon: Calendar, end: false },
  { to: '/studio-elo-7k9m/financeiro', label: 'Financeiro', icon: CreditCard, end: false },
];

export function AdminLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [integrations, setIntegrations] = useState<SidebarIntegrations | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [pendingRefundsCount, setPendingRefundsCount] = useState(0);
  const [navOrder, setNavOrder] = useState<string[]>(() => loadSavedNavOrder());
  const [reordering, setReordering] = useState(false);
  const [draggedKey, setDraggedKey] = useState<string | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);

  const orderedNav = useMemo(() => {
    const byKey = new Map(DEFAULT_ADMIN_NAV.map((item) => [item.to, item]));
    return navOrder
      .map((key) => byKey.get(key))
      .filter((item): item is AdminNavItem => Boolean(item));
  }, [navOrder]);

  function persistOrder(next: string[]) {
    setNavOrder(next);
    try {
      localStorage.setItem(ADMIN_NAV_ORDER_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage failures
    }
  }

  function moveNavItem(key: string, direction: -1 | 1) {
    const idx = navOrder.indexOf(key);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= navOrder.length) return;
    const next = [...navOrder];
    const [removed] = next.splice(idx, 1);
    next.splice(target, 0, removed);
    persistOrder(next);
  }

  function handleDrop(targetKey: string) {
    if (!draggedKey || draggedKey === targetKey) {
      setDraggedKey(null);
      setDragOverKey(null);
      return;
    }
    const fromIdx = navOrder.indexOf(draggedKey);
    const toIdx = navOrder.indexOf(targetKey);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...navOrder];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    persistOrder(next);
    setDraggedKey(null);
    setDragOverKey(null);
  }

  function resetNavOrder() {
    persistOrder(DEFAULT_ORDER);
  }

  const refreshDashboardNav = () => {
    apiFetch<{
      integrations: SidebarIntegrations;
      unreadNotificationsCount?: number;
      pendingRefundsCount?: number;
    }>('/api/admin/dashboard')
      .then((res) => {
        setIntegrations(res.integrations);
        setUnreadNotifications(res.unreadNotificationsCount ?? 0);
        setPendingRefundsCount(res.pendingRefundsCount ?? 0);
      })
      .catch(() => {
        // Silent in sidebar if unavailable
      });
  };

  useEffect(() => {
    refreshDashboardNav();
  }, [location.pathname]);

  useEffect(() => {
    function handleNotifSync(e: Event) {
      const detail = (e as CustomEvent<{ unreadCount?: number }>).detail;
      if (typeof detail?.unreadCount === 'number') {
        setUnreadNotifications(detail.unreadCount);
      }
    }
    function handleIntegrationsSync() {
      refreshDashboardNav();
    }
    window.addEventListener('cim:admin-notifications-updated', handleNotifSync);
    window.addEventListener('cim:admin-integrations-updated', handleIntegrationsSync);
    return () => {
      window.removeEventListener('cim:admin-notifications-updated', handleNotifSync);
      window.removeEventListener('cim:admin-integrations-updated', handleIntegrationsSync);
    };
  }, []);

  const google = integrations?.google;
  const activeGw =
    integrations?.gateways.find((x) => x.name === 'mercadopago') ?? integrations?.gateways[0];

  async function handleLogout() {
    await logout('admin');
    navigate('/studio-elo-7k9m/entrar');
  }

  return (
    <div className="min-h-dvh bg-[#FAF8F5] text-[#1F1722] lg:flex">
      {/* Desktop Admin Sidebar */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-[#D4C4D8] lg:bg-white lg:px-4 lg:py-5">
        <div className="mb-4 flex items-center justify-between px-2">
          <Link to="/studio-elo-7k9m">
            <BrandLogo variant="transparent" size="sm" />
          </Link>
          <span className="rounded-full bg-[#FBF4E3] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#9A6306]">
            Admin
          </span>
        </div>

        <div className="mb-2 flex items-center justify-between px-2">
          <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#746978]">
            Navegação
          </span>
          <div className="flex items-center gap-1">
            {reordering && (
              <button
                type="button"
                onClick={resetNavOrder}
                title="Restaurar ordem padrão"
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-[#665B69] hover:bg-[#FAF6F1] hover:text-[#3E0049]"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setReordering((prev) => !prev)}
              title="Reordenar abas do menu"
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                reordering
                  ? 'bg-[#3E0049] text-white'
                  : 'text-[#594E5C] hover:bg-[#F4ECF6] hover:text-[#3E0049]'
              }`}
            >
              {reordering ? (
                <>
                  <Check className="h-3 w-3" />
                  Concluir
                </>
              ) : (
                <>
                  <ArrowUpDown className="h-3 w-3" />
                  Reordenar
                </>
              )}
            </button>
          </div>
        </div>

        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
          {orderedNav.map((item, idx) => {
            const Icon = item.icon;
            const dotConnected =
              item.integrationKey === 'google'
                ? Boolean(google?.connected)
                : item.integrationKey === 'gateway'
                  ? Boolean(activeGw?.configured)
                  : null;
            const isOver = dragOverKey === item.to && draggedKey !== item.to;

            if (reordering) {
              return (
                <div
                  key={item.to}
                  draggable
                  onDragStart={() => setDraggedKey(item.to)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverKey(item.to);
                  }}
                  onDragLeave={() => setDragOverKey(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleDrop(item.to);
                  }}
                  onDragEnd={() => {
                    setDraggedKey(null);
                    setDragOverKey(null);
                  }}
                  className={`flex min-h-[40px] cursor-grab items-center justify-between gap-1.5 rounded-xl border px-2.5 text-sm font-medium transition ${
                    isOver
                      ? 'border-[#3E0049] bg-[#F4ECF6]'
                      : 'border-[#EAE2EC] bg-[#FCFBFD] text-[#3E0049]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <GripVertical className="h-4 w-4 shrink-0 text-[#9A8C9E]" />
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate text-xs font-semibold">{item.label}</span>
                  </span>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveNavItem(item.to, -1)}
                      aria-label={`Mover ${item.label} para cima`}
                      className="flex h-6 w-6 items-center justify-center rounded-md text-[#594E5C] hover:bg-white disabled:opacity-25"
                    >
                      <ChevronUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === orderedNav.length - 1}
                      onClick={() => moveNavItem(item.to, 1)}
                      aria-label={`Mover ${item.label} para baixo`}
                      className="flex h-6 w-6 items-center justify-center rounded-md text-[#594E5C] hover:bg-white disabled:opacity-25"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={item.to}
                draggable
                onDragStart={() => setDraggedKey(item.to)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverKey(item.to);
                }}
                onDragLeave={() => setDragOverKey(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  handleDrop(item.to);
                }}
                onDragEnd={() => {
                  setDraggedKey(null);
                  setDragOverKey(null);
                }}
                className={isOver ? 'rounded-xl ring-2 ring-[#3E0049]/40' : ''}
              >
                <NavLink
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => {
                    const selected =
                      item.integrationKey === 'google'
                        ? location.search.includes('integracao=google')
                        : isActive && !location.search.includes('integracao=');
                    return `flex min-h-[42px] items-center justify-between gap-2 rounded-xl px-3 text-sm font-medium transition-colors ${
                      selected
                        ? 'bg-[#3E0049] text-white'
                        : 'text-[#594E5C] hover:bg-[#FAF6F1] hover:text-[#1F1722]'
                    }`;
                  }}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <Icon className="h-[17px] w-[17px] shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {dotConnected !== null && (
                    <span
                      title={dotConnected ? 'Conectado / Ativo' : 'Pendente de configuração'}
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        dotConnected ? 'bg-[#1C6445]' : 'bg-[#C98C0E]'
                      }`}
                    />
                  )}
                  {item.isNotifications && unreadNotifications > 0 && (
                    <span className="rounded-full bg-[#C98C0E] px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                      {unreadNotifications > 99 ? '99+' : unreadNotifications}
                    </span>
                  )}
                  {item.isRefunds && pendingRefundsCount > 0 && (
                    <span className="rounded-full bg-[#9E2A3B] px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                      {pendingRefundsCount > 99 ? '99+' : pendingRefundsCount}
                    </span>
                  )}
                </NavLink>
              </div>
            );
          })}
        </nav>

        <div className="mt-3 border-t border-[#EFEAE4] pt-3">
          <p className="truncate px-3 text-xs font-semibold text-[#1F1722]">{user?.fullName}</p>
          <p className="truncate px-3 text-[11px] text-[#665B69]">{user?.email}</p>
          <button
            type="button"
            onClick={handleLogout}
            className="mt-2 flex min-h-[42px] w-full items-center gap-2 rounded-xl px-3 text-sm font-medium text-[#9E2A3B] hover:bg-[#FDF0F2]"
          >
            <LogOut className="h-4 w-4" />
            Sair do painel
          </button>
        </div>
      </aside>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-2 z-30 px-3 pt-safe lg:hidden">
          <div className="uv-glass-nav relative flex h-14 items-center justify-between overflow-hidden rounded-full px-3.5">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-8 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#A855F7] to-transparent opacity-90"
            />
            <span
              aria-hidden="true"
              className="uv-ray-beam pointer-events-none absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-transparent via-[#C084FC]/50 to-transparent blur-[2px]"
            />
            <Link to="/studio-elo-7k9m" className="relative z-10 flex items-center gap-2">
              <BrandLogo variant="transparent" size="sm" />
              <span className="rounded-full bg-[#FBF4E3]/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#9A6306]">
                Admin
              </span>
            </Link>
            <div className="relative z-10 flex items-center gap-1.5">
              <Link
                to="/studio-elo-7k9m/notificacoes"
                aria-label="Notificações"
                className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white/55 text-[#3E0049] backdrop-blur-sm transition hover:bg-white/80"
              >
                <Bell className="h-[18px] w-[18px]" />
                {unreadNotifications > 0 && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#C98C0E]" />
                )}
              </Link>
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label="Abrir menu administrativo"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-[#A855F7]/45 bg-white/65 text-[#3E0049] backdrop-blur-sm transition hover:bg-white/85"
              >
                <Menu className="h-[18px] w-[18px]" />
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-3.5 py-4 bottom-nav-spacer lg:px-8 lg:py-7 lg:pb-10">
          <Suspense fallback={<PageSkeleton variant="list" />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      {/* Floating Mobile Bottom Quick Bar */}
      <nav
        aria-label="Atalhos administrativos"
        className="fixed inset-x-3 bottom-2 z-40 pb-safe lg:hidden"
      >
        <div className="uv-glass-nav grid grid-cols-5 rounded-2xl px-1 py-1">
          {MOBILE_QUICK_NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] transition ${
                  isActive
                    ? 'bg-[#F4ECF6] font-semibold text-[#3E0049]'
                    : 'font-medium text-[#665B69]'
                }`
              }
            >
              <Icon className="h-[18px] w-[18px]" />
              <span className="truncate">{label}</span>
            </NavLink>
          ))}
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="relative flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-medium text-[#665B69]"
          >
            <Menu className="h-[18px] w-[18px]" />
            <span>Menu</span>
            {unreadNotifications > 0 && (
              <span className="absolute right-3 top-1.5 h-2 w-2 rounded-full bg-[#C98C0E]" />
            )}
          </button>
        </div>
      </nav>

      {/* Mobile Full Admin Navigation Sheet */}
      <BottomSheet
        open={menuOpen}
        onClose={() => {
          setMenuOpen(false);
          setReordering(false);
        }}
        title="Painel Administrativo"
        subtitle={user?.email}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#665B69]">
            {reordering ? 'Ajuste a ordem das abas' : 'Atalhos do painel'}
          </span>
          <div className="flex items-center gap-1.5">
            {reordering && (
              <button
                type="button"
                onClick={resetNavOrder}
                className="inline-flex items-center gap-1 rounded-full border border-[#DDD3C8] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#594E5C]"
              >
                <RotateCcw className="h-3 w-3" />
                Padrão
              </button>
            )}
            <button
              type="button"
              onClick={() => setReordering((prev) => !prev)}
              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                reordering
                  ? 'border-[#3E0049] bg-[#3E0049] text-white'
                  : 'border-[#DFD2E3] bg-[#FAF6FB] text-[#3E0049]'
              }`}
            >
              <ArrowUpDown className="h-3 w-3" />
              {reordering ? 'Concluir' : 'Reordenar abas'}
            </button>
          </div>
        </div>

        {reordering ? (
          <div className="space-y-1.5">
            {orderedNav.map((item, idx) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.to}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#EAE2EC] bg-[#FAF8FC] px-3 py-2"
                >
                  <span className="flex min-w-0 items-center gap-2.5 text-sm font-medium text-[#3E0049]">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveNavItem(item.to, -1)}
                      aria-label={`Subir ${item.label}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DFD2E3] bg-white text-[#3E0049] disabled:opacity-30"
                    >
                      <ChevronUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === orderedNav.length - 1}
                      onClick={() => moveNavItem(item.to, 1)}
                      aria-label={`Descer ${item.label}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DFD2E3] bg-white text-[#3E0049] disabled:opacity-30"
                    >
                      <ChevronDown className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {orderedNav.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) => {
                    const selected =
                      item.integrationKey === 'google'
                        ? location.search.includes('integracao=google')
                        : isActive && !location.search.includes('integracao=');
                    return `flex min-h-[52px] items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-sm font-medium transition-colors ${
                      selected
                        ? 'border-[#3E0049] bg-[#3E0049] text-white'
                        : 'border-[#E8E1D9] bg-[#FAF8F5] text-[#1F1722]'
                    }`;
                  }}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        )}

        <button
          type="button"
          onClick={handleLogout}
          className="mt-4 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-[#F2CAD0] bg-[#FDF0F2] text-sm font-semibold text-[#9E2A3B]"
        >
          <LogOut className="h-4 w-4" />
          Encerrar sessão administrativa
        </button>
      </BottomSheet>

      <SaleAlerts onChange={refreshDashboardNav} />
      <PushOptInPrompt portal="admin" user={user} />
    </div>
  );
}
