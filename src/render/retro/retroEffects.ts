import type {
  CardinalDir,
  EnemyArchetype,
  GridCoord,
  LevelTheme,
  RunState,
  SimEvent,
} from "../../sim/index.js";
import {
  KNOCKOUT_DURATION_SEC,
  PARTY_BEAT_SEC,
  cheerSpecForEvent,
  type CheerSpec,
} from "../reactions.js";
import type { RenderFrame, ResolvedRendererOptions } from "../renderer.js";
import {
  INITIAL_CAST_MOTION,
  advanceCastMotion,
  type CastMotion,
} from "./castMotion.js";
import {
  HUD_DIVIDER_Y,
  RETRO_PLAYFIELD_WIDTH,
  dirOffsetPixels,
  interiorCellToLogicalPixels,
} from "./layoutPlanner.js";
import {
  pickScatterStarColor,
  type CaptureFlashKind,
  type ScatterStarRotationStep,
  type ScatterStarSize,
  type StarburstVariant,
} from "./retroVfx.js";
import { RETRO_TILE_SIZE } from "./spriteManifest.js";

const PUSH_NUDGE_FRAMES = 8;
const POP_VFX_FRAMES = 12;
const FUSION_VFX_FRAMES = 18;
const BOSS_HURT_FLASH_FRAMES = 12;
export const FRAMES_PER_SEC = 60;
export const RETRO_KNOCKOUT_FRAMES = KNOCKOUT_DURATION_SEC * FRAMES_PER_SEC;
export const RETRO_PARTY_BEAT_FRAMES = PARTY_BEAT_SEC * FRAMES_PER_SEC;
const PARTY_WAVE_DURATION_FRAMES = 81;
const PARTY_WAVE_REACH_PX = 760;
const MAX_RETRO_PARTY_WAVES = 3;
const PARTY_CORNERS: readonly GridCoord[] = [
  { x: 56, y: 56 },
  { x: 584, y: 56 },
  { x: 584, y: 384 },
  { x: 56, y: 384 },
];
/** Frames a hit's stars wait, so the starburst is seen first. */
const HIT_STAR_DELAY_FRAMES = 5;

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
  readonly durationFrames: number;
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

/** Top left corner of the tile a hit belongs to. */
function tileCorner(tile: GridCoord): GridCoord {
  return interiorCellToLogicalPixels(Math.round(tile.x), Math.round(tile.y));
}

