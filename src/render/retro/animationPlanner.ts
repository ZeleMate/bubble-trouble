import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  CARDINAL_DIRS,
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
  type EnemyState,
  type LevelTheme,
  type EnemyTelegraphKind,
  type RestingBubble,
  type RunState,
  type SlidingBubble,
} from "../../sim/index.js";
import {
  KNOCKOUT_DURATION_SEC,
  KNOCKOUT_SPLAT_SEC,
  PARTY_BEAT_SEC,
  cheerSpecForEvent,
  enemyDread,
} from "../reactions.js";
import type { RenderFrame, ResolvedRendererOptions } from "../renderer.js";
import {
  ENEMY_STRIKE_TICKS,
  INITIAL_CAST_MOTION,
  PIP_PUSH_TICKS,
  SWIM_HOLD_TICKS,
  advanceCastMotion,
  viewForDir,
  type CastMotion,
  type CastView,
  type EnemyMotion,
} from "./castMotion.js";
import {
  HUD_DIVIDER_Y,
  RETRO_PLAYFIELD_WIDTH,
  canInterpolateStates,
  dirOffsetPixels,
  interiorCellToLogicalPixels,
  snapTilePositionToLogicalPixels,
} from "./layoutPlanner.js";
import { RETRO_FOREGROUND_PALETTE, getBounceTierColor } from "./palette.js";
import {
  AMBIENT_BUBBLE_DIAMETERS,
  AMBIENT_WOBBLE_STEPS,
  CAPTURE_FLASH_FRAME_COUNT,
  STARBURST_FRAME_COUNT,
  pickScatterStarColor,
  type AmbientBubbleDiameter,
  type CaptureFlashKind,
  type EnemySilhouetteMode,
  type ScatterStarRotationStep,
  type ScatterStarSize,
  type StarburstVariant,
} from "./retroVfx.js";
import {
  RETRO_TILE_SIZE,
  SPRITE_DEFINITIONS,
  getThemeTileSpriteId,
  type SpriteId,
} from "./spriteManifest.js";

const DYNAMITE_TELEGRAPH_TICKS = 30;
const PUSH_NUDGE_FRAMES = 8;
const POP_VFX_FRAMES = 12;
const FUSION_VFX_FRAMES = 18;
const BOSS_HURT_FLASH_FRAMES = 12;
const FRAMES_PER_SEC = 60;
const KNOCKOUT_SPLAT_FRAMES = KNOCKOUT_SPLAT_SEC * FRAMES_PER_SEC;
export const RETRO_KNOCKOUT_FRAMES = KNOCKOUT_DURATION_SEC * FRAMES_PER_SEC;
export const RETRO_PARTY_BEAT_FRAMES = PARTY_BEAT_SEC * FRAMES_PER_SEC;
const PARTY_WAVE_DURATION_FRAMES = 81;
const PARTY_WAVE_REACH_PX = 760;
const PARTY_WAVE_WIDTH_PX = 46;
const MAX_RETRO_PARTY_WAVES = 3;
const PARTY_CORNERS: readonly (readonly [number, number])[] = [
  [56, 56],
  [584, 56],
  [584, 384],
  [56, 384],
];
/** Frames a hit's stars wait, so the starburst is seen first. */
const HIT_STAR_DELAY_FRAMES = 5;
/** Frames of flight the stars start with, so they do not appear as one clump. */
const HIT_STAR_HEAD_START = 5;
/** Pixels the score pop-up starts above a hit, so it does not cover the starburst. */
const SCORE_POPUP_LIFT_PX = 22;
/** Frames an air bubble holds each wobble shape. */
const AMBIENT_WOBBLE_FRAMES = 5;
const SQUID_SPIT_LOS_MAX = 8;

// Length of one whole animation loop in ticks, however many frames it has.
const PIP_SWIM_CYCLE_TICKS = 24;
const PIP_IDLE_CYCLE_TICKS = 144;
const ENEMY_MOVE_CYCLE_TICKS: Readonly<Record<EnemyArchetype, number>> = {
  urchin: 80,
  crab: 56,
  squid: 80,
  jelly: 72,
};
const ENEMY_TRAPPED_CYCLE_TICKS = 48;
const JEWEL_CYCLE_TICKS = 72;
const FUSE_CYCLE_TICKS = 24;
const DRIFTER_CYCLE_TICKS = 72;
const CURRENT_CYCLE_TICKS = 36;
const SPAWNER_CYCLE_TICKS = 60;
/** The Abyssal Kraken writhes faster as it gets angrier. */
const KRAKEN_CYCLE_TICKS = { 1: 112, 2: 88, 3: 64 } as const;
const KRAKEN_SPRITES = {
  1: "kraken_phase1",
  2: "kraken_phase2",
  3: "kraken_phase3",
} as const satisfies Record<number, SpriteId>;
const KRAKEN_SHIELD_CYCLE_TICKS = 40;
/** Low enough to see the Kraken through its crystal barrier. */
const SHIELD_ALPHA = 0.55;
const TENTACLE_TELEGRAPH_CYCLE_TICKS = 32;
/** The first part of the egg animation repeats until the Enemy starts to hatch. */
const EGG_SLEEP_SHARE = 1 / 3;
const EGG_SLEEP_CYCLE_TICKS = 72;
/** Share of an attack animation that shows the warning; the rest is the strike. */
const ATTACK_WARNING_SHARE = 2 / 3;

type ViewSprites = readonly [
  right: SpriteId,
  upRight: SpriteId,
  up: SpriteId,
  downRight: SpriteId,
  down: SpriteId,
];
const PIP_IDLE_VIEWS: ViewSprites = [
  "pip_idle_h",
  "pip_turn_up_h",
  "pip_idle_up",
  "pip_turn_down_h",
  "pip_idle",
];
const PIP_SWIM_VIEWS: ViewSprites = [
  "pip_swim_h",
  "pip_turn_up_h",
  "pip_swim_up",
  "pip_turn_down_h",
  "pip_swim_down",
];
const ENEMY_MOVE_VIEWS: Readonly<Record<EnemyArchetype, ViewSprites>> = {
  urchin: [
    "urchin_move_h",
    "urchin_turn_up_h",
    "urchin_move_up",
    "urchin_turn_down_h",
    "urchin_move",
  ],
  crab: [
    "crab_move_h",
    "crab_turn_up_h",
    "crab_move_up",
    "crab_turn_down_h",
    "crab_move_v",
  ],
  squid: [
    "squid_move_h",
    "squid_turn_up_h",
    "squid_move_up",
    "squid_turn_down_h",
    "squid_move",
  ],
  jelly: [
    "jelly_move_h",
    "jelly_turn_up_h",
    "jelly_move_up",
    "jelly_turn_down_h",
    "jelly_move",
  ],
};

/** Reads how many frames a sprite has from the active atlas. */
export type FrameCounter = (spriteId: SpriteId) => number;

const proceduralFrameCount: FrameCounter = (spriteId) =>
  SPRITE_DEFINITIONS[spriteId].frameCount;

/** Renderer options plus the frame counts of the active atlas. */
interface PlanOptions extends ResolvedRendererOptions {
  readonly frameCount: FrameCounter;
}

/** Frame of a loop that takes `cycleTicks`, spread evenly over all its frames. */
function loopFrame(
  options: PlanOptions,
  spriteId: SpriteId,
  tick: number,
  cycleTicks: number,
): number {
  if (options.reducedMotion) {
    return 0;
  }
  const progress = (tick % cycleTicks) / cycleTicks;
  return Math.floor(progress * options.frameCount(spriteId));
}

/** Frame of an animation that plays once over `totalTicks` and holds its last frame. */
function playOnceFrame(
  count: number,
  elapsedTicks: number,
  totalTicks: number,
): number {
  const progress = Math.max(0, elapsedTicks) / Math.max(1, totalTicks);
  return Math.min(count - 1, Math.floor(progress * count));
}

/** Sprite and mirroring for a drawn heading. Only right-facing views exist. */
function spriteForView(
  views: ViewSprites,
  view: CastView,
): { readonly spriteId: SpriteId; readonly flipX: boolean } {
  const [right, upRight, up, downRight, down] = views;
  switch (view) {
    case 0:
      return { spriteId: right, flipX: false };
    case 1:
      return { spriteId: upRight, flipX: false };
    case 2:
      return { spriteId: up, flipX: false };
    case 3:
      return { spriteId: upRight, flipX: true };
    case 4:
      return { spriteId: right, flipX: true };
    case 5:
      return { spriteId: downRight, flipX: true };
    case 6:
      return { spriteId: down, flipX: false };
    case 7:
      return { spriteId: downRight, flipX: false };
  }
}

/** Active transient cosmetic VFX sprite produced by SimEvents. */
export interface ActiveVfxEffect {
  readonly spriteId:
    "vfx_pop" | "vfx_push_glint" | "vfx_jewel_fusion" | "vfx_blast_core";
  readonly x: number;
  readonly y: number;
  readonly ageFrames: number;
  readonly durationFrames: number;
}

/** Active cosmetic blocked-push nudge offset on a resting Bubble. */
export interface ActiveBubbleNudge {
  readonly entityId: number;
  readonly dir: CardinalDir;
  readonly ageFrames: number;
  readonly durationFrames: number;
}

