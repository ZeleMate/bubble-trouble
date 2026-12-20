# Modern frame budget

Research for [issue #125](https://github.com/ZeleMate/bubble-trouble/issues/125), 2026-12-19. Target: a median frame of `8 ms` or less at High on an Apple M5.

| High, `classic-01` | Median | 95th percentile | GPU only, median |
|---|---|---|---|
| Before | 13.8 ms | 17.0 ms | 11.9 ms |
| After | **6.5 ms** | **7.2 ms** | 5.3 ms |

| Before | After |
|---|---|
| ![Before](before.jpg) | ![After](after.jpg) |

## What each effect costs

Every row is High with one thing switched off. "Saves" is the difference from High in the same run.

| Switched off | Before: median (95th) | Saves | After: median (95th) | Saves |
|---|---|---|---|---|
| Nothing (High) | 13.8 (17.0) | | 6.5 (7.2) | |
| Depth of field | 9.6 (11.4) | 4.2 | removed | |
| Ambient occlusion | 10.5 (12.4) | 3.3 | 5.8 (6.1) | 0.7 |
| Bloom | 13.0 (15.3) | 0.8 | 6.1 (7.1) | 0.4 |
| Shadows | 13.6 (15.1) | 0.2 | 6.3 (6.6) | 0.2 |
| `2×` density (drawn at `1×`) | 4.9 (6.3) | 8.9 | 3.5 (3.9) | 3.0 |
| Upscaling (drawn at full size) | not used | | 8.1 (8.8) | -1.6 |
| Balanced, for comparison | 3.3 (4.8) | | 3.0 (3.3) | |

All times are in milliseconds. Savings overlap, so they do not add up to the total.

## What changed

1. **Depth of field is gone.**
2. **Ambient occlusion draws less.** Its extra pass drew the whole scene with `4×` multisampling and included the glass Bubbles. It now draws opaque surfaces only, without multisampling. GPU time fell from 8.7 to 7.0 ms.
3. **The scene is drawn at `75%` size and upscaled with FSR1** on dense displays. A `1×` display is not upscaled.

## Choosing an upscaler

Both bundled upscalers were compared on the same recorded frame, while Pip, the camera and an Urchin were moving. Left to right: native, FSR1 at `75%`, TAAU at `75%`.

![Native, FSR1 and TAAU](upscalers.jpg)

- **TAAU is rejected.** It tears Pip's tail, frays the Bubbles and leaves trails behind particles.
- **FSR1 is kept.** It uses no earlier frames, so it cannot ghost. Thin floor cracks look slightly sharper than native.

`fsr1()` resizes its input to the full canvas unless it gets a render target, which makes it a plain stretch. `webgpuPipeline.ts` passes one explicitly.

## How it was measured

Run `pnpm run dev` and open `/scripts/bench/modernFrame.html`. The options are listed at the top of `scripts/bench/modernFrame.ts`.

- Each variant replays the same recorded `classic-01` Run through the real renderer: third person, `1280 × 800` at `2×` density. Variants alternate between rounds.
- A frame is timed from the start of `Renderer.render` until the GPU has finished it, and the next one starts right after. This removes the display's refresh limit. GPU time comes from WebGPU timestamps.
- "Before" used 5 rounds of 240 frames. "After" used 3 rounds of 120. Other builds were running on the Mac during "before": round medians for High ranged from 13.2 to 16.0 ms. "After" ranged from 6.4 to 6.6 ms.
- The page has no HUD, and the game can overlap CPU and GPU work, so on-screen times will differ a little.

## Not verified

- **No weaker GPU was available.** Every number comes from one Apple M5 with 10 GPU cores.
- The game was not timed on a visible display. The earlier on-screen baseline in the issue, 14.7 ms median and 17.0 ms at the 95th percentile, is close to the 13.8 ms and 17.0 ms measured here.
- Only `classic-01` was measured.
