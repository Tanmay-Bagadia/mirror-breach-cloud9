import {
  CONE_RANGE_PX,
  GHOST_WARMUP_S,
  LAUNCH_COUNTDOWN_BEAT_S,
  LAUNCH_COUNTDOWN_S,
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
  type RivalGhostSnapshot,
  type RoundNumber,
  type SimulationEvent,
  type TurretState,
  type Vec2,
} from '../engine/types';
import {
  AfterimagePool,
  DampedSpring,
  easeOutCubic,
  FEEDBACK_TIERS,
  ExpandingRingPool,
  FloatingPopupPool,
  formatRoundTimer,
  GHOST_PILL_FONT_PX,
  interpolatePos,
  layoutGhostLabelPills,
  MotionRibbon,
  ParticlePool,
  sampleRewindPath,
  SquashStretchTween,
  TraumaCamera,
  type FeedbackTier,
} from './effects';
import { hexToRgba, PALETTE } from './palette';
import {
  bakeArenaBackdrop,
  createSpriteAtlas,
  HATCH_TILE_SIZE,
  type SpriteAtlas,
} from './sprites';

const LETHAL_HALF_RAD = ((LETHAL_CONE_DEG * 0.5) * Math.PI) / 180;
const VISUAL_HALF_RAD = ((VISUAL_CONE_DEG * 0.5) * Math.PI) / 180;
const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
const REWIND_SLICE_COUNT = 18;
const REWIND_SLICE_HEIGHT = WORLD_HEIGHT / REWIND_SLICE_COUNT;
const CHROMA_SPLIT_PX = 3;
const BREACH_CRIMSON = '#E62626';
const REBOOT_S = 0.6;
const LAUNCH_GO_DURATION_S = 0.3;

function isRebooting(ghost: ActiveGhost): boolean {
  return ghost.ghostDisabledRemainingS > 0 && ghost.ghostDisabledRemainingS <= REBOOT_S + 1e-9;
}

export interface CanvasRendererOptions {
  showCanvasHud?: boolean;
  onHitStop?: (durationS: number) => void;
}

