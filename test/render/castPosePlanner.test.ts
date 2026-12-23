import { describe, expect, it } from "vitest";
import {
  planEnemyCastPose,
  planKrakenCastPose,
  planKrakenTentacleCastPose,
  planPipCastPose,
} from "../../src/render/modern/castPosePlanner.js";
import type {
  PlannedBoss3d,
  PlannedEnemy3d,
  PlannedPip3d,
  PlannedTentacle3d,
} from "../../src/render/modern/vfxPlanner3d.js";

const BASE_PIP: PlannedPip3d = {
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  animState: "idle",
  animPhase: 0,
  scale: 1,
  alpha: 1,
  statusColor: null,
  isInvisible: false,
  celebrating: false,
  cheer: 0,
  gasp: 0,
};

const BASE_ENEMY: PlannedEnemy3d = {
  entityId: 1,
  archetype: "urchin",
  modelId: "drift_urchin",
  lifecycle: "active",
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  scale: 1,
  animPhase: 1.2,
  trappedWarning: false,
  telegraphKind: null,
  telegraphIntensity: 0,
  dread: 0,
};

const BASE_BOSS: PlannedBoss3d = {
  x: 0,
  y: 0,
  z: 0,
  hp: 3,
  maxHp: 3,
  phase: 1,
  shielded: false,
  shieldScale: 1,
  heat: 1,
  fallSec: null,
  presence: 1,
  loosePlate: null,
  hurtFlash: false,
  animPhase: 1.5,
};

