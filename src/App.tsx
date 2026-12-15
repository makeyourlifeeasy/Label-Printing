import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Menu, Moon, Printer, Sun, X } from 'lucide-react';
import {
  LabelRecord,
  LabelTemplate,
  NameFormattingConfig,
  PrinterConfig,
  PrintJobSummary,
  WorkspaceSection,
} from './types/label';
import {
  getEffectivePaperDimensions,
  loadActiveTemplateId,
  loadCustomTemplates,
  loadPrinterConfig,
  PREDEFINED_TEMPLATES,
  saveActiveTemplateId,
  saveCustomTemplates,
  savePrinterConfig,
} from './data/presets';
import { detectDuplicateNames } from './utils/nameExtractor';
import {
  downloadTextFile,
  generate4B2054NTsplCommands,
  syncThermalPrintPageStyle,
} from './utils/tsplGenerator';
import {
  downloadExactThermalPdf,
  generateThermalPdfBlobUrl,
} from './utils/thermalPdfExporter';
import { PrinterConfigPanel } from './components/PrinterConfigPanel';
import { TemplateDesignerPanel } from './components/TemplateDesignerPanel';
import { ImportExtractWorkspace } from './components/ImportExtractWorkspace';
import { PreviewPrintWorkspace } from './components/PreviewPrintWorkspace';
import { ThermalLabelRenderer } from './components/ThermalLabelRenderer';
import { PrintJobModal } from './components/PrintJobModal';
import { MergedPdfModal } from './components/MergedPdfModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  clearUploadedPdfBytes,
  countMergeablePdfs,
  MergedPdfResult,
  mergeUploadedLabelPdfs,
  unregisterUploadedPdfBytes,
} from './utils/pdfMerger';

const RECORDS_STORAGE_KEY = 'thermalbatch_4b2054n_records_v2';
const PRESET_OVERRIDES_KEY = 'thermalbatch_4b2054n_preset_overrides_v4';
const THEME_STORAGE_KEY = 'thermalbatch_4b2054n_light_theme_v1';
const NAME_FORMATTING_KEY = 'thermalbatch_4b2054n_name_fmt_v1';

function loadNameFormattingPref(): NameFormattingConfig {
  try {
    const raw = localStorage.getItem(NAME_FORMATTING_KEY);
    if (!raw) return { firstNameOnly: false, cleanAndTitleCase: true };
    const parsed = JSON.parse(raw) as Partial<NameFormattingConfig>;
    return {
      firstNameOnly: Boolean(parsed.firstNameOnly),
      cleanAndTitleCase: parsed.cleanAndTitleCase !== false,
    };
  } catch {
    return { firstNameOnly: false, cleanAndTitleCase: true };
  }
}

function loadModernLightThemePref(): boolean {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === null) return true;
    return saved === 'on';
  } catch {
    return true;
  }
}

function loadPresetTemplates(): LabelTemplate[] {
  try {
    const raw = localStorage.getItem(PRESET_OVERRIDES_KEY);
    if (!raw) return PREDEFINED_TEMPLATES;
    const overrides = JSON.parse(raw) as Record<string, LabelTemplate>;
    return PREDEFINED_TEMPLATES.map((base) =>
      overrides[base.id] ? { ...base, ...overrides[base.id], isCustom: false } : base
    );
  } catch {
    return PREDEFINED_TEMPLATES;
  }
}

function savePresetOverride(updated: LabelTemplate): void {
  try {
    const raw = localStorage.getItem(PRESET_OVERRIDES_KEY);
    const overrides: Record<string, LabelTemplate> = raw ? JSON.parse(raw) : {};
    overrides[updated.id] = updated;
    localStorage.setItem(PRESET_OVERRIDES_KEY, JSON.stringify(overrides));
  } catch {
    // Ignore storage quota errors
  }
}

