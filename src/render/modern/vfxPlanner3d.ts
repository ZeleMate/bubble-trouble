import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  DIR_DELTA,
  EPS,
  computeBlastTiles,
  inBounds,
  initialBouncesForKind,
  isDynamiteKind,
  isWalkableCell,
  type BubbleKind,
  type CardinalDir,
  type EnemyArchetype,
  type EnemyLifecycleState,
  type EnemyState,
  type EnemyTelegraphKind,
  type GridCoord,
  type LevelTheme,
  type PearlLetter,
  type RestingBubble,
  type RunState,
  type SimEvent,
  type SlidingBubble,
} from "../../sim/index.js";
import {
  canInterpolateStates,
  clampAlpha,
  collectBubblePositions,
} from "../interpolation.js";
import {
  SCATTER_STAR_COLORS,
  cheerSpecForEvent,
  enemyDread,
} from "../reactions.js";
import type { RenderFrame, ResolvedRendererOptions } from "../renderer.js";
import { arenaTileToWorld, yawForCardinalDir } from "./cameraPlanner.js";
import { planPushPath, type PushPath } from "./pushPath.js";
import {
  SANCTUARY_BRAZIER_COORDS,
  startleWildlife,
} from "./environmentPlanner.js";
import {
  BLAST_AIR_SEC,
  planTileAir,
  planTilePuffs,
  type PlannedPuff3d,
} from "./blastPuffs.js";
import {
  burstParticleAt,
  scatterBurst,
  type BurstSeed,
  type ParticleShape,
} from "./burstPlanner.js";
import {
  advanceKnockouts,
  planKnockout,
  type ActiveKnockout,
} from "./knockouts.js";
import {
  BOSS_FALL_SEC,
  BOSS_REEL_SEC,
  LOOSE_PLATE_SEC,
  planKrakenFall,
  planKrakenHeat,
  planShieldScale,
  shieldSplinters,
  type ActiveLoosePlate,
} from "./bossDrama.js";
import type { ModelId } from "./modelManifest.js";
import {
  MODERN_ENTITY_COLORS,
  getModernBounceColor,
  getModernThemePalette,
  resolveQualityPreset,
} from "./palette3d.js";
import {
  MAX_REEF_PULSES,
  advanceReefPulses,
  partyPulse,
  PARTY_BEAT_SEC,
  planReefPulses,
  pulseHop,
  type ActiveReefPulse,
  type PlannedReefPulse,
} from "./reefPulse.js";
import {
  SLEEPING_LAMPS,
  advanceShrineLamps,
  planLampSparks,
  restingLamps,
  type ShrineLamp,
} from "./shrineLamps.js";

const DYNAMITE_TELEGRAPH_TICKS = 30;
const PUSH_NUDGE_SEC = 0.16;
const GREETING_FIRST_SEC = 1.2;
const GREETING_EVERY_SEC = 4.5;
const GREETING_SEC = 0.9;
const BUBBLE_BOUNCE_DEFORM_SEC = 0.26;
const BUBBLE_BLOCKED_DEFORM_SEC = 0.2;
const BOSS_HURT_FLASH_SEC = 0.24;
const TELEPORT_SNAP_THRESHOLD = 1.5;
const SQUID_SPIT_LOS_MAX = 8;

export interface ActiveBubbleNudge3d {
  readonly entityId: number;
  readonly dir: CardinalDir;
  readonly ageSec: number;
  readonly durationSec: number;
}

export interface ActiveBubbleDeform3d {
  readonly entityId: number;
  readonly kind: "bounce" | "blocked";
  readonly dir: CardinalDir;
  readonly ageSec: number;
  readonly durationSec: number;
  readonly intensity: number;
}

export interface ActiveVfxBurst3d {
  readonly kind: "pop" | "blast" | "fusion" | "glint" | "boss_hit";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly ageSec: number;
  readonly durationSec: number;
  readonly seeds: readonly BurstSeed[];
}

/** A blast that goes on as smoke after the simulation has dropped its deadly tiles. */
export interface ActiveBlast3d {
  readonly x: number;
  readonly z: number;
  readonly tiles: readonly GridCoord[];
  readonly ageSec: number;
}

/** Pip's joy over a hit. */
export interface ActiveCheer3d {
  readonly ageSec: number;
  readonly durationSec: number;
  /** Pip spins around for the really good ones. */
  readonly spins: number;
}

export type CaptureFlashKind =
  "white_burst" | "capture_ring" | "shockwave" | "scorch" | "frost_sweep";

export interface ActiveCaptureFlash3d {
  readonly kind: CaptureFlashKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly ageSec: number;
  readonly durationSec: number;
  readonly color: string;
  /** Times the normal size of its kind. */
  readonly size?: number;
}

/** Stars that circle over an Enemy caught by an Ink Trap of its own side. */
export interface ActiveDizzy3d {
  readonly entityId: number;
  readonly ageSec: number;
}

const DIZZY_SEC = 2.2;
const DIZZY_STARS = 4;
const GASP_SEC = 0.6;

export type ScorePopupEmphasis = "normal" | "combo" | "mega";

export interface ActiveScorePopup3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly points: number;
  readonly label?: string;
  readonly emphasis?: ScorePopupEmphasis;
  readonly color: string;
  readonly ageSec: number;
  readonly durationSec: number;
}

/** Persistent cosmetic 3D VFX and particle state owned by ModernRenderer. */
export interface ModernVfxState {
  readonly levelId: string;
  readonly lastTick: number;
  readonly elapsedSec: number;
  readonly nudges: readonly ActiveBubbleNudge3d[];
  readonly bubbleDeforms: readonly ActiveBubbleDeform3d[];
  readonly bursts: readonly ActiveVfxBurst3d[];
  readonly captureFlashes: readonly ActiveCaptureFlash3d[];
  readonly scorePopups: readonly ActiveScorePopup3d[];
  readonly bossHurtFlashSec: number;
  /** Since the last hit on the Kraken, while it goes down. Null at any other time. */
  readonly bossFallSec: number | null;
  readonly loosePlate: ActiveLoosePlate | null;
  /** Whether the shield was up in the last picture. */
  readonly bossShielded: boolean;
  readonly lamps: readonly ShrineLamp[];
  readonly brazierCelebrationSec: number;
  readonly wildlifeScareSec: number;
  readonly reefPulses: readonly ActiveReefPulse[];
  readonly blasts: readonly ActiveBlast3d[];
  readonly knockouts: readonly ActiveKnockout[];
  readonly cheer: ActiveCheer3d | null;
  /** Since Pip got a fright, or null. */
  readonly gaspSec: number | null;
  /** Enemies that see stars. */
  readonly dizzy: readonly ActiveDizzy3d[];
  /** How long the party after a win has been going, or null. */
  readonly partySec: number | null;
}

export const INITIAL_MODERN_VFX_STATE: ModernVfxState = Object.freeze({
  levelId: "",
  lastTick: -1,
  elapsedSec: 0,
  nudges: [],
  bubbleDeforms: [],
  bursts: [],
  captureFlashes: [],
  scorePopups: [],
  bossHurtFlashSec: 0,
  bossFallSec: null,
  loosePlate: null,
  bossShielded: false,
  lamps: SLEEPING_LAMPS,
  brazierCelebrationSec: 0,
  wildlifeScareSec: 0,
  reefPulses: [],
  blasts: [],
  knockouts: [],
  cheer: null,
  gaspSec: null,
  dizzy: [],
  partySec: null,
});

export interface PlannedTile3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly checker: 0 | 1;
}

export interface PlannedCurrent3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface PlannedSpawner3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly pulse: number;
}

export interface PlannedBubble3d {
  readonly entityId: number;
  readonly modelId:
    | "bubble_clear"
    | "bubble_bounce_1"
    | "bubble_bounce_2"
    | "bubble_bounce_3"
    | "dynamite_std"
    | "dynamite_super"
    | "jewel";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly scaleZ: number;
  readonly yaw: number;
  readonly color: string;
  readonly remainingBounces: number;
  readonly bouncePipCount: number; // -1 = hollow ring
  readonly isSliding: boolean;
  readonly isInstancedClear: boolean;
  readonly fuseLit: boolean;
  readonly fuseUrgency: number;
  readonly fuseFinalUrgency: number;
  readonly adjacentJewelLink: boolean;
}

export interface PlannedPip3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly animState: "idle" | "move" | "push" | "dying";
  readonly animPhase: number;
  readonly scale: number;
  readonly alpha: number;
  readonly statusColor: string | null;
  readonly isInvisible: boolean;
  readonly celebrating: boolean;
  /** 0 to 1: how much Pip enjoys what just happened. */
  readonly cheer: number;
  /** 0 to 1: how startled Pip is. */
  readonly gasp: number;
}

/** The best Run of the Level, to race against. */
export interface PlannedGhost3d {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly moving: boolean;
  readonly opacity: number;
  readonly byAgent: boolean;
}

export interface PlannedEnemy3d {
  readonly entityId: number;
  readonly archetype: EnemyArchetype;
  readonly modelId: "drift_urchin" | "pinch_crab" | "ink_squid" | "volt_jelly";
  /** An eliminated Enemy is only here while it flies off. */
  readonly lifecycle: EnemyLifecycleState;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly animPhase: number;
  readonly trappedWarning: boolean;
  readonly telegraphKind: EnemyTelegraphKind | null;
  readonly telegraphIntensity: number;
  /** 0 to 1: a Bubble is on its way, and this Enemy knows it. */
  readonly dread: number;
  /** Set while a crushed Enemy flies off. */
  readonly knockout?: { readonly squash: number; readonly tumble: number };
}

export interface PlannedInkTrap3d {
  readonly entityId: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly spinRad: number;
  readonly hasBounced: boolean;
}

export interface PlannedDrifter3d {
  readonly entityId: number;
  readonly modelId: "drifter_pearl" | "drifter_freeze" | "drifter_invis";
  readonly letter: PearlLetter | null;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly spinRad: number;
}

export interface PlannedBoss3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly phase: 1 | 2 | 3;
  readonly shielded: boolean;
  /** Times the full size. */
  readonly shieldScale: number;
  readonly hurtFlash: boolean;
  /** Brightness of the lava in its veins. */
  readonly heat: number;
  /** Since the last hit, while it goes down. Null while it lives. */
  readonly fallSec: number | null;
  /** 1 is all there, 0 has sunk into the magma. */
  readonly presence: number;
  readonly loosePlate: ActiveLoosePlate | null;
  readonly animPhase: number;
}

export interface PlannedTentacle3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly status: "telegraphing" | "striking";
  readonly scaleY: number;
}

export interface PlannedFloorTelegraph3d {
  readonly kind:
    | "blast"
    | "push_target"
    | "spit_lane"
    | "tentacle_telegraph"
    | "tentacle_slam";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly color: string;
  readonly opacity: number;
}

export interface PlannedExplosion3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly isCore: boolean;
  readonly color: string;
}

export interface PlannedParticle3d {
  /** A small air bubble if left out. */
  readonly shape?: ParticleShape;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly color: string;
  /** Tumble angle of stars and shards. */
  readonly turn?: number;
}

export interface PlannedScorePopup3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly points: number;
  readonly label: string;
  readonly emphasis: ScorePopupEmphasis;
  readonly color: string;
  readonly progress: number;
  /** Size of the moment: it starts too big and settles at 1. */
  readonly pop: number;
}

export interface PlannedCaptureFlash3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly kind: CaptureFlashKind;
  readonly scale: number;
  readonly opacity: number;
  readonly color: string;
  /** 1 shows the full colour, 0 leaves only soot. */
  readonly glow: number;
}

export interface PlannedAmbientBubble3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
}

export interface PlannedDynamicLight3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly color: string;
  readonly intensity: number;
  readonly distance: number;
  readonly priority: number;
}

