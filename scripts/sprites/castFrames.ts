import {
  TRAPPED_CAST_SCALE,
  type CastPose,
} from "../../src/render/cast/index.js";

export const BAKED_CREATURES = [
  "pip",
  "drift_urchin",
  "pinch_crab",
  "ink_squid",
  "volt_jelly",
  "ink_trap",
  "jewel",
  "dynamite_std",
  "dynamite_super",
  "drifter_p",
  "drifter_e",
  "drifter_a",
  "drifter_r",
  "drifter_l",
  "drifter_freeze",
  "drifter_invis",
  "kraken",
  "kraken_shield",
  "kraken_tentacle",
  "current",
  "ammo_spawner",
] as const;
export type BakedCreature = (typeof BAKED_CREATURES)[number];

/** Small things share a sheet; every creature has its own. */
export const SHEET_NAMES = [
  "pip",
  "drift_urchin",
  "pinch_crab",
  "ink_squid",
  "volt_jelly",
  "ink_trap",
  "items",
  "drifters",
  "seabed_props",
  "kraken",
  "kraken_tentacle",
] as const;
export type SheetName = (typeof SHEET_NAMES)[number];

/** What the creature is drawn inside: nothing, a trapping Bubble, a hatching egg or a clear pearl. */
export type BakedShell = "none" | "trapped" | "hatching" | "pearl";

