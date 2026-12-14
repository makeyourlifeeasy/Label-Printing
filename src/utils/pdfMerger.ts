import { PDFDocument } from 'pdf-lib';
import { LabelRecord } from '../types/label';

interface StoredPdfEntry {
  fileName: string;
  bytes: Uint8Array;
}

const uploadedPdfStore = new Map<string, StoredPdfEntry>();

export function registerUploadedPdfBytes(
  recordId: string,
  fileName: string,
  bytes: Uint8Array
): void {
  uploadedPdfStore.set(recordId, { fileName, bytes });
}

export function unregisterUploadedPdfBytes(recordId: string): void {
  uploadedPdfStore.delete(recordId);
}

export function clearUploadedPdfBytes(): void {
  uploadedPdfStore.clear();
}

export function hasStoredPdfBytes(recordId: string): boolean {
  return uploadedPdfStore.has(recordId);
}

export function countMergeablePdfs(records: LabelRecord[]): number {
  return records.filter((r) => r.sourceType === 'pdf' && uploadedPdfStore.has(r.id)).length;
}

export interface MergedPdfResult {
  blobUrl: string;
  filename: string;
  mergedFileCount: number;
  totalPages: number;
  skippedFiles: string[];
}

/**
 * Losslessly merges all uploaded source label PDFs in exact sequence order into one
 * multi-page PDF ready for one-click bulk printing (100% client-side, never uploaded).
 */
export async function mergeUploadedLabelPdfs(
  records: LabelRecord[]
): Promise<MergedPdfResult> {
  const ordered = [...records]
    .filter((r) => r.sourceType === 'pdf' && uploadedPdfStore.has(r.id))
    .sort((a, b) => a.sequenceNumber - b.sequenceNumber);

  if (ordered.length === 0) {
    throw new Error('No uploaded PDF files available in this session to merge.');
  }

  const mergedDoc = await PDFDocument.create();
  let mergedFileCount = 0;
  let totalPages = 0;
  const skippedFiles: string[] = [];

  for (const rec of ordered) {
    const entry = uploadedPdfStore.get(rec.id);
    if (!entry) continue;
    try {
      const srcDoc = await PDFDocument.load(entry.bytes, { ignoreEncryption: true });
      const indices = srcDoc.getPageIndices();
      if (indices.length === 0) {
        skippedFiles.push(entry.fileName);
        continue;
      }
      const copiedPages = await mergedDoc.copyPages(srcDoc, indices);
      for (const page of copiedPages) {
        mergedDoc.addPage(page);
      }
      mergedFileCount += 1;
      totalPages += copiedPages.length;
    } catch {
      skippedFiles.push(entry.fileName);
    }
  }

  if (totalPages === 0) {
    throw new Error('Could not read pages from the uploaded PDF files.');
  }

  const mergedBytes = await mergedDoc.save();
  const blob = new Blob([mergedBytes.slice().buffer], { type: 'application/pdf' });
  const blobUrl = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `Merged-Label-PDFs-${mergedFileCount}files-${totalPages}pages-${stamp}.pdf`;

  return {
    blobUrl,
    filename,
    mergedFileCount,
    totalPages,
    skippedFiles,
  };
}

export function triggerBlobDownload(blobUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
