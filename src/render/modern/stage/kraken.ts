import { planKrakenTentacleCastPose } from "../castPosePlanner.js";
import type { ModelInstance } from "../modelRegistry.js";
import { KrakenModel, wearKrakenHide } from "./krakenModel.js";
import { REHEARSAL_SIZE, neverCull } from "./rehearsal.js";
import type { Stage, StageFrame, StageView } from "./stage.js";

/** The Kraken and the tentacles that it slams down on the Arena. */
export class Kraken implements StageView {
  private readonly stage: Stage;
  private readonly tentacles: ModelInstance[] = [];
  private model: KrakenModel | null = null;

  constructor(stage: Stage) {
    this.stage = stage;
  }

  sync(frame: StageFrame): void {
    const { boss } = frame.plan;
    // A new Kraken shows its shield and a tentacle for one frame, too small to see. Their
    // shaders are ready then, and the first hit and the first slam don't stutter.
    const rehearse = boss !== null && this.model === null;
    if (boss === null) {
      this.model?.hide();
    } else {
      this.model ??= new KrakenModel(this.stage);
      this.model.show(boss, frame, rehearse);
    }
    this.slam(frame, rehearse);
  }

  dispose(): void {
    for (const tentacle of this.tentacles) tentacle.dispose();
    this.model?.dispose();
  }

  private slam({ plan }: StageFrame, rehearse: boolean): void {
    const wanted = Math.max(plan.tentacles.length, rehearse ? 1 : 0);
    while (this.tentacles.length < wanted) {
      this.tentacles.push(this.growTentacle(rehearse));
    }
    for (const [
      i,
      { root, castModel, subGroups },
    ] of this.tentacles.entries()) {
      const spec = plan.tentacles[i];
      if (spec === undefined) {
        root.visible = rehearse;
        if (rehearse) {
          root.position.set(0, 1, 0);
          root.scale.setScalar(REHEARSAL_SIZE);
        }
        continue;
      }
      root.visible = true;
      root.position.set(spec.x, spec.y, spec.z);
      root.scale.set(1, castModel === undefined ? spec.scaleY : 1, 1);
      castModel?.pose(
        planKrakenTentacleCastPose(
          spec,
          plan.elapsedSec,
          i,
          plan.suppressMotion,
        ),
      );
      if (subGroups.telegraph !== null) {
        subGroups.telegraph.visible = spec.status === "telegraphing";
      }
    }
  }

  private growTentacle(rehearse: boolean): ModelInstance {
    const { scene, models, materials } = this.stage;
    const tentacle = models.createInstance("kraken_tentacle");
    // The same skin as the arms, and so the same shader: no stutter at the first slam.
    wearKrakenHide(tentacle.root, materials);
    if (rehearse) neverCull(tentacle.root);
    scene.add(tentacle.root);
    return tentacle;
  }
}
