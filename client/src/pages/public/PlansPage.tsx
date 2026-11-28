import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { EmailIcon } from '../../components/ui/BrandChannelIcon';
import { ProductPlanCard } from '../../components/public/ProductPlanCard';
import { useConfig } from '../../context/ConfigContext';
import { apiFetch, type PublicProduct } from '../../lib/api';
import seloGarantia from '../../assets/selo-garantia.webp';

/** Dedicated public Plans page listing all active mentorship plans and programs. */
export function PlansPage() {
  const { config } = useConfig();
  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ products: PublicProduct[] }>('/api/public/products?all=1')
      .then((res) => setProducts(res.products))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const cleanWhatsApp = (config?.contact.whatsappNumber ?? '').replace(/\D/g, '');
  const waHref = cleanWhatsApp
    ? `https://wa.me/${cleanWhatsApp}?text=${encodeURIComponent(
        'Olá! Gostaria de tirar dúvidas sobre os planos da Camila Integrativa Mentoria.',
      )}`
    : '';
  const contactEmail = config?.contact.contactEmail?.trim() ?? '';
  const emailHref = contactEmail ? `mailto:${contactEmail}` : '';

  return (
    <div className="flex min-h-dvh flex-col bg-[#FAF8F5] text-[#1F1722]">
      {/* Floating Navbar */}
      <header className="sticky top-2.5 z-30 px-3 pt-safe sm:top-3 sm:px-6">
        <div className="uv-glass-nav relative mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 overflow-hidden rounded-full px-4 md:px-6">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-10 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#A855F7] to-transparent opacity-90"
          />
          <Link to="/" className="relative z-10 flex items-center">
            <BrandLogo variant="transparent" size="sm" />
          </Link>
          <div className="relative z-10 flex items-center gap-2">
            <Link
              to="/"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-[#3E0049] transition hover:bg-white/60 sm:text-sm"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Início
            </Link>
            <span className="inline-flex min-h-[40px] items-center rounded-full bg-[#3E0049] px-3.5 text-xs font-semibold text-white shadow-xs sm:text-sm">
              Planos
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 md:px-6 md:py-14">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
            Planos & Mentorias
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold leading-tight text-[#3E0049] sm:text-5xl">
            Planos disponíveis para a sua jornada
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#564D58] sm:text-base">
            Escolha o acompanhamento ideal para o seu momento. Todos os programas contam com acesso
            individual e liberação automática após confirmação.
          </p>
          <div className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#1C6445]">
            <ShieldCheck className="h-4 w-4" />
            Pagamento protegido • Garantia de 7 dias
          </div>
        </div>

        <div className="mt-8">
          {loading ? (
            <div className="grid gap-5 md:grid-cols-2">
              <div className="h-72 animate-pulse rounded-2xl border border-[#E8E1D9] bg-white" />
              <div className="h-72 animate-pulse rounded-2xl border border-[#E8E1D9] bg-white" />
            </div>
          ) : products.length === 0 ? (
            <Card className="py-10 text-center">
              <p className="text-sm text-[#665B69]">
                Novos planos e turmas serão abertos em breve. Fale conosco para entrar na lista de espera.
              </p>
            </Card>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2">
              {products.map((prod) => (
                <ProductPlanCard key={prod.id} product={prod} />
              ))}
            </div>
          )}
        </div>

        {/* 7-Day Guarantee Strip */}
        <Card className="mt-10 border-[#F0DCAD] bg-[#FFFDF8]">
          <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
            <img
              src={seloGarantia}
              alt="Selo Garantia 7 Dias"
              className="h-24 w-24 shrink-0 object-contain"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <Badge tone="gold">Garantia Exclusiva de 7 Dias</Badge>
              <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                Experimente com tranquilidade por 7 dias
              </h2>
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
      </main>

      <footer className="border-t border-[#E8E1D9] bg-[#FAF8F5] py-8 pb-safe">
        <div className="mx-auto max-w-5xl px-4 md:px-6">
          <div className="flex flex-col items-center justify-between gap-4 md:flex-row">
            <BrandLogo variant="transparent" size="md" />
            <div className="flex items-center justify-center gap-2">
              {waHref && (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Falar no WhatsApp"
                  title="Falar no WhatsApp"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[#CFEAD9] bg-[#F4FBF7] shadow-xs transition hover:bg-[#E7F7EE]"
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
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[#D4C4D8] bg-white shadow-xs transition hover:border-[#3E0049]"
                >
                  <img src="/icons/instagram.png" alt="Instagram" className="h-4.5 w-4.5 object-contain" />
                </a>
              )}
              {emailHref && (
                <a
                  href={emailHref}
                  aria-label="Enviar e-mail"
                  title={contactEmail}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[#D4C4D8] bg-white shadow-xs transition hover:border-[#3E0049]"
                >
                  <EmailIcon size={18} />
                </a>
              )}
            </div>
          </div>

          <div className="mt-6 flex flex-col items-center gap-3 border-t border-[#D4C4D8] pt-5 text-xs md:flex-row md:justify-between">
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
    </div>
  );
}
