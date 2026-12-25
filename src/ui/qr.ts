/**
 * Zero-dependency deterministic QR Code encoder (Byte mode, EC Level L, Versions 1..10).
 * Conforms to ISO/IEC 18004 finder, alignment, timing, format, version, and RS ECC rules.
 */

interface QrVersionSpec {
  readonly version: number;
  readonly size: number;
  readonly dataCodewords: number;
  readonly ecPerBlock: number;
  readonly g1Blocks: number;
  readonly g1Data: number;
  readonly g2Blocks: number;
  readonly g2Data: number;
  readonly alignment: readonly number[];
}

const VERSION_SPECS: readonly QrVersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 19, ecPerBlock: 7, g1Blocks: 1, g1Data: 19, g2Blocks: 0, g2Data: 0, alignment: [] },
  { version: 2, size: 25, dataCodewords: 34, ecPerBlock: 10, g1Blocks: 1, g1Data: 34, g2Blocks: 0, g2Data: 0, alignment: [6, 18] },
  { version: 3, size: 29, dataCodewords: 55, ecPerBlock: 15, g1Blocks: 1, g1Data: 55, g2Blocks: 0, g2Data: 0, alignment: [6, 22] },
  { version: 4, size: 33, dataCodewords: 80, ecPerBlock: 20, g1Blocks: 1, g1Data: 80, g2Blocks: 0, g2Data: 0, alignment: [6, 26] },
  { version: 5, size: 37, dataCodewords: 108, ecPerBlock: 26, g1Blocks: 1, g1Data: 108, g2Blocks: 0, g2Data: 0, alignment: [6, 30] },
  { version: 6, size: 41, dataCodewords: 136, ecPerBlock: 18, g1Blocks: 2, g1Data: 68, g2Blocks: 0, g2Data: 0, alignment: [6, 34] },
  { version: 7, size: 45, dataCodewords: 156, ecPerBlock: 20, g1Blocks: 2, g1Data: 78, g2Blocks: 0, g2Data: 0, alignment: [6, 22, 38] },
  { version: 8, size: 49, dataCodewords: 194, ecPerBlock: 24, g1Blocks: 2, g1Data: 97, g2Blocks: 0, g2Data: 0, alignment: [6, 24, 42] },
  { version: 9, size: 53, dataCodewords: 232, ecPerBlock: 30, g1Blocks: 2, g1Data: 116, g2Blocks: 0, g2Data: 0, alignment: [6, 26, 46] },
  { version: 10, size: 57, dataCodewords: 274, ecPerBlock: 18, g1Blocks: 2, g1Data: 68, g2Blocks: 2, g2Data: 69, alignment: [6, 28, 50] },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255]!;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly: number[] = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    const root = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j++) {
      next[j] = next[j]! ^ poly[j]!;
      next[j + 1] = next[j + 1]! ^ gfMul(poly[j]!, root);
    }
    poly = next;
  }
  return Uint8Array.from(poly);
}

function rsComputeEcc(data: readonly number[], ecLen: number): number[] {
  const gen = rsGeneratorPoly(ecLen);
  const msg = new Uint8Array(data.length + ecLen);
  for (let i = 0; i < data.length; i++) {
    msg[i] = data[i]!;
  }
  for (let i = 0; i < data.length; i++) {
    const factor = msg[i]!;
    if (factor === 0) continue;
    for (let j = 0; j < gen.length; j++) {
      msg[i + j] = msg[i + j]! ^ gfMul(gen[j]!, factor);
    }
  }
  return Array.from(msg.slice(data.length));
}

function bchRemainder(value: number, generator: number, genBits: number): number {
  let rem = value << (genBits - 1);
  for (let bit = 17; bit >= genBits - 1; bit--) {
    if ((rem >>> bit) & 1) {
      rem ^= generator << (bit - (genBits - 1));
    }
  }
  return rem;
}

function computeFormatBits(mask: number): number {
  // Error Correction Level L = 01
  const data = (0b01 << 3) | (mask & 0b111);
  const raw = (data << 10) | bchRemainder(data, 0x537, 11);
  return raw ^ 0x5412;
}

function computeVersionBits(version: number): number {
  return (version << 12) | bchRemainder(version, 0x1f25, 13);
}

function selectVersion(byteLen: number): QrVersionSpec {
  for (const spec of VERSION_SPECS) {
    const countBits = spec.version >= 10 ? 16 : 8;
    const capacityBits = spec.dataCodewords * 8;
    if (4 + countBits + byteLen * 8 <= capacityBits) {
      return spec;
    }
  }
  throw new Error(`QR payload too long (${byteLen} bytes > Version 10 L capacity)`);
}

