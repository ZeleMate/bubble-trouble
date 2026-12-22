import type { BufferGeometry } from "three";
import {
  MeshSketch,
  fractalNoise3,
  mixShade,
  noise3,
  smoothRamp,
} from "./meshSketch.js";

/** Half the footprint of the stone terrace that carries the Arena. */
export const TERRACE_HALF_X = 10.6;
export const TERRACE_HALF_Z = 8.1;
/** Top of the lower step. Corals have settled on it. */
export const TERRACE_STEP_Y = -0.4;

/** Half the side of the modelled seabed. The fog hides its edge. */
const SEABED_HALF_SIZE = 62;

/** Width of one repeat of the sand texture. */
const SAND_TILE = 5.2;

/** How far a point is from the terrace, or 0 on it. */
export function distanceFromTerrace(x: number, z: number): number {
  return Math.hypot(
    Math.max(Math.abs(x) - TERRACE_HALF_X, 0),
    Math.max(Math.abs(z) - TERRACE_HALF_Z, 0),
  );
}

/**
 * Height of the sand at a point. It laps against the terrace, dips to give corals room
 * below the line of sight, and rises to hills on the horizon.
 */
export function seabedHeight(x: number, z: number): number {
  const away = distanceFromTerrace(x, z);
  const shelf = -0.62 - 0.95 * smoothRamp(0, 6.5, away);
  const dunes =
    fractalNoise3(x * 0.13, 0, z * 0.13, 3, 11) *
    1.15 *
    smoothRamp(0.4, 7, away);
  const hills =
    smoothRamp(15, 44, away) *
    (4.2 + 6.5 * Math.max(0, fractalNoise3(x * 0.055, 3, z * 0.055, 3, 19)));
  return shelf + dunes + hills;
}

/** Spread grid lines so they lie close together around the Arena. */
function spread(t: number): number {
  const s = (t - 0.5) * 2;
  return Math.sign(s) * SEABED_HALF_SIZE * (0.34 * Math.abs(s) + 0.66 * s ** 4);
}

/** Dunes of sand on all sides, shaded darker in hollows and at the foot of the terrace. */
export function createSeabedGeometry(cells: number): BufferGeometry {
  const sketch = new MeshSketch();
  sketch.sheet(
    cells,
    cells,
    (u, v) => {
      const x = spread(u);
      const z = spread(1 - v);
      return [x, seabedHeight(x, z), z];
    },
    (u, v) => {
      const x = spread(u);
      const z = spread(1 - v);
      const y = seabedHeight(x, z);
      const around =
        (seabedHeight(x + 1.2, z) +
          seabedHeight(x - 1.2, z) +
          seabedHeight(x, z + 1.2) +
          seabedHeight(x, z - 1.2)) /
        4;
      const crest = 1 + Math.max(-0.3, Math.min(0.18, (y - around) * 1.4));
      const contact =
        0.5 + 0.5 * smoothRamp(-0.4, 1.3, distanceFromTerrace(x, z));
      // Turf and gravel darken the sand in patches.
      const turf = smoothRamp(0.08, 0.5, noise3(x * 0.22, 5, z * 0.22, 23));
      const shade = mixShade([1, 1, 1], [0.6, 0.76, 0.66], turf * 0.75);
      const light = crest * contact;
      return {
        shade: [shade[0] * light, shade[1] * light, shade[2] * light],
      };
    },
  );
  const geometry = sketch.build();
  // The sand has a texture, laid out in world units.
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < position.count; i += 1) {
    uv.setXY(i, position.getX(i) / SAND_TILE, -position.getZ(i) / SAND_TILE);
  }
  return geometry;
}
