import {
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  type BufferGeometry,
  type MeshStandardMaterialParameters,
} from "three";
import type { ModelId } from "../modelManifest.js";
import { MODERN_ENTITY_COLORS } from "../palette3d.js";
import {
  createFloorSlabGeometry,
  createInnerWallGeometry,
  createKerbGeometry,
} from "../ruinGeometry.js";
import { addBounceRings, buildDynamite } from "../toyModels.js";
import type { SharedCastModelId } from "./sharedCast.js";
import { addGroup, addMesh, type Placement } from "../modelParts.js";

/** Everything in the Arena that is not alive. */
export type PropModelId = Exclude<ModelId, SharedCastModelId>;

/** Height at which a Bubble and what drifts like one has its middle. */
const FLOAT_HEIGHT = 0.44;
const FLOATING: Placement = { at: [0, FLOAT_HEIGHT, 0], shadow: "none" };
const NO_SHADOW: Placement = { shadow: "none" };

export function buildPropModel(id: PropModelId): Group {
  switch (id) {
    case "ink_trap":
      return buildInkTrap();
    case "bubble_clear":
      return buildClearBubble();
    case "bubble_bounce_1":
      return buildBounceBubble(id, MODERN_ENTITY_COLORS.bubbleBounce1, 1);
    case "bubble_bounce_2":
      return buildBounceBubble(id, MODERN_ENTITY_COLORS.bubbleBounce2, 2);
    case "bubble_bounce_3":
      return buildBounceBubble(id, MODERN_ENTITY_COLORS.bubbleBounce3, 3);
    case "dynamite_std":
    case "dynamite_super":
      return buildDynamite(id);
    case "jewel":
      return buildJewel();
    case "drifter_pearl":
      return buildPearlDrifter();
    case "drifter_freeze":
      return buildFreezeDrifter();
    case "drifter_invis":
      return buildInvisDrifter();
    case "tile_floor":
      return buildTileFloor();
    case "tile_wall_outer":
      return buildTileWall(id, createKerbGeometry());
    case "tile_wall_inner":
      return buildTileWall(id, createInnerWallGeometry());
    case "current_ribbon":
      return buildCurrentRibbon();
    case "ammo_spawner":
      return buildAmmoSpawner();
  }
}

/** A model whose `limbs` move on their own around its `body`. */
function createProp(id: PropModelId): {
  readonly root: Group;
  readonly body: Group;
  readonly limbs: Group;
} {
  const root = new Group();
  root.name = id;
  return {
    root,
    body: addGroup("body", root),
    limbs: addGroup("limbs", root),
  };
}

/** A model in one piece. */
function createSolidProp(id: PropModelId): {
  readonly root: Group;
  readonly body: Group;
} {
  const root = new Group();
  root.name = id;
  return { root, body: addGroup("body", root) };
}

function paint(
  color: string,
  look: MeshStandardMaterialParameters = {},
): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color,
    roughness: 0.42,
    metalness: 0.08,
    ...look,
  });
}

function buildInkTrap(): Group {
  const { root, body, limbs } = createProp("ink_trap");
  const orb = paint(MODERN_ENTITY_COLORS.inkTrapCore, {
    roughness: 0.25,
    emissive: MODERN_ENTITY_COLORS.inkTrap,
    emissiveIntensity: 1.1,
  });
  const ring = paint(MODERN_ENTITY_COLORS.inkTrap, {
    emissive: MODERN_ENTITY_COLORS.inkTrap,
    emissiveIntensity: 1.3,
  });
  addMesh(body, new SphereGeometry(0.22, 10, 8), orb, { at: [0, 0.24, 0] });
  addMesh(limbs, new TorusGeometry(0.3, 0.035, 6, 14), ring, {
    at: [0, 0.24, 0],
    turn: [Math.PI / 3, 0.3, 0],
    shadow: "caught",
  });
  return root;
}

function buildClearBubble(): Group {
  const { root, body } = createProp("bubble_clear");
  addShell(
    body,
    new SphereGeometry(0.44, 36, 24),
    MODERN_ENTITY_COLORS.bubbleClear,
  );
  return root;
}

