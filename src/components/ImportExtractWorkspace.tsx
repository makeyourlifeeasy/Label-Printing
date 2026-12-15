import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Eye,
  FileSpreadsheet,
  FileStack,
  FileText,
  FolderUp,
  ListPlus,
  RefreshCw,
  ScanText,
  Search,
  Sparkles,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { ExtractionStrategy, LabelRecord, NameFormattingConfig } from '../types/label';
import {
  cleanupCustomerName,
  detectDuplicateNames,
  extractUniqueNameFromLines,
  formatCustomerNameForSticker,
} from '../utils/nameExtractor';
import {
  generateSampleBatchPdfFiles,
  processSinglePdfFile,
  runLocalOcrOnRecord,
} from '../utils/pdfProcessor';
import {
  ManualDelimiterMode,
  parseBulkManualText,
  ParsedTabularData,
  parseSpreadsheetFile,
} from '../utils/spreadsheetParser';
import { registerUploadedPdfBytes } from '../utils/pdfMerger';

type ImportTab = 'pdf' | 'manual' | 'spreadsheet';
type RecordFilter = 'all' | 'ready' | 'review' | 'duplicates' | 'errors';

interface ImportExtractWorkspaceProps {
  records: LabelRecord[];
  nameFormatting: NameFormattingConfig;
  onChangeNameFormatting: (next: NameFormattingConfig) => void;
  mergeablePdfCount: number;
  mergingPdfs: boolean;
  onMergeUploadedPdfs: () => void;
  onAppendRecords: (newRecords: LabelRecord[]) => void;
  onUpdateRecord: (id: string, patch: Partial<LabelRecord>) => void;
  onReplaceRecords: (nextRecords: LabelRecord[]) => void;
  onDeleteRecord: (id: string) => void;
  onClearAllRecords: () => void;
  onContinueToPreview: () => void;
}

