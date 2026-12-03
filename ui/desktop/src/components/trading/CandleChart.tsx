import React, { useMemo, useRef, useState, useEffect } from 'react';
import type { Candle, Position, Timeframe } from '../../trading/types';
import { formatPrice } from '../../trading/risk';

interface Props {
  candles: Candle[];
  digits: number;
  timeframe: Timeframe;
  bid?: number;
  ask?: number;
  positions?: Position[];
  height?: number;
}

function ema(values: number[], period: number): (number | null)[] {
  const k = 2 / (period + 1);
  const out: (number | null)[] = [];
  let prev: number | null = null;
  values.forEach((v, i) => {
    if (i < period - 1) {
      out.push(null);
      return;
    }
    if (prev === null) {
      prev = values.slice(0, period).reduce((s, x) => s + x, 0) / period;
    } else {
      prev = v * k + prev * (1 - k);
    }
    out.push(prev);
  });
  return out;
}

function atr(candles: Candle[], period = 14): number | null {
  if (candles.length <= period) return null;
  const trs = candles.slice(1).map((c, i) => {
    const prevClose = candles[i].close;
    return Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
  });
  const recent = trs.slice(-period);
  return recent.reduce((s, x) => s + x, 0) / recent.length;
}

const PAD = { top: 12, right: 64, bottom: 22, left: 8 };

