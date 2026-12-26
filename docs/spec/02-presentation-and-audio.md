# 02 — Presentation, Asset Pipeline & Dual Web Audio

Authoritative specification for `src/render/`, `src/audio/`, and outer UI shells in `src/app/`. See [ADR 0004](../decisions/0004-pure-simulation-architecture-and-seams.md) and [ADR 0005](../decisions/0005-modern-webgpu-renderer-and-showcase-extensions.md) for seam rationales.

---

## 1. `Renderer` Seam & Mode/Era Decoupling

`src/render/` hides both `RetroRenderer` and `ModernRenderer` behind one symmetric 4-method **Interface**:

```typescript
export interface RenderFrame {
  readonly prevState: Readonly<RunState>;
  readonly currState: Readonly<RunState>;
  readonly alpha: number; // [0, 1]
  readonly events: readonly SimEvent[];
  readonly simSpeedMultiplier?: number; // replay speed (> 1 suppresses noisy VFX/ambient drift)
}

export interface RendererOptions {
  readonly reducedMotion: boolean;
  readonly quality: "high" | "balanced";
  readonly cameraMode: "third_person" | "diorama" | "overhead";
  readonly cameraYawSteps?: number;
  readonly scanlines: boolean;
  readonly retroScaling?: "integer" | "fit";
}

export interface Renderer {
  mount(container: HTMLElement): Promise<void>;
  render(frame: RenderFrame): void;
  setOptions(options: RendererOptions): void;
  dispose(): void;
}
```

### Decoupling & Host-Side Hit-Stop

- **Independent Toggles**: **Mode** (`classic` vs. `showcase`) and **Renderer** (`retro` vs. `modern`) switch independently at any moment, including mid-**Run** during human or **Agent Run** play. `createRenderer("modern")` dynamically `import()`s Three.js so `Retro` mode pays zero 3D bundle cost. `dispose()` tears down all GPU resources before mounting the replacement **Adapter**.
- **Outer Shell Transformation**: Toggling `Retro` ↔ `Modern` swaps both the in-**Arena** `Renderer`, the outer HTML shell (borderless `640 × 480` Retro arcade frame ↔ full-bleed frameless 3D HUD with Astrolabe Reef Radar), and the `AudioSink` `SoundBank` profile (`retro` ↔ `modern`).
- **Host-Side Hit-Stop (`src/app/`)**: Reconciled in Ticket `#19` — `src/app/` pauses simulation **Tick** stepping while keeping rendering alive for **`2` Frames** on normal enemy crush / standard **Dynamite** detonation in both eras, escalating to **`4` Frames** in `Modern` on peak spectacle events (`3+` multi-kill, Super **Dynamite**, **Jewel Fusion**, **Abyssal Kraken** phase break). Disabled under `prefers-reduced-motion` and replay fast-forward (`> 1×`), leaving `src/sim/` 100% deterministic.

### Medals (`src/app/medals.ts`)

Each **Level** has three **Medals** that the player can win one by one, over as many **Runs** as it takes: **Swift** (cleared with at least half of the time left), **Safe** (no life lost) and **Double** (two **Enemies** in one push, or in one blast with its chain reaction; a push by an **Enemy** counts too). The banner in both shells names them when a **Level** starts and while paused, and drops the new ones in when it ends. Under `prefers-reduced-motion` they are simply there.

They are a reaction, never a rule ([ADR 0012](../decisions/0012-living-reef-and-playful-reactions.md)): the host reads them from the `SimEvent`s, and they give no points. A **Level** counts only if the player drove all of it, so **Agent Runs** and **Replays** win none. They stay in `localStorage` (`tide_poppers_medals_v1`), and what is read back is checked with a schema.

### Ghost and best time (`src/app/ghostRuns.ts`)

The host keeps the player's fastest clear of each **Level**, counted from the end of `ready`. The banner names the best time when a **Level** starts and compares with it when the **Level** ends. The next time, a **Ghost** swims the same way beside **Pip**: blue light in Modern (`ghostGeometry.ts`), **Pip**'s own sprites at half strength in Retro. It makes room when it comes within a tile of **Pip**, and fades when its clear is over.

The host passes it on as `RenderFrame.ghost`, so the simulation knows nothing of it. The rules for who counts are those of the **Medals**: no **Agent Run**, no **Replay**. One position every `4` **Ticks** is kept in `localStorage` (`tide_poppers_ghosts_v1`), about `4 KB` for a minute (a clear slower than `5` minutes is not kept), and checked with a schema when read back. A new `rulesVersion` drops all ghosts, because the walls may have moved.

The host keeps the fastest clears of the **Agent** in the same way, apart from the player's (`tide_poppers_agent_ghosts_v1`), so a player can race the **Agent**. Its **Ghost** is green in Modern, and has a green ring in Retro. The Settings choose the opponent: **My best**, **Agent** or **Off**. If the chosen one has not cleared the **Level**, the other one swims along. The banner names the **Agent**'s time too, and says when it is beaten. Times are counted in **Ticks**, so in Tactical pacing the **Agent** has all the time it wants to think. A **Level** counts for the **Agent** only if it drove all of it from the end of `ready`.

### Level Board (`src/app/levelBoard.ts`, `src/app/shell/levelBoardView.ts`)

`LEVELS` on the title screen, in the menu, and in the banner of a paused or finished **Run**, opens a board of all **Levels** in both shells: a small map of the opening **Arena**, the name, the **Medals** and the best time. A click starts a **Run** there for the player, with fresh lives and no score, and **Restart** or `PLAY AGAIN` start at the same **Level** again. Picking a mode on the title screen starts at its first **Level**.

A **Level** is open once the player has reached it or cleared the one before; the first **Level** of each mode always is. A **Run** that an **Agent** had a hand in, or a **Replay**, opens none by reaching it. The open **Levels** are kept in `localStorage` (`tide_poppers_levels_v1`) and checked with a schema when read back. While the board is open it has the keyboard to itself: arrow keys move between open **Levels**, `Escape` closes it.

