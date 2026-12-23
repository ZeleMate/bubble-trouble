import { ARENA_HEIGHT, ARENA_WIDTH } from "../../sim/index.js";
import { linearColor } from "./arenaGlow.js";
import {
  BUBBLE_PEARLS,
  DYNAMITE_HULLS,
  MODERN_ENTITY_COLORS,
} from "./palette3d.js";
import type {
  ModernScenePlan,
  PlannedBubble3d,
  PlannedEnemy3d,
} from "./vfxPlanner3d.js";

const CELLS_PER_TILE = 8;
export const MIRROR_COLS = ARENA_WIDTH * CELLS_PER_TILE;
export const MIRROR_ROWS = ARENA_HEIGHT * CELLS_PER_TILE;

/** Height of the slice through the Arena that the picture shows: the middle of a Bubble. */
export const MIRROR_HEIGHT = 0.42;

/** How clearly the floor mirrors, seen from above and at a glancing angle. */
export const MIRROR_ABOVE = 0.09;
export const MIRROR_GLANCING = 0.13;

/** Something that shows in the polished floor. */
export interface MirroredBody {
  readonly x: number;
  readonly z: number;
  readonly color: string;
  readonly radius: number;
  /** 0 to 1: less than 1 for a body that is see-through. */
  readonly strength?: number;
}

function bubbleColor(bubble: PlannedBubble3d): string {
  switch (bubble.modelId) {
    case "jewel":
      return MODERN_ENTITY_COLORS.jewel;
    case "dynamite_std":
    case "dynamite_super":
      return DYNAMITE_HULLS[bubble.modelId];
    default: {
      const left = Math.max(0, Math.min(3, bubble.remainingBounces));
      return BUBBLE_PEARLS[left as keyof typeof BUBBLE_PEARLS].core;
    }
  }
}

const ENEMY_COLORS: Readonly<Record<PlannedEnemy3d["archetype"], string>> = {
  urchin: MODERN_ENTITY_COLORS.urchinBody,
  crab: MODERN_ENTITY_COLORS.crabBody,
  squid: MODERN_ENTITY_COLORS.squidBody,
  jelly: MODERN_ENTITY_COLORS.jellyBody,
};

const DRIFTER_COLORS = {
  drifter_pearl: MODERN_ENTITY_COLORS.pearlGold,
  drifter_freeze: MODERN_ENTITY_COLORS.freezeCyan,
  drifter_invis: MODERN_ENTITY_COLORS.invisViolet,
} as const;

/** Everything that stands on the floor of the Arena or swims close above it. */
export function planMirroredBodies(
  plan: Pick<
    ModernScenePlan,
    | "bubbles"
    | "enemies"
    | "inkTraps"
    | "drifters"
    | "boss"
    | "tentacles"
    | "pip"
  >,
): readonly MirroredBody[] {
  const bodies: MirroredBody[] = plan.bubbles.map((bubble) => ({
    x: bubble.x,
    z: bubble.z,
    color: bubbleColor(bubble),
    radius: 0.44 * bubble.scale,
  }));
  for (const { x, z, archetype, lifecycle, scale } of plan.enemies) {
    // A crushed Enemy flies off.
    if (lifecycle !== "eliminated") {
      bodies.push({
        x,
        z,
        color: ENEMY_COLORS[archetype],
        radius: 0.36 * scale,
      });
    }
  }
  for (const { x, z, modelId } of plan.drifters) {
    bodies.push({ x, z, color: DRIFTER_COLORS[modelId], radius: 0.32 });
  }
  if (plan.boss !== null) {
    const { x, z, presence } = plan.boss;
    const color = MODERN_ENTITY_COLORS.krakenArmor;
    bodies.push({ x, z, color, radius: 1.2, strength: presence });
  }
  for (const { x, z } of plan.inkTraps) {
    bodies.push({ x, z, color: MODERN_ENTITY_COLORS.inkTrap, radius: 0.3 });
  }
  for (const { x, z } of plan.tentacles) {
    const color = MODERN_ENTITY_COLORS.tentacleBody;
    bodies.push({ x, z, color, radius: 0.3 });
  }
  const { x, z, alpha, scale } = plan.pip;
  bodies.push({
    x,
    z,
    color: MODERN_ENTITY_COLORS.crabBody,
    radius: 0.36 * scale,
    strength: alpha,
  });
  return bodies;
}

/** How far the rim of a body blurs, in tiles. */
const BLUR = 0.16;

/** A small picture of what stands in the Arena, seen from above, for the floor to mirror. */
export class ArenaMirror {
  /** RGBA, one texel per cell, rows along z, black where nothing stands. */
  readonly texels = new Uint8Array(MIRROR_COLS * MIRROR_ROWS * 4);
  private painted: readonly MirroredBody[] | null = null;

  /** Returns whether the picture changed. */
  paint(bodies: readonly MirroredBody[]): boolean {
    if (this.painted !== null && sameBodies(this.painted, bodies)) {
      return false;
    }
    this.painted = bodies;
    this.texels.fill(0);
    for (const body of bodies) {
      this.dab(body);
    }
    return true;
  }

  /** Paint again next time, for new materials. */
  forget(): void {
    this.painted = null;
  }

  private dab({ x, z, color, radius, strength = 1 }: MirroredBody): void {
    const { texels } = this;
    const { r, g, b } = linearColor(color);
    const col = (x + ARENA_WIDTH / 2) * CELLS_PER_TILE - 0.5;
    const row = (z + ARENA_HEIGHT / 2) * CELLS_PER_TILE - 0.5;
    const cells = (radius + BLUR / 2) * CELLS_PER_TILE;
    // The rim of the picture stays black: past it, the floor sees the last texel again.
    const lastCol = Math.min(MIRROR_COLS - 2, Math.floor(col + cells));
    const lastRow = Math.min(MIRROR_ROWS - 2, Math.floor(row + cells));
    for (let v = Math.max(1, Math.ceil(row - cells)); v <= lastRow; v += 1) {
      for (let u = Math.max(1, Math.ceil(col - cells)); u <= lastCol; u += 1) {
        const gap = (cells - Math.hypot(u - col, v - row)) / CELLS_PER_TILE;
        const share = 255 * strength * Math.max(0, Math.min(1, gap / BLUR));
        const i = (v * MIRROR_COLS + u) * 4;
        texels[i] = Math.max(texels[i] ?? 0, Math.round(r * share));
        texels[i + 1] = Math.max(texels[i + 1] ?? 0, Math.round(g * share));
        texels[i + 2] = Math.max(texels[i + 2] ?? 0, Math.round(b * share));
      }
    }
  }
}

function sameBodies(
  before: readonly MirroredBody[],
  now: readonly MirroredBody[],
): boolean {
  return (
    before.length === now.length &&
    before.every((a, i) => {
      const b = now[i];
      return (
        a.x === b?.x &&
        a.z === b.z &&
        a.color === b.color &&
        a.radius === b.radius &&
        a.strength === b.strength
      );
    })
  );
}
