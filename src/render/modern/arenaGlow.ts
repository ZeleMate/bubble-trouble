import { Color } from "three";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../../sim/index.js";
import { BUBBLE_PEARLS, MODERN_ENTITY_COLORS } from "./palette3d.js";
import type { ModernScenePlan, PlannedBubble3d } from "./vfxPlanner3d.js";

const CELLS_PER_TILE = 4;
export const GLOW_COLS = ARENA_WIDTH * CELLS_PER_TILE;
export const GLOW_ROWS = ARENA_HEIGHT * CELLS_PER_TILE;

/** What many lights in one place come close to, so that Bubbles still stand out from the floor. */
const BRIGHTEST = 0.45;

/** The dark stone of the Arena would swallow coloured light, so it gets this much for free. */
export const BOUNCE_ALBEDO = 0.36;

/** How much of its own colour the stone loses under the brightest coloured light. */
export const STONE_YIELD = 1.7;

/** Something that casts coloured light on what is around it. */
export interface GlowSource {
  readonly x: number;
  readonly z: number;
  readonly color: string;
  readonly strength: number;
  /** How far its light reaches, in tiles. */
  readonly reach: number;
  /** The light of a Bounce Bubble: a clear Bubble in its colour could be taken for one. */
  readonly stoneOnly?: true;
}

function bubbleGlow(bubble: PlannedBubble3d): GlowSource | null {
  const { x, z } = bubble;
  if (bubble.fuseLit) {
    return {
      x,
      z,
      color: MODERN_ENTITY_COLORS.blastLight,
      strength: 0.6 + bubble.fuseUrgency * 0.5,
      reach: 2.1 + bubble.fuseUrgency * 0.6,
    };
  }
  switch (bubble.modelId) {
    case "jewel":
      return {
        x,
        z,
        color: MODERN_ENTITY_COLORS.jewel,
        strength: 0.75,
        reach: 2.1,
      };
    case "dynamite_std":
    case "dynamite_super":
      return {
        x,
        z,
        color: MODERN_ENTITY_COLORS.dynamiteSuper,
        strength: 0.32,
        reach: 1.5,
      };
    case "bubble_bounce_1":
    case "bubble_bounce_2":
    case "bubble_bounce_3": {
      // The colour of the bounces that are left, like the shell. A spent one is white.
      const left = bubble.remainingBounces;
      if (left !== 1 && left !== 2 && left !== 3) {
        return null;
      }
      return {
        x,
        z,
        color: BUBBLE_PEARLS[left].core,
        strength: 0.36,
        reach: 1.6,
        stoneOnly: true,
      };
    }
    case "bubble_clear":
      return null;
  }
}

/** Everything in the Arena that glows. */
export function planGlowSources(
  plan: Pick<
    ModernScenePlan,
    "bubbles" | "enemies" | "drifters" | "boss" | "explosions"
  >,
): readonly GlowSource[] {
  const sources = plan.bubbles.flatMap((bubble) => bubbleGlow(bubble) ?? []);
  for (const { x, z, archetype, lifecycle } of plan.enemies) {
    if (archetype === "jelly" && lifecycle === "active") {
      const color = MODERN_ENTITY_COLORS.jellyBody;
      sources.push({ x, z, color, strength: 0.65, reach: 2 });
    }
  }
  for (const { x, z, modelId } of plan.drifters) {
    const color =
      modelId === "drifter_pearl"
        ? MODERN_ENTITY_COLORS.pearlGold
        : modelId === "drifter_freeze"
          ? MODERN_ENTITY_COLORS.freezeCyan
          : MODERN_ENTITY_COLORS.invisViolet;
    sources.push({ x, z, color, strength: 0.65, reach: 1.9 });
  }
  if (plan.boss !== null) {
    const { x, z, phase, hurtFlash } = plan.boss;
    const color = MODERN_ENTITY_COLORS.krakenGlow;
    const strength = hurtFlash ? 1.6 : 0.6 + phase * 0.15;
    sources.push({ x, z, color, strength, reach: 4 });
  }
  for (const { x, z, scale } of plan.explosions) {
    const color = MODERN_ENTITY_COLORS.blastLight;
    // Swells and dies down with the fire.
    const strength = Math.max(0, scale - 0.5) * 0.35;
    sources.push({ x, z, color, strength, reach: 2.6 });
  }
  return sources;
}