/** Complete pure 3D scene plan consumed by ModernRenderer each display frame. */
export interface ModernScenePlan {
  readonly theme: LevelTheme;
  readonly elapsedSec: number;
  readonly lamps: readonly ShrineLamp[];
  readonly brazierCelebrationSec: number;
  readonly wildlifeScareSec: number;
  readonly celebrationActive: boolean;
  readonly suppressMotion: boolean;
  readonly calderaCenter: { readonly x: number; readonly z: number } | null;
  readonly floorTiles: readonly PlannedTile3d[];
  readonly outerWalls: readonly PlannedTile3d[];
  readonly innerWalls: readonly PlannedTile3d[];
  readonly currents: readonly PlannedCurrent3d[];
  readonly ammoSpawners: readonly PlannedSpawner3d[];
  readonly floorTelegraphs: readonly PlannedFloorTelegraph3d[];
  /** The way of the Bubble in front of Pip, if a push moves it. */
  readonly pushPath: PushPath | null;
  readonly bubbles: readonly PlannedBubble3d[];
  readonly pip: PlannedPip3d;
  readonly ghost: PlannedGhost3d | null;
  readonly enemies: readonly PlannedEnemy3d[];
  readonly inkTraps: readonly PlannedInkTrap3d[];
  readonly drifters: readonly PlannedDrifter3d[];
  readonly boss: PlannedBoss3d | null;
  readonly tentacles: readonly PlannedTentacle3d[];
  readonly explosions: readonly PlannedExplosion3d[];
  /** Fire and vapour of the blasts. */
  readonly puffs: readonly PlannedPuff3d[];
  readonly particles: readonly PlannedParticle3d[];
  readonly scorePopups: readonly PlannedScorePopup3d[];
  readonly captureFlashes: readonly PlannedCaptureFlash3d[];
  readonly ambientBubbles: readonly PlannedAmbientBubble3d[];
  readonly dynamicLights: readonly PlannedDynamicLight3d[];
  /** Waves of light that big moments send over the Arena and through the reef. */
  readonly reefPulses: readonly PlannedReefPulse[];
}

/** How long each kind of burst lives. Water carries small things for a while. */
const BURST_SEC: Readonly<Record<ActiveVfxBurst3d["kind"], number>> = {
  pop: 0.8,
  blast: 1.25,
  fusion: 1.1,
  glint: 0.45,
  boss_hit: 1.1,
};

const AIR_COLORS = ["#E8FBFF", "#BDEFFF", "#FFFFFF"] as const;
const SHELL_COLORS = ["#F4ECFF", "#CFE6FF", "#FFE3F2"] as const;

