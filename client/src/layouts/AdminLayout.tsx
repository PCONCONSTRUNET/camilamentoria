import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  CreditCard,
  FileCheck2,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Package,
  Repeat,
  Settings,
  Users,
  Video,
  Wallet,
} from 'lucide-react';
import { BrandLogo } from '../components/brand/BrandLogo';
import { useAuth } from '../context/AuthContext';
import { BottomSheet } from '../components/ui/BottomSheet';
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

const ADMIN_NAV = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/clientes', label: 'Clientes', icon: Users, end: false },
  { to: '/admin/assinaturas', label: 'Assinaturas', icon: Repeat, end: false },
  { to: '/admin/mentorias', label: 'Agenda 1:1', icon: Calendar, end: false },
  { to: '/admin/certificados', label: 'Certificados', icon: Award, end: false },
  { to: '/admin/produtos', label: 'Pacotes & Cursos', icon: Package, end: false },
  { to: '/admin/conteudos', label: 'Conteúdos', icon: BookOpen, end: false },
  { to: '/admin/financeiro', label: 'Financeiro', icon: CreditCard, end: false },
  { to: '/admin/notificacoes', label: 'Notificações', icon: Bell, end: false, isNotifications: true as const },
  { to: '/admin/avisos', label: 'Avisos', icon: Megaphone, end: false },
  { to: '/admin/auditoria', label: 'Auditoria', icon: FileCheck2, end: false },
  { to: '/admin/configuracoes', label: 'Configurações', icon: Settings, end: false },
  {
    to: '/admin/configuracoes?integracao=google',
    label: 'Google Meet',
    icon: Video,
    end: false,
    integrationKey: 'google' as const,
  },
  {
    to: '/admin/gateways',
    label: 'Gateway de Pagamento',
    icon: Wallet,
    end: false,
    integrationKey: 'gateway' as const,
  },
];

const MOBILE_QUICK_NAV = [
  { to: '/admin', label: 'Painel', icon: BarChart3, end: true },
  { to: '/admin/clientes', label: 'Clientes', icon: Users, end: false },
  { to: '/admin/mentorias', label: 'Agenda', icon: Calendar, end: false },
  { to: '/admin/financeiro', label: 'Financeiro', icon: CreditCard, end: false },
];

export function AdminLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [integrations, setIntegrations] = useState<SidebarIntegrations | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  useEffect(() => {
    apiFetch<{
      integrations: SidebarIntegrations;
      unreadNotificationsCount?: number;
    }>('/api/admin/dashboard')
      .then((res) => {
        setIntegrations(res.integrations);
        setUnreadNotifications(res.unreadNotificationsCount ?? 0);
      })
      .catch(() => {
        // Silent in sidebar if unavailable
      });
  }, [location.pathname]);

  const google = integrations?.google;
  const activeGw =
    integrations?.gateways.find((x) => x.name === 'mercadopago') ?? integrations?.gateways[0];

  async function handleLogout() {
    await logout();
    navigate('/admin/login');
  }

  return (
    <div className="min-h-dvh bg-[#FAF8F5] text-[#1F1722] lg:flex">
      {/* Desktop Admin Sidebar */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-[#D4C4D8] lg:bg-white lg:px-4 lg:py-5">
        <div className="mb-6 flex items-center justify-between px-2">
          <Link to="/admin">
            <BrandLogo variant="transparent" size="sm" />
          </Link>
          <span className="rounded-full bg-[#FBF4E3] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#9A6306]">
            Admin
          </span>
        </div>

        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
          {ADMIN_NAV.map((item) => {
            const Icon = item.icon;
            const dotConnected =
              item.integrationKey === 'google'
                ? Boolean(google?.connected)
                : item.integrationKey === 'gateway'
                  ? Boolean(activeGw?.configured)
                  : null;
            return (
              <NavLink
                key={item.to}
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
                {'isNotifications' in item && item.isNotifications && unreadNotifications > 0 && (
                  <span className="rounded-full bg-[#C98C0E] px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                    {unreadNotifications > 99 ? '99+' : unreadNotifications}
                  </span>
                )}
              </NavLink>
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
            <Link to="/admin" className="relative z-10 flex items-center gap-2">
              <BrandLogo variant="transparent" size="sm" />
              <span className="rounded-full bg-[#FBF4E3]/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#9A6306]">
                Admin
              </span>
            </Link>
            <div className="relative z-10 flex items-center gap-1.5">
              <Link
                to="/admin/notificacoes"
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
          <Outlet />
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
        onClose={() => setMenuOpen(false)}
        title="Painel Administrativo"
        subtitle={user?.email}
      >
        <div className="grid grid-cols-2 gap-2.5">
          {ADMIN_NAV.map((item) => {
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

        <button
          type="button"
          onClick={handleLogout}
          className="mt-4 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-[#F2CAD0] bg-[#FDF0F2] text-sm font-semibold text-[#9E2A3B]"
        >
          <LogOut className="h-4 w-4" />
          Encerrar sessão administrativa
        </button>
      </BottomSheet>
    </div>
  );
}
