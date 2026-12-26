import { TOTAL_ROUNDS, type EngineSnapshot } from '../engine/types';
import { formatSeconds } from '../time';
import { notifyBoard } from './board';
import {
  buildResultShareUrl,
  cleanInitialsInput,
  computeProjectedRank,
  computeRankDeltaText,
  EMPTY_LEADERBOARD_TEXT,
  formatRunStoryGrid,
  insertLeaderboardEntry,
  parseExactInitials,
  qualifiesForTop5,
  resolveShareBaseUrl,
  saveLeaderboard,
  saveRivalRun,
  summarizeRunHistory,
  type LeaderboardEntry,
  type SharedResult,
} from './leaderboard';
import { DEFAULT_QR_TARGET_PX, drawQrToCanvas } from './qr';

export interface ProofCardCallbacks {
  onRetry: () => void;
  onLeaderboardUpdated: (seedKey: string, board: LeaderboardEntry[]) => void;
}

function formatGrazes(count: number): string {
  return `${count} ${count === 1 ? 'GRAZE' : 'GRAZES'}`;
}

export class ProofCardOverlay {
  private readonly backdrop: HTMLElement;
  private readonly outcomeTag: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly deltaEl: HTMLElement;
  private readonly statsEl: HTMLElement;
  private readonly playNote: HTMLElement;
  private readonly initialsSection: HTMLElement;
  private readonly initialsInput: HTMLInputElement;
  private readonly saveInitialsBtn: HTMLButtonElement;
  private readonly savedNote: HTMLElement;
  private readonly storyBox: HTMLElement;
  private readonly storyPre: HTMLPreElement;
  private readonly copyBtn: HTMLButtonElement;
  private readonly copyLinkBtn: HTMLButtonElement;
  private readonly retryBtn: HTMLButtonElement;
  private readonly watchBtn: HTMLButtonElement;
  private readonly qrFrame: HTMLElement;
  private readonly qrCanvas: HTMLCanvasElement;
  private readonly qrMeta: HTMLElement;
  private readonly boardBox: HTMLElement;
  private readonly boardList: HTMLElement;
  private readonly card: HTMLElement;
  private readonly sharedControlQuery: MediaQueryList | null;

  private isOpen = false;
  private mode: 'closed' | 'run' | 'shared' = 'closed';
  private currentEntry: LeaderboardEntry | null = null;
  private currentTracks: EngineSnapshot['ghostTracks'] = [];
  private baseBoard: LeaderboardEntry[] = [];
  private activeBoard: LeaderboardEntry[] = [];
  private storyText = '';
  private entrySaved = false;
  private copyStoryResetTimer: number | null = null;
  private copyLinkResetTimer: number | null = null;
  private copyGeneration = 0;
  private shareUrl: string | null = null;

