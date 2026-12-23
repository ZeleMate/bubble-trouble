import type { RunState } from "../../../sim/index.js";
import {
  BOSS_FALL_SEC,
  LOOSE_PLATE_SEC,
  type ActiveLoosePlate,
} from "../bossDrama.js";
import { BLAST_AIR_SEC, blastLethalSec } from "../blastPuffs.js";
import { scatterBurst, type BurstSeed } from "../burstPlanner.js";
import type { Vec3Tuple } from "../cameraPlanner.js";
import { MODERN_ENTITY_COLORS } from "../palette3d.js";
import {
  DIZZY_SEC,
  GASP_SEC,
  type ActiveBlast3d,
  type ActiveBubbleDeform3d,
  type ActiveBubbleNudge3d,
  type ActiveCaptureFlash3d,
  type ActiveCheer3d,
  type ActiveDizzy3d,
  type ActiveScorePopup3d,
  type ActiveVfxBurst3d,
  type ModernVfxState,
} from "./vfxState.js";

type BurstKind = ActiveVfxBurst3d["kind"];
type FlashKind = ActiveCaptureFlash3d["kind"];

const PUSH_NUDGE_SEC = 0.16;
export const BOSS_HURT_FLASH_SEC = 0.24;
const CELEBRATION_SEC = 2.4;

/** How long each kind of burst lives. Water carries small things for a while. */
const BURST_SEC: Readonly<Record<BurstKind, number>> = {
  pop: 0.8,
  blast: 1.25,
  fusion: 1.1,
  glint: 0.45,
  boss_hit: 1.1,
};

const AIR_COLORS = ["#E8FBFF", "#BDEFFF", "#FFFFFF"] as const;
const SHELL_COLORS = ["#F4ECFF", "#CFE6FF", "#FFE3F2"] as const;

export interface Scatter {
  readonly color: string;
  readonly count: number;
  readonly speed: number;
  readonly palette?: readonly [string, ...string[]];
}

/** Toy stars, shell and air: what flies around depends on what broke. */
function scatterSeeds(
  kind: BurstKind,
  { color, count, speed, palette }: Scatter,
  seed: number,
): BurstSeed[] {
  if (kind === "glint") {
    const colors = [color] as const;
    return scatterBurst({
      shape: "bead",
      count,
      speed,
      colors,
      scale: 0.12,
      seed,
    });
  }
  const air = scatterBurst({
    shape: "bead",
    count,
    speed: speed * 0.8,
    colors: AIR_COLORS,
    scale: kind === "blast" ? 0.24 : 0.15,
    seed: seed + 1,
  });
  switch (kind) {
    case "pop":
      return [
        ...air,
        ...scatterBurst({
          shape: palette === undefined ? "shard" : "star",
          count,
          speed: speed * 1.5,
          colors: palette ?? SHELL_COLORS,
          scale: palette === undefined ? 0.3 : 0.4,
          seed,
        }),
      ];
    case "blast":
      return [
        ...air,
        ...scatterBurst({
          shape: "ember",
          count,
          speed: speed * 1.9,
          colors: [color, MODERN_ENTITY_COLORS.pearlGold, "#FF8A3C"],
          scale: 0.13,
          seed,
        }),
      ];
    case "fusion":
    case "boss_hit":
      return [
        ...air,
        ...scatterBurst({
          shape: kind === "fusion" ? "star" : "shard",
          count,
          speed: speed * 1.6,
          colors: palette ?? [color, MODERN_ENTITY_COLORS.pearlGold, "#FFFFFF"],
          scale: 0.4,
          seed,
        }),
      ];
  }
}

/** The same effects, a little older, without those that are over. */
function aged<T extends { readonly ageSec: number }>(
  effects: readonly T[],
  dtSec: number,
  lifeSec: (effect: T) => number,
): T[] {
  return effects
    .map((effect) => ({ ...effect, ageSec: effect.ageSec + dtSec }))
    .filter((effect) => effect.ageSec < lifeSec(effect));
}

export function ageNudges(
  nudges: readonly ActiveBubbleNudge3d[],
  dtSec: number,
): ActiveBubbleNudge3d[] {
  return aged(nudges, dtSec, (nudge) => nudge.durationSec);
}

/**
 * The effects of one frame in the making. It starts with those of the last frame, a little
 * older. Everything that happens in this frame then adds its own.
 */
export class VfxStage {
  readonly state: Readonly<RunState>;
  brazierCelebrationSec: number;
  wildlifeScareSec: number;
  private readonly nudges: ActiveBubbleNudge3d[];
  private readonly bubbleDeforms: ActiveBubbleDeform3d[];
  private readonly bursts: ActiveVfxBurst3d[];
  private readonly captureFlashes: ActiveCaptureFlash3d[];
  private readonly scorePopups: ActiveScorePopup3d[];
  private readonly blasts: ActiveBlast3d[];
  private readonly dizzy: ActiveDizzy3d[];
  private bossHurtFlashSec: number;
  private bossFallSec: number | null;
  private loosePlate: ActiveLoosePlate | null;
  private cheer: ActiveCheer3d | null;
  private gaspSec: number | null;
  private scattered = 0;

