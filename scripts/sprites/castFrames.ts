import {
  TRAPPED_CAST_SCALE,
  type CastPose,
} from "../../src/render/cast/index.js";

export type BakedCreature = "pip" | "drift_urchin";

/** One sprite: an ordered list of poses for one creature. */
export interface CastSprite {
  readonly id: string;
  readonly creature: BakedCreature;
  /** Whether the frames repeat, or play once and stop. */
  readonly loops: boolean;
  /** Whether the creature is drawn inside a trapping Bubble. */
  readonly inBubble: boolean;
  readonly poses: readonly Partial<CastPose>[];
}

/**
 * Headings for the baked views. Sideways views turn towards the viewer so the
 * eyes stay visible. Only right-facing views are baked; the Renderer flips them.
 */
export const BAKED_HEADINGS = Object.freeze({
  h: -0.62,
  up: Math.PI / 2,
  down: -Math.PI / 2,
  turn_up_h: 0.14,
  turn_down_h: -1.1,
});

type View = keyof typeof BAKED_HEADINGS;

const TAU = Math.PI * 2;

function cycle(
  count: number,
  view: View,
  at: (t: number, index: number) => Partial<CastPose>,
): readonly Partial<CastPose>[] {
  return Array.from({ length: count }, (_, i) => ({
    heading: BAKED_HEADINGS[view],
    phase: i / count,
    ...at(i / count, i),
  }));
}

function sprite(
  id: string,
  creature: BakedCreature,
  poses: readonly Partial<CastPose>[],
  options: { readonly loops?: boolean; readonly inBubble?: boolean } = {},
): CastSprite {
  return {
    id,
    creature,
    poses,
    loops: options.loops ?? true,
    inBubble: options.inBubble ?? false,
  };
}

/** Where Pip looks in each idle frame: 1 is to the left, -1 to the right. */
const IDLE_GLANCE = [
  0, 0, 0, 0.6, 1, 1, 1, 1, 0.5, 0, 0, -0.5, -1, -1, -1, -1, -1, -0.5, 0, 0, 0,
  0, 0, 0,
] as const;
const IDLE_FRAMES = IDLE_GLANCE.length;
/** Eyelid opening while a blink closes and opens again. */
const BLINK = [0.34, 0, 0, 0.36] as const;

/** Breathing, fluttering fins, a glance to each side and a blink. */
const pipIdle = (view: View): readonly Partial<CastPose>[] =>
  cycle(IDLE_FRAMES, view, (t, i) => {
    const glance = IDLE_GLANCE[i] ?? 0;
    // From behind, Pip peeks over each shoulder instead, and blinks while peeking.
    const peeks = view === "up";
    const breath = Math.sin(t * TAU * 2);
    return {
      // Three fin strokes per loop.
      phase: t * 3,
      amplitude: 0.4,
      puff: 0.15 + 0.15 * breath,
      squash: 0.03 * breath,
      ...(peeks
        ? {
            heading: BAKED_HEADINGS.up + glance * 1.35,
            gazeX: glance * 0.6,
            lid: BLINK[i - 14] ?? 0.9,
            scale: 0.95,
          }
        : { gazeX: glance * 0.45, lid: BLINK[i - 19] ?? 0.68 }),
    };
  });

/** Turning away hides most of the face, so the eyes open wider and look back at the viewer. */
const faceFor = (view: View, lid: number, gazeX = 0): Partial<CastPose> =>
  view === "turn_up_h"
    ? { lid: lid + 0.25, gazeX: -0.6, scale: 0.95 }
    : { lid, gazeX };

const pipSwim = (view: View): readonly Partial<CastPose>[] =>
  cycle(8, view, (t) => ({
    squash: 0.03 * Math.sin(t * TAU * 2),
    ...faceFor(view, 0.64),
  }));

/**
 * Lean back, fill the cheeks, lunge, then recover. The wind-up is short
 * because the Bubble is already moving when the animation starts.
 */
const PUSH: readonly Partial<CastPose>[] = [
  { squash: -0.1, puff: 0.6, lid: 0.45, lidTilt: -0.3, lunge: -0.08 },
  { squash: -0.14, puff: 1, lid: 0.28, lidTilt: -0.45, lunge: -0.12 },
  { squash: 0.08, puff: 0.8, lid: 0.6, lidTilt: -0.45, lunge: 0.02, mouth: 1 },
  { squash: 0.12, puff: 0.6, lid: 0.8, lidTilt: -0.45, lunge: 0.06, mouth: 1 },
  { squash: 0.11, puff: 0.4, lid: 0.8, lidTilt: -0.4, lunge: 0.06, mouth: 1 },
  { squash: 0.09, puff: 0.3, lid: 0.78, lidTilt: -0.35, lunge: 0.05, mouth: 1 },
  {
    squash: 0.05,
    puff: 0.1,
    lid: 0.72,
    lidTilt: -0.2,
    lunge: 0.04,
    mouth: 0.7,
  },
  { squash: -0.03, lid: 0.66, lidTilt: -0.1, lunge: 0.01, mouth: 0.45 },
  { squash: 0.01, lid: 0.64, lidTilt: -0.04 },
];

