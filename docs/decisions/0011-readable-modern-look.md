---
status: accepted
---

# Readable Modern Look: Pearl Bubbles, Raised Default Camera, Live Ambient Occlusion

## Context and problem statement

Modern was dark water with clear glass **Bubbles** seen from a low camera behind **Pip**. The maze was hard to read: glass on a dark floor has little contrast, and near **Bubbles** hide the ones behind them. [`#118`](https://github.com/ZeleMate/bubble-trouble/issues/118), part of epic [`#116`](https://github.com/ZeleMate/bubble-trouble/issues/116), asks for lit water, solid pearl **Bubbles**, a raised default view and, if the picture holds up, baked light in place of live ambient occlusion.

This changes two points of [ADR 0005](0005-modern-webgpu-renderer-and-showcase-extensions.md): the refractive **Bubble** material and the camera angle.

## Considered options

- **Bubbles**: clear glass with thin-film colours, or solid pearls with a coloured rim.
- **Default camera**: third person at `18°`, or raised at `40°`.
- **Soft shadows in corners**: live GTAO, light probes, or lightmaps.

## Decision outcome

- **Solid pearls.** **Bubbles** are the walls of the maze, so they hide what is behind them and are at least `3:1` brighter than the floor. Glass is only left around a trapped or incubating **Enemy**, which has to stay visible. **Dynamite** gets a bright hull for the same reason.
- **Raised camera by default.** It shows the whole **Arena**. In the code it is still called `diorama`. Third person and overhead stay available with `V`.
- **Live GTAO stays.** Its effect is small, but so is its cost, and nothing baked replaces it: probes look almost the same as no occlusion at all, and Three.js lightmaps do not support the instanced meshes that make up nearly all scenery. On `high` the pearls are drawn as opaque surfaces, so that GTAO sees them. Method and pictures: [Modern rescue](../research/modern-rescue/README.md).

### Consequences

- Good: every **Bubble** kind meets the contrast target in all six biomes and all three cameras.
- Good: `high` stays within its `8 ms` budget with live GTAO.
- Bad: the raised camera never sees above the horizon. The surface itself only shows in third person; the raised view has light shafts and window highlights on the **Bubbles** instead.
- Neutral: Snell's window is really straight above the viewer. It is drawn ahead of the low camera, which looks up no more than `26°`.