/** Toy stars, shell and air: what flies around depends on what broke. */
function buildBurstSeeds(
  kind: ActiveVfxBurst3d["kind"],
  color: string,
  count: number,
  speed: number,
  seed: number,
  palette?: readonly [string, ...string[]],
): BurstSeed[] {
  const air = scatterBurst({
    shape: "bead",
    count,
    speed: speed * 0.8,
    colors: AIR_COLORS,
    scale: kind === "blast" ? 0.24 : 0.15,
    seed: seed + 1,
  });
  switch (kind) {
    case "glint":
      return scatterBurst({
        shape: "bead",
        count,
        speed,
        colors: [color],
        scale: 0.12,
        seed,
      });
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

/** The best cheer wins when several things happen at once. */
function cheerFor(event: SimEvent): ActiveCheer3d | null {
  const spec = cheerSpecForEvent(event);
  return spec === null ? null : { ageSec: 0, ...spec };
}

/** Advance pure 3D VFX bursts, blocked-push nudges, and clock state for one frame. */
export function advanceModernVfxState(
  prev: ModernVfxState,
  frame: RenderFrame,
  dtSec: number,
  reducedMotion: boolean,
): ModernVfxState {
  const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(0.1, dtSec) : 0;
  const fastForward = (frame.simSpeedMultiplier ?? 1) > 1;
  const suppressMotion = reducedMotion || fastForward;
  const { currState, events } = frame;
  const reset =
    prev.levelId !== currState.levelId || currState.tick < prev.lastTick;

  const agedNudges =
    reset || fastForward
      ? []
      : prev.nudges
          .map((n) => ({ ...n, ageSec: n.ageSec + safeDt }))
          .filter((n) => n.ageSec < n.durationSec);

  const agedBubbleDeforms =
    reset || suppressMotion
      ? []
      : prev.bubbleDeforms
          .map((d) => ({ ...d, ageSec: d.ageSec + safeDt }))
          .filter((d) => d.ageSec < d.durationSec);

  const agedBursts =
    reset || suppressMotion
      ? []
      : prev.bursts
          .map((b) => ({ ...b, ageSec: b.ageSec + safeDt }))
          .filter((b) => b.ageSec < b.durationSec);

  const agedCaptureFlashes =
    reset || suppressMotion
      ? []
      : prev.captureFlashes
          .map((f) => ({ ...f, ageSec: f.ageSec + safeDt }))
          .filter((f) => f.ageSec < f.durationSec);

  const agedScorePopups =
    reset || suppressMotion
      ? []
      : prev.scorePopups
          .map((p) => ({ ...p, ageSec: p.ageSec + safeDt }))
          .filter((p) => p.ageSec < p.durationSec);

  let bossHurtFlashSec =
    reset || fastForward ? 0 : Math.max(0, prev.bossHurtFlashSec - safeDt);
  let bossFallSec =
    reset || suppressMotion || prev.bossFallSec === null
      ? null
      : prev.bossFallSec + safeDt;
  let loosePlate =
    reset || suppressMotion || prev.loosePlate === null
      ? null
      : { ...prev.loosePlate, ageSec: prev.loosePlate.ageSec + safeDt };
  let brazierCelebrationSec =
    reset || suppressMotion
      ? 0
      : Math.max(0, prev.brazierCelebrationSec - safeDt);
  let wildlifeScareSec =
    reset || suppressMotion ? 0 : Math.max(0, prev.wildlifeScareSec - safeDt);

  let scattered = 0;
  const scatter = (
    kind: ActiveVfxBurst3d["kind"],
    color: string,
    count: number,
    speed: number,
    palette?: readonly [string, ...string[]],
  ): BurstSeed[] => {
    scattered += 1;
    return buildBurstSeeds(
      kind,
      color,
      count,
      speed,
      currState.tick * 13 + scattered,
      palette,
    );
  };

  const blasts =
    reset || suppressMotion
      ? []
      : prev.blasts
          .map((b) => ({ ...b, ageSec: b.ageSec + safeDt }))
          .filter((b) => b.ageSec < blastLethalSec(currState) + BLAST_AIR_SEC);
  const bossCentre = (height: number): { x: number; y: number; z: number } => {
    const { boss } = currState.arena;
    return boss === undefined
      ? { x: 0, y: height, z: 0 }
      : arenaTileToWorld(
          boss.anchorX + (boss.width - 1) * 0.5,
          boss.anchorY + (boss.height - 1) * 0.5,
          height,
        );
  };
  // Compared with the last picture: a fast screen shows the same Ticks twice, and a slow
  // one skips some.
  const bossShielded = (currState.arena.boss?.shieldTicks ?? 0) > 0;
  const shieldBroke =
    prev.bossShielded && !bossShielded && (currState.arena.boss?.hp ?? 0) > 0;
  if (!reset && !suppressMotion && shieldBroke) {
    const at = bossCentre(0);
    agedBursts.push({
      kind: "boss_hit",
      ...at,
      ageSec: 0,
      durationSec: BURST_SEC.boss_hit,
      seeds: shieldSplinters(34, currState.tick),
    });
    agedCaptureFlashes.push({
      kind: "shockwave",
      ...at,
      y: 0.2,
      ageSec: 0,
      durationSec: 0.5,
      color: MODERN_ENTITY_COLORS.krakenShield,
    });
  }
  // It has fought long enough: rock and embers break off, and it starts to sink.
  if (
    bossFallSec !== null &&
    bossFallSec >= BOSS_REEL_SEC &&
    bossFallSec - safeDt < BOSS_REEL_SEC
  ) {
    const at = bossCentre(1);
    for (const kind of ["boss_hit", "blast"] as const) {
      agedBursts.push({
        kind,
        ...at,
        ageSec: 0,
        durationSec: BURST_SEC[kind],
        seeds: scatter(kind, MODERN_ENTITY_COLORS.krakenGlow, 16, 3.6, [
          "#5A2A3C",
          "#FFBE2E",
          "#3C192C",
        ]),
      });
    }
  }
  let cheer: ActiveCheer3d | null = null;
  if (!reset && !suppressMotion && prev.cheer !== null) {
    const ageSec = prev.cheer.ageSec + safeDt;
    cheer = ageSec < prev.cheer.durationSec ? { ...prev.cheer, ageSec } : null;
  }

  for (const event of events) {
    if (suppressMotion) {
      if (event.type === "bossDamaged" && !fastForward) {
        bossHurtFlashSec = BOSS_HURT_FLASH_SEC;
      }
      continue;
    }

    const newCheer = cheerFor(event);
    if (
      newCheer !== null &&
      (cheer === null ||
        newCheer.durationSec >= cheer.durationSec - cheer.ageSec)
    ) {
      cheer = newCheer;
    }

    switch (event.type) {
      case "bubbleStopped": {
        // It lands with a wobble, and gives the Bubbles beside it a shove.
        agedBubbleDeforms.push({
          entityId: event.entityId,
          kind: "bounce",
          dir: "left",
          ageSec: 0,
          durationSec: 0.34,
          intensity: 1,
        });
        const pt = arenaTileToWorld(event.x, event.y, 0.16);
        agedBursts.push({
          kind: "glint",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: BURST_SEC.glint,
          seeds: scatter("glint", "#D8F6FF", 5, 1.3),
        });
        for (const dir of ["up", "down", "left", "right"] as const) {
          const next =
            currState.arena.bubbles.resting[event.y + DIR_DELTA[dir].y]?.[
              event.x + DIR_DELTA[dir].x
            ];
          if (next !== undefined && next !== null) {
            agedNudges.push({
              entityId: next.entityId,
              dir,
              ageSec: 0,
              durationSec: PUSH_NUDGE_SEC,
            });
          }
        }
        break;
      }
      case "bubblePopped": {
        const pt = arenaTileToWorld(event.x, event.y, 0.42);
        agedCaptureFlashes.push({
          kind: "shockwave",
          x: pt.x,
          y: 0.14,
          z: pt.z,
          ageSec: 0,
          durationSec: 0.34,
          color: MODERN_ENTITY_COLORS.bubbleClear,
        });
        agedBursts.push({
          kind: "pop",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: BURST_SEC.pop,
          seeds: scatter("pop", MODERN_ENTITY_COLORS.bubbleClear, 8, 2.2),
        });
        if (event.points > 0) {
          agedScorePopups.push({
            x: pt.x,
            y: pt.y + 0.35,
            z: pt.z,
            points: event.points,
            emphasis: "normal",
            color: MODERN_ENTITY_COLORS.bubbleClear,
            ageSec: 0,
            durationSec: 0.6,
          });
        }
        break;
      }
      case "enemyCrushed": {
        const pt = arenaTileToWorld(event.x, event.y, 0.45);
        const starCount = 6 + Math.min(6, event.comboCount) * 2;
        if (event.comboCount >= 3) {
          brazierCelebrationSec = 2.4;
        }
        agedBursts.push({
          kind: "pop",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: BURST_SEC.pop,
          seeds: scatter(
            "pop",
            MODERN_ENTITY_COLORS.telegraphWarn,
            starCount,
            2.6 + Math.min(5, event.comboCount) * 0.4,
            SCATTER_STAR_COLORS,
          ),
        });
        agedCaptureFlashes.push(
          {
            kind: "white_burst",
            x: pt.x,
            y: pt.y,
            z: pt.z,
            ageSec: 0,
            durationSec: 0.2,
            color: "#FFFFFF",
          },
          {
            kind: "shockwave",
            x: pt.x,
            y: 0.16,
            z: pt.z,
            ageSec: 0,
            durationSec: 0.5,
            size: 1 + Math.min(5, event.comboCount) * 0.18,
            color:
              event.comboCount >= 3
                ? MODERN_ENTITY_COLORS.pearlGold
                : MODERN_ENTITY_COLORS.telegraphWarn,
          },
        );
        if (event.points > 0) {
          const comboLabel =
            event.comboCount >= 5
              ? `MEGA ×${String(event.comboCount)}!`
              : event.comboCount >= 2
                ? `×${String(event.comboCount)}!`
                : undefined;
          const comboEmphasis: ScorePopupEmphasis =
            event.comboCount >= 5
              ? "mega"
              : event.comboCount >= 2
                ? "combo"
                : "normal";
          agedScorePopups.push({
            x: pt.x,
            y: pt.y + 0.4,
            z: pt.z,
            points: event.points,
            ...(comboLabel !== undefined ? { label: comboLabel } : {}),
            emphasis: comboEmphasis,
            color:
              event.comboCount >= 3
                ? MODERN_ENTITY_COLORS.pearlGold
                : MODERN_ENTITY_COLORS.telegraphWarn,
            ageSec: 0,
            durationSec: event.comboCount >= 2 ? 0.88 : 0.72,
          });
        }
        break;
      }
      case "enemyTrapped": {
        const pt = arenaTileToWorld(event.x, event.y, 0.42);
        agedCaptureFlashes.push({
          kind: "capture_ring",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: 0.32,
          color: MODERN_ENTITY_COLORS.trappedShell,
        });
        agedBursts.push({
          kind: "glint",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: BURST_SEC.glint,
          seeds: scatter("glint", MODERN_ENTITY_COLORS.trappedShell, 6, 1.8),
        });
        break;
      }
      case "bubbleBounced": {
        const pt = arenaTileToWorld(event.x, event.y, 0.44);
        const bounceColor = getModernBounceColor(event.remainingBounces);
        agedBubbleDeforms.push({
          entityId: event.entityId,
          kind: "bounce",
          dir: event.dir,
          ageSec: 0,
          durationSec: BUBBLE_BOUNCE_DEFORM_SEC,
          intensity: Math.min(
            1.4,
            0.9 + (3 - Math.max(0, event.remainingBounces)) * 0.18,
          ),
        });
        agedCaptureFlashes.push({
          kind: "capture_ring",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: 0.28,
          color: bounceColor,
        });
        agedBursts.push({
          kind: "glint",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: BURST_SEC.glint,
          seeds: scatter("glint", bounceColor, 6, 1.9),
        });
        break;
      }
      case "bubblePushBlocked": {
        agedNudges.push({
          entityId: event.entityId,
          dir: event.dir,
          ageSec: 0,
          durationSec: PUSH_NUDGE_SEC,
        });
        agedBubbleDeforms.push({
          entityId: event.entityId,
          kind: "blocked",
          dir: event.dir,
          ageSec: 0,
          durationSec: BUBBLE_BLOCKED_DEFORM_SEC,
          intensity: 1,
        });
        const pt = arenaTileToWorld(event.x, event.y, 0.42);
        agedBursts.push({
          kind: "glint",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: BURST_SEC.glint,
          seeds: scatter("glint", MODERN_ENTITY_COLORS.telegraphWarn, 6, 1.6),
        });
        break;
      }
      case "dynamiteDetonated": {
        wildlifeScareSec = startleWildlife(wildlifeScareSec);
        const pt = arenaTileToWorld(event.x, event.y, 0.45);
        agedCaptureFlashes.push({
          kind: "shockwave",
          x: pt.x,
          y: 0.16,
          z: pt.z,
          ageSec: 0,
          durationSec: event.kind === "dynamite_super" ? 0.7 : 0.55,
          size: event.kind === "dynamite_super" ? 2.3 : 1.7,
          color: MODERN_ENTITY_COLORS.blastCore,
        });
        blasts.push({ x: pt.x, z: pt.z, tiles: event.blastTiles, ageSec: 0 });
        agedCaptureFlashes.push({
          kind: "scorch",
          x: pt.x,
          y: 0.03,
          z: pt.z,
          ageSec: 0,
          durationSec: 2.6,
          color: "#FF6A1A",
          size:
            0.75 +
            event.blastTiles.reduce(
              (far, tile) =>
                Math.max(far, Math.hypot(tile.x - event.x, tile.y - event.y)),
              0,
            ),
        });
        agedBursts.push({
          kind: "blast",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: BURST_SEC.blast,
          seeds: scatter(
            "blast",
            MODERN_ENTITY_COLORS.blastCore,
            event.kind === "dynamite_super" ? 14 : 10,
            event.kind === "dynamite_super" ? 4.2 : 3.1,
          ),
        });
        break;
      }
      case "jewelFused": {
        brazierCelebrationSec = 2.4;
        let sumX = 0;
        let sumZ = 0;
        for (const tile of event.tiles) {
          const pt = arenaTileToWorld(tile.x, tile.y, 0.48);
          sumX += pt.x;
          sumZ += pt.z;
          agedBursts.push({
            kind: "fusion",
            x: pt.x,
            y: pt.y,
            z: pt.z,
            ageSec: 0,
            durationSec: BURST_SEC.fusion,
            seeds: scatter("fusion", MODERN_ENTITY_COLORS.jewel, 8, 2.4),
          });
        }
        if (event.tiles.length > 0) {
          const cx = sumX / event.tiles.length;
          const cz = sumZ / event.tiles.length;
          agedCaptureFlashes.push({
            kind: "shockwave",
            x: cx,
            y: 0.18,
            z: cz,
            ageSec: 0,
            durationSec: 0.58,
            color: MODERN_ENTITY_COLORS.jewel,
          });
          if (event.points > 0) {
            agedScorePopups.push({
              x: cx,
              y: 0.9,
              z: cz,
              points: event.points,
              label: `+${event.points.toLocaleString("en-US")} FUSION!`,
              emphasis: "mega",
              color: MODERN_ENTITY_COLORS.jewel,
              ageSec: 0,
              durationSec: 1.0,
            });
          }
        }
        break;
      }
      case "drifterCollected": {
        if (event.pearlCompleted === true) {
          brazierCelebrationSec = 2.4;
        }
        const pt = arenaTileToWorld(event.x, event.y, 0.45);
        agedCaptureFlashes.push({
          kind: "capture_ring",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: 0.3,
          color: MODERN_ENTITY_COLORS.pearlGold,
        });
        if (event.kind === "freeze" || event.pearlCompleted === true) {
          agedCaptureFlashes.push({
            kind: "frost_sweep",
            x: pt.x,
            y: 0.14,
            z: pt.z,
            ageSec: 0,
            durationSec: 0.65,
            color:
              event.kind === "freeze"
                ? MODERN_ENTITY_COLORS.freezeCyan
                : MODERN_ENTITY_COLORS.pearlGold,
          });
        }
        if (event.points > 0 || event.pearlCompleted === true) {
          agedScorePopups.push({
            x: pt.x,
            y: pt.y + 0.38,
            z: pt.z,
            points: event.points,
            ...(event.pearlCompleted === true
              ? { label: "1-UP PEARL!", emphasis: "mega" as const }
              : { emphasis: "normal" as const }),
            color: MODERN_ENTITY_COLORS.pearlGold,
            ageSec: 0,
            durationSec: event.pearlCompleted === true ? 1.0 : 0.65,
          });
        }
        break;
      }
      case "pipDied": {
        const pt = arenaTileToWorld(event.x, event.y, 0.48);
        agedCaptureFlashes.push({
          kind: "white_burst",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: 0.25,
          color: "#FFFFFF",
        });
        agedBursts.push({
          kind: "pop",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: BURST_SEC.pop,
          seeds: scatter(
            "pop",
            MODERN_ENTITY_COLORS.telegraphWarn,
            6,
            2.4,
            SCATTER_STAR_COLORS,
          ),
        });
        break;
      }
      case "currentDeflect": {
        const pt = arenaTileToWorld(event.x, event.y, 0.35);
        agedBursts.push({
          kind: "glint",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: BURST_SEC.glint,
          seeds: scatter("glint", MODERN_ENTITY_COLORS.freezeCyan, 5, 1.7),
        });
        break;
      }
      case "bossDamaged": {
        bossHurtFlashSec = BOSS_HURT_FLASH_SEC;
        const pt = arenaTileToWorld(event.x, event.y, 0.8);
        agedCaptureFlashes.push(
          {
            kind: "white_burst",
            x: pt.x,
            y: pt.y,
            z: pt.z,
            ageSec: 0,
            durationSec: 0.24,
            color: "#FFFFFF",
          },
          {
            kind: "shockwave",
            x: pt.x,
            y: 0.18,
            z: pt.z,
            ageSec: 0,
            durationSec: 0.48,
            color: MODERN_ENTITY_COLORS.krakenGlow,
          },
        );
        agedBursts.push({
          kind: "boss_hit",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: BURST_SEC.boss_hit,
          seeds: scatter("boss_hit", MODERN_ENTITY_COLORS.krakenGlow, 12, 3.4),
        });
        loosePlate = { index: event.hpRemaining, ageSec: 0 };
        // The last hit has bigger news, in the same place.
        if (event.hpRemaining > 0) {
          agedScorePopups.push({
            x: pt.x,
            y: pt.y + 0.75,
            z: pt.z,
            points: 0,
            label: "ARMOR SHATTER!",
            emphasis: "mega",
            color: MODERN_ENTITY_COLORS.krakenGlow,
            ageSec: 0,
            durationSec: 0.92,
          });
        }
        break;
      }
      case "bossPhaseChanged": {
        const boss = currState.arena.boss;
        if (boss !== undefined) {
          const pt = arenaTileToWorld(
            boss.anchorX + (boss.width - 1) * 0.5,
            boss.anchorY + (boss.height - 1) * 0.5,
            1.35,
          );
          agedCaptureFlashes.push({
            kind: "capture_ring",
            x: pt.x,
            y: pt.y,
            z: pt.z,
            ageSec: 0,
            durationSec: 0.36,
            color: MODERN_ENTITY_COLORS.bubbleBounce3,
          });
          agedBursts.push({
            kind: "boss_hit",
            x: pt.x,
            y: pt.y,
            z: pt.z,
            ageSec: 0,
            durationSec: BURST_SEC.boss_hit,
            seeds: scatter(
              "boss_hit",
              MODERN_ENTITY_COLORS.krakenGlow,
              14,
              3.8,
              ["#FFBE2E", "#FF6B2B", "#3C192C", "#FFD23F"],
            ),
          });
        }
        break;
      }
      case "bossDefeated": {
        brazierCelebrationSec = 2.4;
        bossFallSec = 0;
        const boss = currState.arena.boss;
        if (boss !== undefined) {
          const pt = arenaTileToWorld(
            boss.anchorX + (boss.width - 1) * 0.5,
            boss.anchorY + (boss.height - 1) * 0.5,
            1.0,
          );
          agedCaptureFlashes.push({
            kind: "shockwave",
            x: pt.x,
            y: 0.2,
            z: pt.z,
            ageSec: 0,
            durationSec: 0.68,
            color: MODERN_ENTITY_COLORS.pearlGold,
          });
          agedBursts.push({
            kind: "blast",
            x: pt.x,
            y: pt.y,
            z: pt.z,
            ageSec: 0,
            durationSec: BURST_SEC.blast,
            seeds: scatter("blast", MODERN_ENTITY_COLORS.krakenGlow, 18, 4.6),
          });
          agedScorePopups.push({
            x: pt.x,
            y: pt.y + 0.6,
            z: pt.z,
            points: event.score,
            label: "KRAKEN VANQUISHED!",
            emphasis: "mega",
            color: MODERN_ENTITY_COLORS.pearlGold,
            ageSec: 0,
            durationSec: 1.05,
          });
        }
        break;
      }
      case "bossSlam": {
        wildlifeScareSec = startleWildlife(wildlifeScareSec);
        const boss = currState.arena.boss;
        if (boss !== undefined) {
          const pt = arenaTileToWorld(
            boss.anchorX + (boss.width - 1) * 0.5,
            boss.anchorY + (boss.height - 1) * 0.5,
            0.16,
          );
          agedCaptureFlashes.push({
            kind: "shockwave",
            x: pt.x,
            y: pt.y,
            z: pt.z,
            ageSec: 0,
            durationSec: 0.42,
            color: "#FF5A1F",
          });
        }
        break;
      }
      default:
        break;
    }
  }

  const { lamps, woken } =
    reset || suppressMotion
      ? { lamps: restingLamps(currState.bonusMultiplier), woken: [] }
      : advanceShrineLamps(prev.lamps, currState.bonusMultiplier, safeDt);
  for (const index of woken) {
    const at = SANCTUARY_BRAZIER_COORDS[index];
    if (at !== undefined) {
      agedBursts.push({
        kind: "fusion",
        x: at.x,
        y: at.y + 0.85,
        z: at.z,
        ageSec: 0,
        durationSec: 1.2,
        seeds: scatter("fusion", MODERN_ENTITY_COLORS.pearlGold, 14, 3.4),
      });
    }
  }

  let gaspSec =
    reset || suppressMotion || prev.gaspSec === null
      ? null
      : prev.gaspSec + safeDt;
  if (gaspSec !== null && gaspSec >= GASP_SEC) {
    gaspSec = null;
  }
  const trappedIds = new Set(
    currState.arena.enemies
      .filter((enemy) => enemy.state === "trapped")
      .map((enemy) => enemy.entityId),
  );
  const dizzy =
    reset || suppressMotion
      ? []
      : prev.dizzy
          .map((d) => ({ ...d, ageSec: d.ageSec + safeDt }))
          .filter((d) => d.ageSec < DIZZY_SEC && trappedIds.has(d.entityId));
  for (const callout of suppressMotion ? [] : (frame.callouts ?? [])) {
    const at = arenaTileToWorld(callout.x, callout.y, 0.5);
    const isCloseCall = callout.kind === "close_call";
    agedScorePopups.push({
      ...at,
      // High enough to leave the view on the one it is about.
      y: at.y + 1.15,
      points: 0,
      label: isCloseCall
        ? "CLOSE CALL!"
        : callout.ownGoal
          ? "OWN GOAL!"
          : "FRIENDLY FIRE!",
      emphasis: "combo",
      color: isCloseCall
        ? MODERN_ENTITY_COLORS.freezeCyan
        : MODERN_ENTITY_COLORS.inkTrap,
      ageSec: 0,
      durationSec: 0.95,
    });
    if (isCloseCall) {
      gaspSec = 0;
      agedBursts.push({
        // Only air: splinters would look like a broken Bubble.
        kind: "glint",
        ...at,
        ageSec: 0,
        durationSec: 0.8,
        seeds: scatter("glint", MODERN_ENTITY_COLORS.bubbleClear, 14, 3.2),
      });
    } else {
      dizzy.push({ entityId: callout.entityId, ageSec: 0 });
    }
  }

  let reefPulses = suppressMotion
    ? []
    : advanceReefPulses(reset ? [] : prev.reefPulses, events, safeDt);
  let partySec: number | null = null;
  if (
    !suppressMotion &&
    (currState.phase === "level_clear" || currState.phase === "run_won")
  ) {
    const before = reset ? null : prev.partySec;
    partySec = before === null ? 0 : before + safeDt;
    const beat = Math.floor(partySec / PARTY_BEAT_SEC);
    if (before === null || Math.floor(before / PARTY_BEAT_SEC) !== beat) {
      const { pip } = currState.arena;
      const at = arenaTileToWorld(pip.x, pip.y, 0.5);
      reefPulses = [partyPulse(at.x, at.z, beat), ...reefPulses].slice(
        0,
        MAX_REEF_PULSES,
      );
      const colors = SCATTER_STAR_COLORS;
      // The lamps take turns, so the sky over the Arena is never empty.
      const lamps = SANCTUARY_BRAZIER_COORDS.filter(
        (_, i) => i % 2 === beat % 2,
      );
      for (const lamp of [...lamps, { x: at.x, z: at.z }]) {
        agedBursts.push({
          kind: "fusion",
          x: lamp.x,
          y: 0.9,
          z: lamp.z,
          ageSec: 0,
          durationSec: 1.5,
          seeds: scatter("fusion", colors[0], 12, 3.2, colors),
        });
      }
    }
  }

  return {
    levelId: currState.levelId,
    lastTick: currState.tick,
    elapsedSec: suppressMotion ? 0 : reset ? safeDt : prev.elapsedSec + safeDt,
    nudges: agedNudges,
    bubbleDeforms: agedBubbleDeforms,
    bursts: agedBursts,
    captureFlashes: agedCaptureFlashes,
    scorePopups: agedScorePopups,
    bossHurtFlashSec,
    bossFallSec:
      bossFallSec !== null && bossFallSec < BOSS_FALL_SEC ? bossFallSec : null,
    bossShielded,
    loosePlate:
      loosePlate !== null && loosePlate.ageSec < LOOSE_PLATE_SEC
        ? loosePlate
        : null,
    lamps,
    brazierCelebrationSec,
    wildlifeScareSec,
    reefPulses,
    partySec,
    blasts,
    knockouts: suppressMotion
      ? []
      : advanceKnockouts(reset ? [] : prev.knockouts, events, safeDt),
    cheer,
    gaspSec,
    dizzy,
  };
}

function interpolateCoord(
  prevX: number | undefined,
  prevY: number | undefined,
  currX: number,
  currY: number,
  alpha: number,
  interpolate: boolean,
): { readonly x: number; readonly y: number } {
  if (
    !interpolate ||
    prevX === undefined ||
    prevY === undefined ||
    Math.abs(currX - prevX) + Math.abs(currY - prevY) > TELEPORT_SNAP_THRESHOLD
  ) {
    return { x: currX, y: currY };
  }
  const t = clampAlpha(alpha);
  return {
    x: prevX + (currX - prevX) * t,
    y: prevY + (currY - prevY) * t,
  };
}

function bubbleKindToModelId(kind: BubbleKind): PlannedBubble3d["modelId"] {
  switch (kind) {
    case "clear":
      return "bubble_clear";
    case "bounce1":
      return "bubble_bounce_1";
    case "bounce2":
      return "bubble_bounce_2";
    case "bounce3":
      return "bubble_bounce_3";
    case "dynamite_std":
      return "dynamite_std";
    case "dynamite_super":
      return "dynamite_super";
    case "jewel":
      return "jewel";
  }
}

function enemyArchetypeToModelId(
  archetype: EnemyArchetype,
): PlannedEnemy3d["modelId"] {
  switch (archetype) {
    case "urchin":
      return "drift_urchin";
    case "crab":
      return "pinch_crab";
    case "squid":
      return "ink_squid";
    case "jelly":
      return "volt_jelly";
  }
}

interface ArenaTilesAndWalls {
  readonly floorTiles: readonly PlannedTile3d[];
  readonly outerWalls: readonly PlannedTile3d[];
  readonly innerWalls: readonly PlannedTile3d[];
  readonly calderaCenter: { readonly x: number; readonly z: number } | null;
}

const arenaTilesCache = new WeakMap<
  readonly (readonly boolean[])[],
  Map<string, ArenaTilesAndWalls>
>();

function computeArenaTilesAndWalls(
  state: Readonly<RunState>,
): ArenaTilesAndWalls {
  const floorTiles: PlannedTile3d[] = [];
  const outerWalls: PlannedTile3d[] = [];
  const innerWalls: PlannedTile3d[] = [];
  const boss = state.arena.boss;
  const calderaCenter =
    boss !== undefined
      ? (() => {
          const c = arenaTileToWorld(
            boss.anchorX + (boss.width - 1) * 0.5,
            boss.anchorY + (boss.height - 1) * 0.5,
            0,
          );
          return { x: c.x, z: c.z };
        })()
      : null;

  for (let iy = -1; iy <= ARENA_HEIGHT; iy += 1) {
    for (let ix = -1; ix <= ARENA_WIDTH; ix += 1) {
      const world = arenaTileToWorld(ix, iy, 0);
      const isOuter =
        ix < 0 || ix >= ARENA_WIDTH || iy < 0 || iy >= ARENA_HEIGHT;
      if (isOuter) {
        outerWalls.push({ x: world.x, y: 0, z: world.z, checker: 0 });
        continue;
      }

      if (state.arena.walls[iy]?.[ix] === true) {
        innerWalls.push({ x: world.x, y: 0, z: world.z, checker: 0 });
      } else if (
        boss === undefined ||
        ix < boss.anchorX ||
        ix >= boss.anchorX + boss.width ||
        iy < boss.anchorY ||
        iy >= boss.anchorY + boss.height
      ) {
        floorTiles.push({
          x: world.x,
          y: 0,
          z: world.z,
          checker: ((ix + iy) & 1) as 0 | 1,
        });
      }
    }
  }

  return { floorTiles, outerWalls, innerWalls, calderaCenter };
}

function planArenaTilesAndWalls(state: Readonly<RunState>): ArenaTilesAndWalls {
  const { walls, boss } = state.arena;
  const bossKey =
    boss === undefined
      ? "none"
      : `${String(boss.anchorX)},${String(boss.anchorY)},${String(boss.width)},${String(boss.height)}`;
  let byBoss = arenaTilesCache.get(walls);
  if (byBoss === undefined) {
    byBoss = new Map<string, ArenaTilesAndWalls>();
    arenaTilesCache.set(walls, byBoss);
  }
  const cached = byBoss.get(bossKey);
  if (cached !== undefined) {
    return cached;
  }
  const computed = computeArenaTilesAndWalls(state);
  byBoss.set(bossKey, computed);
  return computed;
}

function planCurrents3d(state: Readonly<RunState>): PlannedCurrent3d[] {
  const { currentGrid } = state.arena;
  if (currentGrid === undefined) {
    return [];
  }
  const currents: PlannedCurrent3d[] = [];
  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    const row = currentGrid[y];
    if (row === undefined) {
      continue;
    }
    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      const dir = row[x];
      if (dir === null || dir === undefined) {
        continue;
      }
      const world = arenaTileToWorld(x, y, 0.03);
      currents.push({
        x: world.x,
        y: world.y,
        z: world.z,
        yaw: yawForCardinalDir(dir),
      });
    }
  }
  return currents;
}

