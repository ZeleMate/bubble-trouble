import type { LevelTheme } from "../../sim/index.js";
import { isWithinThirdPersonReach } from "./cameraPlanner.js";
import { hashUnit, noise3 } from "./meshSketch.js";
import { getModernThemePalette } from "./palette3d.js";
import { REEF_PROP_KINDS, type ReefPropKind } from "./reefGeometry.js";
import {
  distanceFromTerrace,
  seabedHeight,
  TERRACE_HALF_X,
  TERRACE_HALF_Z,
  TERRACE_STEP_Y,
} from "./seabedTerrain.js";

export interface PlannedReefProp {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  /** Height at `scale` 1, as a share of the sculpted height. */
  readonly stretch: number;
  readonly tint: string;
}

export type ReefProps = Readonly<
  Record<ReefPropKind, readonly PlannedReefProp[]>
>;

/** Height of every sculpted prop at scale 1, rounded up. */
export const REEF_PROP_HEIGHTS: Readonly<Record<ReefPropKind, number>> =
  Object.freeze({
    boulder: 0.95,
    crag: 1.65,
    cobble: 0.7,
    staghorn: 1.35,
    table: 1.2,
    brain: 0.75,
    tubes: 1.4,
    fan: 1.35,
    anemone: 0.95,
    lettuce: 0.8,
    barrel: 1.1,
    clam: 0.95,
    starfish: 0.26,
    seagrass: 0.75,
    kelp: 1.05,
  });

/** Room between the third-person camera and anything tall enough to hide Pip. */
const LENS_CLEARANCE = 1.2;
/** Scenery the camera can pass over stays below this height. */
const LOW_SCENERY_TOP = 0.2;

type CoralKind = Exclude<
  ReefPropKind,
  "boulder" | "crag" | "cobble" | "starfish" | "seagrass" | "kelp" | "clam"
>;

/** Places on the lower step where something may have settled. */
const STEP_GROWTH = 58;
const STEP_KINDS: readonly CoralKind[] = [
  "anemone",
  "lettuce",
  "staghorn",
  "brain",
  "tubes",
  "table",
];

interface ReefRecipe {
  readonly seed: number;
  /** Coral kinds, repeated to make them more common. */
  readonly corals: readonly CoralKind[];
  /** Corals around each rock. */
  readonly coralsPerRock: number;
  /** Tufts of grass to try to plant. */
  readonly grass: number;
  readonly kelp: number;
  readonly kelpHeight: number;
  readonly clams: number;
}

const RECIPES: Readonly<Record<LevelTheme, ReefRecipe>> = {
  act1_shallows: {
    seed: 11,
    corals: [
      "staghorn",
      "staghorn",
      "table",
      "brain",
      "tubes",
      "fan",
      "anemone",
      "lettuce",
      "barrel",
    ],
    coralsPerRock: 5,
    grass: 420,
    kelp: 10,
    kelpHeight: 5,
    clams: 7,
  },
  act2_coral: {
    seed: 29,
    corals: [
      "staghorn",
      "staghorn",
      "table",
      "table",
      "fan",
      "fan",
      "tubes",
      "brain",
      "anemone",
      "lettuce",
    ],
    coralsPerRock: 6,
    grass: 160,
    kelp: 0,
    kelpHeight: 5,
    clams: 6,
  },
  act3_kelp: {
    seed: 47,
    corals: ["lettuce", "barrel", "anemone", "tubes", "brain", "fan"],
    coralsPerRock: 3,
    grass: 640,
    kelp: 64,
    kelpHeight: 9,
    clams: 3,
  },
  act4_abyss: {
    seed: 71,
    corals: ["tubes", "tubes", "anemone", "anemone", "fan", "table", "barrel"],
    coralsPerRock: 4,
    grass: 180,
    kelp: 8,
    kelpHeight: 6,
    clams: 4,
  },
  showcase_biolum: {
    seed: 97,
    corals: ["anemone", "anemone", "tubes", "fan", "lettuce", "table", "brain"],
    coralsPerRock: 5,
    grass: 420,
    kelp: 18,
    kelpHeight: 6,
    clams: 7,
  },
  showcase_volcanic: {
    seed: 131,
    corals: ["tubes", "tubes", "anemone", "barrel", "fan"],
    coralsPerRock: 3,
    grass: 0,
    kelp: 0,
    kelpHeight: 5,
    clams: 0,
  },
};

/** The corner of the seabed behind the Reef Radar in the raised view. */
function isBehindRadar(x: number, z: number): boolean {
  return x > 5 && z > 4;
}

const cache = new Map<LevelTheme, ReefProps>();

/**
 * Plan the living reef around the Arena: rocks with corals on and around them, meadows,
 * kelp, and small things on the sand. Everything stands on `seabedHeight`, and nothing
 * comes between a camera and Pip.
 */
