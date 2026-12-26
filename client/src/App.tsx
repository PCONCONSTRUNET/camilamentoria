import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ConfigProvider } from './context/ConfigContext';
import { ToastProvider } from './context/ToastContext';
import { CookieConsentBanner } from './components/brand/CookieConsentBanner';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { loadChunk } from './lib/loadChunk';
import { LandingPage } from './pages/public/LandingPage';

const areaLoaders: Record<'admin' | 'member', Array<() => Promise<unknown>>> = {
  admin: [],
  member: [],
};

function lazyNamed<P = Record<string, unknown>>(
  loader: () => Promise<Record<string, React.ComponentType<P>>>,
  exportName: string,
) {
  if (/^(Admin|Member)\w+Page$/.test(exportName) && !exportName.endsWith('LoginPage')) {
    areaLoaders[exportName.startsWith('Admin') ? 'admin' : 'member'].push(loader);
  }
  return lazy(() => loadChunk(loader).then((mod) => ({ default: mod[exportName] })));
}

/** Once inside an area, downloads the code of its other pages while the browser is idle. */
function usePrefetchArea(area: 'admin' | 'member', enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => {
      for (const load of areaLoaders[area]) void load().catch(() => {});
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [area, enabled]);
}

// Public / Auth split chunks
const MemberLoginPage = lazyNamed(() => import('./pages/auth/MemberLoginPage') as never, 'MemberLoginPage');
const AdminLoginPage = lazyNamed(() => import('./pages/auth/AdminLoginPage') as never, 'AdminLoginPage');
const ForgotPasswordPage = lazyNamed(() => import('./pages/auth/ForgotPasswordPage') as never, 'ForgotPasswordPage');
const ResetPasswordPage = lazyNamed(() => import('./pages/auth/ResetPasswordPage') as never, 'ResetPasswordPage');
const CheckoutPage = lazyNamed<{ directSlug?: string }>(() => import('./pages/public/CheckoutPage') as never, 'CheckoutPage');
const PaymentLinkCheckoutPage = lazyNamed(() => import('./pages/public/PaymentLinkCheckoutPage') as never, 'PaymentLinkCheckoutPage');
const PlansPage = lazyNamed(() => import('./pages/public/PlansPage') as never, 'PlansPage');
const ValidateCertificatePage = lazyNamed(() => import('./pages/public/ValidateCertificatePage') as never, 'ValidateCertificatePage');
const LegalPage = lazyNamed<{ type: 'terms' | 'privacy' | 'refund' | 'cookies' }>(
  () => import('./pages/public/LegalPage') as never,
  'LegalPage',
);
const NotFoundPage = lazyNamed(() => import('./pages/public/NotFoundPage') as never, 'NotFoundPage');

// Member area split chunks
const MemberLayout = lazyNamed(() => import('./layouts/MemberLayout') as never, 'MemberLayout');
const MemberHomePage = lazyNamed(() => import('./pages/member/MemberHomePage') as never, 'MemberHomePage');
const MemberContentsPage = lazyNamed(() => import('./pages/member/MemberContentsPage') as never, 'MemberContentsPage');
const MemberLessonPage = lazyNamed(() => import('./pages/member/MemberLessonPage') as never, 'MemberLessonPage');
const MemberMentorshipsPage = lazyNamed(() => import('./pages/member/MemberMentorshipsPage') as never, 'MemberMentorshipsPage');
const MemberActionPlanPage = lazyNamed(() => import('./pages/member/MemberActionPlanPage') as never, 'MemberActionPlanPage');
const MemberContactPage = lazyNamed(() => import('./pages/member/MemberContactPage') as never, 'MemberContactPage');
const MemberProfilePage = lazyNamed(() => import('./pages/member/MemberProfilePage') as never, 'MemberProfilePage');
const MemberNotificationsPage = lazyNamed(() => import('./pages/member/MemberNotificationsPage') as never, 'MemberNotificationsPage');

