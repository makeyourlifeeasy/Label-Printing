import { jsPDF } from 'jspdf';
import JsBarcode from 'jsbarcode';
import {
  LabelRecord,
  LabelTemplate,
  NameFormattingConfig,
  PrinterConfig,
} from '../types/label';
import { getEffectivePaperDimensions, getFontOption } from '../data/presets';
import { formatCustomerNameForSticker } from './nameExtractor';
import {
  drawStickerBorderOnCanvas,
  resolveTemplateBorderStyle,
} from './stickerBorderRenderer';

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function buildFilteredImageCanvas(
  img: HTMLImageElement,
  colorMode: 'bw-high-contrast' | 'grayscale' | 'original'
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || 300;
  canvas.height = img.naturalHeight || 300;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.drawImage(img, 0, 0);
  if (colorMode !== 'original') {
    try {
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 20) continue;
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        // Smooth steep contrast ramp keeps pure black/white without jagged 1-bit stair-stepping
        const val =
          colorMode === 'bw-high-contrast'
            ? lum <= 95
              ? 0
              : lum >= 210
                ? 255
                : Math.round(((lum - 95) / 115) * 255)
            : lum;
        d[i] = val;
        d[i + 1] = val;
        d[i + 2] = val;
      }
      ctx.putImageData(imgData, 0, 0);
    } catch {
      // Fallback safely if canvas read fails
    }
  }
  return canvas;
}

function renderBarcodeCanvas(value: string, density: number): HTMLCanvasElement | null {
  try {
    const canvas = document.createElement('canvas');
    const clean = value.replace(/[^\x20-\x7E]/g, '').trim().slice(0, 22) || 'LBL-0001';
    JsBarcode(canvas, clean, {
      format: 'CODE128',
      width: 2,
      height: 56,
      displayValue: false,
      margin: 0,
      background: '#ffffff',
      lineColor: density >= 8 ? '#000000' : '#1e293b',
    });
    return canvas;
  } catch {
    return null;
  }
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidthPx: number
): string[] {
  const words = text.trim().split(/\s+/);
  if (words.length <= 1) return [text.trim()];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidthPx) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

/**
 * Renders a single thermal label at crisp 300 DPI onto an HTML5 canvas using
 * the exact loaded Google Font (Baloo 2, Fredoka, Caveat, Pacifico, etc.),
 * exact uploaded artwork, round sticker geometry, and barcodes.
 */
