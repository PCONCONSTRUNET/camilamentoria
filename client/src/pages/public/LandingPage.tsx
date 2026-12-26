import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  Eye,
  FileText,
  Layers,
  Lock,
  Menu,
  MessageSquareQuote,
  PlayCircle,
  ShieldCheck,
  Sparkles,
  Star,
  UserCheck,
  X,
} from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { FloatingNavbar } from '../../components/ui/FloatingNavbar';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { EmailIcon } from '../../components/ui/BrandChannelIcon';
import { IntroVideoPlayer } from '../../components/ui/IntroVideoPlayer';
import { InterestFreeBanner } from '../../components/public/InterestFreeBanner';
import { ProductPlanCard } from '../../components/public/ProductPlanCard';
import { useConfig } from '../../context/ConfigContext';
import { useBodyScrollLock } from '../../lib/scrollLock';
import seloGarantia from '../../assets/selo-garantia.webp';
import {
  apiFetch,
  type MentorCertificate,
  type PublicProduct,
  type TestimonialItem,
} from '../../lib/api';

const FAQ_ITEMS = [
  {
    q: 'Como funcionam as mentorias ao vivo e a entrega particular?',
    a: 'Cada profissional é único: a entrega é particular e adaptada à sua realidade. As sessões individuais 1:1 têm duração mínima de 2 horas cada pelo Google Meet ou WhatsApp, com agendamentos no fuso de Brasília e lembretes automáticos.',
  },
  {
    q: 'Quantas aulas e conteúdos fazem parte da metodologia?',
    a: 'Você recebe uma estrutura completa de 6 a 12 aulas com metodologia autoral comprovada na prática, métodos para posicionamento e presença na mídia, estudos de caso e direcionamento para prospectar com segurança.',
  },
  {
    q: 'O que significa o compromisso 50% meu e 50% seu?',
    a: 'Ninguém cresce esperando apenas pelo outro. A mentoria entrega técnica, humanismo e estratégias já testadas na prática — metade vem do método e acompanhamento da Camila, e a outra metade da sua execução aplicada.',
  },
  {
    q: 'Consigo acessar tudo pelo celular?',
    a: 'Sim. A plataforma da Mentoria ELO funciona direto no celular e como aplicativo instalável (PWA), com notificações de lembretes, anotações pessoais nas aulas e estudos de caso no seu ritmo.',
  },
];

