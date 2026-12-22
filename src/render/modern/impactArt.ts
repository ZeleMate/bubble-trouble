import {
  BufferGeometry,
  DataTexture,
  Float32BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  SRGBColorSpace,
} from "three";
import { fractalNoise3, smoothRamp } from "./meshSketch.js";

/** Build a flat-shaded mesh from triangles, so that every facet catches the light. */
function facetedGeometry(triangles: readonly number[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(triangles, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** A plump five-pointed toy star, about one unit wide. */
export function createStarGeometry(): BufferGeometry {
  const rim = Array.from({ length: 10 }, (_, i) => {
    const angle = Math.PI / 2 + (i / 10) * Math.PI * 2;
    const radius = i % 2 === 0 ? 0.5 : 0.24;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius] as const;
  });
  const triangles: number[] = [];
  for (const [i, [ax, ay]] of rim.entries()) {
    const [bx, by] = rim[(i + 1) % rim.length] ?? [ax, ay];
    triangles.push(0, 0, 0.17, ax, ay, 0, bx, by, 0);
    triangles.push(0, 0, -0.17, bx, by, 0, ax, ay, 0);
  }
  return facetedGeometry(triangles);
}

/** A curved splinter of a Bubble's shell, about one unit long. */
export function createShardGeometry(): BufferGeometry {
  const tip = [0, 0.5, -0.12] as const;
  const left = [-0.27, -0.32, -0.1] as const;
  const right = [0.3, -0.24, -0.1] as const;
  const belly = [0, -0.02, 0.1] as const;
  const triangles: number[] = [];
  for (const [a, b] of [
    [tip, left],
    [left, right],
    [right, tip],
  ] as const) {
    triangles.push(...belly, ...a, ...b);
  }
  return facetedGeometry(triangles);
}

/** Paint a white square texture whose alpha depends on the place, -1 to 1 on both axes. */
function paintMask(
  size: number,
  name: string,
  paint: (x: number, y: number) => readonly [shade: number, alpha: number],
  /** Colour where the shade is 0. The shade blends from it to white. */
  dark: readonly [number, number, number] = [0, 0, 0],
): DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      const [shade, alpha] = paint(
        ((col + 0.5) / size) * 2 - 1,
        ((row + 0.5) / size) * 2 - 1,
      );
      const light = Math.min(1, Math.max(0, shade));
      const [r, g, b] = dark.map((c) => Math.round(c + (255 - c) * light));
      data.set(
        [
          r ?? 0,
          g ?? 0,
          b ?? 0,
          Math.round(Math.min(1, Math.max(0, alpha)) * 255),
        ],
        (row * size + col) * 4,
      );
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.name = name;
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** A pressure wave: a crisp front with a soft wake inside it. */
export function createShockRingTexture(size = 128): DataTexture {
  return paintMask(size, "shock_ring", (x, y) => {
    const radius = Math.hypot(x, y);
    const front =
      smoothRamp(0.72, 0.9, radius) * (1 - smoothRamp(0.91, 0.97, radius));
    const wake = smoothRamp(0.2, 0.88, radius) ** 2 * 0.4;
    return [1, radius < 0.97 ? Math.max(front, radius < 0.9 ? wake : 0) : 0];
  });
}

/** The spiky star that comics draw where something hits: white, with a hot rim. */
export function createImpactStarTexture(size = 192): DataTexture {
  const spikes = 9;
  const paint = (x: number, y: number): readonly [number, number] => {
    const radius = Math.hypot(x, y);
    const turn = ((Math.atan2(y, x) / (Math.PI * 2) + 1) % 1) * spikes;
    const spike = Math.floor(turn);
    const tip = 1 - Math.abs((turn % 1) * 2 - 1);
    // Long and short spikes take turns, unevenly, so it looks drawn by hand.
    const reach = 0.42 + tip ** 1.35 * (0.34 + ((spike * 5) % 4) * 0.07);
    const edge = 2.5 / size;
    return [
      1 - smoothRamp(reach * 0.5, reach * 0.86, radius),
      1 - smoothRamp(reach - edge, reach + edge, radius),
    ];
  };
  return paintMask(size, "impact_star", paint, [255, 176, 32]);
}

/** Soot with a ragged edge. */
export function createScorchTexture(size = 128): DataTexture {
  return paintMask(size, "blast_scorch", (x, y) => {
    const radius = Math.hypot(x, y);
    const ragged = radius + fractalNoise3(x * 2.6, y * 2.6, 4.2, 4) * 0.34;
    return [
      1,
      (1 - smoothRamp(0.38, 0.86, ragged)) *
        (1 - smoothRamp(0.78, 0.96, radius)),
    ];
  });
}
