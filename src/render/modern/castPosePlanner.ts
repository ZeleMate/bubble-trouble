import { TRAPPED_CAST_SCALE, type CastPose } from "../cast/index.js";
import type {
  PlannedBoss3d,
  PlannedEnemy3d,
  PlannedPip3d,
  PlannedTentacle3d,
} from "./vfxPlanner3d.js";

const TAU = Math.PI * 2;
/** A quarter turn is all but done after three of these, well within one tile of swimming. */
const TURN_TAU_SEC = 0.04;

/** Turn the short way round from one heading toward another. */
export function turnToward(
  current: number,
  target: number,
  dtSec: number,
): number {
  const gap = Math.atan2(
    Math.sin(target - current),
    Math.cos(target - current),
  );
  // Straight behind, both ways are equally short. Always take the same one.
  const delta = gap < -Math.PI + 1e-6 ? Math.PI : gap;
  return current + delta * (1 - Math.exp(-Math.max(0, dtSec) / TURN_TAU_SEC));
}

/** Periodic natural blink (returns eyelid opening multiplier in [0.06, 1]). */
function blinkOpening(
  elapsedSec: number,
  periodSec: number,
  blinkSec: number,
  baseLid: number,
): number {
  const mod = ((elapsedSec % periodSec) + periodSec) % periodSec;
  if (mod < blinkSec) {
    const half = blinkSec * 0.5;
    const dist = Math.abs(mod - half) / half;
    return 0.06 + (baseLid - 0.06) * dist;
  }
  return baseLid;
}

/**
 * Map Pip's planned 3D state into a shared `CastPose` with expressive eyelids,
 * glances, puffed-cheek push, swim banking, and celebratory barrel roll.
 */
export function planPipCastPose(
  pip: PlannedPip3d,
  elapsedSec: number,
  suppressMotion: boolean,
): Partial<CastPose> {
  const pose = planPipMood(pip, elapsedSec, suppressMotion);
  if (pip.gasp > 0 && !suppressMotion && pip.animState !== "dying") {
    // Eyes and mouth wide open, puffed up with fright.
    const toward = (from: number | undefined, to: number): number =>
      (from ?? 0) + (to - (from ?? 0)) * pip.gasp;
    return {
      ...pose,
      lid: toward(pose.lid, 1),
      lidTilt: toward(pose.lidTilt, 0.55),
      mouth: toward(pose.mouth, 1),
      puff: toward(pose.puff, 1),
      gazeX: toward(pose.gazeX, 0.35 * Math.sin(elapsedSec * 34)),
      squash: toward(pose.squash, 0.12),
    };
  }
  if (pip.cheer <= 0 || suppressMotion || pip.animState === "dying") {
    return pose;
  }
  // A big open grin and wide eyes, mixed over whatever Pip is doing.
  const cheer = pip.cheer;
  const toward = (from: number | undefined, to: number): number =>
    (from ?? 0) + (to - (from ?? 0)) * cheer;
  return {
    ...pose,
    amplitude: toward(pose.amplitude, 1.3),
    lid: toward(pose.lid, 1),
    lidTilt: toward(pose.lidTilt, 0.3),
    mouth: toward(pose.mouth, 1),
    puff: toward(pose.puff, 0.2),
    gazeY: toward(pose.gazeY, 0.2),
    squash: toward(pose.squash, 0.1 * Math.sin(elapsedSec * 21)),
  };
}

