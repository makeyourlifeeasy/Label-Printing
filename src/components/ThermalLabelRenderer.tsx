import React, { useLayoutEffect, useMemo, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import {
  LabelRecord,
  LabelTemplate,
  NameFormattingConfig,
  PrinterConfig,
  TemplateImageColorMode,
} from '../types/label';
import { getEffectivePaperDimensions, getFontOption } from '../data/presets';
import { formatCustomerNameForSticker } from '../utils/nameExtractor';
import { resolveTemplateBorderStyle } from '../utils/stickerBorderRenderer';
import { StickerBorderSvg } from './StickerBorderSvg';

interface ThermalLabelRendererProps {
  record: Pick<
    LabelRecord,
    'customerName' | 'secondaryText' | 'sequenceNumber' | 'sourceFileName' | 'customFooterOverride'
  >;
  totalInBatch: number;
  config: PrinterConfig;
  template: LabelTemplate;
  nameFormatting?: NameFormattingConfig;
  mode: 'preview' | 'print';
  maxPreviewWidthPx?: number;
  maxPreviewHeightPx?: number;
  showGuides?: boolean;
}

function getImageCssFilter(colorMode: TemplateImageColorMode, density: number): string {
  if (colorMode === 'original') return 'none';
  if (colorMode === 'grayscale') return 'grayscale(100%) contrast(1.1)';
  const contrast = density >= 10 ? 1.45 : 1.25;
  return `grayscale(100%) contrast(${contrast})`;
}

function computeAutoFitFontSizePt(
  text: string,
  basePt: number,
  usableWidthMm: number,
  usableHeightMm: number,
  fontFamily: LabelTemplate['fontFamily'],
  hasExtraBlocks: boolean,
  isRound: boolean
): number {
  const len = Math.max(1, text.trim().length);
  const charWidthFactor =
    fontFamily === 'condensed'
      ? 0.44
      : fontFamily === 'mono'
        ? 0.62
        : fontFamily === 'caveat'
          ? 0.45
          : fontFamily === 'pacifico'
            ? 0.52
            : 0.54;
  const maxLines = usableHeightMm >= 15 && len > 13 ? 2 : 1;
  const charsPerLine = Math.ceil(len / maxLines);
  const longestWord = Math.max(...text.trim().split(/\s+/).map((w) => w.length), 1);
  const effectiveChars = Math.max(charsPerLine, longestWord);

  const widthAllowance = isRound ? 0.9 : 0.94;
  const widthLimitPt =
    (usableWidthMm * widthAllowance) / (effectiveChars * 0.3528 * charWidthFactor);
  const heightBudgetMm = hasExtraBlocks ? usableHeightMm * 0.56 : usableHeightMm * 0.88;
  const heightLimitPt = (heightBudgetMm / maxLines) / (0.3528 * 1.15);

  const computed = Math.min(basePt, widthLimitPt, heightLimitPt);
  return Math.max(6.5, Math.round(computed * 10) / 10);
}

const BarcodeSvg: React.FC<{ value: string; heightPx: number; density: number }> = ({
  value,
  heightPx,
  density,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  const sanitized = useMemo(() => {
    const clean = value.replace(/[^\x20-\x7E]/g, '').trim().slice(0, 22);
    return clean || 'LBL-0001';
  }, [value]);

  useLayoutEffect(() => {
    if (!svgRef.current) return;
    try {
      JsBarcode(svgRef.current, sanitized, {
        format: 'CODE128',
        width: 1.5,
        height: Math.max(16, Math.round(heightPx)),
        displayValue: false,
        margin: 0,
        background: 'transparent',
        lineColor: density >= 8 ? '#000000' : '#1e293b',
      });
    } catch {
      // Ignore invalid barcode values
    }
  }, [sanitized, heightPx, density]);

  return (
    <svg
      ref={svgRef}
      className="max-w-full block"
      style={{ height: `${Math.max(14, Math.round(heightPx))}px`, width: 'auto' }}
      aria-label={`Barcode ${sanitized}`}
    />
  );
};

export const ThermalLabelRenderer: React.FC<ThermalLabelRendererProps> = ({
  record,
  totalInBatch,
  config,
  template,
  nameFormatting,
  mode,
  maxPreviewWidthPx = 360,
  maxPreviewHeightPx = 240,
  showGuides = false,
}) => {
  const { widthMm, heightMm } = getEffectivePaperDimensions(config);
  const isRound = config.shape === 'round';
  const CSS_PX_PER_MM = 3.7795275591;
  const fontMeta = getFontOption(template.fontFamily);

  const physicalPxW = widthMm * CSS_PX_PER_MM;
  const physicalPxH = heightMm * CSS_PX_PER_MM;

  const previewScale = useMemo(() => {
    if (mode === 'print') return 1;
    const scaleW = maxPreviewWidthPx / physicalPxW;
    const scaleH = maxPreviewHeightPx / physicalPxH;
    return Math.min(scaleW, scaleH, 1.4);
  }, [mode, maxPreviewWidthPx, maxPreviewHeightPx, physicalPxW, physicalPxH]);

  const borderStyle = resolveTemplateBorderStyle(template);
  const hasDecorativeBorder =
    borderStyle === 'double' ||
    borderStyle === 'thick-thin' ||
    borderStyle === 'scalloped' ||
    borderStyle === 'stars' ||
    borderStyle === 'corner-ornate';
  const borderClearanceMm =
    borderStyle === 'none'
      ? 0
      : hasDecorativeBorder
        ? Math.max(1.8, template.borderThicknessMm * 2.4)
        : Math.max(0.8, template.borderThicknessMm * 1.3);

  // Balanced circular safe padding so top artwork + bottom customer name both fit comfortably
  const roundPadTopMm = isRound ? widthMm * 0.055 : 0;
  const roundPadBottomMm = isRound ? widthMm * 0.08 : 0;
  const roundPadXMm = isRound ? widthMm * 0.095 : 0;

  const padTopMm = template.contentPaddingMm + roundPadTopMm + borderClearanceMm;
  const padBottomMm = template.contentPaddingMm + roundPadBottomMm + borderClearanceMm;
  const padXMm = template.contentPaddingMm + roundPadXMm + borderClearanceMm;

  const printableBoxWidthMm = Math.max(
    10,
    widthMm - config.marginLeftMm - config.marginRightMm
  );
  const printableBoxHeightMm = Math.max(
    10,
    heightMm - config.marginTopMm - config.marginBottomMm
  );

  const innerBoxWidthMm = Math.max(10, printableBoxWidthMm - padXMm * 2);
  const innerBoxHeightMm = Math.max(10, printableBoxHeightMm - padTopMm - padBottomMm);

  const imageCfg = template.image && template.image.dataUrl ? template.image : null;

  // Allow user to size image generously up to 76% of inner height while keeping room for customer name
  const maxTopBottomImgH = innerBoxHeightMm * 0.76;
  let renderedImgW = imageCfg ? imageCfg.widthMm : 0;
  let renderedImgH = imageCfg ? imageCfg.heightMm : 0;
  if (imageCfg && (imageCfg.position === 'top' || imageCfg.position === 'bottom')) {
    const capScale = Math.min(
      1,
      innerBoxWidthMm / Math.max(1, imageCfg.widthMm),
      maxTopBottomImgH / Math.max(1, imageCfg.heightMm)
    );
    renderedImgW = Math.round(imageCfg.widthMm * capScale * 10) / 10;
    renderedImgH = Math.round(imageCfg.heightMm * capScale * 10) / 10;
  } else if (imageCfg && imageCfg.position === 'left') {
    const capScale = Math.min(
      1,
      (innerBoxWidthMm * 0.45) / Math.max(1, imageCfg.widthMm),
      innerBoxHeightMm / Math.max(1, imageCfg.heightMm)
    );
    renderedImgW = Math.round(imageCfg.widthMm * capScale * 10) / 10;
    renderedImgH = Math.round(imageCfg.heightMm * capScale * 10) / 10;
  }

  const imageTakesVertical =
    imageCfg && (imageCfg.position === 'top' || imageCfg.position === 'bottom')
      ? renderedImgH + 0.8
      : 0;
  const imageTakesHorizontal =
    imageCfg && imageCfg.position === 'left' ? renderedImgW + 1.5 : 0;

  const usableWidthMm = Math.max(8, innerBoxWidthMm - imageTakesHorizontal);
  const usableHeightMm = Math.max(6, innerBoxHeightMm - imageTakesVertical);

  const formattedCustomerName = formatCustomerNameForSticker(
    record.customerName || '',
    nameFormatting
  );
  const rawDisplayName = `${template.namePrefix}${formattedCustomerName || 'Unnamed Customer'}${template.nameSuffix}`;
  const displayName = template.uppercaseName ? rawDisplayName.toUpperCase() : rawDisplayName;

  const hasHeaderBlock = template.showHeader && template.headerText.trim().length > 0;
  const hasSecondaryBlock = template.showSecondaryText && Boolean(record.secondaryText?.trim());
  const footerCustom = record.customFooterOverride ?? template.footerText;
  const hasFooterRow =
    (template.showFooter && Boolean(footerCustom?.trim())) ||
    template.showSequenceNumber ||
    template.showDate;
  const canFitBarcode = template.showBarcode && usableHeightMm >= 16;
  const hasExtraBlocks = hasHeaderBlock || hasSecondaryBlock || hasFooterRow || canFitBarcode;

  const resolvedNameFontSizePt = template.autoFitText
    ? computeAutoFitFontSizePt(
        displayName,
        template.nameFontSizePt,
        usableWidthMm,
        usableHeightMm,
        template.fontFamily,
        hasExtraBlocks,
        isRound
      )
    : template.nameFontSizePt;

  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const inkColor = config.density >= 9 ? '#000000' : config.density >= 5 ? '#0f172a' : '#334155';
  const mutedInkColor = config.density >= 9 ? '#111827' : '#475569';
  const densityOpacity = Math.min(1, 0.72 + (config.density / 15) * 0.28);

  const alignItemsMap: Record<LabelTemplate['textAlign'], string> = {
    left: 'flex-start',
    center: 'center',
    right: 'flex-end',
  };

  const justifyContentMap: Record<LabelTemplate['verticalAlign'], string> = {
    top: 'flex-start',
    center: 'center',
    bottom: 'flex-end',
  };

  const totalOffsetXmm = config.offsetXmm + template.offsetXmm;
  const totalOffsetYmm = config.offsetYmm + template.offsetYmm;
  const userScale = Math.max(0.5, Math.min(1.5, config.scalePercent / 100));

  const barcodeValue =
    record.secondaryText?.trim() || `LBL-${String(record.sequenceNumber).padStart(4, '0')}`;
  const barcodeHeightPx = Math.min(32, Math.max(14, usableHeightMm * 0.22 * CSS_PX_PER_MM));

  const renderTemplateImageBlock = (placement: 'top' | 'bottom' | 'left') => {
    if (!imageCfg || imageCfg.position !== placement) return null;
    const justify =
      imageCfg.align === 'left'
        ? 'flex-start'
        : imageCfg.align === 'right'
          ? 'flex-end'
          : 'center';

    return (
      <div
        style={{
          display: 'flex',
          justifyContent: justify,
          alignItems: 'center',
          flexShrink: 0,
          marginBottom: placement === 'top' ? '0.6mm' : 0,
          marginTop: placement === 'bottom' ? '0.6mm' : 0,
          marginRight: placement === 'left' ? '1.5mm' : 0,
          transform: `translate(${imageCfg.offsetXmm}mm, ${imageCfg.offsetYmm}mm)`,
        }}
      >
        <img
          src={imageCfg.dataUrl}
          alt={imageCfg.fileName || 'Template logo'}
          referrerPolicy="no-referrer"
          style={{
            width: `${renderedImgW}mm`,
            height: `${renderedImgH}mm`,
            objectFit: 'contain',
            opacity: imageCfg.opacity,
            filter: getImageCssFilter(imageCfg.colorMode, config.density),
            display: 'block',
          }}
        />
      </div>
    );
  };

  const innerLabelContent = (
    <div
      style={{
        width: `${widthMm}mm`,
        height: `${heightMm}mm`,
        paddingTop: `${config.marginTopMm}mm`,
        paddingRight: `${config.marginRightMm}mm`,
        paddingBottom: `${config.marginBottomMm}mm`,
        paddingLeft: `${config.marginLeftMm}mm`,
        boxSizing: 'border-box',
        backgroundColor: '#ffffff',
        color: inkColor,
        fontFamily: fontMeta.cssFamily,
        position: 'relative',
        overflow: 'hidden',
        borderRadius: isRound ? '9999px' : '0px',
      }}
    >
      {/* Background / Free-positioned uploaded logo */}
      {imageCfg && (imageCfg.position === 'background' || imageCfg.position === 'free') && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
            zIndex: imageCfg.position === 'background' ? 1 : 5,
            transform: `translate(${imageCfg.offsetXmm}mm, ${imageCfg.offsetYmm}mm)`,
          }}
        >
          <img
            src={imageCfg.dataUrl}
            alt={imageCfg.fileName || 'Template image'}
            referrerPolicy="no-referrer"
            style={{
              width: `${imageCfg.widthMm}mm`,
              height: `${imageCfg.heightMm}mm`,
              objectFit: 'contain',
              opacity: imageCfg.opacity,
              filter: getImageCssFilter(imageCfg.colorMode, config.density),
              display: 'block',
            }}
          />
        </div>
      )}

      {/* Optional dashed printable margin guide in preview mode only */}
      {mode === 'preview' && showGuides && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: `${config.marginTopMm}mm`,
            right: `${config.marginRightMm}mm`,
            bottom: `${config.marginBottomMm}mm`,
            left: `${config.marginLeftMm}mm`,
            border: '0.35mm dashed rgba(37, 99, 235, 0.45)',
            borderRadius: isRound ? '9999px' : '0px',
            pointerEvents: 'none',
            zIndex: 10,
          }}
        />
      )}

      {/* Printable area wrapper with vector border, scaling, and offsets */}
      <div
        style={{
          position: 'relative',
          zIndex: 2,
          width: '100%',
          height: '100%',
          boxSizing: 'border-box',
          borderRadius: isRound ? '9999px' : '0px',
          paddingTop: `${padTopMm}mm`,
          paddingRight: `${padXMm}mm`,
          paddingBottom: `${padBottomMm}mm`,
          paddingLeft: `${padXMm}mm`,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          transform: `translate(${totalOffsetXmm}mm, ${totalOffsetYmm}mm) scale(${userScale})`,
          transformOrigin: 'center center',
          opacity: densityOpacity,
        }}
      >
        {/* Crisp Vector Border Overlay */}
        <StickerBorderSvg
          style={borderStyle}
          isRound={isRound}
          widthMm={printableBoxWidthMm}
          heightMm={printableBoxHeightMm}
          thicknessMm={template.borderThicknessMm}
          inkColor={inkColor}
        />
        {/* Top Image */}
        {renderTemplateImageBlock('top')}

        {/* Top Header Row */}
        {hasHeaderBlock && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent:
                template.textAlign === 'center'
                  ? 'center'
                  : template.textAlign === 'right'
                    ? 'flex-end'
                    : 'space-between',
              gap: '2mm',
              borderBottom:
                !isRound &&
                (template.layout === 'shipping-dispatch' || template.layout === 'order-tag')
                  ? `0.3mm solid ${inkColor}`
                  : 'none',
              paddingBottom:
                !isRound &&
                (template.layout === 'shipping-dispatch' || template.layout === 'order-tag')
                  ? '0.8mm'
                  : '0.3mm',
              marginBottom: '0.6mm',
              fontSize: `${template.headerFontSizePt}pt`,
              fontWeight: 700,
              letterSpacing: '0.06em',
              color: mutedInkColor,
              lineHeight: 1.15,
            }}
          >
            <span>{template.headerText}</span>
            {template.layout === 'order-tag' && template.showSequenceNumber && (
              <span style={{ fontFamily: '"JetBrains Mono", monospace' }}>
                #{String(record.sequenceNumber).padStart(3, '0')}/
                {String(totalInBatch).padStart(3, '0')}
              </span>
            )}
          </div>
        )}

        {/* Primary Customer Name & Optional Left Logo */}
        <div
          style={{
            flex: 1,
            minHeight: '5mm',
            display: 'flex',
            flexDirection: imageCfg?.position === 'left' ? 'row' : 'column',
            justifyContent:
              imageCfg?.position === 'left'
                ? 'center'
                : justifyContentMap[template.verticalAlign],
            alignItems:
              imageCfg?.position === 'left' ? 'center' : alignItemsMap[template.textAlign],
            overflow: 'hidden',
          }}
        >
          {renderTemplateImageBlock('left')}

          <div
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: justifyContentMap[template.verticalAlign],
              alignItems: alignItemsMap[template.textAlign],
              textAlign: template.textAlign,
              gap: '0.6mm',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                fontSize: `${resolvedNameFontSizePt}pt`,
                fontWeight: template.fontFamily === 'pacifico' ? 400 : template.nameFontWeight,
                lineHeight: template.lineHeight,
                letterSpacing: `${template.letterSpacingEm}em`,
                color: record.customerName ? inkColor : '#94a3b8',
                wordBreak: 'break-word',
                overflowWrap: 'anywhere',
                maxWidth: '100%',
              }}
            >
              {displayName}
            </div>

            {hasSecondaryBlock && (
              <div
                style={{
                  fontSize: `${Math.max(6, template.headerFontSizePt)}pt`,
                  fontWeight: 500,
                  fontFamily: '"JetBrains Mono", monospace',
                  color: mutedInkColor,
                  lineHeight: 1.15,
                  maxWidth: '100%',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {record.secondaryText}
              </div>
            )}

            {canFitBarcode && (
              <div
                style={{
                  marginTop: '0.8mm',
                  display: 'flex',
                  justifyContent: alignItemsMap[template.textAlign],
                  maxWidth: '100%',
                  overflow: 'hidden',
                }}
              >
                <BarcodeSvg
                  value={barcodeValue}
                  heightPx={barcodeHeightPx}
                  density={config.density}
                />
              </div>
            )}
          </div>
        </div>

        {/* Bottom Image */}
        {renderTemplateImageBlock('bottom')}

        {/* Bottom Footer / Metadata Row */}
        {hasFooterRow && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: isRound ? 'center' : 'space-between',
              gap: '1.5mm',
              borderTop:
                !isRound && template.layout === 'shipping-dispatch'
                  ? `0.25mm solid ${mutedInkColor}`
                  : 'none',
              paddingTop:
                !isRound && template.layout === 'shipping-dispatch' ? '0.7mm' : '0.3mm',
              marginTop: '0.5mm',
              fontSize: `${template.footerFontSizePt}pt`,
              fontFamily: '"JetBrains Mono", monospace',
              color: mutedInkColor,
              lineHeight: 1.1,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
            }}
          >
            {template.showFooter && footerCustom && (
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {footerCustom}
              </span>
            )}
            {(template.showDate ||
              (template.showSequenceNumber && template.layout !== 'order-tag')) && (
              <span style={{ flexShrink: 0 }}>
                {[
                  template.showDate ? todayStr : '',
                  template.showSequenceNumber && template.layout !== 'order-tag'
                    ? `#${String(record.sequenceNumber).padStart(3, '0')}/${String(totalInBatch).padStart(3, '0')}`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );

  if (mode === 'print') {
    return <div className="thermal-print-page">{innerLabelContent}</div>;
  }

  const scaledW = Math.round(physicalPxW * previewScale);
  const scaledH = Math.round(physicalPxH * previewScale);

  return (
    <div
      className={`thermal-sticker-surface relative inline-block bg-white border border-slate-300 shadow-[0_1px_3px_rgba(15,23,42,0.08)] overflow-hidden select-none ${
        isRound ? 'rounded-full' : ''
      }`}
      style={{
        width: `${scaledW}px`,
        height: `${scaledH}px`,
      }}
    >
      <div
        style={{
          width: `${physicalPxW}px`,
          height: `${physicalPxH}px`,
          transform: `scale(${previewScale})`,
          transformOrigin: 'top left',
        }}
      >
        {innerLabelContent}
      </div>
    </div>
  );
};