function loadSavedRecords(): LabelRecord[] {
  try {
    const raw = localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLightweightRecords(records: LabelRecord[]): void {
  try {
    // Strip heavy base64 PDF page preview thumbnails so batches sync reliably across browser tabs
    const compact = records.map(({ previewImageDataUrl: _thumb, ...rest }) => rest);
    localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota errors
  }
}

const NAV_ITEMS: { id: WorkspaceSection; label: string; stepNum: string }[] = [
  { id: 'printer', label: 'Paper & Printer', stepNum: '01' },
  { id: 'templates', label: 'Templates', stepNum: '02' },
  { id: 'import', label: 'Import Names', stepNum: '03' },
  { id: 'preview', label: 'Preview & Print', stepNum: '04' },
];

export default function App() {
  const [activeSection, setActiveSection] = useState<WorkspaceSection>('import');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isModernLightTheme, setIsModernLightTheme] = useState<boolean>(() =>
    loadModernLightThemePref()
  );
  const [nameFormatting, setNameFormatting] = useState<NameFormattingConfig>(() =>
    loadNameFormattingPref()
  );

  const [printerConfig, setPrinterConfig] = useState<PrinterConfig>(() => loadPrinterConfig());

  const [presetTemplates, setPresetTemplates] = useState<LabelTemplate[]>(() =>
    loadPresetTemplates()
  );
  const [customTemplates, setCustomTemplates] = useState<LabelTemplate[]>(() =>
    loadCustomTemplates()
  );
  const [activeTemplateId, setActiveTemplateId] = useState<string>(() => loadActiveTemplateId());
  const [previewCustomerName, setPreviewCustomerName] = useState('Dev');

  const [records, setRecords] = useState<LabelRecord[]>(() => loadSavedRecords());
  const [mergingPdfs, setMergingPdfs] = useState(false);
  const [mergedPdfResult, setMergedPdfResult] = useState<MergedPdfResult | null>(null);

  const [printQueue, setPrintQueue] = useState<LabelRecord[]>([]);
  const [printJob, setPrintJob] = useState<PrintJobSummary>({
    totalQueued: 0,
    completed: 0,
    status: 'idle',
    recordIds: [],
  });

  const isPrintingRef = useRef(false);
  const activePdfBlobUrlRef = useRef<string | null>(null);

  const allTemplates = useMemo(
    () => [...presetTemplates, ...customTemplates],
    [presetTemplates, customTemplates]
  );

  const activeTemplate = useMemo(
    () => allTemplates.find((t) => t.id === activeTemplateId) || presetTemplates[0],
    [allTemplates, activeTemplateId, presetTemplates]
  );

  const revokeActivePdfUrl = useCallback(() => {
    if (activePdfBlobUrlRef.current) {
      URL.revokeObjectURL(activePdfBlobUrlRef.current);
      activePdfBlobUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => revokeActivePdfUrl();
  }, [revokeActivePdfUrl]);

  useEffect(() => {
    document.documentElement.classList.toggle('theme-dark', !isModernLightTheme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isModernLightTheme ? 'on' : 'off');
    } catch {
      // Ignore storage quota errors
    }
  }, [isModernLightTheme]);

  useEffect(() => {
    try {
      localStorage.setItem(NAME_FORMATTING_KEY, JSON.stringify(nameFormatting));
    } catch {
      // Ignore storage quota errors
    }
  }, [nameFormatting]);

  useEffect(() => {
    savePrinterConfig(printerConfig);
    syncThermalPrintPageStyle(printerConfig);
  }, [printerConfig]);

  useEffect(() => {
    saveCustomTemplates(customTemplates);
  }, [customTemplates]);

  useEffect(() => {
    saveActiveTemplateId(activeTemplateId);
  }, [activeTemplateId]);

  useEffect(() => {
    saveLightweightRecords(records);
  }, [records]);

  useEffect(() => {
    const handleAfterPrint = () => {
      if (!isPrintingRef.current) return;
      isPrintingRef.current = false;
      setPrintJob((prev) =>
        prev.status === 'printing' || prev.status === 'preparing'
          ? { ...prev, status: 'confirming' }
          : prev
      );
    };

    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  // Template mutations
  const handleUpdateActiveTemplate = useCallback((updated: LabelTemplate) => {
    if (updated.isCustom) {
      setCustomTemplates((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    } else {
      savePresetOverride(updated);
      setPresetTemplates((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    }
  }, []);

  const handleCreateNewTemplate = useCallback((newTpl: LabelTemplate) => {
    setCustomTemplates((prev) => [...prev, newTpl]);
    setActiveTemplateId(newTpl.id);
  }, []);

  const handleSaveAsCustomTemplate = useCallback((newName: string, draft: LabelTemplate) => {
    const newTpl: LabelTemplate = {
      ...draft,
      id: `custom-tpl-${Date.now()}`,
      name: newName,
      description: `Custom thermal template saved ${new Date().toLocaleDateString()}`,
      isCustom: true,
    };
    setCustomTemplates((prev) => [...prev, newTpl]);
    setActiveTemplateId(newTpl.id);
  }, []);

  const handleDeleteCustomTemplate = useCallback(
    (templateId: string) => {
      setCustomTemplates((prev) => prev.filter((t) => t.id !== templateId));
      if (activeTemplateId === templateId) {
        setActiveTemplateId(PREDEFINED_TEMPLATES[0].id);
      }
    },
    [activeTemplateId]
  );

  // Record mutations
  const handleAppendRecords = useCallback((newRecords: LabelRecord[]) => {
    setRecords((prev) => [...prev, ...newRecords]);
  }, []);

  const handleUpdateRecord = useCallback((id: string, patch: Partial<LabelRecord>) => {
    setRecords((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, []);

  const handleReplaceRecords = useCallback((nextRecords: LabelRecord[]) => {
    setRecords(nextRecords);
  }, []);

  const handleDeleteRecord = useCallback((id: string) => {
    unregisterUploadedPdfBytes(id);
    setRecords((prev) =>
      prev
        .filter((r) => r.id !== id)
        .map((r, index) => ({ ...r, sequenceNumber: index + 1 }))
    );
  }, []);

  const handleClearAllRecords = useCallback(() => {
    clearUploadedPdfBytes();
    setRecords([]);
    setPrintQueue([]);
  }, []);

  const mergeablePdfCount = countMergeablePdfs(records);

  const handleCloseMergedPdf = useCallback(() => {
    setMergedPdfResult((prev) => {
      if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
      return null;
    });
  }, []);

  const handleMergeUploadedPdfs = useCallback(async () => {
    if (mergingPdfs) return;
    setMergingPdfs(true);
    try {
      const selectedPdfs = records.filter((r) => r.selected && r.sourceType === 'pdf');
      const targetList =
        countMergeablePdfs(selectedPdfs) > 0 ? selectedPdfs : records;
      const result = await mergeUploadedLabelPdfs(targetList);
      setMergedPdfResult((prev) => {
        if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
        return result;
      });
    } catch {
      // Ignore if no valid mergeable PDFs are available
    } finally {
      setMergingPdfs(false);
    }
  }, [mergingPdfs, records]);

  const handleToggleSelectAll = useCallback((select: boolean) => {
    setRecords((prev) =>
      prev.map((r) => ({
        ...r,
        selected: select ? r.customerName.trim().length > 0 : false,
      }))
    );
  }, []);

  const handleSelectUnprinted = useCallback(() => {
    setRecords((prev) =>
      prev.map((r) => ({
        ...r,
        selected: r.printStatus !== 'printed' && r.customerName.trim().length > 0,
      }))
    );
  }, []);

  const handleResetPrintStatuses = useCallback(() => {
    setRecords((prev) =>
      prev.map((r) => ({ ...r, printStatus: 'pending', printedAt: undefined }))
    );
  }, []);

  /**
   * Synchronous user-gesture printing pipeline with real iframe-sandbox detection!
   * 1. Flushes exact-mm thermal labels into .thermal-print-root synchronously via flushSync.
   * 2. Calls window.print() directly inside the click event while watching `beforeprint` & elapsed time.
   * 3. If running in a full browser tab, native print dialog opens immediately.
   * 4. If running inside a sandboxed preview iframe that silently suppresses window.print(),
   *    we detect it immediately and generate an embedded exact-mm Auto-Print PDF ready to print or download.
   */
  const executeThermalPrint = useCallback(
    (targets: LabelRecord[], isCalibrationTest = false) => {
      if (targets.length === 0) return;

      revokeActivePdfUrl();

      const orderedQueue = [...targets].sort(
        (a, b) => a.sequenceNumber - b.sequenceNumber
      );

      syncThermalPrintPageStyle(printerConfig);

      const ids = orderedQueue.map((r) => r.id);

      flushSync(() => {
        setPrintQueue(orderedQueue);
        if (!isCalibrationTest) {
          setRecords((prev) =>
            prev.map((r) => (ids.includes(r.id) ? { ...r, printStatus: 'printing' } : r))
          );
        }
        setPrintJob({
          totalQueued: orderedQueue.length,
          completed: 0,
          status: 'printing',
          recordIds: isCalibrationTest ? [] : ids,
          startedAt: new Date().toISOString(),
        });
      });

      let beforePrintFired = false;
      const onBeforePrint = () => {
        beforePrintFired = true;
      };
      window.addEventListener('beforeprint', onBeforePrint, { once: true });

      isPrintingRef.current = true;
      const startMs = performance.now();
      let printThrew = false;

      try {
        window.print();
      } catch {
        printThrew = true;
      }

      const elapsedMs = performance.now() - startMs;
      window.removeEventListener('beforeprint', onBeforePrint);

      const wasSilentlyBlockedBySandbox =
        printThrew || (!beforePrintFired && elapsedMs < 120);

      if (wasSilentlyBlockedBySandbox) {
        isPrintingRef.current = false;
        void generateThermalPdfBlobUrl(
          orderedQueue,
          records.length || orderedQueue.length,
          printerConfig,
          activeTemplate,
          nameFormatting
        ).then(({ blobUrl, filename }) => {
          activePdfBlobUrlRef.current = blobUrl;
          setPrintJob((prev) => ({
            ...prev,
            status: 'sandbox-blocked',
            pdfBlobUrl: blobUrl,
            pdfFileName: filename,
          }));
        });
        return;
      }

      // Native print dialog genuinely opened and closed
      isPrintingRef.current = false;
      setPrintJob((prev) =>
        prev.status === 'printing' || prev.status === 'preparing'
          ? { ...prev, status: 'confirming' }
          : prev
      );
    },
    [printerConfig, activeTemplate, nameFormatting, records.length, revokeActivePdfUrl]
  );

  const handleDownloadQueuedTspl = useCallback(() => {
    if (printQueue.length === 0) return;
    const tspl = generate4B2054NTsplCommands(
      printQueue,
      printerConfig,
      activeTemplate,
      nameFormatting
    );
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(tspl, `4B-2054N-labels-${printQueue.length}-${stamp}.prn`);
  }, [printQueue, printerConfig, activeTemplate, nameFormatting]);

  const buildCalibrationRecord = useCallback((): LabelRecord => {
    const eff = getEffectivePaperDimensions(printerConfig);
    return {
      id: 'calibration-test',
      sequenceNumber: 1,
      sourceType: 'manual',
      sourceFileName: '4B-2054N-Calibration.test',
      customerName: previewCustomerName || '4B-2054N Test Label',
      secondaryText: `${eff.widthMm}x${eff.heightMm}mm${printerConfig.shape === 'round' ? ' Round' : ''}`,
      rawExtractedText: '',
      lineCandidates: [],
      extractionMethod: 'manual',
      confidence: 'high',
      status: 'ready',
      selected: true,
      printStatus: 'pending',
      createdAt: new Date().toISOString(),
    };
  }, [previewCustomerName, printerConfig]);

  const handleTestCalibrationPrint = useCallback(() => {
    executeThermalPrint([buildCalibrationRecord()], true);
  }, [executeThermalPrint, buildCalibrationRecord]);

  const handleDownloadTestPdf = useCallback(async () => {
    await downloadExactThermalPdf(
      [buildCalibrationRecord()],
      1,
      printerConfig,
      activeTemplate,
      nameFormatting
    );
  }, [buildCalibrationRecord, printerConfig, activeTemplate, nameFormatting]);

  const handleDownloadPdfRecords = useCallback(
    async (targets: LabelRecord[]) => {
      if (targets.length === 0) return;
      const ordered = [...targets].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
      await downloadExactThermalPdf(
        ordered,
        records.length || ordered.length,
        printerConfig,
        activeTemplate,
        nameFormatting
      );
    },
    [records.length, printerConfig, activeTemplate, nameFormatting]
  );

  const handleMarkPrinted = useCallback(() => {
    const nowIso = new Date().toISOString();
    const idSet = new Set(printJob.recordIds);
    if (idSet.size > 0) {
      setRecords((prev) =>
        prev.map((r) =>
          idSet.has(r.id) ? { ...r, printStatus: 'printed', printedAt: nowIso } : r
        )
      );
    }
    setPrintJob((prev) => ({
      ...prev,
      completed: prev.totalQueued,
      status: 'completed',
    }));
  }, [printJob.recordIds]);

  const handleMarkPrintFailed = useCallback(() => {
    const idSet = new Set(printJob.recordIds);
    if (idSet.size > 0) {
      setRecords((prev) =>
        prev.map((r) => (idSet.has(r.id) ? { ...r, printStatus: 'error' } : r))
      );
    }
    setPrintJob((prev) => ({
      ...prev,
      status: 'error',
      errorMessage: 'Labels marked as failed. Retry print or download the Print-Ready PDF.',
    }));
  }, [printJob.recordIds]);

  const handleRetryCurrentPrint = useCallback(() => {
    if (printQueue.length === 0) return;
    const isTest = printJob.recordIds.length === 0;
    executeThermalPrint(printQueue, isTest);
  }, [printQueue, printJob.recordIds.length, executeThermalPrint]);

  const effectivePaper = getEffectivePaperDimensions(printerConfig);
  const selectedReadyCount = useMemo(
    () => records.filter((r) => r.selected && r.customerName.trim().length > 0).length,
    [records]
  );
  const pdfCount = useMemo(
    () => records.filter((r) => r.sourceType === 'pdf').length,
    [records]
  );
  const printedCount = useMemo(
    () => records.filter((r) => r.printStatus === 'printed').length,
    [records]
  );
  const duplicateSummary = useMemo(() => detectDuplicateNames(records), [records]);

  const handleHeaderPrimaryPrint = () => {
    if (selectedReadyCount > 0) {
      const queue = records.filter((r) => r.selected && r.customerName.trim().length > 0);
      executeThermalPrint(queue);
    } else {
      setActiveSection('import');
    }
  };

  return (
    <>
      <div className="no-print app-shell-bg min-h-screen flex flex-col text-[#0F172A]">
        {/* Top Bar Contract: 3 zones separated by gap-8 */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
            <button
              type="button"
              onClick={() => setActiveSection('import')}
              className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              ThermalBatch
            </button>

            <nav className="hidden md:flex items-center gap-7" aria-label="Workflow steps">
              {NAV_ITEMS.map((item) => {
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveSection(item.id)}
                    className={`relative py-5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'text-blue-700'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-700"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton />

              <button
                type="button"
                role="switch"
                aria-checked={isModernLightTheme}
                onClick={() => setIsModernLightTheme((v) => !v)}
                title={
                  isModernLightTheme
                    ? 'Modern Light Theme is ON — click to switch to Dark Theme'
                    : 'Dark Theme is ON — click to turn Modern Light Theme ON'
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isModernLightTheme ? (
                  <>
                    <Sun className="w-3.5 h-3.5 text-amber-500" />
                    <span>Light: On</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5 text-blue-400" />
                    <span>Light: Off</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleHeaderPrimaryPrint}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                {selectedReadyCount > 0 ? `Print Labels (${selectedReadyCount})` : 'Start Batch'}
              </button>

              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="md:hidden p-2 text-slate-600 hover:text-slate-900 rounded-md"
                aria-label="Toggle navigation"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {mobileMenuOpen && (
            <nav className="md:hidden border-t border-slate-200 bg-white px-4 py-2 flex flex-col">
              {NAV_ITEMS.map((item) => {
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`text-left py-2.5 px-2 text-sm font-medium rounded-md ${
                      isActive ? 'text-blue-700 bg-blue-50/60' : 'text-slate-700'
                    }`}
                  >
                    {item.stepNum}. {item.label}
                  </button>
                );
              })}
            </nav>
          )}
        </header>

        {/* Contextual Workspace Strip (Unboxed Tabular Metrics) */}
        <div className="bg-white border-b border-slate-200">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 tabular-nums">
              <span className="font-semibold text-slate-900">4B-2054N</span>
              <span aria-hidden="true" className="text-slate-300">/</span>
              <span className="font-mono text-slate-800">
                {effectivePaper.widthMm} × {effectivePaper.heightMm} mm
                {printerConfig.shape === 'round' ? ' Round' : ''}
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>Template: {activeTemplate.name}</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="font-mono">Density {printerConfig.density}/15</span>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
              <span>
                PDFs: <strong className="font-mono text-slate-900">{pdfCount}</strong>
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>
                Labels: <strong className="font-mono text-slate-900">{records.length}</strong>
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>
                Printed: <strong className="font-mono text-emerald-700">{printedCount}</strong>
              </span>
              {duplicateSummary.duplicateGroupCount > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="text-amber-700 font-medium">
                    Duplicates: {duplicateSummary.duplicateExtraCount}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-7">
          {activeSection === 'printer' && (
            <PrinterConfigPanel
              config={printerConfig}
              onChange={setPrinterConfig}
              activeTemplate={activeTemplate}
              onTestPrint={handleTestCalibrationPrint}
              onDownloadTestPdf={() => void handleDownloadTestPdf()}
              onContinueToTemplates={() => setActiveSection('templates')}
            />
          )}

          {activeSection === 'templates' && (
            <TemplateDesignerPanel
              templates={allTemplates}
              activeTemplate={activeTemplate}
              onSelectTemplate={setActiveTemplateId}
              onUpdateActiveTemplate={handleUpdateActiveTemplate}
              onCreateNewTemplate={handleCreateNewTemplate}
              onSaveAsCustomTemplate={handleSaveAsCustomTemplate}
              onDeleteCustomTemplate={handleDeleteCustomTemplate}
              config={printerConfig}
              previewCustomerName={previewCustomerName}
              onPreviewCustomerNameChange={setPreviewCustomerName}
              onContinueToImport={() => setActiveSection('import')}
            />
          )}

          {activeSection === 'import' && (
            <ImportExtractWorkspace
              records={records}
              nameFormatting={nameFormatting}
              onChangeNameFormatting={setNameFormatting}
              mergeablePdfCount={mergeablePdfCount}
              mergingPdfs={mergingPdfs}
              onMergeUploadedPdfs={() => void handleMergeUploadedPdfs()}
              onAppendRecords={handleAppendRecords}
              onUpdateRecord={handleUpdateRecord}
              onReplaceRecords={handleReplaceRecords}
              onDeleteRecord={handleDeleteRecord}
              onClearAllRecords={handleClearAllRecords}
              onContinueToPreview={() => setActiveSection('preview')}
            />
          )}

          {activeSection === 'preview' && (
            <PreviewPrintWorkspace
              records={records}
              config={printerConfig}
              template={activeTemplate}
              templates={allTemplates}
              nameFormatting={nameFormatting}
              onChangeNameFormatting={setNameFormatting}
              mergeablePdfCount={mergeablePdfCount}
              mergingPdfs={mergingPdfs}
              onMergeUploadedPdfs={() => void handleMergeUploadedPdfs()}
              onSelectTemplate={setActiveTemplateId}
              onUpdateTemplate={handleUpdateActiveTemplate}
              onChangeFontFamily={(fontFamily) =>
                handleUpdateActiveTemplate({ ...activeTemplate, fontFamily })
              }
              onUpdateRecord={handleUpdateRecord}
              onDeleteRecord={handleDeleteRecord}
              onToggleSelectAll={handleToggleSelectAll}
              onSelectUnprinted={handleSelectUnprinted}
              onResetPrintStatuses={handleResetPrintStatuses}
              onPrintRecords={(targets) => executeThermalPrint(targets)}
              onDownloadPdfRecords={handleDownloadPdfRecords}
              onGoToImport={() => setActiveSection('import')}
            />
          )}
        </main>

        <footer className="border-t border-slate-200 bg-white">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              ThermalBatch — Client-Side Bulk Label Workstation for 4B-2054N Thermal Printers
            </span>
            <span>
              All PDF parsing, OCR, and label generation run locally in your browser.
            </span>
          </div>
        </footer>
      </div>

      <OfflineIndicator />

      <PrintJobModal
        job={printJob}
        config={printerConfig}
        onMarkPrinted={handleMarkPrinted}
        onMarkFailed={handleMarkPrintFailed}
        onRetryPrint={handleRetryCurrentPrint}
        onDownloadPrintPdf={() => handleDownloadPdfRecords(printQueue)}
        onDownloadTspl={handleDownloadQueuedTspl}
        onClose={() => {
          revokeActivePdfUrl();
          setPrintJob({
            totalQueued: 0,
            completed: 0,
            status: 'idle',
            recordIds: [],
          });
        }}
      />

      <MergedPdfModal result={mergedPdfResult} onClose={handleCloseMergedPdf} />

      {/* DEDICATED EXACT-MILLIMETER THERMAL PRINT CONTAINER */}
      <div className="thermal-print-root" aria-hidden="true">
        {printQueue.map((record) => (
          <ThermalLabelRenderer
            key={`print-${record.id}`}
            record={record}
            totalInBatch={records.length || printQueue.length}
            config={printerConfig}
            template={activeTemplate}
            nameFormatting={nameFormatting}
            mode="print"
          />
        ))}
      </div>
    </>
  );
}
