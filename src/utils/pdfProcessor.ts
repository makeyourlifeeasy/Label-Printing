import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { createWorker } from 'tesseract.js';
import {
  ExtractedLineCandidate,
  ExtractionStrategy,
  LabelRecord,
} from '../types/label';
import { extractUniqueNameFromLines } from './nameExtractor';

// Configure PDF.js worker strictly using bundled local Vite asset URL (no external CDN)
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
}

/**
 * Reconstructs reading lines while splitting distinct horizontal columns
 * (e.g. left "SHIP FROM" column vs right "SHIP TO" column) so recipient blocks
 * are never merged with sender/seller blocks on the same row.
 */
function reconstructLinesFromItems(
  items: PositionedTextItem[],
  pageNumber: number
): ExtractedLineCandidate[] {
  if (items.length === 0) return [];

  const sorted = [...items].sort((a, b) => {
    const yDiff = b.y - a.y;
    if (Math.abs(yDiff) > Math.max(3, Math.min(a.fontSize, b.fontSize) * 0.45)) {
      return yDiff;
    }
    return a.x - b.x;
  });

  const rows: { y: number; fontSize: number; parts: PositionedTextItem[] }[] = [];

  for (const item of sorted) {
    if (!item.str.trim()) continue;
    const tolerance = Math.max(3.5, item.fontSize * 0.48);
    const existing = rows.find((g) => Math.abs(g.y - item.y) <= tolerance);

    if (existing) {
      existing.parts.push(item);
      existing.fontSize = Math.max(existing.fontSize, item.fontSize);
    } else {
      rows.push({
        y: item.y,
        fontSize: item.fontSize,
        parts: [item],
      });
    }
  }

  const results: ExtractedLineCandidate[] = [];

  for (const row of rows.sort((a, b) => b.y - a.y)) {
    const orderedParts = row.parts.sort((a, b) => a.x - b.x);
    // Split horizontal segments whenever there is a large column gap
    const segments: PositionedTextItem[][] = [];
    let currentSeg: PositionedTextItem[] = [];

    for (let i = 0; i < orderedParts.length; i++) {
      const part = orderedParts[i];
      if (currentSeg.length === 0) {
        currentSeg.push(part);
        continue;
      }
      const prev = currentSeg[currentSeg.length - 1];
      const prevEnd = prev.x + Math.max(prev.width, prev.str.length * prev.fontSize * 0.45);
      const horizontalGap = part.x - prevEnd;
      const columnSplitThreshold = Math.max(26, Math.max(prev.fontSize, part.fontSize) * 2.5);

      if (horizontalGap > columnSplitThreshold) {
        segments.push(currentSeg);
        currentSeg = [part];
      } else {
        currentSeg.push(part);
      }
    }
    if (currentSeg.length > 0) segments.push(currentSeg);

    for (const seg of segments) {
      let text = '';
      let maxFontSize = 0;
      for (let i = 0; i < seg.length; i++) {
        const cur = seg[i];
        maxFontSize = Math.max(maxFontSize, cur.fontSize);
        if (i > 0) {
          const prev = seg[i - 1];
          const prevEnd = prev.x + Math.max(prev.width, prev.str.length * prev.fontSize * 0.4);
          const gap = cur.x - prevEnd;
          if (!text.endsWith(' ') && !cur.str.startsWith(' ') && gap > 1.2) {
            text += ' ';
          }
        }
        text += cur.str;
      }
      const cleaned = text.replace(/\s+/g, ' ').trim();
      if (cleaned.length > 0) {
        results.push({
          text: cleaned,
          fontSize: Math.round(maxFontSize * 10) / 10,
          page: pageNumber,
          x: Math.round(seg[0].x),
          y: Math.round(row.y),
        });
      }
    }
  }

  return results;
}

async function renderFirstPageToDataUrl(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  scale = 1.6
): Promise<string | undefined> {
  try {
    const page = await pdfDoc.getPage(1);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return undefined;

    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);

    await page.render({
      canvas,
      canvasContext: context,
      viewport,
    }).promise;

    return canvas.toDataURL('image/png');
  } catch {
    return undefined;
  }
}