/** Active chunky cartoon starburst flash centered at (x, y). */
export interface ActiveStarburstVfx {
  readonly x: number;
  readonly y: number;
  readonly variant: StarburstVariant;
  readonly ageFrames: number;
  readonly durationFrames: number;
}

/** Active 5-pointed scattering star particle launched from an event center. */
export interface ActiveScatterStarVfx {
  readonly originX: number;
  readonly originY: number;
  readonly vx: number;
  readonly vy: number;
  readonly color: string;
  readonly sizeVariant: ScatterStarSize;
  readonly baseRotStep: ScatterStarRotationStep;
  readonly ageFrames: number;
  readonly durationFrames: number;
}

/** Active floating multi-colored score pop-up anchored at (x, y). */
export interface ActiveScorePopupVfx {
  readonly x: number;
  readonly y: number;
  readonly points: number;
  readonly paletteOffset: number;
  readonly ageFrames: number;
  readonly durationFrames: number;
}

/** Active stark-white silhouette burst or circular capture ring flash. */
export interface ActiveCaptureFlashVfx {
  readonly x: number;
  readonly y: number;
  readonly kind: CaptureFlashKind;
  readonly ageFrames: number;
  readonly durationFrames: number;
}

/** A crushed Enemy flattening and tumbling off the Retro playfield. */
export interface ActiveRetroKnockout {
  readonly entityId: number;
  readonly archetype: EnemyArchetype;
  readonly originX: number;
  readonly originY: number;
  readonly vx: number;
  readonly vy: number;
  readonly spin: -1 | 1;
  readonly ageFrames: number;
}

/** Pip's celebratory hop and spin after a strong play. */
export interface ActiveRetroCheer {
  readonly ageFrames: number;
  readonly durationFrames: number;
  readonly spins: number;
}

/** Expanding party ripple that lifts resting Bubbles as it passes. */
export interface ActiveRetroWave {
  readonly x: number;
  readonly y: number;
  readonly reachPx: number;
  readonly ageFrames: number;
  readonly durationFrames: number;
}

/** Renderer-owned transient cosmetic VFX state across frames. */
export interface RetroVfxState {
  readonly levelId: string;
  readonly lastTick: number;
  readonly effects: readonly ActiveVfxEffect[];
  readonly nudges: readonly ActiveBubbleNudge[];
  readonly bossHurtFlashFrames: number;
  readonly starbursts: readonly ActiveStarburstVfx[];
  readonly stars: readonly ActiveScatterStarVfx[];
  readonly scorePopups: readonly ActiveScorePopupVfx[];
  readonly flashes: readonly ActiveCaptureFlashVfx[];
  readonly knockouts: readonly ActiveRetroKnockout[];
  readonly cheer: ActiveRetroCheer | null;
  readonly partyFrames: number | null;
  readonly partyWaves: readonly ActiveRetroWave[];
  readonly ambientTick: number;
  /** Drawn headings and recent actions of Pip and the Enemies. */
  readonly cast: CastMotion;
}

export const INITIAL_RETRO_VFX_STATE: RetroVfxState = Object.freeze({
  levelId: "",
  lastTick: -1,
  effects: [],
  nudges: [],
  bossHurtFlashFrames: 0,
  starbursts: [],
  stars: [],
  scorePopups: [],
  flashes: [],
  knockouts: [],
  cheer: null,
  partyFrames: null,
  partyWaves: [],
  ambientTick: 0,
  cast: INITIAL_CAST_MOTION,
});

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
  readonly drifters: readonly PlannedSpriteDraw[];
  readonly tentacles: readonly PlannedSpriteDraw[];
  readonly explosions: readonly PlannedSpriteDraw[];
  readonly vfx: readonly PlannedSpriteDraw[];
  readonly flashes: readonly PlannedCaptureFlashDraw[];
  readonly starbursts: readonly PlannedStarburstDraw[];
  readonly scatterStars: readonly PlannedScatterStarDraw[];
  readonly scorePopups: readonly PlannedScorePopupDraw[];
}

function tileCenterLogicalPixels(
  tx: number,
  ty: number,
): { readonly x: number; readonly y: number } {
  const topLeft = interiorCellToLogicalPixels(Math.round(tx), Math.round(ty));
  const half = Math.floor(RETRO_TILE_SIZE / 2);
  return { x: topLeft.x + half, y: topLeft.y + half };
}

