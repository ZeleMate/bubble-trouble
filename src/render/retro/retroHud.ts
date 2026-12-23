import { PEARL_LETTERS, type RunState } from "../../sim/index.js";
import type { ResolvedRendererOptions } from "../renderer.js";
import {
  getHudKrakenHpOrb,
  getHudKrakenIcon,
  getHudPipIcon,
} from "./hud/hudIcons.js";
import {
  HUD_GLYPH_SHAPES,
  HUD_RAINBOW_COLORS,
  asHudDigit,
  getHudGlyphBuffer,
} from "./hud/markerGlyphs.js";
import { HUD_DIVIDER_Y } from "./layoutPlanner.js";
import type { PixelBuffer } from "./spriteManifest.js";

/** Per-letter rainbow colors when each P-E-A-R-L slot lights up. */
export const HUD_PEARL_COLLECTED_COLORS = Object.freeze([
  "#FF7A1A",
  "#FFD426",
  "#FF3EA5",
  "#2CEEFF",
  "#5EFF4A",
] as const);

/** Crisp off-white tint for uncollected P-E-A-R-L letters. */
export const HUD_PEARL_UNCOLLECTED_COLOR = "#DCE6F5";

/** Low-time urgent colors (< 15s remaining). */
export const HUD_LOW_TIME_PRIMARY = "#FF3B30";
export const HUD_LOW_TIME_ALT = "#FFD426";
const HUD_LOW_TIME_SECONDS = 15;

/**
 * Dark translucent scrim over the repeating seabed in y = 440..480. At this strength every
 * HUD colour keeps a contrast of 4.5:1 or more on all six seabeds.
 */
export const HUD_SCRIM_COLOR = "rgba(4, 8, 20, 0.86)";

/** Glowing emerald-cyan 1-2 px horizontal rule + subtle halo at y = 440. */
export const HUD_DIVIDER_UPPER_GLOW = "rgba(56, 242, 214, 0.28)";
export const HUD_DIVIDER_CORE_TOP = "#4BFF9E";
export const HUD_DIVIDER_CORE_BOTTOM = "#2CE8D8";
export const HUD_DIVIDER_LOWER_GLOW = "rgba(44, 232, 216, 0.24)";

/** Planned drawable item inside the 640×40 px Retro canvas HUD strip. */
export interface PlannedHudSpriteDraw {
  readonly buffer: PixelBuffer;
  readonly x: number;
  readonly y: number;
  readonly zone: "lives" | "score" | "pearl" | "time" | "multiplier" | "boss";
  /** Set when the Renderer may draw a baked sprite here instead of the buffer. */
  readonly icon?: "pip" | "kraken";
}

/** Complete planned Retro HUD draw list for one frame. */
export interface PlannedRetroHud {
  readonly draws: readonly PlannedHudSpriteDraw[];
}

const MULTIPLIER_COLORS = ["#5EFF4A", "#FFD426", "#FF3EA5", "#FF7A1A"] as const;

const TALL_Y = HUD_DIVIDER_Y + 4;
const COMPACT_Y = HUD_DIVIDER_Y + 12;

/**
 * Plan the left-to-right 640×40 px Retro HUD draw list with zero horizontal overlaps.
 */
export function planRetroHud(
  state: Readonly<RunState>,
  { reducedMotion }: Pick<ResolvedRendererOptions, "reducedMotion">,
): PlannedRetroHud {
  return {
    draws: [
      ...planLives(state, reducedMotion),
      ...planScore(state, reducedMotion),
      ...planPearlTracker(state, reducedMotion),
      ...planTime(state, reducedMotion),
      ...planMultiplier(state),
      ...planBossHealth(state),
    ],
  };
}

function hasLivingBoss({ arena }: Readonly<RunState>): boolean {
  return arena.boss !== undefined && arena.boss.hp > 0;
}

/** A number in tall digits that lean left and right in turn, as if drawn by hand. */
function planTallNumber(
  digits: string,
  row: {
    readonly zone: PlannedHudSpriteDraw["zone"];
    readonly x: number;
    readonly stepX: number;
    readonly firstTilt: -1 | 1;
    readonly colors: readonly string[];
    readonly glow?: boolean;
    /** Lower every second digit by a pixel. */
    readonly bouncy?: boolean;
  },
): readonly PlannedHudSpriteDraw[] {
  return Array.from(digits, (char, i) => {
    const isEven = i % 2 === 0;
    return {
      buffer: getHudGlyphBuffer(
        asHudDigit(char),
        "tall",
        isEven ? row.firstTilt : row.firstTilt === 1 ? -1 : 1,
        row.colors[i % row.colors.length] ?? HUD_RAINBOW_COLORS[0],
        row.glow,
      ),
      x: row.x + i * row.stepX,
      y: TALL_Y + (row.bouncy === true && !isEven ? 1 : 0),
      zone: row.zone,
    };
  });
}

