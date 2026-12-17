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
  type LevelTheme,
  type PearlLetter,
  type RestingBubble,
  type RunState,
  type SlidingBubble,
} from "../../sim/index.js";
import { canInterpolateStates, clampAlpha } from "../retro/layoutPlanner.js";
import { SCATTER_STAR_COLORS } from "../retro/retroVfx.js";
import type { RenderFrame, ResolvedRendererOptions } from "../renderer.js";
import { arenaTileToWorld, yawForCardinalDir } from "./cameraPlanner.js";
import type { ModelId } from "./modelManifest.js";
import {
  MODERN_ENTITY_COLORS,
  getModernBounceColor,
  getModernThemePalette,
  resolveQualityPreset,
} from "./palette3d.js";

const DYNAMITE_TELEGRAPH_TICKS = 30;
const PUSH_NUDGE_SEC = 0.16;
const BOSS_HURT_FLASH_SEC = 0.24;
const TELEPORT_SNAP_THRESHOLD = 1.5;
const SQUID_SPIT_LOS_MAX = 8;

export interface ActiveBubbleNudge3d {
  readonly entityId: number;
  readonly dir: CardinalDir;
  readonly ageSec: number;
  readonly durationSec: number;
}

export interface ActiveBurstParticleSeed {
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly scale: number;
  readonly color: string;
}

export interface ActiveVfxBurst3d {
  readonly kind: "pop" | "blast" | "fusion" | "glint" | "boss_hit";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly ageSec: number;
  readonly durationSec: number;
  readonly seeds: readonly ActiveBurstParticleSeed[];
}

export interface ActiveCaptureFlash3d {
  readonly kind: "white_burst" | "capture_ring";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly ageSec: number;
  readonly durationSec: number;
  readonly color: string;
}

export interface ActiveScorePopup3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly points: number;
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
  readonly bursts: readonly ActiveVfxBurst3d[];
  readonly captureFlashes: readonly ActiveCaptureFlash3d[];
  readonly scorePopups: readonly ActiveScorePopup3d[];
  readonly bossHurtFlashSec: number;
  readonly brazierCelebrationSec: number;
  readonly wildlifeScareSec: number;
}

export const INITIAL_MODERN_VFX_STATE: ModernVfxState = Object.freeze({
  levelId: "",
  lastTick: -1,
  elapsedSec: 0,
  nudges: [],
  bursts: [],
  captureFlashes: [],
  scorePopups: [],
  bossHurtFlashSec: 0,
  brazierCelebrationSec: 0,
  wildlifeScareSec: 0,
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
  readonly yaw: number;
  readonly color: string;
  readonly remainingBounces: number;
  readonly bouncePipCount: number; // -1 = hollow ring
  readonly fuseLit: boolean;
  readonly fuseUrgency: number;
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
}

export interface PlannedEnemy3d {
  readonly entityId: number;
  readonly archetype: EnemyArchetype;
  readonly modelId: "drift_urchin" | "pinch_crab" | "ink_squid" | "volt_jelly";
  readonly lifecycle: Exclude<EnemyLifecycleState, "eliminated">;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly animPhase: number;
  readonly trappedWarning: boolean;
  readonly telegraphKind: EnemyTelegraphKind | null;
  readonly telegraphIntensity: number;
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
  readonly shieldPulse: number;
  readonly hurtFlash: boolean;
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
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly color: string;
}

export interface PlannedScorePopup3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly points: number;
  readonly color: string;
  readonly progress: number;
}

export interface PlannedCaptureFlash3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly kind: "white_burst" | "capture_ring";
  readonly scale: number;
  readonly opacity: number;
  readonly color: string;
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
  readonly bonusMultiplier: number;
  readonly brazierCelebrationSec: number;
  readonly wildlifeScareSec: number;
  readonly celebrationActive: boolean;
  readonly suppressMotion: boolean;
  readonly floorTiles: readonly PlannedTile3d[];
  readonly outerWalls: readonly PlannedTile3d[];
  readonly innerWalls: readonly PlannedTile3d[];
  readonly currents: readonly PlannedCurrent3d[];
  readonly ammoSpawners: readonly PlannedSpawner3d[];
  readonly floorTelegraphs: readonly PlannedFloorTelegraph3d[];
  readonly bubbles: readonly PlannedBubble3d[];
  readonly pip: PlannedPip3d;
  readonly enemies: readonly PlannedEnemy3d[];
  readonly inkTraps: readonly PlannedInkTrap3d[];
  readonly drifters: readonly PlannedDrifter3d[];
  readonly boss: PlannedBoss3d | null;
  readonly tentacles: readonly PlannedTentacle3d[];
  readonly explosions: readonly PlannedExplosion3d[];
  readonly particles: readonly PlannedParticle3d[];
  readonly scorePopups: readonly PlannedScorePopup3d[];
  readonly captureFlashes: readonly PlannedCaptureFlash3d[];
  readonly ambientBubbles: readonly PlannedAmbientBubble3d[];
  readonly dynamicLights: readonly PlannedDynamicLight3d[];
}

