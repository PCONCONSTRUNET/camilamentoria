import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, CheckCircle2, Copy, ExternalLink, KeyRound, Users } from 'lucide-react';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { WhatsAppIcon } from '../ui/BrandChannelIcon';
import { useToast } from '../../context/ToastContext';

export interface ManualAccessCredentials {
  clientId: string;
  fullName: string;
  email: string;
  phone?: string;
  password: string;
  grantedProducts?: string[];
  loginUrl?: string;
  isPasswordReset?: boolean;
}

export function generateManualAccessPassword(): string {
  const words = ['Elo', 'Luz', 'Vida', 'Foco', 'Guia'];
  const word = words[Math.floor(Math.random() * words.length)] ?? 'Elo';
  const num = Math.floor(1000 + Math.random() * 9000);
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const tail = chars[Math.floor(Math.random() * chars.length)] ?? 'M';
  return `${word}@${num}${tail}`;
}

export function ManualAccessCredentialsSheet({
  credentials,
  onClose,
}: {
  credentials: ManualAccessCredentials | null;
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);

  if (!credentials) return null;

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://camilamentoriaelo.vercel.app';
  const loginUrl =
    credentials.loginUrl && credentials.loginUrl.startsWith('http')
      ? credentials.loginUrl
      : `${origin}/membros/login`;

  const firstName = credentials.fullName.trim().split(' ')[0] || 'Olá';
  const productsLine =
    credentials.grantedProducts && credentials.grantedProducts.length > 0
      ? `\nPrograma(s) liberado(s): ${credentials.grantedProducts.join(', ')}`
      : '';

  const shareMessage = [
    `Olá ${firstName}! Seu acesso à Área de Membros da Mentoria ELO está liberado.${productsLine}`,
    '',
    `Link de acesso: ${loginUrl}`,
    `E-mail: ${credentials.email}`,
    `Senha: ${credentials.password}`,
    '',
    'Ao entrar, você pode alterar sua senha na aba Perfil.',
  ].join('\n');

  const digits = (credentials.phone || '').replace(/\D/g, '');
  const waPhone = digits ? (digits.startsWith('55') ? digits : `55${digits}`) : '';
  const waHref = waPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(shareMessage)}`
    : `https://wa.me/?text=${encodeURIComponent(shareMessage)}`;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(shareMessage);
      setCopied(true);
      showToast('Mensagem com login e senha copiada!', 'success');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      showToast('Não foi possível copiar automaticamente.', 'error');
    }
  }

  return (
    <BottomSheet
      open={Boolean(credentials)}
      onClose={onClose}
      title={credentials.isPasswordReset ? 'Nova senha definida!' : 'Acesso manual criado!'}
      subtitle={credentials.fullName}
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-2xl border border-[#CBE7D8] bg-[#ECF7F1] p-3.5 text-xs text-[#17553B]">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="leading-relaxed">
            {credentials.isPasswordReset
              ? 'A nova senha já está valendo. Envie os dados abaixo para a cliente entrar na Área de Membros.'
              : 'A conta já está ativa na Área de Membros. Copie ou envie os dados de acesso diretamente pelo WhatsApp.'}
          </p>
        </div>

        <div className="space-y-2.5 rounded-2xl border border-[#DFD2E3] bg-[#FAF8F5] p-4 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#665B69]">Link da Área de Membros</span>
            <a
              href={loginUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#3E0049] underline"
            >
              /membros/login
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ECE5DE] pt-2">
            <span className="text-[#665B69]">E-mail de login</span>
            <span className="break-all font-semibold text-[#1F1722]">{credentials.email}</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ECE5DE] pt-2">
            <span className="inline-flex items-center gap-1 text-[#665B69]">
              <KeyRound className="h-3.5 w-3.5 text-[#A86F05]" />
              Senha
            </span>
            <span className="rounded-lg bg-white px-2.5 py-1 font-mono text-sm font-bold text-[#3E0049] border border-[#E2D6E6]">
              {credentials.password}
            </span>
          </div>
          {credentials.grantedProducts && credentials.grantedProducts.length > 0 && (
            <div className="border-t border-[#ECE5DE] pt-2">
              <span className="text-[#665B69]">Acesso liberado:</span>
              <p className="mt-0.5 font-semibold text-[#1C6445]">
                {credentials.grantedProducts.join(' • ')}
              </p>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Button type="button" variant="secondary" fullWidth onClick={() => void handleCopy()}>
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? 'Copiado!' : 'Copiar acesso'}
          </Button>
          <a href={waHref} target="_blank" rel="noreferrer" className="w-full">
            <Button type="button" variant="primary" fullWidth>
              <WhatsAppIcon size={16} />
              Enviar no WhatsApp
            </Button>
          </a>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFEAE4] pt-3">
          <Link to={`/studio-elo-7k9m/clientes/${credentials.clientId}`} onClick={onClose}>
            <Button type="button" size="sm" variant="outline">
              <Users className="h-3.5 w-3.5" />
              Abrir ficha (aulas / brindes)
            </Button>
          </Link>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            Concluir
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}
