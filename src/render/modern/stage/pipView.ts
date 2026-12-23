import { MeshBasicMaterial, MeshStandardMaterial, type Object3D } from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import {
  ModelAnimationController,
  type CanonicalAnimClipState,
} from "../animationMixer.js";
import { planPipCastPose } from "../castPosePlanner.js";
import type { ModelInstance } from "../modelRegistry.js";
import { MODERN_ENTITY_COLORS } from "../palette3d.js";
import type { PlannedPip3d } from "../vfxPlanner3d.js";
import { Headings } from "./headings.js";
import {
  OwnMaterials,
  Relief,
  findFins,
  lightCharacter,
  meshesOf,
  wearFins,
} from "./modelMaterials.js";
import type { Stage, StageFrame, StageView } from "./stage.js";

/** There is only one. */
const PIP = 0;

const CLIPS: Readonly<
  Record<PlannedPip3d["animState"], CanonicalAnimClipState>
> = {
  idle: "idle",
  move: "move",
  push: "telegraph",
  dying: "hit",
};

/** A material of Pip, and how it looks when Pip is neither blinking nor invisible. */
interface Skin {
  readonly material: MeshStandardMaterial | MeshStandardNodeMaterial;
  readonly emissive: string;
  readonly emissiveIntensity: number;
  readonly opacity: number;
}

/** The materials of Pip, which fade while Pip blinks and glow while Pip is invisible. */
class PipSkin {
  private readonly own = new OwnMaterials();
  private readonly skins = new Map<Skin["material"], Skin>();
  /** The window lights in the eyes, and how strong they are. */
  private readonly glints = new Map<MeshBasicMaterial, number>();
  private readonly bronze: Relief;

  constructor(root: Object3D, stage: Stage) {
    wearFins(findFins(root), stage.materials, this.own);
    const bronze = new Set<MeshStandardMaterial>();
    for (const part of meshesOf(root)) {
      const worn = part.material;
      if (worn instanceof MeshStandardMaterial) {
        const copy = this.own.copyOf(worn);
        this.own.wear(part, copy);
        lightCharacter(copy, stage.materials);
        if (part.userData.bronzeMap === true) bronze.add(copy);
        this.addSkin(copy);
      } else if (worn instanceof MeshStandardNodeMaterial) {
        this.addSkin(worn);
      } else if (
        worn instanceof MeshBasicMaterial &&
        worn.userData.characterPart === "glint"
      ) {
        const copy = this.own.copyOf(worn);
        copy.transparent = true;
        this.own.wear(part, copy);
        this.glints.set(copy, worn.opacity);
      }
    }
    this.own.disposeReplaced();
    this.bronze = new Relief([...bronze], stage.textures.bronze, {
      high: 1,
      balanced: 0.32,
    });
  }

  show({ alpha, isInvisible }: PlannedPip3d, isHigh: boolean): void {
    this.bronze.show(isHigh);
    for (const [glint, opacity] of this.glints) glint.opacity = opacity * alpha;
    for (const skin of this.skins.values()) {
      const { material } = skin;
      material.opacity = skin.opacity * alpha;
      material.emissive.set(
        isInvisible ? MODERN_ENTITY_COLORS.invisViolet : skin.emissive,
      );
      material.emissiveIntensity = isInvisible
        ? Math.max(0.35, skin.emissiveIntensity)
        : skin.emissiveIntensity;
    }
  }

  dispose(): void {
    this.own.dispose();
  }

  private addSkin(material: Skin["material"]): void {
    if (this.skins.has(material)) return;
    // Always in the transparent queue: a material that changes queues while Pip blinks gets
    // its shaders built again.
    material.transparent = true;
    this.skins.set(material, {
      material,
      emissive: `#${material.emissive.getHexString()}`,
      emissiveIntensity: material.emissiveIntensity,
      opacity: material.opacity,
    });
  }
}

/** How far a custom `.glb` waves its fins, and how fast. */
function finStroke({ celebrating, animState }: PlannedPip3d) {
  if (celebrating) return { speed: 18, reach: 0.42 };
  return animState === "move"
    ? { speed: 13, reach: 0.32 }
    : { speed: 3.5, reach: 0.1 };
}

