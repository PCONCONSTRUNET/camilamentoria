import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  FileText,
  Headphones,
  Menu,
  PlayCircle,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { IntroVideoPlayer } from '../../components/ui/IntroVideoPlayer';
import { useConfig } from '../../context/ConfigContext';
import { useBodyScrollLock } from '../../lib/scrollLock';
import seloGarantia from '../../assets/selo-garantia.webp';
import {
  apiFetch,
  BILLING_CYCLE_LABELS,
  formatPriceWithCycle,
  MENTORSHIP_FORMAT_LABELS,
  type BillingCycle,
  type MentorshipFormat,
} from '../../lib/api';

interface PublicProduct {
  id: string;
  slug: string;
  name: string;
  description: string;
  cover_image_url: string | null;
  price_cents: number;
  billing_cycle?: BillingCycle;
  mentorship_format?: MentorshipFormat;
  individual_mentorships_count: number;
  group_mentorships_access: boolean;
  access_duration_days: number | null;
  featured: boolean;
}

const FAQ_ITEMS = [
  {
    q: 'Como funcionam e quanto tempo duram as mentorias ao vivo?',
    a: 'As sessões individuais têm duração mínima de 2 horas cada e acontecem ao vivo pelo Google Meet ou WhatsApp, em horários definidos no fuso de Brasília. Você acompanha a contagem regressiva e entra com um clique pela própria área de membros.',
  },
  {
    q: 'Consigo acessar tudo pelo celular?',
    a: 'Sim. A plataforma foi desenvolvida prioritariamente para smartphones Android e iOS, funcionando inclusive como aplicativo instalável (PWA) com notificações e player contínuo de áudios e aulas.',
  },
  {
    q: 'Como recebo meu acesso após a inscrição?',
    a: 'Assim que o pagamento é confirmado, seu acesso aos módulos correspondentes é liberado automaticamente e você recebe as instruções para entrar na área de membros.',
  },
  {
    q: 'Preciso já ter experiência prévia com hipnose integrativa?',
    a: 'Não. Toda a jornada começa com os fundamentos, guias de respiração, áudios orientados e acompanhamento próximo para que você evolua no seu ritmo.',
  },
];

