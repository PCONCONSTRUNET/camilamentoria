import logoUrl from '../assets/logo-mentoria-elo.webp';
import { exportCanvasesToPdf, exportCanvasToPdf, safeFileSlug } from './pdfExport';
import { formatActorRolePtBr, formatAuditActionPtBr, formatDateTimeSp } from './api';

export interface AuditLogRecord {
  id: string;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  summary: string;
  metadata_json?: string | null;
  actor_id?: string | null;
  actor_name: string | null;
  actor_email?: string | null;
  actor_role: string | null;
  ip_address: string | null;
  created_at: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao carregar logo.'));
    img.src = src;
  });
}

async function computeSha256Hex(payload: string): Promise<string> {
  try {
    const data = new TextEncoder().encode(payload);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return 'INDISPONIVEL-NAVEGADOR';
  }
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = w;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Generates an official, high-contrast forensic Audit Proof PDF for a single
 * platform event (suitable for legal / LGPD / chargeback defense).
 */
export async function downloadSingleAuditProofPdf(entry: AuditLogRecord): Promise<void> {
  const WIDTH = 1240;
  const HEIGHT = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas indisponível.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.fillStyle = '#3E0049';
  ctx.fillRect(0, 0, WIDTH, 18);
  ctx.fillStyle = '#C98C0E';
  ctx.fillRect(0, 18, WIDTH, 6);

  try {
    const logo = await loadImage(logoUrl);
    const targetH = 92;
    const ratio = logo.width > 0 ? logo.width / logo.height : 1.8;
    ctx.drawImage(logo, 80, 56, targetH * ratio, targetH);
  } catch {
    ctx.fillStyle = '#3E0049';
    ctx.font = '700 32px Georgia, serif';
    ctx.fillText('Camila Integrativa • Mentoria ELO', 80, 110);
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = '#665B69';
  ctx.font = '600 18px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('COMPROVANTE TÉCNICO DE AUDITORIA', WIDTH - 80, 82);
  ctx.fillStyle = '#3E0049';
  ctx.font = '700 20px monospace';
  ctx.fillText(`REGISTRO ${entry.id.slice(0, 12).toUpperCase()}`, WIDTH - 80, 114);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#3E0049';
  ctx.font = '700 40px Georgia, serif';
  ctx.fillText('Certidão de Registro de Log e Rastreabilidade', 80, 220);

  ctx.fillStyle = '#564D58';
  ctx.font = '400 22px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(
    'Documento gerado a partir dos registros da plataforma para verificação, auditoria e uso jurídico.',
    80,
    258,
  );

  // Summary box
  ctx.fillStyle = '#FAF6FB';
  ctx.strokeStyle = '#D4C4D8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(80, 295, WIDTH - 160, 165, 20);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#3E0049';
  ctx.font = '700 20px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('AÇÃO REGISTRADA', 112, 338);
  ctx.fillStyle = '#1F1722';
  ctx.font = '700 26px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(formatAuditActionPtBr(entry.action), 112, 376);

  ctx.fillStyle = '#433946';
  ctx.font = '500 22px "Plus Jakarta Sans", Arial, sans-serif';
  const sumLines = wrapLines(ctx, entry.summary, WIDTH - 230).slice(0, 2);
  sumLines.forEach((ln, idx) => ctx.fillText(ln, 112, 418 + idx * 30));

  const canonicalPayload = JSON.stringify({
    id: entry.id,
    action: entry.action,
    entity_type: entry.entity_type,
    entity_id: entry.entity_id ?? null,
    actor_id: entry.actor_id ?? null,
    actor_email: entry.actor_email ?? null,
    ip_address: entry.ip_address ?? null,
    created_at: entry.created_at,
    summary: entry.summary,
  });
  const sha256 = await computeSha256Hex(canonicalPayload);

  const rows: Array<[string, string]> = [
    ['Identificador Único (UUID)', entry.id],
    ['Código Técnico do Evento', entry.action],
    ['Data/Hora Oficial (Brasília)', formatDateTimeSp(entry.created_at).full],
    ['Timestamp UTC (ISO 8601)', entry.created_at],
    ['Responsável pela Ação', entry.actor_name || formatActorRolePtBr(entry.actor_role)],
    ['E-mail do Responsável', entry.actor_email || 'Sistema / Automático'],
    ['Perfil de Acesso', formatActorRolePtBr(entry.actor_role)],
    ['Endereço IP de Origem', entry.ip_address || 'Não informado pela requisição'],
    ['Entidade Afetada', entry.entity_type],
    ['ID da Entidade Afetada', entry.entity_id || '—'],
  ];

  let y = 515;
  for (let i = 0; i < rows.length; i += 1) {
    const [k, v] = rows[i];
    if (i % 2 === 0) {
      ctx.fillStyle = '#FAF8F5';
      ctx.fillRect(80, y - 28, WIDTH - 160, 56);
    }
    ctx.fillStyle = '#665B69';
    ctx.font = '600 20px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(k, 108, y + 6);

    ctx.fillStyle = '#1F1722';
    ctx.font = '600 20px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(v.slice(0, 56), WIDTH - 108, y + 6);
    y += 58;
  }

  ctx.textAlign = 'left';
  y += 28;
  ctx.fillStyle = '#3E0049';
  ctx.font = '700 20px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('METADADOS ESTRUTURADOS (JSON)', 80, y);
  y += 20;
  ctx.fillStyle = '#FAF8F5';
  ctx.strokeStyle = '#E8E1D9';
  ctx.beginPath();
  ctx.roundRect(80, y, WIDTH - 160, 195, 16);
  ctx.fill();
  ctx.stroke();

  let prettyMeta = '{}';
  try {
    prettyMeta = JSON.stringify(JSON.parse(entry.metadata_json || '{}'), null, 2);
  } catch {
    prettyMeta = entry.metadata_json || '{}';
  }
  ctx.fillStyle = '#3B323E';
  ctx.font = '400 18px monospace';
  prettyMeta
    .split('\n')
    .slice(0, 7)
    .forEach((line, idx) => {
      ctx.fillText(line.slice(0, 92), 104, y + 36 + idx * 24);
    });

  const footerY = 1410;
  ctx.fillStyle = '#FFFDF7';
  ctx.strokeStyle = '#C98C0E';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(80, footerY, WIDTH - 160, 210, 18);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#9A6306';
  ctx.font = '700 20px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('SELO DIGITAL DE INTEGRIDADE DO REGISTRO (SHA-256)', 110, footerY + 46);

  ctx.fillStyle = '#1F1722';
  ctx.font = '600 17px monospace';
  ctx.fillText(sha256, 110, footerY + 86);

  ctx.fillStyle = '#564D58';
  ctx.font = '400 18px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(
    `Emitido eletronicamente pelo painel administrativo em ${formatDateTimeSp(new Date().toISOString()).full} (horário de Brasília).`,
    110,
    footerY + 138,
  );
  ctx.fillText(
    'Camila Integrativa Mentoria • Base de Auditoria e Conformidade LGPD.',
    110,
    footerY + 170,
  );

  exportCanvasToPdf(
    canvas,
    `comprovante-auditoria-${safeFileSlug(entry.id.slice(0, 10))}.pdf`,
    'portrait',
  );
}

