import {
  CONE_RANGE_PX,
  GHOST_WARMUP_S,
  LETHAL_CONE_DEG,
  PLAYER_VISUAL_RADIUS,
  TOTAL_ROUNDS,
  VISUAL_CONE_DEG,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type ActiveGhost,
  type CollectibleEntity,
  type EngineSnapshot,
  type GhostTuple,
  type RoundNumber,
  type SimulationEvent,
  type TurretState,
  type Vec2,
} from '../engine/types';
import {
  DampedSpring,
  FloatingPopupPool,
  formatRoundTimer,
  GHOST_PILL_FONT_PX,
  interpolatePos,
  layoutGhostLabelPills,
  MotionRibbon,
  ParticlePool,
  sampleRewindPath,
} from './effects';
import { hexToRgba, PALETTE } from './palette';
import { bakeArenaBackdrop, createGlowSpriteAtlas, type GlowSpriteAtlas } from './sprites';

const LETHAL_HALF_RAD = ((LETHAL_CONE_DEG * 0.5) * Math.PI) / 180;
const VISUAL_HALF_RAD = ((VISUAL_CONE_DEG * 0.5) * Math.PI) / 180;
const MAX_SHAKE_PX = 6;
const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

export interface CanvasRendererOptions {
  showCanvasHud?: boolean;
}

