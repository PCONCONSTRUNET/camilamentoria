import React, { Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, Outlet, Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  Calendar,
  Check,
  CheckCheck,
  ChevronRight,
  Home,
  Megaphone,
  MessageCircle,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/brand/BrandLogo';
import { FloatingNavbar } from '../components/ui/FloatingNavbar';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { PageSkeleton } from '../components/ui/PageSkeleton';
import { PushOptInPrompt } from '../components/ui/PushOptInPrompt';
import { useAuth } from '../context/AuthContext';
import { useConfig } from '../context/ConfigContext';
import { useToast } from '../context/ToastContext';
import { apiFetch, ApiError, formatDateTimeSp } from '../lib/api';
import { useBodyScrollLock } from '../lib/scrollLock';

const MEMBER_NAV = [
  { to: '/app', label: 'Início', icon: Home, end: true },
  { to: '/app/conteudos', label: 'Conteúdos', icon: BookOpen, end: false },
  { to: '/app/mentorias', label: 'Mentorias', icon: Calendar, end: false },
  { to: '/app/contato', label: 'Contato', icon: MessageCircle, end: false },
  { to: '/app/perfil', label: 'Perfil', icon: User, end: false },
];

interface MemberNotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  link_url: string | null;
  read_at: string | null;
  created_at: string;
}

