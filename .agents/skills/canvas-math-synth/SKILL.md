---
name: canvas-math-synth
description: Pure-math HTML5 Canvas 2D rendering and Daylight Architectural Blueprint visual rules for MIRROR BREACH (zero external assets, zero ctx.shadowBlur, 144Hz-safe).
---
# Visual Direction: Daylight Architectural Blueprint (Superhot x Ape Out + Cloud9 Blue)
- NEVER use dark-navy backgrounds, 1px neon-cyan glowing borders, or faint PCB circuit-trace floors.
- Palette:
  - Floor: Warm matte alabaster concrete `#EFECE6` with a one-time startup-baked `128x128` deterministic grain `CanvasPattern` and subtle architectural drafting grid (`#DDD7CC`).
  - Walls/Pillars: 2.5D extruded matte charcoal `#181B22` (side faces `#2A2F3A`, roof `#14171D`). Project top 4 corners outward from arena center by `1.045x` to create physical 3D height + hard-edge offset cast shadows (`rgba(24, 27, 34, 0.16)`).
  - Player & Trails: Cloud9 Electric Blue `#009EE2` with crisp dark outline `#0A2538` and sharp, tapered motion trails.
  - Core & Risk Shards: Matte Gold `#D99200` with crisp geometric facets.
- Hard Engine Constraints:
  - ZERO `ctx.shadowBlur` anywhere in `src/render/` (enforced by AST Vitest guard).
  - Pre-bake noise, hatch patterns, and sprites once at init; zero per-frame allocations in `render()`.
  - Trauma camera shake and hit-stop timers MUST decay on real wall-clock time (`unscaledDt`), never scaled simulation time, and snap cleanly to rest.
  - UI/HUD & Proof Card: Swiss editorial brutalist style — high-contrast `#F7F4EE` / `#14171D` blocks, solid 2px borders, tabular monospace numbers, and crisp black-on-white QR code.