function planSpawners3d(
  state: Readonly<RunState>,
  vfx: ModernVfxState,
  reducedMotion: boolean,
): PlannedSpawner3d[] {
  const level = state.levels[state.levelIndex];
  if (level?.mode !== "showcase" || level.boss === undefined) {
    return [];
  }
  // Spawners stop refilling once the Abyssal Kraken is defeated.
  if ((state.arena.boss?.hp ?? 0) <= 0) {
    return [];
  }
  const pulse = reducedMotion
    ? 0.5
    : 0.5 + 0.5 * Math.sin(vfx.elapsedSec * 3.5);
  return level.boss.ammoSpawners.map((coord) => {
    const world = arenaTileToWorld(coord.x, coord.y, 0.02);
    return { x: world.x, y: world.y, z: world.z, pulse };
  });
}

function planFloorTelegraphs3d(
  state: Readonly<RunState>,
  reducedMotion: boolean,
): PlannedFloorTelegraph3d[] {
  const { arena, tick } = state;
  const telegraphs: PlannedFloorTelegraph3d[] = [];

  const pushBlast = (bubble: RestingBubble | SlidingBubble): void => {
    if (
      !isDynamiteKind(bubble.kind) ||
      bubble.fuseTicksRemaining === undefined ||
      bubble.fuseTicksRemaining > DYNAMITE_TELEGRAPH_TICKS
    ) {
      return;
    }
    const urgent = bubble.fuseTicksRemaining <= 10;
    const pulseOn = reducedMotion
      ? true
      : Math.floor(tick / (urgent ? 3 : 5)) % 2 === 0;
    const color =
      urgent || pulseOn
        ? MODERN_ENTITY_COLORS.telegraphDanger
        : MODERN_ENTITY_COLORS.telegraphWarn;
    const opacity = urgent ? 0.65 : pulseOn ? 0.5 : 0.25;
    for (const tile of computeBlastTiles(
      arena.walls,
      Math.round(bubble.x),
      Math.round(bubble.y),
      bubble.kind,
    )) {
      const pt = arenaTileToWorld(tile.x, tile.y, 0.045);
      telegraphs.push({
        kind: "blast",
        x: pt.x,
        y: pt.y,
        z: pt.z,
        color,
        opacity,
      });
    }
  };

  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      const b = arena.bubbles.resting[y]?.[x] ?? null;
      if (b !== null) {
        pushBlast(b);
      }
    }
  }
  for (const s of arena.bubbles.sliding) {
    pushBlast(s);
  }

  for (const enemy of arena.enemies) {
    if (enemy.state !== "active" || enemy.telegraphKind === undefined) {
      continue;
    }
    if (enemy.telegraphKind === "push" && enemy.pushTarget !== undefined) {
      const pt = arenaTileToWorld(enemy.pushTarget.x, enemy.pushTarget.y, 0.04);
      telegraphs.push({
        kind: "push_target",
        x: pt.x,
        y: pt.y,
        z: pt.z,
        color: MODERN_ENTITY_COLORS.telegraphWarn,
        opacity: 0.55,
      });
    } else if (enemy.telegraphKind === "spit") {
      const delta = DIR_DELTA[enemy.dir];
      const sx = Math.round(enemy.x);
      const sy = Math.round(enemy.y);
      const activeBoss =
        arena.boss !== undefined && arena.boss.hp > 0 ? arena.boss : undefined;
      for (let step = 1; step <= SQUID_SPIT_LOS_MAX; step += 1) {
        const tx = sx + delta.x * step;
        const ty = sy + delta.y * step;
        if (
          !inBounds(tx, ty) ||
          !isWalkableCell(
            arena.walls,
            arena.bubbles.resting,
            tx,
            ty,
            activeBoss,
          )
        ) {
          break;
        }
        const pt = arenaTileToWorld(tx, ty, 0.04);
        telegraphs.push({
          kind: "spit_lane",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          color: MODERN_ENTITY_COLORS.inkTrap,
          opacity: 0.4,
        });
      }
    }
  }

  const boss = arena.boss;
  const level = state.levels[state.levelIndex];
  const bossCfg = level?.mode === "showcase" ? level.boss : undefined;
  if (
    boss !== undefined &&
    boss.hp > 0 &&
    bossCfg !== undefined &&
    boss.slamState.status !== "idle"
  ) {
    const isStriking = boss.slamState.status === "striking";
    const urgent = !isStriking && boss.slamState.ticksRemaining <= 15;
    const color =
      isStriking || urgent
        ? MODERN_ENTITY_COLORS.telegraphDanger
        : MODERN_ENTITY_COLORS.telegraphWarn;
    const opacity = isStriking ? 0.72 : urgent ? 0.58 : 0.4;
    for (const laneId of boss.slamState.activeLanes) {
      for (const tile of bossCfg.slamLanes[laneId]) {
        const pt = arenaTileToWorld(tile.x, tile.y, 0.045);
        telegraphs.push({
          kind: isStriking ? "tentacle_slam" : "tentacle_telegraph",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          color,
          opacity,
        });
      }
    }
  }

  return telegraphs;
}

