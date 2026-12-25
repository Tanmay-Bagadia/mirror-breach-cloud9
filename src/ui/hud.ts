import { TOTAL_ROUNDS, type EngineSnapshot } from '../engine/types';
import { formatRoundTimer } from '../render/effects';
import type { LeaderboardEntry } from './leaderboard';

export interface HudCallbacks {
  onToggleMute: () => void;
  onStartFromAttract: () => void;
}

export class HudOverlay {
  private readonly topBar: HTMLElement;
  private readonly roundMeta: HTMLElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly timerValue: HTMLElement;
  private readonly timerPod: HTMLElement;
  private readonly paceLabel: HTMLElement;
  private readonly paceFill: HTMLElement;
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
    topRoot: HTMLElement,
    stageRoot: HTMLElement,
    callbacks: HudCallbacks,
  ) {
    this.topBar = document.createElement('header');
    this.topBar.className = 'hud-topbar';
    this.topBar.innerHTML = `
      <div class="hud-left">
        <div class="hud-title">MIRROR BREACH</div>
        <div class="hud-meta-row">
          <span class="hud-round-meta">ROUND 1/${TOTAL_ROUNDS}</span>
          <button type="button" class="hud-mute-btn" aria-label="Toggle audio mute">
            <span class="hud-mute-dot"></span>
            <span class="hud-mute-text">AUDIO ON</span>
            <kbd>M</kbd>
          </button>
          <span class="hud-key-hint"><kbd>R</kbd> RESET</span>
        </div>
      </div>
      <div class="hud-center">
        <div class="hud-timer-pod">
          <span class="hud-timer-value">15.0</span>
        </div>
        <div class="hud-pace">
          <div class="hud-pace-header">
            <span>YOU vs #1 BOOTH</span>
            <span class="hud-pace-label">0 / 14,200</span>
          </div>
          <div class="hud-pace-track">
            <div class="hud-pace-fill"></div>
            <div class="hud-pace-marker"></div>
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
    this.muteBtn = this.topBar.querySelector('.hud-mute-btn')!;
    this.timerValue = this.topBar.querySelector('.hud-timer-value')!;
    this.timerPod = this.topBar.querySelector('.hud-timer-pod')!;
    this.paceLabel = this.topBar.querySelector('.hud-pace-label')!;
    this.paceFill = this.topBar.querySelector('.hud-pace-fill')!;
    this.scoreValue = this.topBar.querySelector('.hud-score-value')!;
    this.comboBadge = this.topBar.querySelector('.hud-combo-badge')!;

    this.muteBtn.addEventListener('click', () => {
      callbacks.onToggleMute();
      this.muteBtn.blur();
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
        <div class="attract-controls-hint">KEYBOARD REQUIRED</div>
        <button type="button" class="attract-prompt">PRESS ANY KEY TO BREACH</button>
      </div>
    `;
    stageRoot.appendChild(this.attractEl);

    this.attractList = this.attractEl.querySelector('.attract-list')!;
    this.attractSeed = this.attractEl.querySelector('.attract-seed')!;
    this.attractCta = this.attractEl.querySelector('.attract-cta-wrap')!;
    this.attractPromptBtn = this.attractEl.querySelector('.attract-prompt')!;
    this.attractPromptBtn.addEventListener('click', () => {
      callbacks.onStartFromAttract();
    });
  }

  update(
    snapshot: EngineSnapshot,
    board: readonly LeaderboardEntry[],
    muted: boolean,
    sharedResultVisible = false,
  ): void {
    const modeTag = snapshot.isAttract ? 'LIVE DEMO' : `SEED ${snapshot.seedKey}`;
    this.roundMeta.textContent = `R${snapshot.round}/${TOTAL_ROUNDS}  ${modeTag}`;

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

    const topScore = Math.max(1, board[0]?.score ?? 14200);
    const pct = Math.min(100, Math.max(0, (snapshot.bankedScore / topScore) * 100));
    this.paceFill.style.width = `${pct.toFixed(1)}%`;
    const leading = snapshot.bankedScore > topScore;
    this.paceFill.dataset.leading = leading ? 'true' : 'false';
    this.paceLabel.textContent = leading
      ? `NEW #1 (+${(snapshot.bankedScore - topScore).toLocaleString('en-US')})`
      : `${snapshot.bankedScore.toLocaleString('en-US')} / ${topScore.toLocaleString('en-US')}`;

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
      banner = 'WASD / arrows · take the large gold core → exit · avoid red';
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
        : 'OBJECTIVE: TAKE THE LARGE GOLD CORE';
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
    this.attractEl.hidden = !isAttract;
    this.attractCta.hidden = !isAttract || sharedResultVisible;
    if (isAttract) {
      const boardKey = `${snapshot.seedKey}:${board.map((e) => `${e.initials}${e.score}`).join(',')}`;
      if (boardKey !== this.lastBoardKey) {
        this.lastBoardKey = boardKey;
        this.attractSeed.textContent = snapshot.seedKey;
        this.renderBoardRows(board);
      }
    }
  }

  private renderBoardRows(board: readonly LeaderboardEntry[]): void {
    this.attractList.innerHTML = '';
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
