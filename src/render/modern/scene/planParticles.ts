import { arenaTileToWorld } from "../cameraPlanner.js";
import { burstParticleAt } from "../burstPlanner.js";
import { planKnockout } from "../knockouts.js";
import { MODERN_ENTITY_COLORS } from "../palette3d.js";
import { DIZZY_SEC } from "../vfx/vfxState.js";
import { planBlastAir } from "./planBlasts.js";
import type {
  PlannedAmbientBubble3d,
  PlannedBubble3d,
  PlannedEnemy3d,
  PlannedParticle3d,
  PlannedPip3d,
} from "./plannedScene.js";
import { planLampSparks } from "./planLampSparks.js";
import type { SceneContext } from "./sceneContext.js";

const DIZZY_STARS = 4;
const AMBIENT_BUBBLES = 12;

/** The cast as this frame shows it. Particles come off what is seen, not off the Tick. */
interface PlannedCast {
  readonly bubbles: readonly PlannedBubble3d[];
  readonly pip: PlannedPip3d;
  readonly enemies: readonly PlannedEnemy3d[];
}

function times<T>(count: number, make: (i: number) => T): T[] {
  return Array.from({ length: count }, (_, i) => make(i));
}

/** A ring of toy stars over every Enemy that got hit by its own side. */
function planDizzyStars({ state, vfx }: SceneContext): PlannedParticle3d[] {
  return vfx.dizzy.flatMap(({ entityId, ageSec }) => {
    const enemy = state.arena.enemies.find((e) => e.entityId === entityId);
    if (enemy === undefined) return [];
    const at = arenaTileToWorld(enemy.x, enemy.y, 1.05);
    // They pop up and shrink away.
    const size = Math.min(1, ageSec * 8, (DIZZY_SEC - ageSec) * 4);
    return times(DIZZY_STARS, (i): PlannedParticle3d => {
      const angle = ageSec * 5.5 + (i / DIZZY_STARS) * Math.PI * 2;
      return {
        shape: "star",
        x: at.x + Math.cos(angle) * 0.56,
        y: at.y + Math.sin(angle * 2) * 0.05,
        z: at.z + Math.sin(angle) * 0.56,
        scale: size * 0.3,
        color:
          i % 2 === 0
            ? MODERN_ENTITY_COLORS.pearlGold
            : MODERN_ENTITY_COLORS.inkTrap,
        turn: angle,
      };
    });
  });
}

function planBursts(
  { vfx }: SceneContext,
  stride: number,
): PlannedParticle3d[] {
  return vfx.bursts.flatMap((burst) =>
    burst.seeds.flatMap((seed, i) => {
      if (i % stride !== 0) return [];
      const at = burstParticleAt(seed, burst.ageSec, burst.durationSec);
      return at === null
        ? []
        : [
            {
              shape: seed.shape,
              x: burst.x + at.dx,
              y: Math.max(0.06, burst.y + at.dy),
              z: burst.z + at.dz,
              scale: at.scale,
              color: seed.color,
              turn: at.turn,
            },
          ];
    }),
  );
}

/** Flying Enemies leave a trail of air. */
function planKnockoutTrails(
  { vfx }: SceneContext,
  stride: number,
): PlannedParticle3d[] {
  const trail: PlannedParticle3d[] = [];
  for (const knockout of vfx.knockouts) {
    for (let i = 1; i <= 5; i += stride) {
      const then = knockout.ageSec - i * 0.045;
      if (then <= 0.12) continue;
      const at = planKnockout(knockout, then);
      trail.push({
        x: at.x + Math.sin(i * 2.4 + then * 9) * 0.08,
        y: at.y + 0.4,
        z: at.z,
        scale: 0.16 - i * 0.022,
        color: "#E8FBFF",
      });
    }
  }
  return trail;
}

/** The droplets that whirl behind a sliding Bubble. */
function planSlipstream(
  bubble: PlannedBubble3d,
  sec: number,
  size: number,
): PlannedParticle3d[] {
  const backX = -Math.sin(bubble.yaw);
  const backZ = -Math.cos(bubble.yaw);
  return times(3, (i) => {
    const phase = (sec * 4.5 + i * 0.33 + bubble.entityId * 0.17) % 1;
    const dist = 0.28 + phase * 0.65;
    const wobble = Math.sin(sec * 11 + i * 2.1) * 0.11;
    return {
      x: bubble.x + backX * dist - backZ * wobble,
      y: 0.34 + (1 - phase) * 0.18,
      z: bubble.z + backZ * dist + backX * wobble,
      scale: (0.065 - phase * 0.035) * size,
      color: bubble.modelId === "bubble_clear" ? "#C8F7FF" : bubble.color,
    };
  });
}

/** Sparks off a fuse that is about to run out. */
function planFuseSparks(
  { x, y, z, fuseFinalUrgency: urgency }: PlannedBubble3d,
  sec: number,
): PlannedParticle3d[] {
  if (urgency <= 0) return [];
  const count = 2 + Math.floor(urgency * 3);
  return times(count, (i) => {
    const phase = (sec * (5 + urgency * 6) + i / count) % 1;
    const angle = sec * 8 + i * ((Math.PI * 2) / count);
    return {
      x: x + Math.cos(angle) * (0.08 + phase * 0.28),
      y: y + 0.82 + phase * 0.36 - phase * phase * 0.18,
      z: z + Math.sin(angle) * (0.08 + phase * 0.28),
      scale: (0.075 - phase * 0.035) * (0.8 + urgency * 0.4),
      color:
        i % 2 === 0
          ? MODERN_ENTITY_COLORS.dynamiteSpark
          : MODERN_ENTITY_COLORS.blastOuter,
    };
  });
}

