import React, { useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowRight,
  Check,
  Copy,
  ImagePlus,
  Link2,
  Minus,
  Plus,
  Save,
  Trash2,
  Unlink2,
} from 'lucide-react';
import {
  FontWeightOption,
  LabelTemplate,
  PrinterConfig,
  StickerBorderStyle,
  TemplateCategory,
  TemplateImageColorMode,
  TemplateImageConfig,
  TemplateImagePosition,
  VerticalAlign,
} from '../types/label';
import {
  createBlankCustomTemplate,
  getEffectivePaperDimensions,
  getTemplateCategory,
  TEMPLATE_CATEGORIES,
  TEMPLATE_FONT_OPTIONS,
} from '../data/presets';
import {
  resolveTemplateBorderStyle,
  STICKER_BORDER_STYLES,
} from '../utils/stickerBorderRenderer';
import { StickerBorderSvg } from './StickerBorderSvg';
import { ThermalLabelRenderer } from './ThermalLabelRenderer';

interface TemplateDesignerPanelProps {
  templates: LabelTemplate[];
  activeTemplate: LabelTemplate;
  onSelectTemplate: (templateId: string) => void;
  onUpdateActiveTemplate: (updated: LabelTemplate) => void;
  onCreateNewTemplate: (tpl: LabelTemplate) => void;
  onSaveAsCustomTemplate: (newName: string, draft: LabelTemplate) => void;
  onDeleteCustomTemplate: (templateId: string) => void;
  config: PrinterConfig;
  previewCustomerName: string;
  onPreviewCustomerNameChange: (name: string) => void;
  onContinueToImport: () => void;
}

/**
 * Compresses an uploaded logo/image to a crisp max 700px PNG/WebP data URL
 * so it prints sharply at 203 DPI and saves reliably in localStorage.
 */
