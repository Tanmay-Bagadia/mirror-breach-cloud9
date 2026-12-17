# 15-Game Addictive Systems Design & Anti-Agent Playbook (Offline Summary)

## Why This Beats $200/Month Paid-Agent Competitors
Paid-agent spammers ship 15,000 lines of bloated CRUD/arcade slop with dead idle screens, linear scoring, unbuffered controls, and pixel-exact punishing hitboxes. Encoding these verified mechanics into `docs/SPEC.md` makes a 1,200-line game feel handcrafted.

## Pillar 1: Arcade Reflex & Game Feel
- **Tetris (Guideline):** 7-bag fair RNG, 500ms lock grace (max 15 resets), DAS 167ms / ARR 33ms, 5-offset wall kicks.
- **Pac-Man / CE DX:** 5s/20s Scatter/Chase clock, 4 distinct AI roles, 0.35-tile corner pre-turn buffer, conga-train combo, automatic 150–250ms 0.25× bullet-time near-miss grace.
- **Super Hexagon:** 1-frame (~17ms) instant restart, randomized audio start offset on retry, curated validated pattern chunks.
- **Geometry Dash (2.2):** Fixed 240 TPS decoupled physics, ~80% inset lethal spike hitbox (6×12 inside 30×30), 100ms pre-land jump buffer.
- **Flappy Bird:** Constant base cadence, velocity-override impulse (`vy = FLAP_VY`), 20–25% inset hurtbox, velocity-tied sprite pitch.
- **Cross-Cutting (Nijman & Swink):** 40–80ms hit-stop on heavy impacts, <150ms input forgiveness, random micro-detune + streak pitch escalation on Web Audio.

## Pillar 2: Compounding Synergy & Math
- **Balatro:** Two-axis `Base × Mult` left-to-right scoring, compound interest greed, 120–220ms animated sequential tally with +1 semitone rising chimes.
- **Vampire Survivors:** Movement-only 1-second onboarding, physicalized loot orbs on the field (max 12 audio voices/s), 1.6s weighted jackpot anticipation wheel, strict object pooling.
- **Slay the Spire:** >=1.5s numeric hazard telegraphing, pity-timer rarity offset (-5% to +40%), Skip-for-resource option.
- **2048:** Strict single-merge-per-tile invariant, <=90ms slide tweens, exponential `2^n` scaling ("1024 halfway illusion").
- **Candy Crush / Bejeweled Blitz:** 60s speed-bonus Fever meter, pentatonic pitch-rising cascades, 3s Sugar Crush end-of-run detonation, near-miss leaderboard delta ("Only X pts behind #3!").

## Pillar 3: Spectator Legibility & Booth Systems
- **Trackmania:** 30Hz translucent #1/PB ghosts racing live, >=48px green/red split deltas, <50ms instant reset.
- **Guitar Hero / DDR:** Auto Attract Mode after >12s idle, >=15% viewport height 10-foot HUD, `AudioContext.currentTime` sync.
- **Slither.io / Agar.io:** Zero-tutorial 1-field start, bot-seeded rooms (>=12 bots), underdog Giant-Slayer mechanic.
- **Wordle:** Zero-login browser URL, shared hourly/daily seed, 1-click spoiler-free emoji Run-Story Grid + <3s QR proof card.
- **Jackbox / Crowd Control:** Persistent QR + 4-char room code, Token-Bucket rate limiter (max 1 disrupt/5s, 15s/user), 2.5s handle spotlight, and 1-click "Simulate Crowd" judge mode.
