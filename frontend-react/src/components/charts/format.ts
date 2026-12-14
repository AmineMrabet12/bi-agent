export type ValueFormat = 'number' | 'compact' | 'currency' | 'percent';

/**
 * Categorical palette. Slot 1 is the white-label accent; slots 2-8 are the
 * validated reference order (CVD-safe on adjacent pairs, see dataviz validator).
 * Never cycle: a 9th series folds into "Other" on the server.
 */
export const SERIES = [
  'rgb(var(--accent-600))',
  '#f47230',
  '#00b894',
  '#f2a600',
  '#ee7fac',
  '#008a17',
  '#6a4ce2',
  '#ec4647',
];

export const seriesColor = (i: number) => SERIES[Math.min(i, SERIES.length - 1)];

export const GOOD = '#008a17';
export const BAD = '#d92d20';

let locale = 'en-US';
export const setChartLocale = (lang: string) => {
  locale = lang === 'fr' ? 'fr-FR' : 'en-US';
};

const nf = (opts: Intl.NumberFormatOptions) => {
  try {
    return new Intl.NumberFormat(locale, opts);
  } catch {
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  }
};

export function formatValue(
  v: unknown,
  format: ValueFormat = 'number',
  currency = '',
  compact = false,
): string {
  if (v === null || v === undefined || v === '') return '–';
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return String(v);
  const abs = Math.abs(n);
  const useCompact = compact || format === 'compact' || abs >= 1e6;
  const code = /^[A-Z]{3}$/.test(currency) ? currency : '';

  if (format === 'percent') {
    const pct = abs <= 1 && abs !== 0 ? n * 100 : n;
    return `${nf({ maximumFractionDigits: pct < 10 ? 1 : 0 }).format(pct)}%`;
  }
  if (format === 'currency' && code) {
    return nf({
      style: 'currency',
      currency: code,
      notation: useCompact ? 'compact' : 'standard',
      maximumFractionDigits: useCompact ? 1 : abs < 100 ? 2 : 0,
    }).format(n);
  }
  return nf({
    notation: useCompact ? 'compact' : 'standard',
    maximumFractionDigits: useCompact ? 1 : abs < 10 && !Number.isInteger(n) ? 2 : abs < 1000 && !Number.isInteger(n) ? 1 : 0,
  }).format(n);
}

/** "Nice" axis ticks for a [min, max] domain. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) {
    max = min === 0 ? 1 : min * 1.2;
    min = Math.min(0, min);
  }
  const span = max - min;
  const step0 = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const err = step0 / mag;
  const step = (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1) * mag;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let t = start; t <= end + step / 2; t += step) ticks.push(Number(t.toPrecision(12)));
  return ticks;
}

export const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