function hashKnockoutUnit(
  entityId: number,
  tick: number,
  salt: number,
): number {
  let h =
    (Math.imul(entityId | 0, 374761393) +
      Math.imul(tick | 0, 668265263) +
      Math.imul(salt | 0, 1597334677)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Launch a hit's stars. They share one colour and start once the starburst has shown. */
function pushScatterStars(
  stars: ActiveScatterStarVfx[],
  theme: LevelTheme,
  originX: number,
  originY: number,
  count: number,
  seed: number,
  durationFrames = 30,
  delayFrames = HIT_STAR_DELAY_FRAMES,
): void {
  const color = pickScatterStarColor(theme, seed);
  const sizes: readonly ScatterStarSize[] = ["xl", "lg", "md"];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + (seed % 7) * 0.27;
    const speed = 2.3 + (i % 3) * 0.7;
    stars.push({
      originX,
      originY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 0.55,
      color,
      sizeVariant: sizes[i % sizes.length] ?? "lg",
      baseRotStep: (Math.abs(seed + i) % 4) as ScatterStarRotationStep,
      ageFrames: -delayFrames,
      durationFrames,
    });
  }
}

/**
 * Advance pure cosmetic VFX and blocked-push nudges by one rendered frame.
 *
 * `elapsedFrames` is how long that frame lasted in 60ths of a second, so effects run at
 * the same speed on 60 Hz and 120 Hz displays.
 */
export function advanceVfxState(
  prevVfx: RetroVfxState,
  frame: RenderFrame,
  options?: Pick<ResolvedRendererOptions, "reducedMotion">,
  elapsedFrames = 1,
): RetroVfxState {
  const { currState, events } = frame;
  const { theme } = currState.arena;
  const reducedMotion = options?.reducedMotion ?? false;
  const fastForward = (frame.simSpeedMultiplier ?? 1) > 1;
  const reset =
    prevVfx.levelId !== currState.levelId || currState.tick < prevVfx.lastTick;

  const agedEffects: ActiveVfxEffect[] =
    reset || fastForward
      ? []
      : prevVfx.effects
          .map((fx) => ({ ...fx, ageFrames: fx.ageFrames + elapsedFrames }))
          .filter((fx) => fx.ageFrames < fx.durationFrames);

  const agedNudges: ActiveBubbleNudge[] =
    reset || fastForward
      ? []
      : prevVfx.nudges
          .map((n) => ({ ...n, ageFrames: n.ageFrames + elapsedFrames }))
          .filter((n) => n.ageFrames < n.durationFrames);

  const agedStarbursts: ActiveStarburstVfx[] =
    reset || fastForward || reducedMotion
      ? []
      : prevVfx.starbursts
          .map((sb) => ({ ...sb, ageFrames: sb.ageFrames + elapsedFrames }))
          .filter((sb) => sb.ageFrames < sb.durationFrames);

  const agedStars: ActiveScatterStarVfx[] =
    reset || fastForward || reducedMotion
      ? []
      : prevVfx.stars
          .map((s) => ({ ...s, ageFrames: s.ageFrames + elapsedFrames }))
          .filter((s) => s.ageFrames < s.durationFrames);

  const agedScorePopups: ActiveScorePopupVfx[] =
    reset || fastForward
      ? []
      : prevVfx.scorePopups
          .map((p) => ({ ...p, ageFrames: p.ageFrames + elapsedFrames }))
          .filter((p) => p.ageFrames < p.durationFrames);

  const suppressMotion = reducedMotion || fastForward;
  const agedFlashes: ActiveCaptureFlashVfx[] =
    reset || suppressMotion
      ? []
      : prevVfx.flashes
          .map((f) => ({ ...f, ageFrames: f.ageFrames + elapsedFrames }))
          .filter((f) => f.ageFrames < f.durationFrames);

  const agedKnockouts: ActiveRetroKnockout[] =
    reset || suppressMotion
      ? []
      : prevVfx.knockouts
          .map((k) => ({ ...k, ageFrames: k.ageFrames + elapsedFrames }))
          .filter((k) => k.ageFrames < RETRO_KNOCKOUT_FRAMES);

  let cheer: ActiveRetroCheer | null = null;
  if (!reset && !suppressMotion && prevVfx.cheer !== null) {
    const ageFrames = prevVfx.cheer.ageFrames + elapsedFrames;
    cheer =
      ageFrames < prevVfx.cheer.durationFrames
        ? { ...prevVfx.cheer, ageFrames }
        : null;
  }

  let partyWaves: ActiveRetroWave[] =
    reset || suppressMotion
      ? []
      : prevVfx.partyWaves
          .map((w) => ({ ...w, ageFrames: w.ageFrames + elapsedFrames }))
          .filter((w) => w.ageFrames < w.durationFrames);

  let bossHurtFlashFrames =
    reset || fastForward
      ? 0
      : Math.max(0, prevVfx.bossHurtFlashFrames - elapsedFrames);

  const ambientTick = reset
    ? 0
    : suppressMotion
      ? prevVfx.ambientTick
      : prevVfx.ambientTick + elapsedFrames;

  if (!fastForward) {
    for (let idx = 0; idx < events.length; idx += 1) {
      const event = events[idx];
      if (event === undefined) {
        continue;
      }
      if (!reducedMotion) {
        const spec = cheerSpecForEvent(event);
        if (spec !== null) {
          const durationFrames = spec.durationSec * FRAMES_PER_SEC;
          if (
            cheer === null ||
            durationFrames >= cheer.durationFrames - cheer.ageFrames
          ) {
            cheer = { ageFrames: 0, durationFrames, spins: spec.spins };
          }
        }
      }
      const seed = currState.tick + idx * 3;
      switch (event.type) {
        case "bubblePopped": {
          const pt = interiorCellToLogicalPixels(
            Math.round(event.x),
            Math.round(event.y),
          );
          const center = tileCenterLogicalPixels(event.x, event.y);
          agedEffects.push({
            spriteId: "vfx_pop",
            x: pt.x,
            y: pt.y,
            ageFrames: 0,
            durationFrames: POP_VFX_FRAMES,
          });
          if (!reducedMotion) {
            agedStarbursts.push({
              x: center.x,
              y: center.y,
              variant: "pop",
              ageFrames: 0,
              durationFrames: 12,
            });
          }
          if (event.points > 0) {
            agedScorePopups.push({
              x: center.x,
              y: center.y,
              points: event.points,
              paletteOffset: seed,
              ageFrames: 0,
              durationFrames: 36,
            });
          }
          break;
        }
        case "enemyCrushed": {
          const pt = interiorCellToLogicalPixels(
            Math.round(event.x),
            Math.round(event.y),
          );
          const center = tileCenterLogicalPixels(event.x, event.y);
          agedEffects.push({
            spriteId: "vfx_pop",
            x: pt.x,
            y: pt.y,
            ageFrames: 0,
            durationFrames: POP_VFX_FRAMES,
          });
          if (!reducedMotion) {
            agedStarbursts.push({
              x: center.x,
              y: center.y,
              variant: event.comboCount >= 2 ? "combo" : "crush",
              ageFrames: 0,
              durationFrames: 14,
            });
            pushScatterStars(
              agedStars,
              theme,
              center.x,
              center.y,
              Math.min(8, 4 + event.comboCount),
              seed,
            );
            const outward = Math.atan2(
              center.y - HUD_DIVIDER_Y * 0.5,
              center.x - RETRO_PLAYFIELD_WIDTH * 0.5,
            );
            const angle =
              outward +
              (hashKnockoutUnit(event.entityId, event.tick, 3) - 0.5) * 1.4;
            const speed =
              115 + hashKnockoutUnit(event.entityId, event.tick, 4) * 65;
            agedKnockouts.push({
              entityId: event.entityId,
              archetype: event.archetype,
              originX: pt.x,
              originY: pt.y,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed - 170,
              spin:
                hashKnockoutUnit(event.entityId, event.tick, 5) < 0.5 ? -1 : 1,
              ageFrames: 0,
            });
          }
          if (event.points > 0) {
            agedScorePopups.push({
              x: center.x,
              y: center.y,
              points: event.points,
              paletteOffset: seed,
              ageFrames: 0,
              durationFrames: 42,
            });
          }
          break;
        }
        case "enemyTrapped": {
          if (!reducedMotion) {
            const center = tileCenterLogicalPixels(event.x, event.y);
            agedFlashes.push({
              x: center.x,
              y: center.y,
              kind: "capture_ring",
              ageFrames: 0,
              durationFrames: 16,
            });
            agedFlashes.push({
              x: center.x,
              y: center.y,
              kind: "white_burst",
              ageFrames: 0,
              durationFrames: 7,
            });
          }
          break;
        }
        case "bubblePushBlocked": {
          const base = interiorCellToLogicalPixels(event.x, event.y);
          const shift = dirOffsetPixels(event.dir, 6);
          agedEffects.push({
            spriteId: "vfx_push_glint",
            x: base.x + shift.x,
            y: base.y + shift.y,
            ageFrames: 0,
            durationFrames: PUSH_NUDGE_FRAMES,
          });
          agedNudges.push({
            entityId: event.entityId,
            dir: event.dir,
            ageFrames: 0,
            durationFrames: PUSH_NUDGE_FRAMES,
          });
          break;
        }
        case "jewelFused": {
          let sumX = 0;
          let sumY = 0;
          for (const tile of event.tiles) {
            const pt = interiorCellToLogicalPixels(tile.x, tile.y);
            agedEffects.push({
              spriteId: "vfx_jewel_fusion",
              x: pt.x,
              y: pt.y,
              ageFrames: 0,
              durationFrames: FUSION_VFX_FRAMES,
            });
            sumX += pt.x + Math.floor(RETRO_TILE_SIZE / 2);
            sumY += pt.y + Math.floor(RETRO_TILE_SIZE / 2);
          }
          if (event.tiles.length > 0) {
            const cx = Math.round(sumX / event.tiles.length);
            const cy = Math.round(sumY / event.tiles.length);
            if (!reducedMotion) {
              agedStarbursts.push({
                x: cx,
                y: cy,
                variant: "combo",
                ageFrames: 0,
                durationFrames: 16,
              });
              pushScatterStars(agedStars, theme, cx, cy, 6, seed);
            }
            if (event.points > 0) {
              agedScorePopups.push({
                x: cx,
                y: cy,
                points: event.points,
                paletteOffset: seed,
                ageFrames: 0,
                durationFrames: 48,
              });
            }
          }
          break;
        }
        case "drifterCollected": {
          const center = tileCenterLogicalPixels(event.x, event.y);
          if (!reducedMotion) {
            agedFlashes.push({
              x: center.x,
              y: center.y,
              kind: "capture_ring",
              ageFrames: 0,
              durationFrames: 14,
            });
            if (event.pearlCompleted) {
              pushScatterStars(agedStars, theme, center.x, center.y, 4, seed);
            }
          }
          if (event.points > 0) {
            agedScorePopups.push({
              x: center.x,
              y: center.y,
              points: event.points,
              paletteOffset: seed,
              ageFrames: 0,
              durationFrames: 38,
            });
          }
          break;
        }
        case "pipDied": {
          if (!reducedMotion) {
            const center = tileCenterLogicalPixels(event.x, event.y);
            agedFlashes.push({
              x: center.x,
              y: center.y,
              kind: "white_burst",
              ageFrames: 0,
              durationFrames: 10,
            });
            pushScatterStars(agedStars, theme, center.x, center.y, 4, seed);
          }
          break;
        }
        case "dynamiteDetonated": {
          if (!reducedMotion) {
            const center = tileCenterLogicalPixels(event.x, event.y);
            agedStarbursts.push({
              x: center.x,
              y: center.y,
              variant: "crush",
              ageFrames: 0,
              durationFrames: 14,
            });
            pushScatterStars(
              agedStars,
              theme,
              center.x,
              center.y,
              event.kind === "dynamite_super" ? 6 : 4,
              seed,
            );
          }
          break;
        }
        case "currentDeflect": {
          const pt = interiorCellToLogicalPixels(
            Math.round(event.x),
            Math.round(event.y),
          );
          agedEffects.push({
            spriteId: "vfx_push_glint",
            x: pt.x,
            y: pt.y,
            ageFrames: 0,
            durationFrames: PUSH_NUDGE_FRAMES,
          });
          break;
        }
        case "bossDamaged": {
          bossHurtFlashFrames = BOSS_HURT_FLASH_FRAMES;
          const pt = interiorCellToLogicalPixels(
            Math.round(event.x),
            Math.round(event.y),
          );
          const center = tileCenterLogicalPixels(event.x, event.y);
          agedEffects.push({
            spriteId: "vfx_blast_core",
            x: pt.x,
            y: pt.y,
            ageFrames: 0,
            durationFrames: POP_VFX_FRAMES,
          });
          if (!reducedMotion) {
            agedStarbursts.push({
              x: center.x,
              y: center.y,
              variant: "combo",
              ageFrames: 0,
              durationFrames: 14,
            });
            pushScatterStars(agedStars, theme, center.x, center.y, 5, seed);
          }
          break;
        }
        case "bossDefeated": {
          const boss = currState.arena.boss;
          if (boss !== undefined) {
            for (let dy = 0; dy < boss.height; dy += 1) {
              for (let dx = 0; dx < boss.width; dx += 1) {
                const pt = interiorCellToLogicalPixels(
                  boss.anchorX + dx,
                  boss.anchorY + dy,
                );
                agedEffects.push({
                  spriteId: "vfx_blast_core",
                  x: pt.x,
                  y: pt.y,
                  ageFrames: 0,
                  durationFrames: FUSION_VFX_FRAMES,
                });
              }
            }
            const center = tileCenterLogicalPixels(
              boss.anchorX + (boss.width - 1) * 0.5,
              boss.anchorY + (boss.height - 1) * 0.5,
            );
            if (!reducedMotion) {
              agedStarbursts.push({
                x: center.x,
                y: center.y,
                variant: "combo",
                ageFrames: 0,
                durationFrames: 18,
              });
              pushScatterStars(agedStars, theme, center.x, center.y, 6, seed);
            }
            if (event.score > 0) {
              agedScorePopups.push({
                x: center.x,
                y: center.y,
                points: event.score,
                paletteOffset: seed,
                ageFrames: 0,
                durationFrames: 54,
              });
            }
          }
          break;
        }
        default:
          break;
      }
    }
  }

  let partyFrames: number | null = null;
  if (
    !suppressMotion &&
    (currState.phase === "level_clear" || currState.phase === "run_won")
  ) {
    const before = reset ? null : prevVfx.partyFrames;
    partyFrames = before === null ? 0 : before + elapsedFrames;
    const beat = Math.floor(partyFrames / RETRO_PARTY_BEAT_FRAMES);
    if (
      before === null ||
      Math.floor(before / RETRO_PARTY_BEAT_FRAMES) !== beat
    ) {
      const pipCenter = tileCenterLogicalPixels(
        currState.arena.pip.x,
        currState.arena.pip.y,
      );
      partyWaves = [
        {
          x: pipCenter.x,
          y: pipCenter.y,
          reachPx: PARTY_WAVE_REACH_PX,
          ageFrames: 0,
          durationFrames: PARTY_WAVE_DURATION_FRAMES,
        },
        ...partyWaves,
      ].slice(0, MAX_RETRO_PARTY_WAVES);
      const corners = PARTY_CORNERS.filter((_, i) => i % 2 === beat % 2);
      const origins: readonly (readonly [number, number])[] = [
        ...corners,
        [pipCenter.x, pipCenter.y],
      ];
      for (let i = 0; i < origins.length; i += 1) {
        const origin = origins[i];
        if (origin === undefined) {
          continue;
        }
        pushScatterStars(
          agedStars,
          theme,
          origin[0],
          origin[1],
          5,
          beat * 7 + i,
          36,
          0,
        );
      }
    }
  } else {
    partyWaves = [];
  }

  return {
    levelId: currState.levelId,
    lastTick: currState.tick,
    effects: agedEffects,
    nudges: agedNudges,
    bossHurtFlashFrames,
    starbursts: agedStarbursts,
    stars: agedStars,
    scorePopups: agedScorePopups,
    flashes: agedFlashes,
    knockouts: agedKnockouts,
    cheer,
    partyFrames,
    partyWaves,
    ambientTick,
    cast: advanceCastMotion(
      reset ? INITIAL_CAST_MOTION : prevVfx.cast,
      frame.prevState,
      currState,
      reducedMotion,
    ),
  };
}

function getBubbleSpriteAndFrame(
  kind: BubbleKind,
  fuseTicksRemaining: number | undefined,
  tick: number,
  options: PlanOptions,
): { readonly spriteId: SpriteId; readonly frameIndex: number } {
  switch (kind) {
    case "clear":
      return { spriteId: "bubble_clear", frameIndex: 0 };
    case "bounce1":
      return { spriteId: "bubble_bounce_1", frameIndex: 0 };
    case "bounce2":
      return { spriteId: "bubble_bounce_2", frameIndex: 0 };
    case "bounce3":
      return { spriteId: "bubble_bounce_3", frameIndex: 0 };
    case "dynamite_std":
      if (fuseTicksRemaining !== undefined) {
        return {
          spriteId: "dynamite_std_fuse",
          frameIndex: loopFrame(
            options,
            "dynamite_std_fuse",
            tick,
            FUSE_CYCLE_TICKS,
          ),
        };
      }
      return { spriteId: "dynamite_std_idle", frameIndex: 0 };
    case "dynamite_super":
      if (fuseTicksRemaining !== undefined) {
        return {
          spriteId: "dynamite_super_fuse",
          frameIndex: loopFrame(
            options,
            "dynamite_super_fuse",
            tick,
            FUSE_CYCLE_TICKS,
          ),
        };
      }
      return { spriteId: "dynamite_super_idle", frameIndex: 0 };
    case "jewel":
      return {
        spriteId: "jewel",
        frameIndex: loopFrame(options, "jewel", tick, JEWEL_CYCLE_TICKS),
      };
  }
}

function getBouncePipOverlay(
  kind: BubbleKind,
  remainingBounces: number,
): BouncePipOverlay | null {
  if (kind !== "bounce1" && kind !== "bounce2" && kind !== "bounce3") {
    return null;
  }
  if (remainingBounces <= 0) {
    return {
      mode: "hollow_ring",
      count: 0,
      color: RETRO_FOREGROUND_PALETTE.bubbleClear,
    };
  }
  return {
    mode: "solid",
    count: Math.min(3, remainingBounces),
    color: getBounceTierColor(remainingBounces),
  };
}

function collectPrevBubblePositions(
  state: Readonly<RunState>,
): ReadonlyMap<number, { readonly x: number; readonly y: number }> {
  const map = new Map<number, { readonly x: number; readonly y: number }>();
  for (const row of state.arena.bubbles.resting) {
    for (const b of row) {
      if (b !== null) {
        map.set(b.entityId, { x: b.x, y: b.y });
      }
    }
  }
  for (const s of state.arena.bubbles.sliding) {
    map.set(s.entityId, { x: s.x, y: s.y });
  }
  return map;
}

function planTiles(state: Readonly<RunState>): PlannedSpriteDraw[] {
  const { arena } = state;
  const floorId = getThemeTileSpriteId(arena.theme, "floor");
  const innerId = getThemeTileSpriteId(arena.theme, "wall_inner");
  const tiles: PlannedSpriteDraw[] = [];

  for (let iy = 0; iy < ARENA_HEIGHT; iy += 1) {
    for (let ix = 0; ix < ARENA_WIDTH; ix += 1) {
      const pt = interiorCellToLogicalPixels(ix, iy);
      const isInnerWall = arena.walls[iy]?.[ix] === true;
      tiles.push({
        spriteId: isInnerWall ? innerId : floorId,
        frameIndex: isInnerWall ? 0 : (ix + iy) % 2,
        x: pt.x,
        y: pt.y,
        flipX: false,
        alpha: 1,
      });
    }
  }

  return tiles;
}

function currentDirToSpriteId(dir: CardinalDir): SpriteId {
  switch (dir) {
    case "up":
      return "current_n";
    case "right":
      return "current_e";
    case "down":
      return "current_s";
    case "left":
      return "current_w";
  }
}

function planCurrents(
  state: Readonly<RunState>,
  options: PlanOptions,
): PlannedSpriteDraw[] {
  const { currentGrid } = state.arena;
  if (currentGrid === undefined) {
    return [];
  }

  const draws: PlannedSpriteDraw[] = [];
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
      const pt = interiorCellToLogicalPixels(x, y);
      const spriteId = currentDirToSpriteId(dir);
      draws.push({
        spriteId,
        frameIndex: loopFrame(
          options,
          spriteId,
          state.tick,
          CURRENT_CYCLE_TICKS,
        ),
        x: pt.x,
        y: pt.y,
        flipX: false,
        alpha: 0.6,
      });
    }
  }
  return draws;
}

