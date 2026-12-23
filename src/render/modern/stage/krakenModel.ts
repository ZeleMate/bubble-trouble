import {
  DoubleSide,
  Matrix4,
  type Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
  type Euler,
  type Material,
  type Object3D,
} from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import {
  createKrakenShieldModel,
  type CastMaterialFactory,
  type CastModel,
} from "../../cast/index.js";
import {
  ModelAnimationController,
  type CanonicalAnimClipState,
} from "../animationMixer.js";
import {
  planKrakenFall,
  planLoosePlate,
  type KrakenFallPose,
} from "../bossDrama.js";
import { planKrakenCastPose } from "../castPosePlanner.js";
import type { ModelInstance } from "../modelRegistry.js";
import { MODERN_ENTITY_COLORS } from "../palette3d.js";
import type { SharedTslMaterials } from "../tslMaterials.js";
import type { PlannedBoss3d } from "../vfxPlanner3d.js";
import {
  OwnMaterials,
  Relief,
  findMesh,
  meshesOf,
  type MeshStandardMaterialLike,
} from "./modelMaterials.js";
import { REHEARSAL_SIZE, neverCull } from "./rehearsal.js";
import type { Stage, StageFrame } from "./stage.js";

/** Times the size that the crystal shield is modelled in. */
const SHIELD_SIZE = 1.06;
/** Where the armour plates sit: left, right and back. */
const PLATE_SIDES = [
  [0, 1],
  [0, -1],
  [-1, 0],
] as const;

interface ArmorPlateRig {
  readonly object: Object3D;
  /** 0 is `armor_plate_1`. A custom model may leave some out. */
  readonly index: number;
  readonly home: Vector3;
  readonly homeRotation: Euler;
  readonly homeScale: Vector3;
  /** Level, and away from the middle of the head. */
  readonly outward: Vector3;
}

const scratch = new Matrix4();

/** Find the armour plates of the Kraken, and remember how they sit. */
export function rigArmorPlates(root: Object3D): ArmorPlateRig[] {
  return PLATE_SIDES.flatMap(([x, z], index) => {
    const object = root.getObjectByName(`armor_plate_${String(index + 1)}`);
    if (object === undefined) {
      return [];
    }
    const outward = new Vector3(object.position.x, 0, object.position.z);
    if (outward.length() < 0.05) {
      // The plate of a custom model may have its pivot in the middle of the head.
      outward.set(x, 0, z);
    }
    return [
      {
        object,
        index,
        home: object.position.clone(),
        homeRotation: object.rotation.clone(),
        homeScale: object.scale.clone(),
        outward: outward.normalize(),
      },
    ];
  });
}

/** A plate that has broken off no longer shakes, leans and sinks with the Kraken. */
function freeFromFall(
  plate: Object3D,
  root: Object3D,
  fall: KrakenFallPose,
): void {
  const { parent } = plate;
  if (parent === null) return;
  parent.updateWorldMatrix(true, false);
  const freed = scratch.copy(parent.matrixWorld).invert();
  const { x, y } = root.position;
  root.position.x = x - fall.x;
  root.position.y = y - fall.y;
  root.rotation.z = 0;
  parent.updateWorldMatrix(true, false);
  plate.updateMatrix();
  freed
    .multiply(parent.matrixWorld)
    .multiply(plate.matrix)
    .decompose(plate.position, plate.quaternion, plate.scale);
  root.position.x = x;
  root.position.y = y;
  root.rotation.z = fall.tilt;
}

/** Give the dark parts of the Kraken an outline that stands clear of the dark stone. */
export function wearKrakenHide(
  root: Object3D,
  materials: SharedTslMaterials,
): void {
  const hides = new Map<Material, MeshStandardNodeMaterial>();
  for (const part of meshesOf(root)) {
    const plain = part.material;
    if (
      part.userData.krakenMantle !== true &&
      plain instanceof MeshStandardMaterial &&
      plain.userData.krakenHide === true
    ) {
      const hide = hides.get(plain) ?? materials.createKrakenHide(plain);
      hides.set(plain, hide);
      part.material = hide;
    }
  }
  for (const plain of hides.keys()) plain.dispose();
}

