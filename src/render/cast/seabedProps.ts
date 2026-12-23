import { Color, Group, Mesh, SphereGeometry } from "three";
import {
  NEUTRAL_CAST_POSE,
  createPhongCastMaterial,
  disposeCastObject,
  type CastMaterialFactory,
  type CastModel,
} from "./castModel.js";
import { smoothstep } from "../scalar.js";
import { createSoftBody, createTentacle, placeBody } from "./castParts.js";

/** Half a tile, in model units. */
const HALF_TILE = 1.39;
const WAVES = 3;
const START = -HALF_TILE + 0.6;
const END = HALF_TILE - 0.2;

/** Build a Current: three soft ripples that bow forward and run along +X. */
export function createCurrentModel(
  material: CastMaterialFactory = createPhongCastMaterial,
): CastModel {
  const root = new Group();
  root.name = "cast_current";
  const body = new Group();
  root.add(body);
  const waves = Array.from({ length: WAVES }, (_, i) => ({
    offset: i / WAVES,
    wings: ([1, -1] as const).map((side) => {
      const wing = createTentacle(
        {
          rootRadius: 0.15,
          tipRadius: 0.05,
          rootColor: "#9cecff",
          tipColor: "#2a98e0",
          gloss: 0.9,
        },
        material,
      );
      body.add(wing.mesh);
      return { side, wing };
    }),
  }));
  const model: CastModel = {
    root,
    pose(partial) {
      const pose = { ...NEUTRAL_CAST_POSE, ...partial };
      for (const { offset, wings } of waves) {
        const run = (((pose.phase + offset) % 1) + 1) % 1;
        // Each ripple swells from nothing and sinks again before the tile ends.
        const swell = Math.sin(run * Math.PI) ** 0.7;
        // The wings trail behind, so a ripple starts further from the edge.
        const x = START + run * (END - START);
        for (const { side, wing } of wings) {
          wing.bend((t, out) => {
            out.set(
              x - t ** 1.5 * 0.5 + Math.sin(t * 5 + run * 6) * 0.05,
              0,
              side * t * 0.95 * (0.35 + 0.65 * swell),
            );
          });
          wing.mesh.visible = swell > 0.05;
          // Flatter, not shorter, so a sinking ripple thins out.
          wing.mesh.scale.set(1, Math.max(0.01, swell), 1);
        }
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

/** Build a spawner pad: a ring of stones around a glowing whirl that breathes out bubbles. */
export function createAmmoSpawnerModel(
  material: CastMaterialFactory = createPhongCastMaterial,
): CastModel {
  const root = new Group();
  root.name = "cast_ammo_spawner";
  const body = new Group();
  root.add(body);
  const whirl = createSoftBody(64, 32);
  whirl.reshape((x, y, z, out) => out.set(x * 0.86, y * 0.06, z * 0.86));
  body.add(
    new Mesh(
      whirl.geometry,
      material({
        role: "shell",
        color: "#1a60d0",
        gloss: 0.6,
        vertexColors: true,
      }),
    ),
  );
  const stone = new SphereGeometry(0.25, 12, 9);
  const stoneMaterials = ["#8a6a78", "#a8806c"].map((color) =>
    material({ role: "shell", color, gloss: 0.35 }),
  );
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2;
    const mesh = new Mesh(stone, stoneMaterials[i % 2]);
    mesh.position.set(Math.cos(angle) * 0.98, 0.05, Math.sin(angle) * 0.98);
    mesh.scale.set(1, 0.7 + 0.25 * ((i * 5) % 3) * 0.5, 1.12);
    mesh.rotation.y = -angle;
    body.add(mesh);
  }
  const airMaterial = material({ role: "glint", color: "#e0fcff", gloss: 1 });
  const air = Array.from({ length: 5 }, (_, i) => {
    const mesh = new Mesh(new SphereGeometry(0.11, 10, 8), airMaterial);
    body.add(mesh);
    return { mesh, angle: i * 2.5, offset: i / 5 };
  });
  const deep = new Color("#041036");
  const water = new Color("#1a78e0");
  const foam = new Color("#8cf4ff");
  const model: CastModel = {
    root,
    pose(partial) {
      const pose = { ...NEUTRAL_CAST_POSE, ...partial };
      const cycle = pose.phase * Math.PI * 2;
      whirl.paint((x, _y, z, out) => {
        const reach = Math.hypot(x, z);
        const arm = Math.sin(Math.atan2(z, x) * 3 + reach * 6 - cycle);
        out
          .copy(deep)
          .lerp(water, smoothstep(0.1, 0.9, reach))
          .lerp(foam, smoothstep(0.35, 1, arm) * smoothstep(0.12, 0.5, reach));
      });
      for (const { mesh, angle, offset } of air) {
        const age = (pose.phase + offset) % 1;
        mesh.position.set(
          Math.cos(angle + age * 2) * 0.45 * age,
          0.1 + age * 0.75,
          Math.sin(angle + age * 2) * 0.45 * age,
        );
        mesh.scale.setScalar(Math.max(0.01, Math.sin(age * Math.PI) * 1.2));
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
