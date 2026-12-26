import {
  allocateNextBoothCallsign,
  CALLSIGN_FULL_MSG,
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
          3-CHAR CALLSIGN (A–Z, 0–9) · ENTER/SPACE FOR AUTO ID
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
        if (this.input.value.trim().length === 0) {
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
    this.seedKey = seedKey;
    if (extraClaimed) this.extraClaimed = extraClaimed;
    if (this.isOpen) this.refreshSeedMeta();
  }

  hide(): void {
    if (!this.isOpen) return;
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
    const raw = this.input.value.trim();
    let callsign: string | null = null;
    if (raw.length === 0) {
      callsign = allocateNextBoothCallsign(this.seedKey, undefined, this.extraClaimed);
      if (!callsign) {
        this.showError(CALLSIGN_FULL_MSG);
        return;
      }
    } else {
      const checked = validateCallsign(raw, this.seedKey, undefined, this.extraClaimed);
      if (!checked.ok) {
        this.input.value = cleanInitialsInput(raw);
        this.showError(checked.message);
        return;
      }
      callsign = checked.callsign;
    }

    claimCallsign(this.seedKey, callsign);
    const session = createActiveSession(callsign, this.seedKey);
    this.hide();
    this.callbacks.onConfirm(session);
  }
}
