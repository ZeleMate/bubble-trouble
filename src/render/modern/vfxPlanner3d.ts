import type { RunState } from "../../sim/index.js";
import type { RenderFrame, ResolvedRendererOptions } from "../renderer.js";
import { SCATTER_STAR_COLORS } from "../reactions.js";
import { BOSS_REEL_SEC, shieldSplinters } from "./bossDrama.js";
import { arenaTileToWorld } from "./cameraPlanner.js";
import { SANCTUARY_BRAZIER_COORDS } from "./environmentPlanner.js";
import { advanceKnockouts } from "./knockouts.js";
import { MODERN_ENTITY_COLORS, resolveQualityPreset } from "./palette3d.js";
import {
  MAX_REEF_PULSES,
  PARTY_BEAT_SEC,
  advanceReefPulses,
  partyPulse,
  planReefPulses,
  pulseHop,
  type ActiveReefPulse,
} from "./reefPulse.js";
import { planCurrents, planSpawners, planStone } from "./scene/planArena.js";
import { planExplosions, planPuffs } from "./scene/planBlasts.js";
import { planBubbles } from "./scene/planBubbles.js";
import {
  planDrifters,
  planEnemies,
  planInkTraps,
} from "./scene/planEnemies.js";
import { planKraken, planTentacles } from "./scene/planKraken.js";
import { planDynamicLights } from "./scene/planLights.js";
import { planCaptureFlashes, planScorePopups } from "./scene/planMoments.js";
import { planAmbientBubbles, planParticles } from "./scene/planParticles.js";
import { planGhost, planPip } from "./scene/planPip.js";
import { planFloorTelegraphs } from "./scene/planTelegraphs.js";
import type { ModernScenePlan, PlannedBubble3d } from "./scene/plannedScene.js";
import {
  bossCentre,
  createSceneContext,
  isFastForward,
} from "./scene/sceneContext.js";
import { planPushPath } from "./pushPath.js";
import { advanceShrineLamps, restingLamps } from "./shrineLamps.js";
import { stageCallout, stageEvent } from "./vfx/eventVfx.js";
import { BOSS_HURT_FLASH_SEC, VfxStage, ageNudges } from "./vfx/vfxStage.js";
import {
  INITIAL_MODERN_VFX_STATE,
  type ModernVfxState,
} from "./vfx/vfxState.js";

export type * from "./scene/plannedScene.js";
export { INITIAL_MODERN_VFX_STATE, type ModernVfxState };

const MAX_FRAME_SEC = 0.1;

function isWon({ phase }: Readonly<RunState>): boolean {
  return phase === "level_clear" || phase === "run_won";
}

function isShielded({ arena }: Readonly<RunState>): boolean {
  return (arena.boss?.shieldTicks ?? 0) > 0;
}

/** With motion off, only the flash of a hurt Kraken and the shove of a Bubble are left. */
function advanceStill(
  prev: ModernVfxState,
  { currState, events }: RenderFrame,
  dtSec: number,
  fastForward: boolean,
): ModernVfxState {
  const wasHit = events.some((event) => event.type === "bossDamaged");
  const flashLeft = wasHit
    ? BOSS_HURT_FLASH_SEC
    : Math.max(0, prev.bossHurtFlashSec - dtSec);
  return {
    ...INITIAL_MODERN_VFX_STATE,
    levelId: currState.levelId,
    lastTick: currState.tick,
    nudges: fastForward ? [] : ageNudges(prev.nudges, dtSec),
    bossHurtFlashSec: fastForward ? 0 : flashLeft,
    bossShielded: isShielded(currState),
    lamps: restingLamps(currState.bonusMultiplier),
  };
}

/** What happens to the Kraken between events: its shield breaks, and it starts to sink. */
function stageKraken(
  prev: ModernVfxState,
  stage: VfxStage,
  dtSec: number,
): void {
  const { state } = stage;
  // Compared with the last picture: a fast screen shows the same Ticks twice, and a slow
  // one skips some.
  const floor = bossCentre(state, 0);
  if (
    floor !== null &&
    prev.bossShielded &&
    !isShielded(state) &&
    (state.arena.boss?.hp ?? 0) > 0
  ) {
    stage.burstOf("boss_hit", floor, shieldSplinters(34, state.tick));
    stage.flash(
      "shockwave",
      { ...floor, y: 0.2 },
      { durationSec: 0.5, color: MODERN_ENTITY_COLORS.krakenShield },
    );
  }
  // It has fought long enough: rock and embers break off, and it starts to sink.
  const { krakenFallSec: fallSec } = stage;
  const body = bossCentre(state, 1);
  if (
    body !== null &&
    fallSec !== null &&
    fallSec >= BOSS_REEL_SEC &&
    fallSec - dtSec < BOSS_REEL_SEC
  ) {
    for (const kind of ["boss_hit", "blast"] as const) {
      stage.burst(kind, body, {
        color: MODERN_ENTITY_COLORS.krakenGlow,
        count: 16,
        speed: 3.6,
        palette: ["#5A2A3C", "#FFBE2E", "#3C192C"],
      });
    }
  }
}

