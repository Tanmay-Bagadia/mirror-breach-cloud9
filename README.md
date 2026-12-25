# MIRROR BREACH

A 60-second top-down 2D stealth heist where every cleared round rewinds into an autonomous laser-cone patrol ghost of your own path.

**[Play Live](https://tanmay-bagadia.github.io/mirror-breach-cloud9/)** · **[Read our Best AI-Powered Workflow Story](docs/AI_SHOWCASE.md)**

![Gameplay replay: the blue player moves through the vault, dashes and restarts](docs/media/gameplay-demo.gif)

**Cloud9 × JetBrains: Sky's The Limit 2026** · Category 3: Event Mini Game · [MIT License](LICENSE)

## How to Play / Controls

1. **Take the large gold Core and reach the exit.** You have 15 seconds per round. The small diamond shards are optional, worth 300 points each.
2. **Leave yourself a way back.** Your route rewinds in 0.6 seconds, then patrols back and forth. Hide behind pillars or Phase Dash through a laser cone. By round four, you're dodging three past versions of yourself.
3. **Clear all four rounds** to double your banked score. Chase the hourly booth record, then scan the Proof Card to take your result with you.

| Keyboard | Action |
| --- | --- |
| `Space` or any movement key | Start from the live demo |
| `WASD` or arrow keys | Move |
| `Space` or `Shift` | Phase Dash during a run |
| `R` / `M` | Restart / toggle audio |

Play on a desktop or booth keyboard. Phones can view a shared result without starting a run.

## Visual Tour

| Attract mode · 1080p | Inside the vault · 1080p |
| --- | --- |
| ![Live demo with a graze, a shard pickup and the hourly Top 5](docs/media/attract-1080p.png) | ![Blue player approaching the gold Core while a pillar blocks the red cone](docs/media/gameplay-1080p.png) |
| The Daylight Architectural Blueprint style puts the live demo and booth leaderboard on a bright drafting grid. | Canvas 2D clips the hatched laser cone at the pillar. Hard edges keep cover legible with zero `shadowBlur`. |

| Proof Card · 1280×720 | Shared result · 390×844 |
| --- | --- |
| ![300-point run with initials, run history, Retry and live QR code visible](docs/media/proof-card-720p.png) | <img src="docs/media/mobile-shared-qr.png" width="155" alt="Read-only mobile snapshot of the same 300-point run"> |
| **Try the live QR handoff:** scan the code or [open the result](https://tanmay-bagadia.github.io/mirror-breach-cloud9/?seed=2026-12-25-14&score=300&rounds=0&grazes=0). | The same 300 points appear in a read-only snapshot, separate from the booth leaderboard. |

## Engineering Highlights

- **120 Hz headless simulation.** Fixed ticks govern movement and detection. Ghosts replay 30 Hz path samples, and an hourly seed gives booth rivals the same vault.
- **0 runtime dependencies / 0 external assets.** Pure-math Canvas 2D draws the geometry, grain and light cones. A procedural Web Audio synth scores the heist. README media stays outside the game bundle.
- **Local sharing.** A built-in ISO/IEC 18004 QR encoder turns run stats into a URL without a backend or QR service.
- **145 Vitest unit tests across 13 files.** Coverage ranges from the exact timeout tick to where `Space` goes after a reset.

## Local Development

```bash
npm ci
npm run dev
```

Open the local URL printed by Vite. Use the [live build](https://tanmay-bagadia.github.io/mirror-breach-cloud9/) for QR sharing; localhost links are intentionally disabled.

Run `npm run relay` for type checking, tests, production build and guardrails. Use `npm run preview` to serve the resulting `dist/`.

## Repository Structure

```text
├── src/
│   ├── engine/          # Headless simulation, ray casting and ghosts
│   ├── render/          # Canvas 2D vault, actors and effects
│   ├── audio/           # Web Audio synth
│   └── ui/              # HUD, leaderboard, Proof Card and QR encoder
├── tests/               # 13 test files / 145 tests
├── scripts/relay.mjs    # Verification gate
├── .agents/skills/      # Shared engineering and review instructions
└── docs/                # Spec, plan, handoff and AI workflow story
    └── media/           # README screenshots and replay only
```