/**
 * Generates a multi-page visual PDF report of all filtered audit logs.
 */
export async function downloadAuditReportPdf(logs: AuditLogRecord[]): Promise<void> {
  const WIDTH = 1240;
  const HEIGHT = 1754;
  const ROWS_PER_PAGE = 9;
  const chunks: AuditLogRecord[][] = [];
  for (let i = 0; i < logs.length; i += ROWS_PER_PAGE) {
    chunks.push(logs.slice(i, i + ROWS_PER_PAGE));
  }

  let logo: HTMLImageElement | null = null;
  try {
    logo = await loadImage(logoUrl);
  } catch {
    logo = null;
  }

  const emittedAt = formatDateTimeSp(new Date().toISOString()).full;
  const canvases: HTMLCanvasElement[] = chunks.map((slice, pageIdx) => {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = '#3E0049';
    ctx.fillRect(0, 0, WIDTH, 130);
    ctx.fillStyle = '#C98C0E';
    ctx.fillRect(0, 130, WIDTH, 6);

    if (logo) {
      const targetH = 68;
      const ratio = logo.width > 0 ? logo.width / logo.height : 1.8;
      ctx.drawImage(logo, 70, 30, targetH * ratio, targetH);
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.font = '700 30px Georgia, serif';
    ctx.fillText('Relatório Oficial de Auditoria', logo ? 240 : 70, 62);
    ctx.font = '400 18px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillStyle = '#EFE6F2';
    ctx.fillText(
      `Emitido em ${emittedAt} (BRT) • ${logs.length} registro(s)`,
      logo ? 240 : 70,
      96,
    );

    ctx.textAlign = 'right';
    ctx.font = '600 18px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(`Página ${pageIdx + 1} de ${chunks.length}`, WIDTH - 70, 66);

    let y = 170;
    slice.forEach((item) => {
      ctx.fillStyle = '#FAF8F5';
      ctx.strokeStyle = '#DFD2E3';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(70, y, WIDTH - 140, 150, 16);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#3E0049';
      ctx.font = '700 20px "Plus Jakarta Sans", Arial, sans-serif';
      ctx.fillText(formatAuditActionPtBr(item.action), 95, y + 36);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#665B69';
      ctx.font = '500 17px monospace';
      ctx.fillText(
        `${formatDateTimeSp(item.created_at).full} (${item.created_at})`,
        WIDTH - 95,
        y + 36,
      );

      ctx.textAlign = 'left';
      ctx.fillStyle = '#1F1722';
      ctx.font = '600 19px "Plus Jakarta Sans", Arial, sans-serif';
      ctx.fillText(item.summary.slice(0, 92), 95, y + 76);

      ctx.fillStyle = '#594E5C';
      ctx.font = '400 16px monospace';
      ctx.fillText(
        `UUID: ${item.id} • Resp: ${item.actor_name || formatActorRolePtBr(item.actor_role)} • IP: ${item.ip_address || 'N/D'}`,
        95,
        y + 118,
      );

      y += 168;
    });

    return canvas;
  });

  exportCanvasesToPdf(
    canvases,
    `relatorio-auditoria-completo-${safeFileSlug(new Date().toISOString().slice(0, 10))}.pdf`,
    'portrait',
  );
}
