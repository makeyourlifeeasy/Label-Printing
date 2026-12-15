import { LabelTemplate, StickerBorderStyle } from '../types/label';

export interface BorderStyleMeta {
  id: StickerBorderStyle;
  label: string;
  shortLabel: string;
}

export const STICKER_BORDER_STYLES: BorderStyleMeta[] = [
  { id: 'none', label: 'No Border', shortLabel: 'None' },
  { id: 'solid', label: 'Solid Line', shortLabel: 'Solid' },
  { id: 'double', label: 'Double Line', shortLabel: 'Double' },
  { id: 'thick-thin', label: 'Classic Thick-Thin', shortLabel: 'Thick-Thin' },
  { id: 'dashed', label: 'Dashed Stitch', shortLabel: 'Dashed' },
  { id: 'dotted', label: 'Dotted Pearls', shortLabel: 'Dotted' },
  { id: 'scalloped', label: 'Scalloped Lace', shortLabel: 'Scalloped' },
  { id: 'stars', label: 'Festive Stars', shortLabel: 'Stars' },
  { id: 'corner-ornate', label: 'Ornamental Frame', shortLabel: 'Ornate' },
];

export function resolveTemplateBorderStyle(
  template: Pick<LabelTemplate, 'showBorder' | 'borderStyle'>
): StickerBorderStyle {
  if (template.borderStyle) {
    return template.borderStyle;
  }
  return template.showBorder ? 'solid' : 'none';
}

interface RectPerimeterPoint {
  x: number;
  y: number;
}

export function sampleRectPerimeter(
  x: number,
  y: number,
  w: number,
  h: number,
  count: number
): RectPerimeterPoint[] {
  const perimeter = 2 * (w + h);
  if (perimeter <= 0 || count <= 0) return [];
  const step = perimeter / count;
  const pts: RectPerimeterPoint[] = [];

  for (let i = 0; i < count; i++) {
    let d = i * step;
    if (d < w) {
      pts.push({ x: x + d, y });
    } else if (d < w + h) {
      pts.push({ x: x + w, y: y + (d - w) });
    } else if (d < 2 * w + h) {
      pts.push({ x: x + w - (d - (w + h)), y: y + h });
    } else {
      pts.push({ x, y: y + h - (d - (2 * w + h)) });
    }
  }
  return pts;
}

function drawFourPointStarCanvas(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number
) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

export interface CanvasBorderOptions {
  style: StickerBorderStyle;
  isRound: boolean;
  inkColor: string;
  thicknessPx: number;
  x: number;
  y: number;
  w: number;
  h: number;
  pxPerMm: number;
}

/**
 * Draws crisp high-DPI vector sticker borders onto an HTML5 Canvas so the
 * 400 DPI Merged Sticker PDF matches the live SVG preview identically.
 */
