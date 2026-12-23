import type {
  EnemyArchetype,
  EnemyLifecycleState,
  EnemyTelegraphKind,
  LevelTheme,
  PearlLetter,
} from "../../../sim/index.js";
import type { PlannedPuff3d } from "../blastPuffs.js";
import type { ActiveLoosePlate } from "../bossDrama.js";
import type { ParticleShape } from "../burstPlanner.js";
import type { PushPath } from "../pushPath.js";
import type { PlannedReefPulse } from "../reefPulse.js";
import type { ShrineLamp } from "../shrineLamps.js";
import type { CaptureFlashKind, ScorePopupEmphasis } from "../vfx/vfxState.js";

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