function buildBurstSeeds(
  kind: ActiveVfxBurst3d["kind"],
  color: string,
  count: number,
  speed: number,
  palette?: readonly string[],
): ActiveBurstParticleSeed[] {
  const seeds: ActiveBurstParticleSeed[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2;
    const elev = kind === "blast" ? 1.8 + (i % 3) * 0.7 : 1.2 + (i % 2) * 0.6;
    seeds.push({
      vx: Math.cos(angle) * speed,
      vy: elev,
      vz: Math.sin(angle) * speed,
      scale: kind === "blast" ? 0.16 : 0.11,
      color: palette?.[i % palette.length] ?? color,
    });
  }
  return seeds;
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
  let brazierCelebrationSec =
    reset || suppressMotion
      ? 0
      : Math.max(0, prev.brazierCelebrationSec - safeDt);
  let wildlifeScareSec =
    reset || suppressMotion ? 0 : Math.max(0, prev.wildlifeScareSec - safeDt);

  for (const event of events) {
    if (suppressMotion) {
      if (event.type === "bossDamaged" && !fastForward) {
        bossHurtFlashSec = BOSS_HURT_FLASH_SEC;
      }
      continue;
    }

    switch (event.type) {
      case "bubblePopped": {
        const pt = arenaTileToWorld(event.x, event.y, 0.42);
        agedBursts.push({
          kind: "pop",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: 0.35,
          seeds: buildBurstSeeds(
            "pop",
            MODERN_ENTITY_COLORS.bubbleClear,
            8,
            2.2,
          ),
        });
        if (event.points > 0) {
          agedScorePopups.push({
            x: pt.x,
            y: pt.y + 0.35,
            z: pt.z,
            points: event.points,
            color: MODERN_ENTITY_COLORS.bubbleClear,
            ageSec: 0,
            durationSec: 0.6,
          });
        }
        break;
      }
      case "enemyCrushed": {
        const pt = arenaTileToWorld(event.x, event.y, 0.45);
        const scatterCount = Math.min(6, Math.max(3, 2 + event.comboCount));
        agedBursts.push({
          kind: "pop",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: 0.42,
          seeds: [
            ...buildBurstSeeds(
              "pop",
              MODERN_ENTITY_COLORS.telegraphWarn,
              4,
              1.6,
            ),
            ...buildBurstSeeds(
              "pop",
              MODERN_ENTITY_COLORS.telegraphWarn,
              scatterCount,
              2.8,
              SCATTER_STAR_COLORS,
            ),
          ],
        });
        agedCaptureFlashes.push({
          kind: "white_burst",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: 0.2,
          color: "#FFFFFF",
        });
        if (event.points > 0) {
          agedScorePopups.push({
            x: pt.x,
            y: pt.y + 0.4,
            z: pt.z,
            points: event.points,
            color: MODERN_ENTITY_COLORS.telegraphWarn,
            ageSec: 0,
            durationSec: 0.72,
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
          durationSec: 0.26,
          seeds: buildBurstSeeds(
            "glint",
            MODERN_ENTITY_COLORS.trappedShell,
            6,
            1.8,
          ),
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
        const pt = arenaTileToWorld(event.x, event.y, 0.42);
        agedBursts.push({
          kind: "glint",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: 0.22,
          seeds: buildBurstSeeds(
            "glint",
            MODERN_ENTITY_COLORS.telegraphWarn,
            6,
            1.6,
          ),
        });
        break;
      }
      case "dynamiteDetonated": {
        wildlifeScareSec = 2.5;
        const pt = arenaTileToWorld(event.x, event.y, 0.45);
        agedBursts.push({
          kind: "blast",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: event.kind === "dynamite_super" ? 0.55 : 0.4,
          seeds: buildBurstSeeds(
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
            durationSec: 0.5,
            seeds: buildBurstSeeds(
              "fusion",
              MODERN_ENTITY_COLORS.jewel,
              8,
              2.4,
            ),
          });
        }
        if (event.tiles.length > 0 && event.points > 0) {
          agedScorePopups.push({
            x: sumX / event.tiles.length,
            y: 0.85,
            z: sumZ / event.tiles.length,
            points: event.points,
            color: MODERN_ENTITY_COLORS.jewel,
            ageSec: 0,
            durationSec: 0.8,
          });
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
        if (event.points > 0) {
          agedScorePopups.push({
            x: pt.x,
            y: pt.y + 0.38,
            z: pt.z,
            points: event.points,
            color: MODERN_ENTITY_COLORS.pearlGold,
            ageSec: 0,
            durationSec: 0.65,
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
          durationSec: 0.4,
          seeds: buildBurstSeeds(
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
          durationSec: 0.22,
          seeds: buildBurstSeeds(
            "glint",
            MODERN_ENTITY_COLORS.freezeCyan,
            5,
            1.7,
          ),
        });
        break;
      }
      case "bossDamaged": {
        bossHurtFlashSec = BOSS_HURT_FLASH_SEC;
        const pt = arenaTileToWorld(event.x, event.y, 0.8);
        agedCaptureFlashes.push({
          kind: "white_burst",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: 0.24,
          color: "#FFFFFF",
        });
        agedBursts.push({
          kind: "boss_hit",
          x: pt.x,
          y: pt.y,
          z: pt.z,
          ageSec: 0,
          durationSec: 0.48,
          seeds: buildBurstSeeds(
            "boss_hit",
            MODERN_ENTITY_COLORS.krakenGlow,
            12,
            3.4,
          ),
        });
        break;
      }
      case "bossDefeated": {
        brazierCelebrationSec = 2.4;
        const boss = currState.arena.boss;
        if (boss !== undefined) {
          const pt = arenaTileToWorld(
            boss.anchorX + (boss.width - 1) * 0.5,
            boss.anchorY + (boss.height - 1) * 0.5,
            1.0,
          );
          agedBursts.push({
            kind: "blast",
            x: pt.x,
            y: pt.y,
            z: pt.z,
            ageSec: 0,
            durationSec: 0.65,
            seeds: buildBurstSeeds(
              "blast",
              MODERN_ENTITY_COLORS.krakenGlow,
              18,
              4.6,
            ),
          });
          if (event.score > 0) {
            agedScorePopups.push({
              x: pt.x,
              y: pt.y + 0.6,
              z: pt.z,
              points: event.score,
              color: MODERN_ENTITY_COLORS.krakenGlow,
              ageSec: 0,
              durationSec: 0.9,
            });
          }
        }
        break;
      }
      case "bossSlam": {
        wildlifeScareSec = 2.5;
        break;
      }
      default:
        break;
    }
  }

  return {
    levelId: currState.levelId,
    lastTick: currState.tick,
    elapsedSec: suppressMotion ? 0 : reset ? safeDt : prev.elapsedSec + safeDt,
    nudges: agedNudges,
    bursts: agedBursts,
    captureFlashes: agedCaptureFlashes,
    scorePopups: agedScorePopups,
    bossHurtFlashSec,
    brazierCelebrationSec,
    wildlifeScareSec,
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

function collectPrevBubbles(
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

function planArenaTilesAndWalls(state: Readonly<RunState>): {
  readonly floorTiles: PlannedTile3d[];
  readonly outerWalls: PlannedTile3d[];
  readonly innerWalls: PlannedTile3d[];
} {
  const floorTiles: PlannedTile3d[] = [];
  const outerWalls: PlannedTile3d[] = [];
  const innerWalls: PlannedTile3d[] = [];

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
      } else {
        floorTiles.push({
          x: world.x,
          y: 0,
          z: world.z,
          checker: ((ix + iy) & 1) as 0 | 1,
        });
      }
    }
  }

  return { floorTiles, outerWalls, innerWalls };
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

function planBubbles3d(
  frame: RenderFrame,
  vfx: ModernVfxState,
  options: ResolvedRendererOptions,
  interpolate: boolean,
): PlannedBubble3d[] {
  const { prevState, currState, alpha } = frame;
  const prevPositions = collectPrevBubbles(prevState);
  const nudgesById = new Map<number, ActiveBubbleNudge3d>();
  for (const nudge of vfx.nudges) {
    nudgesById.set(nudge.entityId, nudge);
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
      let nudgeX = 0;
      let nudgeY = 0;
      if (nudge !== undefined && !options.reducedMotion) {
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
      const pulse =
        fuseLit && !options.reducedMotion
          ? 1 + Math.sin(vfx.elapsedSec * (10 + fuseUrgency * 16)) * 0.08
          : 1;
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
        scale: pulse,
        yaw:
          bubble.kind === "jewel" && !options.reducedMotion
            ? vfx.elapsedSec * 1.1 + bubble.entityId * 0.3
            : 0,
        color: getBubbleColor(bubble.kind, initBounces),
        remainingBounces: initBounces,
        bouncePipCount,
        fuseLit,
        fuseUrgency,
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
    const bouncePipCount =
      bubble.kind === "bounce1" ||
      bubble.kind === "bounce2" ||
      bubble.kind === "bounce3"
        ? bubble.remainingBounces <= 0
          ? -1
          : Math.min(3, bubble.remainingBounces)
        : 0;

    bubbles.push({
      entityId: bubble.entityId,
      modelId: bubbleKindToModelId(bubble.kind),
      x: world.x,
      y: world.y,
      z: world.z,
      scale: fuseLit && !options.reducedMotion ? 1.05 : 1,
      yaw: yawForCardinalDir(bubble.dir),
      color: getBubbleColor(bubble.kind, bubble.remainingBounces),
      remainingBounces: bubble.remainingBounces,
      bouncePipCount,
      fuseLit,
      fuseUrgency,
    });
  }

  return bubbles;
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

  return {
    x: world.x,
    y: world.y,
    z: world.z,
    yaw: yawForCardinalDir(pip.facing),
    animState,
    animPhase: options.reducedMotion ? 0 : vfx.elapsedSec,
    scale: pushedRecently && !options.reducedMotion ? 1.08 : 1,
    alpha: drawAlpha,
    statusColor,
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
  if (boss === undefined || boss.hp <= 0) {
    return null;
  }
  const world = arenaTileToWorld(
    boss.anchorX + (boss.width - 1) * 0.5,
    boss.anchorY + (boss.height - 1) * 0.5,
    0,
  );
  return {
    x: world.x,
    y: world.y,
    z: world.z,
    hp: boss.hp,
    maxHp: boss.maxHp,
    phase: boss.phase,
    shielded: boss.shieldTicks > 0,
    shieldPulse: options.reducedMotion
      ? 0.8
      : 0.65 + 0.35 * Math.sin(vfx.elapsedSec * 8),
    hurtFlash: vfx.bossHurtFlashSec > 0,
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

function planParticles3d(
  vfx: ModernVfxState,
  particleScale: number,
  suppressMotion: boolean,
): PlannedParticle3d[] {
  if (suppressMotion || particleScale <= 0) {
    return [];
  }
  const particles: PlannedParticle3d[] = [];
  for (const burst of vfx.bursts) {
    const t = burst.ageSec;
    const lifeRatio = Math.max(0, 1 - t / Math.max(0.01, burst.durationSec));
    const stepStride = particleScale < 0.8 ? 2 : 1;
    for (let i = 0; i < burst.seeds.length; i += stepStride) {
      const seed = burst.seeds[i];
      if (seed === undefined) {
        continue;
      }
      particles.push({
        x: burst.x + seed.vx * t,
        y: Math.max(0.05, burst.y + seed.vy * t - 4.2 * t * t),
        z: burst.z + seed.vz * t,
        scale: seed.scale * lifeRatio,
        color: seed.color,
      });
    }
  }
  return particles;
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
    return {
      x: p.x,
      y: p.y + progress * 0.7,
      z: p.z,
      points: p.points,
      color: p.color,
      progress,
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
    return {
      x: f.x,
      y: f.y,
      z: f.z,
      kind: f.kind,
      scale:
        f.kind === "capture_ring"
          ? 0.35 + progress * 0.75
          : 0.65 - progress * 0.35,
      opacity: Math.max(0.1, 1 - progress),
      color: f.color,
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
    const radius = 0.08 + (i % 4) * 0.025;
    bubbles.push({ x, y, z, radius });
  }
  return bubbles;
}

function planDynamicLights3d(
  theme: LevelTheme,
  bubbles: readonly PlannedBubble3d[],
  enemies: readonly PlannedEnemy3d[],
  drifters: readonly PlannedDrifter3d[],
  boss: PlannedBoss3d | null,
  explosions: readonly PlannedExplosion3d[],
  maxLights: number,
): PlannedDynamicLight3d[] {
  const palette = getModernThemePalette(theme);
  const candidates: PlannedDynamicLight3d[] = [];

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
      intensity: boss.hurtFlash ? 4.0 : 2.2 + boss.phase * 0.4,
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
    } else if (b.modelId === "jewel") {
      candidates.push({
        x: b.x,
        y: 0.65,
        z: b.z,
        color: MODERN_ENTITY_COLORS.jewel,
        intensity: 1.35,
        distance: 3.8,
        priority: 40,
      });
    }
  }

  for (const e of enemies) {
    if (e.archetype === "jelly" && e.lifecycle === "active") {
      candidates.push({
        x: e.x,
        y: 0.75,
        z: e.z,
        color: MODERN_ENTITY_COLORS.jellyBody,
        intensity: 1.45,
        distance: 4.0,
        priority: 50,
      });
    }
  }

  for (const d of drifters) {
    candidates.push({
      x: d.x,
      y: d.y + 0.5,
      z: d.z,
      color:
        d.modelId === "drifter_pearl"
          ? MODERN_ENTITY_COLORS.pearlGold
          : d.modelId === "drifter_freeze"
            ? MODERN_ENTITY_COLORS.freezeCyan
            : MODERN_ENTITY_COLORS.invisViolet,
      intensity: 1.4,
      distance: 4.0,
      priority: 45,
    });
  }

  if (candidates.length === 0) {
    candidates.push({
      x: 0,
      y: 3.5,
      z: 0,
      color: palette.causticTint,
      intensity: 1.2,
      distance: 14,
      priority: 10,
    });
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
  const { floorTiles, outerWalls, innerWalls } = planArenaTilesAndWalls(
    frame.currState,
  );
  const bubbles = planBubbles3d(frame, vfx, options, interpolate);
  const enemies = planEnemies3d(frame, vfx, options, interpolate);
  const drifters = planDrifters3d(frame, vfx, options, interpolate);
  const boss = planBoss3d(frame.currState, vfx, options);
  const explosions = planExplosions3d(frame.currState);

  const fastForward = (frame.simSpeedMultiplier ?? 1) > 1;
  const suppressMotion = options.reducedMotion || fastForward;

  return {
    theme: frame.currState.arena.theme,
    elapsedSec: vfx.elapsedSec,
    bonusMultiplier: frame.currState.bonusMultiplier,
    brazierCelebrationSec: vfx.brazierCelebrationSec,
    wildlifeScareSec: vfx.wildlifeScareSec,
    celebrationActive:
      frame.currState.phase === "level_clear" ||
      frame.currState.phase === "run_won",
    suppressMotion,
    floorTiles,
    outerWalls,
    innerWalls,
    currents: planCurrents3d(frame.currState),
    ammoSpawners: planSpawners3d(frame.currState, vfx, suppressMotion),
    floorTelegraphs: planFloorTelegraphs3d(
      frame.currState,
      options.reducedMotion,
    ),
    bubbles,
    pip: planPip3d(frame, vfx, options, interpolate),
    enemies,
    inkTraps: planInkTraps3d(frame, vfx, options, interpolate),
    drifters,
    boss,
    tentacles: planTentacles3d(frame.currState),
    explosions,
    particles: planParticles3d(vfx, preset.particleScale, suppressMotion),
    scorePopups: planScorePopups3d(vfx, suppressMotion),
    captureFlashes: planCaptureFlashes3d(vfx, suppressMotion),
    ambientBubbles: planAmbientBubbles3d(vfx, suppressMotion),
    dynamicLights: planDynamicLights3d(
      frame.currState.arena.theme,
      bubbles,
      enemies,
      drifters,
      boss,
      explosions,
      preset.maxDynamicLights,
    ),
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