export const ImportExtractWorkspace: React.FC<ImportExtractWorkspaceProps> = ({
  records,
  nameFormatting,
  onChangeNameFormatting,
  mergeablePdfCount,
  mergingPdfs,
  onMergeUploadedPdfs,
  onAppendRecords,
  onUpdateRecord,
  onReplaceRecords,
  onDeleteRecord,
  onClearAllRecords,
  onContinueToPreview,
}) => {
  const [activeTab, setActiveTab] = useState<ImportTab>('pdf');
  const [strategy, setStrategy] = useState<ExtractionStrategy>('smart-auto');
  const [customKeyword, setCustomKeyword] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const [pdfProgress, setPdfProgress] = useState<{
    active: boolean;
    processed: number;
    total: number;
    currentFile: string;
  }>({ active: false, processed: 0, total: 0, currentFile: '' });

  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  const [ocrState, setOcrState] = useState<{
    activeRecordId: string | null;
    progress: number;
    batchRunning: boolean;
    batchDone: number;
    batchTotal: number;
  }>({
    activeRecordId: null,
    progress: 0,
    batchRunning: false,
    batchDone: 0,
    batchTotal: 0,
  });

  // Manual & Comma-Separated Names state
  const [manualText, setManualText] = useState('');
  const [delimiterMode, setDelimiterMode] = useState<ManualDelimiterMode>('auto');
  const [skipDuplicatesOnAdd, setSkipDuplicatesOnAdd] = useState(false);

  // Spreadsheet import state
  const [parsedSheet, setParsedSheet] = useState<ParsedTabularData | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [nameColIndex, setNameColIndex] = useState(0);
  const [refColIndex, setRefColIndex] = useState(-1);

  // Table search & filter
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<RecordFilter>('all');

  // PDF Inspector drawer
  const [inspectedRecordId, setInspectedRecordId] = useState<string | null>(null);

  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const sheetInputRef = useRef<HTMLInputElement | null>(null);

  const duplicateSummary = useMemo(() => detectDuplicateNames(records), [records]);

  const stats = useMemo(() => {
    const pdfCount = records.filter((r) => r.sourceType === 'pdf').length;
    const scannedCount = records.filter((r) => r.status === 'scanned-ocr').length;
    const reviewCount = records.filter(
      (r) => r.status === 'needs-review' || r.status === 'scanned-ocr' || !r.customerName.trim()
    ).length;
    const errorCount = records.filter((r) => r.status === 'error').length;
    const readyCount = records.filter(
      (r) => r.status === 'ready' && r.customerName.trim().length > 0
    ).length;
    return { pdfCount, scannedCount, reviewCount, errorCount, readyCount };
  }, [records]);

  const inspectedRecord = useMemo(
    () => records.find((r) => r.id === inspectedRecordId) || null,
    [records, inspectedRecordId]
  );

  const handlePdfFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter(
      (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)
    );
    if (files.length === 0) {
      setUploadNotice('Please select valid PDF (.pdf) files.');
      return;
    }

    const existingNames = new Set(
      records.filter((r) => r.sourceType === 'pdf').map((r) => r.sourceFileName.toLowerCase())
    );
    const repeatedFileCount = files.filter((f) => existingNames.has(f.name.toLowerCase())).length;

    setUploadNotice(null);
    setPdfProgress({
      active: true,
      processed: 0,
      total: files.length,
      currentFile: files[0].name,
    });

    const startSeq =
      records.length > 0 ? Math.max(...records.map((r) => r.sequenceNumber)) + 1 : 1;
    const extractedRecords: LabelRecord[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setPdfProgress({
        active: true,
        processed: i,
        total: files.length,
        currentFile: file.name,
      });

      const rawBytes = new Uint8Array(await file.arrayBuffer());
      const rec = await processSinglePdfFile(file, startSeq + i, strategy, customKeyword);
      registerUploadedPdfBytes(rec.id, file.name, rawBytes);
      extractedRecords.push(rec);
    }

    setPdfProgress({
      active: false,
      processed: files.length,
      total: files.length,
      currentFile: '',
    });

    onAppendRecords(extractedRecords);

    const scannedFound = extractedRecords.filter((r) => r.status === 'scanned-ocr').length;
    const errorFound = extractedRecords.filter((r) => r.status === 'error').length;
    const notes: string[] = [
      `Processed ${files.length} PDF${files.length === 1 ? '' : 's'} into exactly ${extractedRecords.length} individual label record${extractedRecords.length === 1 ? '' : 's'}.`,
    ];
    if (repeatedFileCount > 0) {
      notes.push(
        `${repeatedFileCount} filename(s) matched files already in this batch — check duplicate warnings below.`
      );
    }
    if (scannedFound > 0) {
      notes.push(`${scannedFound} scanned PDF(s) require Local OCR or manual name entry.`);
    }
    if (errorFound > 0) {
      notes.push(`${errorFound} PDF(s) had parsing errors and can be entered manually.`);
    }
    setUploadNotice(notes.join(' '));
  };

  const handleLoadSamplePdfs = async () => {
    const sampleFiles = generateSampleBatchPdfFiles();
    await handlePdfFiles(sampleFiles);
  };

  const applyExtractionRuleToAllPdfs = (
    nextStrategy: ExtractionStrategy,
    keywordVal: string
  ) => {
    setStrategy(nextStrategy);
    if (records.length === 0) return;

    const updated = records.map((rec) => {
      if (rec.sourceType !== 'pdf' || rec.lineCandidates.length === 0) return rec;
      const outcome = extractUniqueNameFromLines(
        rec.lineCandidates,
        rec.rawExtractedText,
        rec.sourceFileName,
        nextStrategy,
        keywordVal
      );
      return {
        ...rec,
        customerName: outcome.customerName,
        secondaryText: outcome.secondaryText || rec.secondaryText,
        confidence: outcome.confidence,
        matchedRule: outcome.matchedRule,
        extractionMethod: outcome.usedFilenameFallback
          ? ('filename-fallback' as const)
          : rec.extractionMethod === 'ocr'
            ? ('ocr' as const)
            : ('pdf-text' as const),
        status:
          outcome.customerName && outcome.confidence !== 'low'
            ? ('ready' as const)
            : ('needs-review' as const),
      };
    });
    onReplaceRecords(updated);
    setUploadNotice('Re-extracted recipient names across all loaded PDFs using the updated rule.');
  };

  const handleRunOcrSingle = async (record: LabelRecord) => {
    setOcrState({
      activeRecordId: record.id,
      progress: 0,
      batchRunning: false,
      batchDone: 0,
      batchTotal: 1,
    });
    try {
      const updated = await runLocalOcrOnRecord(record, strategy, customKeyword, (p) => {
        setOcrState((prev) => ({ ...prev, progress: p }));
      });
      onUpdateRecord(record.id, updated);
    } finally {
      setOcrState({
        activeRecordId: null,
        progress: 0,
        batchRunning: false,
        batchDone: 0,
        batchTotal: 0,
      });
    }
  };

  const handleRunOcrBatch = async () => {
    const scannedRecords = records.filter(
      (r) => r.status === 'scanned-ocr' && Boolean(r.previewImageDataUrl)
    );
    if (scannedRecords.length === 0) return;

    setOcrState({
      activeRecordId: scannedRecords[0].id,
      progress: 0,
      batchRunning: true,
      batchDone: 0,
      batchTotal: scannedRecords.length,
    });

    const updatedMap = new Map<string, LabelRecord>();
    for (let i = 0; i < scannedRecords.length; i++) {
      const target = scannedRecords[i];
      setOcrState({
        activeRecordId: target.id,
        progress: 0,
        batchRunning: true,
        batchDone: i,
        batchTotal: scannedRecords.length,
      });
      const result = await runLocalOcrOnRecord(target, strategy, customKeyword, (p) => {
        setOcrState((prev) => ({ ...prev, progress: p }));
      });
      updatedMap.set(target.id, result);
    }

    onReplaceRecords(records.map((r) => updatedMap.get(r.id) || r));
    setOcrState({
      activeRecordId: null,
      progress: 0,
      batchRunning: false,
      batchDone: scannedRecords.length,
      batchTotal: scannedRecords.length,
    });
  };

  // Manual & Comma-Separated Names parsing
  const manualPreviewEntries = useMemo(
    () => parseBulkManualText(manualText, delimiterMode),
    [manualText, delimiterMode]
  );

  const handleAddManualEntries = () => {
    if (manualPreviewEntries.length === 0) return;
    const existingSet = new Set(
      records.map((r) => r.customerName.trim().toLowerCase()).filter(Boolean)
    );
    const seenNew = new Set<string>();
    const startSeq =
      records.length > 0 ? Math.max(...records.map((r) => r.sequenceNumber)) + 1 : 1;
    const nowIso = new Date().toISOString();

    const toAdd: LabelRecord[] = [];
    let skippedCount = 0;

    manualPreviewEntries.forEach((entry, idx) => {
      const norm = entry.customerName.trim().toLowerCase();
      if (skipDuplicatesOnAdd && (existingSet.has(norm) || seenNew.has(norm))) {
        skippedCount += 1;
        return;
      }
      seenNew.add(norm);
      toAdd.push({
        id: `manual-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        sequenceNumber: startSeq + toAdd.length,
        sourceType: 'manual',
        sourceFileName: `Manual List #${startSeq + toAdd.length}`,
        customerName: entry.customerName,
        secondaryText: entry.secondaryText,
        rawExtractedText: entry.customerName,
        lineCandidates: [],
        extractionMethod: 'manual',
        matchedRule: delimiterMode === 'comma' ? 'Comma-separated' : 'Manual / Paste',
        confidence: 'high',
        status: 'ready',
        selected: true,
        printStatus: 'pending',
        createdAt: nowIso,
      });
    });

    if (toAdd.length > 0) {
      onAppendRecords(toAdd);
      setManualText('');
      setUploadNotice(
        `Added ${toAdd.length} individual label${toAdd.length === 1 ? '' : 's'}${
          skippedCount > 0
            ? ` (${skippedCount} duplicate name${skippedCount === 1 ? '' : 's'} skipped)`
            : ''
        }.`
      );
    } else if (skippedCount > 0) {
      setUploadNotice(`All ${skippedCount} entered names were duplicates and skipped.`);
    }
  };

  const handleSpreadsheetUpload = async (file: File) => {
    setSheetError(null);
    try {
      const parsed = await parseSpreadsheetFile(file);
      setParsedSheet(parsed);
      setNameColIndex(parsed.suggestedNameColIndex);
      setRefColIndex(parsed.suggestedRefColIndex);
    } catch (err) {
      setParsedSheet(null);
      setSheetError(err instanceof Error ? err.message : 'Unable to read spreadsheet file.');
    }
  };

  const handleImportParsedSheet = () => {
    if (!parsedSheet) return;
    const existingSet = new Set(
      records.map((r) => r.customerName.trim().toLowerCase()).filter(Boolean)
    );
    const seenNew = new Set<string>();
    const startSeq =
      records.length > 0 ? Math.max(...records.map((r) => r.sequenceNumber)) + 1 : 1;
    const nowIso = new Date().toISOString();

    const toAdd: LabelRecord[] = [];
    let skipped = 0;

    parsedSheet.rows.forEach((row, idx) => {
      const nameVal = (row[nameColIndex] || '').trim();
      if (!nameVal) return;
      const norm = nameVal.toLowerCase();
      if (skipDuplicatesOnAdd && (existingSet.has(norm) || seenNew.has(norm))) {
        skipped += 1;
        return;
      }
      seenNew.add(norm);
      const refVal = refColIndex >= 0 ? (row[refColIndex] || '').trim() : '';

      toAdd.push({
        id: `sheet-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        sequenceNumber: startSeq + toAdd.length,
        sourceType: parsedSheet.sourceType,
        sourceFileName: `${parsedSheet.fileName} (Row ${idx + 1})`,
        customerName: nameVal,
        secondaryText: refVal,
        rawExtractedText: row.filter(Boolean).join(' | '),
        lineCandidates: [],
        extractionMethod: 'spreadsheet',
        matchedRule: 'Spreadsheet column',
        confidence: 'high',
        status: 'ready',
        selected: true,
        printStatus: 'pending',
        createdAt: nowIso,
      });
    });

    if (toAdd.length > 0) {
      onAppendRecords(toAdd);
      setParsedSheet(null);
      setUploadNotice(
        `Imported ${toAdd.length} individual label${toAdd.length === 1 ? '' : 's'} from ${parsedSheet.fileName}${
          skipped > 0 ? ` (${skipped} duplicates skipped)` : ''
        }.`
      );
    }
  };

  const handleRemoveDuplicateRecords = () => {
    const seen = new Set<string>();
    const filtered: LabelRecord[] = [];
    for (const r of records) {
      const norm = r.customerName.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!norm) {
        filtered.push(r);
        continue;
      }
      if (!seen.has(norm)) {
        seen.add(norm);
        filtered.push(r);
      }
    }
    const reindexed = filtered.map((r, i) => ({ ...r, sequenceNumber: i + 1 }));
    onReplaceRecords(reindexed);
    setUploadNotice(
      `Removed ${records.length - filtered.length} duplicate record${
        records.length - filtered.length === 1 ? '' : 's'
      }.`
    );
  };

  const handleAutoNumberDuplicates = () => {
    const counts = new Map<string, number>();
    const totals = new Map<string, number>();
    for (const r of records) {
      const norm = r.customerName.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!norm) continue;
      totals.set(norm, (totals.get(norm) || 0) + 1);
    }

    const updated = records.map((r) => {
      const norm = r.customerName.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!norm || (totals.get(norm) || 0) <= 1) return r;
      const nextNum = (counts.get(norm) || 0) + 1;
      counts.set(norm, nextNum);
      if (nextNum === 1) return r;
      return {
        ...r,
        customerName: `${r.customerName.trim()} (${nextNum})`,
      };
    });
    onReplaceRecords(updated);
    setUploadNotice(
      'Appended numeric suffixes to duplicate names while preserving 1-to-1 PDF count.'
    );
  };

  const dirtyNameCount = useMemo(
    () =>
      records.filter((r) => {
        const raw = r.customerName.trim();
        return raw.length > 0 && cleanupCustomerName(raw) !== raw;
      }).length,
    [records]
  );

  const handleApplyCleanupToTable = () => {
    let changed = 0;
    const cleaned = records.map((r) => {
      const raw = r.customerName.trim();
      if (!raw) return r;
      const next = cleanupCustomerName(raw);
      if (next !== r.customerName) {
        changed += 1;
        return { ...r, customerName: next };
      }
      return r;
    });
    if (changed > 0) {
      onReplaceRecords(cleaned);
      setUploadNotice(
        `Cleaned ${changed} customer name${changed === 1 ? '' : 's'} (removed prefixes & fixed Title Case).`
      );
    }
  };

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((rec) => {
      if (filterMode === 'ready' && !(rec.status === 'ready' && rec.customerName.trim())) {
        return false;
      }
      if (
        filterMode === 'review' &&
        !(rec.status === 'needs-review' || rec.status === 'scanned-ocr' || !rec.customerName.trim())
      ) {
        return false;
      }
      if (filterMode === 'duplicates' && !duplicateSummary.duplicateRecordIds.has(rec.id)) {
        return false;
      }
      if (filterMode === 'errors' && rec.status !== 'error') {
        return false;
      }
      if (!q) return true;
      return (
        rec.customerName.toLowerCase().includes(q) ||
        rec.sourceFileName.toLowerCase().includes(q) ||
        rec.secondaryText.toLowerCase().includes(q) ||
        String(rec.sequenceNumber).includes(q)
      );
    });
  }, [records, filterMode, searchQuery, duplicateSummary]);

  return (
    <div className="space-y-8">
      {/* Input Sources Section */}
      <section className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Import Names — From PDFs or Comma-Separated List
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Upload multiple PDFs (1 label per PDF) or paste customer names separated by commas, new lines, CSV, or Excel.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(
              [
                ['pdf', 'From PDFs', FileText],
                ['manual', 'Comma / Manual Names', ListPlus],
                ['spreadsheet', 'CSV / Excel', FileSpreadsheet],
              ] as const
            ).map(([tabId, label, Icon]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setActiveTab(tabId)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === tabId
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* TAB 1: BULK PDF UPLOAD */}
        {activeTab === 'pdf' && (
          <div className="mt-5 space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label
                    htmlFor="extraction-strategy-select"
                    className="block text-[11px] font-medium text-slate-600 mb-1"
                  >
                    Recipient Picking Rule
                  </label>
                  <select
                    id="extraction-strategy-select"
                    value={strategy}
                    onChange={(e) => {
                      const next = e.target.value as ExtractionStrategy;
                      setStrategy(next);
                      if (next !== 'custom-keyword') {
                        applyExtractionRuleToAllPdfs(next, customKeyword);
                      }
                    }}
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-600"
                  >
                    <option value="smart-auto">
                      Smart Recipient Auto (Ignores Sender / Ship From)
                    </option>
                    <option value="recipient-block">
                      Strict Recipient Label Only (Ship To / Deliver To / Customer)
                    </option>
                    <option value="custom-keyword">
                      Custom Keyword Match (Pick Line After My Keyword)
                    </option>
                    <option value="largest-heading">Largest Heading on Page 1</option>
                    <option value="first-line">First Valid Line on Page 1</option>
                    <option value="filename">Extract Name From PDF Filename</option>
                  </select>
                </div>

                {strategy === 'custom-keyword' && (
                  <div className="flex items-end gap-2">
                    <div>
                      <label
                        htmlFor="custom-keyword-input"
                        className="block text-[11px] font-medium text-slate-600 mb-1"
                      >
                        Keyword Before Recipient Name
                      </label>
                      <input
                        id="custom-keyword-input"
                        type="text"
                        value={customKeyword}
                        onChange={(e) => setCustomKeyword(e.target.value)}
                        placeholder="e.g. Deliver To, Party Name, Receiver"
                        className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-600 w-56"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!customKeyword.trim() || records.length === 0}
                      onClick={() => applyExtractionRuleToAllPdfs('custom-keyword', customKeyword)}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap"
                    >
                      Apply to All PDFs
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={pdfProgress.active}
                onClick={handleLoadSamplePdfs}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50/70 border border-blue-200 rounded-md hover:bg-blue-100/70 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <FileText className="w-3.5 h-3.5" />
                Test with 8 Sample PDFs
              </button>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  void handlePdfFiles(e.dataTransfer.files);
                }
              }}
              onClick={() => pdfInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  pdfInputRef.current?.click();
                }
              }}
              className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors cursor-pointer ${
                isDragging
                  ? 'border-blue-600 bg-blue-50/50'
                  : 'border-slate-300 bg-slate-50/50 hover:border-slate-400 hover:bg-slate-50'
              }`}
            >
              <input
                ref={pdfInputRef}
                type="file"
                accept=".pdf,application/pdf"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    void handlePdfFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />
              <FolderUp className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="mt-3 text-sm font-semibold text-slate-900">
                Drop multiple PDF files here, or click to browse
              </p>
              <p className="mt-1 text-xs text-slate-500 max-w-xl mx-auto">
                Column-aware local PDF extraction automatically skips &ldquo;Ship From / Seller / Return Address&rdquo; blocks and picks each PDF&apos;s unique recipient name. Click the eye icon on any row to inspect lines and pick with 1 click.
              </p>
            </div>

            {pdfProgress.active && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md">
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="font-medium text-slate-800 truncate pr-4">
                    Extracting: {pdfProgress.currentFile}
                  </span>
                  <span className="font-mono text-slate-600 tabular-nums shrink-0">
                    {pdfProgress.processed} / {pdfProgress.total} PDFs
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-700 transition-all duration-150"
                    style={{
                      width: `${Math.round(
                        (pdfProgress.processed / Math.max(1, pdfProgress.total)) * 100
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: COMMA-SEPARATED & MANUAL BULK NAME ENTRY */}
        {activeTab === 'manual' && (
          <div className="mt-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
                {(
                  [
                    ['auto', 'Auto (Comma or New Line)'],
                    ['comma', 'Comma Divided (,)'],
                    ['newline', 'One Per Line'],
                    ['tab', 'Excel / Sheets Columns'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setDelimiterMode(mode)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      delimiterMode === mode
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <span className="text-xs font-mono text-slate-600 tabular-nums">
                {manualPreviewEntries.length} individual label
                {manualPreviewEntries.length === 1 ? '' : 's'} detected
              </span>
            </div>

            <div>
              <label
                htmlFor="manual-names-textarea"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                {delimiterMode === 'comma'
                  ? 'Enter all customer names divided by commas (e.g. Rahul Sharma, Priya Nair, Amit Verma)'
                  : delimiterMode === 'tab'
                    ? 'Paste two columns from Excel or Google Sheets (Name [TAB] Order Reference)'
                    : 'Enter names divided by commas (,) or one name per line'}
              </label>
              <textarea
                id="manual-names-textarea"
                rows={6}
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                placeholder={
                  delimiterMode === 'tab'
                    ? 'Marcus Henderson\tORD-88401\nPriya Subramanian\tORD-88402'
                    : 'Rahul Sharma, Priya Nair, Amit Verma, Sneha Patel, Vikram Rao'
                }
                className="w-full p-3 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-blue-600 placeholder:text-slate-400"
              />
            </div>

            {/* Instant Preview of First Parsed Names */}
            {manualPreviewEntries.length > 0 && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600">
                <span className="font-medium text-slate-800">Preview: </span>
                <span>
                  {manualPreviewEntries
                    .slice(0, 8)
                    .map((e, i) => `${i + 1}. ${e.customerName}`)
                    .join(' · ')}
                  {manualPreviewEntries.length > 8
                    ? ` · +${manualPreviewEntries.length - 8} more`
                    : ''}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={skipDuplicatesOnAdd}
                  onChange={(e) => setSkipDuplicatesOnAdd(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700"
                />
                Automatically skip duplicate names during import
              </label>

              <div className="flex items-center gap-2">
                {manualText && (
                  <button
                    type="button"
                    onClick={() => setManualText('')}
                    className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    Clear Text
                  </button>
                )}
                <button
                  type="button"
                  disabled={manualPreviewEntries.length === 0}
                  onClick={handleAddManualEntries}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  Add {manualPreviewEntries.length || ''} Individual Label
                  {manualPreviewEntries.length === 1 ? '' : 's'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: CSV / EXCEL UPLOAD */}
        {activeTab === 'spreadsheet' && (
          <div className="mt-5 space-y-4">
            <div className="flex flex-wrap items-center gap-4">
              <input
                ref={sheetInputRef}
                type="file"
                accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    void handleSpreadsheetUpload(file);
                    e.target.value = '';
                  }
                }}
              />
              <button
                type="button"
                onClick={() => sheetInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-4 h-4 text-slate-600" />
                Choose CSV or Excel File (.csv, .xlsx, .xls)
              </button>
              {parsedSheet && (
                <span className="text-xs font-mono text-slate-600 tabular-nums">
                  Loaded: {parsedSheet.fileName} · {parsedSheet.rows.length} rows
                </span>
              )}
            </div>

            {sheetError && <p className="text-xs font-medium text-red-700">{sheetError}</p>}

            {parsedSheet && (
              <div className="border border-slate-200 rounded-md p-4 bg-slate-50/60 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Customer Name Column
                    </label>
                    <select
                      value={nameColIndex}
                      onChange={(e) => setNameColIndex(Number(e.target.value))}
                      className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white"
                    >
                      {parsedSheet.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Optional Reference / Order Column
                    </label>
                    <select
                      value={refColIndex}
                      onChange={(e) => setRefColIndex(Number(e.target.value))}
                      className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white"
                    >
                      <option value={-1}>None</option>
                      {parsedSheet.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded bg-white">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2 px-3 font-medium">Row</th>
                        <th className="py-2 px-3 font-medium">Customer Name</th>
                        <th className="py-2 px-3 font-medium">Reference</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parsedSheet.rows.slice(0, 5).map((row, idx) => (
                        <tr key={idx}>
                          <td className="py-2 px-3 font-mono text-slate-400 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="py-2 px-3 font-medium text-slate-900">
                            {row[nameColIndex] || <span className="text-slate-400">Empty</span>}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-600">
                            {refColIndex >= 0 ? row[refColIndex] || '—' : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={skipDuplicatesOnAdd}
                      onChange={(e) => setSkipDuplicatesOnAdd(e.target.checked)}
                      className="rounded border-slate-300 text-blue-700"
                    />
                    Skip duplicate names on import
                  </label>

                  <button
                    type="button"
                    onClick={handleImportParsedSheet}
                    className="px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    Import {parsedSheet.rows.length} Labels
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {uploadNotice && (
          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-3 text-xs text-slate-700">
            <span>{uploadNotice}</span>
            <button
              type="button"
              onClick={() => setUploadNotice(null)}
              className="text-slate-400 hover:text-slate-700"
              aria-label="Dismiss notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </section>

      {/* Duplicate Names Warning Banner */}
      {duplicateSummary.duplicateGroupCount > 0 && (
        <section className="bg-amber-50/70 border border-amber-300 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-amber-950">
                Duplicate Customer Names Detected
              </h3>
              <p className="text-xs text-amber-900 mt-0.5">
                Found{' '}
                <span className="font-mono font-semibold tabular-nums">
                  {duplicateSummary.duplicateGroupCount}
                </span>{' '}
                repeated name group{duplicateSummary.duplicateGroupCount === 1 ? '' : 's'} (
                {duplicateSummary.duplicateExtraCount} extra duplicate label
                {duplicateSummary.duplicateExtraCount === 1 ? '' : 's'}).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFilterMode('duplicates')}
              className="px-3 py-1.5 text-xs font-medium text-amber-900 bg-white border border-amber-300 rounded-md hover:bg-amber-100/50 transition-colors whitespace-nowrap shrink-0"
            >
              Show Duplicates Only
            </button>
            <button
              type="button"
              onClick={handleAutoNumberDuplicates}
              className="px-3 py-1.5 text-xs font-medium text-amber-900 bg-white border border-amber-300 rounded-md hover:bg-amber-100/50 transition-colors whitespace-nowrap shrink-0"
            >
              Auto-Number (Keep 1:1)
            </button>
            <button
              type="button"
              onClick={handleRemoveDuplicateRecords}
              className="px-3 py-1.5 text-xs font-medium text-white bg-amber-700 rounded-md hover:bg-amber-800 transition-colors whitespace-nowrap shrink-0"
            >
              Remove Extra Duplicates
            </button>
          </div>
        </section>
      )}

      {/* Scanned PDF Local OCR Action Bar */}
      {stats.scannedCount > 0 && (
        <section className="bg-blue-50/60 border border-blue-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ScanText className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {stats.scannedCount} Scanned PDF{stats.scannedCount === 1 ? '' : 's'} Detected Without Selectable Text
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Run browser-local OCR (Tesseract) to extract names offline, or click any row&apos;s Inspect button to view the page and type the name directly.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={ocrState.batchRunning || ocrState.activeRecordId !== null}
            onClick={() => void handleRunOcrBatch()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <ScanText className="w-3.5 h-3.5" />
            {ocrState.batchRunning
              ? `Running Local OCR (${ocrState.batchDone + 1}/${ocrState.batchTotal} · ${ocrState.progress}%)`
              : `Run Local OCR on All ${stats.scannedCount} Scanned PDFs`}
          </button>
        </section>
      )}

      {/* Extracted Records Verification Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-5 border-b border-slate-100 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                1-to-1 Extraction &amp; Name Verification Table
              </h3>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                <span>
                  <strong className="font-mono text-slate-900">{records.length}</strong> total labels
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="font-mono text-slate-900">{stats.pdfCount}</strong> from PDFs
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700">
                  <strong className="font-mono">{stats.readyCount}</strong> ready
                </span>
                {stats.reviewCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-700">
                      <strong className="font-mono">{stats.reviewCount}</strong> need review
                    </span>
                  </>
                )}
                {stats.errorCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-red-700">
                      <strong className="font-mono">{stats.errorCount}</strong> errors
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {mergeablePdfCount > 0 && (
                <button
                  type="button"
                  disabled={mergingPdfs}
                  onClick={onMergeUploadedPdfs}
                  title="Combine all uploaded shipping/label PDFs in order into a single PDF for one-click printing"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <FileStack className="w-3.5 h-3.5 text-blue-700" />
                  {mergingPdfs
                    ? 'Merging PDFs...'
                    : `Merge Label PDFs (${mergeablePdfCount})`}
                </button>
              )}
              {records.length > 0 && (
                <button
                  type="button"
                  onClick={onClearAllRecords}
                  className="px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-md hover:bg-red-50 transition-colors whitespace-nowrap shrink-0"
                >
                  Clear All
                </button>
              )}
              <button
                type="button"
                disabled={records.length === 0}
                onClick={onContinueToPreview}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                Preview &amp; Bulk Print ({records.length})
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {records.length > 0 && (
            <div className="space-y-3 pt-2">
              {/* Name Cleanup & First-Name Only Live Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 p-2.5 bg-slate-50 border border-slate-200 rounded-md">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={nameFormatting.firstNameOnly}
                    onClick={() =>
                      onChangeNameFormatting({
                        ...nameFormatting,
                        firstNameOnly: !nameFormatting.firstNameOnly,
                      })
                    }
                    title='Print only the customer first name on stickers (e.g. "Mr. Rahul Sharma" → "Rahul")'
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      nameFormatting.firstNameOnly
                        ? 'bg-blue-700 text-white border-blue-700 hover:bg-blue-800'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    <User className="w-3.5 h-3.5" />
                    First Name Only: {nameFormatting.firstNameOnly ? 'On' : 'Off'}
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={nameFormatting.cleanAndTitleCase}
                    onClick={() =>
                      onChangeNameFormatting({
                        ...nameFormatting,
                        cleanAndTitleCase: !nameFormatting.cleanAndTitleCase,
                      })
                    }
                    title='Automatically strip "Mr./Mrs./Dr./Shri/M/s" and convert ALL CAPS to Title Case on stickers'
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      nameFormatting.cleanAndTitleCase
                        ? 'bg-blue-700 text-white border-blue-700 hover:bg-blue-800'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Clean &amp; Title Case: {nameFormatting.cleanAndTitleCase ? 'On' : 'Off'}
                  </button>

                  {dirtyNameCount > 0 && (
                    <button
                      type="button"
                      onClick={handleApplyCleanupToTable}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-white border border-blue-200 rounded-md hover:bg-blue-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Apply Cleanup to Table ({dirtyNameCount})
                    </button>
                  )}
                </div>

                <span className="text-[11px] text-slate-500">
                  {nameFormatting.firstNameOnly
                    ? 'Stickers print first name only (full names remain safely stored).'
                    : nameFormatting.cleanAndTitleCase
                      ? 'Titles like Mr./Mrs. and ALL CAPS are cleaned automatically on stickers.'
                      : 'Stickers print names exactly as typed below.'}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px] max-w-sm">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search customer name, filename, or #..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
                  {(
                    [
                      ['all', `All (${records.length})`],
                      ['ready', `Ready (${stats.readyCount})`],
                      ['review', `Review (${stats.reviewCount})`],
                      ['duplicates', `Duplicates (${duplicateSummary.duplicateRecordIds.size})`],
                      ['errors', `Errors (${stats.errorCount})`],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setFilterMode(mode)}
                      className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                        filterMode === mode
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {records.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <FileText className="w-9 h-9 text-slate-300 mx-auto" />
            <h4 className="mt-3 text-sm font-semibold text-slate-900">
              No PDF files or customer names loaded yet
            </h4>
            <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
              Upload multiple PDFs above, switch to &ldquo;Comma / Manual Names&rdquo; to enter comma-separated names, or load 8 sample PDFs to test extraction.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleLoadSamplePdfs}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors"
              >
                Load 8 Sample PDFs
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('manual')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
              >
                Enter Comma-Separated Names
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4 w-14">Seq</th>
                  <th className="py-2.5 px-3 min-w-[200px]">Source File / Origin</th>
                  <th className="py-2.5 px-3 min-w-[240px]">Extracted Recipient Name (Editable)</th>
                  <th className="py-2.5 px-3 min-w-[150px]">Reference / Order</th>
                  <th className="py-2.5 px-3 min-w-[140px]">Status</th>
                  <th className="py-2.5 px-4 text-right w-36">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredRecords.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-slate-500">
                      No records match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredRecords.map((rec) => {
                    const isDup = duplicateSummary.duplicateRecordIds.has(rec.id);
                    const isOcrActive = ocrState.activeRecordId === rec.id;

                    return (
                      <tr
                        key={rec.id}
                        className={`hover:bg-slate-50/80 transition-colors ${
                          isDup ? 'bg-amber-50/30' : ''
                        }`}
                      >
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-500 tabular-nums align-middle">
                          #{String(rec.sequenceNumber).padStart(3, '0')}
                        </td>

                        <td className="py-2.5 px-3 align-middle">
                          <div
                            className="text-xs font-mono text-slate-800 truncate max-w-[240px]"
                            title={rec.sourceFileName}
                          >
                            {rec.sourceFileName}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {rec.sourceType.toUpperCase()}
                            {rec.matchedRule ? ` · ${rec.matchedRule}` : ''}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 align-middle">
                          <input
                            type="text"
                            value={rec.customerName}
                            onChange={(e) => {
                              const nextName = e.target.value;
                              onUpdateRecord(rec.id, {
                                customerName: nextName,
                                status: nextName.trim()
                                  ? 'ready'
                                  : rec.status === 'error'
                                    ? 'error'
                                    : 'needs-review',
                                selected: nextName.trim().length > 0 ? true : rec.selected,
                              });
                            }}
                            placeholder="Type customer name..."
                            className={`w-full px-2.5 py-1.5 text-sm font-medium border rounded-md focus:outline-none focus:border-blue-600 ${
                              !rec.customerName.trim()
                                ? 'border-amber-300 bg-amber-50/40'
                                : isDup
                                  ? 'border-amber-300 bg-white'
                                  : 'border-slate-200 bg-white'
                            }`}
                          />
                          {(() => {
                            const formatted = formatCustomerNameForSticker(
                              rec.customerName,
                              nameFormatting
                            );
                            if (formatted && formatted !== rec.customerName.trim()) {
                              return (
                                <p className="text-[11px] text-blue-700 mt-1 leading-snug">
                                  Prints on sticker as:{' '}
                                  <strong className="font-semibold">{formatted}</strong>
                                </p>
                              );
                            }
                            return null;
                          })()}
                          {rec.errorMessage && !rec.customerName.trim() && (
                            <p className="text-[11px] text-red-600 mt-1 leading-snug">
                              {rec.errorMessage}
                            </p>
                          )}
                        </td>

                        <td className="py-2.5 px-3 align-middle">
                          <input
                            type="text"
                            value={rec.secondaryText}
                            onChange={(e) =>
                              onUpdateRecord(rec.id, { secondaryText: e.target.value })
                            }
                            placeholder="Optional ref..."
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 bg-white"
                          />
                        </td>

                        <td className="py-2.5 px-3 align-middle text-xs">
                          <div className="flex flex-col gap-0.5">
                            {rec.status === 'error' && !rec.customerName.trim() ? (
                              <span className="font-medium text-red-700">Parse Error</span>
                            ) : rec.status === 'scanned-ocr' && !rec.customerName.trim() ? (
                              <span className="font-medium text-amber-700">Scanned · OCR Needed</span>
                            ) : !rec.customerName.trim() || rec.status === 'needs-review' ? (
                              <span className="font-medium text-amber-700">Needs Review</span>
                            ) : (
                              <span className="font-medium text-emerald-700">Ready</span>
                            )}
                            {isDup && (
                              <span className="text-[11px] font-medium text-amber-700">
                                Duplicate Name
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-4 align-middle text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {rec.sourceType === 'pdf' && rec.previewImageDataUrl && (
                              <button
                                type="button"
                                disabled={isOcrActive || ocrState.batchRunning}
                                onClick={() => void handleRunOcrSingle(rec)}
                                title="Run Local OCR on this PDF"
                                className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded transition-colors disabled:opacity-40"
                              >
                                {isOcrActive ? (
                                  <RefreshCw className="w-4 h-4 animate-spin text-blue-700" />
                                ) : (
                                  <ScanText className="w-4 h-4" />
                                )}
                              </button>
                            )}
                            {rec.sourceType === 'pdf' && (
                              <button
                                type="button"
                                onClick={() => setInspectedRecordId(rec.id)}
                                title="Inspect PDF text & pick exact recipient line"
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onDeleteRecord(rec.id)}
                              title="Remove label record"
                              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* PDF Inspection & Manual Line Selection Modal */}
      {inspectedRecord && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-end"
          onClick={() => setInspectedRecordId(null)}
        >
          <div
            className="w-full max-w-2xl h-full bg-white border-l border-slate-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900 truncate">
                  Inspect PDF #{String(inspectedRecord.sequenceNumber).padStart(3, '0')} —{' '}
                  {inspectedRecord.sourceFileName}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Click any extracted text line below to assign it as the Recipient Name for this label.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedRecordId(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
                aria-label="Close inspector"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Assigned Recipient Name
                  </label>
                  <input
                    type="text"
                    value={inspectedRecord.customerName}
                    onChange={(e) =>
                      onUpdateRecord(inspectedRecord.id, {
                        customerName: e.target.value,
                        status: e.target.value.trim() ? 'ready' : 'needs-review',
                      })
                    }
                    className="w-full px-3 py-2 text-sm font-medium border border-slate-300 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Reference / Order Number
                  </label>
                  <input
                    type="text"
                    value={inspectedRecord.secondaryText}
                    onChange={(e) =>
                      onUpdateRecord(inspectedRecord.id, { secondaryText: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-semibold text-slate-800">
                    Extracted Text Segments ({inspectedRecord.lineCandidates.length})
                  </h4>
                  {inspectedRecord.previewImageDataUrl && (
                    <button
                      type="button"
                      disabled={ocrState.activeRecordId === inspectedRecord.id}
                      onClick={() => void handleRunOcrSingle(inspectedRecord)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 border border-blue-200 bg-blue-50/50 rounded hover:bg-blue-100/50"
                    >
                      <ScanText className="w-3.5 h-3.5" />
                      {ocrState.activeRecordId === inspectedRecord.id
                        ? `Running OCR (${ocrState.progress}%)...`
                        : 'Run Local OCR'}
                    </button>
                  )}
                </div>

                {inspectedRecord.lineCandidates.length === 0 ? (
                  <p className="text-xs text-slate-500 p-4 border border-slate-200 rounded-md bg-slate-50">
                    No text layer lines were found in this PDF. Use &ldquo;Run Local OCR&rdquo; above or read the page preview below and enter the recipient name manually.
                  </p>
                ) : (
                  <div className="border border-slate-200 rounded-md divide-y divide-slate-100 max-h-64 overflow-y-auto">
                    {inspectedRecord.lineCandidates.map((line, i) => {
                      const isCurrent =
                        line.text.trim().toLowerCase() ===
                        inspectedRecord.customerName.trim().toLowerCase();
                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() =>
                            onUpdateRecord(inspectedRecord.id, {
                              customerName: line.text,
                              matchedRule: 'Picked manually from PDF',
                              status: 'ready',
                              selected: true,
                            })
                          }
                          className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-3 transition-colors ${
                            isCurrent
                              ? 'bg-blue-50 text-blue-900 font-semibold'
                              : 'hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <span className="truncate">{line.text}</span>
                          <span className="font-mono text-[10px] text-slate-400 shrink-0 tabular-nums">
                            {isCurrent ? 'Selected' : `${line.fontSize}pt`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {inspectedRecord.previewImageDataUrl && (
                <div>
                  <h4 className="text-xs font-semibold text-slate-800 mb-2">
                    Local Page 1 Preview
                  </h4>
                  <div className="border border-slate-200 rounded-md p-2 bg-slate-100">
                    <img
                      src={inspectedRecord.previewImageDataUrl}
                      alt={`Page 1 preview of ${inspectedRecord.sourceFileName}`}
                      className="w-full h-auto rounded border border-slate-200 bg-white"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setInspectedRecordId(null)}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
