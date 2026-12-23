import {
  Mesh,
  SphereGeometry,
  type MeshBasicMaterial,
  type MeshStandardMaterial,
  type Object3D,
  type TorusGeometry,
} from "three";
import {
  ModelAnimationController,
  type CanonicalAnimClipState,
} from "../animationMixer.js";
import { planEnemyCastPose } from "../castPosePlanner.js";
import type { ModelInstance } from "../modelRegistry.js";
import { MODERN_ENTITY_COLORS } from "../palette3d.js";
import type { PlannedEnemy3d } from "../vfxPlanner3d.js";
import {
  OwnMaterials,
  Relief,
  findFins,
  findMesh,
  wearFins,
} from "./modelMaterials.js";
import type { PooledModel } from "./modelPool.js";
import type { Stage, StageFrame } from "./stage.js";
import { createStatusRing } from "./statusRing.js";
import { TaggedMaterials } from "./taggedMaterials.js";

function isCaged({ lifecycle }: PlannedEnemy3d): boolean {
  return lifecycle === "trapped" || lifecycle === "incubating";
}

function cageColor({ trappedWarning, lifecycle }: PlannedEnemy3d): string {
  if (trappedWarning) return MODERN_ENTITY_COLORS.telegraphWarn;
  return lifecycle === "incubating"
    ? MODERN_ENTITY_COLORS.incubatingShell
    : MODERN_ENTITY_COLORS.trappedShell;
}

/**
 * The moving parts of a custom `.glb`. Our own cast is posed by its `castModel`, but a
 * custom model only turns the parts that it names like ours.
 */
class CustomEnemyParts {
  private readonly instance: ModelInstance;
  private readonly spines: Mesh | null;
  private readonly claws: readonly (Object3D | undefined)[];
  private readonly bell: Mesh | null;
  private readonly nucleus: Mesh | null;
  private readonly fins: readonly Mesh[];

  constructor(instance: ModelInstance, fins: readonly Mesh[]) {
    const { root } = instance;
    this.instance = instance;
    this.fins = fins;
    this.spines = findMesh(root, "urchin_spines");
    this.claws = ["crab_claw_left", "crab_claw_right"].map((name) =>
      root.getObjectByName(name),
    );
    this.bell = findMesh(root, "jelly_bell");
    this.nucleus = findMesh(root, "jelly_nucleus");
  }

  wear({ materials }: Stage): void {
    if (this.spines !== null) this.spines.material = materials.urchinSpineSss;
    for (const fin of this.fins) fin.material = materials.finGossamerSss;
  }

  pose(enemy: PlannedEnemy3d, suppressMotion: boolean): void {
    const { archetype, animPhase, telegraphKind } = enemy;
    const [left, right] = this.claws;
    if (archetype === "crab" && left !== undefined && right !== undefined) {
      const pinch =
        telegraphKind === "push"
          ? -0.35 - Math.sin(animPhase * 22) * 0.25
          : Math.sin(animPhase * 6) * 0.12;
      left.rotation.x = pinch;
      right.rotation.x = pinch;
    }
    if (archetype === "jelly") {
      const pulse = suppressMotion ? 1 : 1 + Math.sin(animPhase * 5.2) * 0.12;
      this.bell?.scale.set(pulse, 1 / Math.max(0.85, pulse), pulse);
      if (this.nucleus !== null && !suppressMotion) {
        this.nucleus.rotation.y = animPhase * 1.8;
      }
    }
    const { limbs, tentacles } = this.instance.subGroups;
    if (limbs !== null) {
      limbs.rotation.y =
        archetype === "urchin"
          ? animPhase * (telegraphKind !== null ? 2.6 : 1.4)
          : Math.sin(animPhase * 8) * 0.22;
    }
    if (tentacles !== null) {
      tentacles.rotation.y = Math.sin(animPhase * 6) * 0.25;
    }
  }
}

/** The model of one Enemy, with the Bubble around it while it is trapped. */
export class EnemyModel implements PooledModel {
  readonly instance: ModelInstance;
  private readonly stage: Stage;
  private readonly own = new OwnMaterials();
  private readonly tagged: TaggedMaterials;
  private readonly reliefs: readonly Relief[];
  private readonly chromatophores: readonly MeshStandardMaterial[];
  private readonly mantles: readonly MeshStandardMaterial[];
  private readonly cage: Mesh<SphereGeometry>;
  private readonly cageRing: Mesh<TorusGeometry, MeshBasicMaterial>;
  private readonly custom: CustomEnemyParts | null;
  private readonly clips: ModelAnimationController | null;