function planLives(
  state: Readonly<RunState>,
  reducedMotion: boolean,
): readonly PlannedHudSpriteDraw[] {
  const lives = Math.max(0, Math.floor(state.lives));
  return [
    {
      buffer: getHudPipIcon(),
      x: 12,
      y: HUD_DIVIDER_Y + 6,
      zone: "lives",
      icon: "pip",
    },
    {
      buffer: getHudGlyphBuffer("x", "compact", 0, "#F4FAFF"),
      x: 40,
      y: COMPACT_Y,
      zone: "lives",
    },
    ...planTallNumber(String(lives), {
      zone: "lives",
      x: 52,
      stepX: 15,
      firstTilt: -1,
      colors: lives === 0 ? [HUD_LOW_TIME_PRIMARY] : ["#FFD426", "#5EFF4A"],
      bouncy: !reducedMotion,
    }),
  ];
}

function planScore(
  state: Readonly<RunState>,
  reducedMotion: boolean,
): readonly PlannedHudSpriteDraw[] {
  const score = String(Math.max(0, Math.floor(state.score))).padStart(6, "0");
  return planTallNumber(score, {
    zone: "score",
    x: 96,
    stepX: score.length > 6 ? 15 : 16,
    firstTilt: -1,
    colors: HUD_RAINBOW_COLORS,
    bouncy: !reducedMotion,
  });
}

/** The five letters stand around the middle of the strip. A collected one glows and rises. */
function planPearlTracker(
  state: Readonly<RunState>,
  reducedMotion: boolean,
): readonly PlannedHudSpriteDraw[] {
  return PEARL_LETTERS.map((letter, i) => {
    const collected = state.pearlProgress.includes(letter);
    const color = collected
      ? (HUD_PEARL_COLLECTED_COLORS[i] ?? "#FFD426")
      : HUD_PEARL_UNCOLLECTED_COLOR;
    return {
      buffer: getHudGlyphBuffer(
        letter,
        "tall",
        i % 2 === 0 ? -1 : 1,
        color,
        collected,
      ),
      x: 265 + i * 22,
      y: TALL_Y - (collected && !reducedMotion ? 1 : 0),
      zone: "pearl",
    };
  });
}

function planTime(
  state: Readonly<RunState>,
  reducedMotion: boolean,
): readonly PlannedHudSpriteDraw[] {
  // Without a time bonus there is nothing to be quick for.
  if (state.arena.parTimeBonus <= 0) {
    return [];
  }
  const ticks = state.arena.levelTicksRemaining;
  const seconds = Math.max(
    0,
    Math.ceil(ticks / Math.max(1, state.rules.tickRateHz)),
  );
  const isLow = ticks > 0 && seconds < HUD_LOW_TIME_SECONDS;
  const isAltPulse = !reducedMotion && Math.floor(state.tick / 12) % 2 === 1;
  const [first, ...others] = HUD_RAINBOW_COLORS;
  const text = String(seconds);
  const stepX = 16;
  const rightEdge = hasLivingBoss(state) ? 460 : 574;
  return planTallNumber(text, {
    zone: "time",
    x: rightEdge - (text.length - 1) * stepX - HUD_GLYPH_SHAPES.tall.width,
    stepX,
    firstTilt: 1,
    colors: isLow
      ? [isAltPulse ? HUD_LOW_TIME_ALT : HUD_LOW_TIME_PRIMARY]
      : [...others, first],
    glow: isLow,
    bouncy: !reducedMotion,
  });
}

function planMultiplier(
  state: Readonly<RunState>,
): readonly PlannedHudSpriteDraw[] {
  if (state.bonusMultiplier <= 1) {
    return [];
  }
  const multiplier = Math.floor(state.bonusMultiplier);
  const x = hasLivingBoss(state) ? 472 : 584;
  const color =
    MULTIPLIER_COLORS[Math.max(0, multiplier - 2) % MULTIPLIER_COLORS.length] ??
    MULTIPLIER_COLORS[0];
  return [
    {
      buffer: getHudGlyphBuffer("x", "compact", 0, "#2CEEFF", true),
      x,
      y: COMPACT_Y,
      zone: "multiplier",
    },
    ...planTallNumber(String(multiplier), {
      zone: "multiplier",
      x: x + 12,
      stepX: 15,
      firstTilt: 1,
      colors: [color],
      glow: true,
    }),
  ];
}

function planBossHealth({
  arena: { boss },
}: Readonly<RunState>): readonly PlannedHudSpriteDraw[] {
  if (boss === undefined || boss.hp <= 0) {
    return [];
  }
  const shielded = boss.shieldTicks > 0;
  const maxHp = Math.max(1, boss.maxHp);
  const stepX =
    maxHp <= 4 ? 18 : Math.max(8, Math.floor((72 - 14) / (maxHp - 1)));
  return [
    {
      buffer: getHudKrakenIcon(shielded),
      x: 524,
      y: HUD_DIVIDER_Y + 7,
      zone: "boss",
      icon: "kraken",
    },
    ...Array.from({ length: maxHp }, (_, i): PlannedHudSpriteDraw => {
      const variant = shielded ? "shielded" : "active";
      return {
        buffer: getHudKrakenHpOrb(i < boss.hp ? variant : "empty"),
        x: 556 + i * stepX,
        y: HUD_DIVIDER_Y + 13,
        zone: "boss",
      };
    }),
  ];
}
