import React from 'react';
import { Clock, ExternalLink, Mail, Youtube } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { useConfig } from '../../context/ConfigContext';
import { formatPhoneBrMask } from '../../lib/api';

function formatWhatsAppDisplay(raw: string | undefined): string {
  const digits = (raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  const local = digits.startsWith('55') && digits.length >= 12 ? digits.slice(2) : digits;
  return formatPhoneBrMask(local);
}

function formatInstagramHandle(url: string | undefined): string {
  if (!url) return 'Conteúdos e bastidores';
  try {
    const pathname = new URL(url).pathname.replace(/^\/+|\/+$/g, '');
    if (pathname) return `@${pathname.split('/')[0]}`;
  } catch {
    // fallback
  }
  return 'Conteúdos e bastidores';
}

export function MemberContactPage() {
  const { config } = useConfig();
  const c = config?.contact;
  const cleanWhatsApp = (c?.whatsappNumber ?? '').replace(/\D/g, '');
  const fullWhatsApp = cleanWhatsApp
    ? cleanWhatsApp.startsWith('55')
      ? cleanWhatsApp
      : `55${cleanWhatsApp}`
    : '';
  const waHref = fullWhatsApp
    ? `https://wa.me/${fullWhatsApp}?text=${encodeURIComponent('Olá! Sou membro da Camila Integrativa Mentoria e gostaria de falar com o suporte.')}`
    : '';

  return (
    <div className="space-y-5 animate-fade-slide">
      <div>
        <h1 className="font-display text-3xl font-semibold text-[#3E0049]">Contato & Suporte</h1>
        <p className="mt-1 text-sm leading-relaxed text-[#665B69]">
          {c?.supportMessage ||
            'Estamos aqui para acompanhar sua jornada. Escolha o canal oficial de atendimento abaixo.'}
        </p>
      </div>

      {c?.attendanceHours && (
        <Card className="border-[#F0DCAD] bg-[#FFFDF8]">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FBF4E3] text-[#A86F05]">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[#9A6306]">
                Horário de atendimento
              </p>
              <p className="mt-0.5 text-sm font-medium text-[#1F1722]">{c.attendanceHours}</p>
            </div>
          </div>
        </Card>
      )}

      <div className="space-y-3">
        {waHref && (
          <a href={waHref} target="_blank" rel="noreferrer" className="block">
            <Card className="flex items-center justify-between gap-3 transition hover:border-[#3E0049]">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#ECF7F1]">
                  <img src="/icons/whatsapp.png" alt="WhatsApp" className="h-7 w-7 object-contain" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-[#1F1722]">WhatsApp Oficial</p>
                  <p className="text-xs text-[#665B69]">{formatWhatsAppDisplay(c?.whatsappNumber)}</p>
                </div>
              </div>
              <Button size="sm" variant="primary">
                Conversar
              </Button>
            </Card>
          </a>
        )}

        {c?.contactEmail && (
          <a href={`mailto:${c.contactEmail}`} className="block">
            <Card className="flex items-center justify-between gap-3 transition hover:border-[#3E0049]">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F4ECF6] text-[#3E0049]">
                  <Mail className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1F1722]">E-mail de Suporte</p>
                  <p className="truncate text-xs text-[#665B69]">{c.contactEmail}</p>
                </div>
              </div>
              <ExternalLink className="h-4 w-4 shrink-0 text-[#665B69]" />
            </Card>
          </a>
        )}

        {c?.instagramUrl && (
          <a href={c.instagramUrl} target="_blank" rel="noreferrer" className="block">
            <Card className="flex items-center justify-between gap-3 transition hover:border-[#3E0049]">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FAF6FB]">
                  <img src="/icons/instagram.png" alt="Instagram" className="h-7 w-7 object-contain" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-[#1F1722]">Instagram</p>
                  <p className="text-xs text-[#665B69]">{formatInstagramHandle(c.instagramUrl)}</p>
                </div>
              </div>
              <ExternalLink className="h-4 w-4 shrink-0 text-[#665B69]" />
            </Card>
          </a>
        )}

        {c?.youtubeUrl && (
          <a href={c.youtubeUrl} target="_blank" rel="noreferrer" className="block">
            <Card className="flex items-center justify-between gap-3 transition hover:border-[#3E0049]">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FDF0F2] text-[#9E2A3B]">
                  <Youtube className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-[#1F1722]">YouTube</p>
                  <p className="text-xs text-[#665B69]">Canal oficial</p>
                </div>
              </div>
              <ExternalLink className="h-4 w-4 shrink-0 text-[#665B69]" />
            </Card>
          </a>
        )}
      </div>
    </div>
  );
}
