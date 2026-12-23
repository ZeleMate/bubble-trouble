import { DIR_DELTA, type SimEvent } from "../../../sim/index.js";
import type { Callout } from "../../callouts.js";
import { SCATTER_STAR_COLORS, cheerSpecForEvent } from "../../reactions.js";
import { arenaTileToWorld } from "../cameraPlanner.js";
import { startleWildlife } from "../environmentPlanner.js";
import { MODERN_ENTITY_COLORS, getModernBounceColor } from "../palette3d.js";
import { bossCentre } from "../scene/sceneContext.js";
import type { VfxStage } from "./vfxStage.js";

type EventVfx = {
  readonly [Type in SimEvent["type"]]?: (
    event: Extract<SimEvent, { readonly type: Type }>,
    stage: VfxStage,
  ) => void;
};

const { pearlGold, telegraphWarn, krakenGlow } = MODERN_ENTITY_COLORS;

/** A Bank Shot after one, two or three rebounds. */
const BANK_NAMES = ["BANK", "DOUBLE BANK", "TRIPLE BANK"] as const;

/** What each event looks like. Events that are not here have no effect of their own. */
const EVENT_VFX: EventVfx = {
  bubbleStopped({ entityId, x, y }, stage) {
    // It lands with a wobble, and gives the Bubbles beside it a shove.
    stage.deform({
      entityId,
      kind: "bounce",
      dir: "left",
      durationSec: 0.34,
      intensity: 1,
    });
    stage.burst("glint", arenaTileToWorld(x, y, 0.16), {
      color: "#D8F6FF",
      count: 5,
      speed: 1.3,
    });
    const { resting } = stage.state.arena.bubbles;
    for (const dir of ["up", "down", "left", "right"] as const) {
      const next = resting[y + DIR_DELTA[dir].y]?.[x + DIR_DELTA[dir].x];
      if (next) stage.nudge(next.entityId, dir);
    }
  },

  bubblePopped({ x, y, points }, stage) {
    const color = MODERN_ENTITY_COLORS.bubbleClear;
    const at = arenaTileToWorld(x, y, 0.42);
    stage.flash("shockwave", { ...at, y: 0.14 }, { durationSec: 0.34, color });
    stage.burst("pop", at, { color, count: 8, speed: 2.2 });
    if (points > 0) {
      stage.popup(
        { ...at, y: at.y + 0.35 },
        { points, emphasis: "normal", color, durationSec: 0.6 },
      );
    }
  },

  enemyCrushed({ x, y, points, comboCount, bounces }, stage) {
    const at = arenaTileToWorld(x, y, 0.45);
    const color = comboCount >= 3 ? pearlGold : telegraphWarn;
    if (comboCount >= 3) stage.celebrate();
    stage.burst("pop", at, {
      color: telegraphWarn,
      count: 6 + Math.min(6, comboCount) * 2,
      speed: 2.6 + Math.min(5, comboCount) * 0.4,
      palette: SCATTER_STAR_COLORS,
    });
    stage.flash("white_burst", at, { durationSec: 0.2, color: "#FFFFFF" });
    stage.flash(
      "shockwave",
      { ...at, y: 0.16 },
      {
        durationSec: 0.5,
        size: 1 + Math.min(5, comboCount) * 0.18,
        color,
      },
    );
    if (points <= 0) return;
    const above = { ...at, y: at.y + 0.4 };
    const combo = String(comboCount);
    if (comboCount < 2 && bounces > 0) {
      const bank = BANK_NAMES[bounces - 1] ?? "BANK";
      stage.popup(above, {
        points,
        label: `+${points.toLocaleString("en-US")} ${bank}!`,
        // The longer names need the wider sticker to stay readable.
        emphasis: bounces > 1 ? "mega" : "combo",
        color: MODERN_ENTITY_COLORS.pearlGold,
        durationSec: 0.95,
      });
    } else if (comboCount < 2) {
      stage.popup(above, {
        points,
        emphasis: "normal",
        color,
        durationSec: 0.72,
      });
    } else {
      const isMega = comboCount >= 5;
      stage.popup(above, {
        points,
        label: `${isMega ? "MEGA " : bounces > 0 ? "BANK " : ""}×${combo}!`,
        emphasis: isMega ? "mega" : "combo",
        color,
        durationSec: 0.88,
      });
    }
  },

  enemyTrapped({ x, y }, stage) {
    const color = MODERN_ENTITY_COLORS.trappedShell;
    const at = arenaTileToWorld(x, y, 0.42);
    stage.flash("capture_ring", at, { durationSec: 0.32, color });
    stage.burst("glint", at, { color, count: 6, speed: 1.8 });
  },

  bubbleBounced({ entityId, x, y, dir, remainingBounces }, stage) {
    const color = getModernBounceColor(remainingBounces);
    const at = arenaTileToWorld(x, y, 0.44);
    stage.deform({
      entityId,
      kind: "bounce",
      dir,
      durationSec: 0.26,
      intensity: Math.min(
        1.4,
        0.9 + (3 - Math.max(0, remainingBounces)) * 0.18,
      ),
    });
    stage.flash("capture_ring", at, { durationSec: 0.28, color });
    stage.burst("glint", at, { color, count: 6, speed: 1.9 });
  },

  bubblePushBlocked({ entityId, x, y, dir }, stage) {
    stage.nudge(entityId, dir);
    stage.deform({
      entityId,
      kind: "blocked",
      dir,
      durationSec: 0.2,
      intensity: 1,
    });
    stage.burst("glint", arenaTileToWorld(x, y, 0.42), {
      color: telegraphWarn,
      count: 6,
      speed: 1.6,
    });
  },

  dynamiteDetonated({ kind, x, y, blastTiles }, stage) {
    const isSuper = kind === "dynamite_super";
    const color = MODERN_ENTITY_COLORS.blastCore;
    const at = arenaTileToWorld(x, y, 0.45);
    const reach = Math.max(
      0,
      ...blastTiles.map((tile) => Math.hypot(tile.x - x, tile.y - y)),
    );
    stage.wildlifeScareSec = startleWildlife(stage.wildlifeScareSec);
    stage.flash(
      "shockwave",
      { ...at, y: 0.16 },
      {
        durationSec: isSuper ? 0.7 : 0.55,
        size: isSuper ? 2.3 : 1.7,
        color,
      },
    );
    stage.blast({ x: at.x, z: at.z, tiles: blastTiles });
    stage.flash(
      "scorch",
      { ...at, y: 0.03 },
      { durationSec: 2.6, color: "#FF6A1A", size: 0.75 + reach },
    );
    stage.burst("blast", at, {
      color,
      count: isSuper ? 14 : 10,
      speed: isSuper ? 4.2 : 3.1,
    });
  },

  jewelFused({ tiles, points }, stage) {
    const color = MODERN_ENTITY_COLORS.jewel;
    stage.celebrate();
    let sumX = 0;
    let sumZ = 0;
    for (const tile of tiles) {
      const at = arenaTileToWorld(tile.x, tile.y, 0.48);
      sumX += at.x;
      sumZ += at.z;
      stage.burst("fusion", at, { color, count: 8, speed: 2.4 });
    }
    if (tiles.length === 0) return;
    const middle = { x: sumX / tiles.length, z: sumZ / tiles.length };
    stage.flash(
      "shockwave",
      { ...middle, y: 0.18 },
      { durationSec: 0.58, color },
    );
    if (points > 0) {
      stage.popup(
        { ...middle, y: 0.9 },
        {
          points,
          label: `+${points.toLocaleString("en-US")} FUSION!`,
          emphasis: "mega",
          color,
          durationSec: 1,
        },
      );
    }
  },

  drifterCollected({ kind, x, y, points, pearlCompleted }, stage) {
    const completed = pearlCompleted === true;
    const at = arenaTileToWorld(x, y, 0.45);
    if (completed) stage.celebrate();
    stage.flash("capture_ring", at, { durationSec: 0.3, color: pearlGold });
    if (kind === "freeze" || completed) {
      stage.flash(
        "frost_sweep",
        { ...at, y: 0.14 },
        {
          durationSec: 0.65,
          color:
            kind === "freeze" ? MODERN_ENTITY_COLORS.freezeCyan : pearlGold,
        },
      );
    }
    const above = { ...at, y: at.y + 0.38 };
    if (completed) {
      stage.popup(above, {
        points,
        label: "1-UP PEARL!",
        emphasis: "mega",
        color: pearlGold,
        durationSec: 1,
      });
    } else if (points > 0) {
      stage.popup(above, {
        points,
        emphasis: "normal",
        color: pearlGold,
        durationSec: 0.65,
      });
    }
  },

  pipDied({ x, y }, stage) {
    const at = arenaTileToWorld(x, y, 0.48);
    stage.flash("white_burst", at, { durationSec: 0.25, color: "#FFFFFF" });
    stage.burst("pop", at, {
      color: telegraphWarn,
      count: 6,
      speed: 2.4,
      palette: SCATTER_STAR_COLORS,
    });
  },

  currentDeflect({ x, y }, stage) {
    stage.burst("glint", arenaTileToWorld(x, y, 0.35), {
      color: MODERN_ENTITY_COLORS.freezeCyan,
      count: 5,
      speed: 1.7,
    });
  },

  bossDamaged({ x, y, hpRemaining }, stage) {
    const at = arenaTileToWorld(x, y, 0.8);
    stage.hurtKraken(hpRemaining);
    stage.flash("white_burst", at, { durationSec: 0.24, color: "#FFFFFF" });
    stage.flash(
      "shockwave",
      { ...at, y: 0.18 },
      { durationSec: 0.48, color: krakenGlow },
    );
    stage.burst("boss_hit", at, { color: krakenGlow, count: 12, speed: 3.4 });
    // The last hit has bigger news, in the same place.
    if (hpRemaining > 0) {
      stage.popup(
        { ...at, y: at.y + 0.75 },
        {
          points: 0,
          label: "ARMOR SHATTER!",
          emphasis: "mega",
          color: krakenGlow,
          durationSec: 0.92,
        },
      );
    }
  },

  bossPhaseChanged(_, stage) {
    const at = bossCentre(stage.state, 1.35);
    if (at === null) return;
    stage.flash("capture_ring", at, {
      durationSec: 0.36,
      color: MODERN_ENTITY_COLORS.bubbleBounce3,
    });
    stage.burst("boss_hit", at, {
      color: krakenGlow,
      count: 14,
      speed: 3.8,
      palette: ["#FFBE2E", "#FF6B2B", "#3C192C", "#FFD23F"],
    });
  },

  bossDefeated({ score }, stage) {
    stage.celebrate();
    stage.beatKraken();
    const at = bossCentre(stage.state, 1);
    if (at === null) return;
    stage.flash(
      "shockwave",
      { ...at, y: 0.2 },
      { durationSec: 0.68, color: pearlGold },
    );
    stage.burst("blast", at, { color: krakenGlow, count: 18, speed: 4.6 });
    stage.popup(
      { ...at, y: at.y + 0.6 },
      {
        points: score,
        label: "KRAKEN VANQUISHED!",
        emphasis: "mega",
        color: pearlGold,
        durationSec: 1.05,
      },
    );
  },

  bossSlam(_, stage) {
    stage.wildlifeScareSec = startleWildlife(stage.wildlifeScareSec);
    const at = bossCentre(stage.state, 0.16);
    if (at !== null) {
      stage.flash("shockwave", at, { durationSec: 0.42, color: "#FF5A1F" });
    }
  },
};