export async function processSinglePdfFile(
  file: File,
  sequenceNumber: number,
  strategy: ExtractionStrategy = 'smart-auto',
  customKeyword = ''
): Promise<LabelRecord> {
  const id = `rec-${Date.now()}-${sequenceNumber}-${Math.random().toString(36).slice(2, 8)}`;
  const nowIso = new Date().toISOString();

  try {
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer),
      useSystemFonts: true,
    });

    const pdfDoc = await loadingTask.promise;
    const pagesToInspect = Math.min(pdfDoc.numPages, 2);
    const allCandidates: ExtractedLineCandidate[] = [];

    for (let pageNum = 1; pageNum <= pagesToInspect; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const positioned: PositionedTextItem[] = [];

      for (const rawItem of textContent.items) {
        if ('str' in rawItem && typeof rawItem.str === 'string') {
          const transform = rawItem.transform;
          const fontSize = Math.hypot(transform[0], transform[1]) || rawItem.height || 10;
          positioned.push({
            str: rawItem.str,
            x: transform[4],
            y: transform[5],
            width: rawItem.width || 0,
            fontSize,
          });
        }
      }

      const pageLines = reconstructLinesFromItems(positioned, pageNum);
      allCandidates.push(...pageLines);
    }

    const rawExtractedText = allCandidates.map((c) => c.text).join('\n');
    const hasExtractableText = rawExtractedText.replace(/\s+/g, '').length >= 3;

    const previewImageDataUrl = await renderFirstPageToDataUrl(
      pdfDoc,
      hasExtractableText ? 1.0 : 2.0
    );

    await loadingTask.destroy();

    if (!hasExtractableText) {
      return {
        id,
        sequenceNumber,
        sourceType: 'pdf',
        sourceFileName: file.name,
        fileSizeBytes: file.size,
        customerName: '',
        secondaryText: '',
        rawExtractedText: '',
        lineCandidates: [],
        extractionMethod: 'pdf-text',
        matchedRule: 'Scanned image PDF',
        confidence: 'low',
        status: 'scanned-ocr',
        errorMessage:
          'No selectable text detected (likely a scanned PDF). Run Local OCR or enter the name manually.',
        previewImageDataUrl,
        selected: true,
        printStatus: 'pending',
        createdAt: nowIso,
      };
    }

    const outcome = extractUniqueNameFromLines(
      allCandidates,
      rawExtractedText,
      file.name,
      strategy,
      customKeyword
    );

    return {
      id,
      sequenceNumber,
      sourceType: 'pdf',
      sourceFileName: file.name,
      fileSizeBytes: file.size,
      customerName: outcome.customerName,
      secondaryText: outcome.secondaryText,
      rawExtractedText,
      lineCandidates: allCandidates,
      extractionMethod: outcome.usedFilenameFallback ? 'filename-fallback' : 'pdf-text',
      matchedRule: outcome.matchedRule,
      confidence: outcome.confidence,
      status: outcome.customerName && outcome.confidence !== 'low' ? 'ready' : 'needs-review',
      previewImageDataUrl,
      selected: true,
      printStatus: 'pending',
      createdAt: nowIso,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to parse PDF file.';
    const friendlyError = /password/i.test(message)
      ? 'Password-protected PDF cannot be read automatically. Enter customer name manually.'
      : /invalid pdf|corrupt|header|stream/i.test(message)
        ? 'Corrupted or invalid PDF structure. Enter customer name manually or remove record.'
        : `PDF extraction failed: ${message}`;

    return {
      id,
      sequenceNumber,
      sourceType: 'pdf',
      sourceFileName: file.name,
      fileSizeBytes: file.size,
      customerName: '',
      secondaryText: '',
      rawExtractedText: '',
      lineCandidates: [],
      extractionMethod: 'pdf-text',
      matchedRule: 'Error',
      confidence: 'low',
      status: 'error',
      errorMessage: friendlyError,
      selected: false,
      printStatus: 'pending',
      createdAt: nowIso,
    };
  }
}

