import {
  allocateNextBoothCallsign,
  CALLSIGN_FULL_MSG,
  CALLSIGN_TAKEN_MSG,
  CLAIMED_STORAGE_PREFIX,
  claimCallsign,
  cleanInitialsInput,
  createActiveSession,
  validateCallsign,
  type ActiveSession,
} from './leaderboard';

export interface CheckInCallbacks {
  onConfirm: (session: ActiveSession) => void;
  onCancel: () => void;
}

export class CheckInOverlay {
  private readonly backdrop: HTMLElement;
  private readonly seedEl: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly startBtn: HTMLButtonElement;
  private readonly cancelBtn: HTMLButtonElement;
  private readonly errorEl: HTMLElement;

  private isOpen = false;
  private pending: symbol | null = null;
  private seedKey = '';
  private extraClaimed: ReadonlySet<string> = new Set();

  constructor(stageRoot: HTMLElement, private readonly callbacks: CheckInCallbacks) {
    this.backdrop = document.createElement('section');
    this.backdrop.className = 'checkin-backdrop';
    this.backdrop.hidden = true;
    this.backdrop.setAttribute('aria-label', 'Player check-in');
    this.backdrop.innerHTML = `
      <div class="checkin-card">
        <div class="checkin-head">
          <span class="checkin-title">PLAYER CHECK-IN</span>
          <span class="checkin-seed">SEED</span>
        </div>
        <label class="checkin-label" for="checkin-callsign-input">
          3-CHAR CALLSIGN (A–Z, 0–9) OR LEAVE BLANK FOR AUTO ID<br>
          ENTER / SPACE · A / START
        </label>
        <div class="checkin-row">
          <input
            id="checkin-callsign-input"
            class="checkin-input"
            type="text"
            maxlength="3"
            autocomplete="off"
            spellcheck="false"
            placeholder="P01"
          />
          <button type="button" class="proof-btn checkin-start-btn">START</button>
        </div>
        <div class="checkin-error" role="alert" hidden></div>
        <div class="checkin-foot">
          <span class="checkin-hint">LOCKED FOR THIS RUN &amp; RETRIES</span>
          <button type="button" class="checkin-cancel-btn">ESC · DEMO</button>
        </div>
      </div>
    `;
    stageRoot.appendChild(this.backdrop);

    this.seedEl = this.backdrop.querySelector('.checkin-seed')!;
    this.input = this.backdrop.querySelector('.checkin-input')!;
    this.startBtn = this.backdrop.querySelector('.checkin-start-btn')!;
    this.cancelBtn = this.backdrop.querySelector('.checkin-cancel-btn')!;
    this.errorEl = this.backdrop.querySelector('.checkin-error')!;

    this.input.addEventListener('input', () => {
      this.pending = null;
      const upper = cleanInitialsInput(this.input.value);
      if (this.input.value !== upper) {
        this.input.value = upper;
      }
      if (!this.errorEl.hidden) {
        this.errorEl.hidden = true;
        this.errorEl.textContent = '';
      }
    });

    this.input.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.submit();
      } else if (event.key === ' ' || event.code === 'Space') {
        event.preventDefault();
        const length = this.input.value.trim().length;
        if (length === 0 || length === 3) {
          this.submit();
        }
      } else if (event.key === 'Escape') {
        event.preventDefault();
        this.hide();
        this.callbacks.onCancel();
      }
    });

    this.startBtn.addEventListener('click', () => this.submit());
    this.cancelBtn.addEventListener('click', () => {
      this.hide();
      this.callbacks.onCancel();
    });
  }

  open(seedKey: string, extraClaimed?: ReadonlySet<string>): void {
    this.pending = null;
    this.seedKey = seedKey;
    this.extraClaimed = extraClaimed ?? new Set();
    this.isOpen = true;
    this.input.value = '';
    this.errorEl.hidden = true;
    this.errorEl.textContent = '';
    this.refreshSeedMeta();
    this.backdrop.hidden = false;
    this.input.focus();
  }

  updateSeed(seedKey: string, extraClaimed?: ReadonlySet<string>): void {
    if (seedKey !== this.seedKey) this.pending = null;
    this.seedKey = seedKey;
    if (extraClaimed) this.extraClaimed = extraClaimed;
    if (this.isOpen) this.refreshSeedMeta();
  }

  hide(): void {
    if (!this.isOpen) return;
    this.pending = null;
    this.isOpen = false;
    this.errorEl.hidden = true;
    this.errorEl.textContent = '';
    this.backdrop.hidden = true;
    this.input.blur();
  }

  isVisible(): boolean {
    return this.isOpen;
  }

  isTyping(): boolean {
    return this.isOpen && document.activeElement === this.input;
  }

  submitFromExternal(): boolean {
    if (!this.isOpen) return false;
    this.submit();
    return true;
  }

  private refreshSeedMeta(): void {
    this.seedEl.textContent = `SEED ${this.seedKey}`;
    const autoId = allocateNextBoothCallsign(this.seedKey, undefined, this.extraClaimed);
    this.input.placeholder = autoId ?? 'AAA';
  }

  private showError(message: string): void {
    this.errorEl.textContent = message;
    this.errorEl.hidden = false;
    this.input.focus();
  }

  private submit(): void {
    if (!this.isOpen || this.pending) return;
    const locks = globalThis.navigator?.locks;
    if (!locks) return this.claimAndStart();

    const request = this.pending = Symbol();
    void locks.request(`${CLAIMED_STORAGE_PREFIX}${this.seedKey}`, () => {
      if (this.pending !== request) return;
      this.pending = null;
      this.claimAndStart();
    }).catch(() => {
      if (this.pending !== request) return;
      this.pending = null;
      this.showError('CHECK-IN UNAVAILABLE — TRY AGAIN');
    });
  }

  private claimAndStart(): void {
    const raw = this.input.value.trim();
    let callsign: string;
    if (raw.length === 0) {
      const skipped = new Set(this.extraClaimed);
      while (true) {
        const next = allocateNextBoothCallsign(this.seedKey, undefined, skipped);
        if (!next) return this.showError(CALLSIGN_FULL_MSG);
        if (claimCallsign(this.seedKey, next)) {
          callsign = next;
          break;
        }
        if (validateCallsign(next, this.seedKey).ok) return this.showError('CHECK-IN UNAVAILABLE — TRY AGAIN');
        skipped.add(next);
      }
    } else {
      const checked = validateCallsign(raw, this.seedKey, undefined, this.extraClaimed);
      if (!checked.ok) {
        this.input.value = cleanInitialsInput(raw);
        this.showError(checked.message);
        return;
      }
      callsign = checked.callsign;
      if (!claimCallsign(this.seedKey, callsign)) return this.showError(CALLSIGN_TAKEN_MSG);
    }
    const session = createActiveSession(callsign, this.seedKey);
    this.hide();
    this.callbacks.onConfirm(session);
  }
}