describe("castPosePlanner", () => {
  it("lets Pip grin over a hit, whatever Pip is doing", () => {
    for (const animState of ["idle", "move"] as const) {
      const calm = planPipCastPose({ ...BASE_PIP, animState }, 1, false);
      const happy = planPipCastPose(
        { ...BASE_PIP, animState, cheer: 1 },
        1,
        false,
      );
      expect(happy.mouth).toBeCloseTo(1);
      expect(happy.lid).toBeCloseTo(1);
      expect(happy.mouth).toBeGreaterThan(calm.mouth ?? 1);
    }
    const cheering = { ...BASE_PIP, cheer: 1 };
    expect(planPipCastPose(cheering, 1, true)).toEqual(
      planPipCastPose(BASE_PIP, 1, true),
    );
    const dying = { ...BASE_PIP, animState: "dying" as const };
    expect(planPipCastPose({ ...dying, cheer: 1 }, 1, false)).toEqual(
      planPipCastPose(dying, 1, false),
    );
  });

  it("makes Enemies panic at a Bubble on its way, and stare when they fly off", () => {
    const calm = planEnemyCastPose(BASE_ENEMY, 1, false);
    const scared = planEnemyCastPose({ ...BASE_ENEMY, dread: 1 }, 1, false);
    expect(scared.lid).toBe(1);
    expect(scared.mouth).toBe(1);
    expect(scared.lidTilt).toBeGreaterThan(calm.lidTilt ?? 0);
    expect(planEnemyCastPose({ ...BASE_ENEMY, dread: 1 }, 1, true)).toEqual(
      planEnemyCastPose(BASE_ENEMY, 1, true),
    );
    const flying = planEnemyCastPose(
      { ...BASE_ENEMY, lifecycle: "eliminated", dread: 1 },
      1,
      false,
    );
    expect(flying.lid).toBe(1);
    expect(flying.raise).toBeGreaterThan(0.8);
  });

  it("plans expressive Pip poses across idle, blinks, move banking, puffed push, celebration, dying, and reduced motion", () => {
    // Idle glance & blink window
    const idleOpen = planPipCastPose(BASE_PIP, 1.0, false);
    const idleBlink = planPipCastPose(BASE_PIP, 0.075, false);
    expect(idleOpen.lid).toBeGreaterThan(0.6);
    expect(idleBlink.lid).toBeLessThan(0.2);
    expect(idleOpen.amplitude).toBeGreaterThan(0.3);

    // Swim banking
    const swim = planPipCastPose(
      { ...BASE_PIP, animState: "move" },
      0.3,
      false,
    );
    expect(swim.amplitude).toBe(1);
    expect(swim.roll).not.toBe(0);

    // Puffed-cheek push
    const push = planPipCastPose(
      { ...BASE_PIP, animState: "push" },
      0.4,
      false,
    );
    expect(push.puff).toBeGreaterThanOrEqual(0.9);
    expect(push.mouth).toBeGreaterThanOrEqual(0.9);
    expect(push.lunge).toBeGreaterThan(0.1);

    // Celebratory barrel roll
    const party = planPipCastPose(
      { ...BASE_PIP, celebrating: true },
      0.5,
      false,
    );
    expect(party.roll).toBeGreaterThan(3);
    expect(party.amplitude).toBeGreaterThan(1);

    // Dying shock & cartwheel (normal and reduced motion)
    const dyingEarly = planPipCastPose(
      { ...BASE_PIP, animState: "dying", animPhase: 0.2 },
      0.5,
      false,
    );
    const dyingLate = planPipCastPose(
      { ...BASE_PIP, animState: "dying", animPhase: 0.8 },
      0.5,
      true,
    );
    expect(dyingEarly.puff).toBeGreaterThan(dyingLate.puff ?? 0);
    expect(dyingLate.roll).toBe(0);

    // Reduced motion freezes idle & push cleanly
    const frozenIdle = planPipCastPose(BASE_PIP, 2.0, true);
    const frozenPush = planPipCastPose(
      { ...BASE_PIP, animState: "push" },
      2.0,
      true,
    );
    expect(frozenIdle.amplitude).toBe(0);
    expect(frozenPush.puff).toBeGreaterThan(frozenIdle.puff ?? 0);
  });

  it("plans poses for all four enemy archetypes across active, telegraph, trapped, incubating, and reduced motion", () => {
    const urchin = planEnemyCastPose(BASE_ENEMY, 1.0, false);
    expect(urchin.lidTilt).toBeLessThan(-0.3);
    expect(planEnemyCastPose(BASE_ENEMY, 1.0, true).amplitude).toBe(0);

    const crabWalk = planEnemyCastPose(
      { ...BASE_ENEMY, archetype: "crab", modelId: "pinch_crab" },
      1.0,
      false,
    );
    const crabWalkFrozen = planEnemyCastPose(
      { ...BASE_ENEMY, archetype: "crab", modelId: "pinch_crab" },
      1.0,
      true,
    );
    const crabPush = planEnemyCastPose(
      {
        ...BASE_ENEMY,
        archetype: "crab",
        modelId: "pinch_crab",
        telegraphKind: "push",
        telegraphIntensity: 0.9,
      },
      1.0,
      false,
    );
    const crabPushFrozen = planEnemyCastPose(
      {
        ...BASE_ENEMY,
        archetype: "crab",
        modelId: "pinch_crab",
        telegraphKind: "push",
        telegraphIntensity: 0.9,
      },
      1.0,
      true,
    );
    expect(crabPush.raise).toBeGreaterThan(crabWalk.raise ?? 0);
    expect(crabWalkFrozen.amplitude).toBe(0);
    expect(crabPushFrozen.amplitude).toBe(0);

    const squidSwim = planEnemyCastPose(
      { ...BASE_ENEMY, archetype: "squid", modelId: "ink_squid" },
      1.0,
      false,
    );
    const squidSwimFrozen = planEnemyCastPose(
      { ...BASE_ENEMY, archetype: "squid", modelId: "ink_squid" },
      1.0,
      true,
    );
    const squidSpit = planEnemyCastPose(
      {
        ...BASE_ENEMY,
        archetype: "squid",
        modelId: "ink_squid",
        telegraphKind: "spit",
        telegraphIntensity: 0.8,
      },
      1.0,
      false,
    );
    const squidSpitFrozen = planEnemyCastPose(
      {
        ...BASE_ENEMY,
        archetype: "squid",
        modelId: "ink_squid",
        telegraphKind: "spit",
        telegraphIntensity: 0.8,
      },
      1.0,
      true,
    );
    const squidPush = planEnemyCastPose(
      {
        ...BASE_ENEMY,
        archetype: "squid",
        modelId: "ink_squid",
        telegraphKind: "push",
        telegraphIntensity: 0.8,
      },
      1.0,
      false,
    );
    const squidPushFrozen = planEnemyCastPose(
      {
        ...BASE_ENEMY,
        archetype: "squid",
        modelId: "ink_squid",
        telegraphKind: "push",
        telegraphIntensity: 0.8,
      },
      1.0,
      true,
    );
    expect(squidSpit.glow).toBeGreaterThan(squidSwim.glow ?? 0);
    expect(squidPush.raise).toBeGreaterThan(0.7);
    expect(squidSwimFrozen.amplitude).toBe(0);
    expect(squidSpitFrozen.amplitude).toBe(0);
    expect(squidPushFrozen.amplitude).toBe(0);

    // Volt Jelly idle + occasional spark + telegraph
    const jellyCalm = planEnemyCastPose(
      { ...BASE_ENEMY, archetype: "jelly", modelId: "volt_jelly", entityId: 0 },
      0,
      false,
    );
    const jellySpark = planEnemyCastPose(
      { ...BASE_ENEMY, archetype: "jelly", modelId: "volt_jelly", entityId: 0 },
      Math.PI / 4.8,
      false,
    );
    const jellyFrozen = planEnemyCastPose(
      { ...BASE_ENEMY, archetype: "jelly", modelId: "volt_jelly" },
      1.0,
      true,
    );
    const jellyTele = planEnemyCastPose(
      {
        ...BASE_ENEMY,
        archetype: "jelly",
        modelId: "volt_jelly",
        telegraphKind: "push",
        telegraphIntensity: 0.9,
      },
      1.0,
      false,
    );
    const jellyTeleFrozen = planEnemyCastPose(
      {
        ...BASE_ENEMY,
        archetype: "jelly",
        modelId: "volt_jelly",
        telegraphKind: "push",
        telegraphIntensity: 0.9,
      },
      1.0,
      true,
    );
    expect(jellyCalm.glow).toBe(0);
    expect(jellySpark.glow).toBeGreaterThan(0);
    expect(jellyTele.glow).toBeGreaterThan(0.8);
    expect(jellyFrozen.amplitude).toBe(0);
    expect(jellyTeleFrozen.amplitude).toBe(0);

    // Trapped & incubating
    const trapped = planEnemyCastPose(
      { ...BASE_ENEMY, lifecycle: "trapped", trappedWarning: false },
      1.0,
      false,
    );
    const trappedWarn = planEnemyCastPose(
      { ...BASE_ENEMY, lifecycle: "trapped", trappedWarning: true },
      1.0,
      true,
    );
    expect(trappedWarn.mouth).toBeGreaterThan(trapped.mouth ?? 0);

    const incEarly = planEnemyCastPose(
      { ...BASE_ENEMY, lifecycle: "incubating", scale: 0.4 },
      1.0,
      false,
    );
    const incLate = planEnemyCastPose(
      { ...BASE_ENEMY, lifecycle: "incubating", scale: 0.95 },
      1.0,
      true,
    );
    expect(incLate.lid).toBeGreaterThan(incEarly.lid ?? 0);
    expect(incLate.raise).toBeGreaterThan(0);
  });

  it("plans Abyssal Kraken phases 1..3, hurt recoil, and erupting tentacle slam poses", () => {
    const p1 = planKrakenCastPose(BASE_BOSS, false, false);
    const p2 = planKrakenCastPose(
      { ...BASE_BOSS, hp: 2, phase: 2 },
      true,
      false,
    );
    const p3 = planKrakenCastPose(
      { ...BASE_BOSS, hp: 1, phase: 3 },
      true,
      false,
    );
    const hurt = planKrakenCastPose(
      { ...BASE_BOSS, hurtFlash: true },
      false,
      true,
    );

    expect(p2.glow).toBeGreaterThan(p1.glow ?? 0);
    expect(p3.glow).toBeGreaterThan(p2.glow ?? 0);
    expect(hurt.glow).toBe(1);
    expect(hurt.squash).toBeLessThan(0);
    expect(hurt.amplitude).toBe(0);

    const teleTent: PlannedTentacle3d = {
      x: 0,
      y: 0,
      z: 0,
      status: "telegraphing",
      scaleY: 0.35,
    };
    const strikeTent: PlannedTentacle3d = {
      x: 0,
      y: 0,
      z: 0,
      status: "striking",
      scaleY: 1.0,
    };
    const tTele = planKrakenTentacleCastPose(teleTent, 1.0, 0, false);
    const tStrike = planKrakenTentacleCastPose(strikeTent, 1.0, 1, false);
    const tFrozen = planKrakenTentacleCastPose(strikeTent, 1.0, 1, true);
    expect(tStrike.raise).toBeGreaterThan(tTele.raise ?? 0);
    expect(tStrike.mouth).toBeGreaterThan(tTele.mouth ?? 0);
    expect(tFrozen.amplitude).toBe(0);
  });
});