function planPipMood(
  pip: PlannedPip3d,
  elapsedSec: number,
  suppressMotion: boolean,
): Partial<CastPose> {
  if (pip.animState === "dying") {
    const progress = pip.animPhase;
    return {
      heading: 0,
      phase: suppressMotion ? 0 : (progress * 3) % 1,
      amplitude: suppressMotion ? 0 : 1.25,
      lid: 1.0,
      lidTilt: 0.5,
      mouth: 1.0,
      puff: progress < 0.35 ? 0.9 : 0.2,
      roll: suppressMotion ? 0 : progress * Math.PI * 3,
      scale: 1,
    };
  }

  if (suppressMotion) {
    return {
      heading: 0,
      phase: 0,
      amplitude: 0,
      lid: 0.74,
      lidTilt: pip.animState === "push" ? -0.35 : 0,
      gazeX: 0,
      gazeY: 0,
      mouth: pip.animState === "push" ? 0.9 : 0.32,
      puff: pip.animState === "push" ? 0.9 : 0.1,
      squash: pip.animState === "push" ? 0.08 : 0,
      lunge: pip.animState === "push" ? 0.12 : 0,
      roll: 0,
      scale: 1,
    };
  }

  if (pip.celebrating) {
    return {
      heading: 0,
      phase: (elapsedSec * 3.2) % 1,
      amplitude: 1.25,
      lid: 0.96,
      lidTilt: 0.14,
      gazeX: Math.sin(elapsedSec * 4) * 0.25,
      gazeY: 0.18,
      mouth: 0.85,
      puff: 0.28,
      squash: 0.06 * Math.sin(elapsedSec * 9),
      roll: elapsedSec * TAU * 1.2,
      scale: 1,
    };
  }

  if (pip.animState === "push") {
    return {
      heading: 0,
      phase: (elapsedSec * 2.6) % 1,
      amplitude: 0.85,
      lid: 0.56,
      lidTilt: -0.38,
      gazeX: 0,
      gazeY: 0.06,
      mouth: 0.95,
      puff: 0.95,
      squash: 0.12,
      lunge: 0.18,
      roll: 0,
      scale: 0.96,
    };
  }

  if (pip.animState === "move") {
    return {
      heading: 0,
      phase: (elapsedSec * 2.3) % 1,
      amplitude: 1.0,
      lid: blinkOpening(elapsedSec, 4.2, 0.14, 0.72),
      lidTilt: -0.06,
      gazeX: Math.sin(elapsedSec * 3.1) * 0.18,
      gazeY: 0.05,
      mouth: 0.42,
      puff: 0.12,
      squash: 0.03 * Math.sin(elapsedSec * 12),
      roll: Math.sin(elapsedSec * 5.2) * 0.11,
      scale: 1,
    };
  }

  // Idle: gentle breathing, fluttering fins, expressive side glances, and natural blinks.
  const breath = Math.sin(elapsedSec * 2.3);
  const glance = Math.sin(elapsedSec * 1.15);
  const gazeX = Math.abs(glance) > 0.35 ? Math.sign(glance) * 0.45 : glance;
  return {
    heading: 0,
    phase: (elapsedSec * 0.9) % 1,
    amplitude: 0.42,
    lid: blinkOpening(elapsedSec, 3.8, 0.15, 0.72),
    lidTilt: 0,
    gazeX,
    gazeY: Math.sin(elapsedSec * 0.7) * 0.08,
    mouth: 0.32 + 0.08 * breath,
    puff: 0.14 + 0.12 * breath,
    squash: 0.028 * breath,
    roll: 0,
    scale: 1,
  };
}

/**
 * Map an enemy's planned 3D state into a shared `CastPose` preserving every creature's
 * Retro personality (rippling urchin spines, crab pincer snaps, squid ink charge, jelly sparks).
 */
