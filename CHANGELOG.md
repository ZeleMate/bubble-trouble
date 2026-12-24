# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/). Entries are written by hand at each release, because `release.yml` is disabled (see `docs/SETUP.md`).

## [1.2.0] - 2026-12-24

### Added

- **Daily Reef**: three new Levels every day, the same for everyone, with a best score for the day and a count of days in a row (#178).
- **Trick Shots**: ten small puzzles in which the Enemies hold still and one to four pushes have to clear the Level (#182).
- **Level Board**: a map of all Levels with their Medals and best times. Start a Run at any Level you have reached (#174).
- **Medals**: three per Level, for clearing it with half of the time left, for losing no life, and for crushing two Enemies at once (#169).
- **Ghosts**: race a see-through Pip that swims your fastest clear of a Level, or the Agent's (#172, #180).
- **Bank Shots**: every rebound before a hit adds the Enemy's base points once more (#185, ADR 0015).
- **Push preview** in Modern: see where a pushed Bubble will go, round Currents and back after a rebound, and which Jewels will fuse (#162).
- **Shot of the Level** in Modern: the best hit of a cleared Level again, close up and in slow motion (#146, ADR 0013).
- **Cheers** for close calls, friendly fire and own goals (#166), and music and corner pearls that build up with the multiplier (#164).
- **A livelier Modern reef** (ADR 0012): a dense coral reef and an opening swoop from the Title Screen (#142), ruins for each biome (#148), opal pearls (#150), blasts that explode under water (#151), ripples and wakes (#152), coloured light from glowing things (#153), reflections in the wet floor (#154), and a dive through bubbles to the next Level with its own sound (#161, #183).
- **Clearer characters and items** in Modern: a lit outline, beating veins and a fall for the Kraken (#155), Pip and the Enemies in their own colours in every biome (#156), and Dynamite as a sea mine and rings of light on Bounce Bubbles (#160).
- **Retro**: Bubbles closer to 1996, and playful reactions of Pip and the Enemies (#142, #143).

### Changed

- **Replays exported from 1.1.0 no longer play.** Bank Shots raise the rules version to `0.3.0`, so an older Replay is refused with "Rules mismatch". High scores from before are not quite comparable.
- **Modern runs smoother**: no more periodic stutters (#147), unlit blast lights cost no GPU time (#149), a frame takes about a fifth less CPU time (#195), and switching to Modern no longer waits for the title logo (#143).
- **The code is split into deep modules** with one small entry per layer, and ESLint checks which layer may import which (ADR 0014, #157 to #194).
- **Upkeep**: live evals run on demand instead of every night (#198), and only GitHub Actions updates from Dependabot still merge by themselves (#201).

### Fixed

- **Agent Run**: Step plays exactly one Decision and no longer throws away a Plan that was already paid for, and a fatal error is no longer replaced by the budget message (#179).
- **Custom `.glb` models**: all texture slots and every mesh that shares a geometry now count towards the size limits (#190).

### Security

- **The local servers can't be framed by other pages**, so nobody can trick you into clicking Start Agent. The game therefore no longer opens in previews that use an `<iframe>` (#200).
- **The built page has a Content Security Policy** that allows only its own scripts, styles and fonts (#200).
- **The OpenRouter proxy refuses redirects**, so a prompt can't be sent to another address (#200).

## [1.1.0] - 2026-12-22

### Added

- **Shared Posable 3D Cast & Retro Baked Sprite Pipeline (`src/render/cast/`, `scripts/bake-sprites.ts`, ADR 0010)**: Built **Pip**, **Drift Urchin**, **Pinch Crab**, **Ink Squid**, **Volt Jelly**, **Ink Trap**, **Jewels**, **Dynamite**, **Drifters**, **Currents**, ammo spawners, and the **Abyssal Kraken** (with faceted crystal shield and erupting tentacles) once as posable 3D models shared across both renderers. Added deterministic headless Chromium baking to `40 × 40` px and `120 × 120` px Retro sprite sheets (`public/assets/sprites/cast-*.png`) plus presentation-only `castMotion.ts` driving smooth diagonal turn transitions, idle glances/blinks, push lunges, telegraph wind-ups, and egg hatching.
- **Six Reproducible Clean-Room Retro Seabeds (`scripts/bake-seabeds.ts`, `scripts/seabeds/`)**: Added deterministic `256 × 256` seamless toroidal Retro seabed baking for all six themes (`act1_shallows` through `showcase_volcanic`) meeting 256-colour and WCAG `4.5:1` HUD contrast invariants, with clean-room Act 1 (coiled nautilus & fluted scallop shells on teal limestone) and Act 2 (clustered bronze-amber hydrothermal volcanic vents on scarlet basalt) seafloor motifs.
- **Retro Title Screen Harmonization, Arcade Hit VFX & Level Slide (`src/render/retro/`)**: Rebuilt the ***TIDE POPPERS*** emblem as grainy marbled bubble tubes over ~450 dark-purple micro-bubbles scaling cleanly with the `4:3` frame, added clock-timed orange starburst + single-colour chunky star-scatter hit VFX, wobbly rising air bubbles, carved **Abyssal Kraken** basalt HP bar, and `0.5 s` sideways Level-to-Level slide transitions.
- **Modern Readable Look & Sculpted Shared Cast (`src/render/modern/`, ADR 0011)**: Rescued Modern visuals with sunlit underwater atmospheres, Snell's window & god rays, solid pearl **Bubbles** (`>= 3:1` floor contrast across all biomes and cameras), a raised `40°` default camera (`diorama`, keeping `Overhead` and `3rd-Person` with `Q`/`E` orbit via `V`), backlit translucent `MeshSSSNodeMaterial` fins on **Pip**, instanced spines on **Drift Urchin**, and the colossal gilded-obsidian **Abyssal Kraken** towering over its glowing Voronoi magma caldera in `showcase-03`.
- **Modern Frame-Budget Rescue (`scripts/bench/modernFrame.html`)**: Removed Depth of Field, kept live GTAO with `75%` internal resolution + FSR1 upscaling on HiDPI screens, and precomputed static Voronoi/pose caches to hold Apple Silicon WebGPU `High` frames within the `8 ms` median budget (`6.0 ms` third-person, `7.3 ms` raised default).

### Changed

- **Pre-Public Release Gate, Docs & Showcase Refresh (`#123`, `#139`)**: Replaced Act 1 and Act 2 seabed motifs following the clean-room IP audit, refreshed all Retro & Modern showcase screenshots in `docs/screenshots/` (`< 500 KB`), updated `docs/spec/02-presentation-and-audio.md`, `README.md`, `docs/slo.md`, and `docs/THREAT_MODEL.md`, and verified all 15 Levels, both renderers, camera/radar/settings/audio/replay/agent flows with zero console or page errors.

### Fixed

- **Retro Rework Review & Simulation Test Hardening (`#138`, `#128`)**: Resolved follow-up review findings on Retro animation timing and HUD contrast, and tightened deterministic simulation slide-bound checks in Family 3 tests without modifying simulation rules or golden Replays.

## [1.0.0] - 2026-12-17

### Added

- **Pure 60 Hz Deterministic Simulation (`src/sim/`)**: 9-pass grid-pushing puzzle engine across a `16 × 11` **Arena**, 4 **Enemy** archetypes (**Drift Urchin**, **Pinch Crab**, **Ink Squid**, **Volt Jelly**), 4 **Bounce Tiers**, **Dynamite** cascades, **Jewel Fusion**, **PEARL** / Freeze / Invisibility **Drifters**, **Bonus Multiplier** (`×1`–`×5`), synchronous 64-bit FNV-1a state hashing, and `validateLevel()`.
- **12-Level Classic Campaign & 3 Showcase Levels**: 4 themed **Acts** (`classic-01`–`classic-12`) plus 3 opt-in **Showcase** stages featuring directional **Currents** and the 3-phase **Abyssal Kraken** boss encounter.
- **Retro 1996 2D Renderer (`src/render/retro/`)**: Borderless `640 × 480` pixel-snapped arcade canvas with `40 × 40` supersampled Phong sprites (`ProceduralSpriteAtlas` + optional Zod-validated `SheetSpriteAtlas`), seamless `256 × 256` fractal seabed tiles across 6 palettes, in-canvas rainbow marker HUD, starburst/star-scatter VFX, and full-bleed marbled title screen.
- **Modern WebGPU 3D Renderer (`src/render/modern/`)**: Lazy-loaded `three/webgpu` + TSL shader stack (with WebGL2 fallback) featuring chiaroscuro underwater lighting, procedural PMREM IBL & Voronoi caustics, 360° sunken cathedral dais & living reef biomes, prismatic optical glass **Bubbles**, sculpted bio-luminous 3D cast & **Abyssal Kraken** caldera animated with `AnimationMixer`, panoramic `18°` 3rd-person follow-cam with `Q`/`E` 90° orbit & camera-relative movement, `V` camera cycle (`3rd-Person` / `Diorama` / `Overhead`), kinetic shockwave/scorch/cavitation VFX & scaled 3D callouts, frameless editorial HUD, and transparent Astrolabe Reef Radar with viewport edge threat flares.
- **Dual Procedural Web Audio (`src/audio/`)**: Hot-swappable `RetroSoundBank` and `ModernSoundBank` (`StereoPannerNode` camera-relative panning, procedural `ConvolverNode` reverb, 5 motifs + 3-phase Kraken track, stingers, and compressor/voice-cap protections).
- **Deterministic Replays & OpenRouter Agent Run**: Exportable/importable RLE **Replay** files with `1×`/`2×`/`4×` playback, localhost-only Vite BFF proxy (`src/server/agentProxy.ts`), pinned 4-model allowlist, strict Zod `AgentPlanSchema`, **Tactical**/**Arcade Live** modes, USD spend caps, and instant **Take Over (Human)**.
- **Verification & Eval Harness**: Vitest unit/property (`fast-check`)/DOM (`happy-dom`) suite (`>98%` line coverage), Playwright Chromium E2E smoke suite, Inspect AI `red_team` / `golden` / `benchmark` eval bridge (`src/eval/`, `evals/`), OSV-Scanner, Semgrep, Gitleaks, and MIT release governance (`LICENSE`, `CODE_OF_CONDUCT.md`).
