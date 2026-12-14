import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Circle,
  Download,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import { LabelShape, LabelTemplate, PaperPresetId, PrinterConfig } from '../types/label';
import {
  DEFAULT_PRINTER_CONFIG,
  getEffectivePaperDimensions,
  PAPER_PRESETS,
} from '../data/presets';
import { ThermalLabelRenderer } from './ThermalLabelRenderer';

interface PrinterConfigPanelProps {
  config: PrinterConfig;
  onChange: (next: PrinterConfig) => void;
  activeTemplate: LabelTemplate;
  onTestPrint: () => void;
  onDownloadTestPdf: () => void;
  onContinueToTemplates: () => void;
}

export const PrinterConfigPanel: React.FC<PrinterConfigPanelProps> = ({
  config,
  onChange,
  activeTemplate,
  onTestPrint,
  onDownloadTestPdf,
  onContinueToTemplates,
}) => {
  // Local string drafts so users can freely backspace and type "50" without cursor snapping
  const [widthDraft, setWidthDraft] = useState(String(config.widthMm));
  const [heightDraft, setHeightDraft] = useState(String(config.heightMm));

  useEffect(() => {
    setWidthDraft(String(config.widthMm));
  }, [config.widthMm]);

  useEffect(() => {
    setHeightDraft(String(config.heightMm));
  }, [config.heightMm]);

  const effective = getEffectivePaperDimensions(config);
  const printableW = Math.max(0, effective.widthMm - config.marginLeftMm - config.marginRightMm);
  const printableH = Math.max(0, effective.heightMm - config.marginTopMm - config.marginBottomMm);

  const handleSelectPreset = (presetId: PaperPresetId) => {
    const preset = PAPER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    if (presetId === 'custom') {
      onChange({ ...config, presetId: 'custom' });
      return;
    }
    const orientation = preset.widthMm >= preset.heightMm ? 'landscape' : 'portrait';
    onChange({
      ...config,
      presetId: preset.id,
      shape: preset.shape,
      widthMm: preset.widthMm,
      heightMm: preset.heightMm,
      orientation,
    });
  };

  const handleShapeChange = (shape: LabelShape) => {
    if (shape === 'round') {
      const diam = Math.max(15, Math.min(108, config.widthMm || 50));
      onChange({
        ...config,
        shape: 'round',
        presetId: diam === 50 ? '50x50-round' : diam === 40 ? '40x40-round' : diam === 60 ? '60x60-round' : 'custom',
        widthMm: diam,
        heightMm: diam,
      });
    } else {
      onChange({
        ...config,
        shape: 'rectangle',
        presetId: config.widthMm === 50 && config.heightMm === 50 ? '50x50' : 'custom',
      });
    }
  };

  const commitWidthDraft = (raw: string) => {
    setWidthDraft(raw);
    const parsed = parseFloat(raw);
    if (Number.isNaN(parsed)) return;
    if (parsed >= 15 && parsed <= 108) {
      if (config.shape === 'round') {
        onChange({
          ...config,
          presetId: 'custom',
          widthMm: parsed,
          heightMm: parsed,
        });
      } else {
        onChange({
          ...config,
          presetId: parsed === 50 && config.heightMm === 50 ? '50x50' : 'custom',
          widthMm: parsed,
        });
      }
    }
  };

  const finalizeWidthDraft = () => {
    const parsed = parseFloat(widthDraft);
    const clamped = Number.isNaN(parsed) ? 50 : Math.max(15, Math.min(108, parsed));
    setWidthDraft(String(clamped));
    if (config.shape === 'round') {
      onChange({ ...config, presetId: 'custom', widthMm: clamped, heightMm: clamped });
    } else {
      onChange({
        ...config,
        presetId: clamped === 50 && config.heightMm === 50 ? '50x50' : 'custom',
        widthMm: clamped,
      });
    }
  };

  const commitHeightDraft = (raw: string) => {
    setHeightDraft(raw);
    const parsed = parseFloat(raw);
    if (Number.isNaN(parsed)) return;
    if (parsed >= 10 && parsed <= 300) {
      onChange({
        ...config,
        presetId: config.widthMm === 50 && parsed === 50 ? '50x50' : 'custom',
        heightMm: parsed,
      });
    }
  };

  const finalizeHeightDraft = () => {
    const parsed = parseFloat(heightDraft);
    const clamped = Number.isNaN(parsed) ? 50 : Math.max(10, Math.min(300, parsed));
    setHeightDraft(String(clamped));
    onChange({
      ...config,
      presetId: config.widthMm === 50 && clamped === 50 ? '50x50' : 'custom',
      heightMm: clamped,
    });
  };

  const updateNumberField = (
    key: keyof PrinterConfig,
    value: string,
    min: number,
    max: number
  ) => {
    if (value === '' || value === '-') return;
    const parsed = parseFloat(value);
    if (Number.isNaN(parsed)) return;
    const clamped = Math.max(min, Math.min(max, parsed));
    onChange({ ...config, [key]: clamped });
  };

  const sampleRecord = {
    customerName: 'Bharti',
    secondaryText: 'ORD-88401',
    sequenceNumber: 1,
    sourceFileName: 'INV-2026-001.pdf',
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
      {/* Left Column: Paper Size, Shape & Printer Parameters */}
      <div className="xl:col-span-7 space-y-8">
        <section className="bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-100">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                4B-2054N Thermal Printer Profile
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                Direct thermal stock configuration — 203 DPI (8 dots/mm) · Supports square, rectangular &amp; round sticker rolls up to 108 mm wide
              </p>
            </div>
            <button
              type="button"
              onClick={() => onChange(DEFAULT_PRINTER_CONFIG)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Defaults
            </button>
          </div>

          {/* Label Paper Shape Selector (Rectangle/Square vs Round Sticker) */}
          <div className="mt-5">
            <span className="block text-sm font-medium text-slate-800 mb-2.5">
              Sticker / Label Paper Shape
            </span>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleShapeChange('rectangle')}
                className={`flex items-center gap-3 p-3.5 rounded-md border text-left transition-colors ${
                  config.shape === 'rectangle'
                    ? 'border-blue-600 bg-blue-50/40'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <Square className="w-5 h-5 text-slate-700 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    Rectangle / Square
                  </div>
                  <div className="text-xs text-slate-500">
                    e.g. 50×50 mm, 100×50 mm, 100×150 mm
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleShapeChange('round')}
                className={`flex items-center gap-3 p-3.5 rounded-md border text-left transition-colors ${
                  config.shape === 'round'
                    ? 'border-blue-600 bg-blue-50/40'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <Circle className="w-5 h-5 text-slate-700 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    Round / Circle Sticker
                  </div>
                  <div className="text-xs text-slate-500">
                    e.g. 40 mm, 50 mm, 60 mm diameter rolls
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Exact Custom Dimensions (Freely editable — fixes typing 50 × 50 mm) */}
          <div className="mt-6 pt-5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="paper-width-mm"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                {config.shape === 'round' ? 'Sticker Diameter (mm)' : 'Paper Width (mm)'}
              </label>
              <input
                id="paper-width-mm"
                type="text"
                inputMode="decimal"
                value={widthDraft}
                onChange={(e) => commitWidthDraft(e.target.value)}
                onBlur={finalizeWidthDraft}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') finalizeWidthDraft();
                }}
                placeholder="50"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-blue-600 bg-white"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                4B-2054N range: 15–108 mm
              </p>
            </div>

            <div>
              <label
                htmlFor="paper-height-mm"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Paper Height (mm)
              </label>
              <input
                id="paper-height-mm"
                type="text"
                inputMode="decimal"
                disabled={config.shape === 'round'}
                value={config.shape === 'round' ? widthDraft : heightDraft}
                onChange={(e) => commitHeightDraft(e.target.value)}
                onBlur={finalizeHeightDraft}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') finalizeHeightDraft();
                }}
                placeholder="50"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:border-blue-600 bg-white"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                {config.shape === 'round'
                  ? 'Matches circle diameter automatically'
                  : 'Range: 10–300 mm'}
              </p>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Orientation
              </span>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
                <button
                  type="button"
                  disabled={config.shape === 'round' || config.widthMm === config.heightMm}
                  onClick={() => onChange({ ...config, orientation: 'landscape' })}
                  className={`py-1.5 text-xs font-medium rounded transition-colors disabled:opacity-50 ${
                    config.orientation === 'landscape'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Landscape
                </button>
                <button
                  type="button"
                  disabled={config.shape === 'round' || config.widthMm === config.heightMm}
                  onClick={() => onChange({ ...config, orientation: 'portrait' })}
                  className={`py-1.5 text-xs font-medium rounded transition-colors disabled:opacity-50 ${
                    config.orientation === 'portrait'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Portrait
                </button>
              </div>
              {(config.shape === 'round' || config.widthMm === config.heightMm) && (
                <p className="text-[11px] text-slate-400 mt-1">Equal W × H (1:1)</p>
              )}
            </div>
          </div>

          {/* Predefined Paper Sizes */}
          <div className="mt-6 pt-5 border-t border-slate-100">
            <label className="block text-sm font-medium text-slate-800 mb-3">
              Common 4B-2054N Thermal Stock Presets
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {PAPER_PRESETS.map((preset) => {
                const isSelected = config.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
                    className={`text-left p-3 rounded-md border transition-colors ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/40'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {preset.name}
                      </span>
                      {isSelected && (
                        <span className="text-[11px] font-medium text-blue-700">Selected</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Margins, Density, Scaling & Calibration */}
        <section className="bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex items-center gap-2 pb-4 border-b border-slate-100">
            <SlidersHorizontal className="w-4 h-4 text-slate-500" />
            <h3 className="text-base font-semibold text-slate-900">
              Margins, Darkness &amp; Calibration
            </h3>
          </div>

          <div className="mt-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-700">
                Label Margins (mm)
              </span>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...config,
                    marginTopMm: 0,
                    marginRightMm: 0,
                    marginBottomMm: 0,
                    marginLeftMm: 0,
                  })
                }
                className="text-xs text-blue-700 hover:underline"
              >
                Zero all margins
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {(
                [
                  ['marginTopMm', 'Top'],
                  ['marginRightMm', 'Right'],
                  ['marginBottomMm', 'Bottom'],
                  ['marginLeftMm', 'Left'],
                ] as const
              ).map(([field, label]) => (
                <div key={field}>
                  <label className="block text-[11px] text-slate-500 mb-1">{label}</label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    step={0.5}
                    value={config[field]}
                    onChange={(e) => updateNumberField(field, e.target.value, 0, 20)}
                    className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="density-range" className="text-xs font-medium text-slate-700">
                  Thermal Print Density (Darkness)
                </label>
                <span className="text-xs font-mono font-semibold text-slate-900 tabular-nums">
                  {config.density} / 15
                </span>
              </div>
              <input
                id="density-range"
                type="range"
                min={1}
                max={15}
                step={1}
                value={config.density}
                onChange={(e) =>
                  onChange({ ...config, density: parseInt(e.target.value, 10) })
                }
                className="w-full accent-blue-700"
              />
              <div className="flex justify-between text-[11px] text-slate-400 mt-1">
                <span>Light (1)</span>
                <span>4B-2054N Optimal (8–12)</span>
                <span>Max (15)</span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="scale-range" className="text-xs font-medium text-slate-700">
                  Content Scaling
                </label>
                <span className="text-xs font-mono font-semibold text-slate-900 tabular-nums">
                  {config.scalePercent}%
                </span>
              </div>
              <input
                id="scale-range"
                type="range"
                min={70}
                max={130}
                step={1}
                value={config.scalePercent}
                onChange={(e) =>
                  onChange({ ...config, scalePercent: parseInt(e.target.value, 10) })
                }
                className="w-full accent-blue-700"
              />
              <div className="flex justify-between text-[11px] text-slate-400 mt-1">
                <span>70%</span>
                <span>100% Exact</span>
                <span>130%</span>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Horizontal Offset (mm)
              </label>
              <input
                type="number"
                min={-10}
                max={10}
                step={0.5}
                value={config.offsetXmm}
                onChange={(e) => updateNumberField('offsetXmm', e.target.value, -10, 10)}
                className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Vertical Offset (mm)
              </label>
              <input
                type="number"
                min={-10}
                max={10}
                step={0.5}
                value={config.offsetYmm}
                onChange={(e) => updateNumberField('offsetYmm', e.target.value, -10, 10)}
                className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Label Gap (TSPL mm)
              </label>
              <input
                type="number"
                min={0}
                max={10}
                step={0.5}
                value={config.gapMm}
                onChange={(e) => updateNumberField('gapMm', e.target.value, 0, 10)}
                className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>
        </section>
      </div>

      {/* Right Column: Live Physical Stock Preview */}
      <div className="xl:col-span-5 space-y-6 xl:sticky xl:top-20">
        <section className="bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Physical Media Preview
              </h3>
              <p className="text-xs font-mono text-slate-500 mt-0.5 tabular-nums">
                {effective.widthMm} × {effective.heightMm} mm ·{' '}
                {config.shape === 'round' ? 'Round Sticker' : 'Rectangular'} · Printable{' '}
                {printableW.toFixed(1)} × {printableH.toFixed(1)} mm
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={config.showMarginGuides}
                onChange={(e) => onChange({ ...config, showMarginGuides: e.target.checked })}
                className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              Margin Guides
            </label>
          </div>

          <div className="mt-5 py-8 px-4 bg-slate-100/80 border border-slate-200/80 rounded-md flex flex-col items-center justify-center min-h-[260px]">
            <div className="text-[11px] font-mono text-slate-500 mb-2 tabular-nums">
              {config.shape === 'round'
                ? `⌀ ${effective.widthMm} mm (${Math.round(effective.widthMm * 8)} dots)`
                : `← ${effective.widthMm} mm (${Math.round(effective.widthMm * 8)} dots) →`}
            </div>
            <ThermalLabelRenderer
              record={sampleRecord}
              totalInBatch={50}
              config={config}
              template={activeTemplate}
              mode="preview"
              maxPreviewWidthPx={320}
              maxPreviewHeightPx={240}
              showGuides={config.showMarginGuides}
            />
            <div className="text-[11px] font-mono text-slate-500 mt-2.5 tabular-nums">
              {effective.widthMm} × {effective.heightMm} mm · Density {config.density}/15
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onTestPrint}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5 text-slate-600" />
                Test Print
              </button>
              <button
                type="button"
                onClick={onDownloadTestPdf}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-slate-600" />
                Test PDF
              </button>
            </div>
            <button
              type="button"
              onClick={onContinueToTemplates}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
            >
              Templates
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5">
          <h4 className="text-sm font-semibold text-slate-900">
            4B-2054N Thermal Print Setup
          </h4>
          <ul className="mt-3 space-y-2 text-xs text-slate-600 leading-relaxed">
            <li className="flex items-start gap-2">
              <span className="font-mono text-slate-400">01.</span>
              <span>
                Match printer stock size to <strong className="font-mono text-slate-900">{effective.widthMm} × {effective.heightMm} mm</strong> ({config.shape === 'round' ? 'Round Gap Sensor' : 'Label Gap Sensor'}).
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-mono text-slate-400">02.</span>
              <span>
                In print dialog set <strong className="text-slate-900 font-medium">Margins: None</strong> and <strong className="text-slate-900 font-medium">Scale: 100%</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-mono text-slate-400">03.</span>
              <span>
                If your browser blocks direct printing inside a preview frame, click <strong className="text-slate-900 font-medium">Download Print-Ready PDF</strong> for an exact {effective.widthMm}×{effective.heightMm} mm multi-page file ready to print straight to 4B-2054N.
              </span>
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
};
