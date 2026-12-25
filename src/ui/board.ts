import { getHourlySeedKey } from '../engine/rng';
import { TOTAL_ROUNDS } from '../engine/types';
import { EMPTY_LEADERBOARD_TEXT, LEADERBOARD_LIMIT, loadLeaderboard, type LeaderboardEntry } from './leaderboard';

const BOOTH_CHANNEL = 'mirror-breach-booth';

function withBoothChannel(use: (channel: BroadcastChannel) => void): void {
  try {
    if (typeof BroadcastChannel !== 'undefined') use(new BroadcastChannel(BOOTH_CHANNEL));
  } catch {
    // The leaderboard write also fires a storage event in other tabs.
  }
}

export function notifyBoard(seedKey: string): void {
  withBoothChannel((channel) => {
    try {
      channel.postMessage({ seedKey });
    } finally {
      channel.close();
    }
  });
}

function boardRow(rank: number, entry: LeaderboardEntry | undefined, latest: boolean): string {
  const state = !entry ? 'is-empty' : latest ? 'is-latest' : '';
  const rounds = entry ? `${entry.roundsCleared}/${TOTAL_ROUNDS}` : '—';
  // loadLeaderboard restricts initials to three ASCII letters or digits.
  return `<tr class="board-row ${state}">
    <td class="board-rank">#${rank}</td>
    <th scope="row" class="board-initials">${entry?.initials ?? 'OPEN'}</th>
    <td class="board-rounds">${rounds}${entry?.fullBreach ? '<b class="board-bonus">×2</b>' : ''}</td>
    <td class="board-grazes">${entry?.grazes ?? '—'}</td>
    <td class="board-score">${entry?.score.toLocaleString('en-US') ?? '—'}</td>
  </tr>`;
}

export function mountBoard(root: HTMLElement): void {
  root.innerHTML = `
    <main class="board">
      <header class="board-header">
        <div>
          <div class="board-brand">MIRROR BREACH</div>
          <h1>TOP ${LEADERBOARD_LIMIT} BOOTH</h1>
        </div>
        <div class="board-meta">
          <span class="board-live">LIVE</span>
          <div>VAULT <span class="board-seed"></span> UTC</div>
        </div>
      </header>
      <table class="board-table" aria-label="Hourly booth leaderboard">
        <thead><tr>
          <th class="board-rank">RANK</th><th class="board-initials">PLAYER</th>
          <th class="board-rounds">ROUNDS</th><th class="board-grazes">GRAZES</th>
          <th class="board-score">SCORE</th>
        </tr></thead>
        <tbody class="board-rows"></tbody>
      </table>
      <footer class="board-feed">
        <span>LATEST</span>
        <strong class="board-latest" role="status"></strong>
      </footer>
    </main>`;

  const seed = root.querySelector<HTMLElement>('.board-seed')!;
  const rows = root.querySelector<HTMLElement>('.board-rows')!;
  const status = root.querySelector<HTMLElement>('.board-latest')!;

  function refresh(): void {
    const seedKey = getHourlySeedKey();
    const entries = loadLeaderboard(seedKey);
    const latest = entries.reduce<LeaderboardEntry | undefined>(
      (newest, entry) => !newest || entry.timestamp > newest.timestamp ? entry : newest,
      undefined,
    );
    seed.textContent = seedKey;
    rows.innerHTML = Array.from({ length: LEADERBOARD_LIMIT }, (_, i) =>
      boardRow(i + 1, entries[i], entries[i] === latest),
    ).join('');
    const text = latest
      ? `${latest.initials} · ${latest.score.toLocaleString('en-US')} PTS · #${entries.indexOf(latest) + 1}`
      : EMPTY_LEADERBOARD_TEXT;
    if (status.textContent !== text) status.textContent = text;
  }

  withBoothChannel((channel) => {
    channel.onmessage = ({ data }) => {
      if (data?.seedKey === getHourlySeedKey()) refresh();
    };
  });
  window.addEventListener('storage', ({ key }) => {
    if (key === null || key === `mirror-breach:lb:${getHourlySeedKey()}`) refresh();
  });
  refresh();
  setInterval(() => {
    if (seed.textContent !== getHourlySeedKey()) refresh();
  }, 1000);
}