export const PALETTE = {
  floor: '#EFECE6',
  grid: '#DDD7CC',
  gridMajor: '#C9C2B4',
  paper: '#F7F4EE',
  ink: '#14171D',
  wall: '#181B22',
  wallSide: '#2A2F3A',
  wallShade: '#1F242E',
  wallRoof: '#14171D',
  wallShadow: 'rgba(24, 27, 34, 0.16)',
  blue: '#009EE2',
  blueOutline: '#0A2538',
  crimson: '#E62626',
  gold: '#D99200',
  goldLight: '#F0B429',
  white: '#FFFFFF',
} as const;

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