function hashBand(frameBucket: number, band: number): number {
  let h = (frameBucket * 374761393 + band * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return ((h >>> 0) % 1000) / 1000;
}

export class CanvasRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly atlas: SpriteAtlas;
  private readonly vignetteCanvas: HTMLCanvasElement;
  private readonly ribbon = new MotionRibbon();
  private readonly afterimages = new AfterimagePool(12);
  private readonly particles = new ParticlePool(160);
  private readonly shardDashRings = new ExpandingRingPool();
  private readonly popups = new FloatingPopupPool(12);
  private readonly traumaCamera = new TraumaCamera(1.6, 12, 8, 0.014, 1.0);
  private readonly playerSquash = new SquashStretchTween();
  private readonly comboSpring = new DampedSpring(260, 16);

  private showCanvasHud: boolean;
  private readonly onHitStop?: (durationS: number) => void;
  private readonly prefersReducedMotion: boolean;
  private clockS = 0;
  private hitstopFlashAlpha = 0;
  private hitstopFlashColor: string = PALETTE.paper;
  private launchGoFlashRemainingS = 0;
  private afterimageAccumS = 0;
  private dashReadyPulse = 0;
  private wasDashReady = true;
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
    this.atlas = createSpriteAtlas();
    this.vignetteCanvas = this.bakeLockOnVignette();
    this.showCanvasHud = options.showCanvasHud ?? true;
    this.onHitStop = options.onHitStop;
    this.prefersReducedMotion =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  }

  private bakeLockOnVignette(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = WORLD_WIDTH;
    c.height = WORLD_HEIGHT;
    const vctx = c.getContext('2d');
    if (!vctx) return c;
    const grad = vctx.createRadialGradient(
      WORLD_WIDTH / 2,
      WORLD_HEIGHT / 2,
      WORLD_HEIGHT * 0.42,
      WORLD_WIDTH / 2,
      WORLD_HEIGHT / 2,
      WORLD_WIDTH * 0.62,
    );
    grad.addColorStop(0, hexToRgba(PALETTE.crimson, 0));
    grad.addColorStop(0.68, hexToRgba(PALETTE.crimson, 0.14));
    grad.addColorStop(1, hexToRgba(PALETTE.crimson, 0.48));
    vctx.fillStyle = grad;
    vctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    return c;
  }

  setShowCanvasHud(visible: boolean): void {
    this.showCanvasHud = visible;
  }

  resetEffects(): void {
    this.ribbon.clear();
    this.afterimages.clear();
    this.particles.clear();
    this.shardDashRings.clear();
    this.popups.clear();
    this.traumaCamera.reset();
    this.playerSquash.reset();
    this.comboSpring.reset();
    this.hitstopFlashAlpha = 0;
    this.launchGoFlashRemainingS = 0;
    this.afterimageAccumS = 0;
    this.dashReadyPulse = 0;
    this.wasDashReady = true;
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

  render(snapshot: EngineSnapshot, alpha: number, unscaledDtS: number): void {
    const dt = Math.max(0, Math.min(0.05, Number.isFinite(unscaledDtS) ? unscaledDtS : 0));
    this.clockS += dt;

    bakeArenaBackdrop(this.atlas, snapshot.seedKey, snapshot.arena.pillars);
    this.consumeEvents(snapshot.events, snapshot.phase, snapshot.isAttract);

    if (snapshot.round !== this.lastRound || (snapshot.phase === 'playing' && this.lastPhase === 'caught')) {
      this.ribbon.clear();
      this.afterimages.clear();
      this.lastPlayerPos = null;
    }
    this.lastRound = snapshot.round;
    this.lastPhase = snapshot.phase;

    if (snapshot.comboMult > this.lastCombo) {
      this.comboSpring.impulse(7.5);
    }
    this.lastCombo = snapshot.comboMult;

    const dashReady = snapshot.dashCooldownProgress >= 1;
    if (dashReady && !this.wasDashReady) {
      this.dashReadyPulse = 1;
    }
    this.wasDashReady = dashReady;
    this.dashReadyPulse = Math.max(0, this.dashReadyPulse - dt * 3.8);

    // Strictly decay camera shake, hit-stop flash, squash-stretch, afterimages, particles & popups on real wall-clock dt
    this.particles.step(dt);
    this.shardDashRings.step(dt);
    this.popups.step(dt);
    this.afterimages.step(dt);
    const cam = this.traumaCamera.step(dt);
    const squash = this.playerSquash.step(dt);
    this.comboSpring.step(dt);
    this.hitstopFlashAlpha = Math.max(0, this.hitstopFlashAlpha - dt * 4.5);
    this.launchGoFlashRemainingS = Math.max(0, this.launchGoFlashRemainingS - dt);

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

      if (snapshot.isDashing) {
        this.afterimageAccumS += dt;
        if (this.afterimageAccumS >= 0.022) {
          this.afterimageAccumS = 0;
          const dashAngle = Math.atan2(snapshot.dashDir.y, snapshot.dashDir.x);
          this.afterimages.spawn(playerPos.x, playerPos.y, snapshot.playerAngleDeg, dashAngle, 0.16);
        }
      } else {
        this.afterimageAccumS = 0.022;
      }
    }

    const ctx = this.ctx;
    const isRewinding = snapshot.phase === 'hitstop' || snapshot.phase === 'rewinding';

    // Outer frame fill in ink so trauma shake edges stay crisp and clean
    ctx.save();
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    if (cam.offsetX !== 0 || cam.offsetY !== 0 || cam.roll !== 0) {
      ctx.translate(WORLD_WIDTH / 2 + cam.offsetX, WORLD_HEIGHT / 2 + cam.offsetY);
      ctx.rotate(cam.roll);
      ctx.translate(-WORLD_WIDTH / 2, -WORLD_HEIGHT / 2);
    }

    if (isRewinding) {
      const fctx = this.atlas.frameCtx;
      this.drawWorldScene(fctx, snapshot, playerPos, squash, true);
      this.blitChronosRewind(ctx, snapshot);
    } else {
      this.drawWorldScene(ctx, snapshot, playerPos, squash, false);
    }

    ctx.restore();

    // Screen-space lock-on crimson vignette & frame warning (outside shake)
    if (snapshot.lockOnProgress > 0 && snapshot.phase === 'playing' && !snapshot.isDashing) {
      this.drawLockOnVignette(ctx, snapshot.lockOnProgress);
    }

    // Floating Swiss Brutalist popups (un-glitched & always readable)
    this.drawLaunchCountdown(ctx, snapshot);
    this.popups.draw(ctx);

    // Subtle WCAG-safe matte flash tint on major impacts
    if (this.hitstopFlashAlpha > 0.008) {
      ctx.fillStyle = hexToRgba(this.hitstopFlashColor, this.hitstopFlashAlpha);
      ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    }

    if (this.showCanvasHud) {
      this.drawTopHud(ctx, snapshot);
      this.drawBannerAndPrompts(ctx, snapshot);
    }
  }

  private drawWorldScene(
    ctx: CanvasRenderingContext2D,
    snapshot: EngineSnapshot,
    playerPos: Vec2,
    squash: { scaleX: number; scaleY: number; angleRad: number },
    isRewinding: boolean,
  ): void {
    // 1. Matte alabaster floor + 128x128 grain + drafting grid + unified cast shadows
    ctx.drawImage(this.atlas.backdropCanvas, 0, 0);

    if (snapshot.coreCollected) {
      this.drawBreachBorder(ctx);
      this.drawBreachGuides(ctx, snapshot.arena.coreSpawn, snapshot.arena.exit);
    }

    // 2. Architectural Spawn & Exit markings
    this.drawSpawnBeacon(ctx, snapshot.arena.spawn);
    if (snapshot.phase === 'playing' && snapshot.launchCountdownRemainingS > 0) {
      this.drawLaunchSpawnRing(ctx, snapshot);
    }
    this.drawExitBeacon(ctx, snapshot.arena.exit, snapshot.coreCollected);

    // 3. Historical dotted ghost trails in Cloud9 Electric Blue with dark outlines
    for (let i = 0; i < snapshot.ghostTracks.length; i++) {
      this.drawDottedTrack(ctx, snapshot.ghostTracks[i]!.frames);
    }

    // 4. Ray-casted laser cones in Signal Crimson with animated 45° diagonal hazard-hatch pattern
    this.drawLaserCone(ctx, snapshot.turret.pos, snapshot.turret.angleDeg, snapshot.turret.conePolygon, false);
    for (const ghost of snapshot.ghosts) {
      this.drawLaserCone(
        ctx,
        ghost.pos,
        ghost.angleDeg,
        ghost.conePolygon,
        ghost.isWarmingUp || ghost.ghostDisabledRemainingS > 0,
      );
    }

    // 5. 2.5D Extruded charcoal vault walls & pillars (drawn above cones so roofs stay razor-sharp)
    ctx.drawImage(this.atlas.pillarsCanvas, 0, 0);

    // 6. Matte Gold Vault Core (large rotating octagon) & Risk Shards (small crisp diamonds)
    for (const item of snapshot.collectibles) {
      if (!item.collected) {
        this.drawCollectible(ctx, item);
      }
    }

    // 7. Central turret & past-self ghost drones
    this.drawTurret(ctx, snapshot.turret);
    const dashReady = snapshot.dashCooldownRemainingS === 0;
    for (const ghost of snapshot.ghosts) {
      this.drawGhost(ctx, ghost, dashReady);
    }

    // 8. Rewind scrubbing path OR Player ribbon + afterimages + dash ring + velocity-squashed actor
    if (isRewinding) {
      this.drawRewindSequence(ctx, snapshot);
    } else {
      this.ribbon.draw(ctx, PALETTE.blue, PALETTE.blueOutline);
      this.afterimages.draw(ctx, PLAYER_VISUAL_RADIUS);
      this.drawPlayer(
        ctx,
        playerPos,
        snapshot.playerAngleDeg,
        snapshot.phase === 'caught',
        snapshot.isDashing,
        snapshot.dashDir,
        snapshot.dashCooldownProgress,
        snapshot.lockOnProgress,
        squash,
      );
    }
    if (snapshot.rivalGhost) this.drawRivalGhost(ctx, snapshot.rivalGhost);

    // 9. Round 4 Full Breach 3s detonation cascade
    if (snapshot.phase === 'detonating') {
      this.drawDetonationCascade(ctx, snapshot);
    }

    // 10. Crisp geometric ink-cased particles
    this.shardDashRings.draw(ctx);
    this.particles.draw(ctx);

    // 11. Ghost label pills (clamped, disjoint, Swiss Brutalist style)
    this.drawGhostLabels(ctx, snapshot.ghosts, playerPos);
  }

  private blitChronosRewind(ctx: CanvasRenderingContext2D, snapshot: EngineSnapshot): void {
    const progress = snapshot.phase === 'hitstop' ? 0 : snapshot.rewindProgress;
    const intensity =
      snapshot.phase === 'hitstop' ? 0.65 : 0.25 + 0.75 * Math.sin(progress * Math.PI);
    const frameBucket = Math.floor(this.clockS * 30);

    // Base unshifted frame
    ctx.drawImage(this.atlas.frameCanvas, 0, 0);

    // Horizontal scanline slice-offsets scrubbing like analog tape
    for (let band = 0; band < REWIND_SLICE_COUNT; band++) {
      const n = hashBand(frameBucket, band);
      if (n < 0.38) continue;
      const sy = Math.floor(band * REWIND_SLICE_HEIGHT);
      const sh = Math.ceil(REWIND_SLICE_HEIGHT);
      const dx = Math.round(((n - 0.69) * 2.2) * 18 * intensity);
      if (dx === 0) continue;

      ctx.drawImage(
        this.atlas.frameCanvas,
        0,
        sy,
        WORLD_WIDTH,
        sh,
        dx,
        sy,
        WORLD_WIDTH,
        sh,
      );

      // Subtle 3px chromatic fringe ticks at displaced band edges (crisp daylight-safe tint)
      ctx.fillStyle = hexToRgba(PALETTE.crimson, 0.11 * intensity);
      ctx.fillRect(0, sy, WORLD_WIDTH, 2);
      ctx.fillStyle = hexToRgba(PALETTE.blue, 0.11 * intensity);
      ctx.fillRect(0, sy + sh - 2, WORLD_WIDTH, 2);
    }

    // Subtle crisp architectural scanline veil
    ctx.save();
    ctx.fillStyle = hexToRgba(PALETTE.ink, 0.055 * intensity);
    for (let y = 0; y < WORLD_HEIGHT; y += 6) {
      ctx.fillRect(0, y, WORLD_WIDTH, 1);
    }
    ctx.restore();

    // Subtle rewind border stamp
    ctx.save();
    ctx.strokeStyle = hexToRgba(PALETTE.blue, 0.7);
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, WORLD_WIDTH - 4, WORLD_HEIGHT - 4);
    ctx.restore();
  }

  private triggerFeedback(tier: FeedbackTier, isAttract: boolean, triggerStop: boolean): void {
    const spec = FEEDBACK_TIERS[tier];
    this.traumaCamera.addTrauma(isAttract ? spec.trauma * 0.35 : spec.trauma);
    if (triggerStop && !isAttract && spec.hitStopS > 0 && this.onHitStop) {
      this.onHitStop(spec.hitStopS);
    }
  }

  private consumeEvents(
    events: readonly SimulationEvent[],
    phase: EngineSnapshot['phase'],
    isAttract: boolean,
  ): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'graze':
          this.particles.spawnBurst(ev.pos.x, ev.pos.y, 12, PALETTE.gold, 240, 0.44);
          this.popups.spawn(ev.pos.x, ev.pos.y - 26, 'GRAZE +x1', PALETTE.gold, 0.72, PALETTE.ink);
          this.triggerFeedback('small', isAttract, false);
          break;
        case 'core_pickup':
          this.particles.spawnBurst(ev.pos.x, ev.pos.y, 22, PALETTE.gold, 290, 0.52);
          this.popups.spawn(ev.pos.x, ev.pos.y - 32, 'CORE SECURED', PALETTE.gold, 0.85, PALETTE.ink);
          this.hitstopFlashColor = PALETTE.goldLight;
          this.hitstopFlashAlpha = isAttract ? 0 : 0.14;
          this.triggerFeedback('breach', false, true);
          break;
        case 'shard_pickup':
          this.particles.spawnBurst(ev.pos.x, ev.pos.y, 14, PALETTE.gold, 240, 0.46);
          this.shardDashRings.spawn(ev.pos.x, ev.pos.y);
          this.popups.spawn(
            ev.pos.x,
            ev.pos.y - 26,
            `+${ev.points ?? 300} · DASH`,
            PALETTE.gold,
            0.78,
            PALETTE.ink,
          );
          this.triggerFeedback('small', isAttract, false);
          break;
        case 'dash_start': {
          const dashAng = Math.atan2(ev.dir.y, ev.dir.x);
          this.playerSquash.trigger(1.42, 0.7, dashAng, 0.22);
          this.particles.spawnBurst(ev.pos.x, ev.pos.y, 8, PALETTE.blue, 220, 0.28);
          this.triggerFeedback('small', isAttract, false);
          break;
        }
        case 'phase_graze':
          this.particles.spawnBurst(ev.pos.x, ev.pos.y, 18, PALETTE.blue, 280, 0.48);
          this.popups.spawn(
            ev.pos.x,
            ev.pos.y - 30,
            `PHASE GRAZE +${ev.points}`,
            PALETTE.blue,
            0.84,
            PALETTE.ink,
          );
          this.hitstopFlashColor = PALETTE.blue;
          this.hitstopFlashAlpha = isAttract ? 0 : 0.12;
          this.triggerFeedback('medium', isAttract, true);
          break;
        case 'shatter':
          this.particles.spawnBurst(ev.pos.x, ev.pos.y, 26, PALETTE.crimson, 320, 0.54);
          this.popups.spawn(ev.pos.x, ev.pos.y - 32, 'SHATTER', PALETTE.crimson, 0.9, PALETTE.white);
          this.hitstopFlashColor = PALETTE.crimson;
          this.hitstopFlashAlpha = 0.16;
          this.triggerFeedback('medium', false, true);
          break;
        case 'close_call':
          this.particles.spawnBurst(ev.pos.x, ev.pos.y, 20, PALETTE.crimson, 270, 0.46);
          this.popups.spawn(
            ev.pos.x,
            ev.pos.y - 32,
            `CLOSE CALL +${ev.points}`,
            PALETTE.crimson,
            0.86,
            PALETTE.white,
          );
          this.hitstopFlashColor = PALETTE.paper;
          this.hitstopFlashAlpha = isAttract ? 0 : 0.14;
          this.triggerFeedback('medium', isAttract, true);
          break;
        case 'round_clear':
          this.hitstopFlashColor = PALETTE.paper;
          this.hitstopFlashAlpha = isAttract ? 0 : 0.18;
          this.particles.spawnBurst(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, 18, PALETTE.blue, 200, 0.46);
          // Simulation natively enters its 45ms 'hitstop' phase on round_clear.
          this.triggerFeedback('large', isAttract, false);
          break;
        case 'rival_ahead':
          this.popups.spawn(ev.pos.x, ev.pos.y - 36, 'AHEAD OF #1', PALETTE.gold, 0.9, PALETTE.ink);
          break;
        case 'launch_tick':
          break;
        case 'launch_go':
          this.launchGoFlashRemainingS = LAUNCH_GO_DURATION_S;
          break;
        case 'rewind_start':
          this.ribbon.clear();
          this.afterimages.clear();
          break;
        case 'player_caught':
          this.hitstopFlashColor = PALETTE.crimson;
          this.hitstopFlashAlpha = isAttract ? 0 : 0.18;
          this.particles.spawnBurst(ev.pos.x, ev.pos.y, 32, PALETTE.crimson, 320, 0.62);
          this.triggerFeedback('large', isAttract, true);
          break;
        case 'detonation_tick':
          this.particles.spawnBurst(ev.pos.x, ev.pos.y, 18, PALETTE.gold, 340, 0.62);
          this.popups.spawn(
            ev.pos.x + ((ev.pointsAwarded % 90) - 45),
            ev.pos.y - 36,
            `+${ev.pointsAwarded}`,
            PALETTE.gold,
            0.76,
            PALETTE.ink,
          );
          this.triggerFeedback('small', isAttract, false);
          break;
        case 'full_breach':
          this.hitstopFlashColor = PALETTE.goldLight;
          this.hitstopFlashAlpha = isAttract ? 0 : 0.2;
          this.particles.spawnBurst(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, 42, PALETTE.gold, 380, 0.85);
          this.triggerFeedback('large', isAttract, false);
          break;
        case 'ghost_live':
          if (phase === 'playing') {
            this.triggerFeedback('small', isAttract, false);
          }
          break;
      }
    }
  }

  private drawLockOnVignette(ctx: CanvasRenderingContext2D, lockOnProgress: number): void {
    const p = Math.max(0, Math.min(1, lockOnProgress));
    ctx.save();
    ctx.globalAlpha = 0.22 + p * 0.78;
    ctx.drawImage(this.vignetteCanvas, 0, 0);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = hexToRgba(PALETTE.crimson, 0.35 + p * 0.6);
    ctx.lineWidth = 2 + p * 6;
    ctx.strokeRect(1, 1, WORLD_WIDTH - 2, WORLD_HEIGHT - 2);
    ctx.restore();
  }

  private drawSpawnBeacon(ctx: CanvasRenderingContext2D, pos: Vec2): void {
    ctx.save();
    ctx.strokeStyle = hexToRgba(PALETTE.blueOutline, 0.38);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 24, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = PALETTE.blue;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 32, this.clockS * 0.55, this.clockS * 0.55 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Architectural crosshair ticks
    ctx.strokeStyle = hexToRgba(PALETTE.ink, 0.32);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pos.x - 10, pos.y);
    ctx.lineTo(pos.x + 10, pos.y);
    ctx.moveTo(pos.x, pos.y - 10);
    ctx.lineTo(pos.x, pos.y + 10);
    ctx.stroke();

    ctx.fillStyle = PALETTE.blueOutline;
    ctx.font = `800 10px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('SPAWN', pos.x, pos.y + 38);
    ctx.restore();
  }

  private drawLaunchSpawnRing(ctx: CanvasRenderingContext2D, snapshot: EngineSnapshot): void {
    const remaining = snapshot.launchCountdownRemainingS;
    if (remaining <= 0) return;
    const { x, y } = snapshot.arena.spawn;
    const progress = 1 - Math.max(0, Math.min(1, remaining / LAUNCH_COUNTDOWN_S));
    const beat = Math.min(3, Math.max(1, Math.ceil((remaining - 1e-9) / LAUNCH_COUNTDOWN_BEAT_S)));
    const beatElapsed = beat * LAUNCH_COUNTDOWN_BEAT_S - remaining;
    const beatFrac = Math.max(0, Math.min(1, beatElapsed / LAUNCH_COUNTDOWN_BEAT_S));
    const outerR = 124 - 92 * progress;
    const pulseR = 96 - 64 * beatFrac;
    const accent = beat === 3 ? PALETTE.blue : beat === 2 ? PALETTE.gold : PALETTE.crimson;

    ctx.save();
    ctx.strokeStyle = hexToRgba(accent, 0.34);
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(x, y, pulseR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = accent;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(x, y, outerR, 0, Math.PI * 2);
    ctx.stroke();

    const bracketR = outerR + 8;
    const arm = 12;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2.4;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const cx = x + sx * bracketR * 0.72;
        const cy = y + sy * bracketR * 0.72;
        ctx.beginPath();
        ctx.moveTo(cx - sx * arm, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy - sy * arm);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawLaunchCountdown(ctx: CanvasRenderingContext2D, snapshot: EngineSnapshot): void {
    if (snapshot.phase !== 'playing') return;
    const cx = WORLD_WIDTH / 2;
    const cy = WORLD_HEIGHT / 2;
    const remaining = snapshot.launchCountdownRemainingS;

    if (remaining > 0) {
      const beat = Math.min(3, Math.max(1, Math.ceil((remaining - 1e-9) / LAUNCH_COUNTDOWN_BEAT_S)));
      const beatElapsed = beat * LAUNCH_COUNTDOWN_BEAT_S - remaining;
      const beatFrac = Math.max(0, Math.min(1, beatElapsed / LAUNCH_COUNTDOWN_BEAT_S));
      const accent = beat === 3 ? PALETTE.blue : beat === 2 ? PALETTE.gold : PALETTE.crimson;
      const scale = this.prefersReducedMotion
        ? 1
        : 1 + 0.14 * (1 - easeOutCubic(Math.min(1, beatFrac * 2.5)));
      const progressFrac = Math.max(0, Math.min(1, remaining / LAUNCH_COUNTDOWN_S));
      const cardW = 172;
      const cardH = 136;

      ctx.save();
      ctx.translate(cx, cy - 12);
      ctx.scale(scale, scale);

      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(-cardW / 2 + 6, -cardH / 2 + 6, cardW, cardH);
      ctx.fillStyle = PALETTE.paper;
      ctx.fillRect(-cardW / 2, -cardH / 2, cardW, cardH);
      ctx.fillStyle = accent;
      ctx.fillRect(-cardW / 2, -cardH / 2, cardW, 10);
      ctx.fillStyle = accent;
      ctx.fillRect(-cardW / 2, cardH / 2 - 7, cardW * progressFrac, 7);
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 3;
      ctx.strokeRect(-cardW / 2, -cardH / 2, cardW, cardH);

      ctx.font = `900 84px ${MONO_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = PALETTE.ink;
      ctx.fillText(String(beat), 0, 4);
      ctx.restore();

      const caption = 'MOVE TO START';
      ctx.save();
      ctx.font = `800 13px ${MONO_FONT}`;
      const capW = Math.ceil(ctx.measureText(caption).width) + 22;
      const capH = 26;
      const capY = cy + cardH / 2 + 6;
      ctx.fillStyle = hexToRgba(PALETTE.paper, 0.92);
      ctx.fillRect(cx - capW / 2, capY, capW, capH);
      ctx.strokeStyle = hexToRgba(PALETTE.ink, 0.25);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx - capW / 2, capY, capW, capH);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = hexToRgba(PALETTE.ink, 0.68);
      ctx.fillText(caption, cx, capY + capH / 2 + 0.5);
      ctx.restore();
      return;
    }

    if (this.launchGoFlashRemainingS > 0) {
      const t = 1 - Math.max(0, Math.min(1, this.launchGoFlashRemainingS / LAUNCH_GO_DURATION_S));
      const alpha = Math.max(0, 1 - t);
      const scale = this.prefersReducedMotion ? 1 : 1 + 0.1 * easeOutCubic(t);
      const label = 'BREACH // GO';
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(cx, cy - 12);
      ctx.scale(scale, scale);
      ctx.font = `900 40px ${MONO_FONT}`;
      const w = Math.max(260, Math.ceil(ctx.measureText(label).width) + 48);
      const h = 68;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(-w / 2 + 5, -h / 2 + 5, w, h);
      ctx.fillStyle = PALETTE.paper;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = PALETTE.blue;
      ctx.fillRect(-w / 2, -h / 2, 10, h);
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 3;
      ctx.strokeRect(-w / 2, -h / 2, w, h);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = PALETTE.ink;
      ctx.fillText(label, 4, 2);
      ctx.restore();
    }
  }

  private drawBreachBorder(ctx: CanvasRenderingContext2D): void {
    const pulse = this.prefersReducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(this.clockS * 4.2);
    ctx.save();
    ctx.globalAlpha = 0.24 + pulse * 0.14;
    ctx.strokeStyle = BREACH_CRIMSON;
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, WORLD_WIDTH - 16, WORLD_HEIGHT - 16);
    ctx.restore();
  }

  private drawBreachGuides(ctx: CanvasRenderingContext2D, origin: Vec2, exit: Vec2): void {
    const dx = exit.x - origin.x;
    const dy = exit.y - origin.y;
    const length = Math.hypot(dx, dy);
    if (length === 0) return;
    const dirX = dx / length;
    const dirY = dy / length;
    const travel = this.prefersReducedMotion ? 0 : (this.clockS * 34) % 54;
    const pulse = this.prefersReducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(this.clockS * 4.2);

    ctx.save();
    ctx.globalAlpha = 0.22 + pulse * 0.12;
    ctx.strokeStyle = BREACH_CRIMSON;
    ctx.lineWidth = 2;
    for (let distance = 24 + travel; distance < length - 18; distance += 54) {
      const x = origin.x + dirX * distance;
      const y = origin.y + dirY * distance;
      const tipX = x + dirX * 12;
      const tipY = y + dirY * 12;
      const backX = x - dirX * 6;
      const backY = y - dirY * 6;
      const sideX = dirY * 9;
      const sideY = -dirX * 9;
      ctx.beginPath();
      ctx.moveTo(backX + sideX, backY + sideY);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(backX - sideX, backY - sideY);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawExitBeacon(ctx: CanvasRenderingContext2D, pos: Vec2, unlocked: boolean): void {
    const pulse = 0.5 + 0.5 * Math.sin(this.clockS * 6.5);

    ctx.save();
    ctx.translate(pos.x, pos.y);

    if (unlocked) {
      ctx.fillStyle = PALETTE.wallShadow;
      ctx.beginPath();
      ctx.arc(4, 5, 32 + pulse * 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = hexToRgba(PALETTE.gold, 0.24 + pulse * 0.14);
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 32 + pulse * 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, 27 + pulse * 3, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = hexToRgba(PALETTE.ink, 0.34);
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, 30, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Rotating square/diamond gate emblem
    ctx.rotate(this.clockS * (unlocked ? 1.8 : 0.3));
    const r = 16;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r, 0);
    ctx.closePath();
    if (unlocked) {
      ctx.fillStyle = PALETTE.gold;
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.strokeStyle = hexToRgba(PALETTE.ink, 0.32);
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.font = `900 11px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    if (unlocked) {
      const labelW = 76;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(pos.x - labelW / 2 + 2, pos.y + 40 + 2, labelW, 18);
      ctx.fillStyle = PALETTE.gold;
      ctx.fillRect(pos.x - labelW / 2, pos.y + 40, labelW, 18);
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.8;
      ctx.strokeRect(pos.x - labelW / 2, pos.y + 40, labelW, 18);
      ctx.fillStyle = PALETTE.ink;
      ctx.textBaseline = 'middle';
      ctx.fillText('EXIT LIVE', pos.x, pos.y + 49.5);
    } else {
      ctx.fillStyle = hexToRgba(PALETTE.ink, 0.45);
      ctx.fillText('EXIT LOCKED', pos.x, pos.y + 40);
    }
    ctx.restore();
  }

  private drawDottedTrack(ctx: CanvasRenderingContext2D, frames: readonly GhostTuple[]): void {
    if (frames.length < 2) return;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(frames[0]![0], frames[0]![1]);
    for (let i = 3; i < frames.length; i += 3) {
      ctx.lineTo(frames[i]![0], frames[i]![1]);
    }
    const last = frames[frames.length - 1]!;
    ctx.lineTo(last[0], last[1]);

    // Crisp #0A2538 backing dash + Cloud9 Electric Blue core dash
    ctx.setLineDash([6, 8]);
    ctx.lineCap = 'butt';
    ctx.strokeStyle = hexToRgba(PALETTE.blueOutline, 0.34);
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.strokeStyle = hexToRgba(PALETTE.blue, 0.72);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawRivalGhost(ctx: CanvasRenderingContext2D, rival: RivalGhostSnapshot): void {
    const { x, y } = rival.pos;
    ctx.save();
    ctx.globalAlpha = rival.alpha;

    if (rival.finished) {
      ctx.strokeStyle = '#D99200';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 7, y);
      ctx.lineTo(x - 2, y + 5);
      ctx.lineTo(x + 8, y - 6);
      ctx.stroke();
      ctx.fillStyle = '#D99200';
      ctx.font = `800 9px ${MONO_FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('FIN', x + 12, y);
      ctx.restore();
      return;
    }

    const frames = rival.track.frames;
    const frameIndex = Math.min(
      frames.length - 1,
      Math.floor((rival.elapsedS / rival.track.durationS) * Math.max(0, frames.length - 1)),
    );
    const startIndex = Math.max(0, frameIndex - 18);
    if (frameIndex >= startIndex) {
      ctx.beginPath();
      ctx.moveTo(frames[startIndex]![0], frames[startIndex]![1]);
      for (let i = startIndex + 1; i <= frameIndex; i++) {
        ctx.lineTo(frames[i]![0], frames[i]![1]);
      }
      ctx.lineTo(x, y);
      ctx.setLineDash([3, 5]);
      ctx.strokeStyle = 'rgba(217, 146, 0, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.beginPath();
    ctx.moveTo(x, y - 10);
    ctx.lineTo(x + 10, y);
    ctx.lineTo(x, y + 10);
    ctx.lineTo(x - 10, y);
    ctx.closePath();
    ctx.strokeStyle = '#D99200';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    const tagX = Math.max(30, Math.min(WORLD_WIDTH - 30, x));
    const tagY = y < 34 ? y + 22 : y - 22;
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath();
    ctx.roundRect(tagX - 28, tagY - 9, 56, 18, 9);
    ctx.fill();
    ctx.fillStyle = PALETTE.goldLight;
    ctx.font = `800 12px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`#1 ${rival.initials}`, tagX, tagY);
    ctx.restore();
  }

  private drawLaserCone(
    ctx: CanvasRenderingContext2D,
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
      ctx.fillStyle = hexToRgba(PALETTE.crimson, 0.045);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(PALETTE.crimson, 0.55);
      ctx.lineWidth = 1.6;
      ctx.setLineDash([7, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      return;
    }

    const hatchShift = (this.clockS * 34) % HATCH_TILE_SIZE;

    // Clipped 60° wall-occluded graze cone with animated 45° diagonal hatch pattern
    ctx.save();
    tracePolygon(ctx);
    ctx.clip();

    ctx.save();
    ctx.translate(hatchShift, hatchShift);
    ctx.fillStyle = this.atlas.grazeHatchPattern ?? hexToRgba(PALETTE.crimson, 0.14);
    ctx.fillRect(
      origin.x - CONE_RANGE_PX - HATCH_TILE_SIZE,
      origin.y - CONE_RANGE_PX - HATCH_TILE_SIZE,
      (CONE_RANGE_PX + HATCH_TILE_SIZE) * 2,
      (CONE_RANGE_PX + HATCH_TILE_SIZE) * 2,
    );
    ctx.restore();

    // Inner 42° lethal core wedge with bold animated hazard-hatch pattern
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(origin.x, origin.y);
    ctx.arc(origin.x, origin.y, CONE_RANGE_PX + 20, facingRad - LETHAL_HALF_RAD, facingRad + LETHAL_HALF_RAD);
    ctx.closePath();
    ctx.clip();

    ctx.save();
    ctx.translate(hatchShift, -hatchShift * 0.5);
    ctx.fillStyle = this.atlas.lethalHatchPattern ?? hexToRgba(PALETTE.crimson, 0.34);
    ctx.fillRect(
      origin.x - CONE_RANGE_PX - HATCH_TILE_SIZE,
      origin.y - CONE_RANGE_PX - HATCH_TILE_SIZE,
      (CONE_RANGE_PX + HATCH_TILE_SIZE) * 2,
      (CONE_RANGE_PX + HATCH_TILE_SIZE) * 2,
    );
    ctx.restore();
    ctx.restore();

    // Architectural range arcs & centerline inside cone
    ctx.strokeStyle = hexToRgba(PALETTE.crimson, 0.28);
    ctx.lineWidth = 1;
    for (let r = 85; r <= CONE_RANGE_PX; r += 85) {
      ctx.beginPath();
      ctx.arc(origin.x, origin.y, r, facingRad - VISUAL_HALF_RAD, facingRad + VISUAL_HALF_RAD);
      ctx.stroke();
    }

    ctx.setLineDash([5, 6]);
    ctx.beginPath();
    ctx.moveTo(origin.x, origin.y);
    ctx.lineTo(
      origin.x + Math.cos(facingRad) * CONE_RANGE_PX,
      origin.y + Math.sin(facingRad) * CONE_RANGE_PX,
    );
    ctx.stroke();
    ctx.setLineDash([]);

    // Distinct 42° lethal boundary rails
    ctx.strokeStyle = hexToRgba(PALETTE.crimson, 0.78);
    ctx.lineWidth = 1.4;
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

    // Razor-sharp outer 60° ray-cast polygon border (zero bleed across walls)
    ctx.save();
    tracePolygon(ctx);
    ctx.strokeStyle = PALETTE.crimson;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  private traceOctagon(ctx: CanvasRenderingContext2D, radius: number): void {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const px = Math.cos(a) * radius;
      const py = Math.sin(a) * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  private drawCollectible(ctx: CanvasRenderingContext2D, item: CollectibleEntity): void {
    const { x, y } = item.pos;
    const isCore = item.kind === 'core';
    const pulse = 0.5 + 0.5 * Math.sin(this.clockS * (isCore ? 4.2 : 5.4));

    if (isCore) {
      // Large rotating Matte Gold Octagon Vault Core
      const r = 22 + pulse * 1.6;
      const rot = this.clockS * 0.75;

      // Hard-edge offset contact shadow
      ctx.save();
      ctx.translate(x + 5, y + 7);
      ctx.rotate(rot);
      this.traceOctagon(ctx, r);
      ctx.fillStyle = PALETTE.wallShadow;
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(x, y);

      // Orbiting architectural target brackets
      ctx.save();
      ctx.rotate(-this.clockS * 0.9);
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2;
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2;
        ctx.beginPath();
        ctx.arc(0, 0, 31, a - 0.22, a + 0.22);
        ctx.stroke();
      }
      ctx.restore();

      // Main rotating octagon body
      ctx.save();
      ctx.rotate(rot);
      this.traceOctagon(ctx, r);
      ctx.fillStyle = PALETTE.gold;
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2.6;
      ctx.stroke();

      // Counter-rotating inner bright facet octagon
      ctx.rotate(-rot * 2.1);
      this.traceOctagon(ctx, r * 0.58);
      ctx.fillStyle = PALETTE.goldLight;
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();

      // Crisp center rivet
      ctx.fillStyle = PALETTE.white;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // High-contrast stencil label pill
      const bw = 48;
      const bh = 18;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(-bw / 2 + 2, 34 + 2, bw, bh);
      ctx.fillStyle = PALETTE.paper;
      ctx.fillRect(-bw / 2, 34, bw, bh);
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.8;
      ctx.strokeRect(-bw / 2, 34, bw, bh);
      ctx.fillStyle = PALETTE.ink;
      ctx.font = `900 11px ${MONO_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('CORE', 0, 43.5);
      ctx.restore();
    } else {
      // Small crisp Matte Gold Diamond Risk Shard
      const r = 12.5 + pulse * 1.2;
      const rot = this.clockS * 1.6;

      ctx.save();
      ctx.translate(x + 3.5, y + 5);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.72, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.72, 0);
      ctx.closePath();
      ctx.fillStyle = PALETTE.wallShadow;
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.72, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.72, 0);
      ctx.closePath();
      ctx.fillStyle = PALETTE.gold;
      ctx.fill();

      // Crisp upper-left lighter facet
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(-r * 0.72, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = PALETTE.goldLight;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.72, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.72, 0);
      ctx.closePath();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.font = `900 11px ${MONO_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = PALETTE.ink;
      ctx.fillText('+x1', x, y + 17);
      ctx.restore();
    }
  }

  private drawTurret(ctx: CanvasRenderingContext2D, turret: TurretState): void {
    const { x, y } = turret.pos;
    const rad = (turret.angleDeg * Math.PI) / 180;

    // Hard-edge offset shadow
    ctx.save();
    ctx.translate(x + 5, y + 7);
    this.traceOctagon(ctx, 21);
    ctx.fillStyle = PALETTE.wallShadow;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(x, y);

    // Charcoal octagonal tactical plinth
    this.traceOctagon(ctx, 21);
    ctx.fillStyle = PALETTE.wall;
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    this.traceOctagon(ctx, 15);
    ctx.fillStyle = PALETTE.wallSide;
    ctx.fill();

    // Rotating twin-rail crimson emitter
    ctx.rotate(rad);
    ctx.fillStyle = PALETTE.crimson;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1.6;
    ctx.fillRect(-3, -8.5, 22, 5.5);
    ctx.strokeRect(-3, -8.5, 22, 5.5);
    ctx.fillRect(-3, 3, 22, 5.5);
    ctx.strokeRect(-3, 3, 22, 5.5);

    ctx.fillStyle = PALETTE.white;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawGhostDroneShape(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    angleDeg: number,
    wireframe: boolean,
    bodyHex: string = PALETTE.blue,
    outlineHex: string = PALETTE.blueOutline,
    eyeHex: string | undefined = wireframe ? undefined : PALETTE.crimson,
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((angleDeg * Math.PI) / 180);

    ctx.beginPath();
    ctx.moveTo(16, 0);
    ctx.lineTo(-4, -13);
    ctx.lineTo(-14, -9);
    ctx.lineTo(-9, 0);
    ctx.lineTo(-14, 9);
    ctx.lineTo(-4, 13);
    ctx.closePath();

    if (wireframe) {
      ctx.fillStyle = hexToRgba(bodyHex, 0.14);
      ctx.fill();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = outlineHex;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.fillStyle = bodyHex;
      ctx.fill();
      ctx.strokeStyle = outlineHex;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    if (eyeHex) {
      // Hostile Signal Crimson forward sensor visor
      ctx.fillStyle = eyeHex;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(-1, -5);
      ctx.lineTo(-4.5, 0);
      ctx.lineTo(-1, 5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawGhost(ctx: CanvasRenderingContext2D, ghost: ActiveGhost, dashReady = false): void {
    const { x, y } = ghost.pos;
    const disabled = ghost.ghostDisabledRemainingS > 0;
    const rebooting = isRebooting(ghost);
    const progress = Math.max(0, 1 - ghost.ghostDisabledRemainingS / REBOOT_S);
    const pulse = this.prefersReducedMotion ? 1 : 0.7 + 0.3 * Math.cos(progress * 4 * Math.PI);

    if (!ghost.isWarmingUp && !disabled && !ghost.shatteredThisRound && dashReady) {
      const facingRad = (ghost.angleDeg * Math.PI) / 180;
      const frontArcRad = (21 * Math.PI) / 180;
      ctx.save();
      ctx.strokeStyle = hexToRgba(PALETTE.blue, 0.52);
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(x, y, 26, facingRad + frontArcRad, facingRad + Math.PI * 2 - frontArcRad);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    if (!ghost.isWarmingUp && !disabled) {
      ctx.save();
      ctx.translate(x + 4.5, y + 6.5);
      ctx.rotate((ghost.angleDeg * Math.PI) / 180);
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(-4, -13);
      ctx.lineTo(-14, -9);
      ctx.lineTo(-9, 0);
      ctx.lineTo(-14, 9);
      ctx.lineTo(-4, 13);
      ctx.closePath();
      ctx.fillStyle = PALETTE.wallShadow;
      ctx.fill();
      ctx.restore();
    }

    if (ghost.isDashing && !ghost.isWarmingUp && !disabled) {
      const dx = x - ghost.prevPos.x;
      const dy = y - ghost.prevPos.y;
      const len = Math.hypot(dx, dy);
      const ux = len > 0.01 ? dx / len : Math.cos((ghost.angleDeg * Math.PI) / 180);
      const uy = len > 0.01 ? dy / len : Math.sin((ghost.angleDeg * Math.PI) / 180);
      for (let i = 3; i >= 1; i--) {
        ctx.save();
        ctx.globalAlpha = 0.42 - i * 0.1;
        this.drawGhostDroneShape(
          ctx,
          x - ux * i * 12,
          y - uy * i * 12,
          ghost.angleDeg,
          true,
          PALETTE.blue,
          PALETTE.blueOutline,
        );
        ctx.restore();
      }
    }

    this.drawGhostDroneShape(
      ctx,
      x,
      y,
      ghost.angleDeg,
      ghost.isWarmingUp || disabled,
      PALETTE.blue,
      PALETTE.blueOutline,
      rebooting ? hexToRgba(PALETTE.crimson, pulse) : undefined,
    );

    if (disabled && !rebooting) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((ghost.angleDeg * Math.PI) / 180);
      ctx.strokeStyle = hexToRgba(PALETTE.crimson, 0.85);
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.moveTo(-7, -7);
      ctx.lineTo(7, 7);
      ctx.moveTo(7, -7);
      ctx.lineTo(-7, 7);
      ctx.stroke();
      ctx.restore();
    }

    if (ghost.isWarmingUp || rebooting) {
      const frac = rebooting ? progress : Math.max(0, Math.min(1, ghost.warmupRemainingS / GHOST_WARMUP_S));
      ctx.save();
      ctx.strokeStyle = hexToRgba(PALETTE.crimson, 0.25);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y, 22, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = PALETTE.crimson;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawGhostLabels(
    ctx: CanvasRenderingContext2D,
    ghosts: readonly ActiveGhost[],
    playerPos: Vec2,
  ): void {
    if (ghosts.length === 0) return;
    ctx.save();
    ctx.font = `800 ${GHOST_PILL_FONT_PX}px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labels = ghosts.map(ghost => ghost.ghostDisabledRemainingS > 0
      ? { ...ghost, status: isRebooting(ghost) ? 'REBOOT' : 'OFFLINE' }
      : ghost);
    const layouts = layoutGhostLabelPills(labels, playerPos, (text) => ctx.measureText(text).width);
    for (let i = 0; i < layouts.length; i++) {
      const pill = layouts[i]!;
      const ghost = ghosts[i]!;

      // Hard-edge offset shadow
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(pill.x + 2, pill.y + 2, pill.w, pill.h);

      ctx.fillStyle = PALETTE.paper;
      ctx.fillRect(pill.x, pill.y, pill.w, pill.h);
      ctx.strokeStyle = ghost.isWarmingUp ? hexToRgba(PALETTE.crimson, 0.65) : PALETTE.crimson;
      ctx.lineWidth = 2;
      ctx.strokeRect(pill.x, pill.y, pill.w, pill.h);

      ctx.fillStyle = ghost.isWarmingUp ? hexToRgba(PALETTE.crimson, 0.85) : PALETTE.ink;
      ctx.fillText(pill.text, pill.x + pill.w / 2, pill.y + pill.h / 2 + 0.5);
    }
    ctx.restore();
  }

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    pos: Vec2,
    angleDeg: number,
    caught: boolean,
    isDashing: boolean,
    dashDir: Vec2,
    dashCooldownProgress: number,
    lockOnProgress: number,
    squash: { scaleX: number; scaleY: number; angleRad: number },
  ): void {
    const r = PLAYER_VISUAL_RADIUS;
    const bodyColor = caught ? PALETTE.crimson : PALETTE.blue;
    const outlineColor = caught ? PALETTE.ink : PALETTE.blueOutline;

    // Immediate trailing dash afterimages aligned along dashDir
    if (isDashing && !caught) {
      const dashAng = Math.atan2(dashDir.y, dashDir.x);
      for (let i = 3; i >= 1; i--) {
        ctx.save();
        ctx.globalAlpha = 0.44 - i * 0.1;
        ctx.translate(pos.x - dashDir.x * i * 13, pos.y - dashDir.y * i * 13);
        ctx.rotate(dashAng);
        ctx.scale(1.36, 0.72);
        ctx.rotate((angleDeg * Math.PI) / 180 - dashAng);
        ctx.beginPath();
        ctx.moveTo(r + 3, 0);
        ctx.lineTo(0, -r * 0.85);
        ctx.lineTo(-r + 2, 0);
        ctx.lineTo(0, r * 0.85);
        ctx.closePath();
        ctx.fillStyle = PALETTE.blue;
        ctx.fill();
        ctx.strokeStyle = PALETTE.blueOutline;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
    }

    // Compact radial dash-ready indicator around the player
    if (!caught) {
      const charge = Math.max(0, Math.min(1, dashCooldownProgress));
      const ringR = 25 + this.dashReadyPulse * 5;
      ctx.save();
      ctx.translate(pos.x, pos.y);
      if (charge < 1) {
        ctx.strokeStyle = hexToRgba(PALETTE.blueOutline, 0.2);
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = PALETTE.blue;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(0, 0, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * charge);
        ctx.stroke();
      } else if (!isDashing) {
        ctx.strokeStyle = hexToRgba(PALETTE.blue, 0.45 + this.dashReadyPulse * 0.5);
        ctx.lineWidth = 2 + this.dashReadyPulse * 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, Math.PI * 2);
        ctx.stroke();

        // Compact cardinal dash-ready ticks
        ctx.strokeStyle = PALETTE.blueOutline;
        ctx.lineWidth = 1.8;
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * (ringR - 2.5), Math.sin(a) * (ringR - 2.5));
          ctx.lineTo(Math.cos(a) * (ringR + 3), Math.sin(a) * (ringR + 3));
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 120ms Lock-On tightening crimson reticle around the player
    if (lockOnProgress > 0 && !caught && !isDashing) {
      const p = Math.max(0, Math.min(1, lockOnProgress));
      const ringR = 46 - p * 24;
      ctx.save();
      ctx.translate(pos.x, pos.y);

      ctx.strokeStyle = hexToRgba(PALETTE.crimson, 0.34 + p * 0.46);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, ringR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = PALETTE.crimson;
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.arc(0, 0, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
      ctx.stroke();

      // Tightening cardinal reticle crosshair ticks
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + p * 0.45;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (ringR - 6), Math.sin(a) * (ringR - 6));
        ctx.lineTo(Math.cos(a) * (ringR + 7), Math.sin(a) * (ringR + 7));
        ctx.stroke();
      }
      ctx.restore();
    }

    const useSquash = squash.scaleX !== 1 || squash.scaleY !== 1;
    const facingRad = (angleDeg * Math.PI) / 180;

    // Hard-edge ground contact shadow
    ctx.save();
    ctx.translate(pos.x + 5, pos.y + 7);
    if (useSquash) {
      ctx.rotate(squash.angleRad);
      ctx.scale(squash.scaleX, squash.scaleY);
      ctx.rotate(facingRad - squash.angleRad);
    } else {
      ctx.rotate(facingRad);
    }
    ctx.beginPath();
    ctx.moveTo(r + 3, 0);
    ctx.lineTo(0, -r * 0.85);
    ctx.lineTo(-r + 2, 0);
    ctx.lineTo(0, r * 0.85);
    ctx.closePath();
    ctx.fillStyle = PALETTE.wallShadow;
    ctx.fill();
    ctx.restore();

    // Main player diamond actor with velocity-aligned squash-and-stretch
    ctx.save();
    ctx.translate(pos.x, pos.y);
    if (useSquash) {
      ctx.rotate(squash.angleRad);
      ctx.scale(squash.scaleX, squash.scaleY);
      ctx.rotate(facingRad - squash.angleRad);
    } else {
      ctx.rotate(facingRad);
    }

    ctx.beginPath();
    ctx.moveTo(r + 3, 0);
    ctx.lineTo(0, -r * 0.85);
    ctx.lineTo(-r + 2, 0);
    ctx.lineTo(0, r * 0.85);
    ctx.closePath();
    ctx.fillStyle = isDashing ? PALETTE.white : bodyColor;
    ctx.fill();
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = isDashing ? 3.2 : 2.8;
    ctx.stroke();

    // Inner bright crisp facet core
    ctx.beginPath();
    ctx.moveTo(r * 0.56, 0);
    ctx.lineTo(0, -r * 0.45);
    ctx.lineTo(-r * 0.42, 0);
    ctx.lineTo(0, r * 0.45);
    ctx.closePath();
    ctx.fillStyle = isDashing ? PALETTE.blue : PALETTE.white;
    ctx.fill();
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  private drawRewindSequence(ctx: CanvasRenderingContext2D, snapshot: EngineSnapshot): void {
    const path = snapshot.rewindPath;
    if (path.length < 2) return;

    const progress = snapshot.phase === 'hitstop' ? 0 : snapshot.rewindProgress;
    const head = sampleRewindPath(path, progress);

    const tracePathSegment = (
      startIdx: number,
      endIdx: number,
      includeHeadFirst: boolean,
      includeHeadLast: boolean,
    ): void => {
      ctx.beginPath();
      if (includeHeadFirst) {
        ctx.moveTo(head.pos.x, head.pos.y);
        for (let i = startIdx; i <= endIdx; i++) {
          ctx.lineTo(path[i]![0], path[i]![1]);
        }
      } else {
        ctx.moveTo(path[startIdx]![0], path[startIdx]![1]);
        for (let i = startIdx + 1; i <= endIdx; i++) {
          ctx.lineTo(path[i]![0], path[i]![1]);
        }
        if (includeHeadLast) {
          ctx.lineTo(head.pos.x, head.pos.y);
        }
      }
    };

    // Subtle 3px RGB chromatic split trails around rewinding vector path
    const channels: ReadonlyArray<{ dx: number; color: string; alpha: number }> = [
      { dx: -CHROMA_SPLIT_PX, color: PALETTE.crimson, alpha: 0.45 },
      { dx: 0, color: '#16A34A', alpha: 0.28 },
      { dx: CHROMA_SPLIT_PX, color: PALETTE.blue, alpha: 0.45 },
    ];

    if (head.headIndex >= 1) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const ch of channels) {
        ctx.save();
        ctx.translate(ch.dx, 0);
        tracePathSegment(0, head.headIndex, false, true);
        ctx.strokeStyle = hexToRgba(ch.color, ch.alpha);
        ctx.lineWidth = 7;
        ctx.stroke();
        ctx.restore();
      }
      tracePathSegment(0, head.headIndex, false, true);
      ctx.strokeStyle = PALETTE.blueOutline;
      ctx.lineWidth = 9;
      ctx.stroke();
      ctx.strokeStyle = PALETTE.blue;
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.restore();
    }

    // Rewound segment morphed into crimson threat path
    if (head.headIndex < path.length - 1) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const ch of channels) {
        ctx.save();
        ctx.translate(ch.dx, 0);
        tracePathSegment(head.headIndex + 1, path.length - 1, true, false);
        ctx.strokeStyle = hexToRgba(ch.color, ch.alpha * 0.85);
        ctx.lineWidth = 5.5;
        ctx.stroke();
        ctx.restore();
      }
      tracePathSegment(head.headIndex + 1, path.length - 1, true, false);
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 6.5;
      ctx.stroke();
      ctx.strokeStyle = PALETTE.crimson;
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.restore();
    }

    // Animated <<< rewind chevrons marching along recorded path
    ctx.save();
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
      ctx.fillStyle = PALETTE.ink;
      ctx.fillText('>>>', 1, 1);
      ctx.fillStyle = i <= head.headIndex ? PALETTE.blue : PALETTE.crimson;
      ctx.fillText('>>>', 0, 0);
      ctx.restore();
    }
    ctx.restore();

    // 3px RGB chromatic split around morphing rewind head drone
    ctx.save();
    ctx.globalAlpha = 0.42;
    this.drawGhostDroneShape(
      ctx,
      head.pos.x - CHROMA_SPLIT_PX,
      head.pos.y,
      head.angleDeg + 180,
      false,
      PALETTE.crimson,
      PALETTE.crimson,
      PALETTE.white,
    );
    this.drawGhostDroneShape(
      ctx,
      head.pos.x + CHROMA_SPLIT_PX,
      head.pos.y,
      head.angleDeg + 180,
      false,
      PALETTE.blue,
      PALETTE.blue,
      PALETTE.white,
    );
    ctx.restore();

    this.drawGhostDroneShape(
      ctx,
      head.pos.x,
      head.pos.y,
      head.angleDeg + 180,
      false,
      PALETTE.blue,
      PALETTE.blueOutline,
      PALETTE.crimson,
    );

    // Brutalist Swiss rewind badge above scrubbing head
    const tag = `GHOST 0${snapshot.round} // REWIND`;
    ctx.save();
    ctx.font = `900 12px ${MONO_FONT}`;
    const tw = ctx.measureText(tag).width + 16;
    const th = 22;
    const tx = Math.max(8, Math.min(WORLD_WIDTH - tw - 8, head.pos.x - tw / 2));
    const ty = Math.max(8, head.pos.y - 42);
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(tx + 2, ty + 2, tw, th);
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(tx, ty, tw, th);
    ctx.strokeStyle = PALETTE.crimson;
    ctx.lineWidth = 2;
    ctx.strokeRect(tx, ty, tw, th);
    ctx.fillStyle = PALETTE.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, tx + tw / 2, ty + th / 2 + 0.5);
    ctx.restore();
  }

  private drawDetonationCascade(ctx: CanvasRenderingContext2D, snapshot: EngineSnapshot): void {
    const p = snapshot.detonationProgress;
    const center = snapshot.arena.turretOrigin;

    ctx.save();
    for (let ring = 0; ring < 3; ring++) {
      const phase = (p * 2.5 + ring * 0.33) % 1;
      const radius = 30 + phase * 620;
      const alpha = (1 - phase) * 0.85;
      ctx.strokeStyle = hexToRgba(PALETTE.ink, alpha * 0.35);
      ctx.lineWidth = 6 - phase * 3;
      ctx.beginPath();
      ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = hexToRgba(PALETTE.gold, alpha);
      ctx.lineWidth = 3.2 - phase * 1.5;
      ctx.beginPath();
      ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const item of snapshot.collectibles) {
      if (item.kind !== 'shard' || item.collected) continue;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(item.pos.x, item.pos.y);
      ctx.lineTo(center.x, center.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawTopHud(ctx: CanvasRenderingContext2D, snapshot: EngineSnapshot): void {
    ctx.save();
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(0, 0, WORLD_WIDTH, 78);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 78);
    ctx.lineTo(WORLD_WIDTH, 78);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `900 24px ${MONO_FONT}`;
    ctx.fillText('MIRROR BREACH', 26, 30);
    ctx.fillStyle = hexToRgba(PALETTE.ink, 0.72);
    ctx.font = `700 13px ${MONO_FONT}`;
    ctx.fillText(`ROUND ${snapshot.round}/${TOTAL_ROUNDS}  ·  SEED ${snapshot.seedKey}`, 26, 56);

    const podW = 240;
    const podX = (WORLD_WIDTH - podW) / 2;
    const urgent = snapshot.roundTimeRemainingS <= 4.0 && snapshot.phase === 'playing';
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(podX + 3, 15, podW, 54);
    ctx.fillStyle = urgent ? PALETTE.crimson : PALETTE.floor;
    ctx.fillRect(podX, 12, podW, 54);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2;
    ctx.strokeRect(podX, 12, podW, 54);

    ctx.textAlign = 'center';
    ctx.fillStyle = urgent ? PALETTE.white : PALETTE.ink;
    ctx.font = `900 34px ${MONO_FONT}`;
    ctx.fillText(formatRoundTimer(snapshot.roundTimeRemainingS), WORLD_WIDTH / 2, 40);

    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `800 11px ${MONO_FONT}`;
    ctx.fillText('SCORE', WORLD_WIDTH - 122, 22);
    ctx.font = `900 30px ${MONO_FONT}`;
    ctx.fillText(snapshot.bankedScore.toLocaleString('en-US'), WORLD_WIDTH - 122, 49);

    const badgeScale = 1 + Math.max(-0.08, Math.min(0.32, this.comboSpring.value * 0.16));
    ctx.save();
    ctx.translate(WORLD_WIDTH - 64, 40);
    ctx.scale(badgeScale, badgeScale);
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(-35, -19, 76, 44);
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(-38, -22, 76, 44);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2;
    ctx.strokeRect(-38, -22, 76, 44);
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.ink;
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
      this.drawTacticalBanner(
        ctx,
        snapshot.bannerText,
        126,
        snapshot.phase === 'detonating' ? PALETTE.gold : PALETTE.blue,
      );
    } else if (snapshot.phase === 'rewinding') {
      if (snapshot.round >= TOTAL_ROUNDS) {
        this.drawTacticalBanner(ctx, 'REWINDING — PREPARING FINAL TALLY', 126, PALETTE.gold);
      } else {
        const nextRound = snapshot.round + 1;
        this.drawTacticalBanner(
          ctx,
          `REWINDING — GHOST 0${snapshot.round} LOCKED FOR R${nextRound}`,
          126,
          PALETTE.blue,
        );
      }
    }

    if (snapshot.isAttract) {
      this.drawStatusPill(
        ctx,
        'WASD/ARROWS MOVE · SPACE/SHIFT DASH · R RESET · M AUDIO',
        WORLD_HEIGHT - 44,
        PALETTE.blue,
      );
    } else if (snapshot.phase === 'caught') {
      this.drawTacticalBanner(
        ctx,
        snapshot.bannerText ?? `CAUGHT IN ROUND ${snapshot.round}`,
        WORLD_HEIGHT / 2 - 20,
        PALETTE.crimson,
      );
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
      this.drawStatusPill(ctx, 'PRESS R TO RUN AGAIN', WORLD_HEIGHT / 2 + 44, PALETTE.blue);
    }
  }

  private drawTacticalBanner(
    ctx: CanvasRenderingContext2D,
    text: string,
    centerY: number,
    accentHex: string,
  ): void {
    ctx.save();
    ctx.font = `900 24px ${MONO_FONT}`;
    const textW = ctx.measureText(text).width;
    const w = Math.min(WORLD_WIDTH - 120, Math.max(460, textW + 64));
    const h = 52;
    const x = (WORLD_WIDTH - w) / 2;
    const y = centerY - h / 2;

    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(x + 4, y + 4, w, h);
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = accentHex;
    ctx.fillRect(x, y, 8, h);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.ink;
    ctx.fillText(text, WORLD_WIDTH / 2 + 2, centerY + 1);
    ctx.restore();
  }

  private drawStatusPill(
    ctx: CanvasRenderingContext2D,
    text: string,
    centerY: number,
    accentHex: string,
  ): void {
    ctx.save();
    ctx.font = `800 15px ${MONO_FONT}`;
    const w = ctx.measureText(text).width + 40;
    const h = 36;
    const x = (WORLD_WIDTH - w) / 2;
    const y = centerY - h / 2;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(x + 3, y + 3, w, h);
    ctx.fillStyle = accentHex;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = accentHex === PALETTE.crimson ? PALETTE.white : PALETTE.ink;
    ctx.fillText(text, WORLD_WIDTH / 2, centerY + 1);
    ctx.restore();
  }
}
