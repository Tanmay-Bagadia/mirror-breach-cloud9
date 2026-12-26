import { TOTAL_ROUNDS, type EngineSnapshot } from '../engine/types';
import { formatRoundTimer } from '../render/effects';
import { EMPTY_LEADERBOARD_TEXT, type LeaderboardEntry } from './leaderboard';

export interface HudCallbacks {
  onToggleMute: () => void;
  onStartFromAttract: () => void;
}

export class HudOverlay {
  private readonly topBar: HTMLElement;
  private readonly roundMeta: HTMLElement;
  private readonly agentTag: HTMLElement;
  private readonly gamepadBadge: HTMLElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly timerValue: HTMLElement;
  private readonly timerPod: HTMLElement;
  private readonly scoreLabel: HTMLElement;
  private readonly paceTitle: HTMLElement;
  private readonly paceLabel: HTMLElement;
  private readonly paceFill: HTMLElement;
  private readonly dashFill: HTMLElement;
  private readonly scoreValue: HTMLElement;
  private readonly comboBadge: HTMLElement;
  private readonly bannerSlot: HTMLElement;
  private readonly bannerEl: HTMLElement;
  private readonly attractEl: HTMLElement;
  private readonly attractList: HTMLElement;
  private readonly attractSeed: HTMLElement;
  private readonly attractCta: HTMLElement;
  private readonly attractPromptBtn: HTMLButtonElement;

  private lastCombo = 1;
  private lastBoardKey = '';
  private lastBannerText: string | null = null;
  private lastBannerAccent = '';
  private lastMuted: boolean | null = null;

  constructor(
    private readonly topRoot: HTMLElement,
    private readonly stageRoot: HTMLElement,
    callbacks: HudCallbacks,
  ) {
    this.topBar = document.createElement('header');
    this.topBar.className = 'hud-topbar';
    this.topBar.innerHTML = `
      <div class="hud-left">
        <div class="hud-title">MIRROR BREACH <span class="hud-agent-tag" hidden>AGENT: ---</span> <span class="hud-gamepad" hidden>GAMEPAD READY</span></div>
        <div class="hud-meta-row">
          <span class="hud-round-meta">ROUND 1/${TOTAL_ROUNDS}</span>
          <button type="button" class="hud-mute-btn" aria-label="Toggle audio mute">
            <span class="hud-mute-dot"></span>
            <span class="hud-mute-text">AUDIO ON</span>
            <kbd>M</kbd>
          </button>
          <span class="hud-key-hint"><kbd>R</kbd> RESET</span>
          <div class="hud-dash-meter" aria-label="Phase dash charge">
            <span class="hud-dash-label">DASH <kbd>SPACE/SHIFT</kbd></span>
            <div class="hud-dash-track">
              <div class="hud-dash-fill"></div>
            </div>
          </div>
        </div>
      </div>
      <div class="hud-center">
        <div class="hud-timer-pod">
          <span class="hud-timer-value">15.0</span>
        </div>
        <div class="hud-pace">
          <div class="hud-pace-header">
            <span class="hud-pace-title">VAULT RECORD: UNCLAIMED</span>
            <span class="hud-pace-label">0 PTS</span>
          </div>
          <div class="hud-pace-track">
            <div class="hud-pace-fill"></div>
          </div>
        </div>
      </div>
      <div class="hud-right">
        <div class="hud-score-block">
          <span class="hud-score-label">SCORE</span>
          <span class="hud-score-value">0</span>
        </div>
        <div class="hud-combo-badge">x1</div>
      </div>
    `;
    topRoot.appendChild(this.topBar);

    this.roundMeta = this.topBar.querySelector('.hud-round-meta')!;
    this.agentTag = this.topBar.querySelector('.hud-agent-tag')!;
    this.gamepadBadge = this.topBar.querySelector('.hud-gamepad')!;
    this.muteBtn = this.topBar.querySelector('.hud-mute-btn')!;
    this.timerValue = this.topBar.querySelector('.hud-timer-value')!;
    this.timerPod = this.topBar.querySelector('.hud-timer-pod')!;
    this.scoreLabel = this.topBar.querySelector('.hud-score-label')!;
    this.paceTitle = this.topBar.querySelector('.hud-pace-title')!;
    this.paceLabel = this.topBar.querySelector('.hud-pace-label')!;
    this.paceFill = this.topBar.querySelector('.hud-pace-fill')!;
    this.dashFill = this.topBar.querySelector('.hud-dash-fill')!;
    this.scoreValue = this.topBar.querySelector('.hud-score-value')!;
    this.comboBadge = this.topBar.querySelector('.hud-combo-badge')!;

    this.muteBtn.addEventListener('click', (event: MouseEvent) => {
      callbacks.onToggleMute();
      if (event.detail > 0) this.muteBtn.blur();
    });

    // Reserved non-overlapping status/banner strip above the canvas
    this.bannerSlot = document.createElement('div');
    this.bannerSlot.className = 'hud-banner-slot';
    this.bannerEl = document.createElement('div');
    this.bannerEl.className = 'hud-banner';
    this.bannerEl.hidden = true;
    this.bannerSlot.appendChild(this.bannerEl);
    topRoot.appendChild(this.bannerSlot);

    this.attractEl = document.createElement('aside');
    this.attractEl.className = 'attract-overlay';
    this.attractEl.hidden = true;
    this.attractEl.innerHTML = `
      <div class="attract-board">
        <div class="attract-board-head">
          <span>TOP 5 BOOTH</span>
          <span class="attract-seed">SEED</span>
        </div>
        <ol class="attract-list"></ol>
      </div>
      <div class="attract-cta-wrap">
        <div class="attract-controls-hint">WASD/ARROWS MOVE · SPACE/SHIFT DASH · R RESET · M AUDIO</div>
        <button type="button" class="attract-prompt"></button>
        <div class="attract-play-note"></div>
      </div>
    `;
    stageRoot.appendChild(this.attractEl);

    this.attractList = this.attractEl.querySelector('.attract-list')!;
    this.attractSeed = this.attractEl.querySelector('.attract-seed')!;
    this.attractCta = this.attractEl.querySelector('.attract-cta-wrap')!;
    this.attractPromptBtn = this.attractEl.querySelector('.attract-prompt')!;
    this.attractEl.querySelector('.attract-play-note')!.textContent =
      'Playing requires a desktop or booth keyboard (WASD / arrows).';
    this.attractPromptBtn.textContent = 'PRESS SPACE OR A MOVEMENT KEY TO BREACH';
    this.attractPromptBtn.addEventListener('click', () => {
      callbacks.onStartFromAttract();
    });
  }

