import { describe, expect, it } from 'vitest';
import { breakEvenWinRate, evaluateGuard, sizePosition, specFor } from './risk';

describe('sizePosition (risk-position-sizing skill)', () => {
  it('rounds the lot down so the loss never exceeds the budget', () => {
    // Jinai manual example: $50 budget, $5.00 stop on XAUUSD (100 oz) + $10 costs per lot.
    const r = sizePosition({
      equity: 10000,
      riskPct: 0.5,
      entry: 2400,
      stop: 2395,
      costPerLot: 10,
      spec: specFor('XAUUSD'),
    });
    expect(r.budget).toBe(50);
    expect(r.lossPerLot).toBe(510);
    expect(r.lots).toBe(0.09);
    expect(r.estimatedRisk).toBeCloseTo(45.9, 6);
    expect(r.cappedBy).toBeNull();
  });

  it('reports when the mandate max lot caps the size', () => {
    const r = sizePosition({
      equity: 10000,
      riskPct: 0.5,
      entry: 2400,
      stop: 2395,
      costPerLot: 7,
      spec: specFor('XAUUSD'),
      maxLot: 0.01,
    });
    expect(r.lots).toBe(0.01);
    expect(r.cappedBy).toBe('mandate');
  });

  it('blocks the trade when even the minimum volume is over budget', () => {
    const r = sizePosition({
      equity: 500,
      riskPct: 0.5,
      entry: 2400,
      stop: 2380,
      costPerLot: 7,
      spec: specFor('XAUUSD'),
    });
    expect(r.lots).toBe(0);
    expect(r.blocked).toMatch(/skip this trade/);
  });

  it('works for broker symbol suffixes', () => {
    expect(specFor('XAUUSD.m').contractSize).toBe(100);
  });
});

describe("evaluateGuard (Akram's law trailing guard, 10%)", () => {
  const run = (series: number[]) => {
    let peak: number | null = null;
    let exitAt: number | null = null;
    for (const p of series) {
      const g = evaluateGuard(p, peak, 10);
      peak = g.peak;
      if (g.triggered && exitAt === null) exitAt = p;
    }
    return exitAt;
  };

  it('does not exit while profit holds above 90% of the peak', () => {
    expect(run([0.5, 1.0, 1.2, 1.15])).toBeNull();
  });

  it('exits at the first quote at or below 0.90 × peak (1.50 → 1.36 → 1.35)', () => {
    expect(run([1.5, 1.36, 1.35])).toBe(1.35);
  });
});

describe('breakEvenWinRate', () => {
  it('is |L| / (|L| + W)', () => {
    expect(breakEvenWinRate(2, -1)).toBeCloseTo(1 / 3, 6);
  });
});