export function drawStickerBorderOnCanvas(
  ctx: CanvasRenderingContext2D,
  opts: CanvasBorderOptions
): void {
  const { style, isRound, inkColor, thicknessPx, x, y, w, h, pxPerMm } = opts;
  if (style === 'none' || w <= 8 || h <= 8) return;

  const lw = Math.max(1.2, thicknessPx);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const radius = Math.max(8, Math.min(w, h) / 2 - lw / 2);

  ctx.save();
  ctx.strokeStyle = inkColor;
  ctx.fillStyle = inkColor;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const strokeShape = (inset: number, width: number, dash?: number[]) => {
    ctx.save();
    ctx.lineWidth = width;
    if (dash) ctx.setLineDash(dash);
    if (isRound) {
      const r = Math.max(4, radius - inset);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const rx = x + inset + width / 2;
      const ry = y + inset + width / 2;
      const rw = Math.max(6, w - inset * 2 - width);
      const rh = Math.max(6, h - inset * 2 - width);
      ctx.strokeRect(rx, ry, rw, rh);
    }
    ctx.restore();
  };

  switch (style) {
    case 'solid': {
      strokeShape(0, lw);
      break;
    }

    case 'double': {
      const gap = Math.max(lw * 2.1, 1.0 * pxPerMm);
      strokeShape(0, lw * 0.85);
      strokeShape(gap, lw * 0.85);
      break;
    }

    case 'thick-thin': {
      const outerW = lw * 1.45;
      const innerW = Math.max(1, lw * 0.55);
      const gap = Math.max(outerW * 1.6, 1.1 * pxPerMm);
      strokeShape(0, outerW);
      strokeShape(gap, innerW);
      break;
    }

    case 'dashed': {
      const dashLen = Math.max(lw * 3.2, 2.0 * pxPerMm);
      const gapLen = Math.max(lw * 2.1, 1.3 * pxPerMm);
      strokeShape(0, lw, [dashLen, gapLen]);
      break;
    }

    case 'dotted': {
      const dotR = Math.max(lw * 0.72, 0.45 * pxPerMm);
      const spacing = Math.max(dotR * 3.6, 1.8 * pxPerMm);
      if (isRound) {
        const r = Math.max(4, radius - dotR);
        const count = Math.max(16, Math.round((2 * Math.PI * r) / spacing));
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        const inset = dotR + lw * 0.4;
        const rw = Math.max(6, w - inset * 2);
        const rh = Math.max(6, h - inset * 2);
        const count = Math.max(16, Math.round((2 * (rw + rh)) / spacing));
        const pts = sampleRectPerimeter(x + inset, y + inset, rw, rh, count);
        for (const p of pts) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }

    case 'scalloped': {
      const scallopR = Math.max(lw * 1.75, 1.15 * pxPerMm);
      const innerLineW = Math.max(1, lw * 0.65);
      if (isRound) {
        const r = Math.max(6, radius - scallopR * 0.75);
        const count = Math.max(20, Math.round((2 * Math.PI * r) / (scallopR * 2.05)));
        ctx.lineWidth = innerLineW;
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2;
          const sx = cx + Math.cos(a) * r;
          const sy = cy + Math.sin(a) * r;
          ctx.beginPath();
          ctx.arc(sx, sy, scallopR * 0.78, a - Math.PI * 0.58, a + Math.PI * 0.58);
          ctx.stroke();
        }
        strokeShape(scallopR * 1.15, innerLineW * 0.85);
      } else {
        const inset = scallopR * 0.9;
        const rw = Math.max(8, w - inset * 2);
        const rh = Math.max(8, h - inset * 2);
        const step = scallopR * 1.9;
        const count = Math.max(16, Math.round((2 * (rw + rh)) / step));
        const pts = sampleRectPerimeter(x + inset, y + inset, rw, rh, count);
        ctx.lineWidth = innerLineW;
        for (const p of pts) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, scallopR * 0.62, 0, Math.PI * 2);
          ctx.stroke();
        }
        strokeShape(scallopR * 1.2, innerLineW);
      }
      break;
    }

    case 'stars': {
      const starOuter = Math.max(lw * 2.1, 1.25 * pxPerMm);
      const starInner = starOuter * 0.36;
      const thinW = Math.max(1, lw * 0.55);
      strokeShape(starOuter * 0.8, thinW);

      if (isRound) {
        const r = Math.max(6, radius - starOuter * 0.8);
        const count = 16;
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2 - Math.PI / 2;
          const sx = cx + Math.cos(a) * r;
          const sy = cy + Math.sin(a) * r;
          // Clear tiny halo behind each star for crispness
          ctx.save();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(sx, sy, starOuter * 0.95, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          drawFourPointStarCanvas(ctx, sx, sy, starOuter, starInner);
        }
      } else {
        const inset = starOuter * 0.8;
        const rw = Math.max(8, w - inset * 2);
        const rh = Math.max(8, h - inset * 2);
        const spacing = Math.max(starOuter * 4.5, 6.2 * pxPerMm);
        const count = Math.max(12, Math.round((2 * (rw + rh)) / spacing));
        const pts = sampleRectPerimeter(x + inset, y + inset, rw, rh, count);
        for (const p of pts) {
          ctx.save();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(p.x, p.y, starOuter * 0.9, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          drawFourPointStarCanvas(ctx, p.x, p.y, starOuter, starInner);
        }
      }
      break;
    }

    case 'corner-ornate': {
      const gap = Math.max(lw * 2.2, 1.1 * pxPerMm);
      strokeShape(0, lw * 0.9);
      strokeShape(gap, Math.max(1, lw * 0.55));

      if (isRound) {
        // 8 elegant diamond/star accents around the double ring
        const r = Math.max(6, radius - gap * 0.5);
        const dSize = Math.max(lw * 1.9, 1.15 * pxPerMm);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
          const sx = cx + Math.cos(a) * r;
          const sy = cy + Math.sin(a) * r;
          ctx.save();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(sx, sy, dSize * 0.9, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          drawFourPointStarCanvas(ctx, sx, sy, dSize, dSize * 0.42);
        }
      } else {
        // Crisp geometric corner brackets + inner corner diamonds
        const cornerLen = Math.min(w, h) * 0.14;
        const inset = lw * 0.5;
        const cW = lw * 1.5;
        ctx.lineWidth = cW;
        const corners = [
          { x0: x + inset, y0: y + inset, dx: 1, dy: 1 },
          { x0: x + w - inset, y0: y + inset, dx: -1, dy: 1 },
          { x0: x + w - inset, y0: y + h - inset, dx: -1, dy: -1 },
          { x0: x + inset, y0: y + h - inset, dx: 1, dy: -1 },
        ];
        for (const c of corners) {
          ctx.beginPath();
          ctx.moveTo(c.x0 + c.dx * cornerLen, c.y0);
          ctx.lineTo(c.x0, c.y0);
          ctx.lineTo(c.x0, c.y0 + c.dy * cornerLen);
          ctx.stroke();

          // Small inner corner accent dot
          ctx.beginPath();
          ctx.arc(
            c.x0 + c.dx * (gap + lw * 1.6),
            c.y0 + c.dy * (gap + lw * 1.6),
            Math.max(1.4, lw * 0.8),
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
      }
      break;
    }
  }

  ctx.restore();
}