function tileCenter(tile: GridCoord): GridCoord {
  const corner = tileCorner(tile);
  const half = Math.floor(RETRO_TILE_SIZE / 2);
  return { x: corner.x + half, y: corner.y + half };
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

interface TimedEffect {
  readonly ageFrames: number;
  readonly durationFrames: number;
}

/** Let effects grow older and drop those that are over. */
function age<T extends TimedEffect>(
  effects: readonly T[],
  elapsedFrames: number,
): T[] {
  return effects
    .map((fx) => ({ ...fx, ageFrames: fx.ageFrames + elapsedFrames }))
    .filter((fx) => fx.ageFrames < fx.durationFrames);
}

/**
 * The effects that are on screen, and the verbs to add more. Decoration that moves is left
 * out with reduced motion. That is decided here, so the reactions to events need not care.
 */
class EffectStage {
  readonly effects: ActiveVfxEffect[];
  readonly nudges: ActiveBubbleNudge[];
  readonly starbursts: ActiveStarburstVfx[];
  readonly stars: ActiveScatterStarVfx[];
  readonly scorePopups: ActiveScorePopupVfx[];
  readonly flashes: ActiveCaptureFlashVfx[];
  readonly knockouts: ActiveRetroKnockout[];
  bossHurtFlashFrames: number;
  /** Varies colours and angles between hits, the same way in every Replay. */
  seed = 0;

  constructor(
    prev: RetroVfxState,
    elapsedFrames: number,
    private readonly theme: LevelTheme,
    private readonly reducedMotion: boolean,
  ) {
    const moving = reducedMotion ? INITIAL_RETRO_VFX_STATE : prev;
    this.effects = age(prev.effects, elapsedFrames);
    this.nudges = age(prev.nudges, elapsedFrames);
    this.scorePopups = age(prev.scorePopups, elapsedFrames);
    this.starbursts = age(moving.starbursts, elapsedFrames);
    this.stars = age(moving.stars, elapsedFrames);
    this.flashes = age(moving.flashes, elapsedFrames);
    this.knockouts = age(moving.knockouts, elapsedFrames);
    this.bossHurtFlashFrames = Math.max(
      0,
      prev.bossHurtFlashFrames - elapsedFrames,
    );
  }

  /** Play a sprite animation once. */
  sprite(
    spriteId: ActiveVfxEffect["spriteId"],
    corner: GridCoord,
    durationFrames: number,
  ): void {
    const { x, y } = corner;
    this.effects.push({ spriteId, x, y, ageFrames: 0, durationFrames });
  }

  nudge(entityId: number, dir: CardinalDir): void {
    this.nudges.push({
      entityId,
      dir,
      ageFrames: 0,
      durationFrames: PUSH_NUDGE_FRAMES,
    });
  }

  starburst(
    center: GridCoord,
    variant: StarburstVariant,
    durationFrames: number,
  ): void {
    if (!this.reducedMotion) {
      const { x, y } = center;
      this.starbursts.push({ x, y, variant, ageFrames: 0, durationFrames });
    }
  }

  flash(
    center: GridCoord,
    kind: CaptureFlashKind,
    durationFrames: number,
  ): void {
    if (!this.reducedMotion) {
      const { x, y } = center;
      this.flashes.push({ x, y, kind, ageFrames: 0, durationFrames });
    }
  }

  score(center: GridCoord, points: number, durationFrames: number): void {
    if (points > 0) {
      this.scorePopups.push({
        x: center.x,
        y: center.y,
        points,
        paletteOffset: this.seed,
        ageFrames: 0,
        durationFrames,
      });
    }
  }

  /** Launch a hit's stars. They share one colour and start once the starburst has shown. */
  scatterStars(
    center: GridCoord,
    count: number,
    {
      seed = this.seed,
      durationFrames = 30,
      delayFrames = HIT_STAR_DELAY_FRAMES,
    } = {},
  ): void {
    if (this.reducedMotion) {
      return;
    }
    const color = pickScatterStarColor(this.theme, seed);
    const sizes: readonly ScatterStarSize[] = ["xl", "lg", "md"];
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2 + (seed % 7) * 0.27;
      const speed = 2.3 + (i % 3) * 0.7;
      this.stars.push({
        originX: center.x,
        originY: center.y,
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

  /** Send a crushed Enemy tumbling away from the middle of the Arena. */
  knockout(event: Extract<SimEvent, { type: "enemyCrushed" }>): void {
    if (this.reducedMotion) {
      return;
    }
    const { entityId, archetype, tick } = event;
    const corner = tileCorner(event);
    const center = tileCenter(event);
    const outward = Math.atan2(
      center.y - HUD_DIVIDER_Y * 0.5,
      center.x - RETRO_PLAYFIELD_WIDTH * 0.5,
    );
    const angle = outward + (hashKnockoutUnit(entityId, tick, 3) - 0.5) * 1.4;
    const speed = 115 + hashKnockoutUnit(entityId, tick, 4) * 65;
    this.knockouts.push({
      entityId,
      archetype,
      originX: corner.x,
      originY: corner.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 170,
      spin: hashKnockoutUnit(entityId, tick, 5) < 0.5 ? -1 : 1,
      ageFrames: 0,
      durationFrames: RETRO_KNOCKOUT_FRAMES,
    });
  }
}

function showEvent(
  stage: EffectStage,
  event: SimEvent,
  state: Readonly<RunState>,
): void {
  switch (event.type) {
    case "bubblePopped": {
      const center = tileCenter(event);
      stage.sprite("vfx_pop", tileCorner(event), POP_VFX_FRAMES);
      stage.starburst(center, "pop", 12);
      stage.score(center, event.points, 36);
      break;
    }
    case "enemyCrushed": {
      const center = tileCenter(event);
      stage.sprite("vfx_pop", tileCorner(event), POP_VFX_FRAMES);
      const { comboCount, bounces } = event;
      const isSpecial = comboCount >= 2 || bounces > 0;
      stage.starburst(center, isSpecial ? "combo" : "crush", 14);
      stage.scatterStars(center, Math.min(8, 4 + comboCount + bounces));
      stage.knockout(event);
      stage.score(center, event.points, 42);
      break;
    }
    case "enemyTrapped": {
      const center = tileCenter(event);
      stage.flash(center, "capture_ring", 16);
      stage.flash(center, "white_burst", 7);
      break;
    }
    case "bubblePushBlocked": {
      const corner = tileCorner(event);
      const shift = dirOffsetPixels(event.dir, 6);
      stage.sprite(
        "vfx_push_glint",
        { x: corner.x + shift.x, y: corner.y + shift.y },
        PUSH_NUDGE_FRAMES,
      );
      stage.nudge(event.entityId, event.dir);
      break;
    }
    case "jewelFused": {
      const { tiles } = event;
      if (tiles.length === 0) {
        break;
      }
      const centers = tiles.map(tileCenter);
      const middle = {
        x: Math.round(centers.reduce((sum, c) => sum + c.x, 0) / tiles.length),
        y: Math.round(centers.reduce((sum, c) => sum + c.y, 0) / tiles.length),
      };
      for (const tile of tiles) {
        stage.sprite("vfx_jewel_fusion", tileCorner(tile), FUSION_VFX_FRAMES);
      }
      stage.starburst(middle, "combo", 16);
      stage.scatterStars(middle, 6);
      stage.score(middle, event.points, 48);
      break;
    }
    case "drifterCollected": {
      const center = tileCenter(event);
      stage.flash(center, "capture_ring", 14);
      if (event.pearlCompleted) {
        stage.scatterStars(center, 4);
      }
      stage.score(center, event.points, 38);
      break;
    }
    case "pipDied": {
      const center = tileCenter(event);
      stage.flash(center, "white_burst", 10);
      stage.scatterStars(center, 4);
      break;
    }
    case "dynamiteDetonated": {
      const center = tileCenter(event);
      stage.starburst(center, "crush", 14);
      stage.scatterStars(center, event.kind === "dynamite_super" ? 6 : 4);
      break;
    }
    case "currentDeflect":
      stage.sprite("vfx_push_glint", tileCorner(event), PUSH_NUDGE_FRAMES);
      break;
    case "bossDamaged": {
      const center = tileCenter(event);
      stage.bossHurtFlashFrames = BOSS_HURT_FLASH_FRAMES;
      stage.sprite("vfx_blast_core", tileCorner(event), POP_VFX_FRAMES);
      stage.starburst(center, "combo", 14);
      stage.scatterStars(center, 5);
      break;
    }
    case "bossDefeated": {
      const { boss } = state.arena;
      if (boss === undefined) {
        break;
      }
      const { anchorX, anchorY, width, height } = boss;
      for (let y = anchorY; y < anchorY + height; y += 1) {
        for (let x = anchorX; x < anchorX + width; x += 1) {
          stage.sprite(
            "vfx_blast_core",
            tileCorner({ x, y }),
            FUSION_VFX_FRAMES,
          );
        }
      }
      const center = tileCenter({
        x: anchorX + (width - 1) * 0.5,
        y: anchorY + (height - 1) * 0.5,
      });
      stage.starburst(center, "combo", 18);
      stage.scatterStars(center, 6);
      stage.score(center, event.score, 54);
      break;
    }
    default:
      break;
  }
}

/** After a close call Pip hops with fright, which looks like a very short cheer. */
const GASP: CheerSpec = { durationSec: 0.4, spins: 0 };

/** A new cheer replaces the current one unless that one still has longer to go. */
function startCheer(
  cheer: ActiveRetroCheer | null,
  { events, callouts = [] }: RenderFrame,
): ActiveRetroCheer | null {
  let current = cheer;
  const specs = [
    ...events.map(cheerSpecForEvent),
    ...callouts.map(({ kind }) => (kind === "close_call" ? GASP : null)),
  ];
  for (const spec of specs) {
    if (spec === null) {
      continue;
    }
    const durationFrames = spec.durationSec * FRAMES_PER_SEC;
    const framesLeft =
      current === null ? 0 : current.durationFrames - current.ageFrames;
    if (durationFrames >= framesLeft) {
      current = { ageFrames: 0, durationFrames, spins: spec.spins };
    }
  }
  return current;
}

/** The party after a win: on every beat a wave and stars start from Pip and two corners. */
function advanceParty(
  stage: EffectStage,
  prev: RetroVfxState,
  state: Readonly<RunState>,
  elapsedFrames: number,
): Pick<RetroVfxState, "partyFrames" | "partyWaves"> {
  if (state.phase !== "level_clear" && state.phase !== "run_won") {
    return { partyFrames: null, partyWaves: [] };
  }
  const beatOf = (frames: number): number =>
    Math.floor(frames / RETRO_PARTY_BEAT_FRAMES);
  const before = prev.partyFrames;
  const partyFrames = before === null ? 0 : before + elapsedFrames;
  const partyWaves = age(prev.partyWaves, elapsedFrames);
  const beat = beatOf(partyFrames);
  if (before !== null && beatOf(before) === beat) {
    return { partyFrames, partyWaves };
  }

  const pip = tileCenter(state.arena.pip);
  const origins = [...PARTY_CORNERS.filter((_, i) => i % 2 === beat % 2), pip];
  for (const [i, origin] of origins.entries()) {
    stage.scatterStars(origin, 5, {
      seed: beat * 7 + i,
      durationFrames: 36,
      delayFrames: 0,
    });
  }
  const wave: ActiveRetroWave = {
    x: pip.x,
    y: pip.y,
    reachPx: PARTY_WAVE_REACH_PX,
    ageFrames: 0,
    durationFrames: PARTY_WAVE_DURATION_FRAMES,
  };
  return {
    partyFrames,
    partyWaves: [wave, ...partyWaves].slice(0, MAX_RETRO_PARTY_WAVES),
  };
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
  const reducedMotion = options?.reducedMotion ?? false;
  const fastForward = (frame.simSpeedMultiplier ?? 1) > 1;
  const playful = !reducedMotion && !fastForward;
  const reset =
    prevVfx.levelId !== currState.levelId || currState.tick < prevVfx.lastTick;
  const prev = reset ? INITIAL_RETRO_VFX_STATE : prevVfx;

  const stage = new EffectStage(
    fastForward ? INITIAL_RETRO_VFX_STATE : prev,
    elapsedFrames,
    currState.arena.theme,
    reducedMotion,
  );
  if (!fastForward) {
    for (const [i, event] of events.entries()) {
      stage.seed = currState.tick + i * 3;
      showEvent(stage, event, currState);
    }
    for (const callout of frame.callouts ?? []) {
      stage.seed = currState.tick;
      const center = tileCenter(callout);
      stage.scatterStars(center, callout.kind === "close_call" ? 3 : 5);
    }
  }
  const party = playful
    ? advanceParty(stage, prev, currState, elapsedFrames)
    : { partyFrames: null, partyWaves: [] };
  const [cheer = null] =
    prev.cheer === null ? [] : age([prev.cheer], elapsedFrames);

  return {
    levelId: currState.levelId,
    lastTick: currState.tick,
    effects: stage.effects,
    nudges: stage.nudges,
    bossHurtFlashFrames: stage.bossHurtFlashFrames,
    starbursts: stage.starbursts,
    stars: stage.stars,
    scorePopups: stage.scorePopups,
    flashes: stage.flashes,
    knockouts: stage.knockouts,
    cheer: playful ? startCheer(cheer, frame) : null,
    ...party,
    ambientTick: prev.ambientTick + (playful && !reset ? elapsedFrames : 0),
    cast: advanceCastMotion(
      prev.cast,
      frame.prevState,
      currState,
      reducedMotion,
    ),
  };
}
