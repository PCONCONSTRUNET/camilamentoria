import React, { useEffect, useState } from 'react';
import { Award, Download, ExternalLink, FileImage } from 'lucide-react';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import {
  downloadCertificatePdf,
  downloadCertificatePng,
  getCertificateVerifyUrl,
  renderCertificateDataUrl,
  type CertificateRenderInput,
} from '../../lib/certificateGenerator';
import { useToast } from '../../context/ToastContext';

interface CertificatePreviewModalProps {
  open: boolean;
  onClose: () => void;
  certificate: CertificateRenderInput | null;
}

export function CertificatePreviewModal({
  open,
  onClose,
  certificate,
}: CertificatePreviewModalProps) {
  const { showToast } = useToast();
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [rendering, setRendering] = useState(false);
  const [downloading, setDownloading] = useState<'pdf' | 'png' | null>(null);

  useEffect(() => {
    if (!open || !certificate) {
      setPreviewUrl('');
      return;
    }
    let active = true;
    setRendering(true);
    renderCertificateDataUrl(certificate)
      .then((url) => {
        if (active) setPreviewUrl(url);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setRendering(false);
      });
    return () => {
      active = false;
    };
  }, [open, certificate]);

  async function handleDownload(format: 'pdf' | 'png') {
    if (!certificate) return;
    setDownloading(format);
    try {
      if (format === 'pdf') {
        await downloadCertificatePdf(certificate);
        showToast('Certificado PDF baixado com sucesso!', 'success');
      } else {
        await downloadCertificatePng(certificate);
        showToast('Certificado PNG baixado com sucesso!', 'success');
      }
    } catch {
      showToast('Não foi possível gerar o arquivo do certificado.', 'error');
    } finally {
      setDownloading(null);
    }
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Certificado — Mentoria ELO"
      subtitle={
        certificate?.certificateCode
          ? `Código de autenticidade: ${certificate.certificateCode}`
          : 'Prévia oficial preenchida'
      }
      maxWidthClass="md:max-w-3xl"
    >
      {certificate && (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-2xl border-[1.5px] border-[#C9B3D1] bg-[#FAF8F5] shadow-sm">
            {rendering || !previewUrl ? (
              <div className="flex aspect-video w-full items-center justify-center gap-2 text-sm font-medium text-[#594E5C]">
                <Award className="h-5 w-5 animate-pulse text-[#C98C0E]" />
                Gerando prévia do certificado...
              </div>
            ) : (
              <img
                src={previewUrl}
                alt={`Certificado de ${certificate.participantName}`}
                className="w-full object-contain"
              />
            )}
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <Button
              fullWidth
              size="lg"
              variant="primary"
              loading={downloading === 'pdf'}
              onClick={() => void handleDownload('pdf')}
            >
              <Download className="h-4 w-4" />
              Baixar em PDF
            </Button>
            <Button
              fullWidth
              size="lg"
              variant="outline"
              loading={downloading === 'png'}
              onClick={() => void handleDownload('png')}
            >
              <FileImage className="h-4 w-4" />
              Baixar Imagem (PNG)
            </Button>
          </div>

          {certificate.certificateCode && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] px-3.5 py-2.5 text-xs">
              <span className="truncate text-[#594E5C]">
                Link do QR Code:{' '}
                <strong className="text-[#3E0049]">
                  {getCertificateVerifyUrl(certificate.certificateCode)}
                </strong>
              </span>
              <a
                href={`/validar-certificado/${encodeURIComponent(certificate.certificateCode)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#3E0049] hover:underline"
              >
                Validar online
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
