import QRCode from 'qrcode';
import certTemplateUrl from '../assets/certificado-elo.webp';
import { exportCanvasToPdf, exportCanvasToPng, safeFileSlug } from './pdfExport';

export function getCertificateVerifyUrl(certificateCode?: string): string {
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://camilaintegrativa.com.br';
  if (!certificateCode) return `${origin}/validar-certificado`;
  return `${origin}/validar-certificado/${encodeURIComponent(certificateCode.trim().toUpperCase())}`;
}

export interface CertificateRenderInput {
  participantName: string;
  workloadHours: number;
  completionDate: string; // YYYY-MM-DD
  certificateCode?: string;
}

const TEMPLATE_WIDTH = 1672;
const TEMPLATE_HEIGHT = 941;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível carregar o modelo do certificado.'));
    img.src = src;
  });
}

function formatDateBr(ymd: string): string {
  const parts = ymd.split('-');
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

/**
 * Smoothly removes pre-printed placeholder regions by vertically interpolating
 * the cream silk background pixels directly above and below each target box.
 */
function smoothEraseRegion(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
): void {
  const width = x1 - x0 + 1;
  const height = y1 - y0 + 1;
  const topSample = ctx.getImageData(x0, Math.max(0, y0 - 2), width, 1).data;
  const botSample = ctx.getImageData(x0, Math.min(TEMPLATE_HEIGHT - 1, y1 + 2), width, 1).data;
  const out = ctx.createImageData(width, height);

  for (let row = 0; row < height; row += 1) {
    const t = height > 1 ? row / (height - 1) : 0;
    for (let col = 0; col < width; col += 1) {
      const idx = col * 4;
      const dst = (row * width + col) * 4;
      out.data[dst] = Math.round(topSample[idx] * (1 - t) + botSample[idx] * t);
      out.data[dst + 1] = Math.round(topSample[idx + 1] * (1 - t) + botSample[idx + 1] * t);
      out.data[dst + 2] = Math.round(topSample[idx + 2] * (1 - t) + botSample[idx + 2] * t);
      out.data[dst + 3] = 255;
    }
  }
  ctx.putImageData(out, x0, y0);
}

export async function renderCertificateCanvas(
  input: CertificateRenderInput,
): Promise<HTMLCanvasElement> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    await document.fonts.ready;
  }

  const img = await loadImage(certTemplateUrl);
  const canvas = document.createElement('canvas');
  canvas.width = TEMPLATE_WIDTH;
  canvas.height = TEMPLATE_HEIGHT;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto gráfico indisponível no navegador.');

  ctx.drawImage(img, 0, 0, TEMPLATE_WIDTH, TEMPLATE_HEIGHT);

  // 1. Replace "[Nome do Participante]" between leftRuleEnd (481) and rightRuleStart (1244)
  // Clean 0-ink rows are 506..528 above and 595..617 below the placeholder text.
  smoothEraseRegion(ctx, 492, 1236, 520, 604);

  const name = (input.participantName || 'Nome do Participante').trim();
  let fontSize = 58;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#0D1B3E';

  while (fontSize > 28) {
    ctx.font = `italic 700 ${fontSize}px "Cormorant Garamond", Georgia, serif`;
    if (ctx.measureText(name).width <= 705) break;
    fontSize -= 2;
  }
  ctx.fillText(name, 862, 563);

  // 2. Draw Carga Horária centered directly above the "_____" underline before "horas" (x=261..337, y=817)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = '#0D1B3E';
  ctx.font = '600 22px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(String(input.workloadHours || 12), 299, 813);

  // 3. Replace bottom "___ / ___ / _____" placeholder seamlessly with crisp formatted completion date
  smoothEraseRegion(ctx, 856, 1072, 795, 830);
  const dateText = formatDateBr(input.completionDate);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = '#0D1B3E';
  ctx.font = '600 22px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(dateText, 964, 815);

  ctx.strokeStyle = '#4B5568';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(862, 823);
  ctx.lineTo(1066, 823);
  ctx.stroke();

  // 4. QR Code pointing to public authenticity verification + bottom code text
  const qrBoxX = 1492;
  const qrBoxY = 38;
  const qrBoxW = 128;
  const qrBoxH = 152;
  const verifyUrl = getCertificateVerifyUrl(input.certificateCode);

  ctx.save();
  ctx.fillStyle = 'rgba(255, 253, 248, 0.94)';
  ctx.strokeStyle = '#C99D44';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(qrBoxX, qrBoxY, qrBoxW, qrBoxH, 10);
  ctx.fill();
  ctx.stroke();

  if (input.certificateCode) {
    try {
      const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
        width: 108,
        margin: 1,
        color: {
          dark: '#0D1B3E',
          light: '#FFFDF8',
        },
        errorCorrectionLevel: 'M',
      });
      const qrImg = await loadImage(qrDataUrl);
      ctx.drawImage(qrImg, qrBoxX + 10, qrBoxY + 8, 108, 108);
    } catch {
      // Skip QR draw if canvas export fails
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0D1B3E';
    ctx.font = '700 11px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(input.certificateCode, qrBoxX + qrBoxW / 2, qrBoxY + 129);
    ctx.fillStyle = '#6B5D4A';
    ctx.font = '600 9px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('VALIDAR ONLINE', qrBoxX + qrBoxW / 2, qrBoxY + 143);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#6B5D4A';
    ctx.font = '600 13px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(`Autenticidade: ${input.certificateCode}`, 836, 902);
  } else {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#6B5D4A';
    ctx.font = '600 11px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('QR Code', qrBoxX + qrBoxW / 2, qrBoxY + 62);
    ctx.fillText('gerado ao', qrBoxX + qrBoxW / 2, qrBoxY + 80);
    ctx.fillText('emitir', qrBoxX + qrBoxW / 2, qrBoxY + 98);
  }
  ctx.restore();

  return canvas;
}

export async function renderCertificateDataUrl(input: CertificateRenderInput): Promise<string> {
  const canvas = await renderCertificateCanvas(input);
  return canvas.toDataURL('image/png');
}

export async function downloadCertificatePng(input: CertificateRenderInput): Promise<void> {
  const canvas = await renderCertificateCanvas(input);
  await exportCanvasToPng(
    canvas,
    `Certificado-Mentoria-ELO-${safeFileSlug(input.participantName)}.png`,
  );
}

/**
 * Generates a real single-page landscape PDF embedding the rendered certificate canvas.
 */
export async function downloadCertificatePdf(input: CertificateRenderInput): Promise<void> {
  const canvas = await renderCertificateCanvas(input);
  exportCanvasToPdf(
    canvas,
    `Certificado-Mentoria-ELO-${safeFileSlug(input.participantName)}.pdf`,
    'landscape',
  );
}
