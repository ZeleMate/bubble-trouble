import {
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  SphereGeometry,
  Vector3,
} from "three";
import {
  NEUTRAL_CAST_POSE,
  createPhongCastMaterial,
  disposeCastObject,
  type CastMaterialFactory,
  type CastModel,
} from "./castModel.js";
import { smoothstep } from "../scalar.js";
import { createSoftBody, placeBody, spanLimb } from "./castParts.js";

export type DrifterGlyph = "p" | "e" | "a" | "r" | "l" | "freeze" | "invis";

type Point = readonly [number, number];

/** Strokes on a plate about 1 unit tall, drawn as joined rounded bars. */
const STROKES: Readonly<Record<DrifterGlyph, readonly (readonly Point[])[]>> = {
  p: [
    [
      [-0.28, -0.5],
      [-0.28, 0.5],
      [0.12, 0.5],
      [0.32, 0.36],
      [0.32, 0.12],
      [0.12, -0.02],
      [-0.28, -0.02],
    ],
  ],
  e: [
    [
      [0.3, 0.5],
      [-0.28, 0.5],
      [-0.28, -0.5],
      [0.3, -0.5],
    ],
    [
      [-0.28, 0],
      [0.2, 0],
    ],
  ],
  a: [
    [
      [-0.36, -0.5],
      [0, 0.52],
      [0.36, -0.5],
    ],
    [
      [-0.22, -0.16],
      [0.22, -0.16],
    ],
  ],
  r: [
    [
      [-0.28, -0.5],
      [-0.28, 0.5],
      [0.12, 0.5],
      [0.32, 0.36],
      [0.32, 0.14],
      [0.12, 0],
      [-0.28, 0],
    ],
    [
      [0.04, 0],
      [0.34, -0.5],
    ],
  ],
  l: [
    [
      [-0.22, 0.5],
      [-0.22, -0.5],
      [0.34, -0.5],
    ],
  ],
  freeze: [0, 1, 2].flatMap((i) => {
    const angle = (i * Math.PI) / 3 + Math.PI / 2;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const twig = (end: 1 | -1, turn: number): Point[] => [
      [c * 0.34 * end, s * 0.34 * end],
      [
        Math.cos(angle + turn) * 0.56 * end,
        Math.sin(angle + turn) * 0.56 * end,
      ],
    ];
    return [
      [
        [-c * 0.58, -s * 0.58],
        [c * 0.58, s * 0.58],
      ] as Point[],
      twig(1, 0.42),
      twig(1, -0.42),
      twig(-1, 0.42),
      twig(-1, -0.42),
    ];
  }),
  invis: [],
};

const LOOKS = {
  pearl: {
    base: "#ffc83c",
    light: "#fff4c0",
    tint: "#ff8ac0",
    glyph: "#2a1468",
  },
  freeze: {
    base: "#28b8f0",
    light: "#c8f8ff",
    tint: "#5a7cff",
    glyph: "#ffffff",
  },
  invis: {
    base: "#8a4cf0",
    light: "#e0c0ff",
    tint: "#ff7ae0",
    glyph: "#ffffff",
  },
} as const;

/** Build a Drifter: a shimmering pearl with a raised letter, snowflake or ghost. */
export function createDrifterModel(
  glyph: DrifterGlyph,
  material: CastMaterialFactory = createPhongCastMaterial,
): CastModel {
  const look = LOOKS[glyph === "freeze" || glyph === "invis" ? glyph : "pearl"];
  const root = new Group();
  root.name = `cast_drifter_${glyph}`;
  const body = new Group();
  root.add(body);
  const orb = createSoftBody(48, 32);
  orb.reshape((x, y, z, out) => out.set(x, y, z));
  body.add(
    new Mesh(
      orb.geometry,
      material({
        role: "shell",
        color: look.base,
        gloss: 1,
        vertexColors: true,
      }),
    ),
  );

  // The glyph sits on the front and leans back towards the raised camera.
  const tilt = new Group();
  tilt.rotation.x = -0.5;
  const plate = new Group();
  plate.position.z = 0.98;
  tilt.add(plate);
  body.add(tilt);
  const ink = material({ role: "glow", color: look.glyph, gloss: 0.5 });
  const thickness = glyph === "freeze" ? 0.06 : 0.125;
  const bar = new CylinderGeometry(thickness, thickness, 1, 10);
  const joint = new SphereGeometry(thickness, 12, 8);
  const from = new Vector3();
  const to = new Vector3();
  for (const stroke of STROKES[glyph]) {
    stroke.forEach(([x, y], i) => {
      const dot = new Mesh(joint, ink);
      dot.position.set(x, y, 0);
      plate.add(dot);
      const next = stroke[i + 1];
      if (next !== undefined) {
        const mesh = new Mesh(bar, ink);
        spanLimb(mesh, from.set(x, y, 0), to.set(next[0], next[1], 0));
        plate.add(mesh);
      }
    });
  }
  if (glyph === "invis") {
    // A little ghost: a dome over three frills, with two dark eyes.
    const part = (
      x: number,
      y: number,
      rx: number,
      ry: number,
      surface = ink,
      z = 0,
    ): void => {
      const mesh = new Mesh(new SphereGeometry(1, 18, 12), surface);
      mesh.position.set(x, y, z);
      mesh.scale.set(rx, ry, 0.1);
      plate.add(mesh);
    };
    part(0, 0.12, 0.42, 0.46);
    part(0, -0.14, 0.42, 0.3);
    part(-0.29, -0.4, 0.135, 0.17);
    part(0, -0.42, 0.135, 0.17);
    part(0.29, -0.4, 0.135, 0.17);
    const eye = material({ role: "glow", color: "#3a1480", gloss: 0 });
    part(-0.16, 0.14, 0.095, 0.14, eye, 0.1);
    part(0.16, 0.14, 0.095, 0.14, eye, 0.1);
  }

  const base = new Color(look.base);
  const light = new Color(look.light);
  const tint = new Color(look.tint);
  const model: CastModel = {
    root,
    pose(partial) {
      const pose = { ...NEUTRAL_CAST_POSE, ...partial };
      const cycle = pose.phase * Math.PI * 2;
      orb.paint((x, y, z, out) => {
        // A band of sheen slides round the pearl.
        const sheen = Math.sin(x * 2.2 + y * 3.4 + z - cycle);
        out
          .copy(base)
          .lerp(tint, smoothstep(0.1, 1, -sheen) * 0.6)
          .lerp(light, smoothstep(0.25, 1, sheen) * 0.85);
      });
      plate.rotation.z = Math.sin(cycle) * 0.1;
      plate.scale.setScalar(0.98 + 0.07 * Math.sin(cycle));
      placeBody(root, body, pose, { y: Math.sin(cycle) * 0.1 });
    },
    dispose() {
      disposeCastObject(root);
    },
  };
  model.pose({});
  return model;
}