export function planEnemyCastPose(
  enemy: PlannedEnemy3d,
  elapsedSec: number,
  suppressMotion: boolean,
): Partial<CastPose> {
  const t = enemy.animPhase;

  if (enemy.lifecycle === "eliminated") {
    return {
      heading: 0,
      phase: (t * 3) % 1,
      amplitude: 1.2,
      lid: 1,
      lidTilt: 0.5,
      mouth: 1,
      raise: 0.9,
      scale: 1,
    };
  }

  if (enemy.lifecycle === "trapped") {
    const panic = enemy.trappedWarning ? 1.5 : 1;
    return {
      heading: 0,
      phase: suppressMotion ? 0 : (t * 1.2 * panic) % 1,
      amplitude: suppressMotion ? 0 : 0.85,
      lid: 0.95,
      lidTilt: 0.42,
      gazeX: suppressMotion ? 0 : Math.sin(t * 5.2 * panic) * 0.45,
      mouth: enemy.trappedWarning ? 0.9 : 0.55,
      raise: 0.5,
      roll: suppressMotion ? 0 : Math.cos(t * 3.4 * panic) * 0.32,
      scale: TRAPPED_CAST_SCALE,
    };
  }

  if (enemy.lifecycle === "incubating") {
    const age = Math.max(0, Math.min(1, (enemy.scale - 0.35) / 0.65));
    return {
      heading: 0,
      phase: suppressMotion ? 0 : (t * 0.8) % 1,
      amplitude: suppressMotion ? 0 : 0.25 + age * 0.65,
      lid: Math.min(1, Math.max(0, (age - 0.35) / 0.65)),
      lidTilt: -0.25 * age,
      mouth: age * 0.7,
      raise: age > 0.7 ? 0.45 : 0,
      roll: suppressMotion ? 0 : Math.sin(t * 6) * 0.16 * age,
      scale: TRAPPED_CAST_SCALE,
    };
  }

  const telegraph = enemy.telegraphKind;
  const intensity = enemy.telegraphIntensity;
  const activeAmp = suppressMotion ? 0 : 1;

  if (enemy.dread > 0 && telegraph === null && !suppressMotion) {
    // Wide eyes, open mouth, trembling: it sees the Bubble coming.
    return {
      heading: 0,
      phase: (t * (1.6 + enemy.dread * 1.6)) % 1,
      amplitude: 1.1,
      lid: 1,
      lidTilt: 0.45,
      mouth: 0.6 + 0.4 * enemy.dread,
      raise: 0.5 * enemy.dread,
      squash: -0.12 * enemy.dread,
      roll: Math.sin(t * 46) * 0.1 * enemy.dread,
      scale: 1,
    };
  }

  switch (enemy.archetype) {
    case "urchin":
      return {
        heading: 0,
        phase: suppressMotion ? 0 : (t * 0.9) % 1,
        amplitude: activeAmp,
        lid: blinkOpening(t, 4.5, 0.14, 0.62),
        lidTilt: -0.5,
        gazeX: suppressMotion ? 0 : Math.sin(t * 1.9) * 0.34,
        scale: 1,
      };

    case "crab": {
      if (telegraph === "push") {
        return {
          heading: 0,
          phase: suppressMotion ? 0 : (t * 1.8) % 1,
          amplitude: suppressMotion ? 0 : 0.65,
          lid: 0.88,
          lidTilt: -0.52,
          raise: 0.8 + 0.2 * intensity,
          mouth: 0.45 + 0.55 * intensity,
          squash: -0.08,
          lunge: -0.1,
          roll: suppressMotion ? 0 : Math.sin(t * 18) * 0.05,
          scale: 0.92,
        };
      }
      const snap = suppressMotion
        ? 0.3
        : 0.25 + 0.7 * Math.max(0, Math.sin(t * 4.5)) ** 3;
      return {
        heading: 0,
        phase: suppressMotion ? 0 : (t * 1.35) % 1,
        amplitude: activeAmp,
        lid: blinkOpening(t, 4.8, 0.12, 0.66),
        lidTilt: -0.38,
        gazeX: suppressMotion ? 0 : Math.sin(t * 1.7) * 0.36,
        mouth: snap,
        raise: suppressMotion
          ? 0.12
          : 0.12 + 0.16 * Math.max(0, Math.sin(t * 3)),
        scale: 0.96,
      };
    }

    case "squid": {
      if (telegraph === "spit") {
        return {
          heading: 0,
          phase: suppressMotion ? 0 : (t * 1.5) % 1,
          amplitude: suppressMotion ? 0 : 0.6,
          lid: 0.85,
          lidTilt: -0.45,
          puff: 0.75 + 0.25 * intensity,
          glow: 0.65 + 0.35 * intensity,
          squash: -0.08,
          lunge: -0.08,
          scale: 0.94,
        };
      }
      if (telegraph === "push") {
        return {
          heading: 0,
          phase: suppressMotion ? 0 : (t * 1.6) % 1,
          amplitude: suppressMotion ? 0 : 0.75,
          lid: 0.85,
          lidTilt: -0.42,
          raise: 0.75 + 0.25 * intensity,
          puff: 0.5,
          squash: -0.08,
          lunge: -0.1,
          scale: 0.92,
        };
      }
      return {
        heading: 0,
        phase: suppressMotion ? 0 : (t * 1.05) % 1,
        amplitude: activeAmp,
        lid: blinkOpening(t, 5.1, 0.16, 0.6),
        lidTilt: -0.18,
        gazeX: suppressMotion ? 0 : Math.sin(t * 1.5) * 0.32,
        glow: 0,
        scale: 0.96,
      };
    }

    case "jelly": {
      if (telegraph !== null) {
        return {
          heading: 0,
          phase: suppressMotion ? 0 : (t * 1.6) % 1,
          amplitude: suppressMotion ? 0 : 0.85,
          lid: 0.96,
          lidTilt: -0.34,
          gazeY: 0.1,
          glow: 0.7 + 0.3 * intensity,
          raise: 0.55 + 0.25 * intensity,
          squash: -0.06,
          scale: 0.9,
        };
      }
      const sparkFlicker =
        !suppressMotion && Math.sin(elapsedSec * 2.4 + enemy.entityId) > 0.88
          ? 0.32
          : 0;
      return {
        heading: 0,
        phase: suppressMotion ? 0 : (t * 0.95) % 1,
        amplitude: activeAmp,
        lid: blinkOpening(t, 4.4, 0.12, 0.82),
        lidTilt: 0.12,
        gazeX: suppressMotion ? 0 : Math.sin(t * 1.8) * 0.34,
        glow: sparkFlicker,
        scale: 0.94,
      };
    }
  }
}

