---
status: accepted
---

# Modern WebGPU 3D renderer and opt-in showcase extensions

> [ADR 0011](0011-readable-modern-look.md) replaces the refractive **Bubbles** and the `62°` camera described here.

## Context and problem statement

*Tide Poppers* pairs an authentic 1996 Classic Mac OS 7 `RetroRenderer` with a modernized **Showcase** that delivers an unmistakable generational leap in visual and audio craft. We need a professionally supported, low-dependency, high-quality 3D rendering stack calibrated to built-in Apple Silicon graphics (Apple M5, 16 GB unified memory, native WebGPU) without requiring discrete desktop AAA GPUs—while keeping `src/sim/` pure, headless, and free of 3D engine imports, and ensuring Classic **Levels** incur zero complexity from **Showcase** mechanics.

## Considered options

- **Modern 3D rendering pipeline**:
  1. **Three.js (`three/webgpu` `WebGPURenderer` + TSL node shaders + native `RenderPipeline`)**, lazy-loaded behind the `Renderer` **Seam** with automatic WebGL2 fallback.
  2. **Babylon.js (`@babylonjs/core`)** full TypeScript 3D game engine with WebGPU/WGSL.
  3. **Hand-rolled Canvas 2D + raw WebGL2 post-processing shader** using a 2.5D oblique projection.
- **Hit-stop placement**:
  1. **Host-side hit-stop in `src/app/`** (pausing simulation **Tick** stepping for 3–5 frames on heavy **Sim Events** in Modern mode).
  2. **Simulation-side hit-stop counter inside `src/sim/`**.
- **Showcase mechanics integration**:
  1. **Opt-in data-driven extensions** (`currentGrid`, `boss`) in `LevelDefinition` and `ArenaState` emitting additive `SimEvent`s.
  2. **Separate Showcase simulation fork** or runtime mechanic plugin layer.

## Decision outcome