  constructor(prev: ModernVfxState, state: Readonly<RunState>, dtSec: number) {
    this.state = state;
    const itsOwn = (effect: { readonly durationSec: number }): number =>
      effect.durationSec;
    this.nudges = ageNudges(prev.nudges, dtSec);
    this.bubbleDeforms = aged(prev.bubbleDeforms, dtSec, itsOwn);
    this.bursts = aged(prev.bursts, dtSec, itsOwn);
    this.captureFlashes = aged(prev.captureFlashes, dtSec, itsOwn);
    this.scorePopups = aged(prev.scorePopups, dtSec, itsOwn);
    const airGoneSec = blastLethalSec(state) + BLAST_AIR_SEC;
    this.blasts = aged(prev.blasts, dtSec, () => airGoneSec);
    const trapped = new Set(
      state.arena.enemies
        .filter((enemy) => enemy.state === "trapped")
        .map((enemy) => enemy.entityId),
    );
    this.dizzy = aged(prev.dizzy, dtSec, () => DIZZY_SEC).filter((effect) =>
      trapped.has(effect.entityId),
    );
    this.cheer =
      prev.cheer === null
        ? null
        : (aged([prev.cheer], dtSec, itsOwn)[0] ?? null);
    this.loosePlate =
      prev.loosePlate === null
        ? null
        : (aged([prev.loosePlate], dtSec, () => LOOSE_PLATE_SEC)[0] ?? null);
    this.gaspSec = older(prev.gaspSec, dtSec, GASP_SEC);
    this.bossFallSec = older(prev.bossFallSec, dtSec, BOSS_FALL_SEC);
    this.bossHurtFlashSec = Math.max(0, prev.bossHurtFlashSec - dtSec);
    this.brazierCelebrationSec = Math.max(
      0,
      prev.brazierCelebrationSec - dtSec,
    );
    this.wildlifeScareSec = Math.max(0, prev.wildlifeScareSec - dtSec);
  }

  /** Since the last hit on the Kraken, or null while it is not going down. */
  get krakenFallSec(): number | null {
    return this.bossFallSec;
  }

  burst(
    kind: BurstKind,
    at: Vec3Tuple,
    scatter: Scatter,
    durationSec = BURST_SEC[kind],
  ): void {
    this.scattered += 1;
    const seed = this.state.tick * 13 + this.scattered;
    this.burstOf(kind, at, scatterSeeds(kind, scatter, seed), durationSec);
  }

  burstOf(
    kind: BurstKind,
    { x, y, z }: Vec3Tuple,
    seeds: readonly BurstSeed[],
    durationSec = BURST_SEC[kind],
  ): void {
    this.bursts.push({ kind, x, y, z, ageSec: 0, durationSec, seeds });
  }

  flash(
    kind: FlashKind,
    { x, y, z }: Vec3Tuple,
    look: Pick<ActiveCaptureFlash3d, "durationSec" | "color" | "size">,
  ): void {
    this.captureFlashes.push({ kind, x, y, z, ageSec: 0, ...look });
  }

  popup(
    { x, y, z }: Vec3Tuple,
    look: Omit<ActiveScorePopup3d, "x" | "y" | "z" | "ageSec">,
  ): void {
    this.scorePopups.push({ x, y, z, ageSec: 0, ...look });
  }

  nudge(entityId: number, dir: ActiveBubbleNudge3d["dir"]): void {
    this.nudges.push({ entityId, dir, ageSec: 0, durationSec: PUSH_NUDGE_SEC });
  }

  deform(deform: Omit<ActiveBubbleDeform3d, "ageSec">): void {
    this.bubbleDeforms.push({ ...deform, ageSec: 0 });
  }

  blast(blast: Omit<ActiveBlast3d, "ageSec">): void {
    this.blasts.push({ ...blast, ageSec: 0 });
  }

  /** The best cheer wins when several things happen at once. */
  offerCheer({ durationSec, spins }: Omit<ActiveCheer3d, "ageSec">): void {
    const left =
      this.cheer === null ? 0 : this.cheer.durationSec - this.cheer.ageSec;
    if (durationSec >= left) this.cheer = { ageSec: 0, durationSec, spins };
  }

  celebrate(): void {
    this.brazierCelebrationSec = CELEBRATION_SEC;
  }

  gasp(): void {
    this.gaspSec = 0;
  }

  seeStars(entityId: number): void {
    this.dizzy.push({ entityId, ageSec: 0 });
  }

  hurtKraken(plateIndex: number): void {
    this.bossHurtFlashSec = BOSS_HURT_FLASH_SEC;
    this.loosePlate = { index: plateIndex, ageSec: 0 };
  }

  beatKraken(): void {
    this.bossFallSec = 0;
  }

  finish(): Pick<
    ModernVfxState,
    | "nudges"
    | "bubbleDeforms"
    | "bursts"
    | "captureFlashes"
    | "scorePopups"
    | "blasts"
    | "dizzy"
    | "bossHurtFlashSec"
    | "bossFallSec"
    | "loosePlate"
    | "cheer"
    | "gaspSec"
    | "brazierCelebrationSec"
    | "wildlifeScareSec"
  > {
    return {
      nudges: this.nudges,
      bubbleDeforms: this.bubbleDeforms,
      bursts: this.bursts,
      captureFlashes: this.captureFlashes,
      scorePopups: this.scorePopups,
      blasts: this.blasts,
      dizzy: this.dizzy,
      bossHurtFlashSec: this.bossHurtFlashSec,
      bossFallSec: this.bossFallSec,
      loosePlate: this.loosePlate,
      cheer: this.cheer,
      gaspSec: this.gaspSec,
      brazierCelebrationSec: this.brazierCelebrationSec,
      wildlifeScareSec: this.wildlifeScareSec,
    };
  }
}

function older(
  sec: number | null,
  dtSec: number,
  lifeSec: number,
): number | null {
  return sec === null || sec + dtSec >= lifeSec ? null : sec + dtSec;
}
