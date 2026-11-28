import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, Link } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  Calendar,
  Home,
  MessageCircle,
  User,
} from 'lucide-react';
import { BrandLogo } from '../components/brand/BrandLogo';
import { useConfig } from '../context/ConfigContext';
import { apiFetch } from '../lib/api';

const MEMBER_NAV = [
  { to: '/app', label: 'Início', icon: Home, end: true },
  { to: '/app/conteudos', label: 'Conteúdos', icon: BookOpen, end: false },
  { to: '/app/mentorias', label: 'Mentorias', icon: Calendar, end: false },
  { to: '/app/contato', label: 'Contato', icon: MessageCircle, end: false },
  { to: '/app/perfil', label: 'Perfil', icon: User, end: false },
];

export function MemberLayout() {
  const { config } = useConfig();
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    let active = true;
    apiFetch<{ notifications: Array<{ read_at: string | null }> }>('/api/member/notifications')
      .then((res) => {
        if (!active) return;
        setUnreadCount(res.notifications.filter((n) => !n.read_at).length);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-dvh overflow-x-clip bg-[#FAF8F5] text-[#1F1722] md:flex">
      {/* Desktop subtle side rail */}
      <aside className="hidden md:sticky md:top-0 md:flex md:h-dvh md:w-64 md:shrink-0 md:flex-col md:border-r md:border-[#E8E1D9] md:bg-white md:px-4 md:py-6">
        <div className="mb-8 px-2">
          <Link to="/app" className="inline-block">
            <BrandLogo variant={config?.logoVariant ?? 'transparent'} size="md" />
          </Link>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto">
          {MEMBER_NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex min-h-[46px] items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-[#F4ECF6] text-[#3E0049] font-semibold'
                    : 'text-[#594E5C] hover:bg-[#FAF6F1] hover:text-[#1F1722]'
                }`
              }
            >
              <Icon className="h-[18px] w-[18px]" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto border-t border-[#EFEAE4] pt-4">
          <Link
            to="/app/notificacoes"
            className="flex min-h-[44px] items-center justify-between rounded-xl px-3.5 text-sm font-medium text-[#594E5C] hover:bg-[#FAF6F1]"
          >
            <span className="flex items-center gap-3">
              <Bell className="h-[18px] w-[18px]" />
              Notificações
            </span>
            {unreadCount > 0 && (
              <span className="rounded-full bg-[#3E0049] px-2 py-0.5 text-[11px] font-bold text-white">
                {unreadCount}
              </span>
            )}
          </Link>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Bar */}
        <header className="sticky top-0 z-30 border-b border-[#E8E1D9] bg-white/95 backdrop-blur-md pt-safe md:hidden">
          <div className="flex h-14 items-center justify-between px-4">
            <Link to="/app" className="flex items-center">
              <BrandLogo variant="transparent" size="sm" />
            </Link>
            <Link
              to="/app/notificacoes"
              aria-label="Notificações"
              className="relative flex h-11 w-11 items-center justify-center rounded-xl text-[#3E0049] hover:bg-[#F4ECF6]"
            >
              <Bell className="h-5 w-5" />
              {unreadCount > 0 && (
                <span className="absolute right-2 top-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#C98C0E] px-1 text-[10px] font-bold text-white">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-5 bottom-nav-spacer md:px-8 md:py-8 md:pb-10">
          <Outlet />
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation (5 exact required items) */}
      <nav
        aria-label="Navegação da área de membros"
        className="fixed inset-x-0 bottom-0 z-40 border-t-[1.5px] border-[#D4C4D8] bg-white/95 backdrop-blur-md pb-[max(0.85rem,env(safe-area-inset-bottom))] pt-1 shadow-[0_-4px_18px_rgba(41,0,49,0.08)] md:hidden"
      >
        <div className="grid grid-cols-5">
          {MEMBER_NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex min-h-[58px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] transition-colors ${
                  isActive
                    ? 'text-[#3E0049] font-semibold'
                    : 'text-[#746978] font-medium'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={`flex h-7 w-11 items-center justify-center rounded-full transition-colors ${
                      isActive ? 'bg-[#F4ECF6]' : ''
                    }`}
                  >
                    <Icon
                      className={`h-[19px] w-[19px] ${
                        isActive ? 'text-[#3E0049]' : 'text-[#746978]'
                      }`}
                    />
                  </span>
                  <span className="truncate">{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
