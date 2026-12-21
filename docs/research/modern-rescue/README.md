# Modern rescue

Pictures and measurements for [issue #118](https://github.com/ZeleMate/bubble-trouble/issues/118), 2026-12-21. The decisions are in [ADR 0011](../../decisions/0011-readable-modern-look.md).

Before on the left, after on the right: `classic-01` raised and in third person, `showcase-01` raised, `showcase-03` in third person.

![Before and after](before-after.jpg)

All six biomes, raised and in third person:

![All biomes](biomes.jpg)

## Contrast

Brightness of each Bubble kind against the floor, as `(Bubble + 0.05) / (floor + 0.05)` in relative luminance. The table shows the median of the worst kind. The target is 3.

| Biome (Levels measured) | Raised | Third person | Overhead |
|---|---|---|---|
| Act 1 (`classic-01`, `showcase-01`) | 5.5 | 3.4 | 7.8 |
| Act 2 (`classic-04`) | 6.4 | 4.3 | 5.5 |
| Act 3 (`classic-07`) | 5.3 | 3.6 | 5.2 |
| Act 4 (`classic-10`) | 5.6 | 4.3 | 5.4 |
| Bioluminescent (`showcase-02`) | 6.9 | 3.5 | 6.5 |
| Volcanic (`showcase-03`) | 6.2 | 4.2 | 5.9 |

- Measured on rendered `1280 × 800` stills. Bubbles and floor tiles that something else mostly hides are left out.
- The lowest single Bubble has 3.08, except one in `showcase-01` that stands between the camera and Pip and fades on purpose.
- The Act 1 overhead number only covers clear Bubbles, because `classic-01` has no others.

## Frame time

High, `classic-01`, `1280 × 800` at `2×` on an Apple M5, 3 rounds of 120 frames.

| | Median | 95th percentile | GPU only, median |
|---|---|---|---|
| Before, third person | 6.6 ms | 7.9 ms | 5.3 ms |
| After, third person | **5.4 ms** | **5.8 ms** | 4.2 ms |
| After, raised | **6.8 ms** | **7.2 ms** | 5.6 ms |

"Before" was measured on a busier Mac, so part of the gain is noise. Run `/scripts/bench/modernFrame.html?variants=high`, with `&camera=diorama` for the raised view.

## Baked light instead of live ambient occlusion

Left to right: live occlusion, no occlusion, and no occlusion with a grid of light probes.

![Live occlusion, none, and light probes](baked-light.jpg)

| | Median | 95th percentile |
|---|---|---|
| Live occlusion | 6.5 ms | 7.3 ms |
| No occlusion | 6.9 ms | 8.3 ms |
| No occlusion, with probes | 7.4 ms | 8.7 ms |
| Live occlusion, with probes | 6.7 ms | 7.1 ms |

These runs were noisy: no occlusion cannot really be slower. In a later run on a quiet Mac, live occlusion cost 0.7 ms (5.4 ms with it, 4.7 ms without).

- **`LightProbeGrid`** (12 × 3 × 9 probes) does not bring back the shading in corners and between the slabs. It only makes the picture a little lighter. The first bake took 9.7 s while shaders compiled, and later ones about 0.4 s.
- **`LightMapper`** was not tried in a full scene. It does not support `InstancedMesh`, and every column, arch, ledge, coral, floor tile and wall is one. Unwrapping separate copies of the columns took only 28 ms, but drawing them separately would undo the instancing.

Live occlusion therefore stays. Its effect is small, but nothing baked replaces it and it fits in the budget.

The pictures and the table above were made while the pearls still counted as transparent, which left them out of the occlusion. On High they are opaque now.

## Not verified

- No GPU other than one Apple M5 was available.