async function readAndOptimizeUploadedImage(
  file: File
): Promise<{ dataUrl: string; aspectRatio: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const natW = img.naturalWidth || 300;
        const natH = img.naturalHeight || 300;
        const aspectRatio = natW / natH;
        const maxDim = 520;
        let outW = natW;
        let outH = natH;
        if (natW > maxDim || natH > maxDim) {
          if (natW >= natH) {
            outW = maxDim;
            outH = Math.round(maxDim / aspectRatio);
          } else {
            outH = maxDim;
            outW = Math.round(maxDim * aspectRatio);
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ dataUrl: rawUrl, aspectRatio });
          return;
        }
        ctx.clearRect(0, 0, outW, outH);
        ctx.drawImage(img, 0, 0, outW, outH);
        resolve({
          dataUrl: canvas.toDataURL('image/png'),
          aspectRatio,
        });
      };
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const TemplateDesignerPanel: React.FC<TemplateDesignerPanelProps> = ({
  templates,
  activeTemplate,
  onSelectTemplate,
  onUpdateActiveTemplate,
  onCreateNewTemplate,
  onSaveAsCustomTemplate,
  onDeleteCustomTemplate,
  config,
  previewCustomerName,
  onPreviewCustomerNameChange,
  onContinueToImport,
}) => {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createStarter, setCreateStarter] = useState<'blank' | 'round' | 'shipping' | 'logo-name'>(
    config.shape === 'round' ? 'round' : 'blank'
  );
  const [activeCategoryTab, setActiveCategoryTab] = useState<'all' | TemplateCategory>('all');

  const [showSaveAsInput, setShowSaveAsInput] = useState(false);
  const [saveAsName, setSaveAsName] = useState('');
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const effective = getEffectivePaperDimensions(config);

  const patch = <K extends keyof LabelTemplate>(key: K, value: LabelTemplate[K]) => {
    onUpdateActiveTemplate({ ...activeTemplate, [key]: value });
  };

  const showTimedFeedback = (msg: string) => {
    setSaveFeedback(msg);
    window.setTimeout(() => setSaveFeedback(null), 3500);
  };

  const handleCreateTemplateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = createName.trim() || `Custom Label ${templates.length + 1}`;
    const created = createBlankCustomTemplate(trimmed, createStarter);
    onCreateNewTemplate(created);
    setCreateName('');
    setShowCreateForm(false);
    showTimedFeedback(`Created and saved new template "${created.name}".`);
  };

  const handleSaveCurrentTemplate = () => {
    if (activeTemplate.isCustom) {
      onUpdateActiveTemplate({ ...activeTemplate });
      showTimedFeedback(`Saved changes to "${activeTemplate.name}".`);
    } else {
      setSaveAsName(`${activeTemplate.name} Custom`);
      setShowSaveAsInput(true);
    }
  };

  const handleSaveAsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = saveAsName.trim();
    if (!trimmed) return;
    onSaveAsCustomTemplate(trimmed, activeTemplate);
    setSaveAsName('');
    setShowSaveAsInput(false);
    showTimedFeedback(`Saved "${trimmed}" to your template library.`);
  };

  const handleUploadImageFile = async (file: File) => {
    setImageError(null);
    if (!file.type.startsWith('image/')) {
      setImageError('Please select a PNG, JPG, WebP, or SVG image file.');
      return;
    }
    try {
      const { dataUrl, aspectRatio } = await readAndOptimizeUploadedImage(file);
      const defaultW = Math.min(Math.round(effective.widthMm * 0.4), 24);
      const defaultH = Math.max(
        5,
        Math.min(Math.round(effective.heightMm * 0.35), Math.round((defaultW / aspectRatio) * 10) / 10)
      );
      const nextImg: TemplateImageConfig = {
        dataUrl,
        fileName: file.name,
        widthMm: Math.round(defaultH * aspectRatio * 10) / 10,
        heightMm: defaultH,
        lockAspectRatio: true,
        aspectRatio,
        position: 'top',
        align: 'center',
        offsetXmm: 0,
        offsetYmm: 0,
        colorMode: 'bw-high-contrast',
        opacity: 1,
      };
      patch('image', nextImg);
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Failed to load image.');
    }
  };

  const updateImageConfig = (partial: Partial<TemplateImageConfig>) => {
    if (!activeTemplate.image) return;
    patch('image', { ...activeTemplate.image, ...partial });
  };

  const handleImageWidthChange = (nextWidthMm: number) => {
    const img = activeTemplate.image;
    if (!img) return;
    const clampedW = Math.max(4, Math.min(effective.widthMm, Math.round(nextWidthMm * 10) / 10));
    if (img.lockAspectRatio && img.aspectRatio > 0) {
      const linkedH = Math.max(
        4,
        Math.min(effective.heightMm, Math.round((clampedW / img.aspectRatio) * 10) / 10)
      );
      updateImageConfig({ widthMm: clampedW, heightMm: linkedH });
    } else {
      updateImageConfig({ widthMm: clampedW });
    }
  };

  const handleImageHeightChange = (nextHeightMm: number) => {
    const img = activeTemplate.image;
    if (!img) return;
    const clampedH = Math.max(4, Math.min(effective.heightMm, Math.round(nextHeightMm * 10) / 10));
    if (img.lockAspectRatio && img.aspectRatio > 0) {
      const linkedW = Math.max(
        4,
        Math.min(effective.widthMm, Math.round(clampedH * img.aspectRatio * 10) / 10)
      );
      updateImageConfig({ widthMm: linkedW, heightMm: clampedH });
    } else {
      updateImageConfig({ heightMm: clampedH });
    }
  };

  const handleProportionalImageSizeChange = (nextWidthMm: number) => {
    const img = activeTemplate.image;
    if (!img) return;
    const ratio = img.aspectRatio > 0 ? img.aspectRatio : img.widthMm / Math.max(1, img.heightMm);
    const clampedW = Math.max(4, Math.min(effective.widthMm, Math.round(nextWidthMm * 10) / 10));
    const linkedH = Math.max(
      4,
      Math.min(effective.heightMm, Math.round((clampedW / Math.max(0.1, ratio)) * 10) / 10)
    );
    updateImageConfig({ widthMm: clampedW, heightMm: linkedH });
  };

  const activeBorderStyle = resolveTemplateBorderStyle(activeTemplate);

  const handleSelectBorderStyle = (style: StickerBorderStyle) => {
    onUpdateActiveTemplate({
      ...activeTemplate,
      borderStyle: style,
      showBorder: style !== 'none',
      borderThicknessMm: activeTemplate.borderThicknessMm || 0.6,
    });
  };

  const previewRecord = {
    customerName: previewCustomerName || 'Priya Subramanian',
    secondaryText: 'ORD-88402',
    sequenceNumber: 1,
    sourceFileName: 'INV-2026-002.pdf',
  };

  return (
    <div className="space-y-8">
      {/* Template Library Strip + Dedicated Create New Template & Save Controls */}
      <section className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Label Template Library &amp; Creator
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Create your own templates from scratch, upload &amp; resize brand logos, and save them for future batches.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowSaveAsInput(false);
                setCreateStarter(config.shape === 'round' ? 'round' : 'blank');
                setShowCreateForm((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Create New Template
            </button>

            <button
              type="button"
              onClick={handleSaveCurrentTemplate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              {activeTemplate.isCustom ? 'Save Template' : 'Save Copy'}
            </button>

            {activeTemplate.isCustom && (
              <button
                type="button"
                onClick={() => {
                  setShowCreateForm(false);
                  setSaveAsName(`${activeTemplate.name} Copy`);
                  setShowSaveAsInput(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                Save As New
              </button>
            )}
          </div>
        </div>

        {/* Inline Create New Template Form */}
        {showCreateForm && (
          <form
            onSubmit={handleCreateTemplateSubmit}
            className="mt-4 p-4 bg-slate-50 border border-slate-200 rounded-md flex flex-wrap items-end gap-3"
          >
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                New Template Name
              </label>
              <input
                type="text"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder="e.g. 50mm Round Logo Sticker"
                autoFocus
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="min-w-[180px]">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Starting Base
              </label>
              <select
                value={createStarter}
                onChange={(e) =>
                  setCreateStarter(
                    e.target.value as 'blank' | 'round' | 'shipping' | 'logo-name'
                  )
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-600"
              >
                <option value="blank">Blank Canvas (Clean)</option>
                <option value="round">Round Sticker Starter</option>
                <option value="shipping">Shipping &amp; Barcode Starter</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                Create &amp; Edit
              </button>
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Inline Save As Custom Form */}
        {showSaveAsInput && (
          <form
            onSubmit={handleSaveAsSubmit}
            className="mt-4 p-4 bg-slate-50 border border-slate-200 rounded-md flex flex-wrap items-end gap-3"
          >
            <div className="flex-1 min-w-[220px]">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Save Template Name
              </label>
              <input
                type="text"
                value={saveAsName}
                onChange={(e) => setSaveAsName(e.target.value)}
                placeholder="Enter template name..."
                autoFocus
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-600"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              Save to Library
            </button>
            <button
              type="button"
              onClick={() => setShowSaveAsInput(false)}
              className="px-3 py-2 text-xs text-slate-600 hover:text-slate-900"
            >
              Cancel
            </button>
          </form>
        )}

        {saveFeedback && (
          <div className="mt-3 flex items-center gap-1.5 text-xs font-medium text-emerald-700">
            <Check className="w-3.5 h-3.5" />
            <span>{saveFeedback}</span>
          </div>
        )}

        {/* Category Tabs: All / Christmas / Thank You / God / Office / Custom */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-3">
          {TEMPLATE_CATEGORIES.map((cat) => {
            const count =
              cat.id === 'all'
                ? templates.length
                : templates.filter((t) => getTemplateCategory(t) === cat.id).length;
            if (cat.id === 'custom' && count === 0) return null;
            const isTabActive = activeCategoryTab === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategoryTab(cat.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                  isTabActive
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
                }`}
              >
                {cat.label} ({count})
              </button>
            );
          })}
        </div>

        {/* Compact Visual Sticker Preview Gallery */}
        <div className="mt-3.5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
          {templates
            .filter(
              (tpl) =>
                activeCategoryTab === 'all' || getTemplateCategory(tpl) === activeCategoryTab
            )
            .map((tpl) => {
              const isActive = tpl.id === activeTemplate.id;
              return (
              <div
                key={tpl.id}
                onClick={() => onSelectTemplate(tpl.id)}
                role="button"
                tabIndex={0}
                title={tpl.name}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectTemplate(tpl.id);
                  }
                }}
                className={`group relative flex flex-col items-center p-2 rounded-lg border transition-all cursor-pointer ${
                  isActive
                    ? 'border-blue-600 bg-blue-50/40 ring-1 ring-blue-600'
                    : 'border-slate-200 hover:border-slate-300 bg-slate-50/50 hover:bg-white'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-blue-700 text-white flex items-center justify-center z-10"
                  >
                    <Check className="w-2.5 h-2.5" />
                  </span>
                )}

                {tpl.isCustom && (
                  <button
                    type="button"
                    title="Delete custom template"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteCustomTemplate(tpl.id);
                    }}
                    className="absolute top-1.5 left-1.5 p-1 text-slate-400 hover:text-red-600 bg-white/90 rounded border border-slate-200 opacity-0 group-hover:opacity-100 transition-opacity z-10"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}

                <div className="w-full py-1.5 flex items-center justify-center min-h-[108px]">
                  <ThermalLabelRenderer
                    record={previewRecord}
                    totalInBatch={24}
                    config={config}
                    template={tpl}
                    mode="preview"
                    maxPreviewWidthPx={104}
                    maxPreviewHeightPx={104}
                    showGuides={false}
                  />
                </div>

                <span
                  className={`mt-1 w-full text-center text-[11px] font-medium truncate leading-tight ${
                    isActive ? 'text-blue-800' : 'text-slate-700'
                  }`}
                >
                  {tpl.name}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Main Editor Split: Customization Controls + Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-6">
          <div className="pb-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex-1 min-w-[200px]">
              {activeTemplate.isCustom ? (
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Custom Template Name (Auto-saved locally)
                  </label>
                  <input
                    type="text"
                    value={activeTemplate.name}
                    onChange={(e) => patch('name', e.target.value)}
                    className="w-full max-w-sm px-2.5 py-1 text-base font-semibold text-slate-900 border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>
              ) : (
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Customize &ldquo;{activeTemplate.name}&rdquo;
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Adjust text fields, upload &amp; resize a logo, or click Save Copy to keep your own version.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* LOGO / IMAGE UPLOAD & RESIZE SECTION */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-semibold text-slate-800">
                  Template Image / Logo (Upload &amp; Resize)
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Upload a brand logo, icon, or seal (PNG, JPG, WebP, SVG) and resize in millimeters.
                </p>
              </div>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    void handleUploadImageFile(file);
                    e.target.value = '';
                  }
                }}
              />
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50/70 border border-blue-200 rounded-md hover:bg-blue-100/70 transition-colors whitespace-nowrap"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  {activeTemplate.image?.dataUrl ? 'Replace Image' : 'Upload Image'}
                </button>
                {activeTemplate.image?.dataUrl && (
                  <button
                    type="button"
                    onClick={() => patch('image', null)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-md hover:bg-red-50 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                )}
              </div>
            </div>

            {imageError && <p className="text-xs text-red-700">{imageError}</p>}

            {activeTemplate.image?.dataUrl && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={activeTemplate.image.dataUrl}
                      alt={activeTemplate.image.fileName}
                      className="w-10 h-10 object-contain rounded border border-slate-200 bg-white p-1 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 truncate">
                        {activeTemplate.image.fileName}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                        {activeTemplate.image.widthMm} × {activeTemplate.image.heightMm} mm
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      updateImageConfig({
                        lockAspectRatio: !activeTemplate.image?.lockAspectRatio,
                      })
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors ${
                      activeTemplate.image.lockAspectRatio
                        ? 'bg-white border-blue-300 text-blue-700'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    {activeTemplate.image.lockAspectRatio ? (
                      <Link2 className="w-3.5 h-3.5" />
                    ) : (
                      <Unlink2 className="w-3.5 h-3.5" />
                    )}
                    {activeTemplate.image.lockAspectRatio ? 'Aspect Locked' : 'Free Resize'}
                  </button>
                </div>

                {/* Quick Overall Image Size Slider + Presets */}
                <div className="p-3 bg-white border border-slate-200 rounded-md space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-medium text-slate-800">
                      Image Size (Quick Scale)
                    </label>
                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          ['S', 0.42],
                          ['M', 0.6],
                          ['L', 0.76],
                          ['XL', 0.9],
                        ] as const
                      ).map(([label, ratio]) => (
                        <button
                          key={label}
                          type="button"
                          onClick={() =>
                            handleProportionalImageSizeChange(
                              Math.round(effective.widthMm * ratio * 10) / 10
                            )
                          }
                          className="px-2 py-0.5 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 rounded transition-colors cursor-pointer"
                        >
                          {label}
                        </button>
                      ))}
                      <span className="ml-1 text-xs font-mono font-semibold text-blue-700 tabular-nums">
                        {activeTemplate.image.widthMm} × {activeTemplate.image.heightMm} mm
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleProportionalImageSizeChange(activeTemplate.image!.widthMm - 2)
                      }
                      aria-label="Decrease image size"
                      className="p-1 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="range"
                      min={6}
                      max={effective.widthMm}
                      step={0.5}
                      value={activeTemplate.image.widthMm}
                      onChange={(e) =>
                        handleProportionalImageSizeChange(parseFloat(e.target.value))
                      }
                      className="flex-1 accent-blue-700"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        handleProportionalImageSizeChange(activeTemplate.image!.widthMm + 2)
                      }
                      aria-label="Increase image size"
                      className="p-1 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Exact Width & Height Resize Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs text-slate-600">Image Width (mm)</label>
                      <span className="text-xs font-mono font-medium text-slate-900 tabular-nums">
                        {activeTemplate.image.widthMm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={effective.widthMm}
                      step={0.5}
                      value={activeTemplate.image.widthMm}
                      onChange={(e) => handleImageWidthChange(parseFloat(e.target.value))}
                      className="w-full accent-blue-700"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs text-slate-600">Image Height (mm)</label>
                      <span className="text-xs font-mono font-medium text-slate-900 tabular-nums">
                        {activeTemplate.image.heightMm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={effective.heightMm}
                      step={0.5}
                      value={activeTemplate.image.heightMm}
                      onChange={(e) => handleImageHeightChange(parseFloat(e.target.value))}
                      className="w-full accent-blue-700"
                    />
                  </div>
                </div>

                {/* Placement, Alignment, Thermal Color Mode, Opacity & X/Y Nudge */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Placement</label>
                    <select
                      value={activeTemplate.image.position}
                      onChange={(e) =>
                        updateImageConfig({
                          position: e.target.value as TemplateImagePosition,
                        })
                      }
                      className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                    >
                      <option value="top">Top (Above Name)</option>
                      <option value="bottom">Bottom (Below Name)</option>
                      <option value="left">Left of Name</option>
                      <option value="background">Background / Watermark</option>
                      <option value="free">Free Position (X/Y)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Thermal Mode</label>
                    <select
                      value={activeTemplate.image.colorMode}
                      onChange={(e) =>
                        updateImageConfig({
                          colorMode: e.target.value as TemplateImageColorMode,
                        })
                      }
                      className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                    >
                      <option value="bw-high-contrast">High-Contrast B&amp;W</option>
                      <option value="grayscale">Grayscale</option>
                      <option value="original">Original</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">X Offset (mm)</label>
                    <input
                      type="number"
                      min={-30}
                      max={30}
                      step={0.5}
                      value={activeTemplate.image.offsetXmm}
                      onChange={(e) =>
                        updateImageConfig({ offsetXmm: parseFloat(e.target.value) || 0 })
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Y Offset (mm)</label>
                    <input
                      type="number"
                      min={-30}
                      max={30}
                      step={0.5}
                      value={activeTemplate.image.offsetYmm}
                      onChange={(e) =>
                        updateImageConfig({ offsetYmm: parseFloat(e.target.value) || 0 })
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                  <div>
                    <span className="block text-[11px] text-slate-600 mb-1">
                      Image Alignment
                    </span>
                    <div className="grid grid-cols-3 gap-1 p-1 bg-slate-200/70 rounded-md">
                      {(['left', 'center', 'right'] as const).map((al) => (
                        <button
                          key={al}
                          type="button"
                          onClick={() => updateImageConfig({ align: al })}
                          className={`py-1 text-[11px] font-medium rounded capitalize transition-colors ${
                            activeTemplate.image?.align === al
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {al}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] text-slate-600">Image Opacity</label>
                      <span className="text-[11px] font-mono text-slate-700 tabular-nums">
                        {Math.round(activeTemplate.image.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={activeTemplate.image.opacity}
                      onChange={(e) =>
                        updateImageConfig({ opacity: parseFloat(e.target.value) })
                      }
                      className="w-full accent-blue-700"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Text Content & Fields */}
          <div className="pt-5 border-t border-slate-100 space-y-4">
            <h4 className="text-xs font-semibold text-slate-800">Text Fields &amp; Elements</h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-slate-600">Header Label</label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeTemplate.showHeader}
                      onChange={(e) => patch('showHeader', e.target.checked)}
                      className="rounded border-slate-300 text-blue-700"
                    />
                    Show
                  </label>
                </div>
                <input
                  type="text"
                  value={activeTemplate.headerText}
                  disabled={!activeTemplate.showHeader}
                  onChange={(e) => patch('headerText', e.target.value)}
                  placeholder="e.g. DELIVER TO"
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md disabled:bg-slate-50 disabled:text-slate-400 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-slate-600">Footer Note</label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeTemplate.showFooter}
                      onChange={(e) => patch('showFooter', e.target.checked)}
                      className="rounded border-slate-300 text-blue-700"
                    />
                    Show
                  </label>
                </div>
                <input
                  type="text"
                  value={activeTemplate.footerText}
                  disabled={!activeTemplate.showFooter}
                  onChange={(e) => patch('footerText', e.target.value)}
                  placeholder="e.g. THANK YOU"
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md disabled:bg-slate-50 disabled:text-slate-400 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-600 mb-1">
                  Customer Name Prefix (Optional)
                </label>
                <input
                  type="text"
                  value={activeTemplate.namePrefix}
                  onChange={(e) => patch('namePrefix', e.target.value)}
                  placeholder="e.g. Attn: "
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-600 mb-1">
                  Customer Name Suffix (Optional)
                </label>
                <input
                  type="text"
                  value={activeTemplate.nameSuffix}
                  onChange={(e) => patch('nameSuffix', e.target.value)}
                  placeholder="e.g. (VIP)"
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2">
              {(
                [
                  ['showSecondaryText', 'Reference / Order ID'],
                  ['showSequenceNumber', 'Sequence (#001/050)'],
                  ['showDate', 'Print Date'],
                  ['showBarcode', 'Code128 Barcode'],
                  ['uppercaseName', 'Uppercase Name'],
                ] as const
              ).map(([field, label]) => (
                <label
                  key={field}
                  className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none py-1"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(activeTemplate[field])}
                    onChange={(e) => patch(field, e.target.checked)}
                    className="rounded border-slate-300 text-blue-700"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* STICKER BORDER STYLE PICKER & THICKNESS */}
          <div className="pt-5 border-t border-slate-100 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-semibold text-slate-800">
                  Sticker Border Style ({config.shape === 'round' ? 'Round' : 'Square / Rect'})
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Choose a decorative frame around the sticker — prints crisp in high-DPI black ink.
                </p>
              </div>
              {activeBorderStyle !== 'none' && (
                <div className="flex items-center gap-2">
                  <label className="text-[11px] text-slate-600 whitespace-nowrap">
                    Thickness
                  </label>
                  <input
                    type="range"
                    min={0.3}
                    max={1.8}
                    step={0.1}
                    value={activeTemplate.borderThicknessMm}
                    onChange={(e) => patch('borderThicknessMm', parseFloat(e.target.value))}
                    className="w-24 accent-blue-700"
                  />
                  <span className="text-[11px] font-mono font-medium text-slate-800 tabular-nums w-11 text-right">
                    {activeTemplate.borderThicknessMm.toFixed(1)}mm
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {STICKER_BORDER_STYLES.map((opt) => {
                const isSelected = activeBorderStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectBorderStyle(opt.id)}
                    className={`flex flex-col items-center gap-1.5 p-2 rounded-md border transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/60 ring-1 ring-blue-600'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div
                      className={`thermal-sticker-surface relative w-11 h-11 bg-white border border-slate-200 flex items-center justify-center overflow-hidden ${
                        config.shape === 'round' ? 'rounded-full' : 'rounded-xs'
                      }`}
                    >
                      <div className="relative w-9 h-9">
                        <StickerBorderSvg
                          style={opt.id}
                          isRound={config.shape === 'round'}
                          widthMm={28}
                          heightMm={28}
                          thicknessMm={0.65}
                          inkColor="#0F172A"
                        />
                        {opt.id === 'none' && (
                          <span className="absolute inset-0 flex items-center justify-center text-[10px] font-mono text-slate-400">
                            Off
                          </span>
                        )}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-medium truncate max-w-full ${
                        isSelected ? 'text-blue-800' : 'text-slate-700'
                      }`}
                    >
                      {opt.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Typography */}
          <div className="pt-5 border-t border-slate-100 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-slate-800">Typography &amp; Alignment</h4>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={activeTemplate.autoFitText}
                  onChange={(e) => patch('autoFitText', e.target.checked)}
                  className="rounded border-slate-300 text-blue-700"
                />
                Auto-fit long names to prevent clipping
              </label>
            </div>

            {/* Visual Font Picker showing actual preview name in each matching font */}
            <div>
              <span className="block text-xs text-slate-600 mb-2">
                Choose Recipient Name Font
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {TEMPLATE_FONT_OPTIONS.map((font) => {
                  const isSelected = activeTemplate.fontFamily === font.id;
                  return (
                    <button
                      key={font.id}
                      type="button"
                      onClick={() => patch('fontFamily', font.id)}
                      className={`text-left p-2.5 rounded-md border transition-colors ${
                        isSelected
                          ? 'border-blue-600 bg-blue-50/50'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div
                        className="text-base text-slate-900 truncate leading-tight"
                        style={{
                          fontFamily: font.cssFamily,
                          fontWeight: font.id === 'pacifico' ? 400 : 700,
                        }}
                      >
                        {previewCustomerName || 'Dev'}
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-1">
                        <span className="text-[11px] font-medium text-slate-700 truncate">
                          {font.label}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {font.tag}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Font Weight</label>
                <select
                  value={activeTemplate.nameFontWeight}
                  onChange={(e) =>
                    patch('nameFontWeight', Number(e.target.value) as FontWeightOption)
                  }
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-600"
                >
                  <option value={400}>Regular (400)</option>
                  <option value={600}>SemiBold (600)</option>
                  <option value={700}>Bold (700)</option>
                  <option value={800}>ExtraBold (800)</option>
                </select>
              </div>

              <div>
                <span className="block text-xs text-slate-600 mb-1">Horizontal Align</span>
                <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
                  {(
                    [
                      ['left', AlignLeft],
                      ['center', AlignCenter],
                      ['right', AlignRight],
                    ] as const
                  ).map(([val, Icon]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => patch('textAlign', val)}
                      aria-label={`Align ${val}`}
                      className={`py-1 flex items-center justify-center rounded transition-colors ${
                        activeTemplate.textAlign === val
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700">
                    {activeTemplate.autoFitText ? 'Name Font Size (Max pt)' : 'Name Font Size (Fixed pt)'}
                  </label>
                  <span className="text-xs font-mono font-semibold text-blue-700 tabular-nums">
                    {activeTemplate.nameFontSizePt} pt
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      patch('nameFontSizePt', Math.max(8, activeTemplate.nameFontSizePt - 1))
                    }
                    aria-label="Decrease name font size"
                    className="p-1 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="range"
                    min={8}
                    max={48}
                    step={1}
                    value={activeTemplate.nameFontSizePt}
                    onChange={(e) => patch('nameFontSizePt', Number(e.target.value))}
                    className="flex-1 accent-blue-700"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      patch('nameFontSizePt', Math.min(48, activeTemplate.nameFontSizePt + 1))
                    }
                    aria-label="Increase name font size"
                    className="p-1 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-slate-600">Line Spacing</label>
                  <span className="text-xs font-mono font-medium text-slate-900 tabular-nums">
                    {activeTemplate.lineHeight.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.95}
                  max={1.6}
                  step={0.05}
                  value={activeTemplate.lineHeight}
                  onChange={(e) => patch('lineHeight', Number(e.target.value))}
                  className="w-full accent-blue-700"
                />
              </div>
            </div>
          </div>

          {/* Positioning & Inner Spacing */}
          <div className="pt-5 border-t border-slate-100 space-y-4">
            <h4 className="text-xs font-semibold text-slate-800">Positioning &amp; Inner Spacing</h4>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Vertical Position</label>
                <select
                  value={activeTemplate.verticalAlign}
                  onChange={(e) => patch('verticalAlign', e.target.value as VerticalAlign)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-600"
                >
                  <option value="top">Top</option>
                  <option value="center">Middle</option>
                  <option value="bottom">Bottom</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-600 mb-1">Inner Padding (mm)</label>
                <input
                  type="number"
                  min={0}
                  max={12}
                  step={0.5}
                  value={activeTemplate.contentPaddingMm}
                  onChange={(e) =>
                    patch('contentPaddingMm', Math.max(0, Math.min(12, Number(e.target.value) || 0)))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-600 mb-1">X Nudge (mm)</label>
                <input
                  type="number"
                  min={-10}
                  max={10}
                  step={0.5}
                  value={activeTemplate.offsetXmm}
                  onChange={(e) =>
                    patch('offsetXmm', Math.max(-10, Math.min(10, Number(e.target.value) || 0)))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-600 mb-1">Y Nudge (mm)</label>
                <input
                  type="number"
                  min={-10}
                  max={10}
                  step={0.5}
                  value={activeTemplate.offsetYmm}
                  onChange={(e) =>
                    patch('offsetYmm', Math.max(-10, Math.min(10, Number(e.target.value) || 0)))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Live Template Preview Column */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-6 xl:sticky xl:top-20">
          <div className="pb-4 border-b border-slate-100">
            <h3 className="text-base font-semibold text-slate-900">Live Label Preview</h3>
            <p className="text-xs font-mono text-slate-500 mt-0.5 tabular-nums">
              {effective.widthMm} × {effective.heightMm} mm ·{' '}
              {config.shape === 'round' ? 'Round Sticker' : 'Rectangular'} · 4B-2054N
            </p>
          </div>

          <div className="mt-4">
            <label
              htmlFor="template-test-customer-name"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Test Customer Name in Preview
            </label>
            <input
              id="template-test-customer-name"
              type="text"
              value={previewCustomerName}
              onChange={(e) => onPreviewCustomerNameChange(e.target.value)}
              placeholder="Enter any customer name to test fit..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="mt-5 py-8 px-4 bg-slate-100/80 border border-slate-200/80 rounded-md flex flex-col items-center justify-center min-h-[250px]">
            <ThermalLabelRenderer
              record={previewRecord}
              totalInBatch={50}
              config={config}
              template={activeTemplate}
              mode="preview"
              maxPreviewWidthPx={320}
              maxPreviewHeightPx={240}
              showGuides={config.showMarginGuides}
            />
          </div>

          <div className="mt-5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleSaveCurrentTemplate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              Save Template
            </button>
            <button
              type="button"
              onClick={onContinueToImport}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
            >
              Upload PDFs &amp; Names
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
