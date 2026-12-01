import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ConfigProvider } from './context/ConfigContext';
import { ToastProvider } from './context/ToastContext';

import { MemberLoginPage } from './pages/auth/MemberLoginPage';
import { AdminLoginPage } from './pages/auth/AdminLoginPage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage';
import { CheckoutPage } from './pages/public/CheckoutPage';
import { LandingPage } from './pages/public/LandingPage';
import { LegalPage } from './pages/public/LegalPage';
import { NotFoundPage } from './pages/public/NotFoundPage';
import { PaymentLinkCheckoutPage } from './pages/public/PaymentLinkCheckoutPage';
import { PlansPage } from './pages/public/PlansPage';
import { ValidateCertificatePage } from './pages/public/ValidateCertificatePage';
import { CookieConsentBanner } from './components/brand/CookieConsentBanner';

import { MemberLayout } from './layouts/MemberLayout';
import { MemberHomePage } from './pages/member/MemberHomePage';
import { MemberContentsPage } from './pages/member/MemberContentsPage';
import { MemberLessonPage } from './pages/member/MemberLessonPage';
import { MemberMentorshipsPage } from './pages/member/MemberMentorshipsPage';
import { MemberContactPage } from './pages/member/MemberContactPage';
import { MemberProfilePage } from './pages/member/MemberProfilePage';
import { MemberNotificationsPage } from './pages/member/MemberNotificationsPage';

import { AdminLayout } from './layouts/AdminLayout';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminClientsPage } from './pages/admin/AdminClientsPage';
import { AdminClientDetailPage } from './pages/admin/AdminClientDetailPage';
import { AdminSubscriptionsPage } from './pages/admin/AdminSubscriptionsPage';
import { AdminProductsPage } from './pages/admin/AdminProductsPage';
import { AdminContentsPage } from './pages/admin/AdminContentsPage';
import { AdminMentorshipsPage } from './pages/admin/AdminMentorshipsPage';
import { AdminCertificatesPage } from './pages/admin/AdminCertificatesPage';
import { AdminFinancePage } from './pages/admin/AdminFinancePage';
import { AdminRefundsPage } from './pages/admin/AdminRefundsPage';
import { AdminAnnouncementsPage } from './pages/admin/AdminAnnouncementsPage';
import { AdminAuditLogsPage } from './pages/admin/AdminAuditLogsPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { AdminGatewaysPage } from './pages/admin/AdminGatewaysPage';
import { AdminNotificationsPage } from './pages/admin/AdminNotificationsPage';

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
            <CookieConsentBanner />
          </ToastProvider>
        </AuthProvider>
      </ConfigProvider>
    </BrowserRouter>
  );
}

export default App;