const createShieldMaterial: CastMaterialFactory = (surface) => {
  if (surface.role === "glint") {
    return new MeshBasicMaterial({
      color: surface.color,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
  }
  const isSpine = surface.role === "spine";
  return new MeshStandardMaterial({
    color: surface.vertexColors === true ? "#ffffff" : surface.color,
    vertexColors: surface.vertexColors === true,
    roughness: 0.12,
    metalness: 0.1,
    emissive: MODERN_ENTITY_COLORS.krakenShield,
    emissiveIntensity: isSpine ? 0.95 : 0.45,
    transparent: true,
    opacity: isSpine ? 0.65 : 0.26,
    depthWrite: false,
    side: DoubleSide,
  });
};

/** The surfaces of the Kraken that change with its health and with the quality. */
class KrakenSkin {
  private readonly own = new OwnMaterials();
  private readonly rock: readonly MeshStandardMaterialLike[];
  private readonly cracks: readonly MeshStandardMaterial[];
  private readonly reliefs: readonly Relief[];

  constructor(root: Object3D, { materials, textures }: Stage) {
    const rock = new Set<MeshStandardMaterialLike>();
    const bronze = new Set<MeshStandardMaterial>();
    const cracks = new Set<MeshStandardMaterial>();
    wearKrakenHide(root, materials);
    for (const part of meshesOf(root)) {
      if (part.userData.krakenMantle === true) {
        this.own.wear(part, this.own.copyOf(materials.krakenVolcanicMantle));
        continue;
      }
      const worn = part.material;
      const isPlain = worn instanceof MeshStandardMaterial;
      if (
        part.userData.volcanicMap === true &&
        (isPlain || worn instanceof MeshStandardNodeMaterial)
      ) {
        rock.add(worn);
      }
      if (!isPlain) continue;
      if (part.userData.bronzeMap === true) bronze.add(worn);
      if (part.name.startsWith("armor_plate_crack_")) cracks.add(worn);
    }
    this.own.disposeReplaced();
    this.rock = [...rock];
    this.cracks = [...cracks];
    this.reliefs = [
      new Relief(this.rock, textures.volcanicBasalt),
      new Relief([...bronze], textures.bronze),
    ];
  }

  show({ hurtFlash, phase }: PlannedBoss3d, isHigh: boolean): void {
    for (const relief of this.reliefs) relief.show(isHigh);
    for (const rock of this.rock) {
      rock.emissiveIntensity = hurtFlash ? 1.95 : 0.12 + (phase - 1) * 0.18;
    }
    for (const crack of this.cracks) {
      crack.emissiveIntensity = hurtFlash ? 2.6 : 0.9 + (phase - 1) * 0.65;
    }
  }

  dispose(): void {
    this.own.dispose();
  }
}

/** The Kraken itself, with its armour plates and its crystal shield. */
export class KrakenModel {
  private readonly stage: Stage;
  private readonly instance: ModelInstance;
  private readonly skin: KrakenSkin;
  private readonly plates: readonly ArmorPlateRig[];
  private readonly shield: CastModel;
  private readonly crownGem: Mesh | null;
  private readonly clips: ModelAnimationController | null;

  constructor(stage: Stage) {
    this.stage = stage;
    this.instance = stage.models.createInstance("abyssal_kraken");
    const { root, clips } = this.instance;
    this.skin = new KrakenSkin(root, stage);
    this.plates = rigArmorPlates(root);
    this.crownGem = findMesh(root, "kraken_crown_gem");
    this.shield = createKrakenShieldModel(createShieldMaterial);
    this.shield.root.position.y = 1.2;
    this.shield.root.visible = false;
    neverCull(this.shield.root);
    root.add(this.shield.root);
    this.clips =
      clips.length > 0 ? new ModelAnimationController(root, clips) : null;
    stage.scene.add(root);
  }

  hide(): void {
    this.instance.root.visible = false;
  }

  /** `rehearse` draws the shield too small to see, so that its shader is ready. */
  show(boss: PlannedBoss3d, frame: StageFrame, rehearse: boolean): void {
    const { plan, isHigh, dtSec } = frame;
    const { root, subGroups, castModel } = this.instance;
    const slams = plan.tentacles.length > 0;
    const fall = planKrakenFall(boss.fallSec ?? 0);
    root.visible = true;
    root.position.set(boss.x + fall.x, boss.y + fall.y, boss.z);
    root.rotation.y = Math.sin(boss.animPhase * 1.4) * 0.08;
    root.rotation.z = fall.tilt;
    this.stage.materials.setKrakenHeat(boss.heat);
    this.skin.show(boss, isHigh);
    if (castModel !== undefined) {
      castModel.pose(planKrakenCastPose(boss, slams, plan.suppressMotion));
    } else {
      this.poseCustom(boss, plan.elapsedSec, plan.suppressMotion);
    }
    this.holdPlates(boss, fall);
    this.clips?.update(clipOf(boss, slams), dtSec, plan.suppressMotion);
    if (subGroups.telegraph !== null) {
      subGroups.telegraph.visible = boss.hurtFlash || slams;
    }
    this.raiseShield(boss, frame, rehearse);
  }

  dispose(): void {
    this.shield.root.removeFromParent();
    this.shield.dispose();
    this.clips?.dispose();
    this.skin.dispose();
    this.instance.dispose();
  }

  /** The parts that a custom `.glb` names like ours. */
  private poseCustom(
    { animPhase }: PlannedBoss3d,
    elapsedSec: number,
    suppressMotion: boolean,
  ): void {
    const { tentacles } = this.instance.subGroups;
    if (this.crownGem !== null && !suppressMotion) {
      this.crownGem.rotation.y = elapsedSec * 2.1;
    }
    if (tentacles !== null) {
      tentacles.rotation.y = Math.sin(animPhase * 2.1) * 0.14;
    }
  }

  /** One plate for every hit that the Kraken can still take. The last one lost flies off. */
  private holdPlates(
    { hp, loosePlate }: PlannedBoss3d,
    fall: KrakenFallPose,
  ): void {
    for (const plate of this.plates) {
      const { object, index } = plate;
      const loose =
        loosePlate?.index === index ? planLoosePlate(loosePlate.ageSec) : null;
      object.visible = index < hp || loose !== null;
      object.position
        .copy(plate.home)
        .addScaledVector(plate.outward, loose?.out ?? 0);
      object.position.y += loose?.up ?? 0;
      object.rotation.copy(plate.homeRotation);
      object.rotation.z += loose?.turn ?? 0;
      object.scale.copy(plate.homeScale).multiplyScalar(loose?.scale ?? 1);
      if (loose !== null) freeFromFall(object, this.instance.root, fall);
    }
  }

  private raiseShield(
    { shielded, shieldScale }: PlannedBoss3d,
    { plan: { elapsedSec, suppressMotion } }: StageFrame,
    rehearse: boolean,
  ): void {
    const { shield } = this;
    shield.root.visible = shielded || rehearse;
    shield.root.scale.setScalar(shielded ? SHIELD_SIZE : REHEARSAL_SIZE);
    if (shielded) {
      shield.pose({
        heading: 0,
        phase: suppressMotion ? 0 : (elapsedSec * 0.45) % 1,
        scale: shieldScale,
      });
    }
  }
}

function clipOf(
  { hurtFlash }: PlannedBoss3d,
  slams: boolean,
): CanonicalAnimClipState {
  if (hurtFlash) return "hit";
  return slams ? "telegraph" : "idle";
}
