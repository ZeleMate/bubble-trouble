import {
  AnimationClip,
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  PerspectiveCamera,
  Scene,
} from "three";
import { describe, expect, it } from "vitest";
import type { ModelId } from "../../src/render/modern/modelManifest.js";
import type { ModelInstance } from "../../src/render/modern/modelRegistry.js";
import {
  getModernThemePalette,
  resolveQualityPreset,
} from "../../src/render/modern/palette3d.js";
import { createProceduralPbrTextureSet } from "../../src/render/modern/proceduralTextures.js";
import { EnemyModel } from "../../src/render/modern/stage/enemyModel.js";
import { Kraken } from "../../src/render/modern/stage/kraken.js";
import { PipView } from "../../src/render/modern/stage/pipView.js";
import type { Stage, StageFrame } from "../../src/render/modern/stage/stage.js";
import { createSharedTslMaterials } from "../../src/render/modern/tslMaterials.js";
import type {
  ModernScenePlan,
  PlannedBoss3d,
  PlannedEnemy3d,
  PlannedPip3d,
} from "../../src/render/modern/vfxPlanner3d.js";

/** A `.glb` with parts of these names, which swims up when it plays its "move" clip. */
function createCustomModel(
  modelId: ModelId,
  partNames: readonly string[],
): ModelInstance {
  const root = new Group();
  const limbs = new Group();
  for (const name of partNames) {
    const part = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
    part.name = name;
    root.add(part);
  }
  root.add(limbs);
  return {
    modelId,
    root,
    isOverride: true,
    clips: [
      new AnimationClip("move", 1, [
        new NumberKeyframeTrack(".position[y]", [0, 1], [0, 1]),
      ]),
    ],
    subGroups: {
      body: null,
      limbs,
      telegraph: null,
      armorPlates: null,
      eyes: null,
      tentacles: null,
    },
    dispose: () => {
      root.removeFromParent();
    },
  };
}

const palette = getModernThemePalette("act1_shallows");
const preset = resolveQualityPreset("high");

function createStage(model: ModelInstance): Stage {
  const textures = createProceduralPbrTextureSet();
  return {
    scene: new Scene(),
    camera: new PerspectiveCamera(),
    textures,
    materials: createSharedTslMaterials(palette, preset, textures),
    models: {
      load: () => Promise.resolve({ overriddenCount: 1, warnings: [] }),
      createInstance: () => model,
      dispose: () => undefined,
    },
  };
}

function frameOf(plan: Partial<ModernScenePlan>): StageFrame {
  return {
    palette,
    preset,
    isHigh: true,
    plan: {
      elapsedSec: 1.3,
      suppressMotion: false,
      ...plan,
    } as ModernScenePlan,
    shrineLamps: [],
    events: [],
    dtSec: 0.016,
    jumped: false,
    inShot: false,
  };
}

const ENEMY: PlannedEnemy3d = {
  entityId: 1,
  archetype: "crab",
  modelId: "pinch_crab",
  lifecycle: "active",
  x: 1,
  y: 0,
  z: 2,
  yaw: 0,
  scale: 1,
  animPhase: 0.4,
  telegraphKind: null,
  telegraphIntensity: 0,
  trappedWarning: false,
  dread: 0,
};

describe("custom models of Enemies", () => {
  function show(
    parts: readonly string[],
    enemy: Partial<PlannedEnemy3d>,
    suppressMotion = false,
  ): ModelInstance {
    const instance = createCustomModel("pinch_crab", parts);
    const model = new EnemyModel(createStage(instance), instance);
    model.show({ ...ENEMY, ...enemy }, 0.5, frameOf({ suppressMotion }));
    model.dispose();
    return instance;
  }

  it("pinches both claws of a crab, and more so before it pushes", () => {
    const claws = ["crab_claw_left", "crab_claw_right"];
    const pinchOf = ({ root }: ModelInstance) =>
      claws.map((name) => root.getObjectByName(name)?.rotation.x ?? 0);
    const [left = 0, right = 0] = pinchOf(show(claws, {}));
    expect(left).not.toBe(0);
    expect(right).toBe(left);
    const [push = 0] = pinchOf(show(claws, { telegraphKind: "push" }));
    expect(Math.abs(push)).toBeGreaterThan(Math.abs(left));
  });

  it("pulses the bell of a jelly, but not with motion off", () => {
    const parts = ["jelly_bell", "jelly_nucleus"];
    const bellOf = ({ root }: ModelInstance) =>
      root.getObjectByName("jelly_bell")?.scale.x;
    expect(bellOf(show(parts, { archetype: "jelly" }))).not.toBe(1);
    expect(bellOf(show(parts, { archetype: "jelly" }, true))).toBe(1);
  });

  it("turns the spines of an urchin faster while it warns", () => {
    const spinOf = (telegraphKind: PlannedEnemy3d["telegraphKind"]) =>
      show(["urchin_spines"], { archetype: "urchin", telegraphKind }).subGroups
        .limbs?.rotation.y ?? 0;
    expect(spinOf("push")).toBeGreaterThan(spinOf(null));
  });

  it("puts a trapped Enemy in a Bubble", () => {
    const { root } = show([], { lifecycle: "trapped", trappedWarning: true });
    expect(root.getObjectByName("enemy_trapped_bubble")?.visible).toBe(true);
    const free = show([], {});
    expect(free.root.getObjectByName("enemy_trapped_bubble")?.visible).toBe(
      false,
    );
  });
});

