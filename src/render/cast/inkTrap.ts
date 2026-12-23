import { Color, Group, Mesh, SphereGeometry } from "three";
import {
  NEUTRAL_CAST_POSE,
  createPhongCastMaterial,
  disposeCastObject,
  type CastMaterialFactory,
  type CastModel,
} from "./castModel.js";
import { smoothstep } from "../scalar.js";
import { createSoftBody, placeBody } from "./castParts.js";

const INK = new Color("#2a1060");
const SWIRL = new Color("#d66bff");
const SHEEN = new Color("#7cf4ff");

/** Build the Ink Trap: a wobbling drop of glossy ink with a bright swirl and loose droplets. */
export function createInkTrapModel(
  material: CastMaterialFactory = createPhongCastMaterial,
): CastModel {
  const root = new Group();
  root.name = "cast_ink_trap";
  const body = new Group();
  root.add(body);
  const drop = createSoftBody(48, 32);
  body.add(
    new Mesh(
      drop.geometry,
      material({
        role: "skin",
        color: "#2a1060",
        gloss: 1,
        vertexColors: true,
      }),
    ),
  );
  const beadGeometry = new SphereGeometry(0.17, 14, 10);
  const beadMaterial = material({ role: "skin", color: "#a848f0", gloss: 1 });
  const beads = [0, 1, 2, 3].map((i) => {
    const mesh = new Mesh(beadGeometry, beadMaterial);
    body.add(mesh);
    return { mesh, angle: (i * Math.PI) / 2, size: 1 - (i % 2) * 0.35 };
  });

  const model: CastModel = {
    root,
    pose(partial) {
      const pose = { ...NEUTRAL_CAST_POSE, ...partial };
      const cycle = pose.phase * Math.PI * 2;
      const { amplitude } = pose;
      drop.reshape((x, y, z, out) => {
        const wobble =
          1 +
          amplitude *
            (0.1 * Math.sin(cycle + x * 3 + y * 2) +
              0.07 * Math.sin(cycle * 2 + z * 4 - y * 3));
        out.set(x, y, z).multiplyScalar(0.72 * wobble);
      });
      drop.paint((x, y, z, out) => {
        // Spiral arms that turn once per loop.
        const turn = Math.atan2(y, x) * 2 + Math.hypot(x, y) * 4.5 - cycle;
        out
          .copy(INK)
          .lerp(SWIRL, smoothstep(0.15, 0.95, Math.sin(turn)) * 0.95)
          .lerp(SHEEN, smoothstep(0.5, 1, y) * (z > 0 ? 0.35 : 0.2));
      });
      for (const { mesh, angle, size } of beads) {
        const at = cycle + angle;
        mesh.position.set(
          Math.cos(at) * 0.98,
          Math.sin(at) * 0.62,
          Math.sin(at + 0.8) * 0.6,
        );
        mesh.scale.setScalar(size);
      }
      placeBody(root, body, pose);
    },
    dispose() {
      disposeCastObject(root);
    },
  };
  model.pose({});
  return model;
}