function planAmmoSpawners(
  state: Readonly<RunState>,
  options: PlanOptions,
): PlannedSpriteDraw[] {
  const level = state.levels[state.levelIndex];
  if (level?.mode !== "showcase" || level.boss === undefined) {
    return [];
  }
  // Spawners stop refilling once the Abyssal Kraken is defeated.
  if ((state.arena.boss?.hp ?? 0) <= 0) {
    return [];
  }

  const frameIndex = loopFrame(
    options,
    "ammo_spawner",
    state.tick,
    SPAWNER_CYCLE_TICKS,
  );
  return level.boss.ammoSpawners.map((coord) => {
    const pt = interiorCellToLogicalPixels(coord.x, coord.y);
    return {
      spriteId: "ammo_spawner",
      frameIndex,
      x: pt.x,
      y: pt.y,
      flipX: false,
      alpha: 0.9,
    };
  });
}

function planFloorHighlights(
  state: Readonly<RunState>,
  reducedMotion: boolean,
): PlannedFloorHighlight[] {
  const { arena, tick } = state;
  const highlights: PlannedFloorHighlight[] = [];

  const addDynamiteBlast = (bubble: RestingBubble | SlidingBubble): void => {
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
        ? RETRO_FOREGROUND_PALETTE.telegraphDanger
        : RETRO_FOREGROUND_PALETTE.telegraphWarn;

    const tiles = computeBlastTiles(
      arena.walls,
      Math.round(bubble.x),
      Math.round(bubble.y),
      bubble.kind,
    );
    for (const tile of tiles) {
      const pt = interiorCellToLogicalPixels(tile.x, tile.y);
      highlights.push({
        kind: "blast_outline",
        x: pt.x,
        y: pt.y,
        color,
        dashed: !pulseOn && !reducedMotion,
      });
    }
  };

  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      const bubble = arena.bubbles.resting[y]?.[x] ?? null;
      if (bubble !== null) {
        addDynamiteBlast(bubble);
      }
    }
  }
  for (const sliding of arena.bubbles.sliding) {
    addDynamiteBlast(sliding);
  }

  for (const enemy of arena.enemies) {
    if (enemy.state !== "active" || enemy.telegraphKind === undefined) {
      continue;
    }
    if (enemy.telegraphKind === "push" && enemy.pushTarget !== undefined) {
      const pt = interiorCellToLogicalPixels(
        enemy.pushTarget.x,
        enemy.pushTarget.y,
      );
      highlights.push({
        kind: "push_target",
        x: pt.x,
        y: pt.y,
        color: RETRO_FOREGROUND_PALETTE.telegraphWarn,
        dashed: false,
      });
    } else if (enemy.telegraphKind === "spit") {
      const delta = DIR_DELTA[enemy.dir];
      const startX = Math.round(enemy.x);
      const startY = Math.round(enemy.y);
      const activeBoss =
        arena.boss !== undefined && arena.boss.hp > 0 ? arena.boss : undefined;
      for (let step = 1; step <= SQUID_SPIT_LOS_MAX; step += 1) {
        const tx = startX + delta.x * step;
        const ty = startY + delta.y * step;
        if (!inBounds(tx, ty)) {
          break;
        }
        if (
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
        const pt = interiorCellToLogicalPixels(tx, ty);
        highlights.push({
          kind: "spit_lane",
          x: pt.x,
          y: pt.y,
          color: RETRO_FOREGROUND_PALETTE.inkTrapPrimary,
          dashed: true,
        });
      }
    }
  }

  const boss = arena.boss;
  const level = state.levels[state.levelIndex];
  const bossCfg = level?.mode === "showcase" ? level.boss : undefined;
  if (boss !== undefined && boss.hp > 0 && bossCfg !== undefined) {
    if (boss.slamState.status === "telegraphing") {
      const urgent = boss.slamState.ticksRemaining <= 15;
      const pulseOn = reducedMotion
        ? true
        : Math.floor(tick / (urgent ? 3 : 5)) % 2 === 0;
      const color =
        urgent || pulseOn
          ? RETRO_FOREGROUND_PALETTE.telegraphDanger
          : RETRO_FOREGROUND_PALETTE.telegraphWarn;
      for (const laneId of boss.slamState.activeLanes) {
        for (const tile of bossCfg.slamLanes[laneId]) {
          const pt = interiorCellToLogicalPixels(tile.x, tile.y);
          highlights.push({
            kind: "tentacle_telegraph",
            x: pt.x,
            y: pt.y,
            color,
            dashed: !pulseOn && !reducedMotion,
          });
        }
      }
    } else if (boss.slamState.status === "striking") {
      for (const laneId of boss.slamState.activeLanes) {
        for (const tile of bossCfg.slamLanes[laneId]) {
          const pt = interiorCellToLogicalPixels(tile.x, tile.y);
          highlights.push({
            kind: "tentacle_slam",
            x: pt.x,
            y: pt.y,
            color: RETRO_FOREGROUND_PALETTE.telegraphDanger,
            dashed: false,
          });
        }
      }
    }
  }

  return highlights;
}

