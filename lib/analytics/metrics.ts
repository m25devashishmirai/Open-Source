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