`MAIN MENU`, beside `LEVELS` in the menu and in that banner, leaves the **Run** for the title screen. It ends the **Run**, stops the **Agent** or the **Replay**, and closes the drawers. A new **Run** of the same mode waits behind the menu and makes no sound until it starts.

### Daily Reef (`src/app/dailyLevels.ts`, `src/app/dailyReef.ts`)

`DAILY` on the title screen, and the button at the top of the **Level Board**, start a **Run** of three new **Levels** that get harder. The player's local date decides everything: the layouts, their seabeds, their names and the seed, so everyone meets the same reef on the same day, without a server.

Each **Level** is spliced from two campaign **Levels** at a row in the middle, either of them possibly upside down, and then possibly mirrored. All splices that pass `validateLevel` are shuffled once and dealt out one day at a time, so no layout comes back for `250` days, and the three of a day share no source. No rule changes ([ADR 0012](../decisions/0012-living-reef-and-playful-reactions.md)). A change to the campaign **Levels** changes the reefs too, and comes with a new `rulesVersion` anyway.

The best score counts for that day only, and the banner compares with it when a **Run** ends. Days in a row with a cleared reef are counted. An **Agent Run** or a **Replay** counts for neither. A **Replay** of a reef names its date in the `levelId`, so it plays on any later day. The record is kept in `localStorage` (`tide_poppers_daily_v1`) and checked with a schema when read back; **Medals** and **Ghosts** of older reefs are dropped. A record from a later day than today, left by a wrong clock, is ignored.

---

### Trick Shots (`src/app/trickLevels.ts`, `src/app/trickShots.ts`)

Ten small puzzles: the **Enemies** hold still (`urchinSpeed` near `0`), and one to four pushes have to clear the **Level**. A push counts when it moves or pops a **Bubble** or lights **Dynamite**. Popping an **Enemy** trapped by a **Jewel Fusion** is free. The HUD shows a small dot for each push that is left.

The host does the counting, so the rules know nothing of it (ADR 0012). When all pushes are spent and nothing slides, burns or is trapped any more, or when **Pip** is hit, the banner says so for a second and the same **Trick Shot** starts again. `R` starts it again at once. After a solved one the next follows in the same **Run**.

They are found in a row on the **Level Board**, where all of them are open. Solved ones are kept in `localStorage` (`tide_poppers_trick_shots_v1`). They win no **Medals**, best times, **Ghosts** or high score. The pushes of an **Agent Run** are not counted, and whoever takes over from the **Agent** starts the **Trick Shot** again. There is no time bonus, so no clock is shown.

`test/app/trickShots.test.ts` plays each solution with real **Intents**, and searches all ways with fewer pushes (each push waits until the one before has come to rest) to show that none is enough. A new **Trick Shot** needs an entry in both files.

### The Shell (`src/app/shell/`)

Both shells have the same parts, without boxes, in ivory and gold inscription lettering ([ADR 0017](../decisions/0017-shell-controls-without-boxes.md)). What they are made of follows the picture under them:

- **Retro (`retroLook.css`)**: the pixels of the `640 × 480` picture. Letters cut into pixels, gold in three flat bands, shade as a pattern of dots, the sea-green line of the 1996 strip, and the sprite of **Pip** for the **Lives**. No glow, blur or transition.
- **Modern (`modernLook.css`)**: light on metal, glass and pearl. Letters with a metal sheen, fine line icons, frosted panels, and soft transitions that stop under reduced motion.

The parts:

- **Readouts**, from left to right: **Lives** (a fish and the number), **Score** (six digits in Retro, with the empty ones unlit) with the **Bonus Multiplier** (only from `×2`), the `P-E-A-R-L` letters (gold in Retro and a pearl in Modern when collected), and the clock over a line that runs out (coral below `15 s`). A **Trick Shot** has a stone for each push instead, and the **Abyssal Kraken** one for each hit point, blue while it is shielded.
- **Two buttons**: **Pause** (`P`) and **Menu** (`Esc`). An icon each, with the name and the key beside it when a **Level** begins, while the **Run** stands still, and on hover and keyboard focus. In a narrow window Retro shows only the icons, and only a screen reader says the names.
- **Menu (`gameMenu.ts`)**: the **Run** stands still while it is open. It names the **Level**, the **Act** and the high score, and has **Resume**, **Restart**, **Levels**, **Replays**, **Agent run**, **Sound**, **Look** (Retro or Modern), **Settings** and **Main menu**. The arrow keys and `Tab` move, `Esc` closes it and goes on with the **Run**. It stays open when the look changes. On the title screen it has only **Sound** and **Look**.
- **Drawers**: **Settings**, **Replays** and **Agent run** open at the side, in place of the menu, and close with their own button. The **Run** waits until the player resumes it.
- **Banners** lie at the top when a **Level** starts or ends, so that they never cover the centre lane, and in the middle while the **Run** stands still.

---

## 2. 1996 Classic Mac Retro Stack (`src/render/retro/`)