/** How many pixels a passing party wave lifts a resting Bubble at (cx, cy). */
function retroWaveHopPx(
  waves: readonly ActiveRetroWave[],
  cx: number,
  cy: number,
): number {
  let height = 0;
  for (const wave of waves) {
    const left = Math.max(0, 1 - wave.ageFrames / wave.durationFrames);
    const radius = wave.reachPx * (1 - left ** 1.8);
    const strength = left ** 1.2;
    const offset =
      (Math.hypot(cx - wave.x, cy - wave.y) - radius) / PARTY_WAVE_WIDTH_PX;
    height += strength * 9 * Math.exp(-offset * offset * 1.6);
  }
  return Math.round(Math.min(12, height));
}

function planBubbles(
  frame: RenderFrame,
  vfxState: RetroVfxState,
  options: PlanOptions,
  interpolate: boolean,
  fastForward: boolean,
): PlannedBubbleDraw[] {
  const { prevState, currState, alpha } = frame;
  const { arena, tick } = currState;
  const prevPositions = collectPrevBubblePositions(prevState);
  const nudgesById = new Map<number, ActiveBubbleNudge>();
  for (const nudge of vfxState.nudges) {
    nudgesById.set(nudge.entityId, nudge);
  }
  const hasWaves =
    vfxState.partyWaves.length > 0 && !options.reducedMotion && !fastForward;

  const planned: PlannedBubbleDraw[] = [];

  for (let y = 0; y < ARENA_HEIGHT; y += 1) {
    for (let x = 0; x < ARENA_WIDTH; x += 1) {
      const bubble = arena.bubbles.resting[y]?.[x] ?? null;
      if (bubble === null) {
        continue;
      }
      const base = interiorCellToLogicalPixels(x, y);
      const nudge = nudgesById.get(bubble.entityId);
      const offset =
        nudge !== undefined && !options.reducedMotion
          ? dirOffsetPixels(nudge.dir, nudge.ageFrames < 4 ? 2 : 1)
          : { x: 0, y: 0 };
      const hopPx = hasWaves
        ? retroWaveHopPx(
            vfxState.partyWaves,
            base.x + RETRO_TILE_SIZE * 0.5,
            base.y + RETRO_TILE_SIZE * 0.5,
          )
        : 0;

      const { spriteId, frameIndex } = getBubbleSpriteAndFrame(
        bubble.kind,
        bubble.fuseTicksRemaining,
        tick,
        options,
      );

      planned.push({
        spriteId,
        frameIndex,
        x: base.x + offset.x,
        y: base.y + offset.y - hopPx,
        flipX: false,
        alpha: 1,
        bouncePips: getBouncePipOverlay(
          bubble.kind,
          initialBouncesForKind(bubble.kind),
        ),
        hopPx,
      });
    }
  }

  const sliding = [...arena.bubbles.sliding].sort(
    (a, b) => a.entityId - b.entityId,
  );
  for (const bubble of sliding) {
    const prev = prevPositions.get(bubble.entityId);
    const pos = snapTilePositionToLogicalPixels(
      prev?.x,
      prev?.y,
      bubble.x,
      bubble.y,
      alpha,
      interpolate,
    );
    const { spriteId, frameIndex } = getBubbleSpriteAndFrame(
      bubble.kind,
      bubble.fuseTicksRemaining,
      tick,
      options,
    );

    planned.push({
      spriteId,
      frameIndex,
      x: pos.x,
      y: pos.y,
      flipX: false,
      alpha: 1,
      bouncePips: getBouncePipOverlay(bubble.kind, bubble.remainingBounces),
      hopPx: 0,
    });
  }

  return planned;
}

interface EnemySpriteChoice {
  readonly spriteId: SpriteId;
  readonly frameIndex: number;
  readonly flipX: boolean;
  readonly telegraphDir: CardinalDir | null;
}

/** The attack an Enemy is showing, or null. Drift Urchins never attack. */
function getAttackSpriteId(
  archetype: EnemyArchetype,
  kind: EnemyTelegraphKind,
  dir: CardinalDir,
): SpriteId | null {
  if (archetype === "urchin") {
    return null;
  }
  const base =
    archetype === "squid"
      ? (`squid_${kind}_telegraph` as const)
      : (`${archetype}_telegraph` as const);
  return dir === "down" ? base : `${base}_${dir === "up" ? "up" : "h"}`;
}

function getEnemySpriteChoice(
  enemy: EnemyState,
  state: Readonly<RunState>,
  motion: EnemyMotion | undefined,
  options: PlanOptions,
  panicking: boolean,
): EnemySpriteChoice {
  const { tick, rules } = state;
  const { archetype } = enemy;
  // Offset by ID so a group of Enemies does not move and blink in step.
  const ownTick = tick + enemy.entityId * 23;

  if (enemy.state === "incubating") {
    const spriteId = `${archetype}_incubating` as const;
    const count = options.frameCount(spriteId);
    const sleepFrames = Math.max(1, Math.floor(count * EGG_SLEEP_SHARE));
    const asleep = enemy.stateTicks > rules.incubationTicks;
    return {
      spriteId,
      frameIndex: options.reducedMotion
        ? asleep
          ? 0
          : count - 1
        : asleep
          ? Math.floor(
              ((ownTick % EGG_SLEEP_CYCLE_TICKS) / EGG_SLEEP_CYCLE_TICKS) *
                sleepFrames,
            )
          : playOnceFrame(
              count,
              rules.incubationTicks - enemy.stateTicks,
              rules.incubationTicks,
            ),
      flipX: false,
      telegraphDir: null,
    };
  }

  if (enemy.state === "trapped") {
    const spriteId = `${archetype}_trapped` as const;
    return {
      spriteId,
      frameIndex: loopFrame(
        options,
        spriteId,
        ownTick,
        ENEMY_TRAPPED_CYCLE_TICKS,
      ),
      flipX: false,
      telegraphDir: null,
    };
  }

  const telegraphDir = enemy.telegraphKind !== undefined ? enemy.dir : null;
  const attack = motion?.attack ?? null;
  const attackKind = enemy.telegraphKind ?? attack?.kind;
  const attackId =
    attackKind !== undefined
      ? getAttackSpriteId(archetype, attackKind, enemy.dir)
      : null;
  if (attackId !== null) {
    const count = options.frameCount(attackId);
    const elapsed = attack === null ? 0 : tick - attack.startTick;
    const warning = attack?.warningTicks ?? 1;
    const progress =
      elapsed < warning
        ? (elapsed / warning) * ATTACK_WARNING_SHARE
        : ATTACK_WARNING_SHARE +
          ((elapsed - warning) / ENEMY_STRIKE_TICKS) *
            (1 - ATTACK_WARNING_SHARE);
    return {
      spriteId: attackId,
      frameIndex: options.reducedMotion ? 0 : playOnceFrame(count, progress, 1),
      flipX: enemy.dir === "left",
      telegraphDir,
    };
  }

  const { spriteId, flipX } = spriteForView(
    ENEMY_MOVE_VIEWS[archetype],
    motion?.turn.view ?? viewForDir(enemy.dir),
  );
  const moveCycle = panicking
    ? Math.max(12, Math.round(ENEMY_MOVE_CYCLE_TICKS[archetype] * 0.5))
    : ENEMY_MOVE_CYCLE_TICKS[archetype];
  return {
    spriteId,
    frameIndex: loopFrame(options, spriteId, ownTick, moveCycle),
    flipX,
    telegraphDir,
  };
}