  constructor(stage: Stage, instance: ModelInstance) {
    this.stage = stage;
    this.instance = instance;
    const { materials, textures } = stage;
    const { root, castModel, clips } = instance;
    this.cageRing = createStatusRing(root, 0.35);
    this.tagged = new TaggedMaterials(root, materials);
    const fins = findFins(root);
    wearFins(fins, materials, this.own);

    this.chromatophores = this.tagged.with("chromatophore");
    for (const skin of this.chromatophores) {
      skin.map = textures.chromatophore.map;
      skin.emissiveMap = textures.chromatophore.emissiveMap;
      skin.needsUpdate = true;
    }
    this.mantles = this.tagged.with("squidMantle");
    this.reliefs = [
      new Relief(this.tagged.with("bronzeMap"), textures.bronze),
      new Relief(this.tagged.with("coralNormalMap"), textures.coralStone),
      new Relief(this.tagged.with("volcanicMap"), textures.volcanicBasalt),
    ];

    this.cage = new Mesh(
      new SphereGeometry(0.42, 20, 12),
      materials.trappedShell,
    );
    this.cage.name = "enemy_trapped_bubble";
    this.cage.position.y = 0.42;
    this.cage.visible = false;
    root.add(this.cage);

    this.custom =
      castModel === undefined ? new CustomEnemyParts(instance, fins) : null;
    this.custom?.wear(stage);
    this.clips =
      clips.length > 0 ? new ModelAnimationController(root, clips) : null;
  }

  show(enemy: PlannedEnemy3d, heading: number, frame: StageFrame): void {
    const { elapsedSec, suppressMotion } = frame.plan;
    const { subGroups, castModel } = this.instance;
    this.place(enemy, heading);
    for (const relief of this.reliefs) relief.show(frame.isHigh);
    this.glow(enemy);
    castModel?.pose(planEnemyCastPose(enemy, elapsedSec, suppressMotion));
    this.custom?.pose(enemy, suppressMotion);
    if (subGroups.telegraph !== null) {
      subGroups.telegraph.visible = enemy.telegraphKind !== null;
    }
    this.lock(enemy, frame);
    this.clips?.update(this.clipOf(enemy), frame.dtSec, suppressMotion);
  }

  dispose(): void {
    this.clips?.dispose();
    this.tagged.dispose();
    this.own.dispose();
    this.cage.geometry.dispose();
    this.cageRing.geometry.dispose();
    this.cageRing.material.dispose();
  }

  private place(enemy: PlannedEnemy3d, heading: number): void {
    const { root } = this.instance;
    const { x, y, z, scale, knockout } = enemy;
    root.position.set(x, y, z);
    if (knockout === undefined) {
      root.rotation.set(0, heading, 0);
      root.scale.setScalar(scale);
    } else {
      const { squash, tumble } = knockout;
      const width = scale * (1 + squash * 0.5);
      root.rotation.set(tumble, 0, tumble * 0.45);
      root.scale.set(width, scale * (1 - squash * 0.78), width);
    }
  }

  /** A Squid lights up before it spits. */
  private glow({ telegraphKind, telegraphIntensity }: PlannedEnemy3d): void {
    const spits = telegraphKind === "spit";
    for (const skin of this.chromatophores) {
      skin.emissiveIntensity = spits ? 1.15 + telegraphIntensity * 1.45 : 0.55;
    }
    for (const mantle of this.mantles) {
      mantle.emissiveIntensity = spits
        ? 0.95 + telegraphIntensity * 1.35
        : 0.18;
    }
  }

  private lock(enemy: PlannedEnemy3d, { plan }: StageFrame): void {
    const { cage, cageRing } = this;
    const { trappedShell, incubatingShell } = this.stage.materials;
    const caged = isCaged(enemy);
    cage.visible = caged;
    cageRing.visible = caged;
    if (!caged) return;
    cage.material =
      enemy.lifecycle === "incubating" ? incubatingShell : trappedShell;
    cage.scale.setScalar(
      enemy.trappedWarning && !plan.suppressMotion
        ? 1 + Math.sin(plan.elapsedSec * 28) * 0.08
        : 1,
    );
    cageRing.material.color.set(cageColor(enemy));
  }

  private clipOf(enemy: PlannedEnemy3d): CanonicalAnimClipState {
    if (isCaged(enemy)) return "trapped";
    return enemy.telegraphKind !== null ? "telegraph" : "move";
  }
}
