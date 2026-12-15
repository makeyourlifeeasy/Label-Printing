import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  Download,
  Edit3,
  Eye,
  FileDown,
  FileStack,
  Frame,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Type,
  User,
  X,
} from 'lucide-react';
import {
  LabelRecord,
  LabelTemplate,
  NameFormattingConfig,
  PrinterConfig,
  StickerBorderStyle,
  TemplateFontFamily,
} from '../types/label';
import {
  getEffectivePaperDimensions,
  getTemplateCategory,
  TEMPLATE_CATEGORIES,
  TEMPLATE_FONT_OPTIONS,
} from '../data/presets';
import { detectDuplicateNames, formatCustomerNameForSticker } from '../utils/nameExtractor';
import {
  resolveTemplateBorderStyle,
  STICKER_BORDER_STYLES,
} from '../utils/stickerBorderRenderer';
import { downloadTextFile, generate4B2054NTsplCommands } from '../utils/tsplGenerator';
import { ThermalLabelRenderer } from './ThermalLabelRenderer';

interface PreviewPrintWorkspaceProps {
  records: LabelRecord[];
  config: PrinterConfig;
  template: LabelTemplate;
  templates: LabelTemplate[];
  nameFormatting: NameFormattingConfig;
  onChangeNameFormatting: (next: NameFormattingConfig) => void;
  mergeablePdfCount: number;
  mergingPdfs: boolean;
  onMergeUploadedPdfs: () => void;
  onSelectTemplate: (templateId: string) => void;
  onUpdateTemplate: (updated: LabelTemplate) => void;
  onChangeFontFamily: (font: TemplateFontFamily) => void;
  onUpdateRecord: (id: string, patch: Partial<LabelRecord>) => void;
  onDeleteRecord: (id: string) => void;
  onToggleSelectAll: (select: boolean) => void;
  onSelectUnprinted: () => void;
  onResetPrintStatuses: () => void;
  onPrintRecords: (targetRecords: LabelRecord[]) => void;
  onDownloadPdfRecords: (targetRecords: LabelRecord[]) => Promise<void>;
  onGoToImport: () => void;
}