function buildBounceBubble(
  id: PropModelId,
  color: string,
  bounces: 1 | 2 | 3,
): Group {
  const { root, body, limbs } = createProp(id);
  // The rings orbit outside the solid shell, so it is smaller than a clear one.
  addShell(body, new SphereGeometry(0.4, 32, 18), color);
  limbs.position.y = FLOAT_HEIGHT;
  addBounceRings(limbs, bounces);
  return root;
}

function addShell(body: Group, geometry: BufferGeometry, color: string): void {
  const look = paint(color, { roughness: 0.32, metalness: 0 });
  addMesh(body, geometry, look, { ...FLOATING, name: "bubble_shell" });
}

function buildJewel(): Group {
  const { root, body, limbs } = createProp("jewel");
  limbs.position.y = FLOAT_HEIGHT;
  const cut = new LatheGeometry(
    [
      new Vector2(0, 0.08),
      new Vector2(0.25, 0.36),
      new Vector2(0.31, 0.45),
      new Vector2(0.31, 0.49),
      new Vector2(0.24, 0.62),
      new Vector2(0.15, 0.72),
      new Vector2(0, 0.72),
    ],
    8,
  );
  const crystal = paint("#4DF2CC", {
    roughness: 0.12,
    metalness: 0.22,
    emissive: "#1FBF94",
    emissiveIntensity: 0.28,
    flatShading: true,
  });
  addMesh(body, cut, crystal, { name: "jewel_crystal" });

  const aura = paint("#7FFFE8", {
    roughness: 0.12,
    emissive: MODERN_ENTITY_COLORS.jewel,
    emissiveIntensity: 0.35,
    transparent: true,
    opacity: 0.1,
    depthWrite: false,
  });
  addMesh(body, new OctahedronGeometry(0.41, 0), aura, {
    ...FLOATING,
    name: "jewel_aura",
  });

  const core = paint(MODERN_ENTITY_COLORS.jewelCore, {
    emissive: MODERN_ENTITY_COLORS.jewel,
    emissiveIntensity: 1.35,
    flatShading: true,
  });
  addMesh(limbs, new OctahedronGeometry(0.12, 0), core, {
    ...NO_SHADOW,
    name: "jewel_core",
    turn: [0, Math.PI / 4, 0],
  });

  const gold = paint("#E5B454", {
    roughness: 0.24,
    metalness: 0.88,
    emissive: "#8A5E18",
    emissiveIntensity: 0.32,
    flatShading: true,
  });
  const filigree = addMesh(
    limbs,
    new TorusGeometry(0.38, 0.022, 4, 14).rotateX(0.88).rotateZ(0.56),
    gold,
    { ...NO_SHADOW, name: "jewel_filigree" },
  );
  filigree.userData.bronzeMap = true;
  return root;
}

