import logoUrl from '../assets/logo-mentoria-elo.webp';
import { exportCanvasToPdf, exportCanvasToPng, safeFileSlug } from './pdfExport';

export interface ReceiptDocumentInput {
  kind: 'payment' | 'subscription';
  documentNumber: string;
  statusLabel: string;
  statusTone: 'success' | 'warning' | 'danger' | 'neutral';
  clientName: string;
  clientEmail: string;
  clientPhone?: string | null;
  clientCpf?: string | null;
  productName: string;
  planCycleLabel: string;
  amountFormatted: string;
  paymentMethodLabel?: string;
  gatewayLabel?: string;
  transactionId?: string;
  gatewayTransactionId?: string | null;
  startedAtLabel: string; // Ex: 24/11/2026 às 22:21
  paidAtLabel?: string;
  expiresAtLabel: string; // Ex: 23/05/2027 ou Acesso contínuo
  sessionsSummary?: {
    granted: number;
    completed: number;
    scheduled: number;
    remaining: number;
  };
  issuedAtLabel: string;
}

const WIDTH = 1240;
const HEIGHT = 1754;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao carregar logo do comprovante.'));
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke?: string,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

function drawKeyValueRow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  label: string,
  value: string,
  boldValue = true,
): number {
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#665B69';
  ctx.font = '500 24px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(label, x, y);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#1F1722';
  ctx.font = boldValue
    ? '700 24px "Plus Jakarta Sans", Arial, sans-serif'
    : '500 24px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(value, x + w, y);

  ctx.strokeStyle = '#EFEAE4';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y + 26);
  ctx.lineTo(x + w, y + 26);
  ctx.stroke();
  return y + 54;
}

