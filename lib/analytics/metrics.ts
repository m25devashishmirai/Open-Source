export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function hoursBetween(start: string, end: string): number | null {
  const difference = new Date(end).getTime() - new Date(start).getTime();
  return Number.isFinite(difference) && difference >= 0 ? difference / 3_600_000 : null;
}

export function average(values: number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

export function busFactor(
  contributions: number[],
  threshold = 0.5,
): { count: number | null; topSharePct: number | null } {
  const positive = contributions.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => b - a);
  if (!positive.length) return { count: null, topSharePct: null };
  const total = positive.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return { count: null, topSharePct: null };

  const target = total * threshold;
  let running = 0;
  let count = 0;
  for (const value of positive) {
    running += value;
    count += 1;
    if (running >= target) break;
  }
  const topSharePct = Math.round((positive[0] / total) * 100);
  return { count, topSharePct };
}
