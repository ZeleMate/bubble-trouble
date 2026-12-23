import { SphereGeometry } from "three";
import { EnemyModel } from "./enemyModel.js";
import { Headings } from "./headings.js";
import { ModelPool } from "./modelPool.js";
import type { Rehearsal } from "./rehearsal.js";
import type { Stage, StageFrame, StageView } from "./stage.js";

export class Enemies implements StageView {
  private readonly stage: Stage;
  private readonly models: ModelPool<EnemyModel>;
  private readonly headings = new Headings();

  constructor(stage: Stage) {
    this.stage = stage;
    this.models = new ModelPool(
      stage,
      (instance) => new EnemyModel(stage, instance),
    );
  }

  sync(frame: StageFrame): void {
    const { enemies, suppressMotion } = frame.plan;
    for (const enemy of enemies) {
      const heading = this.headings.ease(
        enemy.entityId,
        enemy.yaw,
        frame.dtSec,
        suppressMotion,
      );
      this.models
        .use(enemy.entityId, enemy.modelId)
        .show(enemy, heading, frame);
    }
    this.models.endFrame();
    const here = new Set(enemies.map((enemy) => enemy.entityId));
    this.headings.keepOnly((id) => here.has(id));
  }

  /** Enemies are there from the start of a Level. Only the Bubbles that trap them are not. */
  rehearse(rehearsal: Rehearsal): void {
    const { trappedShell, incubatingShell } = this.stage.materials;
    const shell = new SphereGeometry(0.01, 4, 4);
    rehearsal.material(shell, trappedShell);
    rehearsal.material(shell, incubatingShell);
  }

  dispose(): void {
    this.models.dispose();
  }
}