function planEnemies(
  frame: RenderFrame,
  vfxState: RetroVfxState,
  options: PlanOptions,
  interpolate: boolean,
  fastForward: boolean,
): PlannedEnemyDraw[] {
  const { prevState, currState, alpha } = frame;
  const { cast } = vfxState;
  const prevById = new Map(
    prevState.arena.enemies.map((e) => [e.entityId, e] as const),
  );
  const enemies = [...currState.arena.enemies]
    .filter((e) => e.state !== "eliminated")
    .sort((a, b) => a.entityId - b.entityId);

  return enemies.map((enemy) => {
    const prev = prevById.get(enemy.entityId);
    const pos = snapTilePositionToLogicalPixels(
      prev?.x,
      prev?.y,
      enemy.x,
      enemy.y,
      alpha,
      interpolate && enemy.state === "active",
    );
    const dread =
      enemy.state === "active" && !options.reducedMotion && !fastForward
        ? enemyDread(enemy, currState)
        : 0;
    const panicking = dread > 0 && enemy.telegraphKind === undefined;
    const choice = getEnemySpriteChoice(
      enemy,
      currState,
      cast.enemies.get(enemy.entityId),
      options,
      panicking,
    );
    const trappedWarning =
      enemy.state === "trapped" &&
      enemy.stateTicks <= currState.rules.trappedWarningTicks;
    const wobbleX =
      trappedWarning && !options.reducedMotion
        ? Math.floor(currState.tick / 3) % 2 === 0
          ? -1
          : 1
        : panicking
          ? Math.round(
              Math.sin(vfxState.ambientTick * 1.35 + enemy.entityId * 1.7) *
                (1 + dread * 1.5),
            )
          : 0;

    return {
      spriteId: choice.spriteId,
      frameIndex: choice.frameIndex,
      x: pos.x + wobbleX,
      y: pos.y,
      flipX: choice.flipX,
      alpha: 1,
      ...(panicking
        ? { scaleX: 1 - 0.1 * dread, scaleY: 1 + 0.14 * dread }
        : {}),
      telegraphDir: choice.telegraphDir,
      trappedWarningRing: trappedWarning && options.reducedMotion,
      silhouetteArchetype:
        enemy.state === "incubating" || enemy.state === "trapped"
          ? enemy.archetype
          : null,
      silhouetteMode:
        enemy.state === "incubating" || enemy.state === "trapped"
          ? enemy.state
          : null,
      dread,
    };
  });
}

/** Plan crushed Enemies flattening and tumbling off the Retro playfield. */
function planKnockouts(
  vfxState: RetroVfxState,
  options: PlanOptions,
  fastForward: boolean,
): PlannedKnockoutDraw[] {
  if (options.reducedMotion || fastForward) {
    return [];
  }
  return vfxState.knockouts.map((k) => {
    const spriteId = ENEMY_MOVE_VIEWS[k.archetype][4];
    if (k.ageFrames < KNOCKOUT_SPLAT_FRAMES) {
      const squash = Math.min(1, k.ageFrames / (KNOCKOUT_SPLAT_FRAMES * 0.35));
      return {
        entityId: k.entityId,
        archetype: k.archetype,
        spriteId,
        frameIndex: 0,
        x: Math.round(k.originX),
        y: Math.round(k.originY),
        flipX: false,
        alpha: 1,
        scaleX: 1 + 0.42 * squash,
        scaleY: 1 - 0.62 * squash,
        rotationRad: 0,
        squash,
      };
    }
    const tSec = (k.ageFrames - KNOCKOUT_SPLAT_FRAMES) / FRAMES_PER_SEC;
    const flightSec = KNOCKOUT_DURATION_SEC - KNOCKOUT_SPLAT_SEC;
    const left = Math.max(0, 1 - tSec / flightSec);
    const fade = Math.min(1, left * 3.4);
    const baseScale =
      (1 + 0.3 * Math.sin(Math.min(1, tSec * 2.2) * Math.PI)) * fade;
    const squash = -0.3 * Math.sin(Math.min(1, tSec / 0.24) * Math.PI);
    return {
      entityId: k.entityId,
      archetype: k.archetype,
      spriteId,
      frameIndex: 0,
      x: Math.round(k.originX + k.vx * tSec),
      y: Math.round(k.originY + k.vy * tSec + 210 * tSec * tSec),
      flipX: false,
      alpha: fade,
      scaleX: baseScale * (1 + 0.3 * squash),
      scaleY: baseScale * (1 - 0.3 * squash),
      rotationRad: k.spin * tSec * 12.5,
      squash,
    };
  });
}

/** Pick Pip's sprite for swimming, pushing, turning or idling. */
function getPipSpriteChoice(
  frame: RenderFrame,
  cast: CastMotion,
  options: PlanOptions,
): Pick<PlannedPipDraw, "spriteId" | "frameIndex" | "flipX"> {
  const { prevState, currState, events } = frame;
  const { pip } = currState.arena;
  const prevPip = prevState.arena.pip;
  const { rules, tick } = currState;
  const motion = cast.pip;
  const facingView = viewForDir(pip.facing);
  const view = motion?.turn.view ?? facingView;

  // Without motion history, the push cooldown tells how long ago Pip pushed.
  const cooldownElapsed = rules.pushCooldownTicks - pip.pushCooldownTicks;
  const pushElapsed =
    motion === null
      ? cooldownElapsed < 5
        ? cooldownElapsed
        : Infinity
      : motion.push !== null && motion.push.dir === pip.facing
        ? tick - motion.push.startTick
        : Infinity;
  // A push that starts mid-turn waits for Pip to face the Bubble.
  if (pushElapsed < PIP_PUSH_TICKS && view === facingView) {
    const spriteId =
      pip.facing === "up"
        ? "pip_push_up"
        : pip.facing === "down"
          ? "pip_push_down"
          : "pip_push_h";
    return {
      spriteId,
      frameIndex: options.reducedMotion
        ? 0
        : playOnceFrame(
            options.frameCount(spriteId),
            pushElapsed,
            PIP_PUSH_TICKS,
          ),
      flipX: pip.facing === "left",
    };
  }

  const lastMovedTick = motion?.lastMovedTick ?? -Infinity;
  const swimming =
    events.some((e) => e.type === "pipMoved") ||
    Math.abs(pip.x - prevPip.x) + Math.abs(pip.y - prevPip.y) > EPS ||
    tick - lastMovedTick <= SWIM_HOLD_TICKS;
  const turning = view % 2 === 1;
  const { spriteId, flipX } = spriteForView(
    swimming ? PIP_SWIM_VIEWS : PIP_IDLE_VIEWS,
    view,
  );
  if (swimming || turning) {
    return {
      spriteId,
      frameIndex: loopFrame(options, spriteId, tick, PIP_SWIM_CYCLE_TICKS),
      flipX,
    };
  }
  // Each rest starts the idle loop from its first frame, so the glances and
  // the blink always come within one loop.
  const idleSince = Math.max(
    0,
    lastMovedTick + SWIM_HOLD_TICKS,
    motion?.push != null ? motion.push.startTick + PIP_PUSH_TICKS : 0,
  );
  return {
    spriteId,
    frameIndex: loopFrame(
      options,
      spriteId,
      Math.max(0, tick - idleSince),
      PIP_IDLE_CYCLE_TICKS,
    ),
    flipX,
  };
}