function hasAdjacentRestingJewel(
  resting: readonly (readonly (RestingBubble | null)[])[],
  x: number,
  y: number,
): boolean {
  for (const offset of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const nx = x + offset[0];
    const ny = y + offset[1];
    if (resting[ny]?.[nx]?.kind === "jewel") {
      return true;
    }
  }
  return false;
}

function planBubbles3d(
  frame: RenderFrame,
  vfx: ModernVfxState,
  options: ResolvedRendererOptions,
  interpolate: boolean,
): PlannedBubble3d[] {
  const { prevState, currState, alpha } = frame;
  const prevPositions = collectBubblePositions(prevState);
  const fastForward = (frame.simSpeedMultiplier ?? 1) > 1;
  const suppressMotion = options.reducedMotion || fastForward;

  const nudgesById = new Map<number, ActiveBubbleNudge3d>();
  for (const nudge of vfx.nudges) {
    nudgesById.set(nudge.entityId, nudge);
  }
  const deformsById = new Map<number, ActiveBubbleDeform3d>();
  for (const deform of vfx.bubbleDeforms) {
    deformsById.set(deform.entityId, deform);
  }

  const bubbles: PlannedBubble3d[] = [];

  const getBubbleColor = (
    kind: BubbleKind,
    remainingBounces: number,
  ): string => {
    if (kind === "dynamite_std") {
      return MODERN_ENTITY_COLORS.dynamiteStd;
    }
    if (kind === "dynamite_super") {
      return MODERN_ENTITY_COLORS.dynamiteSuper;
    }
    if (kind === "jewel") {
      return MODERN_ENTITY_COLORS.jewel;
    }
    if (kind === "clear") {
      return MODERN_ENTITY_COLORS.bubbleClear;
    }
    return getModernBounceColor(remainingBounces);
  };

  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      const bubble = currState.arena.bubbles.resting[y]?.[x] ?? null;
      if (bubble === null) {
        continue;
      }
      const nudge = nudgesById.get(bubble.entityId);
      const deform = deformsById.get(bubble.entityId);
      let nudgeX = 0;
      let nudgeY = 0;
      if (nudge !== undefined && !suppressMotion) {
        const delta = DIR_DELTA[nudge.dir];
        const mag =
          Math.sin((nudge.ageSec / nudge.durationSec) * Math.PI) * 0.12;
        nudgeX = delta.x * mag;
        nudgeY = delta.y * mag;
      }
      const world = arenaTileToWorld(x + nudgeX, y + nudgeY, 0);
      const fuseLit = bubble.fuseTicksRemaining !== undefined;
      const fuseUrgency =
        bubble.fuseTicksRemaining !== undefined
          ? Math.max(
              0,
              Math.min(
                1,
                1 -
                  bubble.fuseTicksRemaining / currState.rules.dynamiteFuseTicks,
              ),
            )
          : 0;
      const fuseFinalUrgency =
        bubble.fuseTicksRemaining !== undefined &&
        bubble.fuseTicksRemaining <= DYNAMITE_TELEGRAPH_TICKS
          ? Math.max(
              0,
              Math.min(
                1,
                (DYNAMITE_TELEGRAPH_TICKS - bubble.fuseTicksRemaining) /
                  DYNAMITE_TELEGRAPH_TICKS,
              ),
            )
          : 0;
      const basePulse =
        fuseLit && !suppressMotion
          ? 1 +
            fuseFinalUrgency * 0.08 +
            Math.sin(
              vfx.elapsedSec * (10 + fuseUrgency * 16 + fuseFinalUrgency * 14),
            ) *
              (0.06 + fuseFinalUrgency * 0.08)
          : 1;

      let scaleX = basePulse;
      let scaleY = basePulse;
      let scaleZ = basePulse;
      if (deform !== undefined && !suppressMotion) {
        const p = deform.ageSec / Math.max(0.01, deform.durationSec);
        const damped = Math.sin(p * Math.PI * 2.5) * (1 - p);
        const squash = damped * 0.18 * deform.intensity;
        if (deform.dir === "left" || deform.dir === "right") {
          scaleX *= 1 - squash;
          scaleY *= 1 + squash * 0.55;
          scaleZ *= 1 + squash * 0.55;
        } else {
          scaleZ *= 1 - squash;
          scaleX *= 1 + squash * 0.55;
          scaleY *= 1 + squash * 0.55;
        }
      }

      const initBounces = initialBouncesForKind(bubble.kind);
      const bouncePipCount =
        bubble.kind === "bounce1" ||
        bubble.kind === "bounce2" ||
        bubble.kind === "bounce3"
          ? initBounces
          : 0;

      bubbles.push({
        entityId: bubble.entityId,
        modelId: bubbleKindToModelId(bubble.kind),
        x: world.x,
        y: world.y,
        z: world.z,
        scale: (scaleX + scaleY + scaleZ) / 3,
        scaleX,
        scaleY,
        scaleZ,
        yaw:
          bubble.kind === "jewel" && !suppressMotion
            ? vfx.elapsedSec * 1.1 + bubble.entityId * 0.3
            : 0,
        color: getBubbleColor(bubble.kind, initBounces),
        remainingBounces: initBounces,
        bouncePipCount,
        isSliding: false,
        isInstancedClear:
          bubble.kind === "clear" &&
          nudge === undefined &&
          deform === undefined,
        fuseLit,
        fuseUrgency,
        fuseFinalUrgency,
        adjacentJewelLink:
          bubble.kind === "jewel"
            ? hasAdjacentRestingJewel(currState.arena.bubbles.resting, x, y)
            : false,
      });
    }
  }

  const sliding = [...currState.arena.bubbles.sliding].sort(
    (a, b) => a.entityId - b.entityId,
  );
  for (const bubble of sliding) {
    const prev = prevPositions.get(bubble.entityId);
    const interp = interpolateCoord(
      prev?.x,
      prev?.y,
      bubble.x,
      bubble.y,
      alpha,
      interpolate,
    );
    const world = arenaTileToWorld(interp.x, interp.y, 0.03);
    const fuseLit = bubble.fuseTicksRemaining !== undefined;
    const fuseUrgency =
      bubble.fuseTicksRemaining !== undefined
        ? Math.max(
            0,
            Math.min(
              1,
              1 - bubble.fuseTicksRemaining / currState.rules.dynamiteFuseTicks,
            ),
          )
        : 0;
    const fuseFinalUrgency =
      bubble.fuseTicksRemaining !== undefined &&
      bubble.fuseTicksRemaining <= DYNAMITE_TELEGRAPH_TICKS
        ? Math.max(
            0,
            Math.min(
              1,
              (DYNAMITE_TELEGRAPH_TICKS - bubble.fuseTicksRemaining) /
                DYNAMITE_TELEGRAPH_TICKS,
            ),
          )
        : 0;
    const bouncePipCount =
      bubble.kind === "bounce1" ||
      bubble.kind === "bounce2" ||
      bubble.kind === "bounce3"
        ? bubble.remainingBounces <= 0
          ? -1
          : Math.min(3, bubble.remainingBounces)
        : 0;

    const baseScale =
      fuseLit && !suppressMotion ? 1.04 + fuseFinalUrgency * 0.08 : 1;
    // Local +Z faces slide direction via yawForCardinalDir(bubble.dir).
    let scaleX = suppressMotion ? 1 : baseScale * 0.945;
    let scaleY = suppressMotion ? 1 : baseScale * 0.945;
    let scaleZ = suppressMotion ? 1 : baseScale * 1.12;

    const deform = deformsById.get(bubble.entityId);
    if (deform !== undefined && !suppressMotion) {
      const p = deform.ageSec / Math.max(0.01, deform.durationSec);
      const wave = Math.sin(p * Math.PI * 3) * (1 - p);
      const squash = wave * 0.24 * deform.intensity;
      scaleZ *= 1 - squash;
      scaleX *= 1 + squash * 0.58;
      scaleY *= 1 + squash * 0.58;
    }

    bubbles.push({
      entityId: bubble.entityId,
      modelId: bubbleKindToModelId(bubble.kind),
      x: world.x,
      y: world.y,
      z: world.z,
      scale: (scaleX + scaleY + scaleZ) / 3,
      scaleX,
      scaleY,
      scaleZ,
      yaw: yawForCardinalDir(bubble.dir),
      color: getBubbleColor(bubble.kind, bubble.remainingBounces),
      remainingBounces: bubble.remainingBounces,
      bouncePipCount,
      isSliding: true,
      isInstancedClear: false,
      fuseLit,
      fuseUrgency,
      fuseFinalUrgency,
      adjacentJewelLink: false,
    });
  }

  return bubbles;
}