Chosen option: **Lazy-loaded Three.js `three/webgpu` 3D renderer behind a 4-method `Renderer` Seam, host-side hit-stop, and opt-in Showcase simulation extensions** (resolving [issue #8](https://github.com/ZeleMate/bubble-trouble/issues/8)):

1. **Three.js `three/webgpu` (`WebGPURenderer` + TSL + `RenderPipeline`)**:
   - Chosen over Babylon.js for its **zero runtime sub-dependencies** (minimal supply-chain surface area, MIT license) and pure-renderer focus that slots cleanly behind `Renderer` without overlapping `src/sim/` or `src/audio/`.
   - Uses TSL node shaders and native `RenderPipeline` (compiling to WGSL on WebGPU with transparent WebGL2 fallback) for PBR refractive/iridescent **Bubbles** (`MeshPhysicalNodeMaterial`), projected underwater caustics, volumetric light shafts, soft shadows, dynamic point lights, instanced particles, GTAO, HDR ACES Filmic Bloom, and subtle tilt-shift Depth of Field.
   - Calibrated for built-in Apple M5 graphics (`dpr ≤ 2`, `2048²` shadow maps, instanced geometry/particles, High/Balanced quality preset) and dynamically `import()`ed via `createRenderer("modern")` so Retro mode never pays the 3D bundle cost.
2. **Symmetric 4-method `Renderer` Seam (`src/render/`)**:
   - `mount(container: HTMLElement): Promise<void>` (canvas setup, async `WebGPURenderer.init()` + WebGL2 fallback, resize observer)
   - `render(frame: RenderFrame): void` (synchronous per-**Frame** draw)
   - `setOptions(options: RendererOptions): void` (`{ reducedMotion, quality: "high" | "balanced", cameraMode: "diorama" | "overhead", scanlines }`)
   - `dispose(): void` (full GPU geometry, material, texture, and render-target cleanup so hot-swapping `RetroRenderer` ↔ `ModernRenderer` mid-**Run** leaks zero VRAM)
3. **3D Diorama Camera & `.glb`-Swappable `ModelRegistry` Seam**:
   - Renders the **Arena** as a true 3D reef diorama from a ~62° tilted perspective camera (narrow ~32° FOV for lane-push precision, `V` toggle to `85°` near-top-down, 1.5 s `ready` fly-in, subtle trauma shake).
   - Ships procedural sculptural 3D meshes and procedural PBR textures by default behind a `ModelRegistry` **Seam** that can optionally load `.glb` (glTF 2.0) assets per entity ID.
4. **Full-Era UI Shell & Modern Audio Profile (Decoupled from Mode)**:
   - Toggling `Retro` ↔ `Modern` transforms both the outer shell (1996 Classic Mac OS 7 window + pixel sidebar ↔ full-bleed widescreen 3D viewport + glassmorphic HUD) and the `AudioSink` voice profile (1996 chiptune/FM ↔ lush underwater ambience, stereo-panned SFX, sub-bass blasts, crystalline chimes, convolution reverb).
   - **Mode** (`classic` vs. `showcase`) and **Renderer** (`retro` vs. `modern`) stay independently switchable across all **Levels**, including **Agent Run**.
5. **Host-Side Hit-Stop (`src/app/`)**:
   - On heavy **Sim Events** (multi-kill crushes, **Dynamite** detonations, **Jewel Fusion**, boss phase breaks), `src/app/` pauses simulation stepping for 3–5 frames (~50–80 ms) in Modern mode while `ModernRenderer` renders impact flash/shockwave/camera trauma. Disabled during fast-forward replay and under `prefers-reduced-motion`. `src/sim/` remains 100% deterministic with identical **Tick** counts across renderers.
6. **Opt-In Showcase Mechanics (`src/sim/`)**:
   - Keeps the uniform `15 × 13` **Arena** grid across all 3 **Showcase** **Levels** (`mode: "showcase"`), adding optional `currentGrid?: string[]` (`. ^ v < >`) and `boss?: BossConfig` fields to `LevelDefinition` (absent on Classic **Levels**).
   - **Currents**: `1.2` tiles/s swimmer drift; free `90°` sliding-**Bubble** deflection capped at `8` deflections per slide (cycle-safe); opposing `180°` currents do not reverse sliding **Bubbles**; resting **Bubbles**, **Drifters**, and **Ink Traps** unaffected.
   - **Abyssal Kraken**: `3 × 3` armored 3-phase boss (`3` HP, `1` crack per phase) damaged only by ricocheted **Bubbles** (`≥ 1` bounce or **Current** deflection) or **Dynamite** blasts, featuring telegraphed `3`-tile **Tentacle Slams**, phase-transition **Current** reversals, minion waves, and deterministic rim ammo spawners preventing ammo soft-locks.
   - Additive Showcase **Sim Events**: `currentDeflect`, `currentsShifted`, `bossTelegraph`, `bossSlam`, `bossDamaged`, `bossPhaseChanged`, `bossDefeated`, `ammoRespawned`.

## Consequences

- Good: Dramatic generational contrast between 1996 Mac pixel art and real-time WebGPU 3D PBR behind the same `Renderer` and `AudioSink` **Seams**, with zero 3D dependencies leaking into `src/sim/` or Retro boot.
- Good: Three.js has zero runtime sub-dependencies and compiles TSL graphs across both WebGPU and WebGL2 fallback, protecting supply-chain security and cross-browser resilience.
- Good: Host-side hit-stop preserves replay determinism and Inspect AI eval parity across Classic and **Showcase** **Levels**.
- Bad: `ModernRenderer` introduces WebGPU/TSL shader complexity and requires careful GPU resource disposal in `dispose()` when toggling renderers mid-**Run**.
- Bad: Procedural sculptural 3D meshes require thoughtful silhouette design to match the charm of custom sculpted `.glb` models (mitigated by the swappable `ModelRegistry` **Seam**).

## Amendment (2026-12-19): no Depth of Field, and FSR1 upscaling on High

Depth of Field was the most expensive effect on High (`4.2 ms` of a `13.8 ms` frame on an Apple M5) and blurred threats the player needs to see, so it is removed. High now draws the scene at `75%` of the canvas resolution on dense displays and upscales it with Three.js's bundled FSR1. TAAU was tried and rejected because it tears moving characters and transparent **Bubbles**. See the [measurements](../research/modern-frame-budget/README.md) and [issue #125](https://github.com/ZeleMate/bubble-trouble/issues/125).
