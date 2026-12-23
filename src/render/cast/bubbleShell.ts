import { BackSide, Color, Group, Mesh, SphereGeometry } from "three";
import {
  createPhongCastMaterial,
  type CastMaterialFactory,
} from "./castModel.js";
import { smoothstep } from "../scalar.js";
import { createSoftBody, fibonacciDirections } from "./castParts.js";

/** Radius that nearly fills a tile when the creature inside is drawn at `TRAPPED_CAST_SCALE`. */
export const BUBBLE_SHELL_RADIUS = 1.33;
export const TRAPPED_CAST_SCALE = 0.72;

/** Round pale and lilac patches in the skin of a pearl, each with a size and a sign. */
const PATCHES = fibonacciDirections(46).map(([x, y, z], i) => ({
  // Pushed off the even grid, so no rows show.
  x: x + Math.sin(i * 12.9) * 0.2,
  y: y + Math.sin(i * 78.2) * 0.2,
  z: z + Math.sin(i * 37.7) * 0.2,
  tightness: 14 + ((i * 7) % 5) * 7,
  sign: i % 2 === 0 ? 1 : -1,
}));

/** Cloudiness of a pearl at a place on the unit sphere, from -1 (white) to 1 (lilac). */
export function pearlCloud(x: number, y: number, z: number): number {
  let sum = 0;
  for (const patch of PATCHES) {
    const distance =
      (x - patch.x) ** 2 + (y - patch.y) ** 2 + (z - patch.z) ** 2;
    sum += patch.sign * Math.exp(-patch.tightness * distance);
  }
  return Math.min(1, Math.max(-1, sum * 1.5));
}

/** Milky bubble seen from inside, so a trapped creature shows in front of its far wall. */
export function createBubbleShell(
  material: CastMaterialFactory = createPhongCastMaterial,
  color = "#c9c8f4",
): Group {
  const root = new Group();
  root.name = "cast_bubble_shell";
  const wallMaterial = material({
    role: "bubble",
    color,
    gloss: 0.3,
  });
  wallMaterial.side = BackSide;
  root.add(
    new Mesh(new SphereGeometry(BUBBLE_SHELL_RADIUS, 48, 32), wallMaterial),
  );
  // Two glints on the near wall make it read as glass rather than a plate.
  const glintMaterial = material({
    role: "glint",
    color: "#ffffff",
    gloss: 1,
  });
  for (const [x, y, z, size] of [
    [-0.62, 0.84, 0.72, 0.15],
    [-0.83, 0.56, 0.72, 0.08],
  ] as const) {
    const glint = new Mesh(new SphereGeometry(size, 12, 8), glintMaterial);
    glint.position.set(x, y, z);
    root.add(glint);
  }
  return root;
}

/** Egg-like bubble around an Enemy that is about to hatch. */
export interface HatchingShell {
  readonly root: Group;
  /** `progress` runs from 0, a milky egg, to 1, clear and ready to burst. */
  set(progress: number, pulse: number): void;
}

/** Cloudy cyan bubble: the film in front thins out as the Enemy inside gets ready. */
export function createHatchingShell(
  material: CastMaterialFactory = createPhongCastMaterial,
): HatchingShell {
  const root = createBubbleShell(material, "#58c8f0");
  root.name = "cast_hatching_shell";
  const filmMaterial = material({
    role: "bubble",
    color: "#9ae8ff",
    gloss: 0.9,
    opacity: 0.7,
  });
  filmMaterial.depthWrite = false;
  const film = new Mesh(
    new SphereGeometry(BUBBLE_SHELL_RADIUS * 0.985, 48, 32),
    filmMaterial,
  );
  // Drawn last, so it clouds see-through creatures as well.
  film.renderOrder = 1;
  root.add(film);
  return {
    root,
    set(progress, pulse) {
      filmMaterial.opacity = 0.5 - 0.4 * progress;
      root.scale.setScalar(0.82 + 0.17 * progress + pulse * 0.03);
    },
  };
}

/** Pale pearl bubble, open at the front, for showing off what is inside. */
export function createPearlShell(
  material: CastMaterialFactory = createPhongCastMaterial,
): Group {
  const root = createBubbleShell(material);
  root.name = "cast_pearl_shell";
  const lining = createSoftBody(64, 48);
  lining.reshape((x, y, z, out) =>
    out.set(x, y, z).multiplyScalar(BUBBLE_SHELL_RADIUS * 0.965),
  );
  const white = new Color("#ffffff");
  const lilac = new Color("#c6c6fb");
  const shade = new Color("#8f8ede");
  lining.paint((x, y, z, out) => {
    out
      .copy(white)
      .lerp(lilac, smoothstep(-0.75, 0.75, pearlCloud(x, y, z)))
      .lerp(shade, smoothstep(0.35, 1, x * 0.5 - y * 0.62) * 0.7);
  });
  // Unlit, because a Bubble is the brightest thing on the floor.
  const surface = material({
    role: "glow",
    color: "#ffffff",
    gloss: 0,
    vertexColors: true,
  });
  surface.side = BackSide;
  const rim = material({ role: "glow", color: "#1e1c68", gloss: 0 });
  rim.side = BackSide;
  root.add(
    new Mesh(lining.geometry, surface),
    new Mesh(new SphereGeometry(BUBBLE_SHELL_RADIUS * 1.002, 48, 32), rim),
  );
  return root;
}