/** Map the Abyssal Kraken boss state into a menacing volcanic sea-deity `CastPose`. */
export function planKrakenCastPose(
  boss: PlannedBoss3d,
  hasActiveTentacles: boolean,
  suppressMotion: boolean,
): Partial<CastPose> {
  const t = boss.animPhase;
  if (boss.fallSec !== null) {
    // Eyes wide open, arms up in the air, and then the light goes out.
    return {
      heading: 0,
      phase: (t * 1.6) % 1,
      amplitude: 1.7,
      glow: 1,
      lid: 0.25 + 0.75 * boss.presence,
      lidTilt: 0.5,
      gazeY: 0.6,
      mouth: 1,
      raise: 1,
      squash: -0.08 * boss.presence,
      scale: 1,
    };
  }
  const phaseGlow = boss.phase === 1 ? 0.52 : boss.phase === 2 ? 0.76 : 1.0;
  const phaseAmp = boss.phase === 1 ? 0.85 : boss.phase === 2 ? 1.0 : 1.15;
  const phaseLid = boss.phase === 1 ? 0.62 : boss.phase === 2 ? 0.76 : 0.9;
  const phaseTilt = boss.phase === 1 ? -0.18 : boss.phase === 2 ? -0.3 : -0.42;
  const phaseMouth = boss.phase === 1 ? 0.28 : boss.phase === 2 ? 0.58 : 0.95;
  const phaseRaise =
    (boss.phase === 1 ? 0.04 : boss.phase === 2 ? 0.16 : 0.32) +
    (hasActiveTentacles ? 0.16 : 0);

  const swing = suppressMotion ? 0 : Math.sin(t * 0.85);
  return {
    heading: 0,
    phase: suppressMotion ? 0 : (t * 0.35) % 1,
    amplitude: suppressMotion ? 0 : phaseAmp,
    glow: boss.hurtFlash ? 1.0 : phaseGlow,
    lid: suppressMotion ? phaseLid : blinkOpening(t, 6.2, 0.16, phaseLid),
    lidTilt: boss.hurtFlash ? -0.52 : phaseTilt,
    gazeX: swing * 0.35,
    mouth: boss.hurtFlash ? 1.0 : phaseMouth * (0.75 + 0.25 * swing),
    raise: Math.min(1, phaseRaise),
    squash: boss.hurtFlash ? -0.06 : 0,
    scale: 1,
  };
}

/** Map an erupting `kraken_tentacle` slam tile into its shared `CastPose`. */
export function planKrakenTentacleCastPose(
  tentacle: PlannedTentacle3d,
  elapsedSec: number,
  index: number,
  suppressMotion: boolean,
): Partial<CastPose> {
  const striking = tentacle.status === "striking";
  return {
    heading: 0,
    phase: suppressMotion ? 0 : (elapsedSec * 1.1 + index * 0.17) % 1,
    amplitude: suppressMotion ? 0 : 1,
    glow: 1,
    raise: striking ? 0.96 : 0.18 + Math.max(0, tentacle.scaleY - 0.25) * 0.5,
    mouth: striking ? 0.78 : 0,
    puff: striking ? 0.85 : 0.12,
    scale: 1,
  };
}