export const PreviewPrintWorkspace: React.FC<PreviewPrintWorkspaceProps> = ({
  records,
  config,
  template,
  templates,
  nameFormatting,
  onChangeNameFormatting,
  mergeablePdfCount,
  mergingPdfs,
  onMergeUploadedPdfs,
  onSelectTemplate,
  onUpdateTemplate,
  onChangeFontFamily,
  onUpdateRecord,
  onDeleteRecord,
  onToggleSelectAll,
  onSelectUnprinted,
  onResetPrintStatuses,
  onPrintRecords,
  onDownloadPdfRecords,
  onGoToImport,
}) => {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'selected' | 'pending' | 'printed'>('all');
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [showPhysicalPreviewModal, setShowPhysicalPreviewModal] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const effective = getEffectivePaperDimensions(config);
  const duplicateSummary = useMemo(() => detectDuplicateNames(records), [records]);

  const orderedRecords = useMemo(
    () => [...records].sort((a, b) => a.sequenceNumber - b.sequenceNumber),
    [records]
  );

  const selectedRecords = useMemo(
    () => orderedRecords.filter((r) => r.selected && r.customerName.trim().length > 0),
    [orderedRecords]
  );

  const readyRecords = useMemo(
    () => orderedRecords.filter((r) => r.customerName.trim().length > 0),
    [orderedRecords]
  );

  const printedCount = useMemo(
    () => orderedRecords.filter((r) => r.printStatus === 'printed').length,
    [orderedRecords]
  );

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orderedRecords.filter((r) => {
      if (statusFilter === 'selected' && !r.selected) return false;
      if (statusFilter === 'pending' && r.printStatus === 'printed') return false;
      if (statusFilter === 'printed' && r.printStatus !== 'printed') return false;
      if (!q) return true;
      return (
        r.customerName.toLowerCase().includes(q) ||
        r.sourceFileName.toLowerCase().includes(q) ||
        r.secondaryText.toLowerCase().includes(q) ||
        String(r.sequenceNumber).includes(q)
      );
    });
  }, [orderedRecords, statusFilter, searchQuery]);

  const activeBorderStyle = resolveTemplateBorderStyle(template);

  const handleQuickImageSizeChange = (nextWidthMm: number) => {
    const img = template.image;
    if (!img) return;
    const ratio = img.aspectRatio > 0 ? img.aspectRatio : img.widthMm / Math.max(1, img.heightMm);
    const clampedW = Math.max(4, Math.min(effective.widthMm, Math.round(nextWidthMm * 10) / 10));
    const linkedH = Math.max(
      4,
      Math.min(effective.heightMm, Math.round((clampedW / Math.max(0.1, ratio)) * 10) / 10)
    );
    onUpdateTemplate({
      ...template,
      image: { ...img, widthMm: clampedW, heightMm: linkedH },
    });
  };

  const handleQuickBorderStyleChange = (style: StickerBorderStyle) => {
    onUpdateTemplate({
      ...template,
      borderStyle: style,
      showBorder: style !== 'none',
      borderThicknessMm: template.borderThicknessMm || 0.6,
    });
  };

  const handleExportTspl = () => {
    const queue = selectedRecords.length > 0 ? selectedRecords : readyRecords;
    if (queue.length === 0) return;
    const tspl = generate4B2054NTsplCommands(queue, config, template, nameFormatting);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(tspl, `4B-2054N-labels-${queue.length}-${stamp}.prn`);
  };

  const handleExportPdf = async (targets: LabelRecord[]) => {
    if (targets.length === 0) return;
    setExportingPdf(true);
    try {
      await onDownloadPdfRecords(targets);
    } finally {
      setExportingPdf(false);
    }
  };

  if (records.length === 0) {
    return (
      <section className="bg-white border border-slate-200 rounded-lg py-20 px-6 text-center">
        <Printer className="w-10 h-10 text-slate-300 mx-auto" />
        <h2 className="mt-4 text-lg font-semibold text-slate-900">
          No Thermal Labels Generated Yet
        </h2>
        <p className="mt-1.5 text-sm text-slate-500 max-w-md mx-auto">
          Upload multiple PDF files or enter comma-separated names in the Import step to generate individual 4B-2054N thermal labels.
        </p>
        <button
          type="button"
          onClick={onGoToImport}
          className="mt-5 px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors"
        >
          Go to Import PDFs &amp; Names
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Bulk Print Control Bar */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Label Preview &amp; Bulk Print Queue
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
              <span>
                <strong className="font-mono text-slate-900">{readyRecords.length}</strong> ready of{' '}
                <strong className="font-mono text-slate-900">{records.length}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="font-mono text-blue-700">{selectedRecords.length}</strong> selected
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="font-mono text-emerald-700">{printedCount}</strong> printed
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-700">
                4B-2054N ({effective.widthMm} × {effective.heightMm} mm{' '}
                {config.shape === 'round' ? 'Round' : ''})
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={selectedRecords.length === 0}
              onClick={() => setShowPhysicalPreviewModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <Eye className="w-3.5 h-3.5" />
              Preview ({selectedRecords.length})
            </button>

            {mergeablePdfCount > 0 && (
              <button
                type="button"
                disabled={mergingPdfs}
                onClick={onMergeUploadedPdfs}
                title="Merge all uploaded source label PDFs in order into one single PDF for one-click printing"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <FileStack className="w-3.5 h-3.5 text-blue-700" />
                {mergingPdfs
                  ? 'Merging...'
                  : `Merge Uploaded PDFs (${mergeablePdfCount})`}
              </button>
            )}

            <button
              type="button"
              disabled={selectedRecords.length === 0 || exportingPdf}
              onClick={() => void handleExportPdf(selectedRecords)}
              title="Merge all generated stickers into one multi-page exact-mm PDF ready to print on 4B-2054N"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <FileDown className="w-3.5 h-3.5" />
              {exportingPdf
                ? 'Merging Stickers...'
                : `Merged Sticker PDF (${selectedRecords.length})`}
            </button>

            <button
              type="button"
              disabled={selectedRecords.length === 0}
              onClick={handleExportTspl}
              title="Download raw 4B-2054N TSPL2 command file (.prn)"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              TSPL (.prn)
            </button>

            <button
              type="button"
              disabled={selectedRecords.length === 0}
              onClick={() => onPrintRecords(selectedRecords)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Selected ({selectedRecords.length})
            </button>

            {selectedRecords.length !== readyRecords.length && readyRecords.length > 0 && (
              <button
                type="button"
                onClick={() => onPrintRecords(readyRecords)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-900 bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0"
              >
                Print All ({readyRecords.length})
              </button>
            )}
          </div>
        </div>

        {/* Selection, Search, Filter & View Controls */}
        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleSelectAll(selectedRecords.length < readyRecords.length)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {selectedRecords.length === readyRecords.length && readyRecords.length > 0 ? (
                <CheckSquare className="w-3.5 h-3.5 text-blue-700" />
              ) : (
                <Square className="w-3.5 h-3.5 text-slate-400" />
              )}
              {selectedRecords.length === readyRecords.length && readyRecords.length > 0
                ? 'Deselect All'
                : 'Select All'}
            </button>

            <button
              type="button"
              onClick={onSelectUnprinted}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Select Unprinted
            </button>

            {printedCount > 0 && (
              <button
                type="button"
                onClick={onResetPrintStatuses}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Printed Status
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <span className="font-medium text-slate-500 whitespace-nowrap">Sticker</span>
              <select
                value={template.id}
                onChange={(e) => onSelectTemplate(e.target.value)}
                aria-label="Sticker template"
                className="max-w-[225px] px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              >
                {TEMPLATE_CATEGORIES.filter((c) => c.id !== 'all').map((cat) => {
                  const groupItems = templates.filter(
                    (tpl) => getTemplateCategory(tpl) === cat.id
                  );
                  if (groupItems.length === 0) return null;
                  return (
                    <optgroup key={cat.id} label={cat.label}>
                      {groupItems.map((tpl) => (
                        <option key={tpl.id} value={tpl.id}>
                          {tpl.name}
                        </option>
                      ))}
                    </optgroup>
                  );
                })}
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <span className="font-medium text-slate-500 whitespace-nowrap">Font</span>
              <select
                value={template.fontFamily}
                onChange={(e) => onChangeFontFamily(e.target.value as TemplateFontFamily)}
                aria-label="Customer name font"
                className="px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              >
                {TEMPLATE_FONT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                    {opt.id === 'pacifico' ? ' (Default)' : ''}
                  </option>
                ))}
              </select>
            </label>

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
              title='Toggle First Name Only on stickers (e.g. "Mr. Rahul Sharma" → "Rahul")'
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                nameFormatting.firstNameOnly
                  ? 'bg-blue-700 text-white border-blue-700 hover:bg-blue-800'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              First Name Only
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
              title='Strip "Mr./Mrs./Dr./Shri/M/s" and fix ALL CAPS into Title Case'
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                nameFormatting.cleanAndTitleCase
                  ? 'bg-blue-700 text-white border-blue-700 hover:bg-blue-800'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Clean Names
            </button>

            <div className="relative min-w-[175px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter labels..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(
                [
                  ['all', 'All'],
                  ['selected', 'Selected'],
                  ['pending', 'Unprinted'],
                  ['printed', 'Printed'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setStatusFilter(val)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === val
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Grid view"
                className={`p-1.5 rounded transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="List view"
                className={`p-1.5 rounded transition-colors ${
                  viewMode === 'list'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Live Quick Sticker Adjust Bar: Image Size, Name Font Size & Border Style */}
        <div className="pt-3.5 border-t border-slate-100 flex flex-wrap items-center gap-x-5 gap-y-3 text-xs">
          {template.image?.dataUrl && (
            <div className="inline-flex items-center gap-2">
              <span className="inline-flex items-center gap-1 font-medium text-slate-600 whitespace-nowrap">
                <ImageIcon className="w-3.5 h-3.5 text-slate-400" />
                Image Size
              </span>
              <button
                type="button"
                onClick={() => handleQuickImageSizeChange(template.image!.widthMm - 2)}
                aria-label="Decrease sticker image size"
                className="p-1 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
              >
                <Minus className="w-3 h-3" />
              </button>
              <input
                type="range"
                min={6}
                max={effective.widthMm}
                step={0.5}
                value={template.image.widthMm}
                onChange={(e) => handleQuickImageSizeChange(parseFloat(e.target.value))}
                aria-label="Sticker image size"
                className="w-24 sm:w-28 accent-blue-700"
              />
              <button
                type="button"
                onClick={() => handleQuickImageSizeChange(template.image!.widthMm + 2)}
                aria-label="Increase sticker image size"
                className="p-1 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
              >
                <Plus className="w-3 h-3" />
              </button>
              <span className="font-mono text-[11px] font-medium text-slate-700 tabular-nums w-12">
                {template.image.widthMm}mm
              </span>
            </div>
          )}

          <div className="inline-flex items-center gap-2">
            <span className="inline-flex items-center gap-1 font-medium text-slate-600 whitespace-nowrap">
              <Type className="w-3.5 h-3.5 text-slate-400" />
              Name Size
            </span>
            <button
              type="button"
              onClick={() =>
                onUpdateTemplate({
                  ...template,
                  nameFontSizePt: Math.max(8, template.nameFontSizePt - 1),
                })
              }
              aria-label="Decrease name font size"
              className="p-1 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
            >
              <Minus className="w-3 h-3" />
            </button>
            <input
              type="range"
              min={8}
              max={48}
              step={1}
              value={template.nameFontSizePt}
              onChange={(e) =>
                onUpdateTemplate({
                  ...template,
                  nameFontSizePt: Number(e.target.value),
                })
              }
              aria-label="Customer name font size"
              className="w-24 sm:w-28 accent-blue-700"
            />
            <button
              type="button"
              onClick={() =>
                onUpdateTemplate({
                  ...template,
                  nameFontSizePt: Math.min(48, template.nameFontSizePt + 1),
                })
              }
              aria-label="Increase name font size"
              className="p-1 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
            >
              <Plus className="w-3 h-3" />
            </button>
            <span className="font-mono text-[11px] font-medium text-slate-700 tabular-nums w-9">
              {template.nameFontSizePt}pt
            </span>
          </div>

          <div className="inline-flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 font-medium text-slate-600 whitespace-nowrap">
                <Frame className="w-3.5 h-3.5 text-slate-400" />
                Border
              </span>
              <select
                value={activeBorderStyle}
                onChange={(e) =>
                  handleQuickBorderStyleChange(e.target.value as StickerBorderStyle)
                }
                aria-label="Sticker border style"
                className="px-2.5 py-1 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              >
                {STICKER_BORDER_STYLES.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </label>

            {activeBorderStyle !== 'none' && (
              <div className="inline-flex items-center gap-1.5">
                <input
                  type="range"
                  min={0.3}
                  max={1.8}
                  step={0.1}
                  value={template.borderThicknessMm}
                  onChange={(e) =>
                    onUpdateTemplate({
                      ...template,
                      borderThicknessMm: parseFloat(e.target.value),
                    })
                  }
                  aria-label="Border thickness"
                  title="Adjust border line thickness"
                  className="w-16 accent-blue-700"
                />
                <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                  {template.borderThicknessMm.toFixed(1)}mm
                </span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Grid or List View */}
      {filteredRecords.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg py-12 text-center text-sm text-slate-500">
          No labels match your search or status filter.
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {filteredRecords.map((rec) => {
            const isDup = duplicateSummary.duplicateRecordIds.has(rec.id);
            const isEditing = editingRecordId === rec.id;

            return (
              <article
                key={rec.id}
                className={`bg-white border rounded-lg overflow-hidden flex flex-col transition-colors ${
                  rec.selected ? 'border-slate-300' : 'border-slate-200 opacity-75'
                }`}
              >
                <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer min-w-0">
                    <input
                      type="checkbox"
                      checked={rec.selected}
                      onChange={(e) =>
                        onUpdateRecord(rec.id, { selected: e.target.checked })
                      }
                      className="rounded border-slate-300 text-blue-700"
                    />
                    <span className="font-mono text-[11px] font-semibold text-slate-700 tabular-nums shrink-0">
                      #{String(rec.sequenceNumber).padStart(3, '0')}
                    </span>
                    <span
                      className="text-[11px] text-slate-500 truncate"
                      title={rec.sourceFileName}
                    >
                      {rec.sourceFileName}
                    </span>
                  </label>

                  <span
                    className={`text-[11px] font-medium shrink-0 ${
                      rec.printStatus === 'printed'
                        ? 'text-emerald-700'
                        : rec.printStatus === 'error'
                          ? 'text-red-700'
                          : isDup
                            ? 'text-amber-700'
                            : 'text-slate-500'
                    }`}
                  >
                    {rec.printStatus === 'printed'
                      ? 'Printed'
                      : rec.printStatus === 'error'
                        ? 'Failed'
                        : isDup
                          ? 'Duplicate'
                          : 'Queued'}
                  </span>
                </div>

                <div className="p-3 bg-slate-100/70 flex items-center justify-center min-h-[146px]">
                  <ThermalLabelRenderer
                    record={rec}
                    totalInBatch={records.length}
                    config={config}
                    template={template}
                    nameFormatting={nameFormatting}
                    mode="preview"
                    maxPreviewWidthPx={160}
                    maxPreviewHeightPx={140}
                    showGuides={false}
                  />
                </div>

                {isEditing && (
                  <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 space-y-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Customer Name
                      </label>
                      <input
                        type="text"
                        value={rec.customerName}
                        onChange={(e) =>
                          onUpdateRecord(rec.id, {
                            customerName: e.target.value,
                            status: e.target.value.trim() ? 'ready' : 'needs-review',
                          })
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Reference / Order
                        </label>
                        <input
                          type="text"
                          value={rec.secondaryText}
                          onChange={(e) =>
                            onUpdateRecord(rec.id, { secondaryText: e.target.value })
                          }
                          className="w-full px-2 py-1 text-xs font-mono bg-white border border-slate-300 rounded focus:outline-none focus:border-blue-600"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Footer Override
                        </label>
                        <input
                          type="text"
                          value={rec.customFooterOverride ?? ''}
                          placeholder={template.footerText || 'Default'}
                          onChange={(e) =>
                            onUpdateRecord(rec.id, {
                              customFooterOverride: e.target.value || undefined,
                            })
                          }
                          className="w-full px-2 py-1 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:border-blue-600"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="px-4 py-2.5 border-t border-slate-100 flex items-center justify-between gap-2 bg-white">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setEditingRecordId(isEditing ? null : rec.id)}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors ${
                        isEditing
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <Edit3 className="w-3 h-3" />
                      {isEditing ? 'Done' : 'Edit'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRecord(rec.id)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-500 hover:text-red-700 hover:bg-red-50 rounded transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      Remove
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={!rec.customerName.trim()}
                    onClick={() => onPrintRecords([rec])}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Single
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4 w-10">Use</th>
                  <th className="py-2.5 px-2 w-14">Seq</th>
                  <th className="py-2.5 px-3">Customer Name</th>
                  <th className="py-2.5 px-3">Reference</th>
                  <th className="py-2.5 px-3">Source File</th>
                  <th className="py-2.5 px-3">Print Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredRecords.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/70">
                    <td className="py-2 px-4">
                      <input
                        type="checkbox"
                        checked={rec.selected}
                        onChange={(e) =>
                          onUpdateRecord(rec.id, { selected: e.target.checked })
                        }
                        className="rounded border-slate-300 text-blue-700"
                      />
                    </td>
                    <td className="py-2 px-2 font-mono text-xs text-slate-500 tabular-nums">
                      #{String(rec.sequenceNumber).padStart(3, '0')}
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={rec.customerName}
                        onChange={(e) =>
                          onUpdateRecord(rec.id, {
                            customerName: e.target.value,
                            status: e.target.value.trim() ? 'ready' : 'needs-review',
                          })
                        }
                        className="w-full px-2 py-1 text-sm font-medium border border-transparent hover:border-slate-200 focus:border-blue-600 rounded focus:outline-none bg-transparent focus:bg-white"
                      />
                      {(() => {
                        const formatted = formatCustomerNameForSticker(
                          rec.customerName,
                          nameFormatting
                        );
                        if (formatted && formatted !== rec.customerName.trim()) {
                          return (
                            <span className="block px-2 text-[11px] text-blue-700">
                              Prints as: <strong>{formatted}</strong>
                            </span>
                          );
                        }
                        return null;
                      })()}
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={rec.secondaryText}
                        onChange={(e) =>
                          onUpdateRecord(rec.id, { secondaryText: e.target.value })
                        }
                        placeholder="—"
                        className="w-full px-2 py-1 text-xs font-mono border border-transparent hover:border-slate-200 focus:border-blue-600 rounded focus:outline-none bg-transparent focus:bg-white"
                      />
                    </td>
                    <td className="py-2 px-3 text-xs font-mono text-slate-500 max-w-[200px] truncate">
                      {rec.sourceFileName}
                    </td>
                    <td className="py-2 px-3 text-xs">
                      <span
                        className={
                          rec.printStatus === 'printed'
                            ? 'text-emerald-700 font-medium'
                            : rec.printStatus === 'error'
                              ? 'text-red-700 font-medium'
                              : 'text-slate-500'
                        }
                      >
                        {rec.printStatus === 'printed'
                          ? 'Printed'
                          : rec.printStatus === 'error'
                            ? 'Failed'
                            : 'Pending'}
                      </span>
                    </td>
                    <td className="py-2 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={!rec.customerName.trim()}
                        onClick={() => onPrintRecords([rec])}
                        className="px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded mr-1 disabled:opacity-40"
                      >
                        Print
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteRecord(rec.id)}
                        className="p-1 text-slate-400 hover:text-red-600 rounded"
                        aria-label="Delete label"
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Full Physical-Size Sequential Print Preview Modal */}
      {showPhysicalPreviewModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onClick={() => setShowPhysicalPreviewModal(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-lg w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Physical Output Print Preview — {selectedRecords.length} Thermal Labels
                </h3>
                <p className="text-xs font-mono text-slate-500 mt-0.5 tabular-nums">
                  4B-2054N · Exact Page Size: {effective.widthMm} × {effective.heightMm} mm (
                  {config.shape === 'round' ? 'Round Sticker' : 'Rectangle'}) · 1 label per page
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPhysicalPreviewModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100"
                aria-label="Close preview"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 bg-slate-100 space-y-6">
              {selectedRecords.map((rec, idx) => (
                <div key={rec.id} className="flex flex-col items-center">
                  <div className="text-xs font-mono text-slate-500 mb-2 tabular-nums">
                    Page {idx + 1} of {selectedRecords.length} · Seq #
                    {String(rec.sequenceNumber).padStart(3, '0')} · {rec.sourceFileName}
                  </div>
                  <ThermalLabelRenderer
                    record={rec}
                    totalInBatch={records.length}
                    config={config}
                    template={template}
                    nameFormatting={nameFormatting}
                    mode="preview"
                    maxPreviewWidthPx={420}
                    maxPreviewHeightPx={340}
                    showGuides={config.showMarginGuides}
                  />
                </div>
              ))}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white">
              <span className="text-xs text-slate-500">
                Verify Margins = None and Scale = 100% in the 4B-2054N print dialog.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleExportPdf(selectedRecords)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  Download Print PDF
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowPhysicalPreviewModal(false);
                    onPrintRecords(selectedRecords);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print All {selectedRecords.length} Labels Now
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
