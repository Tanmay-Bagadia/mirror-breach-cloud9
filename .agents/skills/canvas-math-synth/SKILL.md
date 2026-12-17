---
name: canvas-math-synth
description: Pure-math TypeScript HTML5 Canvas 2D rendering, 2D ray-cast visibility polygons, offscreen glow bloom, damped spring game feel, and procedural Web Audio API synthesis. Use whenever implementing visuals, shaders/effects, physics feel, or sound in MIRROR BREACH.
---
# Canvas Math & Web Audio Synth Skill

## Hard Performance & Visual Rules
1. **NO `ctx.shadowBlur` in the render loop.** Pre-bake radial glow sprites on offscreen canvases during initialization, and render emissive layers (laser cones, player ribbon, core glow) to a half-resolution (`0.5x`) offscreen bloom canvas composited via `globalCompositeOperation = 'lighter'`.
2. **Locked 4-Color Palette:** Floor `#070B14`, Grid `#132038`, Player Cyan `#22D3EE`, Hostile Ghost Crimson `#F43F5E`, Core/Graze Gold `#F59E0B`.
3. **2D Ray-Cast Sight Cones:** Never draw raw triangles that clip through walls. Cast rays to both cone edges plus all cover-pillar vertices (`angle ± 0.0001 rad`) within the `60°` FOV, sort hits by angle, and fill the resulting visibility polygon.
4. **Damped Spring Game Feel:** Apply `F = -k * x - c * v` springs to HUD multiplier pops, hit-stop (`45ms`), and directional micro-screenshake (`<= 6px` amplitude, fast exponential decay).
5. **Tapered Motion Ribbon:** Maintain a fixed 20-point ring buffer of `(x, y)` positions; render decreasing stroke width (`8px -> 1px`) and alpha (`0.9 -> 0.0`) with zero per-frame array allocations.

## Procedural Web Audio API Rules
1. **Zero external audio files.** Unlock `AudioContext` on first keypress/click.
2. **Pentatonic Pitch Ladder:** Map combo/graze count `n` to `freq = 261.63 * 2^(PENTATONIC[n % 10] / 12)` where `PENTATONIC = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21]`. Add `±1.5%` micro-detune to prevent robotic repetition.
3. **Voice Cap:** Hard-cap concurrent SFX nodes at `12/sec` so dense graze/detonation cascades never clip or distort.
4. **Signature `0.6s` Tape-Rewind SFX:** Filtered sawtooth + white-noise frequency sweep (`220Hz -> 1320Hz` over `0.6s`) synced directly to `AudioContext.currentTime`.
