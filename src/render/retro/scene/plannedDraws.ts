import type { CardinalDir, EnemyArchetype } from "../../../sim/index.js";
import type {
  AmbientBubbleDiameter,
  CaptureFlashKind,
  EnemySilhouetteMode,
  ScatterStarRotationStep,
  ScatterStarSize,
  StarburstVariant,
} from "../retroVfx.js";
import type { SpriteId } from "../spriteManifest.js";

/** Geometric Bounce Tier pip overlay rendered atop Bounce Bubbles. */
export interface BouncePipOverlay {
  readonly mode: "solid" | "hollow_ring";
  readonly count: number;
  readonly color: string;
}

/** Planned sprite draw call with whole-pixel coordinates on the logical canvas. */
export interface PlannedSpriteDraw {
  readonly spriteId: SpriteId;
  readonly frameIndex: number;
  readonly x: number;
  readonly y: number;
  readonly flipX: boolean;
  readonly alpha: number;
  readonly scaleX?: number;
  readonly scaleY?: number;
  readonly rotationRad?: number;
}

/** The ghost of a best Run, with a ring around the one of the Agent. */
export interface PlannedGhostDraw extends PlannedSpriteDraw {
  readonly ring: { readonly color: string; readonly alpha: number } | null;
}

/** Planned floor highlight rectangle (dynamite blast warning, enemy telegraph, or tentacle lane). */
export interface PlannedFloorHighlight {
  readonly kind:
    | "blast_outline"
    | "push_target"
    | "spit_lane"
    | "tentacle_telegraph"
    | "tentacle_slam";
  readonly x: number;
  readonly y: number;
  readonly color: string;
  readonly dashed: boolean;
}

/** Planned Bubble draw with optional live decrementing Bounce Tier pips. */
export interface PlannedBubbleDraw extends PlannedSpriteDraw {
  readonly bouncePips: BouncePipOverlay | null;
  readonly hopPx: number;
}

/** Planned Enemy draw with optional diegetic telegraph direction badge and inner silhouette. */
export interface PlannedEnemyDraw extends PlannedSpriteDraw {
  readonly telegraphDir: CardinalDir | null;
  readonly trappedWarningRing: boolean;
  readonly silhouetteArchetype: EnemyArchetype | null;
  readonly silhouetteMode: EnemySilhouetteMode | null;
  readonly dread: number;
}

/** Planned knocked-out Enemy flattening and tumbling off the playfield. */
export interface PlannedKnockoutDraw extends PlannedSpriteDraw {
  readonly entityId: number;
  readonly archetype: EnemyArchetype;
  readonly squash: number;
}

/** Planned Pip draw with optional reduced-motion status ring color. */
export interface PlannedPipDraw extends PlannedSpriteDraw {
  readonly statusRingColor: string | null;
  readonly cheer: number;
  readonly hopPx: number;
  readonly celebrating: boolean;
}

/** Planned 120x120 Abyssal Kraken draw with optional shield and hurt flash overlays. */
export interface PlannedBossDraw extends PlannedSpriteDraw {
  readonly shield: PlannedSpriteDraw | null;
  readonly hurtFlash: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly vulnerable: boolean;
}

/** Planned rising hollow ambient air bubble draw. */
export interface PlannedAmbientBubbleDraw {
  readonly x: number;
  readonly y: number;
  readonly diameterPx: AmbientBubbleDiameter;
  readonly wobbleStep: number;
  readonly layer: "back" | "front";
  readonly alpha: number;
}

/** Planned chunky cartoon starburst flash draw. */
export interface PlannedStarburstDraw {
  readonly variant: StarburstVariant;
  readonly frameIndex: number;
  readonly x: number;
  readonly y: number;
  readonly alpha: number;
}

/** Planned 5-pointed scattering star particle draw. */
export interface PlannedScatterStarDraw {
  readonly color: string;
  readonly sizeVariant: ScatterStarSize;
  readonly rotationStep: ScatterStarRotationStep;
  readonly x: number;
  readonly y: number;
  readonly alpha: number;
}

/** Planned floating score pop-up draw. */
export interface PlannedScorePopupDraw {
  readonly points: number;
  readonly paletteOffset: number;
  readonly x: number;
  readonly y: number;
  readonly alpha: number;
}

/** Planned stark-white capture flash or expanding ring draw. */
export interface PlannedCaptureFlashDraw {
  readonly kind: CaptureFlashKind;
  readonly frameIndex: number;
  readonly x: number;
  readonly y: number;
  readonly alpha: number;
}

/** Pure, pixel-snapped scene plan derived from RenderFrame + RetroVfxState. */
export interface RetroScenePlan {
  readonly tiles: readonly PlannedSpriteDraw[];
  readonly currents: readonly PlannedSpriteDraw[];
  readonly ammoSpawners: readonly PlannedSpriteDraw[];
  readonly floorHighlights: readonly PlannedFloorHighlight[];
  readonly ambientBubbles: readonly PlannedAmbientBubbleDraw[];
  readonly bubbles: readonly PlannedBubbleDraw[];
  readonly boss: PlannedBossDraw | null;
  readonly enemies: readonly PlannedEnemyDraw[];
  readonly knockouts: readonly PlannedKnockoutDraw[];
  readonly inkTraps: readonly PlannedSpriteDraw[];
  readonly pip: PlannedPipDraw;
  /** The best Run of the Level, see-through and under everything that matters. */
  readonly ghost: PlannedGhostDraw | null;
  readonly drifters: readonly PlannedSpriteDraw[];
  readonly tentacles: readonly PlannedSpriteDraw[];
  readonly explosions: readonly PlannedSpriteDraw[];
  readonly vfx: readonly PlannedSpriteDraw[];
  readonly flashes: readonly PlannedCaptureFlashDraw[];
  readonly starbursts: readonly PlannedStarburstDraw[];
  readonly scatterStars: readonly PlannedScatterStarDraw[];
  readonly scorePopups: readonly PlannedScorePopupDraw[];
}