function planPip(
  frame: RenderFrame,
  vfxState: RetroVfxState,
  options: PlanOptions,
  interpolate: boolean,
  fastForward: boolean,
): PlannedPipDraw {
  const { prevState, currState, alpha, events } = frame;
  const { cast } = vfxState;
  const { pip } = currState.arena;
  const prevPip = prevState.arena.pip;
  const { rules, tick } = currState;

  const pos = snapTilePositionToLogicalPixels(
    prevPip.x,
    prevPip.y,
    pip.x,
    pip.y,
    alpha,
    interpolate,
  );

  if (currState.phase === "player_dying" || !pip.alive) {
    return {
      spriteId: "pip_dying",
      frameIndex: playOnceFrame(
        options.frameCount("pip_dying"),
        rules.playerDyingTicks - currState.phaseTicksRemaining,
        rules.playerDyingTicks,
      ),
      x: pos.x,
      y: pos.y,
      flipX: false,
      alpha: 1,
      statusRingColor: null,
      cheer: 0,
      hopPx: 0,
      celebrating: false,
    };
  }

  let drawAlpha = 1;
  let statusRingColor: string | null = null;
  if (pip.invisTicks > 0) {
    const warning = pip.invisTicks <= rules.invisWarningTicks;
    if (options.reducedMotion) {
      drawAlpha = 0.55;
      statusRingColor = RETRO_FOREGROUND_PALETTE.invisViolet;
    } else if (warning) {
      drawAlpha = Math.floor(tick / 6) % 2 === 0 ? 0.45 : 0.85;
    } else {
      drawAlpha = 0.45;
    }
  } else if (pip.invulnTicks > 0) {
    if (options.reducedMotion) {
      drawAlpha = 0.85;
      statusRingColor = RETRO_FOREGROUND_PALETTE.pipPrimary;
    } else {
      drawAlpha = Math.floor(tick / 4) % 2 === 0 ? 0.5 : 1;
    }
  }

  let spriteChoice = getPipSpriteChoice(frame, cast, options);
  const suppressMotion = options.reducedMotion || fastForward;
  const celebrating =
    !suppressMotion &&
    (currState.phase === "level_clear" || currState.phase === "run_won");
  let cheer = 0;
  let hopPx = 0;

  if (celebrating) {
    const partySec = (vfxState.partyFrames ?? 0) / FRAMES_PER_SEC;
    cheer = 1;
    hopPx = Math.round(
      Math.abs(Math.sin((partySec * Math.PI) / PARTY_BEAT_SEC)) * 10,
    );
    const baseView = cast.pip?.turn.view ?? viewForDir(pip.facing);
    const spinView = ((baseView + Math.floor(partySec * 9.6)) % 8) as CastView;
    const spun = spriteForView(PIP_IDLE_VIEWS, spinView);
    spriteChoice = {
      ...spun,
      frameIndex: loopFrame(options, spun.spriteId, tick, PIP_SWIM_CYCLE_TICKS),
    };
  } else if (!suppressMotion && vfxState.cheer !== null) {
    const cheerAgeSec = vfxState.cheer.ageFrames / FRAMES_PER_SEC;
    const cheerPart =
      vfxState.cheer.ageFrames / Math.max(1, vfxState.cheer.durationFrames);
    cheer = Math.min(1, Math.max(0, (1 - cheerPart) * 2.5));
    const lastMovedTick = cast.pip?.lastMovedTick ?? -Infinity;
    const swimming =
      events.some((e) => e.type === "pipMoved") ||
      Math.abs(pip.x - prevPip.x) + Math.abs(pip.y - prevPip.y) > EPS ||
      tick - lastMovedTick <= SWIM_HOLD_TICKS;
    const hopAmp = swimming ? 6 : 11;
    hopPx = Math.round(cheer * Math.abs(Math.sin(cheerAgeSec * 10.5)) * hopAmp);
    if (vfxState.cheer.spins > 0) {
      const eased = 1 - (1 - Math.min(1, cheerPart)) ** 2;
      const baseView = cast.pip?.turn.view ?? viewForDir(pip.facing);
      const spinView = ((baseView +
        Math.round(vfxState.cheer.spins * 8 * eased)) %
        8) as CastView;
      const spun = spriteForView(PIP_IDLE_VIEWS, spinView);
      spriteChoice = {
        ...spun,
        frameIndex: loopFrame(
          options,
          spun.spriteId,
          tick,
          PIP_SWIM_CYCLE_TICKS,
        ),
      };
    }
  }

  const hopFactor = hopPx / 11;
  return {
    ...spriteChoice,
    x: pos.x,
    y: pos.y - hopPx,
    alpha: drawAlpha,
    ...(hopPx > 0
      ? { scaleX: 1 - 0.08 * hopFactor, scaleY: 1 + 0.1 * hopFactor }
      : {}),
    statusRingColor,
    cheer,
    hopPx,
    celebrating,
  };
}

function planInkTraps(
  frame: RenderFrame,
  options: PlanOptions,
  interpolate: boolean,
): PlannedSpriteDraw[] {
  const { prevState, currState, alpha } = frame;
  const prevById = new Map(
    prevState.arena.inkTraps.map((t) => [t.entityId, t] as const),
  );
  const traps = [...currState.arena.inkTraps].sort(
    (a, b) => a.entityId - b.entityId,
  );
  const frameIndex = loopFrame(options, "ink_trap", currState.tick, 32);

  return traps.map((trap) => {
    const prev = prevById.get(trap.entityId);
    const pos = snapTilePositionToLogicalPixels(
      prev?.x,
      prev?.y,
      trap.x,
      trap.y,
      alpha,
      interpolate,
    );
    return {
      spriteId: "ink_trap",
      frameIndex,
      x: pos.x,
      y: pos.y,
      flipX: trap.dir === "left",
      alpha: 1,
    };
  });
}

function planDrifters(
  frame: RenderFrame,
  options: PlanOptions,
  interpolate: boolean,
): PlannedSpriteDraw[] {
  const { prevState, currState, alpha } = frame;
  const prevById = new Map(
    prevState.arena.drifters.map((d) => [d.entityId, d] as const),
  );
  const drifters = [...currState.arena.drifters].sort(
    (a, b) => a.entityId - b.entityId,
  );

  return drifters.map((drifter) => {
    const prev = prevById.get(drifter.entityId);
    const pos = snapTilePositionToLogicalPixels(
      prev?.x,
      prev?.y,
      drifter.x,
      drifter.y,
      alpha,
      interpolate,
    );
    let spriteId: SpriteId;
    if (drifter.kind === "pearl") {
      const lower = drifter.letter.toLowerCase() as "p" | "e" | "a" | "r" | "l";
      spriteId = `drifter_pearl_${lower}`;
    } else if (drifter.kind === "freeze") {
      spriteId = "drifter_freeze";
    } else {
      spriteId = "drifter_invis";
    }
    return {
      spriteId,
      frameIndex: loopFrame(
        options,
        spriteId,
        currState.tick + drifter.entityId * 23,
        DRIFTER_CYCLE_TICKS,
      ),
      x: pos.x,
      y: pos.y,
      flipX: false,
      alpha: 1,
    };
  });
}

function planExplosions(
  state: Readonly<RunState>,
  options: PlanOptions,
): PlannedSpriteDraw[] {
  const total = Math.max(1, state.rules.blastLethalTicks);
  return state.arena.explosions.map((tile) => {
    const pt = interiorCellToLogicalPixels(tile.x, tile.y);
    const elapsed = Math.max(0, total - tile.ticksRemaining);
    const spriteId = tile.isCore ? "vfx_blast_core" : "vfx_blast_arm";
    return {
      spriteId,
      frameIndex: playOnceFrame(options.frameCount(spriteId), elapsed, total),
      x: pt.x,
      y: pt.y,
      flipX: false,
      alpha: 1,
    };
  });
}

function planVfxDraws(
  vfxState: RetroVfxState,
  options: PlanOptions,
): PlannedSpriteDraw[] {
  return vfxState.effects.map((fx) => {
    const frameIndex = playOnceFrame(
      options.frameCount(fx.spriteId),
      fx.ageFrames,
      fx.durationFrames,
    );
    return {
      spriteId: fx.spriteId,
      frameIndex,
      x: fx.x,
      y: fx.y,
      flipX: false,
      alpha: 1,
    };
  });
}

/** Sprite of the Abyssal Kraken in one of its three phases. */
export function krakenSpriteId(phase: 1 | 2 | 3): SpriteId {
  return KRAKEN_SPRITES[phase];
}

function planBoss(
  state: Readonly<RunState>,
  vfxState: RetroVfxState,
  options: PlanOptions,
): PlannedBossDraw | null {
  const { boss } = state.arena;
  if (boss === undefined || boss.hp <= 0) {
    return null;
  }

  const pt = interiorCellToLogicalPixels(boss.anchorX, boss.anchorY);
  const spriteId = krakenSpriteId(boss.phase);
  const frameIndex = loopFrame(
    options,
    spriteId,
    state.tick,
    KRAKEN_CYCLE_TICKS[boss.phase],
  );
  const hurtFlash =
    vfxState.bossHurtFlashFrames > 0 &&
    (options.reducedMotion || vfxState.bossHurtFlashFrames % 4 < 2);

  let shield: PlannedSpriteDraw | null = null;
  if (boss.shieldTicks > 0) {
    const shieldWarning = boss.shieldTicks <= 15;
    const shieldAlpha = options.reducedMotion
      ? SHIELD_ALPHA
      : shieldWarning && Math.floor(state.tick / 3) % 2 === 0
        ? SHIELD_ALPHA * 0.4
        : SHIELD_ALPHA;
    shield = {
      spriteId: "kraken_shield",
      frameIndex: loopFrame(
        options,
        "kraken_shield",
        state.tick,
        KRAKEN_SHIELD_CYCLE_TICKS,
      ),
      x: pt.x,
      y: pt.y,
      flipX: false,
      alpha: shieldAlpha,
    };
  }

  return {
    spriteId,
    frameIndex,
    x: pt.x,
    y: pt.y,
    flipX: false,
    alpha: hurtFlash && !options.reducedMotion ? 0.65 : 1,
    shield,
    hurtFlash,
    hp: boss.hp,
    maxHp: boss.maxHp,
    vulnerable: boss.shieldTicks === 0,
  };
}