/** The fins of a custom `.glb`, as far as it names them like ours. */
class CustomPipFins {
  private readonly tail: Object3D | undefined;
  private readonly left: Object3D | undefined;
  private readonly right: Object3D | undefined;
  private readonly dorsal: Object3D | undefined;

  constructor(root: Object3D) {
    this.tail = root.getObjectByName("pip_tail");
    this.left = root.getObjectByName("pip_fin_left");
    this.right = root.getObjectByName("pip_fin_right");
    this.dorsal = root.getObjectByName("pip_dorsal_fin");
  }

  wave(pip: PlannedPip3d, suppressMotion: boolean): void {
    const { speed, reach } = finStroke(pip);
    const wave = suppressMotion ? 0 : Math.sin(pip.animPhase * speed) * reach;
    if (this.tail !== undefined) this.tail.rotation.y = wave * 1.25;
    if (this.left !== undefined) this.left.rotation.z = wave;
    if (this.right !== undefined) this.right.rotation.z = -wave;
    if (this.dorsal !== undefined) this.dorsal.rotation.z = wave * 0.45;
  }
}

class PipModel {
  private readonly instance: ModelInstance;
  private readonly skin: PipSkin;
  private readonly fins: CustomPipFins | null;
  private readonly clips: ModelAnimationController | null;
  private readonly headings = new Headings();

  constructor(stage: Stage) {
    this.instance = stage.models.createInstance("pip");
    const { root, clips, castModel } = this.instance;
    stage.scene.add(root);
    this.skin = new PipSkin(root, stage);
    this.fins = castModel === undefined ? new CustomPipFins(root) : null;
    this.clips =
      clips.length > 0 ? new ModelAnimationController(root, clips) : null;
  }

  show({ plan, isHigh, dtSec }: StageFrame): void {
    const { pip, elapsedSec, suppressMotion } = plan;
    const { root, subGroups, castModel } = this.instance;
    root.position.set(pip.x, pip.y, pip.z);
    if (castModel !== undefined) {
      root.rotation.set(
        0,
        this.headings.ease(PIP, pip.yaw, dtSec, suppressMotion),
        0,
      );
      root.scale.setScalar(pip.scale);
      castModel.pose(planPipCastPose(pip, elapsedSec, suppressMotion));
    } else {
      this.placeCustom(pip, elapsedSec, suppressMotion);
    }
    this.fins?.wave(pip, suppressMotion);
    this.skin.show(pip, isHigh);
    this.clips?.update(CLIPS[pip.animState], dtSec, suppressMotion);
    if (subGroups.telegraph !== null) {
      subGroups.telegraph.visible = pip.statusColor !== null;
    }
  }

  dispose(): void {
    this.clips?.dispose();
    this.skin.dispose();
    this.instance.dispose();
  }

  /** A custom `.glb` can't be posed, so the whole model leans, spins and stretches. */
  private placeCustom(
    { yaw, scale, celebrating, animState }: PlannedPip3d,
    elapsedSec: number,
    suppressMotion: boolean,
  ): void {
    const { root, subGroups } = this.instance;
    const pushes = animState === "push";
    if (celebrating && !suppressMotion) {
      root.rotation.set(
        Math.sin(elapsedSec * 5) * 0.14,
        yaw,
        elapsedSec * Math.PI * 2.2,
      );
    } else {
      root.rotation.set(pushes && !suppressMotion ? 0.14 : 0, yaw, 0);
    }
    if (pushes && !suppressMotion) {
      root.scale.set(scale * 1.1, scale * 1.04, scale * 0.94);
    } else {
      root.scale.setScalar(scale);
    }
    if (subGroups.limbs !== null) {
      subGroups.limbs.rotation.z = pushes ? 0.18 : 0;
    }
  }
}

export class PipView implements StageView {
  private readonly stage: Stage;
  private model: PipModel | null = null;

  constructor(stage: Stage) {
    this.stage = stage;
  }

  sync(frame: StageFrame): void {
    this.model ??= new PipModel(this.stage);
    this.model.show(frame);
  }

  dispose(): void {
    this.model?.dispose();
  }
}
