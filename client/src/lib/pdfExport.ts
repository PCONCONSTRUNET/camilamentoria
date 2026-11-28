export function safeFileSlug(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'Documento'
  );
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function exportCanvasToPng(canvas: HTMLCanvasElement, filename: string): Promise<void> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Falha ao gerar arquivo PNG.');
  triggerBlobDownload(blob, filename);
}

/**
 * Generates a single-page PDF (zero external dependencies) matching the canvas aspect ratio.
 */
export function exportCanvasToPdf(
  canvas: HTMLCanvasElement,
  filename: string,
  orientation: 'landscape' | 'portrait' = 'landscape',
): void {
  exportCanvasesToPdf([canvas], filename, orientation);
}

/**
 * Generates a single- or multi-page PDF (zero external dependencies) from an array of canvases.
 */
export function exportCanvasesToPdf(
  canvases: HTMLCanvasElement[],
  filename: string,
  orientation: 'landscape' | 'portrait' = 'portrait',
): void {
  if (canvases.length === 0) return;

  const pageW = orientation === 'landscape' ? 842 : 595;
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteLen = 0;

  const pushStr = (s: string) => {
    const b = enc.encode(s);
    chunks.push(b);
    byteLen += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteLen += b.length;
  };
  const startObj = (num: number) => {
    offsets[num] = byteLen;
    pushStr(`${num} 0 obj\n`);
  };

  pushStr('%PDF-1.4\n');
  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  const pageObjIds = canvases.map((_, idx) => 3 + idx * 3);
  startObj(2);
  pushStr(`<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${canvases.length} >>\nendobj\n`);

  canvases.forEach((canvas, idx) => {
    const pageId = 3 + idx * 3;
    const imgId = pageId + 1;
    const contentId = pageId + 2;
    const pageH = Math.round((pageW * canvas.height) / canvas.width);

    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.94);
    const b64 = jpegDataUrl.split(',')[1] ?? '';
    const binStr = atob(b64);
    const imgBytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i += 1) {
      imgBytes[i] = binStr.charCodeAt(i);
    }

    startObj(pageId);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );

    startObj(imgId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`,
    );
    pushBytes(imgBytes);
    pushStr('\nendstream\nendobj\n');

    const contentStream = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
    startObj(contentId);
    pushStr(`<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`);
  });

  const totalObjs = 2 + canvases.length * 3;
  const xrefOffset = byteLen;
  pushStr(`xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= totalObjs; i += 1) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

  const pdfBlob = new Blob(chunks as unknown as BlobPart[], { type: 'application/pdf' });
  triggerBlobDownload(pdfBlob, filename);
}
