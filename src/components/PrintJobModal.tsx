import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileDown,
  Printer,
  RefreshCw,
  X,
} from 'lucide-react';
import { PrinterConfig, PrintJobSummary } from '../types/label';
import { getEffectivePaperDimensions } from '../data/presets';

interface PrintJobModalProps {
  job: PrintJobSummary;
  config: PrinterConfig;
  onMarkPrinted: () => void;
  onMarkFailed: () => void;
  onRetryPrint: () => void;
  onDownloadPrintPdf: () => Promise<void>;
  onDownloadTspl: () => void;
  onClose: () => void;
}

export const PrintJobModal: React.FC<PrintJobModalProps> = ({
  job,
  config,
  onMarkPrinted,
  onMarkFailed,
  onRetryPrint,
  onDownloadPrintPdf,
  onDownloadTspl,
  onClose,
}) => {
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  if (job.status === 'idle') return null;

  const effective = getEffectivePaperDimensions(config);
  const currentUrl = typeof window !== 'undefined' ? window.location.href : '/';

  const handlePdfDownload = async () => {
    setDownloadingPdf(true);
    try {
      await onDownloadPrintPdf();
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 no-print">
      <div
        className={`bg-white border border-slate-200 rounded-lg w-full overflow-hidden ${
          job.status === 'sandbox-blocked' ? 'max-w-3xl' : 'max-w-lg'
        }`}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h3 className="text-base font-semibold text-slate-900">
            4B-2054N Print Job ({effective.widthMm} × {effective.heightMm} mm
            {config.shape === 'round' ? ' Round' : ''})
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 rounded"
            aria-label="Close print status"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {(job.status === 'preparing' || job.status === 'printing') && (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <RefreshCw className="w-5 h-5 text-blue-700 animate-spin shrink-0" />
                <div>
                  <p className="text-sm font-medium text-slate-900">
                    Preparing {job.totalQueued} thermal label{job.totalQueued === 1 ? '' : 's'} for 4B-2054N...
                  </p>
                  <p className="text-xs font-mono text-slate-500 mt-0.5 tabular-nums">
                    Stock: {effective.widthMm} × {effective.heightMm} mm · Margins: 0 mm · Scale: {config.scalePercent}%
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* DETECTED SANDBOXED PREVIEW IFRAME: Show live exact-mm Auto-Print PDF + Full Tab link */}
          {job.status === 'sandbox-blocked' && (
            <div className="space-y-4">
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-md flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-950 leading-relaxed">
                  <p className="font-semibold text-sm text-amber-950">
                    Embedded Preview Frame Blocked Direct Browser Print
                  </p>
                  <p className="mt-1">
                    This preview container restricts <code className="font-mono">window.print()</code>. Your exact{' '}
                    <strong className="font-mono">
                      {effective.widthMm} × {effective.heightMm} mm
                    </strong>{' '}
                    multi-page thermal PDF ({job.totalQueued} page{job.totalQueued === 1 ? '' : 's'}) has been generated automatically below. Print directly using the PDF toolbar, download the Auto-Print PDF, or open this app in a full browser tab for 1-click direct printing.
                  </p>
                </div>
              </div>

              {/* Action Row */}
              <div className="flex flex-wrap items-center gap-2">
                {job.pdfBlobUrl ? (
                  <a
                    href={job.pdfBlobUrl}
                    download={job.pdfFileName || '4B-2054N-labels.pdf'}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <FileDown className="w-4 h-4" />
                    Download Auto-Print PDF ({job.totalQueued} Labels)
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={downloadingPdf}
                    onClick={() => void handlePdfDownload()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <FileDown className="w-4 h-4" />
                    {downloadingPdf ? 'Generating PDF...' : 'Download Auto-Print PDF'}
                  </button>
                )}

                <a
                  href={currentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open in Full Browser Tab (Direct Print)
                </a>

                <button
                  type="button"
                  onClick={onDownloadTspl}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export TSPL (.prn)
                </button>
              </div>

              {/* Embedded Live PDF Viewer (Chrome/Edge native PDF print button works inside!) */}
              {job.pdfBlobUrl && (
                <div className="border border-slate-200 rounded-md overflow-hidden bg-slate-100">
                  <iframe
                    src={job.pdfBlobUrl}
                    title="4B-2054N Print-Ready Thermal PDF"
                    className="w-full h-[360px] border-0"
                  />
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <span className="text-[11px] text-slate-500">
                  All your labels, paper size, and custom templates stay saved when opening in a full browser tab.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={onMarkPrinted}
                    className="px-4 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800"
                  >
                    Mark {job.totalQueued} Printed
                  </button>
                </div>
              </div>
            </div>
          )}

          {job.status === 'confirming' && (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <Printer className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Print Dialog Opened for {job.totalQueued} Label{job.totalQueued === 1 ? '' : 's'}
                  </p>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Confirm once your 4B-2054N finishes printing, or download the exact{' '}
                    <strong className="font-mono text-slate-900">
                      {effective.widthMm}×{effective.heightMm} mm
                    </strong>{' '}
                    Print-Ready PDF below.
                  </p>
                </div>
              </div>

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-700">
                  Backup exact-size PDF ({job.totalQueued} pages):
                </span>
                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={() => void handlePdfDownload()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-white border border-blue-300 rounded-md hover:bg-blue-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  {downloadingPdf ? 'Generating PDF...' : 'Download Print PDF'}
                </button>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onMarkFailed}
                  className="px-3 py-2 text-xs font-medium text-red-700 border border-red-200 rounded-md hover:bg-red-50"
                >
                  Mark Error
                </button>
                <button
                  type="button"
                  onClick={onRetryPrint}
                  className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Print Again
                </button>
                <button
                  type="button"
                  onClick={onMarkPrinted}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800"
                >
                  Confirm Printed ({job.totalQueued})
                </button>
              </div>
            </div>
          )}

          {job.status === 'completed' && (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Batch Printed Successfully
                  </p>
                  <p className="text-xs text-slate-600 mt-1 tabular-nums">
                    {job.completed} of {job.totalQueued} individual thermal labels marked as printed in exact order.
                  </p>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800"
                >
                  Done
                </button>
              </div>
            </div>
          )}

          {job.status === 'error' && (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Print Job Interrupted
                  </p>
                  <p className="text-xs text-slate-600 mt-1">
                    {job.errorMessage ||
                      'Download the exact-mm Print-Ready PDF below or open the app in a full browser tab to print.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <a
                  href={currentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Full Tab
                </a>
                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={() => void handlePdfDownload()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-700 border border-blue-300 rounded-md hover:bg-blue-50"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  Download Print PDF
                </button>
                <button
                  type="button"
                  onClick={onRetryPrint}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800"
                >
                  Retry Print ({job.totalQueued})
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