export function LandingPage() {
  const { config } = useConfig();
  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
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
    apiFetch<{ products: PublicProduct[] }>('/api/public/products')
      .then((res) => setProducts(res.products))
      .catch(() => {})
      .finally(() => setLoadingProducts(false));
  }, []);

  const cleanWhatsApp = (config?.contact.whatsappNumber ?? '').replace(/\D/g, '');
  const waHref = cleanWhatsApp
    ? `https://wa.me/${cleanWhatsApp}?text=${encodeURIComponent(
        'Olá! Gostaria de saber mais sobre os programas da Camila Integrativa Mentoria.',
      )}`
    : '';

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
      <header className="sticky top-2.5 z-30 px-3 pt-safe sm:top-3 sm:px-6">
        <div className="uv-glass-nav relative mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 overflow-hidden rounded-full px-4 md:px-6">
          {/* Ultraviolet Rays & Specular Rim Effects */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-10 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#A855F7] to-transparent opacity-90"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -left-8 -top-6 h-20 w-40 rounded-full bg-[#A855F7]/30 blur-xl"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-6 -right-8 h-20 w-44 rounded-full bg-[#7E22CE]/25 blur-xl"
          />
          <span
            aria-hidden="true"
            className="uv-ray-beam pointer-events-none absolute inset-y-0 left-0 w-28 bg-gradient-to-r from-transparent via-[#C084FC]/55 to-transparent blur-[2px]"
          />

          <Link to="/" className="relative z-10 flex items-center">
            <BrandLogo variant="transparent" size="sm" />
          </Link>
          <div className="relative z-10 flex items-center gap-2">
            <a
              href="#apresentacao"
              className="hidden min-h-[44px] items-center rounded-full px-3.5 text-sm font-semibold text-[#3E0049] transition hover:bg-white/55 hover:text-[#6B21A8] sm:inline-flex"
            >
              Apresentação
            </a>
            <a
              href="#programas"
              className="hidden min-h-[44px] items-center rounded-full px-3.5 text-sm font-semibold text-[#3E0049] transition hover:bg-white/55 hover:text-[#6B21A8] sm:inline-flex"
            >
              Programas
            </a>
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
        </div>
      </header>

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

            <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 pb-safe">
              {/* Navegação da página */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#A86F05]">
                  Navegação
                </p>
                <nav className="space-y-2">
                  {[
                    { href: '#apresentacao', label: 'Apresentação em Vídeo', icon: PlayCircle },
                    { href: '#metodo', label: 'Método Integrativo', icon: Compass },
                    { href: '#programas', label: 'Programas & Mentorias', icon: Sparkles },
                    { href: '#faq', label: 'Dúvidas Frequentes', icon: FileText },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <a
                        key={item.href}
                        href={item.href}
                        onClick={() => setMenuOpen(false)}
                        className="flex min-h-[46px] items-center gap-3 rounded-xl border border-[#D4C4D8] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#3E0049] shadow-xs transition hover:border-[#3E0049] hover:bg-[#FAF6FB]"
                      >
                        <Icon className="h-4 w-4 text-[#C98C0E]" />
                        <span>{item.label}</span>
                      </a>
                    );
                  })}
                </nav>
              </div>

              {/* Redes Sociais & Atendimento */}
              {(waHref || config?.contact.instagramUrl || config?.contact.youtubeUrl || config?.contact.otherSocialUrl) && (
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#A86F05]">
                    Redes Sociais & Contato
                  </p>
                  <div className="space-y-2">
                    {waHref && (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noreferrer"
                        className="flex min-h-[46px] items-center justify-between gap-3 rounded-xl border border-[#BFE3CE] bg-[#F4FBF7] px-3.5 py-2.5 text-sm font-semibold text-[#17553B] shadow-xs transition hover:bg-[#E7F7EE]"
                      >
                        <span className="flex items-center gap-2.5">
                          <img src="/icons/whatsapp.png" alt="WhatsApp" className="h-5 w-5 object-contain" />
                          Falar no WhatsApp
                        </span>
                        <ExternalLink className="h-4 w-4 opacity-70" />
                      </a>
                    )}
                    {config?.contact.instagramUrl && (
                      <a
                        href={config.contact.instagramUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex min-h-[46px] items-center justify-between gap-3 rounded-xl border border-[#D4C4D8] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#3E0049] shadow-xs transition hover:border-[#3E0049] hover:bg-[#FAF6FB]"
                      >
                        <span className="flex items-center gap-2.5">
                          <img src="/icons/instagram.png" alt="Instagram" className="h-5 w-5 object-contain" />
                          Instagram
                        </span>
                        <ExternalLink className="h-4 w-4 opacity-70" />
                      </a>
                    )}
                    {config?.contact.youtubeUrl && (
                      <a
                        href={config.contact.youtubeUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex min-h-[46px] items-center justify-between gap-3 rounded-xl border border-[#D4C4D8] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#3E0049] shadow-xs transition hover:border-[#3E0049] hover:bg-[#FAF6FB]"
                      >
                        <span className="flex items-center gap-2.5">
                          <PlayCircle className="h-5 w-5 text-[#942435]" />
                          YouTube
                        </span>
                        <ExternalLink className="h-4 w-4 opacity-70" />
                      </a>
                    )}
                    {config?.contact.otherSocialUrl && (
                      <a
                        href={config.contact.otherSocialUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex min-h-[46px] items-center justify-between gap-3 rounded-xl border border-[#D4C4D8] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#3E0049] shadow-xs transition hover:border-[#3E0049] hover:bg-[#FAF6FB]"
                      >
                        <span className="flex items-center gap-2.5">
                          <Compass className="h-5 w-5 text-[#C98C0E]" />
                          Link Oficial
                        </span>
                        <ExternalLink className="h-4 w-4 opacity-70" />
                      </a>
                    )}
                  </div>
                </div>
              )}

              {/* Políticas & Termos */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#A86F05]">
                  Termos & Políticas
                </p>
                <div className="grid gap-2">
                  <Link
                    to="/termos"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-[44px] items-center justify-between rounded-xl border border-[#D4C4D8] bg-white px-3.5 py-2 text-xs font-semibold text-[#3E0049] transition hover:border-[#3E0049] hover:bg-[#FAF6FB]"
                  >
                    <span>Termos de Uso</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    to="/privacidade"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-[44px] items-center justify-between rounded-xl border border-[#D4C4D8] bg-white px-3.5 py-2 text-xs font-semibold text-[#3E0049] transition hover:border-[#3E0049] hover:bg-[#FAF6FB]"
                  >
                    <span>Privacidade (LGPD)</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    to="/reembolso"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-[44px] items-center justify-between rounded-xl border border-[#F0DCAD] bg-[#FFFDF6] px-3.5 py-2 text-xs font-semibold text-[#9A6306] transition hover:border-[#C98C0E]"
                  >
                    <span>Política de Reembolso (7 dias)</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    to="/cookies"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-[44px] items-center justify-between rounded-xl border border-[#D4C4D8] bg-white px-3.5 py-2 text-xs font-semibold text-[#3E0049] transition hover:border-[#3E0049] hover:bg-[#FAF6FB]"
                  >
                    <span>Preferências de Cookies</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>

            <div className="border-t border-[#E3D4E7] bg-white px-5 py-4 text-center space-y-2">
              <p className="text-[11px] font-medium text-[#564D58]">
                © {new Date().getFullYear()} Camila Machado Mentoria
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
            Desenvolvimento pessoal e profissional com profundidade e clareza
          </h1>

          <p className="mt-3.5 text-sm leading-relaxed text-[#564D58] sm:text-base">
            Um ambiente reservado e acolhedor para fortalecer sua autonomia emocional e acelerar
            seus próximos passos com acompanhamento próximo.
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
            title={config?.introVideo?.title || 'Apresentação Camila Machado Mentoria'}
          />
        </Card>
      </section>

      {/* Methodology / Pillars — 2x2 grid */}
      <section id="metodo" className="border-y border-[#E8E1D9] bg-white py-10 md:py-14">
        <div className="mx-auto max-w-5xl px-4 md:px-6">
          <div className="mb-6 text-center md:mb-8">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
              Método Integrativo
            </p>
            <h2 className="mt-1 font-display text-2xl font-semibold text-[#3E0049] sm:text-4xl">
              Estrutura pensada para sua evolução contínua
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <Card className="space-y-2 bg-[#FAF8F5]/80 p-3.5 sm:p-5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F4ECF6] text-[#3E0049] sm:h-11 sm:w-11 sm:rounded-2xl">
                <Headphones className="h-4 w-4 sm:h-5 sm:w-5" />
              </span>
              <h3 className="font-display text-lg font-semibold leading-snug text-[#3E0049] sm:text-2xl">
                Hipnose Integrativa
              </h3>
              <p className="text-xs leading-relaxed text-[#564D58] sm:text-sm">
                Áudios guiados e práticas para foco, tranquilidade emocional e clareza mental.
              </p>
            </Card>

            <Card className="space-y-2 bg-[#FAF8F5]/80 p-3.5 sm:p-5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FBF4E3] text-[#A86F05] sm:h-11 sm:w-11 sm:rounded-2xl">
                <Calendar className="h-4 w-4 sm:h-5 sm:w-5" />
              </span>
              <h3 className="font-display text-lg font-semibold leading-snug text-[#3E0049] sm:text-2xl">
                Mentorias ao Vivo
              </h3>
              <p className="text-xs leading-relaxed text-[#564D58] sm:text-sm">
                Sessões individuais 1:1 com duração mínima de 2 horas via Google Meet ou WhatsApp e lembretes automáticos.
              </p>
            </Card>

            <Card className="space-y-2 bg-[#FAF8F5]/80 p-3.5 sm:p-5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#ECF7F1] text-[#1C6445] sm:h-11 sm:w-11 sm:rounded-2xl">
                <BookOpen className="h-4 w-4 sm:h-5 sm:w-5" />
              </span>
              <h3 className="font-display text-lg font-semibold leading-snug text-[#3E0049] sm:text-2xl">
                Experiência Mobile
              </h3>
              <p className="text-xs leading-relaxed text-[#564D58] sm:text-sm">
                Área de membros simples no celular ou instalada como app (PWA), pronta no seu ritmo.
              </p>
            </Card>

            <Card className="space-y-2 bg-[#FAF8F5]/80 p-3.5 sm:p-5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F4ECF6] text-[#3E0049] sm:h-11 sm:w-11 sm:rounded-2xl">
                <Compass className="h-4 w-4 sm:h-5 sm:w-5" />
              </span>
              <h3 className="font-display text-lg font-semibold leading-snug text-[#3E0049] sm:text-2xl">
                Trilha Progressiva
              </h3>
              <p className="text-xs leading-relaxed text-[#564D58] sm:text-sm">
                Aulas organizadas por módulos com anotações pessoais e retomada de onde parou.
              </p>
            </Card>
          </div>
        </div>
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
          <div className="grid gap-4 md:grid-cols-2">
            <div className="h-56 animate-pulse rounded-2xl border border-[#E8E1D9] bg-white" />
            <div className="h-56 animate-pulse rounded-2xl border border-[#E8E1D9] bg-white" />
          </div>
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
              <Card
                padding="none"
                className={`mx-auto flex h-full w-full max-w-[310px] flex-col justify-between overflow-hidden md:max-w-none ${
                  prod.featured
                    ? 'border-[#C98C0E] ring-1 ring-[#C98C0E]/35'
                    : 'border-[#B69BC0]'
                }`}
              >
                <div>
                  <div
                    className={`h-1.5 w-full ${
                      prod.featured ? 'bg-[#C98C0E]' : 'bg-[#3E0049]'
                    }`}
                  />
                  {prod.cover_image_url && (
                    <img
                      src={prod.cover_image_url}
                      alt={prod.name}
                      className="h-32 w-full object-cover"
                    />
                  )}
                  <div className="p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {prod.featured ? (
                          <Badge tone="gold">Destaque</Badge>
                        ) : (
                          <Badge tone="plum">Programa</Badge>
                        )}
                        <Badge tone="neutral">
                          {BILLING_CYCLE_LABELS[prod.billing_cycle ?? 'avulsa']}
                        </Badge>
                      </div>
                      <span className="text-[11px] font-medium text-[#594E5C]">
                        {prod.access_duration_days
                          ? `${prod.access_duration_days} dias`
                          : 'Contínuo'}
                      </span>
                    </div>

                    <h3 className="mt-2.5 font-display text-xl font-semibold leading-snug text-[#3E0049] sm:text-2xl">
                      {prod.name}
                    </h3>
                    <p className="mt-0.5 text-[11px] font-semibold text-[#A86F05]">
                      {MENTORSHIP_FORMAT_LABELS[prod.mentorship_format ?? 'individual']}
                    </p>
                    <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-[#433946] sm:text-[13px]">
                      {prod.description}
                    </p>

                    {prod.individual_mentorships_count > 0 && prod.mentorship_format !== 'conteudo' ? (
                      <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#F4ECF6] px-2.5 py-1 text-[#3E0049]">
                          <Sparkles className="h-3 w-3" />
                          {prod.individual_mentorships_count} mentoria(s) 1:1
                        </span>
                      </div>
                    ) : (
                      <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#FAF6EC] px-2.5 py-1 text-[#945D06]">
                          <BookOpen className="h-3 w-3" />
                          Acesso aos cursos • Sem sessões 1:1
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="border-t border-[#E6DFD6] bg-[#FAF8F5] px-4 py-3 sm:px-5">
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#594E5C]">
                        Investimento
                      </span>
                      <span className="whitespace-nowrap text-base font-bold text-[#3E0049] sm:text-lg">
                        {formatPriceWithCycle(prod.price_cents, prod.billing_cycle)}
                      </span>
                    </div>
                    <Link to={`/checkout/${prod.slug}`} className="block">
                      <Button
                        size="md"
                        fullWidth
                        variant={prod.featured ? 'primary' : 'gold'}
                        className="whitespace-nowrap"
                      >
                        Inscrever-se
                        <ArrowRight className="h-4 w-4 shrink-0" />
                      </Button>
                    </Link>
                  </div>
                </div>
              </Card>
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
      <footer className="border-t border-[#E8E1D9] bg-[#FAF8F5] py-10 pb-safe">
        <div className="mx-auto max-w-5xl px-4 md:px-6">
          <div className="flex flex-col items-center justify-between gap-6 md:flex-row">
            <div className="text-center md:text-left">
              <BrandLogo variant="transparent" size="md" className="mx-auto md:mx-0" />
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {waHref && (
                <a href={waHref} target="_blank" rel="noreferrer">
                  <Button size="sm" variant="outline" className="border-[#CFEAD9] bg-[#F4FBF7] text-[#17553B] hover:bg-[#E7F7EE]">
                    <img src="/icons/whatsapp.png" alt="WhatsApp" className="h-5 w-5 shrink-0 object-contain" />
                    Falar no WhatsApp
                  </Button>
                </a>
              )}
              {config?.contact.instagramUrl && (
                <a href={config.contact.instagramUrl} target="_blank" rel="noreferrer">
                  <Button size="sm" variant="outline">
                    <img src="/icons/instagram.png" alt="Instagram" className="h-5 w-5 shrink-0 object-contain" />
                    Instagram
                  </Button>
                </a>
              )}
            </div>
          </div>

          <div className="mt-8 flex flex-col items-center gap-4 border-t border-[#D4C4D8] pt-6 text-xs md:flex-row md:justify-between">
            <div className="flex flex-col items-center gap-1.5 text-center md:items-start md:text-left">
              <span className="font-medium text-[#564D58]">
                © {new Date().getFullYear()} Camila Machado Mentoria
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
            <div className="flex flex-wrap items-center justify-center gap-2 pb-2">
              <Link
                to="/validar-certificado"
                className="inline-flex min-h-[36px] items-center rounded-full border border-[#D4C4D8] bg-white px-3.5 py-1.5 font-semibold text-[#3E0049] shadow-xs transition hover:border-[#3E0049] hover:bg-[#F7F1FA]"
              >
                Validar Certificado
              </Link>
              <Link
                to="/termos"
                className="inline-flex min-h-[36px] items-center rounded-full border border-[#D4C4D8] bg-white px-3.5 py-1.5 font-semibold text-[#3E0049] shadow-xs transition hover:border-[#3E0049] hover:bg-[#F7F1FA]"
              >
                Termos de Uso
              </Link>
              <Link
                to="/privacidade"
                className="inline-flex min-h-[36px] items-center rounded-full border border-[#D4C4D8] bg-white px-3.5 py-1.5 font-semibold text-[#3E0049] shadow-xs transition hover:border-[#3E0049] hover:bg-[#F7F1FA]"
              >
                Privacidade (LGPD)
              </Link>
              <Link
                to="/cookies"
                className="inline-flex min-h-[36px] items-center rounded-full border border-[#D4C4D8] bg-white px-3.5 py-1.5 font-semibold text-[#3E0049] shadow-xs transition hover:border-[#3E0049] hover:bg-[#F7F1FA]"
              >
                Cookies
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
