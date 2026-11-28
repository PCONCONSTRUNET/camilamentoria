import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Search,
  Share2,
} from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { Button } from '../../components/ui/Button';
import { apiFetch, ApiError, formatDateTimeSp } from '../../lib/api';
import { renderCertificateDataUrl } from '../../lib/certificateGenerator';

interface VerifiedCertificate {
  certificateCode: string;
  participantName: string;
  programName: string;
  workloadHours: number;
  completionDate: string;
  sessionsCompleted: number;
  issuedAt: string;
}

export function ValidateCertificatePage() {
  const { code } = useParams();
  const navigate = useNavigate();

  const [inputCode, setInputCode] = useState(code ?? '');
  const [loading, setLoading] = useState(Boolean(code));
  const [result, setResult] = useState<VerifiedCertificate | null>(null);
  const [error, setError] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [showSearchInVerified, setShowSearchInVerified] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  async function verifyCode(targetCode: string) {
    const clean = targetCode.trim().toUpperCase();
    if (!clean) {
      setError('Digite o código de autenticidade (ex: ELO-A1B2C3).');
      setResult(null);
      return;
    }
    setLoading(true);
    setError('');
    setPreviewUrl('');
    try {
      const res = await apiFetch<{ valid: boolean; certificate: VerifiedCertificate }>(
        `/api/public/certificates/verify/${encodeURIComponent(clean)}`,
      );
      setResult(res.certificate);
      setShowSearchInVerified(false);
    } catch (err) {
      setResult(null);
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível validar o código neste momento.',
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (code) {
      setInputCode(code);
      void verifyCode(code);
    } else {
      setLoading(false);
      setResult(null);
      setError('');
      setShowSearchInVerified(false);
    }
  }, [code]);

  useEffect(() => {
    if (!result) {
      setPreviewUrl('');
      return;
    }
    let active = true;
    renderCertificateDataUrl({
      participantName: result.participantName,
      workloadHours: result.workloadHours,
      completionDate: result.completionDate,
      certificateCode: result.certificateCode,
    })
      .then((url) => {
        if (active) setPreviewUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [result]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = inputCode.trim().toUpperCase();
    if (!clean) {
      void verifyCode('');
      return;
    }
    if (clean !== (code ?? '').toUpperCase()) {
      navigate(`/validar-certificado/${encodeURIComponent(clean)}`);
    } else {
      void verifyCode(clean);
    }
  }

  async function handleCopyCode() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.certificateCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {}
  }

  async function handleShareValidation() {
    if (!result) return;
    const shareUrl = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Certificado Autêntico — ${result.participantName}`,
          text: `Certificado ${result.certificateCode} — Mentoria ELO.`,
          url: shareUrl,
        });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {}
  }

  return (
    <div className="min-h-dvh bg-[#FAF8F5] text-[#1F1722] pb-safe">
      {/* Floating Navbar (Brand standard) */}
      <div className="sticky top-3.5 z-40 px-3.5 pt-floating-nav sm:top-4 sm:px-6">
        <div className="relative mx-auto max-w-4xl">
          <div className="pointer-events-none absolute -inset-x-2 -inset-y-1 rounded-full bg-gradient-to-r from-[#A855F7]/25 via-[#C084FC]/18 to-[#7E22CE]/25 blur-lg" />
          <header className="uv-glass-nav relative flex items-center justify-between gap-2 overflow-hidden rounded-full px-4 py-2 sm:px-6 sm:py-2.5">
            <span className="pointer-events-none absolute inset-x-10 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-[#A855F7] to-transparent opacity-80" />
            <span className="uv-ray-beam pointer-events-none absolute inset-y-0 w-36 bg-gradient-to-r from-transparent via-[#C084FC]/25 to-transparent blur-[1px]" />

            <Link
              to="/"
              className="relative z-10 inline-flex items-center gap-1.5 text-xs font-semibold text-[#3E0049] transition hover:opacity-75 sm:text-sm"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Voltar ao site</span>
            </Link>

            <Link to="/" className="relative z-10 flex items-center">
              <BrandLogo variant="transparent" size="sm" />
            </Link>
          </header>
        </div>
      </div>

      <main className="mx-auto max-w-3xl px-4 pb-12 pt-7 sm:px-6 sm:pt-10 space-y-6">
        {/* Clean Editorial Search State */}
        {(!result || loading) && (
          <div className="space-y-6">
            <div className="mx-auto max-w-xl text-center space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#A86F05]">
                Mentoria ELO — Camila Machado
              </p>
              <h1 className="font-display text-3xl font-semibold leading-tight text-[#3E0049] sm:text-4xl">
                Validar Autenticidade do Certificado
              </h1>
              <p className="text-sm leading-relaxed text-[#594E5C]">
                Consulte o código impresso no certificado para confirmar sua validade e visualizar o
                documento registrado.
              </p>
            </div>

            <div className="overflow-hidden rounded-2xl border border-[#DFD2E3] border-t-2 border-t-[#C98C0E] bg-white p-5 shadow-xs sm:p-7">
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="cert-code-input"
                    className="block text-xs font-semibold uppercase tracking-[0.12em] text-[#594E5C]"
                  >
                    Código do certificado
                  </label>
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#746978]" />
                      <input
                        id="cert-code-input"
                        type="text"
                        placeholder="Ex: ELO-A1B2C3"
                        value={inputCode}
                        onChange={(e) => setInputCode(e.target.value.toUpperCase())}
                        className="min-h-[46px] w-full rounded-xl border border-[#CBB9CE] bg-[#FAF8F5] pl-10 pr-3.5 font-mono text-sm font-semibold uppercase tracking-wider text-[#3E0049] transition focus:border-[#3E0049] focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div className="flex justify-center sm:justify-start">
                      <Button type="submit" size="md" loading={loading} className="px-7 min-h-[46px]">
                        Verificar autenticidade
                      </Button>
                    </div>
                  </div>
                </div>
              </form>

              <div className="mt-5 border-t border-[#EFE8F2] pt-4 text-xs leading-relaxed text-[#665B69]">
                Ao escanear o QR Code presente no certificado, a conferência é aberta diretamente com
                os dados da participante, carga horária e cópia oficial emitida.
              </div>
            </div>
          </div>
        )}

        {/* Loading State */}
        {loading && (
          <div className="rounded-2xl border border-[#DFD2E3] bg-white px-5 py-8 text-center">
            <p className="text-sm font-medium text-[#594E5C]">
              Consultando registro do certificado...
            </p>
          </div>
        )}

        {/* Error State */}
        {!loading && error && (
          <div className="rounded-2xl border border-[#ECC3C9] bg-[#FDF4F5] p-5 space-y-1.5">
            <div className="flex items-center gap-2 text-[#942435]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <h2 className="text-sm font-bold">Certificado não encontrado</h2>
            </div>
            <p className="text-sm text-[#6E1A27]">{error}</p>
          </div>
        )}

        {/* Verified Result — Editorial Document Sheet */}
        {!loading && result && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <span className="text-xs font-medium text-[#594E5C]">
                Consulta pública de registro
              </span>
              <button
                type="button"
                onClick={() => setShowSearchInVerified((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3E0049] hover:underline"
              >
                <Search className="h-3.5 w-3.5" />
                {showSearchInVerified ? 'Fechar busca' : 'Consultar outro código'}
              </button>
            </div>

            {showSearchInVerified && (
              <div className="rounded-2xl border border-[#DFD2E3] bg-white p-4 shadow-xs">
                <form onSubmit={handleSubmit} className="flex flex-col gap-2.5 sm:flex-row">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#746978]" />
                    <input
                      type="text"
                      placeholder="Ex: ELO-A1B2C3"
                      value={inputCode}
                      onChange={(e) => setInputCode(e.target.value.toUpperCase())}
                      className="min-h-[44px] w-full rounded-xl border border-[#CBB9CE] bg-[#FAF8F5] pl-10 pr-3.5 font-mono text-sm font-semibold uppercase tracking-wider text-[#3E0049] focus:border-[#3E0049] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="flex justify-center sm:justify-start">
                    <Button type="submit" size="md" loading={loading} className="px-6">
                      Verificar
                    </Button>
                  </div>
                </form>
              </div>
            )}

            <article className="overflow-hidden rounded-2xl border border-[#DFD2E3] bg-white shadow-xs">
              <div className="h-1 w-full bg-gradient-to-r from-[#3E0049] via-[#C98C0E] to-[#1C6445]" />

              {/* Participant & Status Header */}
              <div className="flex flex-col gap-3 border-b border-[#EFE8F2] px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.1em] text-[#1C6445]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Certificado Autêntico e Válido</span>
                  </div>
                  <h1 className="font-display text-2xl font-semibold leading-tight text-[#3E0049] sm:text-3xl">
                    {result.participantName}
                  </h1>
                </div>

                <button
                  type="button"
                  onClick={handleCopyCode}
                  title="Copiar código"
                  className="inline-flex items-center gap-2 self-start rounded-lg border border-[#E5D3A7] bg-[#FBF7EE] px-3 py-1.5 font-mono text-xs font-bold tracking-wider text-[#8A5A05] transition hover:border-[#C98C0E] sm:self-center"
                >
                  <span>{result.certificateCode}</span>
                  {copiedCode ? (
                    <Check className="h-3.5 w-3.5 text-[#1C6445]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 opacity-75" />
                  )}
                </button>
              </div>

              {/* Clean Architectural Ledger (2x2 on mobile, 4 cols on desktop) */}
              <dl className="grid grid-cols-2 divide-x divide-y divide-[#EFE8F2] border-b border-[#EFE8F2] sm:grid-cols-4 sm:divide-y-0">
                <div className="px-4 py-3.5 sm:px-6">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#746978]">
                    Programa
                  </dt>
                  <dd className="mt-0.5 text-sm font-semibold text-[#3E0049]">
                    {result.programName}
                  </dd>
                </div>

                <div className="px-4 py-3.5 sm:px-6">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#746978]">
                    Carga Horária
                  </dt>
                  <dd className="mt-0.5 text-sm font-semibold text-[#1F1722]">
                    {result.workloadHours} horas
                  </dd>
                </div>

                <div className="px-4 py-3.5 sm:px-6">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#746978]">
                    Conclusão
                  </dt>
                  <dd className="mt-0.5 text-sm font-semibold text-[#1F1722]">
                    {result.completionDate.split('-').reverse().join('/')}
                  </dd>
                </div>

                <div className="px-4 py-3.5 sm:px-6">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#746978]">
                    Emitido em
                  </dt>
                  <dd className="mt-0.5 text-sm font-semibold text-[#1F1722]">
                    {formatDateTimeSp(result.issuedAt).date}
                  </dd>
                </div>
              </dl>

              {/* Official Certificate Preview */}
              {previewUrl && (
                <div className="space-y-4 p-4 sm:p-6">
                  <div className="overflow-hidden rounded-xl border border-[#DFD2E3] bg-[#FAF8F5] p-1.5 sm:p-2">
                    <img
                      src={previewUrl}
                      alt={`Certificado validado de ${result.participantName}`}
                      className="w-full rounded-lg object-contain"
                    />
                  </div>

                  <div className="flex flex-col items-center justify-between gap-3 pt-1 sm:flex-row">
                    <p className="text-xs text-[#665B69]">
                      Emissão oficial <span className="font-semibold text-[#3E0049]">Mentoria ELO — Camila Machado</span>
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={handleShareValidation}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#D4C4D8] bg-white px-4 py-1.5 text-xs font-semibold text-[#3E0049] transition hover:border-[#3E0049]"
                      >
                        {copiedLink ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#1C6445]" />
                            Link copiado
                          </>
                        ) : (
                          <>
                            <Share2 className="h-3.5 w-3.5" />
                            Compartilhar
                          </>
                        )}
                      </button>
                      <a
                        href={previewUrl}
                        download={`certificado-${result.certificateCode}.png`}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#3E0049] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#520861]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Baixar certificado
                      </a>
                    </div>
                  </div>
                </div>
              )}
            </article>
          </div>
        )}
      </main>
    </div>
  );
}
