import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  SphereGeometry,
  TorusGeometry,
  type Material,
  type Object3D,
} from "three";
import {
  NEUTRAL_CAST_POSE,
  createPhongCastMaterial,
  disposeCastObject,
  type CastMaterialFactory,
  type CastModel,
} from "./castModel.js";
import { createTentacle, placeBody } from "./castParts.js";

const FACETS = 8;

/** Flat-shaded brilliant cut: a wide table, a crown and a pointed pavilion. */
function createGemGeometry(): BufferGeometry {
  const rings = [
    { radius: 0.6, y: 0.36 },
    { radius: 1, y: 0.06 },
    { radius: 0.5, y: -0.4 },
  ];
  const tints = ["#1fd88c", "#0fa868", "#7dffc8", "#0a7c50"].map(
    (hex) => new Color(hex),
  );
  const positions: number[] = [];
  const colors: number[] = [];
  const at = (
    ring: { readonly radius: number; readonly y: number },
    i: number,
  ): readonly [number, number, number] => {
    const angle = (i / FACETS) * Math.PI * 2;
    return [
      Math.cos(angle) * ring.radius,
      ring.y,
      Math.sin(angle) * ring.radius,
    ];
  };
  const face = (
    tint: number,
    ...corners: readonly (readonly [number, number, number])[]
  ): void => {
    const color = tints[tint % tints.length] ?? new Color("#1fd88c");
    for (const corner of corners) {
      positions.push(...corner);
      colors.push(color.r, color.g, color.b);
    }
  };
  for (let i = 0; i < FACETS; i += 1) {
    const [table, girdle, waist] = rings;
    if (table === undefined || girdle === undefined || waist === undefined) {
      break;
    }
    const odd = i % 2;
    face(2, [0, table.y, 0], at(table, i + 1), at(table, i));
    face(odd, at(table, i), at(table, i + 1), at(girdle, i));
    face(odd + 2, at(table, i + 1), at(girdle, i + 1), at(girdle, i));
    face(1 - odd, at(girdle, i), at(girdle, i + 1), at(waist, i));
    face(3 - odd, at(girdle, i + 1), at(waist, i + 1), at(waist, i));
    face(odd * 3, at(waist, i), at(waist, i + 1), [0, -0.78, 0]);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  // Corners are not shared, so every facet keeps its own flat shading.
  geometry.computeVertexNormals();
  return geometry;
}

/** A four-pointed sparkle that grows and fades. */
function createSparkle(material: Material): Object3D {
  const sparkle = new Group();
  const ray = new SphereGeometry(1, 10, 8);
  for (const [x, y] of [
    [0.34, 0.055],
    [0.055, 0.34],
    [0.12, 0.12],
  ] as const) {
    const mesh = new Mesh(ray, material);
    mesh.scale.set(x, y, 0.05);
    sparkle.add(mesh);
  }
  return sparkle;
}

/** Wrap pose-driven parts in the shared cast interface. */
function createProp(
  name: string,
  body: Group,
  animate: (cycle: number, glow: number) => void,
): CastModel {
  const root = new Group();
  root.name = name;
  root.add(body);
  const model: CastModel = {
    root,
    pose(partial) {
      const pose = { ...NEUTRAL_CAST_POSE, ...partial };
      animate(pose.phase * Math.PI * 2, pose.glow);
      placeBody(root, body, pose);
    },
    dispose() {
      disposeCastObject(root);
    },
  };
  model.pose({});
  return model;
}

/** Build the Jewel: a turning emerald held in a clear, pearl-tinted bubble. */
export function createJewelModel(
  material: CastMaterialFactory = createPhongCastMaterial,
): CastModel {
  const body = new Group();
  const gem = new Mesh(
    createGemGeometry(),
    material({ role: "shell", color: "#1fd88c", gloss: 1, vertexColors: true }),
  );
  gem.name = "cast_jewel_gem";
  gem.scale.setScalar(1.06);
  gem.position.y = 0.06;
  const sparkle = createSparkle(
    material({ role: "glint", color: "#ffffff", gloss: 1 }),
  );
  body.add(gem, sparkle);
  return createProp("cast_jewel", body, (cycle) => {
    // The tints repeat every second facet, so a quarter turn closes the loop.
    gem.rotation.y = cycle / 4;
    gem.rotation.x = 0.14 * Math.sin(cycle);
    const flash = Math.max(0, Math.sin(cycle));
    sparkle.position.set(-0.42 + 0.5 * flash, 0.5, 0.98);
    sparkle.rotation.x = -0.5;
    sparkle.scale.setScalar(Math.max(0.001, flash * 1.15));
  });
}

export type DynamiteKind = "std" | "super";

/** Build Dynamite: a fat capped stick with a fuse that burns and throws sparks when lit. */
export function createDynamiteModel(
  kind: DynamiteKind,
  material: CastMaterialFactory = createPhongCastMaterial,
): CastModel {
  const body = new Group();
  const stick = new Group();
  // Leaning back a little shows the label instead of the cap to the raised camera.
  stick.rotation.set(-0.2, 0, -0.62);
  stick.position.set(-0.16, -0.2, 0);
  body.add(stick);

  const isSuper = kind === "super";
  const paper = material({
    role: "shell",
    color: isSuper ? "#ff2e9a" : "#f0281c",
    gloss: 0.8,
  });
  // Brass caps with a dark rolled rim keep the stick apart from red floors.
  const metal = material({ role: "shell", color: "#e0aa3c", gloss: 1 });
  const rimMetal = material({ role: "shell", color: "#3a2214", gloss: 0.7 });
  const band = material({
    role: "shell",
    color: isSuper ? "#ffd92e" : "#fff0dc",
    gloss: 0.6,
  });
  const tube = (
    radius: number,
    length: number,
    y: number,
    surface: Material,
  ): void => {
    const mesh = new Mesh(
      new CylinderGeometry(radius, radius, length, 28),
      surface,
    );
    mesh.position.y = y;
    stick.add(mesh);
  };
  tube(0.5, 1.5, 0, paper);
  // Rounded metal caps with a rolled rim catch the light better than flat discs.
  for (const end of [1, -1] as const) {
    const cap = new Mesh(new SphereGeometry(0.51, 28, 14), metal);
    cap.position.y = 0.74 * end;
    cap.scale.y = 0.42;
    const rim = new Mesh(new TorusGeometry(0.5, 0.08, 10, 32), rimMetal);
    rim.position.y = 0.66 * end;
    rim.rotation.x = Math.PI / 2;
    stick.add(cap, rim);
  }
  if (isSuper) {
    tube(0.515, 0.1, 0.44, band);
    tube(0.515, 0.1, -0.44, band);
    // A raised star on the side that faces the camera.
    const star = new Mesh(
      createStarGeometry(0.42),
      material({ role: "glow", color: "#ffe23a", gloss: 0.5 }),
    );
    star.position.set(0, 0.06, 0.6);
    star.rotation.set(-0.1, 0, 0.62);
    stick.add(star);
  } else {
    tube(0.515, 0.22, 0.26, band);
    tube(0.515, 0.22, -0.26, band);
  }

  const fuse = createTentacle(
    {
      rootRadius: 0.085,
      tipRadius: 0.07,
      rootColor: "#e8d4a0",
      tipColor: "#a87840",
      gloss: 0.1,
    },
    material,
  );
  stick.add(fuse.mesh);
  const fire = new Group();
  stick.add(fire);
  const flameMaterial = material({ role: "glow", color: "#ff8a1e", gloss: 1 });
  const hotMaterial = material({ role: "glow", color: "#fff7b0", gloss: 1 });
  const ball = new SphereGeometry(1, 14, 10);
  const flame = new Mesh(ball, flameMaterial);
  const hot = new Mesh(ball, hotMaterial);
  fire.add(flame, hot);
  const sparks = Array.from({ length: 7 }, (_, i) => {
    const mesh = new Mesh(ball, i % 2 === 0 ? hotMaterial : flameMaterial);
    fire.add(mesh);
    return { mesh, angle: i * 2.4, offset: (i * 0.37) % 1 };
  });

  return createProp(`cast_dynamite_${kind}`, body, (cycle, glow) => {
    const tip = { x: 0, y: 0 };
    fuse.bend((t, out) => {
      out.set(
        Math.sin(t * 2.2) * 0.2 + Math.sin(cycle + t * 3) * 0.04 * t * glow,
        0.9 + t * 0.4,
        0,
      );
      tip.x = out.x;
      tip.y = out.y;
    });
    fire.visible = glow > 0.05;
    fire.position.set(tip.x, tip.y, 0);
    const flicker = 1 + 0.25 * Math.sin(cycle * 2) + 0.12 * Math.sin(cycle * 3);
    flame.scale.setScalar(0.24 * flicker);
    hot.scale.setScalar(0.14 * (2 - flicker));
    hot.position.z = 0.2;
    for (const { mesh, angle, offset } of sparks) {
      // Each spark flies out and shrinks once per loop.
      const age = (cycle / (Math.PI * 2) + offset) % 1;
      const reach = 0.14 + age * 0.42;
      mesh.position.set(
        Math.cos(angle) * reach,
        Math.sin(angle) * reach - age * age * 0.12,
        0.1,
      );
      mesh.scale.setScalar(0.1 * (1 - age * 0.6));
    }
  });
}

/** Flat five-pointed star facing +Z. */
export function createStarGeometry(radius: number): BufferGeometry {
  const positions: number[] = [];
  const corner = (i: number): readonly [number, number, number] => {
    const reach = i % 2 === 0 ? radius : radius * 0.46;
    const angle = Math.PI / 2 + (i * Math.PI) / 5;
    return [Math.cos(angle) * reach, Math.sin(angle) * reach, 0];
  };
  for (let i = 0; i < 10; i += 1) {
    positions.push(0, 0, 0.06, ...corner(i), ...corner(i + 1));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}