// Admin panel split chunks (isolated from public & member bundles)
const AdminLayout = lazyNamed(() => import('./layouts/AdminLayout') as never, 'AdminLayout');
const AdminDashboardPage = lazyNamed(() => import('./pages/admin/AdminDashboardPage') as never, 'AdminDashboardPage');
const AdminClientsPage = lazyNamed(() => import('./pages/admin/AdminClientsPage') as never, 'AdminClientsPage');
const AdminClientDetailPage = lazyNamed(() => import('./pages/admin/AdminClientDetailPage') as never, 'AdminClientDetailPage');
const AdminSubscriptionsPage = lazyNamed(() => import('./pages/admin/AdminSubscriptionsPage') as never, 'AdminSubscriptionsPage');
const AdminProductsPage = lazyNamed(() => import('./pages/admin/AdminProductsPage') as never, 'AdminProductsPage');
const AdminCouponsPage = lazyNamed(() => import('./pages/admin/AdminCouponsPage') as never, 'AdminCouponsPage');
const AdminContentsPage = lazyNamed(() => import('./pages/admin/AdminContentsPage') as never, 'AdminContentsPage');
const AdminMentorshipsPage = lazyNamed(() => import('./pages/admin/AdminMentorshipsPage') as never, 'AdminMentorshipsPage');
const AdminCertificatesPage = lazyNamed(() => import('./pages/admin/AdminCertificatesPage') as never, 'AdminCertificatesPage');
const AdminFinancePage = lazyNamed(() => import('./pages/admin/AdminFinancePage') as never, 'AdminFinancePage');
const AdminRefundsPage = lazyNamed(() => import('./pages/admin/AdminRefundsPage') as never, 'AdminRefundsPage');
const AdminAnnouncementsPage = lazyNamed(() => import('./pages/admin/AdminAnnouncementsPage') as never, 'AdminAnnouncementsPage');
const AdminAuditLogsPage = lazyNamed(() => import('./pages/admin/AdminAuditLogsPage') as never, 'AdminAuditLogsPage');
const AdminSettingsPage = lazyNamed(() => import('./pages/admin/AdminSettingsPage') as never, 'AdminSettingsPage');
const AdminGatewaysPage = lazyNamed(() => import('./pages/admin/AdminGatewaysPage') as never, 'AdminGatewaysPage');
const AdminNotificationsPage = lazyNamed(() => import('./pages/admin/AdminNotificationsPage') as never, 'AdminNotificationsPage');

function CheckoutOrFallback() {
  const location = useLocation();
  const lower = location.pathname.toLowerCase();
  if (lower.startsWith('/checkout-')) {
    const slug = location.pathname.slice('/checkout-'.length).replace(/\/+$/, '');
    if (slug) {
      return <CheckoutPage directSlug={slug} />;
    }
  }
  return <NotFoundPage />;
}

function FullScreenLoader() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#FAF8F5]">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#3E0049] border-t-transparent" />
    </div>
  );
}

function RequireMemberRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  usePrefetchArea('member', user?.role === 'member');
  if (loading) return <FullScreenLoader />;
  if (!user || user.role !== 'member') return <Navigate to="/app/entrar" replace />;
  if (user.status !== 'active') return <Navigate to="/app/entrar" replace />;
  return <>{children}</>;
}

function PwaHeadSync() {
  const { pathname } = useLocation();

  useEffect(() => {
    const isAdminRoute =
      pathname === '/studio-elo-7k9m' || pathname.startsWith('/studio-elo-7k9m/');
    const manifestHref = isAdminRoute ? '/admin-manifest.webmanifest' : '/manifest.webmanifest';
    const appTitle = isAdminRoute ? 'ELO Admin' : 'Mentoria ELO';
    const pageTitle = isAdminRoute ? 'Admin — Mentoria ELO' : 'Mentoria ELO';

    const manifestLink = document.querySelector('link[rel="manifest"]');
    if (manifestLink && manifestLink.getAttribute('href') !== manifestHref) {
      manifestLink.setAttribute('href', manifestHref);
    }

    const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (appleTitle) appleTitle.setAttribute('content', appTitle);

    const appName = document.querySelector('meta[name="application-name"]');
    if (appName) appName.setAttribute('content', appTitle);

    if (document.title === 'Mentoria ELO' || document.title === 'Admin — Mentoria ELO') {
      document.title = pageTitle;
    }
  }, [pathname]);

  return null;
}

function RequireAdminRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  usePrefetchArea('admin', user?.role === 'admin');
  if (loading) return <FullScreenLoader />;
  if (!user || user.role !== 'admin') return <Navigate to="/studio-elo-7k9m/entrar" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <BrowserRouter>
      <PwaHeadSync />
      <ConfigProvider>
        <AuthProvider>
          <ToastProvider>
            <ErrorBoundary>
            <Suspense fallback={<FullScreenLoader />}>
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/planos" element={<PlansPage />} />

                {/* Public & Auth */}
                <Route path="/membros/login" element={<MemberLoginPage />} />
                <Route path="/app/entrar" element={<MemberLoginPage />} />
                <Route path="/studio-elo-7k9m/entrar" element={<AdminLoginPage />} />
                <Route path="/recuperar-senha" element={<ForgotPasswordPage />} />
                <Route path="/redefinir-senha" element={<ResetPasswordPage />} />
                <Route path="/checkout" element={<CheckoutPage />} />
                <Route path="/checkout/:slug" element={<CheckoutPage />} />
                <Route path="/pagar/:slug" element={<PaymentLinkCheckoutPage />} />
                <Route path="/termos" element={<LegalPage type="terms" />} />
                <Route path="/privacidade" element={<LegalPage type="privacy" />} />
                <Route path="/reembolso" element={<LegalPage type="refund" />} />
                <Route path="/cookies" element={<LegalPage type="cookies" />} />
                <Route path="/politicas" element={<LegalPage type="terms" />} />
                <Route path="/validar-certificado" element={<ValidateCertificatePage />} />
                <Route path="/validar-certificado/:code" element={<ValidateCertificatePage />} />

                {/* Private Member Area */}
                <Route
                  path="/app"
                  element={
                    <RequireMemberRoute>
                      <MemberLayout />
                    </RequireMemberRoute>
                  }
                >
                  <Route index element={<MemberHomePage />} />
                  <Route path="conteudos" element={<MemberContentsPage />} />
                  <Route path="conteudos/aula/:lessonId" element={<MemberLessonPage />} />
                  <Route path="mentorias" element={<MemberMentorshipsPage />} />
                  <Route path="plano-de-acao" element={<MemberActionPlanPage />} />
                  <Route path="contato" element={<MemberContactPage />} />
                  <Route path="perfil" element={<MemberProfilePage />} />
                  <Route path="notificacoes" element={<MemberNotificationsPage />} />
                </Route>

                {/* Private Admin Panel */}
                <Route
                  path="/studio-elo-7k9m"
                  element={
                    <RequireAdminRoute>
                      <AdminLayout />
                    </RequireAdminRoute>
                  }
                >
                  <Route index element={<AdminDashboardPage />} />
                  <Route path="clientes" element={<AdminClientsPage />} />
                  <Route path="clientes/:id" element={<AdminClientDetailPage />} />
                  <Route path="assinaturas" element={<AdminSubscriptionsPage />} />
                  <Route path="produtos" element={<AdminProductsPage />} />
                  <Route path="cupons" element={<AdminCouponsPage />} />
                  <Route path="conteudos" element={<AdminContentsPage />} />
                  <Route path="mentorias" element={<AdminMentorshipsPage />} />
                  <Route path="certificados" element={<AdminCertificatesPage />} />
                  <Route path="financeiro" element={<AdminFinancePage />} />
                  <Route path="reembolsos" element={<AdminRefundsPage />} />
                  <Route path="avisos" element={<AdminAnnouncementsPage />} />
                  <Route path="auditoria" element={<AdminAuditLogsPage />} />
                  <Route path="configuracoes" element={<AdminSettingsPage />} />
                  <Route path="gateways" element={<AdminGatewaysPage />} />
                  <Route path="notificacoes" element={<AdminNotificationsPage />} />
                </Route>

                <Route path="*" element={<CheckoutOrFallback />} />
              </Routes>
            </Suspense>
            </ErrorBoundary>
            <CookieConsentBanner />
          </ToastProvider>
        </AuthProvider>
      </ConfigProvider>
    </BrowserRouter>
  );
}

export default App;
