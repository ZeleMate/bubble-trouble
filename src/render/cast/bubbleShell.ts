import { BackSide, Group, Mesh, SphereGeometry } from "three";
import {
  createPhongCastMaterial,
  type CastMaterialFactory,
} from "./castModel.js";

/** Radius that nearly fills a tile when the creature inside is drawn at `TRAPPED_CAST_SCALE`. */
export const BUBBLE_SHELL_RADIUS = 1.33;
export const TRAPPED_CAST_SCALE = 0.72;

/** Milky bubble seen from inside, so a trapped creature shows in front of its far wall. */
export function createBubbleShell(
  material: CastMaterialFactory = createPhongCastMaterial,
): Group {
  const root = new Group();
  root.name = "cast_bubble_shell";
  const wallMaterial = material({
    role: "bubble",
    color: "#c9c8f4",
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
