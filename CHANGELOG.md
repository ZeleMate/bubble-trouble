# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/). Entries are written by hand at each release, because `release.yml` is disabled (see `docs/SETUP.md`).

## [1.3.0] - 2026-12-26

Version 1.3.0 replaces the rows of buttons around the game with two buttons and one menu, and adds a way back to the main menu. The rules are the same, and saved progress and replays from 1.2.x still work.

### Before you update

- `Esc` now opens the menu, which also pauses the run. `P` still pauses without the menu (#219).
- The mode list and the camera button are gone. Every mode starts from the title screen or the Level Board. `V` or the settings change the camera (#219).

### Added

- **One menu.** It holds the levels, replays, Agent Run, sound, look and settings. Only **Pause** and **Menu** stay on screen while you play (#219).
- **Main menu.** Leaves a paused or finished run for the title screen, and stops the agent or a replay (#218).

### Changed

- Retro and Modern each have their own finish: pixel letters and flat gold in Retro, metal letters and frosted glass in Modern (#219).

### Fixed

- With integer zoom, the Retro picture shrinks to fit a small window. It used to be cut off (#219).
- The star in the title menu no longer jumps to an item under a mouse that has not moved (#218).
- A run no longer starts paused after a click on **Pause** beside the Retro title screen (#218).

## [1.2.1] - 2026-12-26

Version 1.2.1 fixes the gaps found in a security review of the whole repository. The game itself plays the same, and saved progress and replays from 1.2.0 still work.

### Changed

- The game host and saved progress are split into smaller modules. The checks now reject import cycles, and imports that bypass a layer's public interface (#211, #212, #213).
- Vite, fast-check and the other development tools are up to date (#205, #209).

### Security

- Model answers in Agent Run are limited to 8,192 tokens. OpenRouter bills a cancelled request for its whole answer without reporting the cost, so the spending limits in the game could not see it (#210).
- The OpenRouter proxy stops reading an answer after 1 MiB and halts the agent (#210).
- Pages on other localhost ports can no longer read the project folder through the dev server (#210).
- The automated Claude review of pull requests can read only the project folder, and the format hook no longer runs Prettier configs that it finds next to a file (#210).

## [1.2.0] - 2026-12-24

Version 1.2.0 adds the Daily Reef, Trick Shots, medals and ghosts. It also improves the look and the frame times of the Modern renderer.

### Before you update

- Replays exported from 1.1.0 no longer play. Bank shots change the scoring rules, so the game refuses older replays with "Rules mismatch". Scores from earlier versions are not directly comparable.
- The game no longer opens inside an `<iframe>`, which includes embedded previews (#200).

### Added

- **Daily Reef.** Three new levels every day, the same for everyone, with a best score for the day and a count of days in a row (#178).
- **Trick Shots.** Ten puzzles with stationary enemies, each to be solved in one to four pushes (#182).
- **Level Board.** An overview of all levels with your medals and best times. You can start at any level you have reached (#174).
- **Medals.** Three per level: finish with half of the time left, lose no life, and crush two enemies at once (#169).
- **Ghosts.** Race your own fastest clear of a level, or the agent's (#172, #180).
- **Bank shots.** Each rebound before a hit adds the enemy's base points again (#185).
- **Push preview (Modern).** Shows the path of a pushed bubble and which jewels will fuse (#162).
- **Shot of the Level (Modern).** Repeats the best hit of a cleared level in slow motion (#146).
- **Cheers and music.** The game cheers close calls and friendly fire, and the music builds up with the score multiplier (#164, #166).

### Changed

- The Modern reef has denser coral, ruins in each biome, and new water, light and explosion effects (#142, #148, #150, #151, #152, #153, #154). A dive through bubbles now leads to the next level (#161, #183).
- Characters and items stand out more clearly in Modern (#155, #156, #160).
- Retro bubbles look closer to the 1996 game, and Pip and the enemies have new reactions (#142, #143).
- Modern no longer stutters periodically (#147), spends no GPU time on unlit blast lights (#149), and uses about a fifth less CPU time per frame (#195).
- The source code is split into smaller modules, and ESLint checks the imports between layers (#157 to #194).

### Fixed

- In Agent Run, **Step** plays exactly one decision and keeps a plan that was already paid for. The budget message no longer hides a fatal error (#179).
- The size limits for custom `.glb` models count all textures and all meshes that share a geometry (#190).

### Security

- Other pages cannot frame the local servers, so they cannot trick you into starting the agent (#200).
- The built page has a Content Security Policy that allows only its own scripts, styles and fonts (#200).
- The OpenRouter proxy refuses redirects, so prompts cannot be sent to another address (#200).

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
