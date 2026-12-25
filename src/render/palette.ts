export const PALETTE = {
  floor: '#070B14',
  grid: '#132038',
  cyan: '#22D3EE',
  crimson: '#F43F5E',
  gold: '#F59E0B',
  white: '#F8FAFC',
} as const;

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