- **Logical Canvas & Scaling**: `40 × 40` px tiles over the borderless `16 × 11` grid (`OUTER_WALL_THICKNESS_TILES = 0`) → `640 × 440` px playfield + `40` px bottom HUD slot below a `1–2` px glowing emerald-cyan horizontal rule at `y = 440` → **`640 × 480` px** logical canvas. Uses `imageSmoothingEnabled = false`, `image-rendering: pixelated`, `fit` scaling by default so the frame fills the window, optional integer CSS zoom (`1×` / `2×` / `3×`, or `fit` where not even `1×` has room), and optional scanline overlay (off by default).
- **HUD Strip (`src/render/retro/painting/hudStrip.ts`, `src/app/shell/hudView.ts`)**: the canvas keeps `640 × 40 px` (`y = 440..480`) under an `86%` dark scrim, which keeps every HUD colour at a contrast of `4.5:1` or more on all six seabeds (checked by `test/render/hudStrip.test.ts`; the unlit zeros before the score are decoration). The shell lays its readouts on it (see [The Shell](#the-shell-srcappshell)). The **Kraken** also carries a carved basalt bar with one ember gem per hit point, blue while shielded, inside its own `3 × 3` footprint.
- **Logical-Pixel Snapping**: Interpolates entity coordinates using `RenderFrame.alpha`, then snaps (`Math.round`) to whole logical pixels on the `640 × 480` canvas (zero mixels), with edge **Bubbles** sitting flush against the playfield perimeter.
- **Borderless Retro Shell (`src/app/shell/layouts.ts`)**: Dark viewport around the borderless `4:3` (`640 × 480`) picture, with nothing outside it but an open drawer.
- **1996-Inspired Full-Bleed Title Screen (`src/render/retro/titleScreenArt.ts`, `src/app/titleScreen.ts`)**: Full-bleed Act 1 teal limestone & seashell seabed tile overlaid with a soft radial + menu vignette, marbled orange-gold ***TIDE POPPERS*** bubble-letter emblem (`580 × 215`) on a dense foam of about `450` dark-purple/indigo micro-bubbles, both with the grain, dark shadows and small highlights of the baked sprites, a soft shadow on the seabed, rising air bubbles (none under `prefers-reduced-motion`), two-column tall whimsical yellow uppercase menu (`CLASSIC`, `SHOWCASE`, `DAILY`, `LEVELS` | `REPLAY`, `AGENT RUN`, `SETTINGS`, `CONTROLS`) with keyboard grid navigation + Controls modal, thin gold-outlined bottom plaque, and a 5-pointed yellow star focus icon & cursor trail (suppressed under `prefers-reduced-motion`). In Retro the emblem and menu scale with the `4:3` frame, so the emblem's pixels are the same size as the seabed's. In Modern the live reef shows in place of the painted backdrop (see Opening Shot below), and the emblem has twice the pixels and no grain — sharing one cached `1160 × 430` analytic-edge studio raster with Retro so switching eras is instant. Mid-**Run** renderer switching never re-opens it (`?skipTitle=1` bypasses directly into gameplay).
- **Local Fonts (`public/fonts/`)**: Bundled SIL OFL 1.1 `.woff2` fonts — **Marcellus** with the figures of **Cinzel** (Modern HUD, menu and drawers), **Tide Pixel** (the same in Retro: Cinzel cut into pixels at `12`, `16`, `22` and `32` px, by `uv run scripts/fonts/bake_pixel_fonts.py`), **Pixelify Sans** and **Silkscreen** — with clean system fallbacks and zero external CDN requests.

### Curated 256-Color-Era Palettes & Seamless `256 × 256` Seabed Themes (6 Reconciled Themes)

Standardized across Ticket `#13`, Ticket `#14`, Ticket `#19`, and `#89`: Retro tiles a periodic toroidal `256 × 256` per-pixel fractal & 3D-shaded seabed across the full `640 × 480` logical canvas (continuing heavily darkened underneath the `40 px` bottom HUD strip):

| Theme ID | Usage | Seabed Motif (`256 × 256` Seamless) | Floor Primary / Alt | Wall Base / Highlight |
|---|---|---|---|---|
| `act1_shallows` | Act 1 (`classic-01..03`), `showcase-01` | Grainy teal limestone rock with shimmering aqua caustic lines, coiled amber nautilus shells and fluted pearl scallop shells | `#144B5E` / `#195C72` | `#2E8B8B` / `#76D7C4` |
| `act2_coral` | Act 2 (`classic-04..06`) | Scarlet volcanic basalt boulders with maroon crevices, ember light lines and clustered bronze-amber hydrothermal vents | `#4E0B16` / `#6A1420` | `#9E4758` / `#E88B84` |
| `act3_kelp` | Act 3 (`classic-07..09`) | Pink-magenta stone carved into diagonal waves, with low maroon brittle stars and light lines | `#3B114A` / `#521A66` | `#6E2A70` / `#D27AD8` |
| `act4_abyss` | Act 4 (`classic-10..12`) | Tightly packed cobalt, sapphire and cerulean spheres with dark navy gaps | `#101730` / `#172142` | `#3D3466` / `#8A7CE0` |
| `showcase_biolum` | `showcase-02` | Dark sapphire rock with faint fish and urchin fossils and a few `#38F2D6` glowing specks | `#101730` / `#172142` | `#3D3466` / `#38F2D6` |
| `showcase_volcanic` | `showcase-03` | Dark slate around sunken calderas under dim ultramarine light, so the **Abyssal Kraken** and **Currents** stand out | `#0B1C6E` / `#132D9E` | `#592622` / `#FF7838` fissure glow |

- **Seabed Files (`public/assets/sprites/seabed-*.png`)**: all six themes load from PNG files listed under `seabeds` in the sprite manifest. The Title Screen takes its Act 1 seabed from the same entry. The procedural seabeds in `seabedBackgrounds.ts` remain as the fallback. `pnpm run seabeds:bake` draws all six themes from `scripts/seabeds/` and gives the same files each time.
- **Seabed Colour Targets**: checked by `test/tooling/bakeSeabeds.test.ts` (Acts 2–4 measured from the 1996 game in [`#120`](https://github.com/ZeleMate/bubble-trouble/issues/120); Act 1 keeps the colours of the picture the owner approved, under the clean-room shells of [`#123`](https://github.com/ZeleMate/bubble-trouble/issues/123)). Luminance and saturation may differ by `0.05` and hue by `10°`. The Showcase themes have no target; they stay dark.

  | Theme | Dark (10%) | Middle (50%) | Bright (90%) | Saturation | Hue |
  |---|---|---|---|---|---|
  | `act1_shallows` | `0.09` | `0.23` | `0.34` | `0.51` | `192°` |
  | `act2_coral` | `0.15` | `0.21` | `0.48` | `0.99` | `5°` |
  | `act3_kelp` | `0.13` | `0.34` | `0.58` | `0.70` | `335°` |
  | `act4_abyss` | `0.08` | `0.25` | `0.47` | `0.98` | `227°` |

- **Invariant Colorblind-Safe Foregrounds**: **Pip** `#FFD23F` + brass `#C47B2B`, **Clear** `#E8F7FF` (marbled `#E2E4FF` / `#8A90D4` / `#464C96`), **Sapphire (1)** `#2C7EFF`, **Magenta (2)** `#F238A8`, **Gold (3)** `#FFBE2E`, **Dynamite** `#FF3B30` / `#FF2E9A` / `#FFF066`, **Jewel** `#32F0A8` / `#FFFFFF`.
- **Readability & Telegraphs** (locked in `#10`, refined in `#88`): Sliding Bounce **Bubbles** decrement compact lower-right corner crystal micro-glints (`3 -> 2 -> 1 -> hollow corner ring`) with zero centered googly-eye dots; blocked pushes on Bounce/**Jewel** trigger a cosmetic nudge + glint; **Pinch Crab**/**Volt Jelly** telegraphs show directional indicator + target-tile highlight; lit **Dynamite** shows pulsing `3 × 3` / `13`-tile star floor outlines in final `30` **Ticks**.
- **Classic 1996 Arcade VFX & Playful Reactions (`src/render/retro/retroVfx.ts`, `retroEffects.ts`, `src/render/reactions.ts`)**: A hit is a short, grainy orange starburst (`48`, `68` or `80 px` for **Bubble** pops, **Enemy** crushes and combos), then `4–8` chunky 5-pointed stars in one colour, never the colour of the seabed. Black-outlined multi-colored score pop-ups (`50`, `100`, `200`, `400`, `800`, **Jewel Fusion** bonuses) rise from just above the hit. `18–26 px` hollow transparent air bubbles rise all the time, and their outlines wobble and stretch through `12` shapes a second. White capture flashes, circular capture rings, and faintly visible **Enemy** silhouettes inside **Incubating**/**Trapped** bubbles—plus the shared presentation-only playful reactions: active **Enemies** panic (`!` alert badge, shiver, stretch) when a sliding **Bubble** bears down on them, crushed **Enemies** flatten and tumble off the playfield (clipped above the bottom HUD), **Pip** hops and spins through its 8 baked views after big hits, and a cleared **Level** throws a party with rippling **Bubble** waves, spinning **Pip** and rhythmic star bursts—all respecting `prefers-reduced-motion` and replay fast-forward (`simSpeedMultiplier > 1`). `RetroRenderer` times them with a clock, so they run at the same speed on `60 Hz` and `120 Hz` displays.
- **Level Slide (`src/render/retro/levelSlide.ts`)**: when a **Run** moves on to its next **Level**, the old one slides out to the left while the new one slides in from the right, over `0.5 s`. The HUD stays still. It is presentation only: the simulation and input keep running, and the slide fits inside the `1.5 s` `ready` phase. Under `prefers-reduced-motion`, in replay fast-forward, and for a new **Run**, another **Mode** or a loaded **Replay**, it is a plain cut.

### `SpriteAtlas` Seam & ~`56`-ID Manifest

- **Interface**: `tileSize` (`40`), `getFrame(spriteId, frameIndex) -> { source, sx, sy, sw, sh }`, `getFrameCount(spriteId)`, and optional `getSeabedTile(theme)` and `hasOverride(spriteId)`. The animation planner reads frame counts from the atlas, so a sheet may use more frames than the procedural sprite. Horizontal-flip mirroring handled in `RetroRenderer`.
- **`ProceduralSpriteAtlas` (Fallback)**: Boot-baked 1996 Ray Dream / Bryce 3D supersampled (`160 × 160 → 40 × 40`, `240 × 240 → 120 × 120` **Abyssal Kraken**) Phong/PBR sprites with 3-point lighting, multi-octave marbled fBm bump mapping, metallic chrome & translucent Fresnel glass shaders, soft contact shadows, Bayer-dithered floor/wall tiles, and zero flat 2D cartoon ink outlines.
- **`SheetSpriteAtlas` (Default in Browsers)**: Zod-validated `/assets/sprites/manifest.json` (`{ schemaVersion: 1, tileSize: 40, sheets, seabeds, sprites }`) with per-`SpriteId` fallback to `ProceduralSpriteAtlas`. `seabeds` maps a level theme to a tileable sheet. Animated sprites may have `1`–`32` frames; stills have one.
- **Shared Cast & Sprite Bake (`src/render/cast/`, `scripts/bake-sprites.ts`)**: **Pip**, all four **Enemies**, the **Ink Trap**, **Jewels**, **Dynamite**, **Drifters**, **Currents**, spawner pads and the **Abyssal Kraken** with its shield and tentacles are posable 3D models shared by both Renderers. `pnpm run sprites:bake` turns their poses into the `cast-*.png` sheets and manifest entries; Retro never imports the models. The frame plan is `scripts/sprites/castFrames.ts`. See [ADR 0010](../decisions/0010-shared-posable-cast-and-baked-retro-sprites.md).
- **Cast Motion (`src/render/retro/castMotion.ts`)**: presentation-only state that turns **Pip** and active **Enemies** through the diagonal views (`4` ticks each), times the push and remembers when **Pip** last moved. An **Enemy**'s telegraph plays its wind-up over the whole warning, then a `9`-tick strike. Eggs breathe until `incubationTicks` remain, then hatch once. A still **Pip** breathes, glances to both sides and blinks within `2.4 s`. It never delays input or reaches the simulation, and `prefers-reduced-motion` makes turns instant and holds the first frame.
- **`SpriteId` Manifest (~`88` IDs; procedural frame counts, baked counts in brackets)**:
  - **Pip**: `pip_idle` (2f) [24], `pip_idle_h` and `pip_idle_up` [24], `pip_swim_h/up/down` (4f) [8], `pip_turn_up_h` and `pip_turn_down_h` [8], `pip_push_h/up/down` (2f) [9], `pip_dying` (4f) [8]
  - **Enemies & Ink Trap**: `urchin_move` (4f) [16], `urchin_move_h`, `urchin_move_up`, `urchin_turn_up_h` and `urchin_turn_down_h` [16], `urchin_trapped` (2f) [8]; `crab_move_h`, `crab_move_v` (facing the viewer), `crab_move_up` and `crab_turn_up/down_h` (4f) [16]; `squid_move` and `jelly_move`, each with `_h`, `_up` and two turn views (4f) [16]; `crab_telegraph`, `squid_push_telegraph`, `squid_spit_telegraph` and `jelly_telegraph`, each with `_h` and `_up` (2f) [9]; `crab_trapped`, `squid_trapped` and `jelly_trapped` (2f) [12]; `urchin/crab/squid/jelly_incubating` [12], which fall back to the shared `enemy_incubating` (3f); `ink_trap` (2f) [8]
  - **Bubbles**: `bubble_clear` (1f), `bubble_bounce_1` (1f), `bubble_bounce_2` (1f), `bubble_bounce_3` (1f), `dynamite_std_idle` (1f), `dynamite_std_fuse` (4f) [8], `dynamite_super_idle` (1f), `dynamite_super_fuse` (4f) [8], `jewel` (4f) [12]
  - **Drifters**: `drifter_pearl_p/e/a/r/l` (2f each), `drifter_freeze` (2f), `drifter_invis` (2f), all [12]
  - **Tiles (across 6 themes), Showcase & VFX**: `tile_floor_<theme>` (2f), `tile_wall_outer_<theme>` (1f), `tile_wall_inner_<theme>` (1f), `current_n/e/s/w` (4f) [12], `ammo_spawner` (2f) [12], `120 × 120` `kraken_phase1/2/3` (4f each) [16], `120 × 120` `kraken_shield` (2f) [8], `kraken_tentacle_telegraph` (2f) [8], `kraken_tentacle_slam` (3f) [6], `vfx_pop` (4f), `vfx_blast_core` (4f), `vfx_blast_arm` (4f), `vfx_jewel_fusion` (4f), `vfx_push_glint` (2f)

---

## 3. Modern WebGPU 3D Stack (`src/render/modern/`)

- **Engine**: Lazy-loaded Three.js `three/webgpu` (`WebGPURenderer` + `three/tsl` node shaders + native `RenderPipeline`) with transparent WebGL2 fallback and zero runtime sub-dependencies.
- **Atmosphere, Architecture & Materials**: Lit water in every biome: a gradient dome (`waterAtmosphere.ts`) and fog that thickens outside the **Arena** and with depth; procedural PMREM environment IBL, two moving layers of a caustic tile traced once at start-up (`causticTexture.ts`), and multi-channel PBR procedural surface textures. The **Arena** stands on a stone terrace in a rolling seabed (`seabedTerrain.ts`), ringed by columns and arches in the style of its biome (`ruinGeometry.ts`: fluted temple stone in the Shallows, hexagonal basalt pipes in the Coral Canyons, shipwreck timber in the Kelp Trenches, glowing crystal in the Abyss and the Bioluminescent Rift, and obsidian with lava in the cracks in the Volcanic Caldera) and a dense clean-room reef of corals, sponges, anemones, fans, clams and coiled nautilus shells (`reefGeometry.ts`, `reefPlanner.ts`), coloured per **Act**/theme. See [ADR 0012](../decisions/0012-living-reef-and-playful-reactions.md).
- **Sunlight & Wildlife**: On `high`, a bright Snell's window ripples in the surface ahead of the low camera, and light shafts fan out from it on the far side of the **Arena**. The raised camera never sees above the horizon, so there the window shows as the highlight on every **Bubble**. Both stay, without motion, under `prefers-reduced-motion`. Manta rays and two schools of fish swim between the column rings.
- **Clear Framing**: Scenery within reach of the third-person camera is no higher than the floor, kelp grows only outside it, and columns south of the **Arena** are stumps. Tests check the lens, **Pip** and the Reef Radar for all themes and orbit angles.
- **Raised & 3rd-Person Cameras, Q/E Orbit & Editorial HUD (`src/render/modern/cameraPlanner.ts`, `src/app/reefRadar.ts`)**: Defaults to a raised `40°` view of the whole **Arena** (`diorama`, `32°` FOV; see [ADR 0011](../decisions/0011-readable-modern-look.md)). The low-angle `18°` 3rd-person follow-cam (`third_person`: `57°` FOV, `6.2`-tile follow distance, `1.0`-tile look-ahead, boss-framing pull, FOV punch, `0.28 s` shortest-path `Q`/`E` 90° orbit, plus automatic `KeyboardController` directional remapping) stays available. `V` cycles `Raised (40°) → Overhead (85°, 32° FOV) → 3rd-Person (18°)`; includes 1.5 s `ready` fly-in and subtle trauma shake (disabled under `prefers-reduced-motion`). Full-bleed frameless HTML HUD, wireframe Canvas 2D Astrolabe Reef Radar on a dark disc (`setting-radar` toggle, static map geometry cached per level/phase), and 4 viewport caustic edge-flare strips.
- **Opening Shot (`cameraPlanner.ts`)**: behind the Modern Title Screen the camera drifts low over the near edge of the live **Arena** while the simulation stands still, and **Pip** faces the player and hops now and then. The host asks for it with `RenderFrame.openingShot`. Starting a **Run** swoops down to the chosen camera in `1.4 s`, within the `ready` phase. Under `prefers-reduced-motion` the shot is still and the change is a cut.
- **Shot of the Level (`src/app/levelShot.ts`, `cameraPlanner.ts`)**: before the last **Tick** of `level_clear`, the host shows the best hit of the **Level** again, from close up and in slow motion, for about `3 s`. It simulates the moment again from a keyframe and the recorded **Intents**, so the **Run**, its **Replay** and an **Agent Run** stay the same. The host asks for it with `RenderFrame.actionShot`. `Space`, `Enter`, `Escape` or the on-screen button skips it. Modern at `1×` only, and never under `prefers-reduced-motion`. See [ADR 0013](../decisions/0013-shot-of-the-level.md).
- **Dive to the next Level (`divePlanner.ts`, `diveCurtain.ts`, `cameraPlanner.ts`)**: in the last `0.45 s` before the next **Level** a wall of bubbles rushes up and fills the picture. The **Level** changes behind it, so the long first picture of the new one doesn't show. The water between the bubbles takes on the colours of the new biome, the lower edge runs up and away, and the camera sinks to its place in `1.2 s`, within the `ready` phase. The rules and their times stay the same. The host counts down with `RenderFrame.nextLevelInSec`, and only once no shot of the **Level** can come first. The wall is drawn at no more than `800` lines, laid over the finished picture, and skipped in play. Never under `prefers-reduced-motion` or in fast-forward, and not when a **Level** starts from the menu, from a loaded **Replay** or again. After a skipped shot the picture is full of bubbles at once, because skipping should be quick.
- **Kinetic Combat Juice (planned by `src/render/modern/vfxPlanner3d.ts`, shown by the views in `src/render/modern/stage/`)**: Expanding shockwave rings, scorch decals, frost-sweep waves, sliding-**Bubble** cavitation wakes, a comic impact star with toy stars and shards on every crush (`impactArt.ts`, `burstPlanner.ts`), underwater blasts: a white-gold flash, hot gas that covers the blasted tiles for exactly as long as they kill, then silver vapour and rising air (`blastPuffs.ts`), scaled 3D combo/fusion/**PEARL**/boss floating callouts, and occlusion fading on outer boundary walls (`materials/cameraRay.ts`).
- **Push Preview (`pushPath.ts`, `aimRibbon.ts`)**: a thread of light on the floor shows where the **Bubble** in front of **Pip** goes if **Pip** pushes it now. It follows **Currents** through every bend, and a ring marks where the **Bubble** meets the first obstacle. A **Bounce Bubble** gets a gold thread, with dashes next to it for the way after the first rebound, also where that leads back through **Pip**. When a **Jewel** would fuse, the thread turns green and all three **Jewels** get a ring. The thread of a lit **Dynamite** ends where its fuse does. It leaves out moving **Bubbles** and **Enemies**. Tests push every **Bubble** of every **Level** for real and compare. Without motion under `prefers-reduced-motion`, and not in a shot. Modern only.
- **Playful Reactions**: presentation only, off under `prefers-reduced-motion` and in fast-forward.
  - A big moment sends a wave of light and motion over the **Arena** and into the reef (`reefPulse.ts`). **Dynamite**, two or more **Enemies** in one push, **Jewel** fusions, a finished **PEARL**, the freeze **Drifter** and the **Abyssal Kraken** also bend the picture at the edge of the wave, by at most `2.4%` of its height (`waterBend.ts`).
  - A crushed **Enemy** is flattened, then tumbles off the board (`knockouts.ts`). An active **Enemy** with a sliding **Bubble** heading for it panics.
  - **Pip** hops, grins and, for the best hits, spins. **Bubbles** wobble when they stop and nudge their neighbours.
  - The water over the **Arena** is a small wave simulation (`rippleField.ts`, `8` cells per tile, on the CPU, the same with WebGPU and WebGL2). **Pip**, active **Enemies**, sliding **Bubbles** and **Drifters** leave wakes, hits make rings, and the walls send them back. It only changes the light on the floor.
  - **Jewels**, **Dynamite**, **Bounce Bubbles**, **Drifters**, active **Volt Jellies**, blasts and the **Kraken** cast coloured light on the stone around them (`arenaGlow.ts`, `4` cells per tile, on the CPU, the same with WebGPU and WebGL2). It replaces most point lights: only blasts, lit fuses and the **Kraken** have one, next to a constant one over the **Arena**. The lit stone stays dark enough for `3:1` contrast with clear **Bubbles**. A clear **Bubble** takes on some of that colour on the side that faces the light and stays as bright as it was. **Bounce Bubbles** neither take on colour nor colour a clear **Bubble**, because their own colour says how many bounces are left. A spent one is white and counts as clear. This light has no motion of its own, so it stays under `prefers-reduced-motion`.
  - **Pip** and the four **Enemies** bring a little light of their own (`characterFill` in `palette3d.ts`): an edge in the colour of the body, eyes that stay white, and as much red, green and blue as the sunlight of the biome lacks. So they keep their colours in every biome, and **Pip** is orange in turquoise water too. Fins, glowing parts and the **Kraken** have their own light, and a custom `.glb` model keeps the look it came with. **Dynamite** and **Bounce Bubbles** keep their colours in the same way.
  - **Dynamite** is a lacquered sea mine (`toyModels.ts`), one mesh and one material. Its fuse tells how much time is left: the spark eats the cord in the first third, then fire runs down the seams of the hull and reaches the bottom with the blast.
  - The **Abyssal Kraken** (`bossDrama.ts`) and its slam tentacles have a lit outline against the dark stone. Its lava veins burn brighter and beat faster in each phase. The crystal shield shoots up after a hit, trembles for its last `16` **Ticks** and bursts into splinters. Each hit throws off the armour plate that it cost. After the last hit the **Kraken** reels for `0.6 s` and sinks into the magma, gone after `1.7 s`, before the pause after a won **Level** ends. The simulation knows nothing of this. Under `prefers-reduced-motion` the veins and the shield hold still, no plates or splinters fly, and a beaten **Kraken** is gone at once.
  - The floor is wet stone that mirrors what stands on it. The reflections come from a small picture of the **Arena** seen from above (`arenaMirror.ts`, `8` cells per tile), where the stone looks along the mirrored view ray. Ripples bend them. They stay under `prefers-reduced-motion`, and soft enough for `3:1` contrast between clear **Bubbles** and the floor.
  - **Callouts** (`src/render/callouts.ts`) cheer for moments that don't score. The host watches every **Tick**, and Modern puts a label over them. **Close call!**: a **Bubble** or **Ink Trap** passes within `1.15` tiles of **Pip**, and **Pip** was in its way at most `18` **Ticks** before. **Pip** jumps and gasps, at most once a second. **Friendly fire!**: a rebounding **Ink Trap** catches an **Enemy**, or **Own goal!** if it is the **Ink Squid** that fired it. Stars circle over the victim. In Retro, **Pip** hops and stars fly, without a label.
  - The four pearls in the corners show the bonus multiplier (`shrineLamps.ts`). They sleep at `×1`, and each step up to `×5` wakes one: it flares up with a burst of stars, stays gold and sends up sparks. After a big jump they wake one after the other. When **Pip** dies they fade together. Under `prefers-reduced-motion` they only change colour, size and brightness.
  - A cleared **Level** ends in a party: waves on the beat, bobbing **Bubbles** and stars from the lamps.
  - **Pip** and **Enemies** swing round to a new heading in about `0.12 s`.
- **`ModelRegistry` Seam & Shared Posable Cast (`src/render/cast/`, `src/render/modern/castPosePlanner.ts`, `#121`)**: `load(manifestUrl?)`, `createInstance(modelId)`, `dispose()`.
  - Right-handed Y-up tile units (`1` unit = `1` tile), floor `y = 0`, forward `+Z`, pivot `(0, 0, 0)`, bounding envelope `≤ 0.9 × 1.1 × 0.9` (`≤ 2.8 × 2.8 × 2.8` for **Abyssal Kraken**).
  - **Pip**, **Drift Urchin** (instanced 76 spines), **Pinch Crab** (clearcoat carapace), **Ink Squid** (per-instance spit glow & backlit fins), **Volt Jelly** (translucent bell + inner nucleus + discharge), **Ink Trap**, and the colossal gilded-obsidian **Abyssal Kraken** (`2.74` units tall with HDR volcanic magma fissures, shattering `armor_plate_1..3` cathedral pauldrons, 8 lofted tentacles, faceted crystal shield, erupting slam tentacles, and glowing Voronoi magma caldera in `showcase-03`) are built directly from the shared posable models in `src/render/cast/` (`ADR 0010`). `castPosePlanner.ts` drives natural blinks, side glances, puffed-cheek push lunges, swim banking, celebratory barrel rolls, and backlit `MeshSSSNodeMaterial` fins on **Pip**.
  - Named sub-groups (`body`, `limbs`, `telegraph`, plus `armor_plates`, `eyes`, `tentacles`) driven procedurally, plus optional glTF `AnimationClip`s (`idle`, `move`, `telegraph`, `trapped`, `hit`).
  - Optional plain uncompressed `.glb` override manifest (`/assets/models/manifest.json`, Zod-validated, zero Draco/KTX2 WASM): `≤ 15,000` tris/actor, `≤ 40,000` tris **Abyssal Kraken**, `≤ 2,400` tris/pearl **Bubble** or **Dynamite**, `≤ 500` tris/**Jewel**/tile, `≤ 1024²` textures, `≤ 2 MB`/`.glb`. Invalid/over-budget overrides warn and fall back per-`ModelId`.
- **`23`-ID `ModelId` Manifest**:
  - Pooled actor `Group`s (`8`): `pip`, `drift_urchin`, `pinch_crab`, `ink_squid`, `volt_jelly`, `abyssal_kraken`, `kraken_tentacle`, `ink_trap`
  - Instanced **Bubble** templates (`7`): `bubble_clear`, `bubble_bounce_1/2/3`, `dynamite_std`, `dynamite_super`, `jewel`
  - Pooled **Drifter** `Group`s (`3`): `drifter_pearl` (dynamic `CanvasTexture` decal), `drifter_freeze`, `drifter_invis`
  - Instanced environment (`5`): `tile_floor`, `tile_wall_outer`, `tile_wall_inner`, `current_ribbon`, `ammo_spawner`
- **4 Shared TSL Materials**: `BubblePearlMaterial` (solid milky core with two slow veils of opal colour under the shell that shift with the view, sunlight that gathers on the far side, coloured rim and window highlight, with a clear coat on `high`; a **Bounce Bubble** has one slim ring of light per remaining bounce; each bounce sends one flying, and they come back when it rests), `ReefCausticsMaterial` (dual/single-layer animated world caustics), `CurrentFlowMaterial` (soft scrolling UV chevrons, dimmer than any threat), `BiolumEmissiveMaterial` (selective HDR Bloom for fuses, **Volt Jelly**, **Jewels**, **Abyssal Kraken** cracks/telegraphs).
- **Quality Matrix**:
  - **`high`** (Apple M5 default): `dpr ≤ 2`, `2048²` soft shadows, GTAO + HDR ACES Bloom, dual-layer caustics, clear-coated pearl **Bubbles**, up to `8` dynamic point lights, which cost time only while they are lit (`arenaLighting.ts`). On displays denser than `1×` the scene is drawn at `75%` of the canvas resolution, never below one pixel per CSS pixel, and upscaled with FSR1.
  - **`balanced`** (battery / WebGL2 fallback): `dpr ≤ 1.5`, `1024²` shadows, HDR Bloom only, single-layer caustics, pearl **Bubbles** without the clear coat, up to `4` dynamic point lights.
- **Contrast**: every **Bubble** kind, **Dynamite** included, is at least `3:1` brighter than the floor in every biome and camera. A **Bubble** right in front of **Pip** still fades.
- **No Depth of Field in Play**: blur hides threats, so neither preset uses it while somebody plays. Only the shot of the **Level** has it, on `high`. Temporal upscaling (TAAU) is out for the same reason: it tears moving **Pip**, **Enemies** and transparent **Bubbles**.
- **Frame Budget**: `high` stays at or below an **`8 ms` median** frame on an Apple M5 (`classic-01`, `1280 × 800` at `2×`). With the full sculpted shared cast (`#121`), it measured **`6.0 ms` median** (`4.26 ms` GPU) in third person and **`7.3 ms` median** (`5.64 ms` GPU) in the raised `40°` default view in December 2026. Later that month, skipping unlit point lights took about `0.8 ms` of GPU time off the raised view and `1.1 ms` off third person (`classic-04`). Live GTAO stays: a [test of baked light](../research/modern-rescue/README.md) found nothing to replace it. `scripts/bench/modernFrame.html`, served by `pnpm run dev`, replays a recorded **Run** with each effect switched off in turn and reports median and 95th percentile. It needs a real GPU and is not part of CI. Method and cost table: [Modern frame budget](../research/modern-frame-budget/README.md).

---

## 4. Dual Procedural Web Audio (`src/audio/`)

- **`AudioSink` Seam**: `sync(state: RunState, status: AudioStatus, events: readonly SimEvent[])`, `setSettings(settings: AudioSettings)`, `unlock()`, `dispose()`, backed by `WebAudioSink` and headless `NullAudioSink`.
- **`AudioStatus`** is what the host knows and the `RunState` does not:

```typescript
export interface AudioStatus {
  readonly paused: boolean;
  readonly simSpeedMultiplier: number;
  readonly agentWaiting?: boolean;
  readonly listener?: {
    readonly x: number;
    readonly y: number;
    readonly cameraYawRad: number;
    readonly thirdPerson: boolean;
  };
  readonly callouts?: readonly {
    readonly kind: "close_call" | "friendly_fire";
    readonly x: number;
    readonly y: number;
    readonly ownGoal?: boolean;
  }[];
  readonly diveInSec?: number;
  readonly inShot?: boolean;
}
```

- **Behind the Seam**: the sink works out the rest (`AudioSyncState`): phase, music track, boss phase, **Bonus Multiplier**, low time, and whether a Freeze is on. `RunState` does not say why an **Enemy** is trapped, so the sink follows the **Sim Events** for that, also while nothing can be heard. `inShot` marks the **Sim Events** of a **Shot of the Level**: they are heard again, but tell the sink nothing new about the **Run**.
- **Internal `SoundBank` Seam**: Swaps `RetroSoundBank` (mono-centered chiptune/FM) ↔ `ModernSoundBank` (lush underwater pads, `StereoPannerNode.pan ∈ [-0.65, +0.65]` mapped to `x ∈ [0..15]`, procedural `ConvolverNode` reverb) with `~300 ms` music crossfade and zero external audio files.
- **Mix Protections**: Master `DynamicsCompressorNode`, `≤ 12` concurrent SFX voices, `30–50 ms` per-event cooldown, visibility/pause auto-suspend, **Agent Run** `waiting` ducking (`-6 dB` + `1,200 Hz` low-pass sweep over `300 ms`), and SFX suppression at `> 2×` replay fast-forward.
- **5 In-Key Loopable Motifs + Stingers** (`25 ms` poll / `100 ms` lookahead scheduler):
  1. `act1` (**Act 1** + `showcase-01`): **C Major**, `116 BPM`
  2. `act2` (**Act 2**): **D Dorian**, `122 BPM`
  3. `act3` (**Act 3** + `showcase-02`): **A Minor**, `112 BPM`
  4. `act4` (**Act 4**): **E Minor / Phrygian**, `128 BPM`
  5. `kraken` (`showcase-03`): **G Minor**, `126 → 134 → 142 BPM` across `bossPhase: 1 | 2 | 3`
  - **Reactive & Stingers**: `lowTime` (`< 15 s`) adds `+10%` tempo + pulse tick; `freezeActive` shifts to crystalline high-pass/celesta; non-looping stingers for `ready` (`1.2 s`), `level_clear` (`1.6 s`), `run_won` (`3.0 s`), `game_over` (`2.0 s`).
  - **Multiplier Layers (`src/audio/multiplierLayers.ts`)**: the music of both sound banks gets a layer per step: a shaker from `×2`, an octave bass from `×3`, an echo of the melody from `×4` and the melody an octave up at `×5`. All notes come from the motif that plays. A run of notes greets a new multiplier and climbs further the higher it is; another one comes down when **Pip** dies and loses it.
  - **Callout Sounds**: a close call swishes past with a gasp, friendly fire gets a sad "wah-waah", lower for an own goal.
  - **Dive Whoosh**: water rushes up when the wall of bubbles rises before the next **Level**, is loudest when it fills the picture, and streams away with it. The host passes `diveInSec` while the wall rises, and `diveSound.ts` plays the sound once, timed to peak with the picture. After a skipped shot it starts at its peak. A restart or a change to Retro cuts it off. Only where there is a dive: never in Retro, under `prefers-reduced-motion` or in fast-forward.
  - **Bank Shots**: each rebound before a hit raises the crush sound by one step, like another **Enemy** in a combo does. Modern shows `+200 BANK!`, `DOUBLE BANK!` or `TRIPLE BANK!` over the hit, Retro its big starburst with more stars, and **Pip** spins.
  - **SFX Escalation**: `bubbleBounced` steps up C-major pentatonic (`C5→D5→E5→G5`); `enemyCrushed` steps up pentatonic chord swells across multi-kills; `ammoRespawned` (`80 ms` low-priority bloop) never steals combat voices.