/** Lightweight SVG candlestick chart with EMA 20/50, bid/ask lines and position levels. */
export const CandleChart: React.FC<Props> = ({
  candles,
  digits,
  timeframe,
  bid,
  ask,
  positions = [],
  height = 340,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) =>
      setWidth(Math.max(320, entries[0].contentRect.width))
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const model = useMemo(() => {
    if (candles.length === 0) return null;
    const closes = candles.map((c) => c.close);
    const e20 = ema(closes, 20);
    const e50 = ema(closes, 50);
    const levels = positions
      .flatMap((p) => [p.openPrice, p.stopLoss ?? NaN, p.takeProfit ?? NaN])
      .filter((v) => !Number.isNaN(v));
    let lo = Math.min(...candles.map((c) => c.low), ...(bid ? [bid] : []));
    let hi = Math.max(...candles.map((c) => c.high), ...(ask ? [ask] : []));
    // Only stretch the axis for position levels that are reasonably close.
    levels.forEach((l) => {
      const span = hi - lo;
      if (l > lo - span * 0.5 && l < hi + span * 0.5) {
        lo = Math.min(lo, l);
        hi = Math.max(hi, l);
      }
    });
    const padding = (hi - lo) * 0.06 || 1;
    return { e20, e50, lo: lo - padding, hi: hi + padding, atr: atr(candles) };
  }, [candles, bid, ask, positions]);

  if (!model) {
    return (
      <div
        ref={wrapRef}
        className="flex items-center justify-center text-sm text-text-tertiary"
        style={{ height }}
      >
        Waiting for price data…
      </div>
    );
  }

  const innerW = width - PAD.left - PAD.right;
  const innerH = height - PAD.top - PAD.bottom;
  const step = innerW / candles.length;
  const bodyW = Math.max(1.5, step * 0.62);
  const y = (p: number) => PAD.top + ((model.hi - p) / (model.hi - model.lo)) * innerH;
  const x = (i: number) => PAD.left + i * step + step / 2;

  const ticks = 6;
  const priceTicks = Array.from(
    { length: ticks },
    (_, i) => model.lo + ((model.hi - model.lo) * i) / (ticks - 1)
  );
  const timeEvery = Math.max(1, Math.floor(candles.length / 6));
  const fmtTime = (t: number) => {
    const d = new Date(t);
    return timeframe === 'D1'
      ? d.toISOString().slice(5, 10)
      : timeframe === 'H4' || timeframe === 'H1'
        ? `${d.toISOString().slice(8, 10)} ${d.toISOString().slice(11, 16)}`
        : d.toISOString().slice(11, 16);
  };
  const line = (arr: (number | null)[]) =>
    arr
      .map((v, i) => (v === null ? null : `${x(i)},${y(v)}`))
      .filter(Boolean)
      .join(' ');

  const hovered = hover !== null ? candles[hover] : candles[candles.length - 1];
  const onMove = (e: React.MouseEvent<Element>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const idx = Math.floor((e.clientX - rect.left - PAD.left) / step);
    setHover(idx >= 0 && idx < candles.length ? idx : null);
  };

  const levelLine = (price: number, color: string, label: string, dashed = true) => {
    if (price < model.lo || price > model.hi) return null;
    const yy = y(price);
    return (
      <g key={`${label}-${price}`}>
        <line
          x1={PAD.left}
          x2={PAD.left + innerW}
          y1={yy}
          y2={yy}
          stroke={color}
          strokeWidth={1}
          strokeDasharray={dashed ? '4 3' : undefined}
          opacity={0.9}
        />
        <rect
          x={PAD.left + innerW + 2}
          y={yy - 8}
          width={PAD.right - 4}
          height={16}
          rx={3}
          fill={color}
        />
        <text x={PAD.left + innerW + 6} y={yy + 4} fontSize={10} fill="#0e1117" fontWeight={600}>
          {label}
        </text>
      </g>
    );
  };

  return (
    <div ref={wrapRef} className="relative w-full select-none" style={{ height }}>
      <div className="absolute left-2 top-1 z-10 flex flex-wrap gap-x-3 text-[11px] text-text-secondary wa-num">
        <span>
          O <b className="text-text-primary">{formatPrice(hovered.open, digits)}</b>
        </span>
        <span>
          H <b className="text-text-primary">{formatPrice(hovered.high, digits)}</b>
        </span>
        <span>
          L <b className="text-text-primary">{formatPrice(hovered.low, digits)}</b>
        </span>
        <span>
          C <b className="text-text-primary">{formatPrice(hovered.close, digits)}</b>
        </span>
        <span className="text-[#60a5fa]">EMA20</span>
        <span className="text-[#c084fc]">EMA50</span>
        {model.atr !== null && (
          <span>
            ATR14 <b className="text-text-primary">{formatPrice(model.atr, digits)}</b>
          </span>
        )}
      </div>
      <svg width={width} height={height} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {priceTicks.map((p) => (
          <g key={p}>
            <line
              x1={PAD.left}
              x2={PAD.left + innerW}
              y1={y(p)}
              y2={y(p)}
              stroke="var(--color-border-primary)"
              strokeWidth={1}
            />
            <text
              x={PAD.left + innerW + 6}
              y={y(p) + 3}
              fontSize={10}
              fill="var(--color-text-tertiary)"
              className="wa-num"
            >
              {formatPrice(p, digits)}
            </text>
          </g>
        ))}
        {candles.map((c, i) =>
          i % timeEvery === 0 ? (
            <text
              key={c.time}
              x={x(i)}
              y={height - 6}
              fontSize={10}
              textAnchor="middle"
              fill="var(--color-text-tertiary)"
            >
              {fmtTime(c.time)}
            </text>
          ) : null
        )}
        {candles.map((c, i) => {
          const up = c.close >= c.open;
          const color = up ? 'var(--color-bull)' : 'var(--color-bear)';
          const top = y(Math.max(c.open, c.close));
          const bottom = y(Math.min(c.open, c.close));
          return (
            <g key={c.time} opacity={hover !== null && hover !== i ? 0.75 : 1}>
              <line
                x1={x(i)}
                x2={x(i)}
                y1={y(c.high)}
                y2={y(c.low)}
                stroke={color}
                strokeWidth={1}
              />
              <rect
                x={x(i) - bodyW / 2}
                y={top}
                width={bodyW}
                height={Math.max(1, bottom - top)}
                fill={color}
                rx={0.5}
              />
            </g>
          );
        })}
        <polyline
          points={line(model.e20)}
          fill="none"
          stroke="#60a5fa"
          strokeWidth={1.3}
          opacity={0.9}
        />
        <polyline
          points={line(model.e50)}
          fill="none"
          stroke="#c084fc"
          strokeWidth={1.3}
          opacity={0.9}
        />
        {positions.map((p) => (
          <g key={p.ticket}>
            {levelLine(
              p.openPrice,
              p.side === 'buy' ? '#22c55e' : '#ef4444',
              `${p.side === 'buy' ? 'BUY' : 'SELL'} ${p.volume}`,
              false
            )}
            {p.stopLoss !== null && levelLine(p.stopLoss, '#f87171', 'SL')}
            {p.takeProfit !== null && levelLine(p.takeProfit, '#34d399', 'TP')}
          </g>
        ))}
        {bid !== undefined && levelLine(bid, '#f5c451', formatPrice(bid, digits))}
        {hover !== null && (
          <line
            x1={x(hover)}
            x2={x(hover)}
            y1={PAD.top}
            y2={PAD.top + innerH}
            stroke="var(--color-text-tertiary)"
            strokeDasharray="2 3"
          />
        )}
      </svg>
    </div>
  );
};

export default CandleChart;
