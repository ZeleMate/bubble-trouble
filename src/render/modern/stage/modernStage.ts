import type { CameraPose } from "../cameraPlanner.js";
import { disposeObject3DResources } from "../models/objectResources.js";
import { ArenaLights } from "./arenaLights.js";
import { ArenaStone } from "./arenaStone.js";
import { Bubbles } from "./bubbles.js";
import { Caldera } from "./caldera.js";
import { ContactShadows } from "./contactShadows.js";
import { Enemies } from "./enemies.js";
import { FloorItems } from "./floorItems.js";
import { FloorSigns } from "./floorSigns.js";
import { GhostView } from "./ghostView.js";
import { Impacts } from "./impacts.js";
import { Kraken } from "./kraken.js";
import { LightFields } from "./lightFields.js";
import { Particles } from "./particles.js";
import { PipView } from "./pipView.js";
import { Reef } from "./reef.js";
import { Rehearsal } from "./rehearsal.js";
import { Ruins } from "./ruins.js";
import { ScoreLabels } from "./scoreLabels.js";
import { ShrineLampView } from "./shrineLampView.js";
import type { Stage, StageFrame, StageLook, StageView } from "./stage.js";
import { SunShafts } from "./sunShafts.js";
import { Wildlife } from "./wildlife.js";

/** Everything that stands, moves and shines in the Modern scene, kept up to date with a plan. */
export class ModernStage {
  private readonly stage: Stage;
  private readonly views: readonly StageView[];
  private look: StageLook;

  constructor(stage: Stage, look: StageLook) {
    this.stage = stage;
    this.look = look;
    // What is see-through and lies at the same depth is drawn in this order, so the marks on
    // the floor go from the lowest to the highest.
    this.views = [
      new ArenaLights(stage, look),
      new LightFields(stage),
      new ArenaStone(stage),
      new Bubbles(stage),
      new ContactShadows(stage),
      new Caldera(stage),
      new FloorSigns(stage),
      new GhostView(stage),
      new Particles(stage),
      new Ruins(stage),
      new Reef(stage),
      new ShrineLampView(stage),
      new Wildlife(stage),
      new SunShafts(stage),
      new PipView(stage),
      new Enemies(stage),
      new FloorItems(stage),
      new Kraken(stage),
      new Impacts(stage),
      new ScoreLabels(stage),
    ];
    this.dress(look);
  }

  /** Show one frame. */
  sync(frame: StageFrame): void {
    const { plan, palette, preset } = frame;
    const { materials } = this.stage;
    if (
      palette.theme !== this.look.palette.theme ||
      preset !== this.look.preset
    ) {
      this.dress(frame);
    }
    materials.update(plan.elapsedSec, palette, preset, plan.suppressMotion);
    materials.setReefPulses(plan.reefPulses);
    for (const view of this.views) view.sync?.(frame);
  }

  /** Turn what faces the camera. Whatever hides `subject` from it fades. */
  aim(pose: CameraPose, subject: CameraPose["position"]): void {
    this.stage.materials.setCameraRayTargets(pose.position, subject);
    for (const view of this.views) view.aim?.(pose);
  }

  /** Build all shaders. `draw` draws one picture that nobody sees. */
  rehearse(draw: () => void): void {
    const rehearsal = new Rehearsal(this.stage.scene);
    for (const view of this.views) view.rehearse?.(rehearsal);
    rehearsal.run(draw);
  }

  /** Free everything on the stage, and the materials and textures that it was built from. */
  dispose(): void {
    const { scene, materials, textures } = this.stage;
    for (const view of this.views) view.dispose?.();
    disposeObject3DResources(scene);
    scene.clear();
    materials.dispose();
    textures.dispose();
  }

  private dress({ palette, preset, isHigh }: StageLook): void {
    this.look = { palette, preset, isHigh };
    for (const view of this.views) view.dress?.(this.look);
  }
}