const linearColors = new Map<string, Color>();

/** Light adds up in linear colours, not in the ones that a palette is written in. */
function linearColor(hex: string): Color {
  let color = linearColors.get(hex);
  if (color === undefined) {
    color = new Color(hex);
    linearColors.set(hex, color);
  }
  return color;
}

function sameLight(
  before: readonly GlowSource[],
  now: readonly GlowSource[],
): boolean {
  return (
    before.length === now.length &&
    before.every((a, i) => {
      const b = now[i];
      return (
        a.x === b?.x &&
        a.z === b.z &&
        a.color === b.color &&
        a.strength === b.strength &&
        a.reach === b.reach &&
        a.stoneOnly === b.stoneOnly
      );
    })
  );
}

/** A small picture of the coloured light in the Arena, seen from above. */
export class ArenaGlow {
  /** One texel per cell, rows along z. Alpha is how much of the light colours clear Bubbles. */
  readonly texels = new Uint8Array(GLOW_COLS * GLOW_ROWS * 4);
  private readonly light = new Float32Array(GLOW_COLS * GLOW_ROWS * 4);

  private painted: readonly GlowSource[] | null = null;

  /** Returns whether the picture changed. */
  paint(sources: readonly GlowSource[]): boolean {
    if (this.painted !== null && sameLight(this.painted, sources)) {
      return false;
    }
    this.painted = sources;
    this.light.fill(0);
    for (const source of sources) {
      this.dab(source);
    }
    const { light, texels } = this;
    for (let i = 0; i < light.length; i += 4) {
      const peak = Math.max(
        light[i] ?? 0,
        light[i + 1] ?? 0,
        light[i + 2] ?? 0,
      );
      // All channels by the same factor, or a bright light would lose its colour.
      const share =
        peak === 0 ? 0 : (BRIGHTEST * (1 - Math.exp(-peak / BRIGHTEST))) / peak;
      for (let channel = i; channel < i + 4; channel += 1) {
        texels[channel] = Math.round(255 * share * (light[channel] ?? 0));
      }
    }
    return true;
  }

  /** Paint again next time, for new materials. */
  forget(): void {
    this.painted = null;
  }

  /** Add a soft round dab that fades to nothing at the reach of the light. */
  private dab(source: GlowSource): void {
    const { x, z, color, strength, reach } = source;
    const { light } = this;
    const { r, g, b } = linearColor(color);
    const caught = source.stoneOnly === true ? 0 : Math.max(r, g, b);
    const col = (x + ARENA_WIDTH / 2) * CELLS_PER_TILE - 0.5;
    const row = (z + ARENA_HEIGHT / 2) * CELLS_PER_TILE - 0.5;
    const cells = reach * CELLS_PER_TILE;
    const lastCol = Math.min(GLOW_COLS - 1, Math.floor(col + cells));
    const lastRow = Math.min(GLOW_ROWS - 1, Math.floor(row + cells));
    for (let v = Math.max(0, Math.ceil(row - cells)); v <= lastRow; v += 1) {
      for (let u = Math.max(0, Math.ceil(col - cells)); u <= lastCol; u += 1) {
        const away = ((u - col) ** 2 + (v - row) ** 2) / (cells * cells);
        if (away >= 1) {
          continue;
        }
        const share = strength * (1 - away) ** 2;
        const i = (v * GLOW_COLS + u) * 4;
        light[i] = (light[i] ?? 0) + r * share;
        light[i + 1] = (light[i + 1] ?? 0) + g * share;
        light[i + 2] = (light[i + 2] ?? 0) + b * share;
        light[i + 3] = (light[i + 3] ?? 0) + caught * share;
      }
    }
  }
}
