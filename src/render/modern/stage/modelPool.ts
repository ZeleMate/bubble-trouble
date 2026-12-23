import type { ModelId } from "../modelManifest.js";
import type { ModelInstance } from "../modelRegistry.js";
import type { Rehearsal } from "./rehearsal.js";
import type { Stage } from "./stage.js";

const MAX_PARKED_PER_MODEL = 8;

/** A model on the stage, and what one view knows about its parts. */
export interface PooledModel {
  readonly instance: ModelInstance;
  dispose(): void;
}

/**
 * The models of things that come and go. One that is no longer used is parked for the next
 * of its kind, as building a model in the middle of a Level costs a frame.
 */
export class ModelPool<T extends PooledModel> {
  private readonly stage: Stage;
  private readonly rig: (instance: ModelInstance) => T;
  private readonly inUse = new Map<number, T>();
  private readonly parked = new Map<ModelId, T[]>();
  private readonly seen = new Set<number>();

  constructor(stage: Stage, rig: (instance: ModelInstance) => T) {
    this.stage = stage;
    this.rig = rig;
  }

  /** The model of this entity, on the stage until a frame doesn't ask for it. */
  use(entityId: number, modelId: ModelId): T {
    this.seen.add(entityId);
    let model = this.inUse.get(entityId);
    if (model !== undefined && model.instance.modelId !== modelId) {
      this.park(model);
      model = undefined;
    }
    model ??= this.parked.get(modelId)?.pop() ?? this.build(modelId);
    model.instance.root.visible = true;
    this.inUse.set(entityId, model);
    return model;
  }

  /** Park the models that nobody asked for since the last call. */
  endFrame(): void {
    for (const [id, model] of this.inUse) {
      if (this.seen.has(id)) continue;
      this.park(model);
      this.inUse.delete(id);
    }
    this.seen.clear();
  }

  /** Have one of each of these ready for the first time that they turn up. */
  rehearse(rehearsal: Rehearsal, modelIds: readonly ModelId[]): T[] {
    const models = modelIds.map((modelId, i) => this.use(-1 - i, modelId));
    for (const model of models) rehearsal.model(model.instance.root);
    this.seen.clear();
    rehearsal.afterwards(() => {
      this.endFrame();
    });
    return models;
  }

  dispose(): void {
    for (const model of [
      ...this.inUse.values(),
      ...[...this.parked.values()].flat(),
    ]) {
      model.dispose();
      model.instance.dispose();
    }
  }

  private build(modelId: ModelId): T {
    const instance = this.stage.models.createInstance(modelId);
    const model = this.rig(instance);
    this.stage.scene.add(instance.root);
    return model;
  }

  private park(model: T): void {
    const { root, subGroups, modelId } = model.instance;
    root.visible = false;
    if (subGroups.telegraph !== null) subGroups.telegraph.visible = false;
    const waiting = this.parked.get(modelId) ?? [];
    this.parked.set(modelId, waiting);
    if (waiting.length < MAX_PARKED_PER_MODEL) {
      waiting.push(model);
    } else {
      model.dispose();
      model.instance.dispose();
    }
  }
}