  constructor(stageRoot: HTMLElement, private readonly callbacks: ProofCardCallbacks) {
    this.backdrop = document.createElement('section');
    this.backdrop.className = 'proof-backdrop';
    this.backdrop.hidden = true;
    this.backdrop.setAttribute('aria-label', 'Run proof card');
    this.backdrop.innerHTML = `
      <div class="proof-card">
        <div class="proof-main">
          <div class="proof-head">
            <span class="proof-outcome">FULL BREACH</span>
            <span class="proof-score">0</span>
          </div>
          <div class="proof-delta">NEW #1 BOOTH RECORD!</div>
          <div class="proof-stats"></div>
          <div class="proof-play-note" hidden></div>

          <div class="proof-initials" hidden>
            <label class="proof-initials-label" for="proof-initials-input">TOP 5 INITIALS (3 CHARACTERS)</label>
            <div class="proof-initials-row">
              <input
                id="proof-initials-input"
                class="proof-initials-input"
                type="text"
                maxlength="3"
                autocomplete="off"
                spellcheck="false"
                placeholder="AAA"
              />
              <button type="button" class="proof-btn proof-save-btn">SAVE</button>
            </div>
            <div class="proof-saved-note" hidden></div>
          </div>

          <div class="proof-story-box">
            <div class="proof-story-head">
              <span>RUN-STORY GRID</span>
              <button type="button" class="proof-btn proof-copy-btn">COPY</button>
            </div>
            <pre class="proof-story"></pre>
          </div>

          <div class="proof-actions">
            <button type="button" class="proof-btn proof-retry-btn">RETRY <kbd>R</kbd></button>
            <button type="button" class="proof-btn proof-watch-btn" hidden>WATCH LIVE DEMO</button>
          </div>
        </div>

        <aside class="proof-side">
          <div class="proof-qr-frame">
            <canvas class="proof-qr-canvas" width="212" height="212" aria-label="Share result QR code"></canvas>
            <div class="proof-qr-actions">
              <div class="proof-qr-meta">SCAN RESULT</div>
              <button type="button" class="proof-btn proof-copy-link-btn" disabled hidden>COPY LINK</button>
            </div>
          </div>
          <div class="proof-board">
            <div class="proof-board-head">TOP 5 BOOTH</div>
            <ol class="proof-board-list"></ol>
          </div>
        </aside>
      </div>
    `;
    stageRoot.appendChild(this.backdrop);

    this.card = this.backdrop.querySelector('.proof-card')!;
    this.outcomeTag = this.backdrop.querySelector('.proof-outcome')!;
    this.scoreEl = this.backdrop.querySelector('.proof-score')!;
    this.deltaEl = this.backdrop.querySelector('.proof-delta')!;
    this.statsEl = this.backdrop.querySelector('.proof-stats')!;
    this.playNote = this.backdrop.querySelector('.proof-play-note')!;
    this.playNote.textContent = 'Playing requires a desktop or booth keyboard (WASD / arrows).';
    this.initialsSection = this.backdrop.querySelector('.proof-initials')!;
    this.initialsInput = this.backdrop.querySelector('.proof-initials-input')!;
    this.saveInitialsBtn = this.backdrop.querySelector('.proof-save-btn')!;
    this.savedNote = this.backdrop.querySelector('.proof-saved-note')!;
    this.storyBox = this.backdrop.querySelector('.proof-story-box')!;
    this.storyPre = this.backdrop.querySelector('.proof-story')!;
    this.copyBtn = this.backdrop.querySelector('.proof-copy-btn')!;
    this.copyLinkBtn = this.backdrop.querySelector('.proof-copy-link-btn')!;
    this.retryBtn = this.backdrop.querySelector('.proof-retry-btn')!;
    this.watchBtn = this.backdrop.querySelector('.proof-watch-btn')!;
    this.watchBtn.addEventListener('click', () => this.hide());
    this.qrFrame = this.backdrop.querySelector('.proof-qr-frame')!;
    this.qrCanvas = this.backdrop.querySelector('.proof-qr-canvas')!;
    this.qrMeta = this.backdrop.querySelector('.proof-qr-meta')!;
    this.boardBox = this.backdrop.querySelector('.proof-board')!;
    this.boardList = this.backdrop.querySelector('.proof-board-list')!;
    this.sharedControlQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse), (max-width: 640px)')
        : null;
    this.sharedControlQuery?.addEventListener('change', () => {
      if (this.mode === 'shared') this.syncSharedControls();
    });

    this.initialsInput.addEventListener('input', () => {
      const upper = cleanInitialsInput(this.initialsInput.value);
      if (this.initialsInput.value !== upper) {
        this.initialsInput.value = upper;
      }
      if (!this.entrySaved && this.savedNote.dataset.warning === 'true' && upper.length === 3) {
        this.savedNote.hidden = true;
        this.savedNote.dataset.warning = 'false';
      }
    });