/** Motes that drift between Jewels lying side by side: these two could become three. */
function planJewelMotes({
  state,
  vfx,
  resting,
}: SceneContext): PlannedParticle3d[] {
  const grid = state.arena.bubbles.resting;
  return resting.flatMap(({ kind, x, y }) => {
    if (kind !== "jewel") return [];
    const from = arenaTileToWorld(x, y, 0.46);
    return [
      { x: x + 1, y },
      { x, y: y + 1 },
    ]
      .filter((next) => grid[next.y]?.[next.x]?.kind === "jewel")
      .flatMap((next) => {
        const to = arenaTileToWorld(next.x, next.y, 0.46);
        return times(3, (i) => {
          const t = (vfx.elapsedSec * 0.85 + i / 3) % 1;
          return {
            x: from.x + (to.x - from.x) * t,
            y: from.y + Math.sin(t * Math.PI) * 0.16,
            z: from.z + (to.z - from.z) * t,
            scale: 0.058 * (0.7 + 0.5 * Math.sin(t * Math.PI)),
            color: i % 2 === 0 ? MODERN_ENTITY_COLORS.jewel : "#FFE066",
          };
        });
      });
  });
}

function planPipWake(
  pip: PlannedPip3d,
  sec: number,
  size: number,
): PlannedParticle3d[] {
  if (pip.animState !== "move") return [];
  const backX = -Math.sin(pip.yaw);
  const backZ = -Math.cos(pip.yaw);
  return times(2, (i) => {
    const phase = (sec * 4.2 + i * 0.5) % 1;
    return {
      x: pip.x + backX * (0.28 + phase * 0.42) + (i === 0 ? -0.07 : 0.07),
      y: 0.34 + phase * 0.24,
      z: pip.z + backZ * (0.28 + phase * 0.42),
      scale: (0.045 - phase * 0.02) * size,
      color: "#A8F6FF",
    };
  });
}

function planBubbleWake(
  bubble: PlannedBubble3d,
  sec: number,
  size: number,
): PlannedParticle3d {
  const phase = (sec * 6.5 + bubble.entityId * 0.31) % 1;
  return {
    x: bubble.x - Math.sin(bubble.yaw) * (0.24 + phase * 0.38),
    y: bubble.y + 0.12 + phase * 0.18,
    z: bubble.z - Math.cos(bubble.yaw) * (0.24 + phase * 0.38),
    scale: (0.052 - phase * 0.024) * size,
    color: bubble.fuseLit ? MODERN_ENTITY_COLORS.dynamiteSpark : bubble.color,
  };
}

function planInkWisp(
  squid: PlannedEnemy3d,
  sec: number,
  size: number,
): PlannedParticle3d {
  const phase = (sec * 2.6 + squid.entityId * 0.23) % 1;
  return {
    x: squid.x - Math.sin(squid.yaw) * (0.22 + phase * 0.32),
    y: squid.y + 0.2 + phase * 0.16,
    z: squid.z - Math.cos(squid.yaw) * (0.22 + phase * 0.32),
    scale: (0.055 - phase * 0.028) * size,
    color: "#4C2B99",
  };
}

/** Everything small that flies about. Low quality shows half of what bursts. */
export function planParticles(
  ctx: SceneContext,
  { bubbles, pip, enemies }: PlannedCast,
  particleScale: number,
): PlannedParticle3d[] {
  if (ctx.still || particleScale <= 0) return [];
  const { state, vfx } = ctx;
  const sec = vfx.elapsedSec;
  const stride = particleScale < 0.8 ? 2 : 1;
  const sliding = bubbles.filter((bubble) => bubble.isSliding);
  const squids = enemies.filter(
    (enemy) => enemy.modelId === "ink_squid" && enemy.lifecycle === "active",
  );
  return [
    ...planBlastAir(state, vfx, stride),
    ...planLampSparks(vfx.lamps, sec, stride),
    ...planDizzyStars(ctx),
    ...planBursts(ctx, stride),
    ...planKnockoutTrails(ctx, stride),
    ...bubbles.flatMap((bubble) => [
      ...(bubble.isSliding ? planSlipstream(bubble, sec, particleScale) : []),
      ...planFuseSparks(bubble, sec),
    ]),
    ...planJewelMotes(ctx),
    ...planPipWake(pip, sec, particleScale),
    ...sliding.map((bubble) => planBubbleWake(bubble, sec, particleScale)),
    ...squids.map((squid) => planInkWisp(squid, sec, particleScale)),
  ];
}

/** Air that rises through the whole Arena, too tiny to be mistaken for a Bubble in the maze. */
export function planAmbientBubbles({
  vfx,
  still,
}: SceneContext): PlannedAmbientBubble3d[] {
  if (still) return [];
  return times(AMBIENT_BUBBLES, (i) => {
    const speed = 0.45 + (i % 4) * 0.18;
    return {
      x: -7.2 + ((i * 1.37) % 14.4) + Math.sin(vfx.elapsedSec * 1.6 + i) * 0.25,
      y: 0.15 + ((vfx.elapsedSec * speed + i * 0.67) % 3.8),
      z: -4.6 + ((i * 2.13) % 9.2),
      radius: 0.028 + (i % 4) * 0.012,
    };
  });
}
