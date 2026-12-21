import { BackSide, Color, Group, Mesh, SphereGeometry } from "three";
import {
  createPhongCastMaterial,
  smoothstep,
  type CastMaterialFactory,
} from "./castModel.js";
import { createSoftBody } from "./castParts.js";

/** Radius that nearly fills a tile when the creature inside is drawn at `TRAPPED_CAST_SCALE`. */
export const BUBBLE_SHELL_RADIUS = 1.33;
export const TRAPPED_CAST_SCALE = 0.72;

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

/** Marbled pearl bubble, open at the front, for showing off what is inside. */
export function createPearlShell(
  material: CastMaterialFactory = createPhongCastMaterial,
): Group {
  const root = createBubbleShell(material);
  root.name = "cast_pearl_shell";
  const lining = createSoftBody(64, 48);
  lining.reshape((x, y, z, out) =>
    out.set(x, y, z).multiplyScalar(BUBBLE_SHELL_RADIUS * 0.995),
  );
  const pale = new Color("#f6f0ff");
  const vein = new Color("#8f86d8");
  const blush = new Color("#ffc4e6");
  lining.paint((x, y, z, out) => {
    // Folding one wave into another gives wandering veins, as on the Bubbles.
    const fold = Math.sin(y * 3.1 + Math.sin(z * 2.7 + x * 2) * 1.7);
    const line = 1 - Math.abs(Math.sin(x * 2.6 + fold * 1.5));
    out
      .copy(pale)
      .lerp(blush, 0.35 * (0.5 + 0.5 * fold))
      .lerp(vein, smoothstep(0.55, 1, line) * 0.8);
  });
  const surface = material({
    role: "bubble",
    color: "#f6f0ff",
    gloss: 0.3,
    vertexColors: true,
  });
  surface.side = BackSide;
  root.add(new Mesh(lining.geometry, surface));
  return root;
}