  update(
    snapshot: EngineSnapshot,
    board: readonly LeaderboardEntry[],
    muted: boolean,
    sharedResultVisible = false,
    gamepadConnected = false,
    callsign: string | null = null,
    checkInVisible = false,
  ): void {
    this.topRoot.dataset.shared = String(sharedResultVisible);
    this.topRoot.inert = sharedResultVisible;
    this.gamepadBadge.hidden = !gamepadConnected;
    this.topBar.dataset.mode = snapshot.isAttract ? 'attract' : 'player';
    const modeTag = snapshot.isAttract ? 'LIVE DEMO' : `SEED ${snapshot.seedKey}`;
    this.roundMeta.textContent = `R${snapshot.round}/${TOTAL_ROUNDS}  ${modeTag}`;
    const showAgent = !snapshot.isAttract && Boolean(callsign);
    this.agentTag.hidden = !showAgent;
    if (showAgent) {
      this.agentTag.textContent = `AGENT: ${callsign}`;
    }

    if (this.lastMuted !== muted) {
      this.lastMuted = muted;
      this.muteBtn.dataset.muted = muted ? 'true' : 'false';
      const label = this.muteBtn.querySelector('.hud-mute-text');
      if (label) label.textContent = muted ? 'MUTED' : 'AUDIO ON';
    }

    this.timerValue.textContent = formatRoundTimer(snapshot.roundTimeRemainingS);
    const urgent =
      snapshot.roundTimeRemainingS <= 4.0 && snapshot.phase === 'playing' && !snapshot.isAttract;
    this.timerPod.dataset.urgent = urgent ? 'true' : 'false';

    this.scoreValue.textContent = snapshot.bankedScore.toLocaleString('en-US');
    this.scoreLabel.textContent = snapshot.isAttract ? 'DEMO SCORE' : 'SCORE';

    const recordScore = board[0]?.score;
    const score = Math.max(0, snapshot.bankedScore);
    const target = Math.max(1, recordScore ?? score);
    const full = score >= target;
    this.paceFill.style.width = full ? '100.0%' : `${(100 * score / target).toFixed(1)}%`;
    this.paceFill.dataset.full = String(full);
    this.paceFill.dataset.leading = String(!snapshot.isAttract && score > (recordScore ?? 0));
    if (snapshot.isAttract) {
      this.paceTitle.textContent = 'DEMO PACE';
      this.paceLabel.textContent = recordScore === undefined
        ? `${score.toLocaleString('en-US')} PTS`
        : `${score.toLocaleString('en-US')} / ${target.toLocaleString('en-US')}`;
    } else if (snapshot.rivalGhost) {
      this.paceTitle.textContent = `PACING #1 ${snapshot.rivalGhost.initials}`;
      this.paceLabel.textContent = `${score.toLocaleString('en-US')} / ${target.toLocaleString('en-US')}`;
    } else if (recordScore === undefined) {
      this.paceTitle.textContent = 'VAULT RECORD: UNCLAIMED';
      this.paceLabel.textContent = `${score.toLocaleString('en-US')} PTS`;
    } else {
      this.paceTitle.textContent = 'YOU vs #1 BOOTH';
      this.paceLabel.textContent = score > target
        ? `NEW #1 (+${(score - target).toLocaleString('en-US')})`
        : `${score.toLocaleString('en-US')} / ${target.toLocaleString('en-US')}`;
    }

    const dashCharge = Math.max(0, Math.min(1, snapshot.dashCooldownProgress));
    this.dashFill.style.width = `${(dashCharge * 100).toFixed(1)}%`;
    this.dashFill.dataset.ready = dashCharge >= 1 ? 'true' : 'false';
    this.dashFill.dataset.dashing = snapshot.isDashing ? 'true' : 'false';

    this.comboBadge.textContent = `x${snapshot.comboMult}`;
    if (snapshot.comboMult > this.lastCombo) {
      this.comboBadge.classList.remove('is-pop');
      void this.comboBadge.offsetWidth;
      this.comboBadge.classList.add('is-pop');
    }
    this.lastCombo = snapshot.comboMult;

    // Reserved strip content: transition banners, objective cue, or attract instruction (never covers canvas)
    let banner: string | null = null;
    let accent = 'cyan';
    if (snapshot.isAttract) {
      banner = 'PAST PATHS BECOME GHOSTS · SHARDS RESET DASH · FLANK-DASH GHOSTS TO SHATTER';
      accent = 'muted';
    } else if (
      snapshot.bannerText &&
      (snapshot.phase === 'playing' || snapshot.phase === 'detonating' || snapshot.phase === 'rewinding')
    ) {
      banner = snapshot.bannerText;
      accent = snapshot.phase === 'detonating' ? 'gold' : 'cyan';
    } else if (snapshot.phase === 'rewinding') {
      if (snapshot.round >= TOTAL_ROUNDS) {
        banner = 'REWINDING — PREPARING FINAL TALLY';
        accent = 'gold';
      } else {
        banner = `REWINDING — GHOST 0${snapshot.round} LOCKED FOR R${snapshot.round + 1}`;
        accent = 'cyan';
      }
    } else if (snapshot.phase === 'playing') {
      banner = snapshot.coreCollected
        ? 'OBJECTIVE: EXIT LIVE — REACH EXIT'
        : 'GRAB GOLD CORE → REACH EXIT';
      accent = snapshot.coreCollected ? 'cyan' : 'gold';
    }

    if (banner !== this.lastBannerText || accent !== this.lastBannerAccent) {
      this.lastBannerText = banner;
      this.lastBannerAccent = accent;
      if (banner) {
        this.bannerEl.textContent = banner;
        this.bannerEl.dataset.accent = accent;
        this.bannerEl.hidden = false;
      } else {
        this.bannerEl.hidden = true;
      }
    }

    // Attract Mode leaderboard & CTA (remains visible through demo hitstop/rewind)
    const isAttract = snapshot.isAttract;
    const showAttract = isAttract && !sharedResultVisible;
    this.stageRoot.dataset.attract = String(showAttract);
    this.attractEl.hidden = !showAttract;
    this.attractCta.hidden = !showAttract || checkInVisible;
    if (isAttract) {
      const boardKey = `${snapshot.seedKey}:${board.length}:${board.map((e) => `${e.initials}${e.score}`).join(',')}`;
      if (boardKey !== this.lastBoardKey) {
        this.lastBoardKey = boardKey;
        this.attractSeed.textContent = snapshot.seedKey;
        this.renderBoardRows(board);
      }
    }
  }

  private renderBoardRows(board: readonly LeaderboardEntry[]): void {
    this.attractList.innerHTML = '';
    if (board.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'attract-empty';
      empty.textContent = EMPTY_LEADERBOARD_TEXT;
      this.attractList.appendChild(empty);
      return;
    }
    for (let i = 0; i < board.length; i++) {
      const entry = board[i]!;
      const li = document.createElement('li');
      li.className = i === 0 ? 'attract-row is-first' : 'attract-row';

      const rank = document.createElement('span');
      rank.className = 'lb-rank';
      rank.textContent = `#${i + 1}`;

      const initials = document.createElement('span');
      initials.className = 'lb-initials';
      initials.textContent = entry.initials;

      const badge = document.createElement('span');
      badge.className = entry.fullBreach ? 'lb-badge is-clear' : 'lb-badge';
      badge.textContent = entry.fullBreach ? 'x2' : `R${entry.roundsCleared}`;

      const score = document.createElement('span');
      score.className = 'lb-score';
      score.textContent = entry.score.toLocaleString('en-US');

      li.append(rank, initials, badge, score);
      this.attractList.appendChild(li);
    }
  }
}