/** Pip's hop behind the Title Screen. Every third one comes with a spin. */
function greetingAt(elapsedSec: number): ActiveCheer3d | null {
  const since = elapsedSec - GREETING_FIRST_SEC;
  if (since < 0) {
    return null;
  }
  const ageSec = since % GREETING_EVERY_SEC;
  const turn = Math.floor(since / GREETING_EVERY_SEC);
  return ageSec < GREETING_SEC
    ? { ageSec, durationSec: GREETING_SEC, spins: turn % 3 === 2 ? 1 : 0 }
    : null;
}

function planGhost3d({ ghost }: RenderFrame): PlannedGhost3d | null {
  if (ghost === undefined) {
    return null;
  }
  const { x, z } = arenaTileToWorld(ghost.x, ghost.y, 0);
  return {
    x,
    z,
    yaw: yawForCardinalDir(ghost.facing),
    moving: ghost.moving,
    opacity: ghost.opacity,
    byAgent: ghost.byAgent,
  };
}

function planPip3d(
  frame: RenderFrame,
  vfx: ModernVfxState,
  options: ResolvedRendererOptions,
  interpolate: boolean,
): PlannedPip3d {
  const { prevState, currState, alpha, events } = frame;
  const { pip } = currState.arena;
  const prevPip = prevState.arena.pip;
  const { rules, tick } = currState;

  const pos = interpolateCoord(
    prevPip.x,
    prevPip.y,
    pip.x,
    pip.y,
    alpha,
    interpolate,
  );
  const world = arenaTileToWorld(pos.x, pos.y, 0);

  if (currState.phase === "player_dying" || !pip.alive) {
    const progress =
      1 -
      Math.max(0, currState.phaseTicksRemaining) /
        Math.max(1, rules.playerDyingTicks);
    return {
      x: world.x,
      y:
        world.y +
        (options.reducedMotion ? 0 : Math.sin(progress * Math.PI) * 0.35),
      z: world.z,
      yaw: yawForCardinalDir(pip.facing),
      animState: "dying",
      animPhase: progress,
      scale: Math.max(0.25, 1 - progress * 0.75),
      alpha: 1,
      statusColor: null,
      isInvisible: false,
      celebrating: false,
      cheer: 0,
      gasp: 0,
    };
  }

  const pushedRecently =
    pip.pushCooldownTicks > Math.max(0, rules.pushCooldownTicks - 5);
  const movedRecently =
    events.some((e) => e.type === "pipMoved") ||
    Math.abs(pip.x - prevPip.x) + Math.abs(pip.y - prevPip.y) > EPS;

  const animState: PlannedPip3d["animState"] = pushedRecently
    ? "push"
    : movedRecently
      ? "move"
      : "idle";

  let drawAlpha = 1;
  let statusColor: string | null = null;
  if (pip.invisTicks > 0) {
    statusColor = MODERN_ENTITY_COLORS.invisViolet;
    const warning = pip.invisTicks <= rules.invisWarningTicks;
    if (options.reducedMotion) {
      drawAlpha = 0.55;
    } else if (warning) {
      drawAlpha = Math.floor(tick / 6) % 2 === 0 ? 0.45 : 0.85;
    } else {
      drawAlpha = 0.45;
    }
  } else if (pip.invulnTicks > 0) {
    statusColor = MODERN_ENTITY_COLORS.pipBody;
    drawAlpha = options.reducedMotion
      ? 0.85
      : Math.floor(tick / 4) % 2 === 0
        ? 0.55
        : 1;
  }

  // On the Title Screen, Pip looks out at the player and hops now and then.
  const greets = frame.openingShot === true;
  const act = greets ? greetingAt(vfx.elapsedSec) : vfx.cheer;
  const cheerAge = act === null ? 0 : act.ageSec;
  const cheerPart =
    act === null || options.reducedMotion ? 1 : cheerAge / act.durationSec;
  const cheer = Math.min(1, (1 - cheerPart) * 2.5);
  const gasp =
    vfx.gaspSec === null || options.reducedMotion
      ? 0
      : Math.min(1, (1 - vfx.gaspSec / GASP_SEC) * 2);
  // Two quick hops and a spin, but never away from the tile that Pip stands on.
  const hop =
    cheer *
    Math.abs(Math.sin(cheerAge * 10.5)) *
    (animState === "idle" ? 0.34 : 0.16);
  const spin =
    act === null ? 0 : act.spins * Math.PI * 2 * (1 - (1 - cheerPart) ** 2);

  return {
    x: world.x,
    // A fright is one jump.
    y:
      world.y +
      Math.max(
        hop,
        vfx.gaspSec === null
          ? 0
          : gasp * 0.3 * Math.max(0, Math.sin(vfx.gaspSec * 11)),
      ),
    z: world.z,
    yaw: yawForCardinalDir(greets ? "down" : pip.facing) + spin,
    animState,
    animPhase: options.reducedMotion ? 0 : vfx.elapsedSec,
    scale: pushedRecently && !options.reducedMotion ? 1.08 : 1,
    alpha: drawAlpha,
    statusColor,
    isInvisible: pip.invisTicks > 0,
    celebrating:
      currState.phase === "level_clear" || currState.phase === "run_won",
    cheer,
    gasp,
  };
}

function planEnemies3d(
  frame: RenderFrame,
  vfx: ModernVfxState,
  options: ResolvedRendererOptions,
  interpolate: boolean,
): PlannedEnemy3d[] {
  const { prevState, currState, alpha } = frame;
  const prevById = new Map(
    prevState.arena.enemies.map((e) => [e.entityId, e] as const),
  );
  const enemies = [...currState.arena.enemies]
    .filter(
      (e): e is EnemyState & { state: "incubating" | "active" | "trapped" } =>
        e.state !== "eliminated",
    )
    .sort((a, b) => a.entityId - b.entityId);

  return enemies.map((enemy) => {
    const prev = prevById.get(enemy.entityId);
    const pos = interpolateCoord(
      prev?.x,
      prev?.y,
      enemy.x,
      enemy.y,
      alpha,
      interpolate && enemy.state === "active",
    );
    const trappedWarning =
      enemy.state === "trapped" &&
      enemy.stateTicks <= currState.rules.trappedWarningTicks;
    const wobbleX =
      trappedWarning && !options.reducedMotion
        ? Math.sin(vfx.elapsedSec * 42) * 0.06
        : 0;
    const world = arenaTileToWorld(pos.x + wobbleX, pos.y, 0);

    const incProgress =
      enemy.state === "incubating"
        ? Math.max(
            0.35,
            1 - enemy.stateTicks / Math.max(1, currState.rules.incubationTicks),
          )
        : 1;

    return {
      entityId: enemy.entityId,
      archetype: enemy.archetype,
      modelId: enemyArchetypeToModelId(enemy.archetype),
      lifecycle: enemy.state,
      x: world.x,
      y: world.y,
      z: world.z,
      yaw: yawForCardinalDir(enemy.dir),
      scale: incProgress,
      animPhase: options.reducedMotion
        ? 0
        : vfx.elapsedSec + enemy.entityId * 0.4,
      trappedWarning,
      telegraphKind: enemy.telegraphKind ?? null,
      telegraphIntensity:
        enemy.telegraphKind !== undefined
          ? options.reducedMotion
            ? 0.85
            : 0.65 + 0.35 * Math.sin(vfx.elapsedSec * 14)
          : 0,
      dread:
        enemy.state === "active" && !options.reducedMotion
          ? enemyDread(enemy, currState)
          : 0,
    };
  });
}

/** Crushed Enemies leave with style. They are only for show. */
function planKnockedOutEnemies3d(vfx: ModernVfxState): PlannedEnemy3d[] {
  return vfx.knockouts.map((knockout) => {
    const pose = planKnockout(knockout);
    return {
      entityId: knockout.entityId,
      archetype: knockout.archetype,
      modelId: enemyArchetypeToModelId(knockout.archetype),
      lifecycle: "eliminated",
      x: pose.x,
      y: pose.y,
      z: pose.z,
      yaw: 0,
      scale: pose.scale,
      animPhase: vfx.elapsedSec,
      trappedWarning: false,
      telegraphKind: null,
      telegraphIntensity: 0,
      dread: 1,
      knockout: { squash: pose.squash, tumble: pose.tumble },
    };
  });
}

function planInkTraps3d(
  frame: RenderFrame,
  vfx: ModernVfxState,
  options: ResolvedRendererOptions,
  interpolate: boolean,
): PlannedInkTrap3d[] {
  const { prevState, currState, alpha } = frame;
  const prevById = new Map(
    prevState.arena.inkTraps.map((t) => [t.entityId, t] as const),
  );
  return [...currState.arena.inkTraps]
    .sort((a, b) => a.entityId - b.entityId)
    .map((trap) => {
      const prev = prevById.get(trap.entityId);
      const pos = interpolateCoord(
        prev?.x,
        prev?.y,
        trap.x,
        trap.y,
        alpha,
        interpolate,
      );
      const world = arenaTileToWorld(pos.x, pos.y, 0.25);
      return {
        entityId: trap.entityId,
        x: world.x,
        y: world.y,
        z: world.z,
        yaw: yawForCardinalDir(trap.dir),
        spinRad: options.reducedMotion ? 0 : vfx.elapsedSec * 5.0,
        hasBounced: trap.hasBounced,
      };
    });
}

function planDrifters3d(
  frame: RenderFrame,
  vfx: ModernVfxState,
  options: ResolvedRendererOptions,
  interpolate: boolean,
): PlannedDrifter3d[] {
  const { prevState, currState, alpha } = frame;
  const prevById = new Map(
    prevState.arena.drifters.map((d) => [d.entityId, d] as const),
  );
  return [...currState.arena.drifters]
    .sort((a, b) => a.entityId - b.entityId)
    .map((drifter) => {
      const prev = prevById.get(drifter.entityId);
      const pos = interpolateCoord(
        prev?.x,
        prev?.y,
        drifter.x,
        drifter.y,
        alpha,
        interpolate,
      );
      const bob = options.reducedMotion
        ? 0.15
        : 0.15 + Math.sin(vfx.elapsedSec * 3.2 + drifter.entityId) * 0.08;
      const world = arenaTileToWorld(pos.x, pos.y, bob);
      return {
        entityId: drifter.entityId,
        modelId:
          drifter.kind === "pearl"
            ? "drifter_pearl"
            : drifter.kind === "freeze"
              ? "drifter_freeze"
              : "drifter_invis",
        letter: drifter.kind === "pearl" ? drifter.letter : null,
        x: world.x,
        y: world.y,
        z: world.z,
        spinRad: options.reducedMotion ? 0 : vfx.elapsedSec * 1.4,
      };
    });
}