function encodeDataCodewords(bytes: Uint8Array, spec: QrVersionSpec): number[] {
  const bits: number[] = [];
  const pushBits = (val: number, len: number): void => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Byte mode indicator (0100)
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version >= 10 ? 16 : 8);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i]!, 8);
  }

  const maxBits = spec.dataCodewords * 8;
  const terminatorLen = Math.min(4, maxBits - bits.length);
  pushBits(0, terminatorLen);

  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b++) {
      byte = (byte << 1) | bits[i + b]!;
    }
    codewords.push(byte);
  }

  let padToggle = 0;
  while (codewords.length < spec.dataCodewords) {
    codewords.push(padToggle === 0 ? 0xec : 0x11);
    padToggle ^= 1;
  }

  return codewords;
}

function buildInterleavedCodewords(data: readonly number[], spec: QrVersionSpec): number[] {
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let offset = 0;

  for (let i = 0; i < spec.g1Blocks; i++) {
    const slice = data.slice(offset, offset + spec.g1Data);
    offset += spec.g1Data;
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEcc(slice, spec.ecPerBlock));
  }
  for (let i = 0; i < spec.g2Blocks; i++) {
    const slice = data.slice(offset, offset + spec.g2Data);
    offset += spec.g2Data;
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEcc(slice, spec.ecPerBlock));
  }

  const out: number[] = [];
  const maxDataLen = Math.max(spec.g1Data, spec.g2Data);
  for (let i = 0; i < maxDataLen; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) out.push(block[i]!);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const block of ecBlocks) {
      out.push(block[i]!);
    }
  }
  return out;
}

function setModule(
  modules: boolean[][],
  isFunction: boolean[][],
  row: number,
  col: number,
  dark: boolean,
): void {
  modules[row]![col] = dark;
  isFunction[row]![col] = true;
}

function drawFinderPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  topRow: number,
  leftCol: number,
  size: number,
): void {
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const rr = topRow + r;
      const cc = leftCol + c;
      if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
      const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
      const dark =
        inOuter &&
        (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
      setModule(modules, isFunction, rr, cc, dark);
    }
  }
}

function drawAlignmentPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  centerRow: number,
  centerCol: number,
): void {
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) {
      const dist = Math.max(Math.abs(r), Math.abs(c));
      setModule(modules, isFunction, centerRow + r, centerCol + c, dist !== 1);
    }
  }
}

function applyFormatBits(modules: boolean[][], isFunction: boolean[][], size: number, mask: number): void {
  const fmt = computeFormatBits(mask);
  const bitAt = (i: number): boolean => ((fmt >>> i) & 1) === 1;

  // Around top-left finder
  for (let i = 0; i <= 5; i++) setModule(modules, isFunction, 8, i, bitAt(14 - i));
  setModule(modules, isFunction, 8, 7, bitAt(8));
  setModule(modules, isFunction, 8, 8, bitAt(7));
  setModule(modules, isFunction, 7, 8, bitAt(6));
  for (let i = 0; i <= 5; i++) setModule(modules, isFunction, 5 - i, 8, bitAt(5 - i));

  // Split around bottom-left and top-right finders
  for (let i = 0; i <= 6; i++) setModule(modules, isFunction, size - 1 - i, 8, bitAt(14 - i));
  for (let i = 0; i <= 7; i++) setModule(modules, isFunction, 8, size - 8 + i, bitAt(7 - i));
}

function maskBit(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
  }
}

export function computePenalty(modules: readonly (readonly boolean[])[]): number {
  const size = modules.length;
  let penalty = 0;

  // Rule 1: consecutive same-color runs >= 5 in rows and columns
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r]![c] === modules[r]![c - 1]) {
        run += 1;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }
  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r]![c] === modules[r - 1]![c]) {
        run += 1;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }

  // Rule 2: 2x2 same-color blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r]![c];
      if (v === modules[r]![c + 1] && v === modules[r + 1]![c] && v === modules[r + 1]![c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 3: finder-like 1:1:3:1:1 patterns with 4 light modules before or after (incl. quiet zone border)
  const checkLineRule3 = (at: (idx: number) => boolean): void => {
    for (let i = 0; i <= size - 7; i++) {
      const isFinderCore =
        at(i) &&
        !at(i + 1) &&
        at(i + 2) &&
        at(i + 3) &&
        at(i + 4) &&
        !at(i + 5) &&
        at(i + 6);
      if (!isFinderCore) continue;
      const leftLight = !at(i - 4) && !at(i - 3) && !at(i - 2) && !at(i - 1);
      const rightLight = !at(i + 7) && !at(i + 8) && !at(i + 9) && !at(i + 10);
      if (leftLight) penalty += 40;
      if (rightLight) penalty += 40;
    }
  };
  for (let r = 0; r < size; r++) {
    checkLineRule3((c) => (c >= 0 && c < size ? (modules[r]![c] ?? false) : false));
  }
  for (let c = 0; c < size; c++) {
    checkLineRule3((r) => (r >= 0 && r < size ? (modules[r]![c] ?? false) : false));
  }

  // Rule 4: dark ratio deviation from 50%
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r]![c]) dark += 1;
    }
  }
  const pct = (dark * 100) / (size * size);
  penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;

  return penalty;
}