const PIP: PlannedPip3d = {
  x: 1,
  y: 0,
  z: 2,
  yaw: 0.5,
  animState: "idle",
  animPhase: 0.4,
  scale: 1,
  alpha: 1,
  statusColor: null,
  isInvisible: false,
  celebrating: false,
  cheer: 0,
  gasp: 0,
};

describe("a custom model of Pip", () => {
  function show(pip: Partial<PlannedPip3d>, suppressMotion = false) {
    const instance = createCustomModel("pip", [
      "pip_tail",
      "pip_fin_left",
      "pip_fin_right",
      "pip_dorsal_fin",
    ]);
    const view = new PipView(createStage(instance));
    view.sync(frameOf({ pip: { ...PIP, ...pip }, suppressMotion }));
    view.dispose();
    return instance;
  }

  it("waves its fins, which rest with motion off", () => {
    const { root } = show({ animState: "move" });
    const left = root.getObjectByName("pip_fin_left")?.rotation.z ?? 0;
    expect(left).not.toBe(0);
    expect(root.getObjectByName("pip_fin_right")?.rotation.z).toBe(-left);
    const still = show({ animState: "move" }, true).root;
    expect(still.getObjectByName("pip_fin_left")?.rotation.z).toBe(0);
  });

  it("leans into a push and spins after a win", () => {
    const push = show({ animState: "push" });
    expect(push.root.rotation.x).toBeCloseTo(0.14);
    expect(push.root.scale.x).toBeCloseTo(1.1);
    expect(push.subGroups.limbs?.rotation.z).toBeCloseTo(0.18);
    const still = show({ animState: "push" }, true);
    expect(still.root.rotation.x).toBe(0);
    expect(still.root.scale.x).toBe(1);
    expect(show({ celebrating: true }).root.rotation.z).toBeGreaterThan(1);
  });

  it("fades and glows with Pip", () => {
    const tail = show({ alpha: 0.3, isInvisible: true }).root.getObjectByName(
      "pip_tail",
    ) as Mesh;
    const material = tail.material as MeshStandardMaterial;
    expect(material.opacity).toBeCloseTo(0.3);
    expect(material.emissiveIntensity).toBeGreaterThanOrEqual(0.35);
  });
});

describe("a custom model of the Kraken", () => {
  const BOSS = {
    x: 0,
    y: 0,
    z: 0,
    hp: 3,
    phase: 1,
    heat: 1,
    animPhase: 0.4,
    hurtFlash: false,
    shielded: false,
    shieldScale: 1,
  } as unknown as PlannedBoss3d;

  it("sways its tentacles, whatever its clips do with them, and spins its gem", () => {
    const custom = createCustomModel("abyssal_kraken", ["kraken_crown_gem"]);
    const tentacles = new Group();
    tentacles.name = "tentacles";
    custom.root.add(tentacles);
    const kraken = new Kraken(
      createStage({
        ...custom,
        subGroups: { ...custom.subGroups, tentacles },
        clips: [
          new AnimationClip("idle", 1, [
            new NumberKeyframeTrack("tentacles.rotation[y]", [0, 1], [2, 2]),
          ]),
        ],
      }),
    );
    kraken.sync(frameOf({ boss: BOSS, tentacles: [] }));
    expect(tentacles.rotation.y).toBeCloseTo(Math.sin(0.84) * 0.14);
    expect(
      custom.root.getObjectByName("kraken_crown_gem")?.rotation.y,
    ).toBeCloseTo(1.3 * 2.1);
    kraken.dispose();
  });
});