const pipPush = (view: View): readonly Partial<CastPose>[] =>
  cycle(PUSH.length, view, (_, i) => ({
    amplitude: 0.7,
    // Full cheeks and the stretched lunge need a little room inside the tile.
    scale: i < 6 ? 0.9 : 0.95,
    ...PUSH[i],
  }));

/** Wide-eyed shock, then a shrinking cartwheel that keeps the dizzy face in view. */
const PIP_DYING: readonly Partial<CastPose>[] = Array.from(
  { length: 8 },
  (_, i) => ({
    heading: BAKED_HEADINGS.down,
    phase: i / 3,
    amplitude: 1.3,
    lid: 1.1,
    lidTilt: 0.5,
    mouth: 1,
    puff: i < 2 ? 1 : 0.2,
    roll: i < 2 ? 0 : (i - 1) * 1.05,
    scale: i < 2 ? 0.9 : 1 - (i - 1) * 0.12,
  }),
);

/** Eyes dart left, then right, then narrow, while the spines ripple twice. */
const URCHIN_GAZE = [
  0, 0, 0, 0.32, 0.32, 0.32, 0.1, 0, 0, -0.32, -0.32, -0.32, -0.1, 0, 0, 0,
] as const;
const URCHIN_LID: Readonly<Record<number, number>> = {
  8: 0.5,
  9: 0.46,
  10: 0.44,
  13: 0.34,
  14: 0.3,
  15: 0.46,
};

const urchinCrawl = (view: View): readonly Partial<CastPose>[] =>
  cycle(URCHIN_GAZE.length, view, (t, i) => ({
    phase: t * 2,
    lidTilt: -0.5,
    ...faceFor(view, URCHIN_LID[i] ?? 0.64, URCHIN_GAZE[i]),
  }));

const URCHIN_TRAPPED = cycle(8, "down", (t, i) => ({
  heading: BAKED_HEADINGS.down + 0.35 * Math.sin(t * TAU),
  lid: i % 4 === 3 ? 0.4 : 1,
  lidTilt: 0.4,
  gazeX: 0.4 * Math.sin(t * TAU * 2),
  roll: 0.25 * Math.cos(t * TAU),
  scale: TRAPPED_CAST_SCALE,
}));

/**
 * Every baked sprite. The names extend the Retro sprite IDs: `_h` faces right,
 * `_up` away, and `pip_idle` / `urchin_move` without a suffix face the viewer.
 */
export const CAST_SPRITES: readonly CastSprite[] = [
  sprite("pip_idle", "pip", pipIdle("down")),
  sprite("pip_idle_h", "pip", pipIdle("h")),
  sprite("pip_idle_up", "pip", pipIdle("up")),
  sprite("pip_swim_h", "pip", pipSwim("h")),
  sprite("pip_swim_up", "pip", pipSwim("up")),
  sprite("pip_swim_down", "pip", pipSwim("down")),
  sprite("pip_turn_up_h", "pip", pipSwim("turn_up_h")),
  sprite("pip_turn_down_h", "pip", pipSwim("turn_down_h")),
  sprite("pip_push_h", "pip", pipPush("h"), { loops: false }),
  sprite("pip_push_up", "pip", pipPush("up"), { loops: false }),
  sprite("pip_push_down", "pip", pipPush("down"), { loops: false }),
  sprite("pip_dying", "pip", PIP_DYING, { loops: false }),
  sprite("urchin_move", "drift_urchin", urchinCrawl("down")),
  sprite("urchin_move_h", "drift_urchin", urchinCrawl("h")),
  sprite("urchin_move_up", "drift_urchin", urchinCrawl("up")),
  sprite("urchin_turn_up_h", "drift_urchin", urchinCrawl("turn_up_h")),
  sprite("urchin_turn_down_h", "drift_urchin", urchinCrawl("turn_down_h")),
  sprite("urchin_trapped", "drift_urchin", URCHIN_TRAPPED, { inBubble: true }),
];