/** A see-through ball around what drifts by. What turns inside belongs to `limbs`. */
function createDrifter(
  id: PropModelId,
  color: string,
  radius: number,
  opacity: number,
): { readonly root: Group; readonly limbs: Group } {
  const { root, body, limbs } = createProp(id);
  limbs.position.y = FLOAT_HEIGHT;
  const glass = paint(color, {
    roughness: 0.08,
    metalness: 0.12,
    emissive: color,
    emissiveIntensity: 0.45,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  addMesh(body, new SphereGeometry(radius, 14, 10), glass, FLOATING);
  return { root, limbs };
}

function buildPearlDrifter(): Group {
  const gold = MODERN_ENTITY_COLORS.pearlGold;
  const { root, limbs } = createDrifter("drifter_pearl", gold, 0.35, 0.34);
  const bezel = addMesh(
    limbs,
    new TorusGeometry(0.24, 0.032, 6, 18),
    paint(gold, {
      roughness: 0.22,
      metalness: 0.84,
      emissive: "#C89828",
      emissiveIntensity: 0.45,
    }),
    { ...NO_SHADOW, name: "pearl_bezel" },
  );
  bezel.userData.bronzeMap = true;
  addMesh(
    limbs,
    new TorusGeometry(0.36, 0.016, 4, 16).rotateX(0.65).rotateZ(0.45),
    paint("#FFF0A8", {
      roughness: 0.2,
      emissive: gold,
      emissiveIntensity: 0.65,
    }),
    { ...NO_SHADOW, name: "pearl_halo" },
  );
  // The view puts the letter of this pearl here.
  addMesh(
    limbs,
    new PlaneGeometry(0.38, 0.38),
    paint("#FFFFFF", {
      roughness: 0.25,
      emissive: gold,
      emissiveIntensity: 0.45,
      transparent: true,
      side: DoubleSide,
    }),
    { ...NO_SHADOW, name: "pearl_decal" },
  );
  return root;
}

function buildFreezeDrifter(): Group {
  const cyan = MODERN_ENTITY_COLORS.freezeCyan;
  const { root, limbs } = createDrifter("drifter_freeze", cyan, 0.34, 0.34);
  const ice = paint("#DDFBFF", {
    roughness: 0.14,
    metalness: 0.15,
    emissive: cyan,
    emissiveIntensity: 1.35,
    flatShading: true,
  });
  const core = addMesh(limbs, new OctahedronGeometry(0.16, 0), ice, {
    ...NO_SHADOW,
    name: "freeze_core",
  });
  core.scale.set(0.9, 1.65, 0.9);
  for (let i = 0; i < 3; i += 1) {
    addMesh(limbs, new CylinderGeometry(0.028, 0.028, 0.38, 5), ice, {
      ...NO_SHADOW,
      name: `freeze_needle_${String(i + 1)}`,
      turn: [Math.PI / 2, 0, (i * Math.PI) / 3],
    });
  }
  addMesh(limbs, new TorusGeometry(0.23, 0.022, 4, 12), ice, {
    ...NO_SHADOW,
    turn: [0.42, 0, 0.3],
  });
  return root;
}

function buildInvisDrifter(): Group {
  const violet = MODERN_ENTITY_COLORS.invisViolet;
  const { root, limbs } = createDrifter("drifter_invis", violet, 0.33, 0.28);
  const core = paint("#F0D9FF", {
    roughness: 0.16,
    emissive: violet,
    emissiveIntensity: 1.55,
    flatShading: true,
  });
  const ring = paint(violet, {
    roughness: 0.22,
    metalness: 0.45,
    emissive: violet,
    emissiveIntensity: 1.1,
  });
  addMesh(limbs, new OctahedronGeometry(0.13, 0), core, {
    ...NO_SHADOW,
    turn: [0, Math.PI / 4, 0],
  });
  addMesh(limbs, new TorusGeometry(0.24, 0.026, 5, 16), ring, {
    ...NO_SHADOW,
    turn: [Math.PI / 3, 0, 0.4],
  });
  addMesh(limbs, new TorusGeometry(0.3, 0.02, 4, 14), ring, {
    ...NO_SHADOW,
    turn: [-Math.PI / 4, 0.5, -0.35],
  });
  return root;
}

function buildTileFloor(): Group {
  const { root, body } = createSolidProp("tile_floor");
  const stone = paint("#132A38", { roughness: 0.28 });
  addMesh(body, createFloorSlabGeometry(), stone, { shadow: "caught" });
  return root;
}

function buildTileWall(id: PropModelId, geometry: BufferGeometry): Group {
  const { root, body } = createSolidProp(id);
  addMesh(body, geometry, paint("#1E5B61", { roughness: 0.82 }), {});
  return root;
}

function buildCurrentRibbon(): Group {
  const { root, body } = createSolidProp("current_ribbon");
  const light = paint("#74F2FF", {
    emissive: "#38F2D6",
    emissiveIntensity: 1.1,
    transparent: true,
    opacity: 0.85,
  });
  // It lies flat on the floor and points along +Z.
  const flat = new PlaneGeometry(0.84, 0.84)
    .rotateX(-Math.PI / 2)
    .translate(0, 0.02, 0);
  addMesh(body, flat, light, { ...NO_SHADOW, name: "current_plane" });
  return root;
}

function buildAmmoSpawner(): Group {
  const { root, body } = createSolidProp("ammo_spawner");
  const light = paint("#38F2D6", {
    emissive: "#38F2D6",
    emissiveIntensity: 1.2,
    roughness: 0.3,
  });
  const ring = new TorusGeometry(0.34, 0.06, 6, 16)
    .rotateX(Math.PI / 2)
    .translate(0, 0.05, 0);
  addMesh(body, ring, light, { shadow: "caught" });
  return root;
}