/** The party after a win: on every beat, a wave from Pip and stars over the lamps. */
function stageParty(
  before: number | null,
  partySec: number,
  stage: VfxStage,
): ActiveReefPulse | null {
  const beat = Math.floor(partySec / PARTY_BEAT_SEC);
  if (before !== null && Math.floor(before / PARTY_BEAT_SEC) === beat) {
    return null;
  }
  const { pip } = stage.state.arena;
  const at = arenaTileToWorld(pip.x, pip.y, 0.9);
  // The lamps take turns, so the sky over the Arena is never empty.
  const lamps = SANCTUARY_BRAZIER_COORDS.filter((_, i) => i % 2 === beat % 2);
  for (const { x, z } of [...lamps, at]) {
    stage.burst(
      "fusion",
      { x, y: 0.9, z },
      {
        color: SCATTER_STAR_COLORS[0],
        count: 12,
        speed: 3.2,
        palette: SCATTER_STAR_COLORS,
      },
      1.5,
    );
  }
  return partyPulse(at.x, at.z, beat);
}

/** Advance all effects by one frame, and add those of its events. */
export function advanceModernVfxState(
  last: ModernVfxState,
  frame: RenderFrame,
  dtSec: number,
  reducedMotion: boolean,
): ModernVfxState {
  const { currState, events } = frame;
  const dt =
    Number.isFinite(dtSec) && dtSec > 0 ? Math.min(MAX_FRAME_SEC, dtSec) : 0;
  const isNewRun =
    last.levelId !== currState.levelId || currState.tick < last.lastTick;
  const prev = isNewRun ? INITIAL_MODERN_VFX_STATE : last;
  const fastForward = isFastForward(frame);
  if (reducedMotion || fastForward) {
    return advanceStill(prev, frame, dt, fastForward);
  }

  const stage = new VfxStage(prev, currState, dt);
  stageKraken(prev, stage, dt);
  for (const event of events) stageEvent(event, stage);

  const { lamps, woken } = isNewRun
    ? { lamps: restingLamps(currState.bonusMultiplier), woken: [] }
    : advanceShrineLamps(prev.lamps, currState.bonusMultiplier, dt);
  for (const index of woken) {
    const lamp = SANCTUARY_BRAZIER_COORDS[index];
    if (lamp === undefined) continue;
    stage.burst(
      "fusion",
      { ...lamp, y: lamp.y + 0.85 },
      { color: MODERN_ENTITY_COLORS.pearlGold, count: 14, speed: 3.4 },
      1.2,
    );
  }
  for (const callout of frame.callouts ?? []) stageCallout(callout, stage);

  const reefPulses = advanceReefPulses(prev.reefPulses, events, dt);
  const partySec = isWon(currState)
    ? prev.partySec === null
      ? 0
      : prev.partySec + dt
    : null;
  const partyWave =
    partySec === null ? null : stageParty(prev.partySec, partySec, stage);

  return {
    levelId: currState.levelId,
    lastTick: currState.tick,
    elapsedSec: prev.elapsedSec + dt,
    ...stage.finish(),
    bossShielded: isShielded(currState),
    lamps,
    reefPulses:
      partyWave === null
        ? reefPulses
        : [partyWave, ...reefPulses].slice(0, MAX_REEF_PULSES),
    partySec,
    knockouts: advanceKnockouts(prev.knockouts, events, dt),
  };
}

/** Everything that this frame shows, as plain data for the renderer. */
export function planModernScene(
  frame: RenderFrame,
  vfx: ModernVfxState,
  options: ResolvedRendererOptions,
  isWebGLFallback = false,
): ModernScenePlan {
  const ctx = createSceneContext(frame, vfx, options);
  const { state } = ctx;
  const preset = resolveQualityPreset(options.quality, isWebGLFallback);
  const reefPulses = planReefPulses(vfx.reefPulses);
  // Bubbles hop as a wave passes under them. Sliding ones stay down, where they threaten.
  const bubbles = planBubbles(ctx).map((bubble): PlannedBubble3d => {
    const hop = bubble.isSliding ? 0 : pulseHop(reefPulses, bubble.x, bubble.z);
    return hop > 0.002 ? { ...bubble, y: bubble.y + hop } : bubble;
  });
  const pip = planPip(ctx);
  const enemies = planEnemies(ctx);
  const boss = planKraken(ctx);
  const explosions = planExplosions(state);
  const { theme } = state.arena;

  return {
    theme,
    elapsedSec: vfx.elapsedSec,
    lamps: vfx.lamps,
    brazierCelebrationSec: vfx.brazierCelebrationSec,
    wildlifeScareSec: vfx.wildlifeScareSec,
    celebrationActive: isWon(state),
    suppressMotion: ctx.still,
    ...planStone(state),
    currents: planCurrents(state),
    ammoSpawners: planSpawners(ctx),
    floorTelegraphs: planFloorTelegraphs(ctx),
    pushPath: planPushPath(state),
    bubbles,
    pip,
    ghost: planGhost(frame),
    enemies,
    inkTraps: planInkTraps(ctx),
    drifters: planDrifters(ctx),
    boss,
    tentacles: planTentacles(state),
    explosions,
    puffs: planPuffs(ctx),
    particles: planParticles(
      ctx,
      { bubbles, pip, enemies },
      preset.particleScale,
    ),
    scorePopups: planScorePopups(ctx),
    captureFlashes: planCaptureFlashes(ctx),
    ambientBubbles: planAmbientBubbles(ctx),
    dynamicLights: planDynamicLights(
      theme,
      { bubbles, boss, explosions },
      preset.maxDynamicLights,
    ),
    reefPulses,
  };
}
