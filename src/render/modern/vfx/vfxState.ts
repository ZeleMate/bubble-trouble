import type { CardinalDir, GridCoord } from "../../../sim/index.js";
import type { ActiveLoosePlate } from "../bossDrama.js";
import type { BurstSeed } from "../burstPlanner.js";
import type { ActiveKnockout } from "../knockouts.js";
import type { ActiveReefPulse } from "../reefPulse.js";
import { SLEEPING_LAMPS, type ShrineLamp } from "../shrineLamps.js";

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

/** How long an Enemy sees stars, and how long Pip stays startled. */
export const DIZZY_SEC = 2.2;
export const GASP_SEC = 0.6;

/** Stars that circle over an Enemy caught by an Ink Trap of its own side. */
export interface ActiveDizzy3d {
  readonly entityId: number;
  readonly ageSec: number;
}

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