export function planReef(theme: LevelTheme): ReefProps {
  const cached = cache.get(theme);
  if (cached !== undefined) {
    return cached;
  }
  const recipe = RECIPES[theme];
  const { seed } = recipe;
  const palette = getModernThemePalette(theme);
  const props = Object.fromEntries(
    REEF_PROP_KINDS.map((kind) => [kind, [] as PlannedReefProp[]]),
  ) as Record<ReefPropKind, PlannedReefProp[]>;
  const random = (a: number, b: number): number => hashUnit(a, b, seed);
  const tint = (n: number): string =>
    palette.reefTints[Math.floor(n * palette.reefTints.length)] ??
    palette.coralPrimary;

  /** Plant a prop, or skip it where it would stand on the terrace. */
  const add = (
    kind: ReefPropKind,
    x: number,
    z: number,
    scale: number,
    options: {
      readonly yaw: number;
      readonly tint: string;
      readonly stretch?: number;
      readonly sink?: number;
      readonly seat?: number;
    },
  ): PlannedReefProp | null => {
    const footprint = kind === "seagrass" || kind === "kelp" ? 0.25 : 0.62;
    if (
      options.seat === undefined &&
      Math.abs(x) < TERRACE_HALF_X + footprint * scale &&
      Math.abs(z) < TERRACE_HALF_Z + footprint * scale
    ) {
      return null;
    }
    const y = (options.seat ?? seabedHeight(x, z)) - (options.sink ?? 0);
    let stretch = options.stretch ?? 1;
    let size = scale;
    if (isWithinThirdPersonReach(x, z, LENS_CLEARANCE)) {
      if (kind === "kelp") {
        return null;
      }
      const room =
        (LOW_SCENERY_TOP - y) / (REEF_PROP_HEIGHTS[kind] * size * stretch);
      if (room < 1) {
        // Squash rocks, but shrink corals, so they keep their shape.
        if (kind === "boulder" || kind === "crag") {
          stretch *= room;
        } else {
          size *= room;
        }
        if (size < scale * 0.4) {
          return null;
        }
      }
    }
    const prop = {
      x,
      y,
      z,
      yaw: options.yaw,
      scale: size,
      stretch,
      tint: options.tint,
    };
    props[kind].push(prop);
    return prop;
  };

  // 1. Rocks in three belts, each a small garden.
  const belts = [
    { count: 26, near: 0.7, far: 2.4, small: 0.6, large: 1.15 },
    { count: 26, near: 3.4, far: 8, small: 1.1, large: 2.2 },
    { count: 26, near: 10.5, far: 24, small: 1.8, large: 4.6 },
  ];
  let id = 0;
  for (const [beltIndex, belt] of belts.entries()) {
    for (let i = 0; i < belt.count; i += 1) {
      id += 1;
      const turn = ((i + random(id, 1) * 0.75) / belt.count) * Math.PI * 2;
      const away = belt.near + (belt.far - belt.near) * random(id, 2);
      // Walk outwards from the edge of the terrace.
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const edge = Math.min(
        TERRACE_HALF_X / Math.max(1e-6, Math.abs(c)),
        TERRACE_HALF_Z / Math.max(1e-6, Math.abs(s)),
      );
      const x = c * (edge + away);
      const z = s * (edge + away);
      const size =
        belt.small + (belt.large - belt.small) * random(id, 3) ** 1.4;
      const isTall = beltIndex > 0 && random(id, 4) > 0.55;
      const rock = add(isTall ? "crag" : "boulder", x, z, size, {
        yaw: random(id, 5) * Math.PI * 2,
        tint: palette.reefRock,
        sink: size * 0.16,
        stretch: 0.8 + random(id, 6) * 0.45,
      });
      if (rock === null) continue;
      const top =
        rock.y +
        rock.scale *
          rock.stretch *
          REEF_PROP_HEIGHTS[isTall ? "crag" : "boulder"] *
          0.8;
      const hidden = isBehindRadar(x, z);
      // A second, smaller rock leans against the first.
      const besideTurn = turn + 1.4 + random(id, 7);
      add(
        "boulder",
        x + Math.cos(besideTurn) * size * 1.05,
        z + Math.sin(besideTurn) * size * 1.05,
        size * (0.42 + random(id, 8) * 0.2),
        {
          yaw: random(id, 9) * Math.PI * 2,
          tint: palette.reefRock,
          sink: size * 0.08,
        },
      );
      if (hidden) continue;
      const family = tint(random(id, 10));
      for (let k = 0; k < recipe.coralsPerRock; k += 1) {
        const kind =
          recipe.corals[Math.floor(random(id, 20 + k) * recipe.corals.length)];
        if (kind === undefined) continue;
        const crown = k === 0;
        const around = (k / recipe.coralsPerRock) * 6.3 + random(id, 30 + k);
        const out = crown ? 0 : size * (0.95 + random(id, 40 + k) * 0.55);
        const cx = x + Math.cos(around) * out;
        const cz = z + Math.sin(around) * out;
        if (isBehindRadar(cx, cz)) continue;
        const big = beltIndex === 2 ? 1.5 : beltIndex === 1 ? 1.12 : 0.86;
        add(kind, cx, cz, big * (0.62 + random(id, 50 + k) * 0.6), {
          yaw:
            kind === "fan"
              ? (random(id, 60 + k) - 0.5) * 1.1
              : random(id, 60 + k) * Math.PI * 2,
          tint: random(id, 70 + k) < 0.45 ? family : tint(random(id, 80 + k)),
          ...(crown ? { seat: top, sink: 0.12 * size } : { sink: 0.03 }),
        });
      }
    }
  }

  // 2. Small growth that has crept onto the lower step of the terrace.
  for (let i = 0; i < STEP_GROWTH; i += 1) {
    const along = ((i + random(i, 91) * 0.8) / STEP_GROWTH) * 4;
    const side = Math.floor(along) % 4;
    const t = (along % 1) * 2 - 1;
    const x =
      side % 2 === 0
        ? t * TERRACE_HALF_X
        : (side === 1 ? 1 : -1) * (TERRACE_HALF_X - 0.16);
    const z =
      side % 2 === 1
        ? t * TERRACE_HALF_Z
        : (side === 0 ? -1 : 1) * (TERRACE_HALF_Z - 0.16);
    if (isBehindRadar(x, z)) continue;
    const kind =
      STEP_KINDS[Math.floor(random(i, 92) * STEP_KINDS.length)] ?? "anemone";
    if (!recipe.corals.includes(kind)) continue;
    add(kind, x, z, 0.3 + random(i, 93) * 0.42, {
      yaw: random(i, 94) * Math.PI * 2,
      tint: tint(random(i, 95)),
      seat: TERRACE_STEP_Y,
      sink: 0.02,
    });
  }

  // 3. Meadows of seagrass where the noise allows them, thinning outwards.
  for (let i = 0; i < recipe.grass; i += 1) {
    const turn = i * 2.39996;
    const away = 0.3 + 15 * random(i, 101) ** 1.5;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const edge = Math.min(
      TERRACE_HALF_X / Math.max(1e-6, Math.abs(c)),
      TERRACE_HALF_Z / Math.max(1e-6, Math.abs(s)),
    );
    const x = c * (edge + away) + (random(i, 102) - 0.5) * 1.6;
    const z = s * (edge + away) + (random(i, 103) - 0.5) * 1.6;
    if (isBehindRadar(x, z) || noise3(x * 0.22, 5, z * 0.22, 23) < -0.08) {
      continue;
    }
    add("seagrass", x, z, 0.75 + random(i, 104) * 0.75, {
      yaw: random(i, 105) * Math.PI * 2,
      tint: palette.grassColor,
    });
  }

  // 4. Kelp forest beyond the reach of the cameras, in clumps.
  for (let i = 0; i < recipe.kelp; i += 1) {
    const clump = Math.floor(i / 4);
    const turn = Math.PI * (1.02 + 0.96 * random(clump, 111));
    const away = 15 + random(clump, 112) * 14;
    const x = Math.cos(turn) * away * 1.25 + (random(i, 113) - 0.5) * 3.4;
    const z = Math.sin(turn) * away + (random(i, 114) - 0.5) * 3.4;
    if (isWithinThirdPersonReach(x, z, LENS_CLEARANCE + 0.8)) continue;
    add("kelp", x, z, recipe.kelpHeight * (0.7 + random(i, 115) * 0.6), {
      yaw: random(i, 116) * Math.PI * 2,
      tint: palette.kelpColor,
    });
  }

  // 5. Small things on the open sand.
  for (let i = 0; i < recipe.clams; i += 1) {
    const turn = ((i + 0.3 + random(i, 121) * 0.4) / recipe.clams) * 6.283;
    const x = Math.cos(turn) * (TERRACE_HALF_X + 1.6 + random(i, 122) * 2.5);
    const z = Math.sin(turn) * (TERRACE_HALF_Z + 1.5 + random(i, 123) * 2.5);
    if (isBehindRadar(x, z)) continue;
    add("clam", x, z, 0.7 + random(i, 124) * 0.35, {
      yaw: Math.atan2(-x * 0.3, 1) + (random(i, 125) - 0.5) * 0.8,
      tint: palette.clamColor,
    });
  }
  for (let i = 0; i < 150; i += 1) {
    const turn = i * 2.39996 + 0.7;
    const away = 0.4 + 11 * random(i, 131) ** 1.4;
    const x = Math.cos(turn) * (TERRACE_HALF_X + away) * 1.1;
    const z = Math.sin(turn) * (TERRACE_HALF_Z + away) * 1.1;
    if (distanceFromTerrace(x, z) <= 0) continue;
    if (i % 11 === 0 && theme !== "showcase_volcanic") {
      add("starfish", x, z, 0.26 + random(i, 132) * 0.16, {
        yaw: random(i, 133) * 6.283,
        tint: tint(random(i, 134)),
      });
    } else {
      add("cobble", x, z, 0.1 + random(i, 135) ** 2 * 0.34, {
        yaw: random(i, 136) * 6.283,
        tint: palette.reefRock,
        sink: 0.03,
      });
    }
  }

  cache.set(theme, props);
  return props;
}
