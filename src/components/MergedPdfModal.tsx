import React, { useRef } from 'react';
import { Download, ExternalLink, FileStack, Printer, X } from 'lucide-react';
import { MergedPdfResult, triggerBlobDownload } from '../utils/pdfMerger';

interface MergedPdfModalProps {
  result: MergedPdfResult | null;
  onClose: () => void;
}

export const MergedPdfModal: React.FC<MergedPdfModalProps> = ({ result, onClose }) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  if (!result) return null;

  const handlePrintMergedPdf = () => {
    try {
      const win = iframeRef.current?.contentWindow;
      if (win) {
        win.focus();
        win.print();
        return;
      }
    } catch {
      // Fallback to direct download if browser blocks cross-frame print
    }
    triggerBlobDownload(result.blobUrl, result.filename);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-lg w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileStack className="w-5 h-5 text-blue-700 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-slate-900 truncate">
                Merged Label PDF Ready — Print All in One Click
              </h3>
              <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                {result.mergedFileCount} PDF{result.mergedFileCount === 1 ? '' : 's'} merged ·{' '}
                {result.totalPages} total page{result.totalPages === 1 ? '' : 's'} · Original sequence preserved
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100 shrink-0"
            aria-label="Close merged PDF dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {result.skippedFiles.length > 0 && (
          <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-900">
            Skipped {result.skippedFiles.length} unreadable file(s):{' '}
            {result.skippedFiles.slice(0, 3).join(', ')}
            {result.skippedFiles.length > 3 ? ` +${result.skippedFiles.length - 3} more` : ''}.
          </div>
        )}

        <div className="flex-1 min-h-[420px] bg-slate-100">
          <iframe
            ref={iframeRef}
            src={result.blobUrl}
            title="Merged Label PDF Preview"
            className="w-full h-[58vh] min-h-[420px] border-0 bg-white"
          />
        </div>

        <div className="px-5 py-4 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-slate-500">
            All pages are combined into a single PDF locally in your browser.
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={result.blobUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open in New Tab
            </a>

            <button
              type="button"
              onClick={() => triggerBlobDownload(result.blobUrl, result.filename)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Download Merged PDF
            </button>

            <button
              type="button"
              onClick={handlePrintMergedPdf}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Print All {result.totalPages} Pages Now
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