function planBoss3d(
  state: Readonly<RunState>,
  vfx: ModernVfxState,
  options: ResolvedRendererOptions,
): PlannedBoss3d | null {
  const { boss } = state.arena;
  // A beaten Kraken is only there while it goes down.
  const fallSec = boss?.hp === 0 ? vfx.bossFallSec : null;
  if (boss === undefined || (boss.hp <= 0 && fallSec === null)) {
    return null;
  }
  const world = arenaTileToWorld(
    boss.anchorX + (boss.width - 1) * 0.5,
    boss.anchorY + (boss.height - 1) * 0.5,
    0,
  );
  const level = state.levels[state.levelIndex];
  const hurtFlash = vfx.bossHurtFlashSec > 0;
  const presence = fallSec === null ? 1 : planKrakenFall(fallSec).presence;
  return {
    x: world.x,
    y: world.y,
    z: world.z,
    hp: boss.hp,
    maxHp: boss.maxHp,
    phase: boss.phase,
    shielded: boss.shieldTicks > 0,
    // The clock stands still when motion is off.
    shieldScale:
      vfx.elapsedSec === 0
        ? 1
        : planShieldScale(
            boss.shieldTicks,
            level?.mode === "showcase"
              ? (level.boss?.shieldTicks ?? boss.shieldTicks)
              : boss.shieldTicks,
            vfx.elapsedSec,
          ),
    hurtFlash,
    heat: planKrakenHeat(
      boss.phase,
      options.reducedMotion ? 0 : vfx.elapsedSec,
      hurtFlash || fallSec !== null,
    ),
    fallSec,
    presence,
    loosePlate: vfx.loosePlate,
    animPhase: options.reducedMotion ? 0 : vfx.elapsedSec,
  };
}

function planTentacles3d(state: Readonly<RunState>): PlannedTentacle3d[] {
  const { boss } = state.arena;
  const level = state.levels[state.levelIndex];
  const bossCfg = level?.mode === "showcase" ? level.boss : undefined;
  if (
    boss === undefined ||
    boss.hp <= 0 ||
    bossCfg === undefined ||
    boss.slamState.status === "idle"
  ) {
    return [];
  }
  const status = boss.slamState.status;
  const scaleY =
    status === "striking"
      ? 1.0
      : Math.max(0.25, 0.45 - (boss.slamState.ticksRemaining / 60) * 0.2);

  const tentacles: PlannedTentacle3d[] = [];
  for (const laneId of boss.slamState.activeLanes) {
    for (const tile of bossCfg.slamLanes[laneId]) {
      const world = arenaTileToWorld(tile.x, tile.y, 0);
      tentacles.push({
        x: world.x,
        y: world.y,
        z: world.z,
        status,
        scaleY,
      });
    }
  }
  return tentacles;
}

function planExplosions3d(state: Readonly<RunState>): PlannedExplosion3d[] {
  const total = Math.max(1, state.rules.blastLethalTicks);
  return state.arena.explosions.map((tile) => {
    const world = arenaTileToWorld(tile.x, tile.y, 0.42);
    const progress = 1 - tile.ticksRemaining / total;
    const scale = 0.55 + Math.sin(Math.min(1, progress) * Math.PI) * 0.65;
    return {
      x: world.x,
      y: world.y,
      z: world.z,
      scale,
      isCore: tile.isCore,
      color: tile.isCore
        ? MODERN_ENTITY_COLORS.blastCore
        : MODERN_ENTITY_COLORS.blastOuter,
    };
  });
}

/** Seconds that a blast kills for. */
function blastLethalSec(state: Readonly<RunState>): number {
  return Math.max(1, state.rules.blastLethalTicks) / 60;
}

/** Tiles that kill right now, as `y * ARENA_WIDTH + x`. */
function burningTiles(state: Readonly<RunState>): Set<number> {
  return new Set(state.arena.explosions.map((t) => t.y * ARENA_WIDTH + t.x));
}

function planPuffs3d(
  state: Readonly<RunState>,
  vfx: ModernVfxState,
  suppressMotion: boolean,
): PlannedPuff3d[] {
  const lethalSec = blastLethalSec(state);
  const cores = state.arena.explosions.filter((tile) => tile.isCore);
  const fire = state.arena.explosions.flatMap((tile) => {
    const at = arenaTileToWorld(tile.x, tile.y);
    const distance = cores.reduce(
      (near, core) =>
        Math.min(near, Math.hypot(core.x - tile.x, core.y - tile.y)),
      cores.length > 0 ? Infinity : 1,
    );
    const ageSec = lethalSec - tile.ticksRemaining / 60;
    return planTilePuffs(
      at.x,
      at.z,
      distance,
      ageSec,
      lethalSec,
      !suppressMotion,
    );
  });
  const burning = burningTiles(state);
  const vapour = vfx.blasts.flatMap((blast) =>
    blast.tiles
      .filter((tile) => !burning.has(tile.y * ARENA_WIDTH + tile.x))
      .flatMap((tile) => {
        const at = arenaTileToWorld(tile.x, tile.y);
        return planTilePuffs(
          at.x,
          at.z,
          Math.hypot(at.x - blast.x, at.z - blast.z),
          Math.max(lethalSec, blast.ageSec),
          lethalSec,
        );
      }),
  );
  return [...fire, ...vapour];
}

/** The air that rises from blasted tiles once the fire on them is out. */
function planBlastAir3d(
  state: Readonly<RunState>,
  vfx: ModernVfxState,
  stride: number,
): PlannedParticle3d[] {
  const lethalSec = blastLethalSec(state);
  // Air over fire would make it look harmless.
  const done = burningTiles(state);
  const air: PlannedParticle3d[] = [];
  // The latest blast comes first, and each tile lets out its air only once.
  for (const blast of vfx.blasts.toReversed()) {
    for (const tile of blast.tiles) {
      const key = tile.y * ARENA_WIDTH + tile.x;
      if (done.has(key)) {
        continue;
      }
      done.add(key);
      const at = arenaTileToWorld(tile.x, tile.y);
      for (const bubble of planTileAir(
        at.x,
        at.z,
        blast.ageSec,
        lethalSec,
        stride,
      )) {
        air.push({ ...bubble, color: AIR_COLORS[0] });
      }
    }
  }
  return air;
}

/** A ring of toy stars over every Enemy that got hit by its own side. */
function planDizzyStars(
  state: Readonly<RunState>,
  vfx: ModernVfxState,
): PlannedParticle3d[] {
  return vfx.dizzy.flatMap(({ entityId, ageSec }) => {
    const enemy = state.arena.enemies.find((e) => e.entityId === entityId);
    if (enemy === undefined) {
      return [];
    }
    const at = arenaTileToWorld(enemy.x, enemy.y, 1.05);
    // They pop up and shrink away.
    const size = Math.min(1, ageSec * 8, (DIZZY_SEC - ageSec) * 4);
    return Array.from({ length: DIZZY_STARS }, (_, i): PlannedParticle3d => {
      const angle = ageSec * 5.5 + (i / DIZZY_STARS) * Math.PI * 2;
      return {
        shape: "star",
        x: at.x + Math.cos(angle) * 0.56,
        y: at.y + Math.sin(angle * 2) * 0.05,
        z: at.z + Math.sin(angle) * 0.56,
        scale: size * 0.3,
        color:
          i % 2 === 0
            ? MODERN_ENTITY_COLORS.pearlGold
            : MODERN_ENTITY_COLORS.inkTrap,
        turn: angle,
      };
    });
  });
}

function planParticles3d(
  state: Readonly<RunState>,
  vfx: ModernVfxState,
  particleScale: number,
  suppressMotion: boolean,
): PlannedParticle3d[] {
  if (suppressMotion || particleScale <= 0) {
    return [];
  }
  const stride = particleScale < 0.8 ? 2 : 1;
  const particles = planBlastAir3d(state, vfx, stride);
  particles.push(...planLampSparks(vfx.lamps, vfx.elapsedSec, stride));
  particles.push(...planDizzyStars(state, vfx));
  for (const burst of vfx.bursts) {
    for (let i = 0; i < burst.seeds.length; i += stride) {
      const seed = burst.seeds[i];
      const at =
        seed === undefined
          ? null
          : burstParticleAt(seed, burst.ageSec, burst.durationSec);
      if (seed === undefined || at === null) {
        continue;
      }
      particles.push({
        shape: seed.shape,
        x: burst.x + at.dx,
        y: Math.max(0.06, burst.y + at.dy),
        z: burst.z + at.dz,
        scale: at.scale,
        color: seed.color,
        turn: at.turn,
      });
    }
  }
  // Flying Enemies leave a trail of air.
  for (const knockout of vfx.knockouts) {
    for (let i = 1; i <= 5; i += stride) {
      const then = knockout.ageSec - i * 0.045;
      if (then > 0.12) {
        const at = planKnockout(knockout, then);
        particles.push({
          x: at.x + Math.sin(i * 2.4 + then * 9) * 0.08,
          y: at.y + 0.4,
          z: at.z,
          scale: 0.16 - i * 0.022,
          color: "#E8FBFF",
        });
      }
    }
  }
  return particles;
}

function planPropVfxParticles3d(
  state: Readonly<RunState>,
  bubbles: readonly PlannedBubble3d[],
  pip: PlannedPip3d,
  enemies: readonly PlannedEnemy3d[],
  vfx: ModernVfxState,
  particleScale: number,
  suppressMotion: boolean,
): PlannedParticle3d[] {
  if (suppressMotion || particleScale <= 0) {
    return [];
  }
  const extra: PlannedParticle3d[] = [];

  // 1. Sliding cavitation slipstream droplets + 2. Naval mine final-30-tick crackling sparks
  for (const b of bubbles) {
    if (b.isSliding) {
      const backX = -Math.sin(b.yaw);
      const backZ = -Math.cos(b.yaw);
      const perpX = -backZ;
      const perpZ = backX;
      for (let i = 0; i < 3; i += 1) {
        const phase = (vfx.elapsedSec * 4.5 + i * 0.33 + b.entityId * 0.17) % 1;
        const dist = 0.28 + phase * 0.65;
        const wobble = Math.sin(vfx.elapsedSec * 11 + i * 2.1) * 0.11;
        extra.push({
          x: b.x + backX * dist + perpX * wobble,
          y: 0.34 + (1 - phase) * 0.18,
          z: b.z + backZ * dist + perpZ * wobble,
          scale: (0.065 - phase * 0.035) * particleScale,
          color: b.modelId === "bubble_clear" ? "#C8F7FF" : b.color,
        });
      }
    }
    if (b.fuseFinalUrgency > 0) {
      const sparkCount = 2 + Math.floor(b.fuseFinalUrgency * 3);
      for (let i = 0; i < sparkCount; i += 1) {
        const phase =
          (vfx.elapsedSec * (5 + b.fuseFinalUrgency * 6) + i / sparkCount) % 1;
        const angle = vfx.elapsedSec * 8 + i * ((Math.PI * 2) / sparkCount);
        extra.push({
          x: b.x + Math.cos(angle) * (0.08 + phase * 0.28),
          y: b.y + 0.82 + phase * 0.36 - phase * phase * 0.18,
          z: b.z + Math.sin(angle) * (0.08 + phase * 0.28),
          scale: (0.075 - phase * 0.035) * (0.8 + b.fuseFinalUrgency * 0.4),
          color:
            i % 2 === 0
              ? MODERN_ENTITY_COLORS.dynamiteSpark
              : MODERN_ENTITY_COLORS.blastOuter,
        });
      }
    }
  }

  // 3. Adjacent Jewel Fusion hint motes drifting between neighboring resting Jewels
  const resting = state.arena.bubbles.resting;
  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      const cell = resting[y]?.[x] ?? null;
      if (cell?.kind !== "jewel") {
        continue;
      }
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
      ] as const) {
        const neighbor = resting[y + dy]?.[x + dx] ?? null;
        if (neighbor?.kind !== "jewel") {
          continue;
        }
        const a = arenaTileToWorld(x, y, 0.46);
        const c = arenaTileToWorld(x + dx, y + dy, 0.46);
        for (let i = 0; i < 3; i += 1) {
          const t = (vfx.elapsedSec * 0.85 + i / 3) % 1;
          extra.push({
            x: a.x + (c.x - a.x) * t,
            y: a.y + Math.sin(t * Math.PI) * 0.16,
            z: a.z + (c.z - a.z) * t,
            scale: 0.058 * (0.7 + 0.5 * Math.sin(t * Math.PI)),
            color: i % 2 === 0 ? MODERN_ENTITY_COLORS.jewel : "#FFE066",
          });
        }
      }
    }
  }

  // 4. Pip & sliding-Bubble swim cavitation micro-bubbles + Ink Squid abyssal ink wisps
  if (pip.animState === "move") {
    const backX = -Math.sin(pip.yaw);
    const backZ = -Math.cos(pip.yaw);
    for (let i = 0; i < 2; i += 1) {
      const phase = (vfx.elapsedSec * 4.2 + i * 0.5) % 1;
      extra.push({
        x: pip.x + backX * (0.28 + phase * 0.42) + (i === 0 ? -0.07 : 0.07),
        y: 0.34 + phase * 0.24,
        z: pip.z + backZ * (0.28 + phase * 0.42),
        scale: (0.045 - phase * 0.02) * particleScale,
        color: "#A8F6FF",
      });
    }
  }

  for (const b of bubbles) {
    if (!b.isSliding) {
      continue;
    }
    const phase = (vfx.elapsedSec * 6.5 + b.entityId * 0.31) % 1;
    const wakeColor = b.fuseLit ? MODERN_ENTITY_COLORS.dynamiteSpark : b.color;
    extra.push({
      x: b.x - Math.sin(b.yaw) * (0.24 + phase * 0.38),
      y: b.y + 0.12 + phase * 0.18,
      z: b.z - Math.cos(b.yaw) * (0.24 + phase * 0.38),
      scale: (0.052 - phase * 0.024) * particleScale,
      color: wakeColor,
    });
  }

  for (const e of enemies) {
    if (e.modelId === "ink_squid" && e.lifecycle === "active") {
      const phase = (vfx.elapsedSec * 2.6 + e.entityId * 0.23) % 1;
      extra.push({
        x: e.x - Math.sin(e.yaw) * (0.22 + phase * 0.32),
        y: e.y + 0.2 + phase * 0.16,
        z: e.z - Math.cos(e.yaw) * (0.22 + phase * 0.32),
        scale: (0.055 - phase * 0.028) * particleScale,
        color: "#4C2B99",
      });
    }
  }

  return extra;
}

