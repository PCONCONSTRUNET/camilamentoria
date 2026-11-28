import React, { useEffect, useState } from 'react';
import { Download, FileImage, FileText } from 'lucide-react';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import {
  downloadReceiptPdf,
  downloadReceiptPng,
  renderReceiptDataUrl,
  type ReceiptDocumentInput,
} from '../../lib/receiptGenerator';
import { useToast } from '../../context/ToastContext';

interface ReceiptPreviewModalProps {
  open: boolean;
  onClose: () => void;
  receipt: ReceiptDocumentInput | null;
}

export function ReceiptPreviewModal({ open, onClose, receipt }: ReceiptPreviewModalProps) {
  const { showToast } = useToast();
  const [previewUrl, setPreviewUrl] = useState('');
  const [rendering, setRendering] = useState(false);
  const [downloading, setDownloading] = useState<'pdf' | 'png' | null>(null);

  useEffect(() => {
    if (!open || !receipt) {
      setPreviewUrl('');
      return;
    }
    let active = true;
    setRendering(true);
    renderReceiptDataUrl(receipt)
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
  }, [open, receipt]);

  async function handleDownload(format: 'pdf' | 'png') {
    if (!receipt) return;
    setDownloading(format);
    try {
      if (format === 'pdf') {
        await downloadReceiptPdf(receipt);
        showToast('Comprovante PDF baixado com sucesso!', 'success');
      } else {
        await downloadReceiptPng(receipt);
        showToast('Comprovante PNG baixado com sucesso!', 'success');
      }
    } catch {
      showToast('Não foi possível gerar o arquivo do comprovante.', 'error');
    } finally {
      setDownloading(null);
    }
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={
        receipt?.kind === 'subscription'
          ? 'Comprovante de Assinatura Ativa'
          : 'Comprovante de Pagamento'
      }
      subtitle={receipt ? `Documento Nº ${receipt.documentNumber}` : undefined}
      maxWidthClass="md:max-w-2xl"
    >
      {receipt && (
        <div className="space-y-4">
          <div className="max-h-[60vh] overflow-y-auto rounded-2xl border-[1.5px] border-[#C9B3D1] bg-[#FAF8F5] shadow-sm">
            {rendering || !previewUrl ? (
              <div className="flex aspect-[3/4] w-full items-center justify-center gap-2 text-sm font-medium text-[#594E5C]">
                <FileText className="h-5 w-5 animate-pulse text-[#C98C0E]" />
                Gerando comprovante oficial...
              </div>
            ) : (
              <img
                src={previewUrl}
                alt={`Comprovante ${receipt.documentNumber}`}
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
        </div>
      )}
    </BottomSheet>
  );
}