export class CanvasRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly atlas: GlowSpriteAtlas;
  private readonly ribbon = new MotionRibbon();
  private readonly particles = new ParticlePool(160);
  private readonly popups = new FloatingPopupPool(12);
  private readonly shakeX = new DampedSpring(280, 20);
  private readonly shakeY = new DampedSpring(280, 20);
  private readonly comboSpring = new DampedSpring(260, 16);

  private showCanvasHud: boolean;
  private clockS = 0;
  private hitstopFlashAlpha = 0;
  private lastRound: RoundNumber = 1;
  private lastPhase: EngineSnapshot['phase'] = 'ready';
  private lastPlayerPos: Vec2 | null = null;
  private lastCombo = 1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    options: CanvasRendererOptions = {},
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire 2D rendering context');
    }
    this.ctx = ctx;
    this.atlas = createGlowSpriteAtlas();
    this.showCanvasHud = options.showCanvasHud ?? true;
  }

  setShowCanvasHud(visible: boolean): void {
    this.showCanvasHud = visible;
  }

  resetEffects(): void {
    this.ribbon.clear();
    this.particles.clear();
    this.popups.clear();
    this.shakeX.reset();
    this.shakeY.reset();
    this.comboSpring.reset();
    this.hitstopFlashAlpha = 0;
    this.lastPlayerPos = null;
    this.lastCombo = 1;
  }

  resize(viewportW: number, viewportH: number, dpr: number): void {
    const safeDpr = Math.max(1, dpr || 1);
    const scale = Math.min(viewportW / WORLD_WIDTH, viewportH / WORLD_HEIGHT);
    const cssW = Math.max(1, Math.floor(WORLD_WIDTH * scale));
    const cssH = Math.max(1, Math.floor(WORLD_HEIGHT * scale));

    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.canvas.width = Math.max(1, Math.round(cssW * safeDpr));
    this.canvas.height = Math.max(1, Math.round(cssH * safeDpr));

    this.ctx.setTransform(
      this.canvas.width / WORLD_WIDTH,
      0,
      0,
      this.canvas.height / WORLD_HEIGHT,
      0,
      0,
    );
  }

  render(snapshot: EngineSnapshot, alpha: number, frameDtS: number): void {
    const dt = Math.max(0, Math.min(0.05, Number.isFinite(frameDtS) ? frameDtS : 0));
    this.clockS += dt;

    bakeArenaBackdrop(this.atlas, snapshot.seedKey, snapshot.arena.pillars);
    this.consumeEvents(snapshot.events, snapshot.phase);

    if (snapshot.round !== this.lastRound || (snapshot.phase === 'playing' && this.lastPhase === 'caught')) {
      this.ribbon.clear();
      this.lastPlayerPos = null;
    }
    this.lastRound = snapshot.round;
    this.lastPhase = snapshot.phase;

    if (snapshot.comboMult > this.lastCombo) {
      this.comboSpring.impulse(7.5);
    }
    this.lastCombo = snapshot.comboMult;

    this.particles.step(dt);
    this.popups.step(dt);
    const sx = Math.max(-MAX_SHAKE_PX, Math.min(MAX_SHAKE_PX, this.shakeX.step(dt)));
    const sy = Math.max(-MAX_SHAKE_PX, Math.min(MAX_SHAKE_PX, this.shakeY.step(dt)));
    this.comboSpring.step(dt);
    this.hitstopFlashAlpha = Math.max(0, this.hitstopFlashAlpha - dt * 4.5);

    const playerPos =
      snapshot.phase === 'playing' || snapshot.phase === 'attract'
        ? interpolatePos(snapshot.prevPlayerPos, snapshot.playerPos, alpha)
        : snapshot.playerPos;
    if (snapshot.phase === 'playing' || snapshot.phase === 'attract') {
      if (
        this.lastPlayerPos === null ||
        Math.hypot(playerPos.x - this.lastPlayerPos.x, playerPos.y - this.lastPlayerPos.y) > 180
      ) {
        this.ribbon.clear();
      }
      this.ribbon.push(playerPos.x, playerPos.y);
      this.lastPlayerPos = playerPos;
    }

    const ctx = this.ctx;
    const bloomCtx = this.atlas.bloomCtx;

    // Clear half-res bloom canvas and seed with pre-baked static pillar rim glow
    bloomCtx.save();
    bloomCtx.setTransform(1, 0, 0, 1, 0, 0);
    bloomCtx.clearRect(0, 0, this.atlas.bloomCanvas.width, this.atlas.bloomCanvas.height);
    bloomCtx.drawImage(this.atlas.backdropBloomCanvas, 0, 0);
    bloomCtx.restore();

    ctx.save();
    ctx.fillStyle = PALETTE.floor;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    if (sx !== 0 || sy !== 0) {
      ctx.translate(sx, sy);
    }

    // 1. Pre-baked obsidian circuit floor & beveled cover pillars
    ctx.drawImage(this.atlas.backdropCanvas, 0, 0);

    // 2. Spawn & Exit corner beacons
    this.drawSpawnBeacon(ctx, bloomCtx, snapshot.arena.spawn);
    this.drawExitBeacon(ctx, bloomCtx, snapshot.arena.exit, snapshot.coreCollected);

    // 3. Historical dotted ghost patrol trails
    for (let i = 0; i < snapshot.ghostTracks.length; i++) {
      this.drawDottedTrack(ctx, snapshot.ghostTracks[i]!.frames, 0.34);
    }

    // 4. Ray-casted laser cones (turret + ghosts)
    this.drawLaserCone(ctx, bloomCtx, snapshot.turret.pos, snapshot.turret.angleDeg, snapshot.turret.conePolygon, false);
    for (const ghost of snapshot.ghosts) {
      this.drawLaserCone(ctx, bloomCtx, ghost.pos, ghost.angleDeg, ghost.conePolygon, ghost.isWarmingUp);
    }

    // 5. Collectibles (Data Core + optional +x1 Gold Shards)
    for (const item of snapshot.collectibles) {
      if (!item.collected) {
        this.drawCollectible(ctx, bloomCtx, item);
      }
    }

    // 6. Central Turret & Past-Self Ghost Drones (+ non-overlapping clamped label pills)
    this.drawTurret(ctx, bloomCtx, snapshot.turret);
    for (const ghost of snapshot.ghosts) {
      this.drawGhost(ctx, bloomCtx, ghost);
    }
    this.drawGhostLabels(ctx, snapshot.ghosts, playerPos);

    // 7. Player Ribbon & Glowing Diamond (or tape-rewind overlay)
    if (snapshot.phase === 'hitstop' || snapshot.phase === 'rewinding') {
      this.drawRewindSequence(ctx, bloomCtx, snapshot);
    } else {
      this.ribbon.draw(ctx, bloomCtx, PALETTE.cyan);
      this.drawPlayer(ctx, bloomCtx, playerPos, snapshot.playerAngleDeg, snapshot.phase === 'caught');
    }

    // 8. Round 4 Full Breach 3s detonation cascade
    if (snapshot.phase === 'detonating') {
      this.drawDetonationCascade(ctx, bloomCtx, snapshot);
    }

    // 9. Particles (graze sparks, rewind bursts, detonation arcs)
    this.particles.draw(ctx, bloomCtx);

    // 10. Composite 0.5x offscreen bloom canvas via additive 'lighter'
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.85;
    ctx.drawImage(this.atlas.bloomCanvas, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    ctx.restore();

    // 11. Floating popups & hit-stop flash
    this.popups.draw(ctx);
    if (this.hitstopFlashAlpha > 0.01) {
      ctx.fillStyle = hexToRgba(PALETTE.white, this.hitstopFlashAlpha);
      ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    }

    ctx.restore();

    // 12. Crisp top telemetry strip, round banner & status prompt
    if (this.showCanvasHud) {
      this.drawTopHud(ctx, snapshot);
      this.drawBannerAndPrompts(ctx, snapshot);
    }
  }

  private consumeEvents(events: readonly SimulationEvent[], phase: EngineSnapshot['phase']): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'graze':
          this.particles.spawnBurst(ev.pos.x, ev.pos.y, 18, PALETTE.gold, 240, 0.45);
          this.popups.spawn(ev.pos.x, ev.pos.y - 22, 'GRAZE +x1', PALETTE.gold, 0.72);
          this.shakeX.impulse((ev.pos.x % 2 === 0 ? 1 : -1) * 48);
          this.shakeY.impulse(-34);
          break;
        case 'core_pickup':
          this.particles.spawnBurst(ev.pos.x, ev.pos.y, 26, PALETTE.gold, 280, 0.55);
          this.popups.spawn(ev.pos.x, ev.pos.y - 28, 'CORE LOCKED', PALETTE.gold, 0.8);
          this.shakeY.impulse(42);
          break;
        case 'shard_pickup':
          this.particles.spawnBurst(ev.pos.x, ev.pos.y, 20, PALETTE.gold, 230, 0.5);
          this.popups.spawn(ev.pos.x, ev.pos.y - 24, `SHARD x${ev.combo}`, PALETTE.gold, 0.75);
          break;
        case 'round_clear':
          this.hitstopFlashAlpha = 0.28;
          this.particles.spawnBurst(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, 18, PALETTE.cyan, 180, 0.45);
          this.shakeX.impulse(85);
          this.shakeY.impulse(-60);
          break;
        case 'rewind_start':
          this.ribbon.clear();
          break;
        case 'player_caught':
          this.hitstopFlashAlpha = 0.22;
          this.particles.spawnBurst(ev.pos.x, ev.pos.y, 34, PALETTE.crimson, 300, 0.65);
          this.shakeX.impulse(120);
          this.shakeY.impulse(95);
          break;
        case 'detonation_tick':
          this.particles.spawnBurst(ev.pos.x, ev.pos.y, 22, PALETTE.gold, 340, 0.65);
          this.popups.spawn(
            ev.pos.x + ((ev.pointsAwarded % 90) - 45),
            ev.pos.y - 36,
            `+${ev.pointsAwarded}`,
            PALETTE.gold,
            0.75,
          );
          this.shakeY.impulse(-38);
          break;
        case 'full_breach':
          this.hitstopFlashAlpha = 0.34;
          this.particles.spawnBurst(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, 48, PALETTE.gold, 380, 0.85);
          break;
        case 'ghost_live':
          if (phase === 'playing') {
            this.shakeX.impulse(28);
          }
          break;
      }
    }
  }

  private drawGlowOrb(
    bloomCtx: CanvasRenderingContext2D,
    orb: HTMLCanvasElement,
    x: number,
    y: number,
    radius: number,
    alpha: number,
  ): void {
    if (alpha <= 0.01) return;
    bloomCtx.save();
    bloomCtx.globalAlpha = Math.max(0, Math.min(1, alpha));
    bloomCtx.drawImage(orb, x - radius, y - radius, radius * 2, radius * 2);
    bloomCtx.restore();
  }

  private drawSpawnBeacon(
    ctx: CanvasRenderingContext2D,
    bloomCtx: CanvasRenderingContext2D,
    pos: Vec2,
  ): void {
    ctx.save();
    ctx.strokeStyle = hexToRgba(PALETTE.cyan, 0.42);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 26, 0, Math.PI * 2);
    ctx.stroke();

    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 34, this.clockS * 0.6, this.clockS * 0.6 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = hexToRgba(PALETTE.cyan, 0.65);
    ctx.font = `700 10px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('SPAWN', pos.x, pos.y + 46);
    ctx.restore();

    this.drawGlowOrb(bloomCtx, this.atlas.cyanOrb, pos.x, pos.y, 38, 0.3);
  }

  private drawExitBeacon(
    ctx: CanvasRenderingContext2D,
    bloomCtx: CanvasRenderingContext2D,
    pos: Vec2,
    unlocked: boolean,
  ): void {
    const pulse = 0.5 + 0.5 * Math.sin(this.clockS * 6.5);
    const color = unlocked ? PALETTE.gold : PALETTE.cyan;

    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.strokeStyle = hexToRgba(color, unlocked ? 0.92 : 0.32);
    ctx.lineWidth = unlocked ? 2.8 : 1.5;
    if (!unlocked) ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, 32 + (unlocked ? pulse * 5 : 0), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Rotating diamond frame
    ctx.rotate(this.clockS * (unlocked ? 1.8 : 0.35));
    const r = 18;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r, 0);
    ctx.closePath();
    ctx.strokeStyle = hexToRgba(color, unlocked ? 0.95 : 0.28);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = hexToRgba(color, unlocked ? 0.95 : 0.45);
    ctx.font = `700 10px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(unlocked ? 'EXIT LIVE' : 'LOCKED', pos.x, pos.y + 48);
    ctx.restore();

    if (unlocked) {
      this.drawGlowOrb(bloomCtx, this.atlas.goldOrb, pos.x, pos.y, 62 + pulse * 14, 0.72);
    }
  }

  private drawDottedTrack(
    ctx: CanvasRenderingContext2D,
    frames: readonly GhostTuple[],
    alpha: number,
  ): void {
    if (frames.length < 2) return;
    ctx.save();
    ctx.strokeStyle = hexToRgba(PALETTE.crimson, alpha);
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 7]);
    ctx.beginPath();
    ctx.moveTo(frames[0]![0], frames[0]![1]);
    for (let i = 3; i < frames.length; i += 3) {
      ctx.lineTo(frames[i]![0], frames[i]![1]);
    }
    const last = frames[frames.length - 1]!;
    ctx.lineTo(last[0], last[1]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawLaserCone(
    ctx: CanvasRenderingContext2D,
    bloomCtx: CanvasRenderingContext2D,
    origin: Vec2,
    facingDeg: number,
    polygon: readonly Vec2[],
    isWarmingUp: boolean,
  ): void {
    if (polygon.length < 3) return;
    const facingRad = (facingDeg * Math.PI) / 180;

    const tracePolygon = (c: CanvasRenderingContext2D): void => {
      c.beginPath();
      c.moveTo(polygon[0]!.x, polygon[0]!.y);
      for (let i = 1; i < polygon.length; i++) {
        c.lineTo(polygon[i]!.x, polygon[i]!.y);
      }
      c.closePath();
    };

    if (isWarmingUp) {
      ctx.save();
      tracePolygon(ctx);
      ctx.strokeStyle = hexToRgba(PALETTE.crimson, 0.45);
      ctx.lineWidth = 1.3;
      ctx.setLineDash([7, 7]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      return;
    }

    // Main translucent 60° wall-occluded cone wash
    ctx.save();
    tracePolygon(ctx);
    ctx.clip();

    const outerGrad = ctx.createRadialGradient(origin.x, origin.y, 4, origin.x, origin.y, CONE_RANGE_PX);
    outerGrad.addColorStop(0, hexToRgba(PALETTE.crimson, 0.34));
    outerGrad.addColorStop(0.65, hexToRgba(PALETTE.crimson, 0.16));
    outerGrad.addColorStop(1, hexToRgba(PALETTE.crimson, 0.05));
    ctx.fillStyle = outerGrad;
    ctx.fillRect(
      origin.x - CONE_RANGE_PX,
      origin.y - CONE_RANGE_PX,
      CONE_RANGE_PX * 2,
      CONE_RANGE_PX * 2,
    );

    // Distinct 42° lethal core wedge clipped strictly inside the ray-cast polygon
    ctx.beginPath();
    ctx.moveTo(origin.x, origin.y);
    ctx.arc(origin.x, origin.y, CONE_RANGE_PX + 20, facingRad - LETHAL_HALF_RAD, facingRad + LETHAL_HALF_RAD);
    ctx.closePath();
    const coreGrad = ctx.createRadialGradient(origin.x, origin.y, 2, origin.x, origin.y, CONE_RANGE_PX);
    coreGrad.addColorStop(0, hexToRgba(PALETTE.crimson, 0.56));
    coreGrad.addColorStop(0.65, hexToRgba(PALETTE.crimson, 0.3));
    coreGrad.addColorStop(1, hexToRgba(PALETTE.crimson, 0.1));
    ctx.fillStyle = coreGrad;
    ctx.fill();

    // Subtle radar range arcs & bisecting tick lines
    ctx.strokeStyle = hexToRgba(PALETTE.crimson, 0.24);
    ctx.lineWidth = 1;
    for (let r = 85; r <= CONE_RANGE_PX; r += 85) {
      ctx.beginPath();
      ctx.arc(origin.x, origin.y, r, facingRad - VISUAL_HALF_RAD, facingRad + VISUAL_HALF_RAD);
      ctx.stroke();
    }
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(origin.x, origin.y);
    ctx.lineTo(
      origin.x + Math.cos(facingRad) * CONE_RANGE_PX,
      origin.y + Math.sin(facingRad) * CONE_RANGE_PX,
    );
    ctx.stroke();
    ctx.setLineDash([]);

    // Faint inner 42° lethal boundary rails
    ctx.strokeStyle = hexToRgba(PALETTE.white, 0.18);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(origin.x, origin.y);
    ctx.lineTo(
      origin.x + Math.cos(facingRad - LETHAL_HALF_RAD) * CONE_RANGE_PX,
      origin.y + Math.sin(facingRad - LETHAL_HALF_RAD) * CONE_RANGE_PX,
    );
    ctx.moveTo(origin.x, origin.y);
    ctx.lineTo(
      origin.x + Math.cos(facingRad + LETHAL_HALF_RAD) * CONE_RANGE_PX,
      origin.y + Math.sin(facingRad + LETHAL_HALF_RAD) * CONE_RANGE_PX,
    );
    ctx.stroke();
    ctx.restore();

    // Crisp outer 60° cone border (traces clipped pillar wall segments with zero bleed)
    ctx.save();
    tracePolygon(ctx);
    ctx.strokeStyle = hexToRgba(PALETTE.crimson, 0.86);
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();

    // Half-res additive bloom cone (clipped to identical visibility polygon)
    bloomCtx.save();
    tracePolygon(bloomCtx);
    bloomCtx.fillStyle = hexToRgba(PALETTE.crimson, 0.24);
    bloomCtx.fill();
    bloomCtx.strokeStyle = hexToRgba(PALETTE.crimson, 0.58);
    bloomCtx.lineWidth = 3;
    bloomCtx.stroke();
    bloomCtx.restore();
  }

  private drawCollectible(
    ctx: CanvasRenderingContext2D,
    bloomCtx: CanvasRenderingContext2D,
    item: CollectibleEntity,
  ): void {
    const { x, y } = item.pos;
    const isCore = item.kind === 'core';
    const pulse = 0.5 + 0.5 * Math.sin(this.clockS * (isCore ? 4.2 : 5.4));

    ctx.save();
    ctx.translate(x, y);

    if (isCore) {
      // Concentric rotating diamond Data Core matching reference image
      for (let ring = 0; ring < 3; ring++) {
        ctx.save();
        const dir = ring % 2 === 0 ? 1 : -1;
        ctx.rotate(this.clockS * dir * (0.65 + ring * 0.32));
        const r = 24 - ring * 7 + pulse * 1.4;
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r, 0);
        ctx.closePath();
        ctx.strokeStyle = hexToRgba(ring === 2 ? PALETTE.white : PALETTE.gold, 0.92 - ring * 0.08);
        ctx.lineWidth = ring === 0 ? 2.4 : 1.7;
        ctx.stroke();
        ctx.restore();
      }

      // 4 orbiting perimeter micro-nodes
      ctx.save();
      ctx.rotate(-this.clockS * 1.1);
      for (let k = 0; k < 4; k++) {
        const ang = (k * Math.PI) / 2 + Math.PI / 4;
        const nx = Math.cos(ang) * 32;
        const ny = Math.sin(ang) * 32;
        ctx.fillStyle = hexToRgba(PALETTE.gold, 0.85);
        ctx.beginPath();
        ctx.arc(nx, ny, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      ctx.fillStyle = PALETTE.white;
      ctx.beginPath();
      ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = hexToRgba(PALETTE.gold, 0.96);
      ctx.font = `800 13px ${MONO_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('CORE', 0, 36);

      this.drawGlowOrb(bloomCtx, this.atlas.goldOrb, x, y, 74 + pulse * 14, 0.88);
    } else {
      // High-risk optional +x1 Gold Multiplier Shard
      ctx.rotate(this.clockS * 1.8);
      const r = 13 + pulse * 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.72, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.72, 0);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(PALETTE.gold, 0.25);
      ctx.fill();
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.restore();
      ctx.save();
      ctx.fillStyle = hexToRgba(PALETTE.gold, 0.95);
      ctx.font = `800 11px ${MONO_FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('+x1', x, y + 26);
      this.drawGlowOrb(bloomCtx, this.atlas.goldOrb, x, y, 40, 0.62);
    }

    ctx.restore();
  }

  private drawTurret(
    ctx: CanvasRenderingContext2D,
    bloomCtx: CanvasRenderingContext2D,
    turret: TurretState,
  ): void {
    const { x, y } = turret.pos;
    const rad = (turret.angleDeg * Math.PI) / 180;

    ctx.save();
    ctx.translate(x, y);

    // Octagonal tactical plinth
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const px = Math.cos(a) * 21;
      const py = Math.sin(a) * 21;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = hexToRgba(PALETTE.floor, 0.94);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(PALETTE.crimson, 0.85);
    ctx.lineWidth = 2;
    ctx.stroke();

    // Rotating twin-rail emitter
    ctx.rotate(rad);
    ctx.strokeStyle = PALETTE.crimson;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-4, -7);
    ctx.lineTo(18, -5);
    ctx.moveTo(-4, 7);
    ctx.lineTo(18, 5);
    ctx.stroke();

    ctx.fillStyle = PALETTE.white;
    ctx.beginPath();
    ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    this.drawGlowOrb(bloomCtx, this.atlas.crimsonOrb, x, y, 36, 0.68);
  }

  private drawGhostDroneShape(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    angleDeg: number,
    wireframe: boolean,
    colorHex: string = PALETTE.crimson,
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((angleDeg * Math.PI) / 180);

    // Twin-wing angular security drone matching concept reference
    ctx.beginPath();
    ctx.moveTo(16, 0);
    ctx.lineTo(-4, -13);
    ctx.lineTo(-14, -9);
    ctx.lineTo(-9, 0);
    ctx.lineTo(-14, 9);
    ctx.lineTo(-4, 13);
    ctx.closePath();

    if (wireframe) {
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = hexToRgba(colorHex, 0.82);
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.fillStyle = hexToRgba(PALETTE.floor, 0.92);
      ctx.fill();
      ctx.strokeStyle = colorHex;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Glowing sensor eye
      ctx.fillStyle = PALETTE.white;
      ctx.beginPath();
      ctx.moveTo(7, 0);
      ctx.lineTo(-1, -4.5);
      ctx.lineTo(-5, 0);
      ctx.lineTo(-1, 4.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private drawGhost(
    ctx: CanvasRenderingContext2D,
    bloomCtx: CanvasRenderingContext2D,
    ghost: ActiveGhost,
  ): void {
    const { x, y } = ghost.pos;
    this.drawGhostDroneShape(ctx, x, y, ghost.angleDeg, ghost.isWarmingUp);

    if (ghost.isWarmingUp) {
      // Harmless warm-up countdown ring
      const frac = Math.max(0, Math.min(1, ghost.warmupRemainingS / GHOST_WARMUP_S));
      ctx.save();
      ctx.strokeStyle = hexToRgba(PALETTE.crimson, 0.65);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();
      ctx.restore();
    } else {
      this.drawGlowOrb(bloomCtx, this.atlas.crimsonOrb, x, y, 42, 0.72);
    }
  }

  private drawGhostLabels(
    ctx: CanvasRenderingContext2D,
    ghosts: readonly ActiveGhost[],
    playerPos: Vec2,
  ): void {
    if (ghosts.length === 0) return;
    ctx.save();
    ctx.font = `700 ${GHOST_PILL_FONT_PX}px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const layouts = layoutGhostLabelPills(ghosts, playerPos, (text) => ctx.measureText(text).width);
    for (let i = 0; i < layouts.length; i++) {
      const pill = layouts[i]!;
      const ghost = ghosts[i]!;
      ctx.fillStyle = hexToRgba(PALETTE.floor, 0.9);
      ctx.fillRect(pill.x, pill.y, pill.w, pill.h);
      ctx.strokeStyle = hexToRgba(PALETTE.crimson, ghost.isWarmingUp ? 0.55 : 0.88);
      ctx.lineWidth = 1.4;
      ctx.strokeRect(pill.x, pill.y, pill.w, pill.h);
      ctx.fillStyle = hexToRgba(PALETTE.crimson, ghost.isWarmingUp ? 0.82 : 1);
      ctx.fillText(pill.text, pill.x + pill.w / 2, pill.y + pill.h / 2 + 0.5);
    }
    ctx.restore();
  }

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    bloomCtx: CanvasRenderingContext2D,
    pos: Vec2,
    angleDeg: number,
    caught: boolean,
  ): void {
    const r = PLAYER_VISUAL_RADIUS;
    const color = caught ? PALETTE.crimson : PALETTE.cyan;

    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate((angleDeg * Math.PI) / 180);

    // 4-vertex glowing diamond + crisp nose pointer
    ctx.beginPath();
    ctx.moveTo(r + 3, 0);
    ctx.lineTo(0, -r * 0.85);
    ctx.lineTo(-r + 2, 0);
    ctx.lineTo(0, r * 0.85);
    ctx.closePath();
    ctx.fillStyle = hexToRgba(PALETTE.floor, 0.88);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Inner bright core diamond
    ctx.beginPath();
    ctx.moveTo(r * 0.56, 0);
    ctx.lineTo(0, -r * 0.45);
    ctx.lineTo(-r * 0.45, 0);
    ctx.lineTo(0, r * 0.45);
    ctx.closePath();
    ctx.fillStyle = hexToRgba(PALETTE.white, 0.92);
    ctx.fill();
    ctx.restore();

    this.drawGlowOrb(
      bloomCtx,
      caught ? this.atlas.crimsonOrb : this.atlas.cyanOrb,
      pos.x,
      pos.y,
      46,
      0.86,
    );
  }

  private drawRewindSequence(
    ctx: CanvasRenderingContext2D,
    bloomCtx: CanvasRenderingContext2D,
    snapshot: EngineSnapshot,
  ): void {
    const path = snapshot.rewindPath;
    if (path.length < 2) return;

    const progress = snapshot.phase === 'hitstop' ? 0 : snapshot.rewindProgress;
    const head = sampleRewindPath(path, progress);

    // Unrewound segment (0 -> head): flashing white-hot cyan path
    if (head.headIndex >= 1) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(path[0]![0], path[0]![1]);
      for (let i = 1; i <= head.headIndex; i++) {
        ctx.lineTo(path[i]![0], path[i]![1]);
      }
      ctx.lineTo(head.pos.x, head.pos.y);

      ctx.strokeStyle = hexToRgba(PALETTE.cyan, 0.85);
      ctx.lineWidth = 9;
      ctx.stroke();
      ctx.strokeStyle = PALETTE.white;
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.restore();

      bloomCtx.save();
      bloomCtx.lineJoin = 'round';
      bloomCtx.beginPath();
      bloomCtx.moveTo(path[0]![0], path[0]![1]);
      for (let i = 1; i <= head.headIndex; i++) {
        bloomCtx.lineTo(path[i]![0], path[i]![1]);
      }
      bloomCtx.lineTo(head.pos.x, head.pos.y);
      bloomCtx.strokeStyle = hexToRgba(PALETTE.white, 0.72);
      bloomCtx.lineWidth = 10;
      bloomCtx.stroke();
      bloomCtx.restore();
    }

    // Rewound segment (head -> tail): morphed crimson GHOST trail
    if (head.headIndex < path.length - 1) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(head.pos.x, head.pos.y);
      for (let i = head.headIndex + 1; i < path.length; i++) {
        ctx.lineTo(path[i]![0], path[i]![1]);
      }
      ctx.strokeStyle = hexToRgba(PALETTE.crimson, 0.78);
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();

      bloomCtx.save();
      bloomCtx.beginPath();
      bloomCtx.moveTo(head.pos.x, head.pos.y);
      for (let i = head.headIndex + 1; i < path.length; i++) {
        bloomCtx.lineTo(path[i]![0], path[i]![1]);
      }
      bloomCtx.strokeStyle = hexToRgba(PALETTE.crimson, 0.55);
      bloomCtx.lineWidth = 8;
      bloomCtx.stroke();
      bloomCtx.restore();
    }

    // Animated <<< rewind chevrons marching along recorded path
    ctx.save();
    ctx.fillStyle = PALETTE.white;
    ctx.font = `900 13px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const stride = Math.max(12, Math.floor(path.length / 8));
    const offset = Math.floor(this.clockS * 24) % stride;
    for (let i = offset; i < path.length - 1; i += stride) {
      const a = path[i]!;
      const b = path[Math.min(path.length - 1, i + 1)]!;
      const ang = Math.atan2(a[1] - b[1], a[0] - b[0]);
      ctx.save();
      ctx.translate(a[0], a[1]);
      ctx.rotate(ang);
      ctx.fillStyle = i <= head.headIndex ? hexToRgba(PALETTE.cyan, 0.95) : hexToRgba(PALETTE.crimson, 0.92);
      ctx.fillText('>>>', 0, 0);
      ctx.restore();
    }
    ctx.restore();

    // Morphing head drone + white/crimson flare
    this.drawGhostDroneShape(ctx, head.pos.x, head.pos.y, head.angleDeg + 180, false, PALETTE.crimson);
    this.drawGlowOrb(bloomCtx, this.atlas.whiteFlash, head.pos.x, head.pos.y, 44, 0.8);
    this.drawGlowOrb(bloomCtx, this.atlas.crimsonOrb, head.pos.x, head.pos.y, 68, 0.82);

    ctx.save();
    ctx.fillStyle = PALETTE.crimson;
    ctx.font = `800 12px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(`GHOST 0${snapshot.round} // REWIND`, head.pos.x, head.pos.y - 26);
    ctx.restore();
  }

  private drawDetonationCascade(
    ctx: CanvasRenderingContext2D,
    bloomCtx: CanvasRenderingContext2D,
    snapshot: EngineSnapshot,
  ): void {
    const p = snapshot.detonationProgress;
    const center = snapshot.arena.turretOrigin;

    ctx.save();
    for (let ring = 0; ring < 3; ring++) {
      const phase = (p * 2.5 + ring * 0.33) % 1;
      const radius = 30 + phase * 620;
      const alpha = (1 - phase) * 0.65;
      ctx.strokeStyle = hexToRgba(PALETTE.gold, alpha);
      ctx.lineWidth = 4 - phase * 2.5;
      ctx.beginPath();
      ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
      ctx.stroke();

      bloomCtx.strokeStyle = hexToRgba(PALETTE.gold, alpha * 0.7);
      bloomCtx.lineWidth = 6;
      bloomCtx.beginPath();
      bloomCtx.arc(center.x, center.y, radius, 0, Math.PI * 2);
      bloomCtx.stroke();
    }

    // Converging gold energy arcs from uncollected shards into center
    for (const item of snapshot.collectibles) {
      if (item.kind !== 'shard' || item.collected) continue;
      ctx.strokeStyle = hexToRgba(PALETTE.gold, 0.6);
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(item.pos.x, item.pos.y);
      ctx.lineTo(center.x, center.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();

    this.drawGlowOrb(bloomCtx, this.atlas.goldOrb, center.x, center.y, 180 + p * 120, 0.55);
  }

  private drawTopHud(ctx: CanvasRenderingContext2D, snapshot: EngineSnapshot): void {
    // Sleek obsidian header bar matching reference framing
    ctx.save();
    ctx.fillStyle = hexToRgba(PALETTE.floor, 0.92);
    ctx.fillRect(0, 0, WORLD_WIDTH, 78);
    ctx.strokeStyle = hexToRgba(PALETTE.grid, 0.95);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 78);
    ctx.lineTo(WORLD_WIDTH, 78);
    ctx.stroke();

    // Left: Title & Round
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.cyan;
    ctx.font = `900 24px ${MONO_FONT}`;
    ctx.fillText('MIRROR BREACH', 26, 30);
    ctx.fillStyle = hexToRgba(PALETTE.white, 0.75);
    ctx.font = `700 13px ${MONO_FONT}`;
    ctx.fillText(`ROUND ${snapshot.round}/${TOTAL_ROUNDS}  •  SEED ${snapshot.seedKey}`, 26, 56);

    // Center: Chamfered timer pod
    const podW = 240;
    const podX = (WORLD_WIDTH - podW) / 2;
    const urgent = snapshot.roundTimeRemainingS <= 4.0 && snapshot.phase === 'playing';
    const timerColor = urgent ? PALETTE.crimson : PALETTE.cyan;

    ctx.beginPath();
    ctx.moveTo(podX, 12);
    ctx.lineTo(podX + podW, 12);
    ctx.lineTo(podX + podW - 18, 66);
    ctx.lineTo(podX + 18, 66);
    ctx.closePath();
    ctx.fillStyle = hexToRgba(PALETTE.floor, 0.95);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(timerColor, 0.88);
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = timerColor;
    ctx.font = `900 34px ${MONO_FONT}`;
    ctx.fillText(formatRoundTimer(snapshot.roundTimeRemainingS), WORLD_WIDTH / 2, 41);

    // Right: Banked Score + spring-popping Combo badge
    ctx.textAlign = 'right';
    ctx.fillStyle = hexToRgba(PALETTE.gold, 0.82);
    ctx.font = `700 11px ${MONO_FONT}`;
    ctx.fillText('SCORE', WORLD_WIDTH - 122, 22);
    ctx.fillStyle = PALETTE.gold;
    ctx.font = `900 30px ${MONO_FONT}`;
    ctx.fillText(snapshot.bankedScore.toLocaleString('en-US'), WORLD_WIDTH - 122, 49);

    const badgeScale = 1 + Math.max(-0.08, Math.min(0.32, this.comboSpring.value * 0.16));
    ctx.save();
    ctx.translate(WORLD_WIDTH - 64, 40);
    ctx.scale(badgeScale, badgeScale);
    ctx.fillStyle = hexToRgba(PALETTE.gold, 0.18);
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 2;
    ctx.fillRect(-38, -22, 76, 44);
    ctx.strokeRect(-38, -22, 76, 44);
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.gold;
    ctx.font = `900 24px ${MONO_FONT}`;
    ctx.fillText(`x${snapshot.comboMult}`, 0, 2);
    ctx.restore();

    ctx.restore();
  }

  private drawBannerAndPrompts(ctx: CanvasRenderingContext2D, snapshot: EngineSnapshot): void {
    const showBanner =
      snapshot.bannerText !== null &&
      (snapshot.phase === 'playing' || snapshot.phase === 'detonating' || snapshot.phase === 'rewinding');

    if (showBanner && snapshot.bannerText) {
      this.drawTacticalBanner(ctx, snapshot.bannerText, 126, snapshot.phase === 'detonating' ? PALETTE.gold : PALETTE.cyan);
    } else if (snapshot.phase === 'rewinding') {
      if (snapshot.round >= TOTAL_ROUNDS) {
        this.drawTacticalBanner(ctx, 'REWINDING — PREPARING FINAL TALLY', 126, PALETTE.gold);
      } else {
        const nextRound = snapshot.round + 1;
        this.drawTacticalBanner(ctx, `REWINDING — GHOST 0${snapshot.round} LOCKED FOR R${nextRound}`, 126, PALETTE.cyan);
      }
    }

    if (snapshot.isAttract) {
      this.drawStatusPill(ctx, 'ATTRACT MODE — PRESS ANY KEY TO BREACH', WORLD_HEIGHT - 44, PALETTE.cyan);
    } else if (snapshot.phase === 'caught') {
      this.drawTacticalBanner(ctx, snapshot.bannerText ?? `CAUGHT IN ROUND ${snapshot.round}`, WORLD_HEIGHT / 2 - 20, PALETTE.crimson);
      this.drawStatusPill(
        ctx,
        `BANKED ${snapshot.bankedScore.toLocaleString('en-US')} PTS — PRESS R TO RETRY`,
        WORLD_HEIGHT / 2 + 44,
        PALETTE.gold,
      );
    } else if (snapshot.phase === 'summary') {
      this.drawTacticalBanner(
        ctx,
        `FULL BREACH — ${snapshot.bankedScore.toLocaleString('en-US')} PTS`,
        WORLD_HEIGHT / 2 - 20,
        PALETTE.gold,
      );
      this.drawStatusPill(ctx, 'PRESS R TO RUN AGAIN', WORLD_HEIGHT / 2 + 44, PALETTE.cyan);
    }
  }

  private drawTacticalBanner(
    ctx: CanvasRenderingContext2D,
    text: string,
    centerY: number,
    accentHex: string,
  ): void {
    ctx.save();
    ctx.font = `900 26px ${MONO_FONT}`;
    const textW = ctx.measureText(text).width;
    const w = Math.min(WORLD_WIDTH - 120, Math.max(460, textW + 76));
    const h = 54;
    const x = (WORLD_WIDTH - w) / 2;
    const y = centerY - h / 2;
    const cut = 12;

    ctx.beginPath();
    ctx.moveTo(x + cut, y);
    ctx.lineTo(x + w - cut, y);
    ctx.lineTo(x + w, y + cut);
    ctx.lineTo(x + w, y + h - cut);
    ctx.lineTo(x + w - cut, y + h);
    ctx.lineTo(x + cut, y + h);
    ctx.lineTo(x, y + h - cut);
    ctx.lineTo(x, y + cut);
    ctx.closePath();
    ctx.fillStyle = hexToRgba(PALETTE.floor, 0.92);
    ctx.fill();
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.white;
    ctx.fillText(text, WORLD_WIDTH / 2, centerY + 1);
    ctx.restore();
  }

  private drawStatusPill(
    ctx: CanvasRenderingContext2D,
    text: string,
    centerY: number,
    accentHex: string,
  ): void {
    ctx.save();
    ctx.font = `800 16px ${MONO_FONT}`;
    const w = ctx.measureText(text).width + 44;
    const h = 36;
    const x = (WORLD_WIDTH - w) / 2;
    const y = centerY - h / 2;
    ctx.fillStyle = hexToRgba(PALETTE.floor, 0.9);
    ctx.strokeStyle = hexToRgba(accentHex, 0.85);
    ctx.lineWidth = 1.8;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = accentHex;
    ctx.fillText(text, WORLD_WIDTH / 2, centerY + 1);
    ctx.restore();
  }
}
