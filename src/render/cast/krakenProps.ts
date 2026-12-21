import {
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  Mesh,
  SphereGeometry,
  Vector3,
} from "three";
import {
  NEUTRAL_CAST_POSE,
  createPhongCastMaterial,
  disposeCastObject,
  smoothstep,
  type CastMaterialFactory,
  type CastModel,
} from "./castModel.js";
import {
  createSoftBody,
  createTentacle,
  placeBody,
  spanLimb,
} from "./castParts.js";

const SHIELD_RADIUS = 1.36;
const CRYSTAL_DEEP = new Color("#1c6ad0");
const CRYSTAL = new Color("#4cc4f4");
const CRYSTAL_BRIGHT = new Color("#eaffff").multiplyScalar(1.3);

/** Build the crystal barrier: a faceted dome with bright seams and a ring of shards. */
export function createKrakenShieldModel(
  material: CastMaterialFactory = createPhongCastMaterial,
): CastModel {
  const root = new Group();
  root.name = "cast_kraken_shield";
  const body = new Group();
  root.add(body);

  // Corners are not shared, so each facet has one normal and one colour.
  const source = new IcosahedronGeometry(SHIELD_RADIUS, 1);
  const position = source.getAttribute("position");
  // Uneven corners make it a grown crystal instead of a regular ball. Equal
  // corners get equal offsets, so the facets stay joined.
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const at = (Math.sin(x * 7.1 + y * 11.3 + z * 5.7) + 1) / 2;
    const slide = 0.2 * Math.sin(x * 5 - z * 8 + y * 3);
    const point = new Vector3(x + slide, y - slide * 0.6, z + slide * 0.5)
      .normalize()
      .multiplyScalar(SHIELD_RADIUS * (0.94 + 0.06 * at));
    position.setXYZ(i, point.x, point.y * 0.9, point.z);
  }
  const dome = new BufferGeometry();
  dome.setAttribute("position", position.clone());
  const colors = new Float32BufferAttribute(
    new Float32Array(position.count * 3),
    3,
  );
  dome.setAttribute("color", colors);
  dome.computeVertexNormals();
  source.dispose();
  body.add(
    new Mesh(
      dome,
      material({
        role: "shell",
        color: "#4cc4f4",
        gloss: 1,
        vertexColors: true,
      }),
    ),
  );

  const corner = (i: number): Vector3 =>
    new Vector3().fromBufferAttribute(position, i);
  const seam = material({ role: "glint", color: "#d8fbff", gloss: 1 });
  const bar = new CylinderGeometry(0.014, 0.014, 1, 6);
  const facets = Array.from({ length: position.count / 3 }, (_, i) => {
    const corners = [corner(i * 3), corner(i * 3 + 1), corner(i * 3 + 2)];
    corners.forEach((from, j) => {
      const to = corners[(j + 1) % 3];
      // Neighbours run the shared edge the other way round: draw it once.
      if (
        to !== undefined &&
        (from.x - to.x || from.y - to.y || from.z - to.z) > 0
      ) {
        const mesh = new Mesh(bar, seam);
        spanLimb(mesh, from, to);
        body.add(mesh);
      }
    });
    return corners
      .reduce((sum, point) => sum.add(point), new Vector3())
      .normalize();
  });

  const shard = new ConeGeometry(1, 1, 5);
  const shardMaterial = material({ role: "spine", color: "#8ae6ff", gloss: 1 });
  const shards = Array.from({ length: 11 }, (_, i) => {
    const angle = (i / 11) * Math.PI * 2;
    const mesh = new Mesh(shard, shardMaterial);
    mesh.position.set(Math.cos(angle) * 1.05, -0.5, Math.sin(angle) * 0.98);
    mesh.rotation.set(Math.sin(angle) * 0.4, 0, -Math.cos(angle) * 0.4);
    body.add(mesh);
    return { mesh, height: 0.55 + 0.25 * ((i * 7) % 3), offset: i * 0.57 };
  });

  const shade = new Color();
  const model: CastModel = {
    root,
    pose(partial) {
      const pose = { ...NEUTRAL_CAST_POSE, ...partial };
      const cycle = pose.phase * Math.PI * 2;
      facets.forEach(({ x, y, z }, i) => {
        // A band of light climbs the dome while single facets twinkle.
        const band = 0.5 + 0.5 * Math.sin(y * 3 + x * 1.6 - cycle);
        const twinkle = 0.5 + 0.5 * Math.sin(i * 2.4 + z * 3 + cycle);
        shade
          .copy(CRYSTAL_DEEP)
          .lerp(CRYSTAL, 0.25 + 0.6 * twinkle)
          .lerp(CRYSTAL_BRIGHT, 0.85 * smoothstep(0.72, 1, band));
        for (let j = 0; j < 3; j += 1) {
          colors.setXYZ(i * 3 + j, shade.r, shade.g, shade.b);
        }
      });
      colors.needsUpdate = true;
      for (const { mesh, height, offset } of shards) {
        const grow = height * (1 + 0.1 * Math.sin(cycle + offset));
        mesh.scale.set(0.17, grow, 0.17);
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

const HOLE_Y = -0.4;

/**
 * Build one erupting arm: a glowing crack in the seabed with an arm inside.
 * `raise` pushes the arm out, `mouth` bends it down into the slam, `glow` heats
 * the crack and `puff` throws the broken stones outwards.
 */
export function createKrakenTentacleModel(
  material: CastMaterialFactory = createPhongCastMaterial,
): CastModel {
  const root = new Group();
  root.name = "cast_kraken_tentacle";
  const body = new Group();
  root.add(body);

  const hole = createSoftBody(48, 16);
  hole.reshape((x, y, z, out) =>
    out.set(x * 0.82, HOLE_Y + y * 0.05, z * 0.82),
  );
  body.add(
    new Mesh(
      hole.geometry,
      material({
        role: "glow",
        color: "#ffffff",
        gloss: 0,
        vertexColors: true,
      }),
    ),
  );

  const rock = new DodecahedronGeometry(1);
  const rocks = ["#4a4468", "#6a5a78"].map((color) =>
    material({ role: "shell", color, gloss: 0.35 }),
  );
  const rubble = Array.from({ length: 11 }, (_, i) => {
    const mesh = new Mesh(rock, rocks[i % 2]);
    body.add(mesh);
    return {
      mesh,
      angle: (i / 11) * Math.PI * 2,
      size: 0.15 + 0.04 * ((i * 5) % 3),
      jump: 0.5 + 0.5 * Math.sin(i * 4.1),
    };
  });

  const limb = createTentacle(
    {
      rootRadius: 0.44,
      tipRadius: 0.15,
      rootColor: "#5a3068",
      tipColor: "#d8487e",
      segments: 24,
      sides: 12,
      gloss: 0.85,
    },
    material,
  );
  const suckerMaterial = material({
    role: "skin",
    color: "#ffc0c4",
    gloss: 0.5,
  });
  const sucker = new SphereGeometry(1, 10, 8);
  const suckers = Array.from({ length: 7 }, (_, i) => {
    const mesh = new Mesh(sucker, suckerMaterial);
    body.add(mesh);
    return { mesh, t: 0.24 + i * 0.105 };
  });
  body.add(limb.mesh);

  const core = new Color("#ffe88a");
  const lava = new Color("#ff6a18");
  const dark = new Color("#2a0a18");
  const at = new Vector3();
  const model: CastModel = {
    root,
    pose(partial) {
      const pose = { ...NEUTRAL_CAST_POSE, ...partial };
      const cycle = pose.phase * Math.PI * 2;
      hole.paint((x, _y, z, out) => {
        const reach = Math.hypot(x, z);
        const flicker = 0.12 * Math.sin(Math.atan2(z, x) * 5 + cycle);
        out
          .copy(dark)
          .lerp(lava, pose.glow * smoothstep(1.05, 0.7, reach + flicker))
          .lerp(core, pose.glow * smoothstep(0.75, 0.3, reach + flicker));
      });
      for (const { mesh, angle, size, jump } of rubble) {
        const burst = pose.puff;
        const reach = 0.86 + burst * (0.1 + 0.18 * jump);
        mesh.position.set(
          Math.cos(angle) * reach,
          HOLE_Y +
            0.05 +
            Math.sin(burst * Math.PI) * (0.25 + 0.65 * jump) +
            0.03 * pose.glow * Math.sin(cycle + angle * 3),
          Math.sin(angle) * reach,
        );
        mesh.rotation.set(angle + burst * 3, angle * 2, burst * 2);
        mesh.scale.setScalar(size * (1 - 0.35 * burst));
      }

      const height = 0.25 + pose.raise * 1.4;
      const bend = pose.mouth;
      const curve = (t: number, out: Vector3): void => {
        const sway = Math.sin(cycle - t * 3.5) * 0.16 * t * pose.amplitude;
        // Upright it curls at the tip; bent it arches over and hits the floor.
        const hook = smoothstep(0.55, 1, t);
        const arch = Math.sin(t * Math.PI * (0.5 + 0.42 * bend));
        out.set(
          -0.35 * bend +
            sway +
            hook * 0.42 * (1 - bend) * pose.raise +
            t ** 1.3 * 1.25 * bend,
          HOLE_Y - 0.1 + arch * height - hook * 0.22 * (1 - bend) * pose.raise,
          t * (0.12 + 0.3 * bend),
        );
      };
      limb.bend(curve);
      for (const { mesh, t } of suckers) {
        curve(t, at);
        const width = 0.44 - 0.29 * t;
        mesh.position.set(at.x - width * 0.35, at.y, at.z + width * 0.82);
        mesh.scale.set(width * 0.42, width * 0.42, width * 0.3);
        mesh.visible = pose.raise > 0.3;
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