function renderLabelToHighDpiCanvas(
  rec: LabelRecord,
  totalInBatch: number,
  config: PrinterConfig,
  template: LabelTemplate,
  filteredImgCanvas: HTMLCanvasElement | null,
  nameFormatting?: NameFormattingConfig
): HTMLCanvasElement {
  const { widthMm, heightMm } = getEffectivePaperDimensions(config);
  const PX_PER_MM = 15.748; // 400 DPI for ultra-crisp artwork and typography
  const PT_TO_PX = (1 / 72) * 400; // 5.5556 px per pt at 400 DPI

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(160, Math.round(widthMm * PX_PER_MM));
  canvas.height = Math.max(160, Math.round(heightMm * PX_PER_MM));
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const isRound = config.shape === 'round';
  const fontMeta = getFontOption(template.fontFamily);
  const inkColor = config.density >= 9 ? '#000000' : config.density >= 5 ? '#0f172a' : '#334155';
  const todayStr = new Date().toISOString().slice(0, 10);

  // Pure white thermal background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  if (isRound) {
    ctx.beginPath();
    ctx.arc(canvas.width / 2, canvas.height / 2, canvas.width / 2, 0, Math.PI * 2);
    ctx.clip();
  }

  // Apply global offset and scaling
  const totalOffsetXPx = (config.offsetXmm + template.offsetXmm) * PX_PER_MM;
  const totalOffsetYPx = (config.offsetYmm + template.offsetYmm) * PX_PER_MM;
  const userScale = Math.max(0.5, Math.min(1.5, config.scalePercent / 100));

  ctx.translate(canvas.width / 2 + totalOffsetXPx, canvas.height / 2 + totalOffsetYPx);
  ctx.scale(userScale, userScale);
  ctx.translate(-canvas.width / 2, -canvas.height / 2);

  // Background or free-positioned image
  if (
    filteredImgCanvas &&
    template.image &&
    (template.image.position === 'background' || template.image.position === 'free')
  ) {
    const imgW = template.image.widthMm * PX_PER_MM;
    const imgH = template.image.heightMm * PX_PER_MM;
    const ix = (canvas.width - imgW) / 2 + template.image.offsetXmm * PX_PER_MM;
    const iy = (canvas.height - imgH) / 2 + template.image.offsetYmm * PX_PER_MM;
    ctx.save();
    ctx.globalAlpha = template.image.opacity;
    ctx.drawImage(filteredImgCanvas, ix, iy, imgW, imgH);
    ctx.restore();
  }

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

  // Crisp vector sticker border matching ThermalLabelRenderer exactly
  if (borderStyle !== 'none') {
    const mx = config.marginLeftMm * PX_PER_MM;
    const my = config.marginTopMm * PX_PER_MM;
    const mw = canvas.width - (config.marginLeftMm + config.marginRightMm) * PX_PER_MM;
    const mh = canvas.height - (config.marginTopMm + config.marginBottomMm) * PX_PER_MM;
    drawStickerBorderOnCanvas(ctx, {
      style: borderStyle,
      isRound,
      inkColor,
      thicknessPx: Math.max(1.5, template.borderThicknessMm * PX_PER_MM),
      x: mx,
      y: my,
      w: Math.max(20, mw),
      h: Math.max(20, mh),
      pxPerMm: PX_PER_MM,
    });
  }

  // Safe inner box matching ThermalLabelRenderer exactly
  const roundPadTopMm = isRound ? widthMm * 0.055 : 0;
  const roundPadBottomMm = isRound ? widthMm * 0.08 : 0;
  const roundPadXMm = isRound ? widthMm * 0.095 : 0;

  const leftPx =
    (config.marginLeftMm + template.contentPaddingMm + roundPadXMm + borderClearanceMm) *
    PX_PER_MM;
  const rightPx =
    canvas.width -
    (config.marginRightMm + template.contentPaddingMm + roundPadXMm + borderClearanceMm) *
      PX_PER_MM;
  const topPx =
    (config.marginTopMm + template.contentPaddingMm + roundPadTopMm + borderClearanceMm) *
    PX_PER_MM;
  const bottomPx =
    canvas.height -
    (config.marginBottomMm + template.contentPaddingMm + roundPadBottomMm + borderClearanceMm) *
      PX_PER_MM;

  const boxW = Math.max(40, rightPx - leftPx);
  const boxH = Math.max(40, bottomPx - topPx);
  const centerX = (leftPx + rightPx) / 2;

  const alignX =
    template.textAlign === 'left'
      ? leftPx
      : template.textAlign === 'right'
        ? rightPx
        : centerX;

  let cursorY = topPx;
  let bottomLimitY = bottomPx;

  // Footer reservation
  const footerCustom = rec.customFooterOverride ?? template.footerText;
  const footerParts: string[] = [];
  if (template.showFooter && footerCustom?.trim()) footerParts.push(footerCustom.trim());
  if (template.showDate) footerParts.push(todayStr);
  if (template.showSequenceNumber) {
    footerParts.push(
      `#${String(rec.sequenceNumber).padStart(3, '0')}/${String(totalInBatch).padStart(3, '0')}`
    );
  }
  if (footerParts.length > 0) {
    const fSizePx = template.footerFontSizePt * PT_TO_PX;
    ctx.fillStyle = inkColor;
    ctx.font = `500 ${fSizePx}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(footerParts.join(' · '), centerX, bottomLimitY, boxW);
    bottomLimitY -= fSizePx * 1.35;
  }

  // Top image (capped at 76% of inner height to match live preview)
  if (filteredImgCanvas && template.image && template.image.position === 'top') {
    const reqW = template.image.widthMm * PX_PER_MM;
    const reqH = template.image.heightMm * PX_PER_MM;
    const capScale = Math.min(1, boxW / Math.max(1, reqW), (boxH * 0.76) / Math.max(1, reqH));
    const drawW = reqW * capScale;
    const drawH = reqH * capScale;
    const drawX =
      template.image.align === 'left'
        ? leftPx
        : template.image.align === 'right'
          ? rightPx - drawW
          : centerX - drawW / 2;

    ctx.save();
    ctx.globalAlpha = template.image.opacity;
    ctx.drawImage(
      filteredImgCanvas,
      drawX + template.image.offsetXmm * PX_PER_MM,
      cursorY + template.image.offsetYmm * PX_PER_MM,
      drawW,
      drawH
    );
    ctx.restore();
    cursorY += drawH + 0.8 * PX_PER_MM;
  }

  // Bottom image
  if (filteredImgCanvas && template.image && template.image.position === 'bottom') {
    const reqW = template.image.widthMm * PX_PER_MM;
    const reqH = template.image.heightMm * PX_PER_MM;
    const capScale = Math.min(1, boxW / Math.max(1, reqW), (boxH * 0.45) / Math.max(1, reqH));
    const drawW = reqW * capScale;
    const drawH = reqH * capScale;
    const drawX =
      template.image.align === 'left'
        ? leftPx
        : template.image.align === 'right'
          ? rightPx - drawW
          : centerX - drawW / 2;
    const drawY = bottomLimitY - drawH;

    ctx.save();
    ctx.globalAlpha = template.image.opacity;
    ctx.drawImage(
      filteredImgCanvas,
      drawX + template.image.offsetXmm * PX_PER_MM,
      drawY + template.image.offsetYmm * PX_PER_MM,
      drawW,
      drawH
    );
    ctx.restore();
    bottomLimitY -= drawH + 0.8 * PX_PER_MM;
  }

  // Header text
  if (template.showHeader && template.headerText.trim()) {
    const hPx = template.headerFontSizePt * PT_TO_PX;
    ctx.fillStyle = inkColor;
    ctx.font = `700 ${hPx}px ${fontMeta.canvasFamily}`;
    ctx.textAlign = template.textAlign;
    ctx.textBaseline = 'top';
    ctx.fillText(template.headerText.trim(), alignX, cursorY, boxW);
    cursorY += hPx * 1.4;
  }

  // Barcode reservation
  const remainingH = Math.max(20, bottomLimitY - cursorY);
  const canFitBarcode = template.showBarcode && remainingH >= 16 * PX_PER_MM;
  const barcodeH = canFitBarcode ? Math.min(9.5 * PX_PER_MM, remainingH * 0.34) : 0;
  const textAreaBottom = bottomLimitY - (canFitBarcode ? barcodeH + 1.5 * PX_PER_MM : 0);
  const textAreaH = Math.max(20, textAreaBottom - cursorY);

  // Customer Name using the EXACT chosen Google Font!
  const formattedName = formatCustomerNameForSticker(rec.customerName || '', nameFormatting);
  const rawName = `${template.namePrefix}${formattedName || 'Unnamed'}${template.nameSuffix}`;
  const displayName = template.uppercaseName ? rawName.toUpperCase() : rawName;
  const weight = template.fontFamily === 'pacifico' ? 400 : template.nameFontWeight;

  let fontPt = template.nameFontSizePt;
  let lines: string[] = [displayName];

  const fitWidthPx = boxW * (isRound ? 0.9 : 0.94);

  if (template.autoFitText) {
    while (fontPt > 6.5) {
      const fPx = fontPt * PT_TO_PX;
      ctx.font = `${weight} ${fPx}px ${fontMeta.canvasFamily}`;
      lines = wrapCanvasText(ctx, displayName, fitWidthPx);
      const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width));
      const totalH = lines.length * fPx * template.lineHeight;
      if (maxLineW <= fitWidthPx && totalH <= textAreaH * 0.92 && lines.length <= 2) {
        break;
      }
      fontPt -= 0.6;
    }
  } else {
    ctx.font = `${weight} ${fontPt * PT_TO_PX}px ${fontMeta.canvasFamily}`;
    lines = wrapCanvasText(ctx, displayName, fitWidthPx);
  }

  const finalFontPx = fontPt * PT_TO_PX;
  const lineStepPx = finalFontPx * template.lineHeight;
  const secondaryPx =
    template.showSecondaryText && rec.secondaryText.trim()
      ? Math.max(6, template.headerFontSizePt) * PT_TO_PX
      : 0;
  const blockH = lines.length * lineStepPx + (secondaryPx ? secondaryPx * 1.4 : 0);

  let startY = cursorY;
  if (template.verticalAlign === 'center') {
    startY = cursorY + Math.max(0, (textAreaH - blockH) / 2);
  } else if (template.verticalAlign === 'bottom') {
    startY = cursorY + Math.max(0, textAreaH - blockH);
  }

  ctx.fillStyle = inkColor;
  ctx.font = `${weight} ${finalFontPx}px ${fontMeta.canvasFamily}`;
  ctx.textAlign = template.textAlign;
  ctx.textBaseline = 'top';

  lines.forEach((line, idx) => {
    ctx.fillText(line, alignX, startY + idx * lineStepPx, boxW);
  });

  if (secondaryPx && rec.secondaryText.trim()) {
    ctx.font = `500 ${secondaryPx}px "JetBrains Mono", monospace`;
    ctx.fillText(
      rec.secondaryText.trim(),
      alignX,
      startY + lines.length * lineStepPx + 0.5 * PX_PER_MM,
      boxW
    );
  }

  if (canFitBarcode) {
    const barcodeVal =
      rec.secondaryText?.trim() || `LBL-${String(rec.sequenceNumber).padStart(4, '0')}`;
    const barCanvas = renderBarcodeCanvas(barcodeVal, config.density);
    if (barCanvas) {
      const barW = Math.min(boxW * 0.85, barcodeH * 4.2);
      const barX =
        template.textAlign === 'left'
          ? leftPx
          : template.textAlign === 'right'
            ? rightPx - barW
            : centerX - barW / 2;
      ctx.drawImage(barCanvas, barX, bottomLimitY - barcodeH, barW, barcodeH);
    }
  }

  ctx.restore();
  return canvas;
}

/**
 * Generates an exact physical millimeter multi-page PDF (1 page per thermal label)
 * at 300 DPI so Google Fonts (Baloo 2, Fredoka, Caveat, Pacifico, etc.), uploaded logos,
 * and round sticker layouts print identically on the 4B-2054N thermal printer.
 */
export async function generateExactThermalPdf(
  records: LabelRecord[],
  totalInBatch: number,
  config: PrinterConfig,
  template: LabelTemplate,
  options?: { autoPrint?: boolean; nameFormatting?: NameFormattingConfig }
): Promise<jsPDF> {
  // Ensure selected Google Fonts are loaded before drawing onto canvas
  try {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
  } catch {
    // Proceed even if font API unavailable
  }

  const { widthMm, heightMm } = getEffectivePaperDimensions(config);
  const orientation = widthMm >= heightMm ? 'landscape' : 'portrait';
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: [widthMm, heightMm],
    compress: true,
  });

  let filteredImgCanvas: HTMLCanvasElement | null = null;
  if (template.image?.dataUrl) {
    const imgEl = await loadImageElement(template.image.dataUrl);
    if (imgEl) {
      filteredImgCanvas = buildFilteredImageCanvas(imgEl, template.image.colorMode);
    }
  }

  records.forEach((rec, pageIdx) => {
    if (pageIdx > 0) {
      doc.addPage([widthMm, heightMm], orientation);
    }
    const labelCanvas = renderLabelToHighDpiCanvas(
      rec,
      totalInBatch,
      config,
      template,
      filteredImgCanvas,
      options?.nameFormatting
    );
    const pngDataUrl = labelCanvas.toDataURL('image/png');
    doc.addImage(pngDataUrl, 'PNG', 0, 0, widthMm, heightMm, undefined, 'FAST');
  });

  if (options?.autoPrint) {
    doc.autoPrint();
  }

  return doc;
}

export function buildThermalPdfFilename(count: number, config: PrinterConfig): string {
  const { widthMm, heightMm } = getEffectivePaperDimensions(config);
  const shapeTag = config.shape === 'round' ? 'round' : 'rect';
  const stamp = new Date().toISOString().slice(0, 10);
  return `4B-2054N-${widthMm}x${heightMm}mm-${shapeTag}-${count}labels-${stamp}.pdf`;
}

export async function generateThermalPdfBlobUrl(
  records: LabelRecord[],
  totalInBatch: number,
  config: PrinterConfig,
  template: LabelTemplate,
  nameFormatting?: NameFormattingConfig
): Promise<{ blobUrl: string; filename: string }> {
  const doc = await generateExactThermalPdf(records, totalInBatch, config, template, {
    autoPrint: true,
    nameFormatting,
  });
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  const filename = buildThermalPdfFilename(records.length, config);
  return { blobUrl, filename };
}

export async function downloadExactThermalPdf(
  records: LabelRecord[],
  totalInBatch: number,
  config: PrinterConfig,
  template: LabelTemplate,
  nameFormatting?: NameFormattingConfig
): Promise<void> {
  const doc = await generateExactThermalPdf(records, totalInBatch, config, template, {
    autoPrint: true,
    nameFormatting,
  });
  doc.save(buildThermalPdfFilename(records.length, config));
}
