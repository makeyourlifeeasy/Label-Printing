import {
  LabelRecord,
  LabelTemplate,
  NameFormattingConfig,
  PrinterConfig,
} from '../types/label';
import { getEffectivePaperDimensions } from '../data/presets';
import { formatCustomerNameForSticker } from './nameExtractor';
import { resolveTemplateBorderStyle } from './stickerBorderRenderer';

const PRINT_STYLE_ELEMENT_ID = 'thermal-batch-4b2054n-page-style';

/**
 * Injects exact physical @page millimeter dimensions into document head so the
 * browser print engine outputs 1 label per physical thermal stock page with zero
 * browser margins, zero clipping, and zero trailing blank labels.
 */
export function syncThermalPrintPageStyle(config: PrinterConfig): void {
  const { widthMm, heightMm } = getEffectivePaperDimensions(config);

  let styleEl = document.getElementById(PRINT_STYLE_ELEMENT_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = PRINT_STYLE_ELEMENT_ID;
    document.head.appendChild(styleEl);
  }

  styleEl.textContent = `
    @media print {
      @page {
        size: ${widthMm}mm ${heightMm}mm;
        margin: 0mm !important;
      }
      html, body {
        width: ${widthMm}mm !important;
        margin: 0mm !important;
        padding: 0mm !important;
        background: #ffffff !important;
      }
      .thermal-print-page {
        width: ${widthMm}mm !important;
        height: ${heightMm}mm !important;
      }
    }
  `;
}

function escapeTsplString(text: string): string {
  return text.replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ').trim();
}

/**
 * Generates native TSPL2 commands compatible with the 4B-2054N (203 DPI = 8 dots/mm)
 * thermal barcode & label printer, supporting both rectangular and round sticker rolls.
 */