/** One sprite: an ordered list of poses for one creature. */
export interface CastSprite {
  readonly id: string;
  readonly creature: BakedCreature;
  readonly sheet: SheetName;
  /** Camera height in radians above the floor: PI / 2 looks straight down. */
  readonly elevation: number;
  /** Width and height in tiles. Sprites on one sheet share a size. */
  readonly tiles: number;
  /** Whether the frames repeat, or play once and stop. */
  readonly loops: boolean;
  readonly shell: BakedShell;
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

/** Raised three-quarter view, so faces stay readable in most headings. */
const CAST_ELEVATION = 0.5;

function sheetNamed(creature: BakedCreature): SheetName {
  const name = SHEET_NAMES.find((sheet) => sheet === creature);
  if (name === undefined) {
    throw new Error(`${creature} needs a shared sheet.`);
  }
  return name;
}

function sprite(
  id: string,
  creature: BakedCreature,
  poses: readonly Partial<CastPose>[],
  options: {
    readonly loops?: boolean;
    readonly shell?: BakedShell;
    readonly sheet?: SheetName;
    readonly elevation?: number;
    readonly tiles?: number;
  } = {},
): CastSprite {
  return {
    id,
    creature,
    poses,
    loops: options.loops ?? true,
    shell: options.shell ?? "none",
    sheet: options.sheet ?? sheetNamed(creature),
    elevation: options.elevation ?? CAST_ELEVATION,
    tiles: options.tiles ?? 1,
  };
}

/** Leaves a white ring of Bubble around the stick. */
const DYNAMITE_SCALE = 0.84;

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
            scale: 0.9,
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
    // From the side, the tail needs room to swing.
    scale: view === "h" ? 0.95 : view === "turn_up_h" ? 0.92 : 1,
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

/** Frames of the wind-up before an Enemy acts; the strike and recovery follow. */
const WINDUP: readonly number[] = [0.25, 0.55, 0.8, 0.95, 1, 0.9];

/** A glance to each side, as in the Urchin's crawl. */
const DART = URCHIN_GAZE.map((gaze) => gaze * 1.3);
/** Claws snap twice, quickly, in the second half of the walk. */
const CRAB_SNAP = [
  0.3, 0.3, 0.4, 0.5, 0.35, 0.3, 0.3, 0.6, 1, 0.1, 0.9, 0, 0.25, 0.3, 0.35, 0.3,
] as const;

const crabScuttle = (view: View): readonly Partial<CastPose>[] =>
  cycle(DART.length, view, (t, i) => ({
    // Two full steps of all six legs.
    phase: t * 2,
    lidTilt: -0.38,
    mouth: CRAB_SNAP[i] ?? 0.3,
    raise: 0.12 + 0.18 * Math.max(0, Math.sin(t * TAU)),
    ...faceFor(view, i === 14 ? 0.1 : (URCHIN_LID[i] ?? 0.68), DART[i]),
    scale: 0.94,
  }));

/** Rear up with both claws wide, then lunge and snap them shut. */
const crabTelegraph = (view: View): readonly Partial<CastPose>[] => [
  ...WINDUP.map((power, i) => ({
    heading: BAKED_HEADINGS[view],
    phase: i / 6,
    amplitude: 0.5,
    lid: 0.75 + power * 0.2,
    lidTilt: -0.3 - power * 0.25,
    raise: power,
    mouth: 0.3 + power * 0.7 - (i % 2) * 0.12,
    squash: -0.08 * power,
    lunge: -0.12 * power,
    roll: i % 2 === 0 ? 0.04 * power : -0.04 * power,
    scale: 0.82,
  })),
  ...[
    { raise: 0.25, mouth: 0.9, lunge: 0.09, squash: 0.12, lid: 0.95 },
    { raise: 0.05, mouth: 0, lunge: 0.1, squash: 0.1, lid: 0.5 },
    { raise: 0.1, mouth: 0.15, lunge: 0.05, squash: -0.03, lid: 0.62 },
  ].map((strike) => ({
    heading: BAKED_HEADINGS[view],
    lidTilt: -0.5,
    amplitude: 0.5,
    scale: 0.84,
    ...strike,
  })),
];

const squidSwim = (view: View): readonly Partial<CastPose>[] =>
  cycle(DART.length, view, (t, i) => ({
    phase: t * 2,
    // Heavy lids and slow looks: the Squid is in no hurry.
    ...faceFor(view, i >= 12 && i <= 13 ? 0.05 : 0.6, DART[i]),
    lidTilt: -0.16,
    scale: 0.92,
  }));

/** Gather the front tentacles, then whip them forward. */
const squidPush = (view: View): readonly Partial<CastPose>[] => [
  ...WINDUP.map((power, i) => ({
    heading: BAKED_HEADINGS[view],
    phase: i / 6,
    amplitude: 0.7,
    lid: 0.55 + power * 0.3,
    lidTilt: -0.2 - power * 0.3,
    raise: power,
    puff: power * 0.6,
    squash: -0.1 * power,
    lunge: -0.12 * power,
    scale: 0.84,
  })),
  ...[
    { raise: 0.8, lunge: 0.16, squash: 0.14, lid: 0.95 },
    { raise: 0.4, lunge: 0.14, squash: 0.08, lid: 0.8 },
    { raise: 0.1, lunge: 0.04, squash: -0.03, lid: 0.6 },
  ].map((strike, i) => ({
    heading: BAKED_HEADINGS[view],
    phase: i / 6,
    lidTilt: -0.4,
    amplitude: 0.7,
    scale: 0.84,
    ...strike,
  })),
];

/** Swell with charging ink that pulses from cyan to gold, then spit and deflate. */
const squidSpit = (view: View): readonly Partial<CastPose>[] => [
  ...WINDUP.map((power, i) => ({
    heading: BAKED_HEADINGS[view],
    phase: i / 4,
    amplitude: 0.5,
    lid: 0.5 + power * 0.5,
    lidTilt: -0.45,
    puff: power,
    glow: power * (i % 2 === 0 ? 1 : 0.72),
    squash: -0.08 * power,
    lunge: -0.1 * power,
    scale: 0.86,
  })),
  ...[
    { puff: 0.1, glow: 0.75, lunge: 0.12, squash: 0.14, lid: 0.25 },
    { puff: 0, glow: 0.25, lunge: 0.08, squash: 0.08, lid: 0.35 },
    { puff: 0, glow: 0, lunge: 0.02, squash: -0.03, lid: 0.5 },
  ].map((strike, i) => ({
    heading: BAKED_HEADINGS[view],
    phase: i / 6,
    lidTilt: -0.35,
    amplitude: 0.6,
    scale: 0.88,
    ...strike,
  })),
];

const jellyDrift = (view: View): readonly Partial<CastPose>[] =>
  cycle(DART.length, view, (t, i) => ({
    phase: t * 2,
    // Wide, restless eyes; a small flicker runs through the bell now and then.
    ...faceFor(view, i === 6 ? 0.05 : 0.8, DART[i]),
    lidTilt: 0.12,
    glow: i === 10 || i === 12 ? 0.35 : 0,
    scale: 0.9,
  }));

/** Charge up with flashing sparks, then discharge. */
const jellyTelegraph = (view: View): readonly Partial<CastPose>[] => [
  ...WINDUP.map((power, i) => ({
    heading: BAKED_HEADINGS[view],
    phase: i / 6,
    amplitude: 0.8,
    lid: 0.85 + power * 0.25,
    lidTilt: -0.35 * power,
    gazeY: 0.1,
    glow: power * (i % 2 === 0 ? 1 : 0.6),
    raise: power * 0.5,
    squash: -0.08 * power,
    scale: 0.8,
  })),
  ...[
    { glow: 1, raise: 0.8, lunge: 0.14, squash: 0.1, lid: 1 },
    { glow: 0.5, raise: 0.3, lunge: 0.1, squash: 0.06, lid: 0.8 },
    { glow: 0.15, raise: 0, lunge: 0.03, squash: -0.03, lid: 0.7 },
  ].map((strike, i) => ({
    heading: BAKED_HEADINGS[view],
    phase: i / 6,
    lidTilt: -0.35,
    amplitude: 0.7,
    scale: 0.8,
    ...strike,
  })),
];

/** Struggling inside a Bubble: looking for a way out, and thumping against the wall. */
const trapped = (extra: Partial<CastPose> = {}): readonly Partial<CastPose>[] =>
  cycle(12, "down", (t, i) => ({
    heading: BAKED_HEADINGS.down + 0.45 * Math.sin(t * TAU),
    phase: t * 2,
    lid: i % 6 === 5 ? 0.15 : 1,
    lidTilt: 0.42,
    gazeX: 0.45 * Math.sin(t * TAU * 2),
    mouth: i % 3 === 0 ? 1 : 0.3,
    raise: 0.45 + 0.4 * Math.sin(t * TAU * 2),
    roll: 0.28 * Math.cos(t * TAU),
    ...extra,
    scale: TRAPPED_CAST_SCALE * (extra.scale ?? 1),
  }));

/**
 * Asleep and breathing for the first third, which repeats while the egg waits,
 * then twitching, then wide awake just before the egg bursts.
 */
const HATCH_LID = [0, 0, 0, 0, 0.2, 0, 0.35, 0.1, 0.5, 0.6, 0.9, 1] as const;
const SLEEP_FRAMES = HATCH_LID.length / 3;
/** How ready an egg is in one of its frames, from 0 to 1. */
export const hatchProgress = (frame: number): number =>
  Math.max(0, (frame + 1 - SLEEP_FRAMES) / (HATCH_LID.length - SLEEP_FRAMES));
const hatching = (
  extra: Partial<CastPose> = {},
): readonly Partial<CastPose>[] =>
  HATCH_LID.map((lid, i) => {
    const age = hatchProgress(i);
    return {
      heading: BAKED_HEADINGS.down + 0.3 * Math.sin(i * 1.4) * age,
      phase: i / 4,
      amplitude: 0.25 + age * 0.75,
      lid,
      lidTilt: -0.3 * age,
      mouth: age,
      raise: age > 0.7 ? 0.6 : 0,
      roll: 0.16 * Math.sin(i * 2.2) * age,
      ...extra,
      scale: (0.42 + 0.3 * age) * (extra.scale ?? 1),
    };
  });

/** One sprite per drawn view: facing the viewer, sideways, away, and the two turns. */
const allViews = (
  id: string,
  creature: BakedCreature,
  plan: (view: View) => readonly Partial<CastPose>[],
  down = `${id}_move`,
): readonly CastSprite[] => [
  sprite(down, creature, plan("down")),
  sprite(`${id}_move_h`, creature, plan("h")),
  sprite(`${id}_move_up`, creature, plan("up")),
  sprite(`${id}_turn_up_h`, creature, plan("turn_up_h")),
  sprite(`${id}_turn_down_h`, creature, plan("turn_down_h")),
];

const threat = (
  id: string,
  creature: BakedCreature,
  plan: (view: View) => readonly Partial<CastPose>[],
): readonly CastSprite[] => [
  sprite(id, creature, plan("down"), { loops: false }),
  sprite(`${id}_h`, creature, plan("h"), { loops: false }),
  sprite(`${id}_up`, creature, plan("up"), { loops: false }),
];

const DRIFTER_FLOAT = cycle(12, "h", () => ({ heading: 0, scale: 1.04 }));

interface KrakenMood {
  /** How far the ember fissures have opened. */
  readonly glow: number;
  readonly amplitude: number;
  readonly lid: number;
  readonly lidTilt: number;
  readonly mouth: number;
  readonly raise: number;
}

/** It wakes, gets angry, then boils over. */
const KRAKEN_PHASES: readonly KrakenMood[] = [
  {
    glow: 0.22,
    amplitude: 0.8,
    lid: 0.56,
    lidTilt: -0.12,
    mouth: 0.2,
    raise: 0,
  },
  {
    glow: 0.62,
    amplitude: 1,
    lid: 0.7,
    lidTilt: -0.25,
    mouth: 0.5,
    raise: 0.1,
  },
  { glow: 1, amplitude: 1.15, lid: 0.86, lidTilt: -0.36, mouth: 1, raise: 0.3 },
];

/** Breathe and writhe, look from side to side and blink once. */
function krakenLoop(mood: KrakenMood): readonly Partial<CastPose>[] {
  return cycle(16, "down", (t) => {
    const swing = Math.sin(t * Math.PI * 2);
    const blink = Math.round(t * 16) === 12;
    return {
      ...mood,
      lid: blink ? 0.08 : mood.lid,
      gazeX: swing * 0.35,
      mouth: mood.mouth * (0.7 + 0.3 * swing),
    };
  });
}

/** Burst out of the seabed, tower for a moment, then whip down. */
const TENTACLE_SLAM: readonly Partial<CastPose>[] = [
  { raise: 0.45, mouth: 0, puff: 0.2 },
  { raise: 0.95, mouth: 0, puff: 0.45 },
  { raise: 1, mouth: 0.15, puff: 0.65 },
  { raise: 0.9, mouth: 0.6, puff: 0.8 },
  { raise: 0.8, mouth: 1, puff: 0.95 },
  { raise: 0.66, mouth: 1, puff: 1 },
].map((pose, i) => ({ heading: 0, phase: i * 0.08, glow: 1, ...pose }));

const INK_TRAP_WOBBLE = cycle(8, "h", () => ({ heading: 0 }));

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
  sprite("urchin_trapped", "drift_urchin", URCHIN_TRAPPED, {
    shell: "trapped",
  }),
  sprite("urchin_incubating", "drift_urchin", hatching(), {
    loops: false,
    shell: "hatching",
  }),
  ...allViews("crab", "pinch_crab", crabScuttle, "crab_move_v"),
  ...threat("crab_telegraph", "pinch_crab", crabTelegraph),
  sprite("crab_trapped", "pinch_crab", trapped({ scale: 0.95 }), {
    shell: "trapped",
  }),
  sprite("crab_incubating", "pinch_crab", hatching({ scale: 0.95 }), {
    loops: false,
    shell: "hatching",
  }),
  ...allViews("squid", "ink_squid", squidSwim),
  ...threat("squid_push_telegraph", "ink_squid", squidPush),
  ...threat("squid_spit_telegraph", "ink_squid", squidSpit),
  sprite("squid_trapped", "ink_squid", trapped({ raise: 0.2, scale: 0.95 }), {
    shell: "trapped",
  }),
  sprite("squid_incubating", "ink_squid", hatching({ scale: 0.95 }), {
    loops: false,
    shell: "hatching",
  }),
  ...allViews("jelly", "volt_jelly", jellyDrift),
  ...threat("jelly_telegraph", "volt_jelly", jellyTelegraph),
  sprite("jelly_trapped", "volt_jelly", trapped({ raise: 0.2, scale: 0.95 }), {
    shell: "trapped",
  }),
  sprite(
    "jelly_incubating",
    "volt_jelly",
    hatching({ raise: 0, scale: 0.95 }),
    {
      loops: false,
      shell: "hatching",
    },
  ),
  sprite("ink_trap", "ink_trap", INK_TRAP_WOBBLE),
  sprite(
    "jewel",
    "jewel",
    cycle(12, "h", () => ({ heading: 0, scale: 0.98 })),
    { shell: "pearl", sheet: "items" },
  ),
  ...(["std", "super"] as const).flatMap((kind) => [
    // Dynamite is a wall of the maze like any other, so it sits in a Bubble.
    sprite(
      `dynamite_${kind}_idle`,
      `dynamite_${kind}`,
      [{ heading: 0, scale: DYNAMITE_SCALE }],
      { loops: false, shell: "pearl", sheet: "items" },
    ),
    sprite(
      `dynamite_${kind}_fuse`,
      `dynamite_${kind}`,
      cycle(8, "h", () => ({ heading: 0, glow: 1, scale: DYNAMITE_SCALE })),
      { shell: "pearl", sheet: "items" },
    ),
  ]),
  ...(["p", "e", "a", "r", "l"] as const).map((letter) =>
    sprite(`drifter_pearl_${letter}`, `drifter_${letter}`, DRIFTER_FLOAT, {
      sheet: "drifters",
    }),
  ),
  ...(["freeze", "invis"] as const).map((kind) =>
    sprite(`drifter_${kind}`, `drifter_${kind}`, DRIFTER_FLOAT, {
      sheet: "drifters",
    }),
  ),
  ...(
    [
      ["current_n", Math.PI / 2],
      ["current_e", 0],
      ["current_s", -Math.PI / 2],
      ["current_w", Math.PI],
    ] as const
  ).map(([id, heading]) =>
    // Seen from straight above, so every direction looks the same.
    sprite(
      id,
      "current",
      cycle(12, "h", (t) => ({ heading, phase: t / 3 })),
      {
        sheet: "seabed_props",
        elevation: Math.PI / 2,
      },
    ),
  ),
  sprite(
    "ammo_spawner",
    "ammo_spawner",
    cycle(12, "h", () => ({ heading: 0, scale: 0.98 })),
    { sheet: "seabed_props", elevation: 1 },
  ),
  ...KRAKEN_PHASES.map((mood, i) =>
    sprite(`kraken_phase${String(i + 1)}`, "kraken", krakenLoop(mood), {
      tiles: 3,
    }),
  ),
  sprite(
    "kraken_shield",
    "kraken_shield",
    cycle(8, "h", () => ({ heading: 0 })),
    { sheet: "kraken", tiles: 3 },
  ),
  sprite(
    "kraken_tentacle_telegraph",
    "kraken_tentacle",
    cycle(8, "h", () => ({ heading: 0, raise: 0.12, mouth: 0, glow: 1 })),
    { elevation: 0.62 },
  ),
  sprite("kraken_tentacle_slam", "kraken_tentacle", TENTACLE_SLAM, {
    elevation: 0.62,
    loops: false,
  }),
];