export function encodeQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const spec = selectVersion(bytes.length);
  const size = spec.size;

  const data = encodeDataCodewords(bytes, spec);
  const codewords = buildInterleavedCodewords(data, spec);

  const baseModules: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const isFunction: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));

  // Finder patterns + separators
  drawFinderPattern(baseModules, isFunction, 0, 0, size);
  drawFinderPattern(baseModules, isFunction, 0, size - 7, size);
  drawFinderPattern(baseModules, isFunction, size - 7, 0, size);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    setModule(baseModules, isFunction, 6, i, dark);
    setModule(baseModules, isFunction, i, 6, dark);
  }

  // Alignment patterns (skipping corners overlapping finder patterns)
  for (const r of spec.alignment) {
    for (const c of spec.alignment) {
      if ((r <= 8 && c <= 8) || (r <= 8 && c >= size - 9) || (r >= size - 9 && c <= 8)) {
        continue;
      }
      drawAlignmentPattern(baseModules, isFunction, r, c);
    }
  }

  // Fixed dark module
  setModule(baseModules, isFunction, size - 8, 8, true);

  // Reserve format info cells before zigzag data placement
  applyFormatBits(baseModules, isFunction, size, 0);

  // Version info for Version 7+
  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version);
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >>> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setModule(baseModules, isFunction, r, c, dark);
      setModule(baseModules, isFunction, c, r, dark);
    }
  }

  // Zigzag data + ECC placement
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol -= 1; // Skip vertical timing column
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const col = rightCol - dx;
        if (isFunction[row]![col]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          const cw = codewords[bitIdx >>> 3]!;
          dark = ((cw >>> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx += 1;
        }
        baseModules[row]![col] = dark;
      }
    }
    upward = !upward;
  }

  // Choose lowest-penalty mask among masks 0..7
  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestMatrix: boolean[][] = baseModules;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseModules.map((row) => [...row]);
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunction[r]![c] && maskBit(mask, r, c)) {
          candidate[r]![c] = !candidate[r]![c];
        }
      }
    }
    applyFormatBits(candidate, isFunction, size, mask);
    const penalty = computePenalty(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
      bestMatrix = candidate;
    }
  }
  void bestMask;

  return bestMatrix;
}

export const DEFAULT_QR_TARGET_PX = 212;

export function drawQrToCanvas(
  canvas: HTMLCanvasElement,
  text: string,
  fg = '#070B14',
  bg = '#F8FAFC',
  quietZoneModules = 4,
  targetSizePx = DEFAULT_QR_TARGET_PX,
): boolean[][] {
  // Always clear and hide before encoding so failures never leave a stale symbol visible.
  const prevCtx = canvas.getContext('2d');
  if (prevCtx) {
    prevCtx.clearRect(0, 0, canvas.width || 0, canvas.height || 0);
  }
  canvas.hidden = true;

  const matrix = encodeQrMatrix(text);
  const count = matrix.length;
  const totalModules = count + quietZoneModules * 2;
  const safeTargetPx = Math.max(totalModules * 2, Math.round(targetSizePx));
  const modulePx = Math.max(2, Math.floor(safeTargetPx / totalModules));
  const renderPx = modulePx * totalModules;

  canvas.width = renderPx;
  canvas.height = renderPx;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('QR 2D canvas context unavailable');
  }

  if (canvas.style) {
    canvas.style.width = `${renderPx}px`;
    canvas.style.height = `${renderPx}px`;
  }

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, renderPx, renderPx);

  ctx.fillStyle = fg;
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (matrix[r]![c]) {
        ctx.fillRect((c + quietZoneModules) * modulePx, (r + quietZoneModules) * modulePx, modulePx, modulePx);
      }
    }
  }

  canvas.hidden = false;
  return matrix;
}
