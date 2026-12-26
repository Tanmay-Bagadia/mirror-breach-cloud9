import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { MirrorBreachSimulation } from '../src/engine/simulation';
import { FIXED_DT } from '../src/engine/types';
import { CanvasRenderer } from '../src/render/renderer';

// Node type declarations are not a project dependency; Vitest runs this in Node.
// @ts-expect-error Node built-in types are intentionally not installed.
import * as nodeFs from 'node:fs';

interface DirectoryEntry {
  readonly name: string;
  isDirectory: () => boolean;
  isFile: () => boolean;
}

interface NodeFileSystem {
  readdirSync: (dir: URL, options: { withFileTypes: true }) => DirectoryEntry[];
  readFileSync: (file: URL, encoding: 'utf8') => string;
}

const { readdirSync, readFileSync } = nodeFs as unknown as NodeFileSystem;
const RENDER_DIR = new URL('../src/render/', import.meta.url);

function collectTypeScriptFiles(dir: URL): URL[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const entryUrl = new URL(
      `${encodeURIComponent(entry.name)}${entry.isDirectory() ? '/' : ''}`,
      dir,
    );
    if (entry.isDirectory()) return collectTypeScriptFiles(entryUrl);
    return entry.isFile() && /\.tsx?$/.test(entry.name) ? [entryUrl] : [];
  });
}

