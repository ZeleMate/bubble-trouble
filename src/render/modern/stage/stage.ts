import type { PerspectiveCamera, Scene } from "three";
import type { SimEvent } from "../../../sim/index.js";
import type { CameraPose } from "../cameraPlanner.js";
import type { PlannedBrazier3d } from "../environmentPlanner.js";
import type { ModelRegistry } from "../modelRegistry.js";
import type { ModernThemePalette, QualityPresetConfig } from "../palette3d.js";
import type { ProceduralPbrTextureSet } from "../proceduralTextures.js";
import type { SharedTslMaterials } from "../tslMaterials.js";
import type { ModernScenePlan } from "../vfxPlanner3d.js";
import type { Rehearsal } from "./rehearsal.js";

/** What everything on the stage is built from. It lives from one mount to the next. */
export interface Stage {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly materials: SharedTslMaterials;
  readonly textures: ProceduralPbrTextureSet;
  readonly models: ModelRegistry;
}

/** The biome and the quality, which only change now and then. */
export interface StageLook {
  readonly palette: ModernThemePalette;
  readonly preset: QualityPresetConfig;
  readonly isHigh: boolean;
}

export interface StageFrame extends StageLook {
  readonly plan: ModernScenePlan;
  readonly shrineLamps: readonly PlannedBrazier3d[];
  readonly events: readonly SimEvent[];
  readonly dtSec: number;
  /** A new Level or a jump back in time: what moved before never happened here. */
  readonly jumped: boolean;
  /** The camera films a shot of the Level, in which nobody aims. */
  readonly inShot: boolean;
}

/**
 * One subject of the scene. It adds its own objects to the scene when it is made.
 * Whatever is still in the scene at the end is disposed with it.
 */
export interface StageView {
  /** Put on another biome or quality. Called before the first frame too. */
  dress?(look: StageLook): void;
  /** Show one frame. Scenery that stands still has no need for it. */
  sync?(frame: StageFrame): void;
  /** Turn to the camera, once it is where it is for this frame. */
  aim?(pose: CameraPose): void;
  /** Show whatever may turn up later, so that its shaders are ready by then. */
  rehearse?(rehearsal: Rehearsal): void;
  /** Free what the scene doesn't hold. */
  dispose?(): void;
}
