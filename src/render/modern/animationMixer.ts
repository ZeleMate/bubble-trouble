import {
  AnimationMixer,
  type AnimationAction,
  type AnimationClip,
  type Object3D,
} from "three";

/** Canonical semantic animation states mapped onto optional .glb override clips. */
export type CanonicalAnimClipState =
  "idle" | "move" | "telegraph" | "trapped" | "hit";

const STATE_SYNONYMS: Readonly<
  Record<CanonicalAnimClipState, readonly string[]>
> = {
  idle: ["idle", "rest", "stand", "float"],
  move: ["move", "swim", "walk", "run", "slide"],
  telegraph: ["telegraph", "attack", "push", "charge", "spit", "windup"],
  trapped: ["trapped", "stun", "incubating", "bubble"],
  hit: ["hit", "hurt", "damage", "die", "dying", "shatter"],
};

function resolveClipForState(
  clips: readonly AnimationClip[],
  state: CanonicalAnimClipState,
): AnimationClip | null {
  if (clips.length === 0) {
    return null;
  }
  const needles = STATE_SYNONYMS[state];
  for (const needle of needles) {
    const exact = clips.find((c) => c.name.toLowerCase() === needle);
    if (exact !== undefined) {
      return exact;
    }
  }
  for (const needle of needles) {
    const partial = clips.find((c) => c.name.toLowerCase().includes(needle));
    if (partial !== undefined) {
      return partial;
    }
  }
  return clips[0] ?? null;
}

/**
 * Lightweight Three.js AnimationMixer wrapper created on demand only when an
 * override ModelInstance supplies AnimationClips. Zero overhead for procedural models.
 */
export class ModelAnimationController {
  private readonly mixer: AnimationMixer;
  private readonly root: Object3D;
  private readonly clips: readonly AnimationClip[];
  private readonly actions = new Map<string, AnimationAction>();
  private activeState: CanonicalAnimClipState | null = null;
  private activeAction: AnimationAction | null = null;
  private disposed = false;

  constructor(root: Object3D, clips: readonly AnimationClip[]) {
    this.root = root;
    this.clips = clips;
    this.mixer = new AnimationMixer(root);
  }

  getActiveState(): CanonicalAnimClipState | null {
    return this.activeState;
  }

  update(
    state: CanonicalAnimClipState,
    dtSec: number,
    suppressMotion = false,
  ): void {
    if (this.disposed || this.clips.length === 0) {
      return;
    }
    if (this.activeState !== state) {
      this.activeState = state;
      const clip = resolveClipForState(this.clips, state);
      if (clip !== null) {
        let nextAction = this.actions.get(clip.name);
        if (nextAction === undefined) {
          nextAction = this.mixer.clipAction(clip);
          this.actions.set(clip.name, nextAction);
        }
        if (this.activeAction !== nextAction) {
          nextAction.reset();
          nextAction.play();
          if (this.activeAction !== null) {
            this.activeAction.crossFadeTo(nextAction, 0.15, true);
          }
          this.activeAction = nextAction;
        }
      }
    }

    const safeDt =
      !suppressMotion && Number.isFinite(dtSec) && dtSec > 0
        ? Math.min(0.1, dtSec)
        : 0;
    this.mixer.update(safeDt);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    this.actions.clear();
    this.activeAction = null;
    this.activeState = null;
  }
}
