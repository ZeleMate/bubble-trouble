import { ArenaGlow, planGlowSources } from "../arenaGlow.js";
import { ArenaMirror, planMirroredBodies } from "../arenaMirror.js";
import {
  RippleField,
  planRippleMovers,
  planRippleSplashes,
} from "../rippleField.js";
import type { SharedTslMaterials } from "../tslMaterials.js";
import type { Stage, StageFrame, StageView } from "./stage.js";

/** The pictures of light that the floor and the clear Bubbles read: waves, glow and mirror. */
export class LightFields implements StageView {
  private readonly materials: SharedTslMaterials;
  private readonly ripples = new RippleField();
  private readonly stoneGlow = new ArenaGlow();
  private readonly pearlGlow = new ArenaGlow();
  private readonly mirror = new ArenaMirror();

  constructor({ materials }: Stage) {
    this.materials = materials;
  }

  sync(frame: StageFrame): void {
    const { materials } = this;
    const { plan } = frame;
    if (this.stirWater(frame)) {
      materials.setRipples(this.ripples.texels);
    }
    const sources = planGlowSources(plan);
    if (this.stoneGlow.paint(sources)) {
      materials.setStoneGlow(this.stoneGlow.texels);
    }
    if (this.pearlGlow.paint(sources.filter((s) => s.stoneOnly !== true))) {
      materials.setPearlGlow(this.pearlGlow.texels);
    }
    if (this.mirror.paint(planMirroredBodies(plan))) {
      materials.setFloorMirror(this.mirror.texels);
    }
  }

  /** Everything that moves leaves a wake. Returns whether the water has changed. */
  private stirWater({ plan, events, dtSec, jumped }: StageFrame): boolean {
    const calmed = (jumped || plan.suppressMotion) && this.ripples.reset();
    if (plan.suppressMotion) return calmed;
    const stirred = this.ripples.advance(
      planRippleMovers(plan),
      planRippleSplashes(events),
      dtSec,
    );
    return stirred || calmed;
  }
}