function planTentacles(
  state: Readonly<RunState>,
  options: PlanOptions,
): PlannedSpriteDraw[] {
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

  const isStriking = boss.slamState.status === "striking";
  const spriteId: SpriteId = isStriking
    ? "kraken_tentacle_slam"
    : "kraken_tentacle_telegraph";
  const frameIndex = options.reducedMotion
    ? 0
    : isStriking
      ? playOnceFrame(
          options.frameCount(spriteId),
          12 - boss.slamState.ticksRemaining,
          12,
        )
      : loopFrame(
          options,
          spriteId,
          state.tick,
          TENTACLE_TELEGRAPH_CYCLE_TICKS,
        );

  const draws: PlannedSpriteDraw[] = [];
  for (const laneId of boss.slamState.activeLanes) {
    for (const tile of bossCfg.slamLanes[laneId]) {
      const pt = interiorCellToLogicalPixels(tile.x, tile.y);
      draws.push({
        spriteId,
        frameIndex,
        x: pt.x,
        y: pt.y,
        flipX: false,
        alpha: 1,
      });
    }
  }
  return draws;
}

/** Plan the rising, wobbling air bubbles above `floorY` after `t` frames of drift. */
export function planRisingAirBubbles(
  t: number,
  floorY: number,
): PlannedAmbientBubbleDraw[] {
  const bubbleCount = 12;
  const spanY = floorY + 26;
  const draws: PlannedAmbientBubbleDraw[] = [];

  for (let i = 0; i < bubbleCount; i += 1) {
    const diameterPx =
      AMBIENT_BUBBLE_DIAMETERS[i % AMBIENT_BUBBLE_DIAMETERS.length] ?? 22;
    const baseX = Math.round(
      ((i * 53 + 22) % (RETRO_PLAYFIELD_WIDTH - 36)) + 8,
    );
    const speed = 0.55 + (i % 4) * 0.22;
    const phaseOffset = i * 39;
    const rawY = floorY - ((t * speed + phaseOffset) % spanY);
    const sway = Math.round(Math.sin(t * 0.045 + i * 1.3) * 3);
    const y = Math.round(rawY);
    if (y >= floorY - 4 || y + diameterPx <= 0) {
      continue;
    }
    const layer: "back" | "front" = i % 3 === 0 ? "front" : "back";
    draws.push({
      x: Math.max(
        2,
        Math.min(RETRO_PLAYFIELD_WIDTH - diameterPx - 2, baseX + sway),
      ),
      y,
      diameterPx,
      wobbleStep:
        (Math.floor(t / AMBIENT_WOBBLE_FRAMES) + i * 5) % AMBIENT_WOBBLE_STEPS,
      layer,
      alpha: layer === "front" ? 0.78 : 0.62,
    });
  }

  return draws;
}

function planAmbientBubbles(
  vfxState: RetroVfxState,
  options: PlanOptions,
  fastForward: boolean,
): PlannedAmbientBubbleDraw[] {
  return options.reducedMotion || fastForward
    ? []
    : planRisingAirBubbles(vfxState.ambientTick, HUD_DIVIDER_Y);
}

function planFlashes(
  vfxState: RetroVfxState,
  options: PlanOptions,
  fastForward: boolean,
): PlannedCaptureFlashDraw[] {
  if (options.reducedMotion || fastForward) {
    return [];
  }
  return vfxState.flashes.map((f) => {
    const progress = f.ageFrames / Math.max(1, f.durationFrames);
    const frameIndex = Math.min(
      CAPTURE_FLASH_FRAME_COUNT - 1,
      Math.floor(progress * CAPTURE_FLASH_FRAME_COUNT),
    );
    return {
      kind: f.kind,
      frameIndex,
      x: Math.round(f.x),
      y: Math.round(f.y),
      alpha: 1,
    };
  });
}

function planStarbursts(
  vfxState: RetroVfxState,
  options: PlanOptions,
  fastForward: boolean,
): PlannedStarburstDraw[] {
  if (options.reducedMotion || fastForward) {
    return [];
  }
  return vfxState.starbursts.map((sb) => {
    const progress = sb.ageFrames / Math.max(1, sb.durationFrames);
    const frameIndex = Math.min(
      STARBURST_FRAME_COUNT - 1,
      Math.floor(progress * STARBURST_FRAME_COUNT),
    );
    return {
      variant: sb.variant,
      frameIndex,
      x: Math.round(sb.x),
      y: Math.round(sb.y),
      alpha: 1,
    };
  });
}

function planScatterStars(
  vfxState: RetroVfxState,
  options: PlanOptions,
  fastForward: boolean,
): PlannedScatterStarDraw[] {
  if (options.reducedMotion || fastForward) {
    return [];
  }
  const draws: PlannedScatterStarDraw[] = [];
  for (const s of vfxState.stars) {
    const t = s.ageFrames;
    if (t < 0) {
      continue;
    }
    const progress = t / Math.max(1, s.durationFrames);
    const x = Math.round(s.originX + s.vx * (t + HIT_STAR_HEAD_START) * 0.85);
    const y = Math.round(
      s.originY + s.vy * (t + HIT_STAR_HEAD_START) * 0.85 + 0.055 * t * t,
    );
    if (
      x < 6 ||
      x > RETRO_PLAYFIELD_WIDTH - 6 ||
      y < 6 ||
      y >= HUD_DIVIDER_Y - 10
    ) {
      continue;
    }
    const alpha = progress > 0.7 ? Math.max(0.15, (1 - progress) / 0.3) : 1;
    const rotationStep = ((s.baseRotStep + Math.floor(t / 4)) %
      4) as ScatterStarRotationStep;
    draws.push({
      color: s.color,
      sizeVariant: s.sizeVariant,
      rotationStep,
      x,
      y,
      alpha,
    });
  }
  return draws;
}

function planScorePopups(
  vfxState: RetroVfxState,
  options: PlanOptions,
  fastForward: boolean,
): PlannedScorePopupDraw[] {
  if (fastForward) {
    return [];
  }
  return vfxState.scorePopups.map((p) => {
    const progress = p.ageFrames / Math.max(1, p.durationFrames);
    const rise = options.reducedMotion ? 0 : Math.round(progress * 18);
    const alpha = progress > 0.75 ? Math.max(0.15, (1 - progress) / 0.25) : 1;
    return {
      points: p.points,
      paletteOffset: p.paletteOffset,
      x: Math.max(24, Math.min(RETRO_PLAYFIELD_WIDTH - 24, Math.round(p.x))),
      y: Math.max(
        16,
        Math.min(
          HUD_DIVIDER_Y - 22,
          Math.round(p.y - SCORE_POPUP_LIFT_PX - rise),
        ),
      ),
      alpha,
    };
  });
}

/** Plan the complete pixel-snapped 2D Retro Arena draw list for a single RenderFrame. */
export function planRetroScene(
  frame: RenderFrame,
  vfxState: RetroVfxState,
  rendererOptions: ResolvedRendererOptions,
  frameCount: FrameCounter = proceduralFrameCount,
): RetroScenePlan {
  const options: PlanOptions = { ...rendererOptions, frameCount };
  const interpolate = canInterpolateStates(frame.prevState, frame.currState);
  const fastForward = (frame.simSpeedMultiplier ?? 1) > 1;

  return {
    tiles: planTiles(frame.currState),
    currents: planCurrents(frame.currState, options),
    ammoSpawners: planAmmoSpawners(frame.currState, options),
    floorHighlights: planFloorHighlights(
      frame.currState,
      options.reducedMotion,
    ),
    ambientBubbles: planAmbientBubbles(vfxState, options, fastForward),
    bubbles: planBubbles(frame, vfxState, options, interpolate, fastForward),
    boss: planBoss(frame.currState, vfxState, options),
    enemies: planEnemies(frame, vfxState, options, interpolate, fastForward),
    knockouts: planKnockouts(vfxState, options, fastForward),
    inkTraps: planInkTraps(frame, options, interpolate),
    pip: planPip(frame, vfxState, options, interpolate, fastForward),
    drifters: planDrifters(frame, options, interpolate),
    tentacles: planTentacles(frame.currState, options),
    explosions: planExplosions(frame.currState, options),
    vfx: planVfxDraws(vfxState, options),
    flashes: planFlashes(vfxState, options, fastForward),
    starbursts: planStarbursts(vfxState, options, fastForward),
    scatterStars: planScatterStars(vfxState, options, fastForward),
    scorePopups: planScorePopups(vfxState, options, fastForward),
  };
}

export const SUPPORTED_TELEGRAPH_DIRS = CARDINAL_DIRS;
