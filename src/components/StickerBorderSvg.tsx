import React from 'react';
import { StickerBorderStyle } from '../types/label';
import { sampleRectPerimeter } from '../utils/stickerBorderRenderer';

interface StickerBorderSvgProps {
  style: StickerBorderStyle;
  isRound: boolean;
  widthMm: number;
  heightMm: number;
  thicknessMm: number;
  inkColor: string;
}

function buildFourPointStarPath(cx: number, cy: number, outerR: number, innerR: number): string {
  const parts: string[] = [];
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    parts.push(`${i === 0 ? 'M' : 'L'}${px.toFixed(3)},${py.toFixed(3)}`);
  }
  return `${parts.join(' ')}Z`;
}

/**
 * Renders crisp, exact-millimeter SVG sticker borders (solid, double, thick-thin,
 * dashed, dotted, scalloped, festive stars, and ornamental frame) for both
 * round and rectangular thermal stickers.
 */
export const StickerBorderSvg: React.FC<StickerBorderSvgProps> = ({
  style,
  isRound,
  widthMm,
  heightMm,
  thicknessMm,
  inkColor,
}) => {
  if (style === 'none' || widthMm <= 4 || heightMm <= 4) {
    return null;
  }

  const lw = Math.max(0.25, Math.min(2.2, thicknessMm));
  const cx = widthMm / 2;
  const cy = heightMm / 2;
  const radius = Math.max(2, Math.min(widthMm, heightMm) / 2 - lw / 2);

  const renderBaseShape = (
    key: string,
    inset: number,
    strokeW: number,
    dashArray?: string
  ) => {
    if (isRound) {
      const r = Math.max(1.5, radius - inset);
      return (
        <circle
          key={key}
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke={inkColor}
          strokeWidth={strokeW}
          strokeDasharray={dashArray}
          strokeLinecap="round"
        />
      );
    }
    const rx = inset + strokeW / 2;
    const ry = inset + strokeW / 2;
    const rw = Math.max(2, widthMm - inset * 2 - strokeW);
    const rh = Math.max(2, heightMm - inset * 2 - strokeW);
    return (
      <rect
        key={key}
        x={rx}
        y={ry}
        width={rw}
        height={rh}
        fill="none"
        stroke={inkColor}
        strokeWidth={strokeW}
        strokeDasharray={dashArray}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  };

  let elements: React.ReactNode = null;

  switch (style) {
    case 'solid': {
      elements = renderBaseShape('solid', 0, lw);
      break;
    }

    case 'double': {
      const gap = Math.max(lw * 2.1, 1.0);
      elements = (
        <>
          {renderBaseShape('double-out', 0, lw * 0.85)}
          {renderBaseShape('double-in', gap, lw * 0.85)}
        </>
      );
      break;
    }

    case 'thick-thin': {
      const outerW = lw * 1.45;
      const innerW = Math.max(0.22, lw * 0.55);
      const gap = Math.max(outerW * 1.6, 1.1);
      elements = (
        <>
          {renderBaseShape('tt-out', 0, outerW)}
          {renderBaseShape('tt-in', gap, innerW)}
        </>
      );
      break;
    }

    case 'dashed': {
      const dashLen = Math.max(lw * 3.2, 2.0);
      const gapLen = Math.max(lw * 2.1, 1.3);
      elements = renderBaseShape('dashed', 0, lw, `${dashLen.toFixed(2)} ${gapLen.toFixed(2)}`);
      break;
    }

    case 'dotted': {
      const dotR = Math.max(lw * 0.72, 0.45);
      const spacing = Math.max(dotR * 3.6, 1.8);
      if (isRound) {
        const r = Math.max(2, radius - dotR);
        const count = Math.max(16, Math.round((2 * Math.PI * r) / spacing));
        elements = Array.from({ length: count }).map((_, i) => {
          const a = (i / count) * Math.PI * 2;
          return (
            <circle
              key={i}
              cx={cx + Math.cos(a) * r}
              cy={cy + Math.sin(a) * r}
              r={dotR}
              fill={inkColor}
            />
          );
        });
      } else {
        const inset = dotR + lw * 0.4;
        const rw = Math.max(2, widthMm - inset * 2);
        const rh = Math.max(2, heightMm - inset * 2);
        const count = Math.max(16, Math.round((2 * (rw + rh)) / spacing));
        const pts = sampleRectPerimeter(inset, inset, rw, rh, count);
        elements = pts.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={dotR} fill={inkColor} />
        ));
      }
      break;
    }

    case 'scalloped': {
      const scallopR = Math.max(lw * 1.75, 1.15);
      const innerLineW = Math.max(0.24, lw * 0.65);
      if (isRound) {
        const r = Math.max(2, radius - scallopR * 0.75);
        const count = Math.max(20, Math.round((2 * Math.PI * r) / (scallopR * 2.05)));
        const arcR = scallopR * 0.78;
        elements = (
          <>
            {Array.from({ length: count }).map((_, i) => {
              const a = (i / count) * Math.PI * 2;
              const sx = cx + Math.cos(a) * r;
              const sy = cy + Math.sin(a) * r;
              const a1 = a - Math.PI * 0.58;
              const a2 = a + Math.PI * 0.58;
              const x1 = sx + Math.cos(a1) * arcR;
              const y1 = sy + Math.sin(a1) * arcR;
              const x2 = sx + Math.cos(a2) * arcR;
              const y2 = sy + Math.sin(a2) * arcR;
              return (
                <path
                  key={i}
                  d={`M${x1.toFixed(3)},${y1.toFixed(3)} A${arcR.toFixed(3)},${arcR.toFixed(3)} 0 0 1 ${x2.toFixed(3)},${y2.toFixed(3)}`}
                  fill="none"
                  stroke={inkColor}
                  strokeWidth={innerLineW}
                  strokeLinecap="round"
                />
              );
            })}
            {renderBaseShape('scallop-in', scallopR * 1.15, innerLineW * 0.85)}
          </>
        );
      } else {
        const inset = scallopR * 0.9;
        const rw = Math.max(2, widthMm - inset * 2);
        const rh = Math.max(2, heightMm - inset * 2);
        const step = scallopR * 1.9;
        const count = Math.max(16, Math.round((2 * (rw + rh)) / step));
        const pts = sampleRectPerimeter(inset, inset, rw, rh, count);
        elements = (
          <>
            {pts.map((p, i) => (
              <circle
                key={i}
                cx={p.x}
                cy={p.y}
                r={scallopR * 0.62}
                fill="none"
                stroke={inkColor}
                strokeWidth={innerLineW}
              />
            ))}
            {renderBaseShape('scallop-rect-in', scallopR * 1.2, innerLineW)}
          </>
        );
      }
      break;
    }

    case 'stars': {
      const starOuter = Math.max(lw * 2.1, 1.25);
      const starInner = starOuter * 0.36;
      const thinW = Math.max(0.22, lw * 0.55);

      const starPoints = isRound
        ? Array.from({ length: 16 }).map((_, i) => {
            const r = Math.max(2, radius - starOuter * 0.8);
            const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
            return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
          })
        : (() => {
            const inset = starOuter * 0.8;
            const rw = Math.max(2, widthMm - inset * 2);
            const rh = Math.max(2, heightMm - inset * 2);
            const spacing = Math.max(starOuter * 4.5, 6.2);
            const count = Math.max(12, Math.round((2 * (rw + rh)) / spacing));
            return sampleRectPerimeter(inset, inset, rw, rh, count);
          })();

      elements = (
        <>
          {renderBaseShape('star-ring', starOuter * 0.8, thinW)}
          {starPoints.map((p, i) => (
            <g key={i}>
              <circle cx={p.x} cy={p.y} r={starOuter * 0.9} fill="#ffffff" />
              <path
                d={buildFourPointStarPath(p.x, p.y, starOuter, starInner)}
                fill={inkColor}
              />
            </g>
          ))}
        </>
      );
      break;
    }

    case 'corner-ornate': {
      const gap = Math.max(lw * 2.2, 1.1);
      const thinW = Math.max(0.22, lw * 0.55);
      if (isRound) {
        const r = Math.max(2, radius - gap * 0.5);
        const dSize = Math.max(lw * 1.9, 1.15);
        elements = (
          <>
            {renderBaseShape('orn-out', 0, lw * 0.9)}
            {renderBaseShape('orn-in', gap, thinW)}
            {Array.from({ length: 8 }).map((_, i) => {
              const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
              const sx = cx + Math.cos(a) * r;
              const sy = cy + Math.sin(a) * r;
              return (
                <g key={i}>
                  <circle cx={sx} cy={sy} r={dSize * 0.9} fill="#ffffff" />
                  <path
                    d={buildFourPointStarPath(sx, sy, dSize, dSize * 0.42)}
                    fill={inkColor}
                  />
                </g>
              );
            })}
          </>
        );
      } else {
        const cornerLen = Math.min(widthMm, heightMm) * 0.14;
        const inset = lw * 0.5;
        const cW = lw * 1.5;
        const corners = [
          { x0: inset, y0: inset, dx: 1, dy: 1 },
          { x0: widthMm - inset, y0: inset, dx: -1, dy: 1 },
          { x0: widthMm - inset, y0: heightMm - inset, dx: -1, dy: -1 },
          { x0: inset, y0: heightMm - inset, dx: 1, dy: -1 },
        ];
        elements = (
          <>
            {renderBaseShape('orn-rect-out', 0, lw * 0.9)}
            {renderBaseShape('orn-rect-in', gap, thinW)}
            {corners.map((c, i) => (
              <g key={i}>
                <path
                  d={`M${(c.x0 + c.dx * cornerLen).toFixed(2)},${c.y0.toFixed(2)} L${c.x0.toFixed(2)},${c.y0.toFixed(2)} L${c.x0.toFixed(2)},${(c.y0 + c.dy * cornerLen).toFixed(2)}`}
                  fill="none"
                  stroke={inkColor}
                  strokeWidth={cW}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle
                  cx={c.x0 + c.dx * (gap + lw * 1.6)}
                  cy={c.y0 + c.dy * (gap + lw * 1.6)}
                  r={Math.max(0.35, lw * 0.8)}
                  fill={inkColor}
                />
              </g>
            ))}
          </>
        );
      }
      break;
    }
  }

  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${widthMm} ${heightMm}`}
      preserveAspectRatio="none"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        overflow: 'visible',
        zIndex: 6,
      }}
    >
      {elements}
    </svg>
  );
};