function hasShadowBlurAccess(source: string, fileName = 'render.ts'): boolean {
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  let found = false;

  const visit = (node: ts.Node): void => {
    if (
      (ts.isPropertyAccessExpression(node) && node.name.text === 'shadowBlur') ||
      (ts.isElementAccessExpression(node) &&
        node.argumentExpression !== undefined &&
        ts.isStringLiteralLike(node.argumentExpression) &&
        node.argumentExpression.text === 'shadowBlur')
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return found;
}

describe('render invariants', () => {
  it('prevents an implicit /favicon.ico fetch in the asset-free preview', () => {
    const page = readFileSync(new URL('../../index.html', RENDER_DIR), 'utf8');
    expect(page).toContain('rel="icon" href="data:');
  });

  it('does not extend the record marker past the pace track', () => {
    const css = readFileSync(new URL('../styles.css', RENDER_DIR), 'utf8');
    expect(css.match(/\.hud-pace-marker\s*\{[^}]*right:\s*-/)).toBeNull();
  });
  it('keeps the baked top-right corner clear for TOP 5 BOOTH', () => {
    expect(readFileSync(new URL('sprites.ts', RENDER_DIR), 'utf8').includes('1:1 ARCHITECTURAL VAULT')).toBe(false);
  });

  it('draws the Core breach border and guides without motion when reduced motion is preferred', () => {
    const renderer = readFileSync(new URL('renderer.ts', RENDER_DIR), 'utf8');
    expect(renderer).toContain('prefers-reduced-motion: reduce');
    expect(renderer).toContain('#E62626');
    expect(renderer).toContain('drawBreachGuides');
  });

  it('renders shattered ghosts as harmless OFFLINE wireframes with dash impact feedback', () => {
    const renderer = readFileSync(new URL('renderer.ts', RENDER_DIR), 'utf8');
    expect(renderer).toContain('ghost.ghostDisabledRemainingS');
    expect(renderer).toContain('OFFLINE');
    expect(renderer).toContain("case 'shatter'");
    expect(renderer).toContain("this.triggerFeedback('medium'");
    expect(renderer).toContain('snapshot.dashCooldownRemainingS === 0');
    expect(renderer).toContain('!ghost.shatteredThisRound');
  });

  it('fills a REBOOT ring only during the last 72 harmless ticks before lock-on resumes', () => {
    const sim = new MirrorBreachSimulation('2026-12-26-15');
    sim.startAttractMode();
    const ghost = sim['activeGhosts'][0]!;
    ghost.ghostDisabledRemainingS = 2.5;
    ghost.shatteredThisRound = true;
    sim['turret'].pos = { x: -1000, y: -1000 };
    const renderer = CanvasRenderer.prototype;
    const labels: string[] = [];
    const arcs: number[] = [];
    const noop = () => {};
    const ctx = {
      save: noop, restore: noop, translate: noop, rotate: noop, beginPath: noop, closePath: noop,
      setLineDash: noop, moveTo: noop, lineTo: noop, stroke: noop, fill: noop, fillRect: noop, strokeRect: noop,
      measureText: (s: string) => ({ width: s.length * 10 }), fillText: (s: string) => labels.push(s),
      arc: (_x: number, _y: number, _r: number, start: number, end: number) => arcs.push(end - start),
    } as unknown as CanvasRenderingContext2D;
    for (let tick = 1; tick <= 300; tick++) {
      const angle = ghost.angleDeg * Math.PI / 180;
      sim['playerPos'] = { x: ghost.pos.x + 40 * Math.cos(angle), y: ghost.pos.y + 40 * Math.sin(angle) };
      const snap = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
      if (tick < 227) continue;
      labels.length = arcs.length = 0;
      renderer['drawGhost'](ctx, snap.ghosts[0]!);
      renderer['drawGhostLabels'](ctx, snap.ghosts, snap.playerPos);
      expect(snap.lockOnProgress > 0).toBe(tick === 300);
      expect(labels.includes('OFFLINE')).toBe(tick < 228);
      expect(labels.includes('REBOOT')).toBe(tick >= 228 && tick < 300);
      if (tick >= 228 && tick < 300) expect(arcs.at(-1)).toBeCloseTo((tick - 228) / 72 * 2 * Math.PI);
    }
  });

  it('renders the hourly #1 pacer as a gold blueprint marker, never a lethal ghost', () => {
    const renderer = readFileSync(new URL('renderer.ts', RENDER_DIR), 'utf8');
    expect(renderer).toContain('private drawRivalGhost(');
    const start = renderer.indexOf('private drawRivalGhost(');
    const end = renderer.indexOf('\n  private ', start + 1);
    const marker = renderer.slice(start, end);
    expect(marker).toContain('#D99200');
    expect(marker).toContain('rgba(217, 146, 0, 0.35)');
    expect(marker).toContain('FIN');
    expect(marker).toContain('#1 ${rival.initials}');
    expect(marker).toContain('ctx.lineWidth = 2.5');
    expect(marker).toContain('800 12px ${MONO_FONT}');
    expect(marker).toContain('ctx.fillStyle = PALETTE.ink');
    expect(marker).toContain('ctx.roundRect(');
    expect(marker).not.toContain('drawGhost(');
    expect(marker).not.toContain('drawLaserCone(');
    expect(renderer).toContain('AHEAD OF #1');
  });

  it('insets the mobile arena border and dims the shared header', () => {
    const css = readFileSync(new URL('../styles.css', RENDER_DIR), 'utf8');
    const mobile = css.slice(css.indexOf('@media (max-width: 640px)'));
    expect(mobile.match(/#arena-frame\s*\{[^}]*margin-inline:\s*(\d+)px/)?.[1] ?? '').toMatch(/^(8|9|10|11|12)$/);
    expect(css.match(/#hud-root\[data-shared='true'\]\s*\{[^}]*opacity:\s*0\.\d+/)).not.toBeNull();
  });

  it('does not animate through a partial width once the pace target is met', () => {
    const css = readFileSync(new URL('../styles.css', RENDER_DIR), 'utf8');
    expect(css.match(/\.hud-pace-fill\[data-full='true'\]\s*\{[^}]*transition:\s*none/)).not.toBeNull();
  });

  it.each([
    ['renamed context', 'renderer.shadowBlur = 0;'],
    ['whitespace around property access', 'renderer . shadowBlur = 0;'],
    ['bracket property access', "renderer['shadowBlur'] = 0;"],
  ])('detects shadowBlur access with %s', (_description, source) => {
    expect(hasShadowBlurAccess(source)).toBe(true);
  });

  it('ignores comments and string literals', () => {
    expect(hasShadowBlurAccess("// renderer.shadowBlur\nconst label = 'renderer.shadowBlur';")).toBe(false);
  });

  it('reserves a non-overlapping side column for the attract board with >= 12px gutter on desktop', () => {
    const css = readFileSync(new URL('../styles.css', RENDER_DIR), 'utf8');
    expect(css).toMatch(/\.game-stage\[data-attract='true'\]\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto/);
    const gap = Number(css.match(/\.game-stage\[data-attract='true'\]\s*\{[^}]*column-gap:\s*(\d+)px/)?.[1] ?? '0');
    expect(gap).toBeGreaterThanOrEqual(12);
    expect(css).toMatch(/\.game-stage\[data-attract='true'\]\s+\.attract-board\s*\{[^}]*grid-area:\s*1\s*\/\s*2/);
    expect(css).toMatch(/\.game-stage\[data-attract='true'\]\s+\.attract-cta-wrap\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
  });

  it('labels the locked exit node EXIT LOCKED on the arena canvas', () => {
    const labels: string[] = [];
    const noop = () => {};
    const ctx = {
      save: noop, restore: noop, translate: noop, rotate: noop, beginPath: noop, closePath: noop,
      setLineDash: noop, moveTo: noop, lineTo: noop, stroke: noop, fill: noop, fillRect: noop,
      strokeRect: noop, arc: noop, fillText: (s: string) => labels.push(s),
    } as unknown as CanvasRenderingContext2D;
    const renderer = Object.assign(Object.create(CanvasRenderer.prototype), { clockS: 0 });
    renderer.drawExitBeacon(ctx, { x: 1170, y: 620 }, false);
    expect(labels).toContain('EXIT LOCKED');
    expect(labels).not.toContain('LOCKED');
  });

  it('keeps shadowBlur out of render source', () => {
    const violations = collectTypeScriptFiles(RENDER_DIR)
      .filter((fileUrl) => hasShadowBlurAccess(readFileSync(fileUrl, 'utf8'), fileUrl.href))
      .map((fileUrl) => fileUrl.href);

    expect(violations).toEqual([]);
  });
});