export function LandingPage() {
  const { config, configReady } = useConfig();
  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [mentorCertificates, setMentorCertificates] = useState<MentorCertificate[]>([]);
  const [testimonials, setTestimonials] = useState<TestimonialItem[]>([]);
  const [selectedMentorCert, setSelectedMentorCert] = useState<MentorCertificate | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [activeProgramIdx, setActiveProgramIdx] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const programsRailRef = useRef<HTMLDivElement | null>(null);
  useBodyScrollLock(menuOpen);

  useEffect(() => {
    if (!menuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  useEffect(() => {
    // Show the CDN copy at once; the live list replaces it as soon as it arrives
    let live = false;
    apiFetch<{ products: PublicProduct[] }>('/api/public/products?cached=1')
      .then((res) => {
        if (live || res.products.length === 0) return;
        setProducts(res.products);
        setLoadingProducts(false);
      })
      .catch(() => {});
    apiFetch<{ products: PublicProduct[] }>('/api/public/products')
      .then((res) => {
        live = true;
        setProducts(res.products);
      })
      .catch(() => {})
      .finally(() => setLoadingProducts(false));

    apiFetch<{ certificates: MentorCertificate[] }>('/api/public/mentor-certificates')
      .then((res) => setMentorCertificates(res.certificates))
      .catch(() => {});

    apiFetch<{ testimonials: TestimonialItem[] }>('/api/public/testimonials')
      .then((res) => setTestimonials(res.testimonials))
      .catch(() => {});
  }, []);

  const cleanWhatsApp = (config?.contact.whatsappNumber ?? '').replace(/\D/g, '');
  const waHref = cleanWhatsApp
    ? `https://wa.me/${cleanWhatsApp}?text=${encodeURIComponent(
        'Olá! Gostaria de saber mais sobre os programas da Mentoria ELO.',
      )}`
    : '';
  const contactEmail = config?.contact.contactEmail?.trim() ?? '';
  const emailHref = contactEmail ? `mailto:${contactEmail}` : '';

  const hasMentorBio = Boolean(
    config?.mentorBio?.text?.trim() || config?.mentorBio?.photoUrl?.trim(),
  );

  function scrollProgramsBy(direction: -1 | 1) {
    const rail = programsRailRef.current;
    if (!rail) return;
    const step = Math.max(280, rail.clientWidth);
    rail.scrollBy({ left: direction * step, behavior: 'smooth' });
  }

  function handleProgramsScroll() {
    const rail = programsRailRef.current;
    if (!rail || products.length <= 1) return;
    const step = Math.max(280, rail.clientWidth);
    const idx = Math.min(products.length - 1, Math.max(0, Math.round(rail.scrollLeft / step)));
    setActiveProgramIdx(idx);
  }

  return (
    <div className="min-h-dvh bg-[#FAF8F5] text-[#1F1722]">
      {/* Floating Ultraviolet Frosted Glass Navbar */}
      <FloatingNavbar>
        <Link to="/" className="relative z-10 flex items-center">
          <BrandLogo variant="transparent" size="sm" />
        </Link>
        <div className="relative z-10 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Abrir menu"
            aria-expanded={menuOpen}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[#A855F7]/50 bg-white/65 text-[#3E0049] shadow-[0_0_12px_rgba(168,85,247,0.2)] backdrop-blur-md transition hover:border-[#7E22CE] hover:bg-white/85 active:scale-95"
          >
            <Menu className="h-5 w-5" />
          </button>
        </div>
      </FloatingNavbar>

      {/* Slide-over Sidebar Drawer with Backdrop & Animation */}
      {menuOpen && (
        <div
          className="animate-backdrop-in fixed inset-0 z-50 flex justify-end bg-[#1A0D1E]/55 backdrop-blur-[3px]"
          role="dialog"
          aria-modal="true"
          aria-label="Menu de navegação"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMenuOpen(false);
          }}
        >
          <aside className="animate-drawer-in flex h-full w-[86vw] max-w-sm flex-col border-l-2 border-[#B69BC0] bg-[#FAF8F5] shadow-[-16px_0_48px_rgba(41,0,49,0.28)]">
            <div className="h-1.5 w-full bg-gradient-to-r from-[#3E0049] via-[#6B1A7A] to-[#C98C0E]" />
            <div className="flex items-center justify-between border-b border-[#E3D4E7] bg-white px-5 py-4 pt-safe">
              <BrandLogo variant="transparent" size="sm" />
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Fechar menu"
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D4C4D8] bg-white text-[#3E0049] transition hover:bg-[#FAF6FB] active:scale-95"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 pb-safe">
              {/* Área de Membros */}
              <Link
                to="/app"
                onClick={() => setMenuOpen(false)}
                className="flex min-h-[42px] items-center justify-between gap-2.5 rounded-xl bg-[#3E0049] px-3.5 py-2 text-[13px] font-bold text-white shadow-sm transition hover:bg-[#530A61] active:scale-[0.99]"
              >
                <span className="flex items-center gap-2.5">
                  <Lock className="h-3.5 w-3.5 text-[#F6D37E]" />
                  Área de Membros
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[#F6D37E]" />
              </Link>

              {/* Navegação da página */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#A86F05]">
                  Navegação
                </p>
                <nav className="space-y-1.5">
                  <Link
                    to="/planos"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-[38px] items-center justify-between gap-2.5 rounded-xl border border-[#C98C0E]/50 bg-[#FFFDF6] px-3 py-1.5 text-[13px] font-bold text-[#3E0049] shadow-xs transition hover:border-[#C98C0E] hover:bg-[#FAF4E4]"
                  >
                    <span className="flex items-center gap-2.5">
                      <Layers className="h-3.5 w-3.5 text-[#C98C0E]" />
                      Planos
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-[#A86F05]" />
                  </Link>
                  {[
                    { href: '#apresentacao', label: 'Apresentação em Vídeo', icon: PlayCircle },
                    { href: '#programas', label: 'Programas & Mentorias', icon: Sparkles },
                    { href: '#metodo', label: 'Metodologia ELO', icon: Compass },
                    ...(hasMentorBio
                      ? [{ href: '#sobre', label: 'Sobre a Mentora', icon: UserCheck }]
                      : []),
                    ...(mentorCertificates.length > 0
                      ? [{ href: '#certificacoes', label: 'Certificações da Mentora', icon: Award }]
                      : []),
                    ...(testimonials.length > 0
                      ? [{ href: '#depoimentos', label: 'Depoimentos', icon: MessageSquareQuote }]
                      : []),
                    { href: '#faq', label: 'Dúvidas Frequentes', icon: FileText },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <a
                        key={item.href}
                        href={item.href}
                        onClick={() => setMenuOpen(false)}
                        className="flex min-h-[38px] items-center gap-2.5 rounded-xl border border-[#D4C4D8] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#3E0049] shadow-xs transition hover:border-[#3E0049] hover:bg-[#FAF6FB]"
                      >
                        <Icon className="h-3.5 w-3.5 text-[#C98C0E]" />
                        <span>{item.label}</span>
                      </a>
                    );
                  })}
                </nav>
              </div>

              {/* Redes Sociais & E-mail */}
              {(waHref || config?.contact.instagramUrl || emailHref) && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#A86F05]">
                    Redes Sociais & Contato
                  </p>
                  <div className="flex items-center gap-2">
                    {waHref && (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="WhatsApp"
                        title="Falar no WhatsApp"
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#CFEAD9] bg-[#F4FBF7] shadow-xs transition hover:bg-[#E7F7EE] active:scale-95"
                      >
                        <img src="/icons/whatsapp.png" alt="WhatsApp" className="h-4.5 w-4.5 object-contain" />
                      </a>
                    )}
                    {config?.contact.instagramUrl && (
                      <a
                        href={config.contact.instagramUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="Instagram"
                        title="Instagram"
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#D4C4D8] bg-white shadow-xs transition hover:border-[#3E0049] hover:bg-[#FAF6FB] active:scale-95"
                      >
                        <img src="/icons/instagram.png" alt="Instagram" className="h-4.5 w-4.5 object-contain" />
                      </a>
                    )}
                    {emailHref && (
                      <a
                        href={emailHref}
                        aria-label="Enviar e-mail"
                        title={contactEmail}
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#D4C4D8] bg-white shadow-xs transition hover:border-[#3E0049] hover:bg-[#FAF6FB] active:scale-95"
                      >
                        <EmailIcon size={18} />
                      </a>
                    )}
                  </div>
                </div>
              )}

              {/* Certificados, Termos & Políticas */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#A86F05]">
                  Certificados & Políticas
                </p>
                <div className="grid gap-1.5">
                  <Link
                    to="/validar-certificado"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-[36px] items-center justify-between rounded-xl border border-[#D4C4D8] bg-white px-3 py-1.5 text-xs font-semibold text-[#3E0049] transition hover:border-[#3E0049] hover:bg-[#FAF6FB]"
                  >
                    <span className="flex items-center gap-2">
                      <Award className="h-3.5 w-3.5 text-[#C98C0E]" />
                      Validar Certificado
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    to="/termos"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-[36px] items-center justify-between rounded-xl border border-[#D4C4D8] bg-white px-3 py-1.5 text-xs font-semibold text-[#3E0049] transition hover:border-[#3E0049] hover:bg-[#FAF6FB]"
                  >
                    <span>Termos de Uso</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    to="/privacidade"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-[36px] items-center justify-between rounded-xl border border-[#D4C4D8] bg-white px-3 py-1.5 text-xs font-semibold text-[#3E0049] transition hover:border-[#3E0049] hover:bg-[#FAF6FB]"
                  >
                    <span>Privacidade (LGPD)</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    to="/reembolso"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-[36px] items-center justify-between rounded-xl border border-[#F0DCAD] bg-[#FFFDF6] px-3 py-1.5 text-xs font-semibold text-[#9A6306] transition hover:border-[#C98C0E]"
                  >
                    <span>Política de Reembolso (7 dias)</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    to="/cookies"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-[36px] items-center justify-between rounded-xl border border-[#D4C4D8] bg-white px-3 py-1.5 text-xs font-semibold text-[#3E0049] transition hover:border-[#3E0049] hover:bg-[#FAF6FB]"
                  >
                    <span>Preferências de Cookies</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>

            <div className="border-t border-[#E3D4E7] bg-white px-5 py-4 text-center space-y-2">
              <p className="text-[11px] font-medium text-[#564D58]">
                © {new Date().getFullYear()} Mentoria ELO
              </p>
              <a
                href="https://www.instagram.com/pconconstrunet/"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#D4C4D8] bg-[#FAF6FB] px-3 py-1 text-[10px] font-bold tracking-wide text-[#3E0049] hover:border-[#3E0049]"
              >
                <img src="/icons/instagram.png" alt="" className="h-3.5 w-3.5 object-contain" />
                DESENVOLVIDO POR P-CON CONSTRUNET LTDA
              </a>
            </div>
          </aside>
        </div>
      )}

      {/* Hero Section */}
      <section className="mx-auto max-w-5xl px-4 pb-10 pt-8 md:px-6 md:pb-14 md:pt-12">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="font-display text-3xl font-semibold leading-[1.12] text-[#3E0049] sm:text-5xl">
            Posicionamento profissional definitivo na prática e com resultado
          </h1>

          <p className="mt-3.5 text-sm leading-relaxed text-[#564D58] sm:text-base">
            Humanismo e técnica unidos em uma metodologia autoral comprovada para você demonstrar o
            que entrega de fato, ganhar presença na mídia, prospectar clientes e prosperar.
          </p>

          <div className="mt-5 flex justify-center">
            <a href="#programas" className="inline-flex">
              <Button size="md" variant="primary" className="px-6">
                Conhecer programas
                <ArrowRight className="h-4 w-4" />
              </Button>
            </a>
          </div>

          <div className="mt-4 flex items-center justify-center text-xs font-medium text-[#665B69]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-[#1C6445]" />
              Acesso individual seguro
            </span>
          </div>
        </div>
      </section>

      {/* Presentation Video Section (Admin configurable) */}
      <section id="apresentacao" className="mx-auto max-w-3xl px-4 pb-10 md:px-6 md:pb-14">
        <Card padding="sm" className="space-y-3.5 bg-white sm:p-5">
          <div className="text-center">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
              Apresentação
            </p>
            <h2 className="mt-0.5 font-display text-2xl font-semibold leading-snug text-[#3E0049] sm:text-3xl">
              {config?.introVideo?.title || 'Conheça Camila Machado e a Mentoria'}
            </h2>
            <p className="mx-auto mt-1 max-w-xl text-xs leading-relaxed text-[#433946] sm:text-sm">
              {config?.introVideo?.description ||
                'Entenda em poucos minutos como funciona o acompanhamento individual na prática.'}
            </p>
          </div>
          <IntroVideoPlayer
            url={config?.introVideo?.url ?? ''}
            loading={!configReady}
            title={config?.introVideo?.title || 'Apresentação Camila Machado Mentoria'}
          />
        </Card>
      </section>

      {/* Programs / Products Section (Live from Database — Swipeable Horizontal Cards on Mobile) */}
      <section id="programas" className="mx-auto max-w-5xl overflow-x-clip px-4 py-12 md:px-6 md:py-16">
        <div className="mb-6 text-center md:mb-8">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
            Programas & Mentorias
          </p>
          <h2 className="mt-1 font-display text-3xl font-semibold text-[#3E0049] sm:text-4xl">
            Escolha o acompanhamento ideal para o seu momento
          </h2>
          <InterestFreeBanner />
          {products.length > 1 && (
            <div className="mt-4 flex items-center justify-center gap-3 md:hidden">
              <button
                type="button"
                aria-label="Programa anterior"
                onClick={() => scrollProgramsBy(-1)}
                disabled={activeProgramIdx === 0}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-[#D4C4D8] bg-white text-[#3E0049] shadow-xs transition active:scale-95 disabled:opacity-40"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <span className="text-xs font-medium text-[#665B69]">
                Deslize ou use as setas ({activeProgramIdx + 1}/{products.length})
              </span>
              <button
                type="button"
                aria-label="Próximo programa"
                onClick={() => scrollProgramsBy(1)}
                disabled={activeProgramIdx >= products.length - 1}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-[#D4C4D8] bg-white text-[#3E0049] shadow-xs transition active:scale-95 disabled:opacity-40"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>
          )}
        </div>

        {loadingProducts ? (
          <PageSkeleton variant="plans" />
        ) : products.length === 0 ? (
          <Card className="text-center">
            <p className="text-sm text-[#665B69]">
              Novas turmas e programas serão abertos em breve. Entre em contato para lista de espera.
            </p>
          </Card>
        ) : (
          <div className="relative">
            <div
              ref={programsRailRef}
              onScroll={handleProgramsScroll}
              className="flex snap-x snap-mandatory overflow-x-auto pb-3 scroll-smooth md:grid md:grid-cols-2 md:gap-5 md:overflow-visible md:pb-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
            {products.map((prod) => (
              <div key={prod.id} className="w-full shrink-0 snap-center px-1 md:w-auto md:px-0">
                <ProductPlanCard
                  product={prod}
                  className="mx-auto max-w-[310px] md:max-w-none"
                />
              </div>
            ))}
            </div>

            {products.length > 1 && (
              <div className="mt-2 flex items-center justify-center gap-2 md:hidden">
                {products.map((prod, idx) => (
                  <button
                    key={prod.id}
                    type="button"
                    aria-label={`Ver plano ${idx + 1}`}
                    onClick={() => {
                      const rail = programsRailRef.current;
                      if (!rail) return;
                      rail.scrollTo({ left: idx * rail.clientWidth, behavior: 'smooth' });
                    }}
                    className={`h-2 rounded-full transition-all ${
                      idx === activeProgramIdx ? 'w-6 bg-[#3E0049]' : 'w-2 bg-[#D4C4D8]'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* 7-Day Guarantee Strip */}
        <Card className="mt-8 border-[#F0DCAD] bg-[#FFFDF8]">
          <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
            <img
              src={seloGarantia}
              alt="Selo Garantia 7 Dias"
              className="h-24 w-24 shrink-0 object-contain"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <Badge tone="gold">Garantia Exclusiva de 7 Dias</Badge>
              <h3 className="font-display text-2xl font-semibold text-[#3E0049]">
                Experimente com tranquilidade por 7 dias
              </h3>
              <p className="text-sm leading-relaxed text-[#564D58]">
                Você conta com garantia incondicional de 7 dias corridos após a confirmação da
                inscrição, conforme nossa política de reembolso.
              </p>
            </div>
            <Link to="/reembolso" className="shrink-0">
              <Button size="sm" variant="outline" className="whitespace-nowrap">
                Ver política de reembolso
              </Button>
            </Link>
          </div>
        </Card>
      </section>

      {/* Methodology / Pillars — 2x2 grid */}
      <section id="metodo" className="border-y border-[#E8E1D9] bg-white py-10 md:py-14">
        <div className="mx-auto max-w-5xl px-4 md:px-6">
          <div className="mb-6 text-center md:mb-8">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
              Metodologia ELO
            </p>
            <h2 className="mt-1 font-display text-2xl font-semibold text-[#3E0049] sm:text-4xl">
              Entrega particular pensada para o seu posicionamento
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <Card className="space-y-2 bg-[#FAF8F5]/80 p-3.5 sm:p-5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F4ECF6] text-[#3E0049] sm:h-11 sm:w-11 sm:rounded-2xl">
                <Sparkles className="h-4 w-4 sm:h-5 sm:w-5" />
              </span>
              <h3 className="font-display text-lg font-semibold leading-snug text-[#3E0049] sm:text-2xl">
                Método Autoral na Prática
              </h3>
              <p className="text-xs leading-relaxed text-[#564D58] sm:text-sm">
                Práticas autorais testadas com resultado real, unindo humanismo e técnica para
                posicionar e prospectar.
              </p>
            </Card>

            <Card className="space-y-2 bg-[#FAF8F5]/80 p-3.5 sm:p-5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FBF4E3] text-[#A86F05] sm:h-11 sm:w-11 sm:rounded-2xl">
                <Calendar className="h-4 w-4 sm:h-5 sm:w-5" />
              </span>
              <h3 className="font-display text-lg font-semibold leading-snug text-[#3E0049] sm:text-2xl">
                Entrega Particular 1:1
              </h3>
              <p className="text-xs leading-relaxed text-[#564D58] sm:text-sm">
                Cada profissional é único: sessões individuais (mín. 2h) via Google Meet ou WhatsApp
                adaptadas ao seu momento.
              </p>
            </Card>

            <Card className="space-y-2 bg-[#FAF8F5]/80 p-3.5 sm:p-5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#ECF7F1] text-[#1C6445] sm:h-11 sm:w-11 sm:rounded-2xl">
                <BookOpen className="h-4 w-4 sm:h-5 sm:w-5" />
              </span>
              <h3 className="font-display text-lg font-semibold leading-snug text-[#3E0049] sm:text-2xl">
                6 a 12 Aulas &amp; Mídia
              </h3>
              <p className="text-xs leading-relaxed text-[#564D58] sm:text-sm">
                Estrutura completa com estudos de caso, métodos para desenvolvimento na mídia e
                demonstração real do que você entrega.
              </p>
            </Card>

            <Card className="space-y-2 bg-[#FAF8F5]/80 p-3.5 sm:p-5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F4ECF6] text-[#3E0049] sm:h-11 sm:w-11 sm:rounded-2xl">
                <Compass className="h-4 w-4 sm:h-5 sm:w-5" />
              </span>
              <h3 className="font-display text-lg font-semibold leading-snug text-[#3E0049] sm:text-2xl">
                Parceria 50% / 50%
              </h3>
              <p className="text-xs leading-relaxed text-[#564D58] sm:text-sm">
                Ninguém cresce esperando só pelo outro: 50% de método e entrega da mentora, 50% de
                execução aplicada por você.
              </p>
            </Card>
          </div>
        </div>
      </section>

      {/* About the Mentor Section (Admin configurable) */}
      {hasMentorBio && (
        <section id="sobre" className="border-b border-[#E8E1D9] bg-[#FAF8F5] py-10 md:py-14">
          <div className="mx-auto max-w-4xl px-4 md:px-6">
            <Card className="overflow-hidden border-[#DFD2E3] bg-white p-5 sm:p-8">
              <div className="flex flex-col items-center gap-6 md:flex-row md:items-start">
                {config?.mentorBio?.photoUrl && (
                  <img
                    src={config.mentorBio.photoUrl}
                    alt={config.mentorBio.title || 'Camila Machado'}
                    className="h-44 w-44 shrink-0 rounded-2xl border-2 border-[#E3D4E7] object-cover shadow-sm sm:h-52 sm:w-52"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-2.5 text-center md:text-left">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
                    Sobre a Mentora
                  </p>
                  <h2 className="font-display text-2xl font-semibold text-[#3E0049] sm:text-3xl">
                    {config?.mentorBio?.title || 'Camila Machado'}
                  </h2>
                  {config?.mentorBio?.text && (
                    <p className="whitespace-pre-line text-sm leading-relaxed text-[#433946]">
                      {config.mentorBio.text}
                    </p>
                  )}
                </div>
              </div>
            </Card>
          </div>
        </section>
      )}

      {/* Mentor Certificates Showcase (Admin managed — below purchase section) */}
      {mentorCertificates.length > 0 && (
        <section id="certificacoes" className="border-t border-[#E8E1D9] bg-[#FAF8F5] py-10 md:py-14">
          <div className="mx-auto max-w-5xl px-4 md:px-6">
            <div className="mb-6 text-center md:mb-8">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
                Formação & Autoridade
              </p>
              <h2 className="mt-1 font-display text-2xl font-semibold text-[#3E0049] sm:text-4xl">
                Certificações da Mentora
              </h2>
              <p className="mx-auto mt-1.5 max-w-xl text-xs leading-relaxed text-[#564D58] sm:text-sm">
                Qualificações e formações que fundamentam cada etapa do acompanhamento integrativo.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {mentorCertificates.map((cert) => {
                const isPdf = cert.mime_type === 'application/pdf' || cert.file_url.toLowerCase().endsWith('.pdf');
                return (
                  <Card
                    key={cert.id}
                    padding="none"
                    className="group flex flex-col justify-between overflow-hidden border-[#D4C4D8] bg-white transition hover:border-[#3E0049]"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedMentorCert(cert)}
                      className="flex flex-1 flex-col text-left"
                    >
                      <div className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden border-b border-[#EFEAE4] bg-[#FAF6FB]">
                        {isPdf ? (
                          <div className="flex flex-col items-center gap-1.5 text-[#3E0049]">
                            <FileText className="h-9 w-9 text-[#C98C0E]" />
                            <span className="text-[11px] font-semibold">Documento PDF</span>
                          </div>
                        ) : (
                          <img
                            src={cert.file_url}
                            alt={cert.title}
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                          />
                        )}
                        <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-[#3E0049]/85 px-2.5 py-1 text-[10px] font-semibold text-white shadow-xs">
                          <Eye className="h-3 w-3" />
                          Ampliar
                        </span>
                      </div>

                      <div className="flex-1 space-y-1.5 p-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {cert.issued_year && <Badge tone="gold">{cert.issued_year}</Badge>}
                          {cert.institution && (
                            <span className="truncate text-[11px] font-semibold text-[#A86F05]">
                              {cert.institution}
                            </span>
                          )}
                        </div>
                        <h3 className="font-display text-lg font-semibold leading-snug text-[#3E0049]">
                          {cert.title}
                        </h3>
                        {cert.description && (
                          <p className="line-clamp-2 text-xs leading-relaxed text-[#564D58]">
                            {cert.description}
                          </p>
                        )}
                      </div>
                    </button>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Testimonials Section (Admin managed) */}
      {testimonials.length > 0 && (
        <section id="depoimentos" className="border-t border-[#E8E1D9] bg-white py-10 md:py-14">
          <div className="mx-auto max-w-5xl px-4 md:px-6">
            <div className="mb-6 text-center md:mb-8">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
                Transformações Reais
              </p>
              <h2 className="mt-1 font-display text-2xl font-semibold text-[#3E0049] sm:text-4xl">
                O que dizem as alunas da mentoria
              </h2>
            </div>

            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {testimonials.map((t) => (
                <Card key={t.id} className="flex flex-col justify-between gap-3 bg-[#FAF8F5]">
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-0.5 text-[#C98C0E]" aria-label={`${t.rating} de 5 estrelas`}>
                      {Array.from({ length: t.rating }).map((_, idx) => (
                        <Star key={idx} className="h-3.5 w-3.5 fill-[#C98C0E]" />
                      ))}
                    </div>
                    <p className="text-sm leading-relaxed text-[#332937]">
                      “{t.quote}”
                    </p>
                    {t.photos && t.photos.length > 0 && (
                      <div
                        className={`grid gap-2 pt-1 ${
                          t.photos.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                        }`}
                      >
                        {t.photos.map((photoUrl, idx) => (
                          <img
                            key={`${photoUrl}-${idx}`}
                            src={photoUrl}
                            alt={`Foto do feedback de ${t.author_name}`}
                            className="h-32 w-full rounded-xl border border-[#E8E1D9] object-cover"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="border-t border-[#E8E1D9] pt-2.5">
                    <p className="text-xs font-bold text-[#3E0049]">{t.author_name}</p>
                    {t.author_role && (
                      <p className="text-[11px] text-[#665B69]">{t.author_role}</p>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* FAQ */}
      <section id="faq" className="border-t border-[#E8E1D9] bg-white py-12 md:py-16">
        <div className="mx-auto max-w-3xl px-4 md:px-6">
          <div className="mb-7 text-center">
            <h2 className="font-display text-3xl font-semibold text-[#3E0049]">
              Dúvidas Frequentes
            </h2>
          </div>

          <div className="space-y-2.5">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <Card key={item.q} padding="none" className="overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-3 text-left"
                  >
                    <span className="text-sm font-semibold text-[#1F1722]">{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#3E0049] transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="border-t border-[#EFEAE4] px-4 py-3 text-sm leading-relaxed text-[#564D58]">
                      {item.a}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      {/* Contact / Support Strip + Footer */}
      <footer className="border-t border-[#E8E1D9] bg-[#FAF8F5] py-8 pb-safe">
        <div className="mx-auto max-w-5xl px-4 md:px-6">
          <div className="flex flex-col items-center justify-between gap-4 md:flex-row">
            <div className="text-center md:text-left">
              <BrandLogo variant="transparent" size="md" className="mx-auto md:mx-0" />
            </div>

            <div className="flex items-center justify-center gap-2">
              {waHref && (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Falar no WhatsApp"
                  title="Falar no WhatsApp"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[#CFEAD9] bg-[#F4FBF7] shadow-xs transition hover:bg-[#E7F7EE] active:scale-95"
                >
                  <img src="/icons/whatsapp.png" alt="WhatsApp" className="h-4.5 w-4.5 object-contain" />
                </a>
              )}
              {config?.contact.instagramUrl && (
                <a
                  href={config.contact.instagramUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Instagram"
                  title="Instagram"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[#D4C4D8] bg-white shadow-xs transition hover:border-[#3E0049] hover:bg-[#FAF6FB] active:scale-95"
                >
                  <img src="/icons/instagram.png" alt="Instagram" className="h-4.5 w-4.5 object-contain" />
                </a>
              )}
              {emailHref && (
                <a
                  href={emailHref}
                  aria-label="Enviar e-mail"
                  title={contactEmail}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[#D4C4D8] bg-white shadow-xs transition hover:border-[#3E0049] hover:bg-[#FAF6FB] active:scale-95"
                >
                  <EmailIcon size={18} />
                </a>
              )}
            </div>
          </div>

          <div className="mt-6 flex flex-col items-center gap-3 border-t border-[#D4C4D8] pt-5 text-xs md:flex-row md:justify-between">
            <div className="flex flex-col items-center gap-1.5 text-center md:items-start md:text-left">
              <span className="font-medium text-[#564D58]">
                © {new Date().getFullYear()} Mentoria ELO
              </span>
              <a
                href="https://www.instagram.com/pconconstrunet/"
                target="_blank"
                rel="noreferrer"
                className="inline-flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-full border border-[#D4C4D8] bg-white px-3 py-1 text-center text-[10px] font-bold leading-tight tracking-wide text-[#3E0049] shadow-xs transition hover:border-[#3E0049] hover:bg-[#F7F1FA] sm:text-[11px]"
              >
                <img src="/icons/instagram.png" alt="" className="h-3.5 w-3.5 shrink-0 object-contain" />
                <span>DESENVOLVIDO POR P-CON CONSTRUNET LTDA</span>
              </a>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pb-1 text-xs">
              <Link
                to="/termos"
                className="font-medium text-[#564D58] underline-offset-4 transition hover:text-[#3E0049] hover:underline"
              >
                Termos de Uso
              </Link>
              <span aria-hidden="true" className="text-[#C7B7CC]">•</span>
              <Link
                to="/privacidade"
                className="font-medium text-[#564D58] underline-offset-4 transition hover:text-[#3E0049] hover:underline"
              >
                Privacidade (LGPD)
              </Link>
            </div>
          </div>
        </div>
      </footer>

      {/* Mentor Certificate Preview Modal */}
      <BottomSheet
        open={Boolean(selectedMentorCert)}
        onClose={() => setSelectedMentorCert(null)}
        title={selectedMentorCert?.title || 'Certificado da Mentora'}
        subtitle={
          selectedMentorCert
            ? [selectedMentorCert.institution, selectedMentorCert.issued_year].filter(Boolean).join(' • ') ||
              'Formação da Mentora'
            : undefined
        }
        maxWidthClass="md:max-w-2xl"
      >
        {selectedMentorCert && (
          <div className="space-y-4">
            {selectedMentorCert.mime_type === 'application/pdf' ||
            selectedMentorCert.file_url.toLowerCase().endsWith('.pdf') ? (
              <div className="space-y-3">
                <iframe
                  src={selectedMentorCert.file_url}
                  title={selectedMentorCert.title}
                  className="h-[60vh] w-full rounded-xl border border-[#D4C4D8] bg-white"
                />
                <a
                  href={selectedMentorCert.file_url}
                  target="_blank"
                  rel="noreferrer"
                  className="block"
                >
                  <Button fullWidth variant="outline">
                    <ExternalLink className="h-4 w-4" />
                    Abrir PDF em nova guia
                  </Button>
                </a>
              </div>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-[#D4C4D8] bg-[#FAF8F5]">
                <img
                  src={selectedMentorCert.file_url}
                  alt={selectedMentorCert.title}
                  className="max-h-[65vh] w-full object-contain"
                />
              </div>
            )}
            {selectedMentorCert.description && (
              <p className="text-sm leading-relaxed text-[#433946]">
                {selectedMentorCert.description}
              </p>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