export function MemberLayout() {
  const { user } = useAuth();
  const { config } = useConfig();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [notifications, setNotifications] = useState<MemberNotificationItem[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [loadingNotifs, setLoadingNotifs] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);

  useBodyScrollLock(notifOpen);

  useEffect(() => {
    if (!notifOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setNotifOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [notifOpen]);

  const unreadCount = notifications.filter((n) => !n.read_at).length;

  async function loadNotifications() {
    if (notifications.length === 0) setLoadingNotifs(true);
    try {
      const res = await apiFetch<{ notifications: MemberNotificationItem[] }>(
        '/api/member/notifications',
      );
      setNotifications(res.notifications);
    } catch {
      // ignore transient error
    } finally {
      setLoadingNotifs(false);
    }
  }

  useEffect(() => {
    void loadNotifications();
    const onSync = () => void loadNotifications();
    window.addEventListener('cim:member-notifications-updated', onSync);
    return () => window.removeEventListener('cim:member-notifications-updated', onSync);
  }, []);

  function openNotificationsModal() {
    setNotifOpen(true);
    void loadNotifications();
  }

  async function markOneRead(id: string) {
    try {
      await apiFetch(`/api/member/notifications/${id}/read`, { method: 'POST' });
      const ts = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read_at: n.read_at || ts } : n)),
      );
    } catch {
      // ignore silently
    }
  }

  async function markAllRead() {
    setMarkingAll(true);
    try {
      await apiFetch('/api/member/notifications/read-all', { method: 'POST' });
      const ts = new Date().toISOString();
      setNotifications((prev) => prev.map((n) => ({ ...n, read_at: n.read_at || ts })));
      showToast('Todas as notificações marcadas como lidas.', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao marcar como lidas.', 'error');
    } finally {
      setMarkingAll(false);
    }
  }

  async function handleOpenNotification(item: MemberNotificationItem) {
    if (!item.read_at) {
      await markOneRead(item.id);
    }
    setNotifOpen(false);
    if (item.link_url) {
      navigate(item.link_url);
    }
  }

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
          <button
            type="button"
            onClick={openNotificationsModal}
            className="flex min-h-[44px] w-full items-center justify-between rounded-xl px-3.5 text-sm font-medium text-[#594E5C] transition hover:bg-[#FAF6F1] hover:text-[#1F1722]"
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
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Floating Ultraviolet Frosted Glass Navbar */}
        <FloatingNavbar className="md:hidden">
          <Link to="/app" className="relative z-10 flex items-center">
            <BrandLogo variant="transparent" size="sm" />
          </Link>
          <div className="relative z-10 flex items-center gap-2">
            <button
              type="button"
              onClick={openNotificationsModal}
              aria-label="Notificações"
              aria-expanded={notifOpen}
              className="relative flex h-10 w-10 items-center justify-center rounded-full border border-[#A855F7]/50 bg-white/65 text-[#3E0049] shadow-[0_0_12px_rgba(168,85,247,0.2)] backdrop-blur-md transition hover:border-[#7E22CE] hover:bg-white/85 active:scale-95"
            >
              <Bell className="h-5 w-5" />
              {unreadCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#C98C0E] px-1 text-[10px] font-bold text-white shadow-xs">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
          </div>
        </FloatingNavbar>

        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-5 bottom-nav-spacer md:px-8 md:py-8 md:pb-10">
          <Suspense fallback={<PageSkeleton variant="list" />}>
            <Outlet />
          </Suspense>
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

      {/* Top-Anchored Floating Notifications Panel right below Navbar */}
      {notifOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="animate-backdrop-in fixed inset-0 z-[90] flex items-start justify-center bg-[#1E0F24]/50 px-3 pt-[calc(5.2rem+env(safe-area-inset-top,0px))] backdrop-blur-[2px] sm:px-6 md:justify-start md:pl-[17rem] md:pt-5"
            role="dialog"
            aria-modal="true"
            aria-label="Notificações"
            onClick={(e) => {
              if (e.target === e.currentTarget) setNotifOpen(false);
            }}
          >
            <div className="animate-fade-slide flex max-h-[78dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-[#DFD2E3] bg-white shadow-[0_20px_50px_rgba(41,0,49,0.28)]">
            <div className="h-1 w-full shrink-0 bg-gradient-to-r from-[#3E0049] via-[#7E22CE] to-[#C98C0E]" />
            <div className="flex items-start justify-between gap-3 border-b border-[#EFEAE4] px-5 py-3.5">
              <div className="min-w-0">
                <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                  Notificações
                </h2>
                <p className="mt-0.5 text-xs text-[#665B69]">
                  {unreadCount > 0
                    ? `${unreadCount} ${unreadCount === 1 ? 'nova notificação' : 'novas notificações'}`
                    : 'Tudo atualizado por aqui'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNotifOpen(false)}
                aria-label="Fechar"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E8E1D9] text-[#594E5C] transition hover:bg-[#FAF6F1]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-3.5 sm:px-5">
              {unreadCount > 0 && (
                <div className="flex justify-end">
                  <Button size="sm" variant="secondary" loading={markingAll} onClick={markAllRead}>
                    <CheckCheck className="h-4 w-4" />
                    Marcar todas como lidas
                  </Button>
                </div>
              )}

              {loadingNotifs ? (
                <PageSkeleton variant="list" />
              ) : notifications.length === 0 ? (
                <div className="rounded-2xl border border-[#EFEAE4] bg-[#FAF8F5] px-4 py-8 text-center">
                  <div className="mx-auto mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F4ECF6] text-[#3E0049]">
                    <Bell className="h-5 w-5" />
                  </div>
                  <p className="text-sm font-semibold text-[#1F1722]">Tudo em dia</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#594E5C]">
                    Você receberá avisos aqui sobre liberações, mentorias e novos conteúdos.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {notifications.slice(0, 20).map((n) => {
                    const isUnread = !n.read_at;
                    const Icon =
                      n.type === 'announcement'
                        ? Megaphone
                        : n.type.includes('mentorship')
                          ? Calendar
                          : Sparkles;
                    return (
                      <div
                        key={n.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => void handleOpenNotification(n)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            void handleOpenNotification(n);
                          }
                        }}
                        className={`group cursor-pointer rounded-2xl border p-3.5 transition ${
                          isUnread
                            ? 'border-[#DFC6E7] bg-gradient-to-br from-[#FAF5FC] to-white shadow-xs hover:border-[#3E0049]'
                            : 'border-[#EFEAE4] bg-white hover:border-[#C7B7CA]'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <span
                            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                              isUnread
                                ? 'bg-[#3E0049] text-[#F6D37E]'
                                : 'bg-[#F4ECF6] text-[#3E0049]'
                            }`}
                          >
                            <Icon className="h-4 w-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-sm font-semibold text-[#1F1722]">{n.title}</p>
                                {isUnread && <Badge tone="gold">Nova</Badge>}
                              </div>
                              {isUnread ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void markOneRead(n.id);
                                  }}
                                  aria-label="Marcar como lida"
                                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#DFD2E3] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#3E0049] hover:bg-[#F4ECF6]"
                                >
                                  <Check className="h-3 w-3" />
                                  Lida
                                </button>
                              ) : (
                                <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-[#8C7F91] transition group-hover:translate-x-0.5 group-hover:text-[#3E0049]" />
                              )}
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-[#564D58]">{n.body}</p>
                            <p className="mt-1.5 text-[11px] font-medium text-[#746978]">
                              {formatDateTimeSp(n.created_at).full}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {notifications.length > 20 && (
                    <div className="pt-1 text-center">
                      <Link
                        to="/app/notificacoes"
                        onClick={() => setNotifOpen(false)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#3E0049] underline"
                      >
                        Ver todas ({notifications.length}) notificações
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>,
          document.body,
        )}

      <PushOptInPrompt portal="member" user={user} />
    </div>
  );
}