    this.initialsInput.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.commitInitials();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        this.initialsInput.blur();
      }
    });

    this.saveInitialsBtn.addEventListener('click', () => {
      this.commitInitials();
    });

    this.copyBtn.addEventListener('click', () => {
      void this.copyPayload('story');
    });

    this.copyLinkBtn.addEventListener('click', () => {
      void this.copyPayload('link');
    });

    this.retryBtn.addEventListener('click', () => {
      this.callbacks.onRetry();
    });
  }

  isVisible(): boolean {
    return this.isOpen;
  }

  isSharedResult(): boolean {
    return this.isOpen && this.mode === 'shared';
  }

  isTypingInitials(): boolean {
    return this.isOpen && document.activeElement === this.initialsInput;
  }

  showSharedResult(result: SharedResult): void {
    this.mode = 'shared';
    this.isOpen = true;
    this.clearCopyFeedback();
    this.shareUrl = null;
    this.copyLinkBtn.hidden = true;
    this.copyLinkBtn.disabled = true;
    this.qrCanvas.hidden = true;
    this.entrySaved = true;
    this.currentEntry = null;
    this.card.classList.add('proof-card--shared');

    this.backdrop.dataset.outcome = result.roundsCleared === TOTAL_ROUNDS ? 'breach' : 'shared';
    this.outcomeTag.textContent = 'SHARED RESULT';
    this.scoreEl.textContent = `${result.score.toLocaleString('en-US')} PTS`;
    this.deltaEl.textContent = 'READ-ONLY SNAPSHOT';
    this.statsEl.textContent = `${result.roundsCleared}/${TOTAL_ROUNDS} ROUNDS  |  ${formatGrazes(result.grazes)}  |  SEED ${result.seedKey}`;

    this.initialsSection.hidden = true;
    this.savedNote.hidden = true;
    this.storyBox.hidden = true;
    this.qrFrame.hidden = true;
    this.boardBox.hidden = true;
    this.retryBtn.innerHTML = 'PLAY NOW';
    this.watchBtn.hidden = false;
    this.syncSharedControls();
    this.backdrop.hidden = false;
  }

  show(snapshot: EngineSnapshot, board: readonly LeaderboardEntry[]): void {
    this.mode = 'run';
    this.isOpen = true;
    this.clearCopyFeedback();
    this.shareUrl = null;
    this.copyLinkBtn.hidden = true;
    this.copyLinkBtn.disabled = true;
    this.entrySaved = false;
    this.card.classList.remove('proof-card--shared');
    this.watchBtn.hidden = true;
    this.playNote.hidden = true;
    this.retryBtn.hidden = false;
    this.retryBtn.disabled = false;
    this.storyBox.hidden = false;
    this.qrFrame.hidden = false;
    this.boardBox.hidden = false;
    this.retryBtn.innerHTML = 'RETRY <kbd>R</kbd>';
    this.baseBoard = board.map((e) => ({ ...e }));
    this.activeBoard = board.map((e) => ({ ...e }));
    this.currentTracks = snapshot.ghostTracks;

    const fullBreach = snapshot.phase === 'summary';
    const { roundsCleared, grazes } = summarizeRunHistory(snapshot.history);
    const totalTimeS = Math.max(0, snapshot.totalTimeElapsedS);

    this.currentEntry = {
      initials: 'YOU',
      score: Math.round(snapshot.bankedScore),
      fullBreach,
      roundsCleared,
      grazes,
      totalTimeS,
      seedKey: snapshot.seedKey,
      timestamp: Date.now(),
    };

    this.backdrop.dataset.outcome = fullBreach ? 'breach' : 'caught';
    this.outcomeTag.textContent = fullBreach
      ? 'FULL BREACH x2'
      : (snapshot.bannerText ?? `CAUGHT IN ROUND ${snapshot.round}`);
    this.scoreEl.textContent = `${this.currentEntry.score.toLocaleString('en-US')} PTS`;
    if (this.currentEntry.score === 0 && snapshot.comboMult > 1) {
      this.deltaEl.textContent = `GRAZES BOOST x${snapshot.comboMult} · BANK: SHARD +300 OR CORE → EXIT`;
    } else if (this.baseBoard.length === 0 && this.currentEntry.score === 0) {
      this.deltaEl.textContent = 'GRAB A SHARD OR REACH THE CORE → EXIT TO CLAIM #1';
    } else {
      this.deltaEl.textContent = computeRankDeltaText(this.currentEntry, this.baseBoard);
    }
    this.statsEl.textContent = `${roundsCleared}/4 ROUNDS  |  ${formatGrazes(grazes)}  |  ${formatSeconds(totalTimeS, true)}s elapsed  |  SEED ${snapshot.seedKey}`;

    const storyStatus = fullBreach
      ? 'CLEAR'
      : snapshot.bannerText?.startsWith('TIME EXPIRED')
        ? 'TIME EXPIRED'
        : snapshot.bannerText?.startsWith('TIME CAP')
          ? 'TIME CAP'
          : 'CAUGHT';
    this.storyText = formatRunStoryGrid(
      snapshot.history,
      snapshot.seedKey,
      this.currentEntry.score,
      totalTimeS,
      storyStatus,
    );
    const headerEnd = this.storyText.indexOf('\n');
    const summaryStart = this.storyText.slice(0, headerEnd).lastIndexOf(' (');
    if (headerEnd >= 0 && summaryStart >= 0) {
      this.storyPre.textContent = '';
      this.storyPre.appendChild(document.createTextNode(this.storyText.slice(0, summaryStart)));
      this.storyPre.appendChild(document.createTextNode(' '));
      const summary = document.createElement('span');
      summary.className = 'proof-story-summary';
      summary.textContent = this.storyText.slice(summaryStart + 1, headerEnd);
      this.storyPre.appendChild(summary);
      this.storyPre.appendChild(document.createTextNode(this.storyText.slice(headerEnd)));
    } else {
      this.storyPre.textContent = this.storyText;
    }
    this.copyBtn.textContent = 'COPY';
    this.copyBtn.dataset.copied = 'false';

    const qualified = qualifiesForTop5(this.currentEntry, this.baseBoard);
    this.initialsSection.hidden = !qualified;
    this.savedNote.hidden = true;
    this.savedNote.dataset.warning = 'false';
    this.saveInitialsBtn.disabled = false;
    this.initialsInput.disabled = false;
    this.initialsInput.value = '';
    if (qualified) {
      const rank = computeProjectedRank(this.currentEntry, this.baseBoard);
      const label = this.initialsSection.querySelector('.proof-initials-label');
      if (label) label.textContent = `RANK #${rank} — 3 CHARACTERS (A–Z, 0–9)`;
    }

    const configuredBase = (import.meta as { env?: Record<string, string | undefined> }).env
      ?.VITE_SHARE_BASE_URL;
    const shareBase =
      typeof window !== 'undefined'
        ? resolveShareBaseUrl(window.location.href, configuredBase)
        : resolveShareBaseUrl('https://mirror-breach.app/', configuredBase);
    this.qrCanvas.hidden = true;
    this.shareUrl = shareBase ? buildResultShareUrl(shareBase, this.currentEntry) : null;
    if (!this.shareUrl) {
      this.qrMeta.textContent = 'SET SHARE URL TO ENABLE SHARING';
    } else {
      this.copyLinkBtn.hidden = false;
      this.copyLinkBtn.disabled = false;
      try {
        drawQrToCanvas(this.qrCanvas, this.shareUrl, '#14171D', '#FFFFFF', 4, DEFAULT_QR_TARGET_PX);
        this.qrCanvas.hidden = false;
        this.qrMeta.textContent = `SCAN  •  ${snapshot.seedKey}`;
      } catch {
        this.qrCanvas.hidden = true;
        this.qrMeta.textContent = 'QR UNAVAILABLE';
      }
    }

    this.renderBoard(this.activeBoard, null);
    this.backdrop.hidden = false;
    if (qualified) this.initialsInput.focus();
  }

  hide(): void {
    if (!this.isOpen) return;
    this.mode = 'closed';
    this.isOpen = false;
    this.clearCopyFeedback();
    this.shareUrl = null;
    this.copyLinkBtn.hidden = true;
    this.copyLinkBtn.disabled = true;
    this.qrCanvas.hidden = true;
    this.backdrop.hidden = true;
    this.initialsInput.blur();
  }

  private syncSharedControls(): void {
    const restricted = this.sharedControlQuery?.matches ?? false;
    this.playNote.hidden = !restricted;
    this.retryBtn.hidden = restricted;
    this.retryBtn.disabled = restricted;
  }

  private commitInitials(): void {
    if (!this.currentEntry || this.entrySaved) return;
    const initials = parseExactInitials(this.initialsInput.value);
    if (!initials) {
      this.initialsInput.value = cleanInitialsInput(this.initialsInput.value);
      this.savedNote.textContent = 'Enter 3 characters (A-Z, 0-9).';
      this.savedNote.dataset.warning = 'true';
      this.savedNote.hidden = false;
      this.initialsInput.focus();
      return;
    }

    // Keep the exact preview timestamp so tie-break placement matches the projected rank.
    const savedEntry: LeaderboardEntry = {
      ...this.currentEntry,
      initials,
    };
    const nextBoard = insertLeaderboardEntry(this.baseBoard, savedEntry);
    const persisted = saveLeaderboard(savedEntry.seedKey, nextBoard);
    if (persisted && nextBoard[0] === savedEntry) {
      saveRivalRun(savedEntry.seedKey, {
        initials,
        score: savedEntry.score,
        tracks: this.currentTracks,
      });
    }
    this.activeBoard = nextBoard;
    this.entrySaved = true;

    this.initialsInput.value = initials;
    this.initialsInput.disabled = true;
    this.initialsInput.blur();
    this.saveInitialsBtn.disabled = true;
    if (persisted) {
      notifyBoard(savedEntry.seedKey);
      this.savedNote.textContent = `SAVED ${initials} TO ${savedEntry.seedKey}`;
      this.savedNote.dataset.warning = 'false';
    } else {
      this.savedNote.textContent = `${initials} — Session only.`;
      this.savedNote.dataset.warning = 'true';
    }
    this.savedNote.hidden = false;

    this.renderBoard(nextBoard, savedEntry.timestamp);
    this.callbacks.onLeaderboardUpdated(savedEntry.seedKey, nextBoard);
  }

  private clearCopyFeedback(): void {
    this.copyGeneration += 1;
    if (this.copyStoryResetTimer !== null) window.clearTimeout(this.copyStoryResetTimer);
    if (this.copyLinkResetTimer !== null) window.clearTimeout(this.copyLinkResetTimer);
    this.copyStoryResetTimer = null;
    this.copyLinkResetTimer = null;
    this.copyBtn.textContent = 'COPY';
    this.copyBtn.dataset.copied = 'false';
    this.copyLinkBtn.textContent = 'COPY LINK';
    this.copyLinkBtn.dataset.copied = 'false';
  }

  private async copyPayload(kind: 'story' | 'link'): Promise<void> {
    if (!this.isOpen || this.mode !== 'run') return;
    const payload = kind === 'story' ? this.storyText : this.shareUrl;
    if (!payload) return;

    const button = kind === 'story' ? this.copyBtn : this.copyLinkBtn;
    const previousFocus = document.activeElement as HTMLElement | null;
    const generation = this.copyGeneration;
    let copied = false;
    let textarea: HTMLTextAreaElement | null = null;
    try {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(payload);
          copied = true;
        }
      } catch {
        copied = false;
      }

      if (!copied) {
        try {
          textarea = document.createElement('textarea');
          textarea.value = payload;
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';
          document.body.appendChild(textarea);
          textarea.select();
          copied = document.execCommand('copy');
        } catch {
          copied = false;
        }
      }
    } finally {
      if (textarea?.parentNode) textarea.parentNode.removeChild(textarea);
      if (generation === this.copyGeneration) {
        if (previousFocus && document.activeElement !== previousFocus) previousFocus.focus();
        else if (!previousFocus && textarea && document.activeElement === textarea) textarea.blur();
      }
    }

    if (generation !== this.copyGeneration || !this.isOpen || this.mode !== 'run') return;
    button.textContent = copied ? 'COPIED' : kind === 'story' ? 'SELECT' : 'COPY FAILED';
    button.dataset.copied = copied ? 'true' : 'false';
    const timer = kind === 'story' ? this.copyStoryResetTimer : this.copyLinkResetTimer;
    if (timer !== null) window.clearTimeout(timer);
    const reset = window.setTimeout(() => {
      button.textContent = kind === 'story' ? 'COPY' : 'COPY LINK';
      button.dataset.copied = 'false';
      if (kind === 'story') this.copyStoryResetTimer = null;
      else this.copyLinkResetTimer = null;
    }, 1800);
    if (kind === 'story') this.copyStoryResetTimer = reset;
    else this.copyLinkResetTimer = reset;
  }

  private renderBoard(board: readonly LeaderboardEntry[], highlightTs: number | null): void {
    this.boardList.innerHTML = '';
    if (board.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'proof-lb-empty';
      empty.textContent = EMPTY_LEADERBOARD_TEXT;
      this.boardList.appendChild(empty);
      return;
    }
    for (let i = 0; i < board.length; i++) {
      const entry = board[i]!;
      const li = document.createElement('li');
      const isHighlight = highlightTs !== null && entry.timestamp === highlightTs;
      li.className = isHighlight ? 'proof-lb-row is-you' : i === 0 ? 'proof-lb-row is-first' : 'proof-lb-row';

      const rank = document.createElement('span');
      rank.className = 'lb-rank';
      rank.textContent = `#${i + 1}`;

      const initials = document.createElement('span');
      initials.className = 'lb-initials';
      initials.textContent = entry.initials;

      const score = document.createElement('span');
      score.className = 'lb-score';
      score.textContent = entry.score.toLocaleString('en-US');

      li.append(rank, initials, score);
      this.boardList.appendChild(li);
    }
  }
}