export async function renderReceiptCanvas(input: ReceiptDocumentInput): Promise<HTMLCanvasElement> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    await document.fonts.ready;
  }

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas indisponível.');

  // Background paper
  ctx.fillStyle = '#FAF8F5';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Outer card frame
  drawRoundedRect(ctx, 56, 56, WIDTH - 112, HEIGHT - 112, 28, '#FFFFFF', '#D9CCE0');

  // Top plum + gold ribbon
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(56, 56, WIDTH - 112, 18, [28, 28, 0, 0]);
  ctx.fillStyle = '#3E0049';
  ctx.fill();
  ctx.fillStyle = '#C98C0E';
  ctx.fillRect(56, 74, WIDTH - 112, 6);
  ctx.restore();

  // Logo + Title Header
  try {
    const logo = await loadImage(logoUrl);
    const ratio = logo.width / logo.height;
    const targetH = 104;
    const targetW = targetH * ratio;
    ctx.drawImage(logo, 110, 114, targetW, targetH);
  } catch {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#3E0049';
    ctx.font = '700 40px "Cormorant Garamond", Georgia, serif';
    ctx.fillText('Mentoria ELO', 110, 170);
  }

  // Right document metadata
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#945D06';
  ctx.font = '700 20px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('DOCUMENTO OFICIAL DE REGISTRO', WIDTH - 110, 134);
  ctx.fillStyle = '#3E0049';
  ctx.font = '700 28px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(`Nº ${input.documentNumber}`, WIDTH - 110, 172);
  ctx.fillStyle = '#665B69';
  ctx.font = '500 20px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(`Emitido em ${input.issuedAtLabel}`, WIDTH - 110, 206);

  // Title banner
  ctx.textAlign = 'left';
  ctx.fillStyle = '#3E0049';
  ctx.font = '700 50px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(
    input.kind === 'payment'
      ? 'Comprovante de Pagamento'
      : 'Comprovante de Assinatura Ativa',
    110,
    290,
  );

  // Status Pill
  const badgeColors =
    input.statusTone === 'success'
      ? { bg: '#ECF7F1', border: '#B9E2CB', text: '#1C6445' }
      : input.statusTone === 'warning'
        ? { bg: '#FEF6E6', border: '#F0DCAD', text: '#945D06' }
        : input.statusTone === 'danger'
          ? { bg: '#FDF0F2', border: '#F2CAD0', text: '#942435' }
          : { bg: '#F4ECF6', border: '#D4C4D8', text: '#3E0049' };

  drawRoundedRect(ctx, 110, 326, 360, 48, 24, badgeColors.bg, badgeColors.border);
  ctx.textAlign = 'center';
  ctx.fillStyle = badgeColors.text;
  ctx.font = '700 22px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(input.statusLabel.toUpperCase(), 290, 350);

  // Highlight Amount & Plan Box
  drawRoundedRect(ctx, 110, 404, WIDTH - 220, 168, 20, '#FAF6FB', '#DFD0E6');
  ctx.textAlign = 'left';
  ctx.fillStyle = '#945D06';
  ctx.font = '700 20px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('PROGRAMA / PLANO CONTRATADO', 146, 446);
  ctx.fillStyle = '#3E0049';
  ctx.font = '700 32px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(input.productName, 146, 492);
  ctx.fillStyle = '#594E5C';
  ctx.font = '500 22px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(`Periodicidade: ${input.planCycleLabel}`, 146, 534);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#665B69';
  ctx.font = '600 20px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('VALOR', WIDTH - 146, 456);
  ctx.fillStyle = '#3E0049';
  ctx.font = '700 42px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(input.amountFormatted, WIDTH - 146, 512);

  // Section 1: Titular / Cliente
  let y = 626;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#3E0049';
  ctx.font = '700 26px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('Dados do Titular', 110, y);
  y += 46;

  y = drawKeyValueRow(ctx, 110, y, WIDTH - 220, 'Nome completo', input.clientName);
  y = drawKeyValueRow(ctx, 110, y, WIDTH - 220, 'E-mail de acesso', input.clientEmail, false);
  if (input.clientCpf) {
    y = drawKeyValueRow(ctx, 110, y, WIDTH - 220, 'CPF', input.clientCpf, false);
  }
  if (input.clientPhone) {
    y = drawKeyValueRow(ctx, 110, y, WIDTH - 220, 'WhatsApp / Telefone', input.clientPhone, false);
  }

  // Section 2: Vigência, Datas e Horários
  y += 30;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#3E0049';
  ctx.font = '700 26px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('Vigência, Datas e Horários (Brasília)', 110, y);
  y += 46;

  y = drawKeyValueRow(ctx, 110, y, WIDTH - 220, 'Data e horário de início', input.startedAtLabel);
  if (input.paidAtLabel) {
    y = drawKeyValueRow(ctx, 110, y, WIDTH - 220, 'Data e horário do pagamento', input.paidAtLabel);
  }
  y = drawKeyValueRow(ctx, 110, y, WIDTH - 220, 'Validade / Expiração', input.expiresAtLabel);

  // Section 3: Payment details OR Sessions Summary
  if (input.paymentMethodLabel || input.gatewayLabel || input.transactionId) {
    y += 30;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#3E0049';
    ctx.font = '700 26px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('Detalhes da Transação', 110, y);
    y += 46;
    if (input.gatewayLabel) {
      y = drawKeyValueRow(ctx, 110, y, WIDTH - 220, 'Gateway processador', input.gatewayLabel);
    }
    if (input.paymentMethodLabel) {
      y = drawKeyValueRow(ctx, 110, y, WIDTH - 220, 'Forma de pagamento', input.paymentMethodLabel);
    }
    if (input.transactionId) {
      y = drawKeyValueRow(ctx, 110, y, WIDTH - 220, 'ID da Transação', input.transactionId, false);
    }
    if (input.gatewayTransactionId) {
      y = drawKeyValueRow(
        ctx,
        110,
        y,
        WIDTH - 220,
        'Referência no Gateway',
        input.gatewayTransactionId,
        false,
      );
    }
  }

  if (input.sessionsSummary) {
    y += 30;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#3E0049';
    ctx.font = '700 26px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('Resumo das Sessões de Mentoria', 110, y);
    y += 46;

    const boxes = [
      { label: 'Contratadas', val: String(input.sessionsSummary.granted), color: '#3E0049' },
      { label: 'Realizadas', val: String(input.sessionsSummary.completed), color: '#1C6445' },
      { label: 'Agendadas', val: String(input.sessionsSummary.scheduled), color: '#945D06' },
      { label: 'Disponíveis', val: String(input.sessionsSummary.remaining), color: '#1F1722' },
    ];
    const boxW = (WIDTH - 220 - 45) / 4;
    boxes.forEach((b, idx) => {
      const bx = 110 + idx * (boxW + 15);
      drawRoundedRect(ctx, bx, y, boxW, 110, 16, '#FAF8F5', '#E8E1D9');
      ctx.textAlign = 'center';
      ctx.fillStyle = '#665B69';
      ctx.font = '600 18px "Plus Jakarta Sans", Arial, sans-serif';
      ctx.fillText(b.label, bx + boxW / 2, y + 34);
      ctx.fillStyle = b.color;
      ctx.font = '700 38px "Plus Jakarta Sans", Arial, sans-serif';
      ctx.fillText(b.val, bx + boxW / 2, y + 78);
    });
  }

  // Footer
  ctx.strokeStyle = '#E6DFD6';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(110, HEIGHT - 205);
  ctx.lineTo(WIDTH - 110, HEIGHT - 205);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#3E0049';
  ctx.font = '700 24px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('Mentoria ELO — Camila Machado (Posicionamento & Metodologia Autoral)', WIDTH / 2, HEIGHT - 155);
  ctx.fillStyle = '#665B69';
  ctx.font = '500 19px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(
    `Documento gerado eletronicamente em ${input.issuedAtLabel} • Código ${input.documentNumber}`,
    WIDTH / 2,
    HEIGHT - 116,
  );

  return canvas;
}

export async function renderReceiptDataUrl(input: ReceiptDocumentInput): Promise<string> {
  const canvas = await renderReceiptCanvas(input);
  return canvas.toDataURL('image/png');
}

export async function downloadReceiptPng(input: ReceiptDocumentInput): Promise<void> {
  const canvas = await renderReceiptCanvas(input);
  const prefix = input.kind === 'payment' ? 'Comprovante-Pagamento' : 'Comprovante-Assinatura';
  await exportCanvasToPng(canvas, `${prefix}-${safeFileSlug(input.clientName)}.png`);
}

export async function downloadReceiptPdf(input: ReceiptDocumentInput): Promise<void> {
  const canvas = await renderReceiptCanvas(input);
  const prefix = input.kind === 'payment' ? 'Comprovante-Pagamento' : 'Comprovante-Assinatura';
  exportCanvasToPdf(canvas, `${prefix}-${safeFileSlug(input.clientName)}.pdf`, 'portrait');
}
