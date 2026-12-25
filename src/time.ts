// At a half-tenth, round the countdown up and elapsed time down so they sum to 15.0.
export function displayTenths(seconds: number, elapsed = false): number {
  const value = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  return Math.round(value * 10 + (elapsed ? -1e-6 : 1e-6));
}

export function formatSeconds(seconds: number, elapsed = false): string {
  return (displayTenths(seconds, elapsed) / 10).toFixed(1);
}