function planScorePopups3d(
  vfx: ModernVfxState,
  suppressMotion: boolean,
): PlannedScorePopup3d[] {
  if (suppressMotion) {
    return [];
  }
  return vfx.scorePopups.map((p) => {
    const progress = Math.min(1, p.ageSec / Math.max(0.01, p.durationSec));
    const label = p.label ?? String(Math.max(0, Math.round(p.points)));
    const emphasis: ScorePopupEmphasis = p.emphasis ?? "normal";
    return {
      x: p.x,
      y: p.y + progress * 0.72,
      z: p.z,
      points: p.points,
      label,
      emphasis,
      color: p.color,
      progress,
      pop:
        Math.min(1, 0.3 + p.ageSec * 14) +
        0.55 * Math.exp(-p.ageSec * 11) * Math.sin(p.ageSec * 26),
    };
  });
}

function planCaptureFlashes3d(
  vfx: ModernVfxState,
  suppressMotion: boolean,
): PlannedCaptureFlash3d[] {
  if (suppressMotion) {
    return [];
  }
  return vfx.captureFlashes.map((f) => {
    const progress = Math.min(1, f.ageSec / Math.max(0.01, f.durationSec));
    // An impact star: it snaps open and is gone before it can hide anything.
    let scale = 0.9 + Math.min(1, progress * 3.2) * 0.75;
    let opacity = Math.max(0.1, 1 - progress);
    if (f.kind === "capture_ring") {
      scale = 0.35 + (1 - (1 - progress) ** 2.4) * 0.95;
    } else if (f.kind === "shockwave") {
      scale = 0.4 + (1 - (1 - progress) ** 2.6) * 2.3;
      opacity = Math.max(0.03, (1 - progress) ** 1.4);
    } else if (f.kind === "scorch") {
      scale = 1;
      opacity = Math.max(0.03, Math.min(1, (1 - progress) * 1.7) * 0.62);
    } else if (f.kind === "frost_sweep") {
      scale = 0.8 + progress * 6.5;
      opacity = Math.max(0.04, (1 - progress) * 0.72);
    }
    return {
      x: f.x,
      y: f.y,
      z: f.z,
      kind: f.kind,
      scale: scale * (f.size ?? 1),
      opacity,
      color: f.color,
      glow: f.kind === "scorch" ? Math.max(0, 1 - progress * 3.5) ** 2 : 1,
    };
  });
}

function planAmbientBubbles3d(
  vfx: ModernVfxState,
  suppressMotion: boolean,
): PlannedAmbientBubble3d[] {
  if (suppressMotion) {
    return [];
  }
  const bubbles: PlannedAmbientBubble3d[] = [];
  for (let i = 0; i < 12; i += 1) {
    const speed = 0.45 + (i % 4) * 0.18;
    const heightSpan = 3.8;
    const y = 0.15 + ((vfx.elapsedSec * speed + i * 0.67) % heightSpan);
    const x =
      -7.2 + ((i * 1.37) % 14.4) + Math.sin(vfx.elapsedSec * 1.6 + i) * 0.25;
    const z = -4.6 + ((i * 2.13) % 9.2);
    // Tiny, so they are never mistaken for a Bubble in the maze.
    const radius = 0.028 + (i % 4) * 0.012;
    bubbles.push({ x, y, z, radius });
  }
  return bubbles;
}

/** Lights of what blazes. Smaller glows are painted by `ArenaGlow`, which costs far less. */
function planDynamicLights3d(
  theme: LevelTheme,
  bubbles: readonly PlannedBubble3d[],
  boss: PlannedBoss3d | null,
  explosions: readonly PlannedExplosion3d[],
  maxLights: number,
): PlannedDynamicLight3d[] {
  const palette = getModernThemePalette(theme);
  const candidates: PlannedDynamicLight3d[] = [
    // Always on, so the Arena doesn't dim when a fuse starts to burn.
    {
      x: 0,
      y: 3.5,
      z: 0,
      color: palette.causticTint,
      intensity: 1.2,
      distance: 14,
      priority: 1000,
    },
  ];

  if (explosions.length > 0) {
    const core = explosions.find((e) => e.isCore) ?? explosions[0];
    if (core !== undefined) {
      candidates.push({
        x: core.x,
        y: core.y + 0.6,
        z: core.z,
        color: MODERN_ENTITY_COLORS.blastCore,
        intensity: 4.5,
        distance: 7,
        priority: 100,
      });
    }
  }

  if (boss !== null) {
    candidates.push({
      x: boss.x,
      y: 1.6,
      z: boss.z,
      color: boss.hurtFlash
        ? MODERN_ENTITY_COLORS.telegraphWarn
        : MODERN_ENTITY_COLORS.krakenGlow,
      intensity:
        (boss.hurtFlash ? 4.0 : 2.2 + boss.phase * 0.4) * boss.presence,
      distance: 9,
      priority: 90,
    });
  }

  for (const b of bubbles) {
    if (b.fuseLit) {
      candidates.push({
        x: b.x,
        y: 0.7,
        z: b.z,
        color: MODERN_ENTITY_COLORS.dynamiteSpark,
        intensity: 2.2 + b.fuseUrgency * 1.4,
        distance: 4.5,
        priority: 80 + b.fuseUrgency * 10,
      });
    }
  }

  candidates.sort((a, b) => b.priority - a.priority);
  return candidates.slice(0, Math.max(0, maxLights));
}

/** Plan the complete 3D diorama scene, instance transforms, telegraphs, VFX particles, and dynamic lights. */
export function planModernScene(
  frame: RenderFrame,
  vfx: ModernVfxState,
  options: ResolvedRendererOptions,
  isWebGLFallback = false,
): ModernScenePlan {
  const interpolate = canInterpolateStates(frame.prevState, frame.currState);
  const preset = resolveQualityPreset(options.quality, isWebGLFallback);
  const { floorTiles, outerWalls, innerWalls, calderaCenter } =
    planArenaTilesAndWalls(frame.currState);
  const reefPulses = planReefPulses(vfx.reefPulses);
  // Bubbles hop as a wave passes under them. Sliding ones stay down, where they threaten.
  const bubbles = planBubbles3d(frame, vfx, options, interpolate).map((b) => {
    const hop = b.isSliding ? 0 : pulseHop(reefPulses, b.x, b.z);
    return hop > 0.002 ? { ...b, y: b.y + hop } : b;
  });
  const pip = planPip3d(frame, vfx, options, interpolate);
  const enemies = [
    ...planEnemies3d(frame, vfx, options, interpolate),
    ...planKnockedOutEnemies3d(vfx),
  ];
  const drifters = planDrifters3d(frame, vfx, options, interpolate);
  const boss = planBoss3d(frame.currState, vfx, options);
  const explosions = planExplosions3d(frame.currState);

  const fastForward = (frame.simSpeedMultiplier ?? 1) > 1;
  const suppressMotion = options.reducedMotion || fastForward;

  return {
    theme: frame.currState.arena.theme,
    elapsedSec: vfx.elapsedSec,
    lamps: vfx.lamps,
    brazierCelebrationSec: vfx.brazierCelebrationSec,
    wildlifeScareSec: vfx.wildlifeScareSec,
    celebrationActive:
      frame.currState.phase === "level_clear" ||
      frame.currState.phase === "run_won",
    suppressMotion,
    calderaCenter,
    floorTiles,
    outerWalls,
    innerWalls,
    currents: planCurrents3d(frame.currState),
    ammoSpawners: planSpawners3d(frame.currState, vfx, suppressMotion),
    floorTelegraphs: planFloorTelegraphs3d(
      frame.currState,
      options.reducedMotion,
    ),
    pushPath: planPushPath(frame.currState),
    bubbles,
    pip,
    ghost: planGhost3d(frame),
    enemies,
    inkTraps: planInkTraps3d(frame, vfx, options, interpolate),
    drifters,
    boss,
    tentacles: planTentacles3d(frame.currState),
    explosions,
    puffs: planPuffs3d(frame.currState, vfx, suppressMotion),
    particles: [
      ...planParticles3d(
        frame.currState,
        vfx,
        preset.particleScale,
        suppressMotion,
      ),
      ...planPropVfxParticles3d(
        frame.currState,
        bubbles,
        pip,
        enemies,
        vfx,
        preset.particleScale,
        suppressMotion,
      ),
    ],
    scorePopups: planScorePopups3d(vfx, suppressMotion),
    captureFlashes: planCaptureFlashes3d(vfx, suppressMotion),
    ambientBubbles: planAmbientBubbles3d(vfx, suppressMotion),
    dynamicLights: planDynamicLights3d(
      frame.currState.arena.theme,
      bubbles,
      boss,
      explosions,
      preset.maxDynamicLights,
    ),
    reefPulses,
  };
}

export const SUPPORTED_MODERN_MODEL_IDS: readonly ModelId[] = [
  "pip",
  "drift_urchin",
  "pinch_crab",
  "ink_squid",
  "volt_jelly",
  "abyssal_kraken",
  "kraken_tentacle",
  "ink_trap",
  "bubble_clear",
  "bubble_bounce_1",
  "bubble_bounce_2",
  "bubble_bounce_3",
  "dynamite_std",
  "dynamite_super",
  "jewel",
  "drifter_pearl",
  "drifter_freeze",
  "drifter_invis",
  "tile_floor",
  "tile_wall_outer",
  "tile_wall_inner",
  "current_ribbon",
  "ammo_spawner",
];