export function stageEvent(event: SimEvent, stage: VfxStage): void {
  const cheer = cheerSpecForEvent(event);
  if (cheer !== null) stage.offerCheer(cheer);
  const show = EVENT_VFX[event.type] as
    ((event: SimEvent, stage: VfxStage) => void) | undefined;
  show?.(event, stage);
}

/** A close call startles Pip. Friendly fire makes the one who was hit see stars. */
export function stageCallout(callout: Callout, stage: VfxStage): void {
  const at = arenaTileToWorld(callout.x, callout.y, 0.5);
  const say = (label: string, color: string): void => {
    // High enough to leave the view on the one it is about.
    stage.popup(
      { ...at, y: at.y + 1.15 },
      { points: 0, label, emphasis: "combo", color, durationSec: 0.95 },
    );
  };
  if (callout.kind === "close_call") {
    say("CLOSE CALL!", MODERN_ENTITY_COLORS.freezeCyan);
    stage.gasp();
    // Only air: splinters would look like a broken Bubble.
    stage.burst(
      "glint",
      at,
      { color: MODERN_ENTITY_COLORS.bubbleClear, count: 14, speed: 3.2 },
      0.8,
    );
  } else {
    say(
      callout.ownGoal ? "OWN GOAL!" : "FRIENDLY FIRE!",
      MODERN_ENTITY_COLORS.inkTrap,
    );
    stage.seeStars(callout.entityId);
  }
}