export async function runLocalOcrOnRecord(
  record: LabelRecord,
  strategy: ExtractionStrategy = 'smart-auto',
  customKeyword = '',
  onProgress?: (progress: number) => void
): Promise<LabelRecord> {
  if (!record.previewImageDataUrl) {
    return {
      ...record,
      status: 'error',
      errorMessage:
        'No rendered PDF image available for OCR. Please enter the customer name manually.',
    };
  }

  const worker = await createWorker('eng', 1, {
    logger: (msg) => {
      if (msg.status === 'recognizing text' && typeof msg.progress === 'number') {
        onProgress?.(Math.round(msg.progress * 100));
      }
    },
  });

  try {
    const { data } = await worker.recognize(record.previewImageDataUrl);
    const ocrText = (data.text || '').trim();
    const lines: ExtractedLineCandidate[] = ocrText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((text) => ({ text, fontSize: 12, page: 1 }));

    if (lines.length === 0) {
      return {
        ...record,
        extractionMethod: 'ocr',
        status: 'needs-review',
        errorMessage:
          'OCR completed but did not detect legible text. Please enter the name manually.',
      };
    }

    const outcome = extractUniqueNameFromLines(
      lines,
      ocrText,
      record.sourceFileName,
      strategy,
      customKeyword
    );

    return {
      ...record,
      customerName: outcome.customerName,
      secondaryText: outcome.secondaryText || record.secondaryText,
      rawExtractedText: ocrText,
      lineCandidates: lines,
      extractionMethod: 'ocr',
      matchedRule: outcome.matchedRule,
      confidence: outcome.confidence,
      status: outcome.customerName ? 'ready' : 'needs-review',
      errorMessage: outcome.customerName
        ? undefined
        : 'OCR extracted text, but could not confidently identify a name. Select a line or type manually.',
      selected: Boolean(outcome.customerName),
    };
  } finally {
    await worker.terminate();
  }
}

// ============================================================================
// Client-side valid 2-column PDF 1.4 generator for realistic testing
// ============================================================================
function escapePdfText(input: string): string {
  return input.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function buildMinimalValidPdfBytes(
  lines: { text: string; size: number; x: number; y: number }[]
): Uint8Array {
  const streamLines = [
    'BT',
    ...lines.map(
      (l) => `/F1 ${l.size} Tf 1 0 0 1 ${l.x} ${l.y} Tm (${escapePdfText(l.text)}) Tj`
    ),
    'ET',
  ].join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${streamLines.length} >>\nstream\n${streamLines}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  return new TextEncoder().encode(pdf);
}

export function generateSampleBatchPdfFiles(): File[] {
  const samples = [
    { file: 'INV-2026-001.pdf', order: 'ORD-88401', name: 'Marcus Henderson', addr: '412 Cedar Park Way, Austin, TX 78701' },
    { file: 'INV-2026-002.pdf', order: 'ORD-88402', name: 'Priya Subramanian', addr: '88 Market Street Suite 400, San Francisco, CA 94105' },
    { file: 'INV-2026-003.pdf', order: 'ORD-88403', name: 'Elena Rostova', addr: '1905 Lakeview Ave, Chicago, IL 60614' },
    { file: 'INV-2026-004.pdf', order: 'ORD-88404', name: 'David Kowalski', addr: '742 Evergreen Terrace, Portland, OR 97205' },
    { file: 'INV-2026-005.pdf', order: 'ORD-88405', name: 'Hannah Okafor', addr: '305 Peachtree Rd NE, Atlanta, GA 30305' },
    { file: 'INV-2026-006.pdf', order: 'ORD-88406', name: 'Kenji Takahashi', addr: '1210 4th Avenue, Seattle, WA 98101' },
    { file: 'INV-2026-007.pdf', order: 'ORD-88407', name: 'Sofia Morales-Cruz', addr: '640 Biscayne Blvd, Miami, FL 33132' },
    { file: 'INV-2026-008.pdf', order: 'ORD-88408', name: 'Liam Gallagher', addr: '92 Newbury Street, Boston, MA 02116' },
  ];

  return samples.map((s) => {
    const bytes = buildMinimalValidPdfBytes([
      { text: 'PACKING SLIP', size: 18, x: 56, y: 730 },
      { text: `Order Number: ${s.order}`, size: 11, x: 56, y: 700 },
      { text: 'Date: 2026-12-14', size: 10, x: 56, y: 682 },
      // Left column: Ship From (must be ignored!)
      { text: 'Ship From:', size: 12, x: 56, y: 645 },
      { text: 'Northstar Supply Pvt Ltd', size: 12, x: 56, y: 622 },
      { text: '14 Industrial Estate, Warehouse 4', size: 10, x: 56, y: 604 },
      // Right column: Ship To (must be extracted!)
      { text: 'Ship To:', size: 12, x: 320, y: 645 },
      { text: s.name, size: 14, x: 320, y: 622 },
      { text: s.addr, size: 10, x: 320, y: 604 },
      { text: 'Item: 50x50mm Thermal Labels (4B-2054N Compatible) x 2', size: 10, x: 56, y: 545 },
    ]);
    return new File([bytes.slice().buffer], s.file, { type: 'application/pdf' });
  });
}