export function generate4B2054NTsplCommands(
  records: LabelRecord[],
  config: PrinterConfig,
  template: LabelTemplate,
  nameFormatting?: NameFormattingConfig
): string {
  const { widthMm, heightMm } = getEffectivePaperDimensions(config);
  const dotsPerMm = 8; // 203 DPI = 8 dots/mm
  const widthDots = Math.round(widthMm * dotsPerMm);
  const heightDots = Math.round(heightMm * dotsPerMm);
  const isRound = config.shape === 'round';
  const roundInsetDots = isRound ? Math.round(widthDots * 0.12) : 0;

  const offsetXDots =
    Math.round((config.marginLeftMm + config.offsetXmm + template.offsetXmm) * dotsPerMm) +
    roundInsetDots;
  const offsetYDots =
    Math.round((config.marginTopMm + config.offsetYmm + template.offsetYmm) * dotsPerMm) +
    roundInsetDots;
  const usableWidthDots = Math.max(
    64,
    widthDots -
      Math.round((config.marginLeftMm + config.marginRightMm) * dotsPerMm) -
      roundInsetDots * 2
  );
  const density = Math.max(1, Math.min(15, Math.round(config.density)));
  const gapMm = Math.max(0, Math.min(10, config.gapMm));
  const todayStr = new Date().toISOString().slice(0, 10);

  const lines: string[] = [
    `SIZE ${widthMm} mm, ${heightMm} mm`,
    `GAP ${gapMm} mm, 0 mm`,
    `DENSITY ${density}`,
    `SPEED 4`,
    `DIRECTION 1,0`,
    `REFERENCE 0,0`,
    `CODEPAGE UTF-8`,
  ];

  const totalCount = records.length;

  records.forEach((rec, idx) => {
    lines.push('CLS');

    const activeBorder = resolveTemplateBorderStyle(template);
    if (activeBorder !== 'none') {
      const mL = Math.round(config.marginLeftMm * dotsPerMm);
      const mT = Math.round(config.marginTopMm * dotsPerMm);
      const strokeDots = Math.max(2, Math.round(template.borderThicknessMm * dotsPerMm));
      const isDoubleBorder =
        activeBorder === 'double' ||
        activeBorder === 'thick-thin' ||
        activeBorder === 'corner-ornate';

      if (isRound) {
        const diam = Math.max(32, widthDots - mL * 2);
        lines.push(`CIRCLE ${mL},${mT},${diam},${strokeDots}`);
        if (isDoubleBorder && diam > 48) {
          const inset = strokeDots + 8;
          lines.push(
            `CIRCLE ${mL + inset},${mT + inset},${diam - inset * 2},${Math.max(2, Math.round(strokeDots * 0.6))}`
          );
        }
      } else {
        const mR = widthDots - Math.round(config.marginRightMm * dotsPerMm);
        const mB = heightDots - Math.round(config.marginBottomMm * dotsPerMm);
        lines.push(`BOX ${mL},${mT},${mR},${mB},${strokeDots}`);
        if (isDoubleBorder && mR - mL > 48 && mB - mT > 48) {
          const inset = strokeDots + 8;
          lines.push(
            `BOX ${mL + inset},${mT + inset},${mR - inset},${mB - inset},${Math.max(2, Math.round(strokeDots * 0.6))}`
          );
        }
      }
    }

    let cursorY = offsetYDots + 12;

    if (template.showHeader && template.headerText.trim()) {
      lines.push(
        `TEXT ${offsetXDots + 8},${cursorY},"2",0,1,1,"${escapeTsplString(template.headerText)}"`
      );
      cursorY += 28;
    }

    const formattedName = formatCustomerNameForSticker(rec.customerName || '', nameFormatting);
    const displayNameRaw = `${template.namePrefix}${formattedName || 'UNNAMED'}${template.nameSuffix}`;
    const displayName = template.uppercaseName ? displayNameRaw.toUpperCase() : displayNameRaw;

    const fontScale = displayName.length > 16 || widthMm <= 55 ? 1 : 2;
    const xPos =
      template.textAlign === 'center'
        ? Math.max(
            offsetXDots + 4,
            Math.round(widthDots / 2 - (displayName.length * 10 * fontScale) / 2)
          )
        : offsetXDots + 8;

    const nameY =
      template.verticalAlign === 'center'
        ? Math.max(cursorY, Math.round(heightDots * 0.42))
        : template.verticalAlign === 'bottom'
          ? Math.max(cursorY, heightDots - offsetYDots - 64)
          : cursorY + 8;

    lines.push(
      `TEXT ${xPos},${nameY},"4",0,${fontScale},${fontScale},"${escapeTsplString(displayName)}"`
    );

    let subY = nameY + (fontScale === 2 ? 60 : 38);

    if (template.showSecondaryText && rec.secondaryText) {
      lines.push(
        `TEXT ${offsetXDots + 8},${subY},"2",0,1,1,"${escapeTsplString(rec.secondaryText)}"`
      );
      subY += 26;
    }

    if (template.showBarcode && heightDots >= 240) {
      const barcodeVal =
        (rec.secondaryText || `LBL-${String(rec.sequenceNumber).padStart(4, '0')}`)
          .replace(/[^A-Za-z0-9\-]/g, '')
          .slice(0, 18) || `LBL${idx + 1}`;
      const barY = Math.min(subY + 6, heightDots - offsetYDots - 80);
      lines.push(`BARCODE ${offsetXDots + 8},${barY},"128",44,1,0,2,2,"${barcodeVal}"`);
    }

    const footerParts: string[] = [];
    if (template.showSequenceNumber) {
      footerParts.push(
        `#${String(rec.sequenceNumber).padStart(3, '0')}/${String(totalCount).padStart(3, '0')}`
      );
    }
    if (template.showDate) {
      footerParts.push(todayStr);
    }
    if (template.showFooter && (rec.customFooterOverride || template.footerText)) {
      footerParts.push(rec.customFooterOverride || template.footerText);
    }

    if (footerParts.length > 0 && usableWidthDots > 80) {
      const footerY = Math.max(subY + 10, heightDots - offsetYDots - 24);
      lines.push(
        `TEXT ${offsetXDots + 8},${footerY},"1",0,1,1,"${escapeTsplString(footerParts.join(' | '))}"`
      );
    }

    lines.push('PRINT 1,1');
  });

  return lines.join('\r\n') + '\r\n';
}

export function downloadTextFile(
  content: string,
  filename: string,
  mime = 'text/plain;charset=utf-8'
): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
