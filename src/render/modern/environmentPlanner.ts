import type { LevelTheme } from "../../sim/index.js";
import { isWithinThirdPersonReach } from "./cameraPlanner.js";
import { getModernThemePalette, type ModernThemePalette } from "./palette3d.js";

export interface FlagstoneVariation {
  readonly dy: number;
  readonly rx: number;
  readonly rz: number;
  readonly yaw: number;
}

export interface PlannedBrazier3d {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly lightIntensity: number;
  readonly lightDistance: number;
  readonly flameScale: number;
  readonly flameColor: string;
  readonly bubbleColumnActive: boolean;
}

export interface PlannedColumn3d {
  readonly x: number;
  readonly yBase: number;
  readonly z: number;
  readonly radius: number;
  readonly height: number;
  readonly yaw: number;
  readonly isBroken: boolean;
}

export interface PlannedArch3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly span: number;
  readonly height: number;
}

export interface PlannedStrataLedge3d {
  readonly x: number;
  readonly yTop: number;
  readonly z: number;
  readonly scaleXZ: number;
  readonly scaleY: number;
  readonly yaw: number;
}

export interface PlannedReefProp3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly yaw: number;
  readonly tint: string;
}

export interface PlannedKelp3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly height: number;
  readonly widthScale: number;
  readonly yaw: number;
  readonly tint: string;
}

export interface PlannedGodRay3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly width: number;
  readonly height: number;
}

export interface CathedralEnvironmentLayout {
  readonly theme: LevelTheme;
  readonly columns: readonly PlannedColumn3d[];
  readonly arches: readonly PlannedArch3d[];
  readonly strataLedges: readonly PlannedStrataLedge3d[];
  readonly staghornCorals: readonly PlannedReefProp3d[];
  readonly tableCorals: readonly PlannedReefProp3d[];
  readonly anemones: readonly PlannedReefProp3d[];
  readonly pearlClams: readonly PlannedReefProp3d[];
  readonly kelpCurtains: readonly PlannedKelp3d[];
  readonly godRays: readonly PlannedGodRay3d[];
}

export interface PlannedWildlifeActor3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly roll: number;
  readonly scale: number;
}

export interface PlannedDistantWildlife3d {
  readonly mantas: readonly PlannedWildlifeActor3d[];
  readonly reefFish: readonly PlannedWildlifeActor3d[];
}

export interface PlannedPlanktonMote3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly tint: string;
}

export interface PlannedBrazierBubble3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
}

export const SANCTUARY_BRAZIER_COORDS: readonly {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}[] = Object.freeze([
  { x: -8.85, y: 0.24, z: -6.35 },
  { x: 8.85, y: 0.24, z: -6.35 },
  { x: -8.85, y: 0.24, z: 6.35 },
  { x: 8.85, y: 0.24, z: 6.35 },
]);

/** Room between the third-person camera and anything tall enough to hide Pip. */
const LENS_CLEARANCE = 1.2;
/** Scenery the camera can pass over stays below this height. */
const LOW_SCENERY_TOP = 0.2;
/** Heights of the reef models at scale 1. */
const STAGHORN_HEIGHT = 1.45;
const TABLE_CORAL_HEIGHT = 1.05;
const ANEMONE_HEIGHT = 0.75;
const CLAM_HEIGHT = 0.95;

/** Shrink a reef model that the third-person camera can pass over. */
function clearOfLens(
  x: number,
  yBase: number,
  z: number,
  modelHeight: number,
  scale: number,
): number {
  return isWithinThirdPersonReach(x, z, LENS_CLEARANCE)
    ? Math.min(scale, (LOW_SCENERY_TOP - yBase) / modelHeight)
    : scale;
}

/** The corner of the seabed behind the Reef Radar in the raised view. */
function isBehindRadar(x: number, z: number): boolean {
  return x > 5 && z > 4;
}

function hashUnit(a: number, b: number, seed: number): number {
  let h =
    Math.imul(a | 0, 374761393) +
    Math.imul(b | 0, 668265263) +
    Math.imul(seed | 0, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function themeSeedOffset(theme: LevelTheme): number {
  switch (theme) {
    case "act1_shallows":
      return 11;
    case "act2_coral":
      return 29;
    case "act3_kelp":
      return 47;
    case "act4_abyss":
      return 71;
    case "showcase_biolum":
      return 97;
    case "showcase_volcanic":
      return 131;
  }
}

function parseHexRgb(hex: string): readonly [number, number, number] {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  const parsed = Number.parseInt(clean, 16);
  if (!Number.isFinite(parsed)) {
    return [255, 255, 255];
  }
  return [(parsed >> 16) & 255, (parsed >> 8) & 255, parsed & 255];
}

function lerpHex(hexA: string, hexB: string, t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const [r1, g1, b1] = parseHexRgb(hexA);
  const [r2, g2, b2] = parseHexRgb(hexB);
  const toHex = (n: number): string =>
    Math.round(Math.max(0, Math.min(255, n)))
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r1 + (r2 - r1) * clamped)}${toHex(g1 + (g2 - g1) * clamped)}${toHex(b1 + (b2 - b1) * clamped)}`;
}

/**
 * Deterministic organic flagstone height/tilt/yaw micro-variation (`dy ∈ [-0.009, +0.009]`)
 * keeping playable lanes crisp while breaking mechanical grid uniformity.
 */
export function computeFlagstoneVariation(
  worldX: number,
  worldZ: number,
): FlagstoneVariation {
  const ix = Math.round(worldX * 2);
  const iz = Math.round(worldZ * 2);
  const h1 = hashUnit(ix, iz, 17);
  const h2 = hashUnit(ix, iz, 43);
  const h3 = hashUnit(ix, iz, 89);
  const h4 = hashUnit(ix, iz, 127);

  return {
    dy: (h1 * 2 - 1) * 0.009,
    rx: (h2 * 2 - 1) * 0.012,
    rz: (h3 * 2 - 1) * 0.012,
    yaw: Math.floor(h4 * 4) * (Math.PI / 2),
  };
}

/**
 * Plan the 4 corner sanctuary braziers reacting to Bonus Multiplier (×1..×5),
 * Jewel Fusion / PEARL / Boss celebratory flares, and level clear states.
 */
export function planSanctuaryBraziers(
  palette: ModernThemePalette,
  bonusMultiplier: number,
  celebrationSec: number,
  celebrationActive: boolean,
  elapsedSec: number,
  suppressMotion: boolean,
): readonly PlannedBrazier3d[] {
  const safeMult = Number.isFinite(bonusMultiplier)
    ? Math.max(1, Math.min(5, bonusMultiplier))
    : 1;
  const multT = (safeMult - 1) / 4;
  const safeCeleb =
    Number.isFinite(celebrationSec) && celebrationSec > 0 ? celebrationSec : 0;
  const celebPulse = Math.min(1, safeCeleb / 1.2);
  const bubbleColumnActive =
    !suppressMotion && (celebrationActive || safeCeleb > 0);

  const warmGoal = "#FFE270";
  const celebrationEmeraldGold = "#54F5B8";

  return SANCTUARY_BRAZIER_COORDS.map((coord, index) => {
    const flicker = suppressMotion
      ? 1
      : 0.94 + Math.sin(elapsedSec * 5.2 + index * 1.7) * 0.08;
    const baseIntensity = 1.0 + multT * 1.1;
    const celebrationBoost =
      celebPulse > 0 ? celebPulse * 1.35 : celebrationActive ? 0.85 : 0;
    const lightIntensity = (baseIntensity + celebrationBoost) * flicker;
    const flameScale =
      (0.88 + multT * 0.36 + celebPulse * 0.45) *
      (suppressMotion ? 1 : 0.95 + Math.sin(elapsedSec * 7.4 + index) * 0.08);

    const baseFlameColor = lerpHex(
      palette.brazierColor,
      warmGoal,
      multT * 0.72,
    );
    const flameColor =
      celebPulse > 0 || celebrationActive
        ? lerpHex(
            baseFlameColor,
            celebrationEmeraldGold,
            Math.max(celebPulse * 0.78, celebrationActive ? 0.55 : 0),
          )
        : baseFlameColor;

    return {
      index,
      x: coord.x,
      y: coord.y,
      z: coord.z,
      lightIntensity,
      lightDistance: 8.5 + multT * 2.5 + celebPulse * 3.0,
      flameScale,
      flameColor,
      bubbleColumnActive,
    };
  });
}

const layoutCache = new Map<LevelTheme, CathedralEnvironmentLayout>();

/**
 * Deterministically plan the 360° sunken cathedral colonnades, broken arches,
 * tiered reef strata ledges, seated biome flora, swaying kelp curtains, and angled
 * god-ray curtains surrounding all 4 sides of the 16 × 11 dais.
 */
export function planCathedralEnvironment(
  theme: LevelTheme,
): CathedralEnvironmentLayout {
  const cached = layoutCache.get(theme);
  if (cached !== undefined) {
    return cached;
  }

  const palette = getModernThemePalette(theme);
  const seed = themeSeedOffset(theme);

  const columns: PlannedColumn3d[] = [];
  const arches: PlannedArch3d[] = [];
  const strataLedges: PlannedStrataLedge3d[] = [];
  const staghornCorals: PlannedReefProp3d[] = [];
  const tableCorals: PlannedReefProp3d[] = [];
  const anemones: PlannedReefProp3d[] = [];
  const pearlClams: PlannedReefProp3d[] = [];
  const kelpCurtains: PlannedKelp3d[] = [];
  const godRays: PlannedGodRay3d[] = [];

  // 1. Inner colonnade ring (14 soaring/broken columns surrounding all 4 sides)
  const innerCount = 14;
  const innerTallPoints: {
    x: number;
    z: number;
    height: number;
    angle: number;
  }[] = [];
  for (let i = 0; i < innerCount; i += 1) {
    const baseAngle = (i / innerCount) * Math.PI * 2 + 0.14;
    const jitterAngle = (hashUnit(i, 1, seed) - 0.5) * 0.12;
    const angle = baseAngle + jitterAngle;
    const radScale = 1.0 + (hashUnit(i, 2, seed) - 0.5) * 0.14;
    const x = Math.cos(angle) * 15.8 * radScale;
    const z = Math.sin(angle) * 13.8 * radScale;
    const isSouthCorridor = z > 6 && Math.abs(x) < 12;
    const isBroken = i % 4 === 2 || isSouthCorridor;
    const height = isSouthCorridor
      ? 4.2 + hashUnit(i, 3, seed) * 1.4
      : isBroken
        ? 6.8 + hashUnit(i, 3, seed) * 3.2
        : 12.2 + hashUnit(i, 4, seed) * 4.2;
    const col: PlannedColumn3d = {
      x,
      yBase: -4.2,
      z,
      radius: 0.72 + hashUnit(i, 5, seed) * 0.24,
      height,
      yaw: angle + Math.PI / 2,
      isBroken,
    };
    columns.push(col);
    if (!isBroken) {
      innerTallPoints.push({ x, z, height, angle });
    }
  }

  // 2. Outer monumental colonnade ring (14 deep abyssal columns)
  const outerCount = 14;
  for (let i = 0; i < outerCount; i += 1) {
    const angle = (i / outerCount) * Math.PI * 2 + 0.22;
    const radScale = 1.0 + (hashUnit(i, 11, seed) - 0.5) * 0.18;
    const x = Math.cos(angle) * 25.0 * radScale;
    const z = Math.sin(angle) * 22.0 * radScale;
    const isBroken = i % 3 === 1;
    // The raised camera stands on the south side, so columns there are only stumps.
    const height =
      z > 6
        ? 3.2 + hashUnit(i, 12, seed) * 1.6
        : isBroken
          ? 9.0 + hashUnit(i, 12, seed) * 4.2
          : 16.5 + hashUnit(i, 13, seed) * 5.8;
    columns.push({
      x,
      yBase: -4.4,
      z,
      radius: 0.92 + hashUnit(i, 14, seed) * 0.34,
      height,
      yaw: angle,
      isBroken: isBroken || z > 6,
    });
  }

  // 3. Cathedral arch spans bridging adjacent inner tall columns across all 4 sides
  for (let i = 0; i < innerTallPoints.length; i += 1) {
    const a = innerTallPoints[i];
    const b = innerTallPoints[(i + 1) % innerTallPoints.length];
    if (a === undefined || b === undefined) continue;
    if (a.z > 6 && b.z > 6) continue;
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    if (dist > 4 && dist < 15.5) {
      arches.push({
        x: (a.x + b.x) * 0.5,
        y: Math.min(a.height, b.height) - 4.4,
        z: (a.z + b.z) * 0.5,
        yaw: Math.atan2(b.z - a.z, b.x - a.x),
        span: dist,
        height: 2.2 + hashUnit(i, 21, seed) * 1.1,
      });
    }
  }

  // 4. Tiered reef/basalt strata ledges encircling all 4 sides outside the dais
  const ledgeCount = 22;
  for (let i = 0; i < ledgeCount; i += 1) {
    const angle = (i / ledgeCount) * Math.PI * 2 + 0.08;
    const ring = i % 2 === 0 ? 0 : 1;
    const rx = ring === 0 ? 11.4 : 18.8;
    const rz = ring === 0 ? 8.4 : 15.2;
    const jitter = 0.92 + hashUnit(i, 31, seed) * 0.2;
    const x = Math.cos(angle) * rx * jitter;
    const z = Math.sin(angle) * rz * jitter;
    const yTop =
      ring === 0
        ? -1.35 + hashUnit(i, 32, seed) * 0.45
        : -2.45 + hashUnit(i, 33, seed) * 1.1;
    const scaleXZ = 1.85 + hashUnit(i, 34, seed) * 1.35;
    const scaleY = 1.2 + hashUnit(i, 35, seed) * 0.9;
    strataLedges.push({
      x,
      yTop,
      z,
      scaleXZ,
      scaleY,
      yaw: hashUnit(i, 36, seed) * Math.PI * 2,
    });
  }

  // 5. Biome-specific living reef flora seated cleanly on ledge top crests (y = ledge.yTop)
  const isVolcanic = theme === "showcase_volcanic";
  const isKelpHeavy = theme === "act3_kelp";
  const isCoralGarden = theme === "act1_shallows" || theme === "act2_coral";
  const isAbyssOrBiolum = theme === "act4_abyss" || theme === "showcase_biolum";

  for (let i = 0; i < strataLedges.length; i += 1) {
    const ledge = strataLedges[i];
    if (ledge === undefined || isBehindRadar(ledge.x, ledge.z)) continue;

    const r1 = hashUnit(i, 41, seed);
    const r2 = hashUnit(i, 42, seed);
    const ox = Math.cos(r1 * Math.PI * 2) * ledge.scaleXZ * 0.24;
    const oz = Math.sin(r1 * Math.PI * 2) * ledge.scaleXZ * 0.24;

    if (!isVolcanic && (isCoralGarden || i % 2 === 0)) {
      staghornCorals.push({
        x: ledge.x + ox,
        y: ledge.yTop,
        z: ledge.z + oz,
        scale: clearOfLens(
          ledge.x + ox,
          ledge.yTop,
          ledge.z + oz,
          STAGHORN_HEIGHT,
          (isCoralGarden ? 0.95 : 0.72) + r2 * 0.65,
        ),
        yaw: r1 * Math.PI * 2,
        tint: lerpHex(
          palette.colonnadeColor,
          palette.coralPrimary,
          0.72 + r2 * 0.2,
        ),
      });
    }

    if (!isVolcanic && (isCoralGarden || i % 3 === 1)) {
      tableCorals.push({
        x: ledge.x - ox * 0.85,
        y: ledge.yTop,
        z: ledge.z - oz * 0.85,
        scale: clearOfLens(
          ledge.x - ox * 0.85,
          ledge.yTop,
          ledge.z - oz * 0.85,
          TABLE_CORAL_HEIGHT,
          0.5 + hashUnit(i, 43, seed) * 0.36,
        ),
        yaw: hashUnit(i, 44, seed) * Math.PI * 2,
        tint: lerpHex(
          palette.colonnadeColor,
          palette.coralPrimary,
          0.58 + r1 * 0.16,
        ),
      });
    }

    if (isAbyssOrBiolum || i % 2 === 1 || (isVolcanic && i % 4 === 0)) {
      anemones.push({
        x: ledge.x + ox * 0.5,
        y: ledge.yTop,
        z: ledge.z - oz * 0.5,
        scale: clearOfLens(
          ledge.x + ox * 0.5,
          ledge.yTop,
          ledge.z - oz * 0.5,
          ANEMONE_HEIGHT,
          (isAbyssOrBiolum ? 0.9 : 0.68) + r2 * 0.55,
        ),
        yaw: r2 * Math.PI * 2,
        tint: palette.coralAccent,
      });
    }

    if (
      (theme === "act1_shallows" ||
        theme === "showcase_biolum" ||
        theme === "act2_coral") &&
      i % 4 === 0
    ) {
      pearlClams.push({
        x: ledge.x - ox * 0.4,
        y: ledge.yTop,
        z: ledge.z + oz * 0.4,
        scale: clearOfLens(
          ledge.x - ox * 0.4,
          ledge.yTop,
          ledge.z + oz * 0.4,
          CLAM_HEIGHT,
          0.8 + r1 * 0.45,
        ),
        yaw: Math.atan2(-ledge.z, -ledge.x) + (r2 - 0.5) * 0.5,
        tint: lerpHex(palette.colonnadeColor, palette.coralAccent, 0.35),
      });
    }

    // Kelp is too tall for the camera's path, so it only grows on the outer ledges.
    const kelpCopies =
      isVolcanic || ledge.z > 6 ? 0 : isKelpHeavy ? 3 : i % 4 === 1 ? 2 : 1;
    for (let k = 0; k < kelpCopies; k += 1) {
      const kAngle = hashUnit(i, 51 + k, seed) * Math.PI * 2;
      const kRad = ledge.scaleXZ * (0.28 + k * 0.16);
      const x = ledge.x + Math.cos(kAngle) * kRad;
      const z = ledge.z + Math.sin(kAngle) * kRad;
      if (isWithinThirdPersonReach(x, z, LENS_CLEARANCE)) continue;
      kelpCurtains.push({
        x,
        y: ledge.yTop,
        z,
        height: (isKelpHeavy ? 5.2 : 3.4) + hashUnit(i, 61 + k, seed) * 3.2,
        widthScale: 0.85 + hashUnit(i, 71 + k, seed) * 0.55,
        yaw: kAngle,
        tint: lerpHex(
          palette.kelpColor,
          palette.coralAccent,
          hashUnit(i, 81 + k, seed) * 0.25,
        ),
      });
    }
  }

  // 6. Shafts of sunlight around all four sides. They fan out from the bright window
  // overhead, and turn to face the camera (see `aimGodRay`).
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2 + 0.35;
    const spread = 1 + (i % 2) * 0.32;
    godRays.push({
      x: Math.cos(angle) * 14.2 * spread,
      y: 6.5,
      z: Math.sin(angle) * 11.6 * spread,
      width: 3.4 + (i % 3) * 1.3,
      height: 21,
    });
  }

  const layout: CathedralEnvironmentLayout = {
    theme,
    columns,
    arches,
    strataLedges,
    staghornCorals,
    tableCorals,
    anemones,
    pearlClams,
    kelpCurtains,
    godRays,
  };
  layoutCache.set(theme, layout);
  return layout;
}

/** Middle of the open lane between the inner and outer columns. */
const WILDLIFE_LANE_X = 19.6;
const WILDLIFE_LANE_Z = 17.3;

/** Which way an animal faces while it follows the lane counter-clockwise. */
function laneHeading(angle: number): number {
  return Math.atan2(
    -Math.sin(angle) * WILDLIFE_LANE_X,
    Math.cos(angle) * WILDLIFE_LANE_Z,
  );
}

/** Where the sun stands above the middle of the Arena; all shafts lead there. */
const SUN_WINDOW_HEIGHT = 34;

/**
 * Turn a shaft of light to face the camera and lean it away from the window overhead, so
 * it is never seen edge-on. `opening` closes shafts on the viewer's side of the Arena,
 * which would lay a haze over the maze.
 */
export function aimGodRay(
  ray: PlannedGodRay3d,
  camera: { readonly x: number; readonly z: number },
  ahead: { readonly x: number; readonly z: number },
): {
  readonly yaw: number;
  readonly lean: number;
  readonly opening: number;
} {
  const yaw = Math.atan2(camera.x - ray.x, camera.z - ray.z);
  // How far to the right of the window the shaft stands, as the camera sees it.
  const sideways = ray.x * Math.cos(yaw) - ray.z * Math.sin(yaw);
  const beyondMiddle =
    (ray.x * ahead.x + ray.z * ahead.z) / Math.hypot(ray.x, ray.z);
  return {
    yaw,
    lean: Math.atan2(sideways, SUN_WINDOW_HEIGHT),
    opening: Math.min(1, Math.max(0, (beyondMiddle + 0.25) / 0.4)),
  };
}

const WILDLIFE_SCARE_SEC = 2.5;
/** Shapes the scare: a quick start and a slow return. */
const SCARE_EASE = 2.5;

function scarePhase(scareSec: number): number {
  const left = Number.isFinite(scareSec) ? scareSec / WILDLIFE_SCARE_SEC : 0;
  return Math.min(1, Math.max(0, left)) ** SCARE_EASE;
}

/** How startled the animals are with `scareSec` to go: 0 at both ends, 1 in between. */
function scareStrength(scareSec: number): number {
  return Math.sin(Math.PI * scarePhase(scareSec));
}

/**
 * Seconds of scare left after another blast. Animals that are still calming down start to
 * rise again from where they are, so a chain of blasts doesn't make them jump.
 */
export function startleWildlife(scareSec: number): number {
  const phase = scarePhase(scareSec);
  return Math.max(phase, 1 - phase) ** (1 / SCARE_EASE) * WILDLIFE_SCARE_SEC;
}

/**
 * Plan distant gliding manta-ray silhouettes and swirling schools of reef fish
 * that climb and spread out on Dynamite detonations or Kraken slams.
 */
export function planDistantWildlife(
  elapsedSec: number,
  scareSec: number,
  suppressMotion: boolean,
): PlannedDistantWildlife3d {
  const t = suppressMotion ? 0 : elapsedSec;
  // The animals only climb and spread out, so none of them jumps or swims backwards.
  const safeScare = suppressMotion ? 0 : scareStrength(scareSec);

  // Everything swims in the open lane between the two rings of columns, outside the reach
  // of the third-person camera.
  const mantas: PlannedWildlifeActor3d[] = [];
  for (let i = 0; i < 3; i += 1) {
    const angle = t * 0.07 * (1 + i * 0.12) + i * ((Math.PI * 2) / 3);
    const swimY = 4.4 + i * 1.5 + Math.sin(t * 0.4 + i * 2.1) * 0.7;
    mantas.push({
      x: Math.cos(angle) * WILDLIFE_LANE_X,
      y: swimY + safeScare * 1.8,
      z: Math.sin(angle) * WILDLIFE_LANE_Z,
      yaw: laneHeading(angle),
      // Bank into the turn, as rays do.
      roll: -0.16 + Math.sin(t * 0.5 + i) * 0.08 - safeScare * 0.25,
      scale: 1.25 + (i % 2) * 0.3,
    });
  }

  const reefFish: PlannedWildlifeActor3d[] = [];
  for (let i = 0; i < 24; i += 1) {
    const school = i < 12 ? 0 : 1;
    const member = i % 12;
    // A loose, tapered school: ranks behind the leader, wider in the middle.
    const rank = Math.floor((member + 1) / 3);
    const side = ((member + 1) % 3) - 1;
    const angle = t * (0.13 + school * 0.03) - rank * 0.055 + school * Math.PI;
    const spread =
      side * (0.55 + (hashUnit(member, school, 211) - 0.5) * 0.5) +
      safeScare * side * 1.4;
    const lift =
      (hashUnit(member, school, 223) - 0.5) * 1.3 +
      Math.sin(t * 1.3 + member * 0.7) * 0.12;
    reefFish.push({
      x: Math.cos(angle) * (WILDLIFE_LANE_X - 0.6 + spread),
      y: 2.3 + school * 1.5 + lift,
      z: Math.sin(angle) * (WILDLIFE_LANE_Z - 0.6 + spread),
      yaw: laneHeading(angle),
      roll: 0,
      scale: 0.95 + hashUnit(member, school, 227) * 0.5,
    });
  }

  return { mantas, reefFish };
}

/** Plan 48 slowly drifting bioluminescent plankton motes in the cathedral water column. */
export function planPlanktonMotes(
  palette: ModernThemePalette,
  elapsedSec: number,
  suppressMotion: boolean,
): readonly PlannedPlanktonMote3d[] {
  const t = suppressMotion ? 0 : elapsedSec;
  const motes: PlannedPlanktonMote3d[] = [];
  for (let i = 0; i < 48; i += 1) {
    const r1 = hashUnit(i, 101, 313);
    const r2 = hashUnit(i, 103, 313);
    const r3 = hashUnit(i, 107, 313);
    const angle = r1 * Math.PI * 2 + t * (0.04 + (i % 4) * 0.015);
    const rad = 4.5 + r2 * 18.5;
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * (rad * 0.8);
    const y = 0.6 + ((r3 * 12.5 + t * 0.18) % 13.5);
    motes.push({
      x,
      y,
      z,
      scale: 0.032 + (i % 3) * 0.014,
      tint: i % 3 === 0 ? palette.coralAccent : palette.canopyColor,
    });
  }
  return motes;
}

/** Plan celebratory rising cavitation bubble columns above active sanctuary braziers. */
export function planBrazierCelebrationBubbles(
  braziers: readonly PlannedBrazier3d[],
  elapsedSec: number,
  suppressMotion: boolean,
): readonly PlannedBrazierBubble3d[] {
  if (suppressMotion) {
    return [];
  }
  const bubbles: PlannedBrazierBubble3d[] = [];
  for (const b of braziers) {
    if (!b.bubbleColumnActive) {
      continue;
    }
    for (let i = 0; i < 8; i += 1) {
      const cycle = (elapsedSec * 1.45 + i * 0.125 + b.index * 0.21) % 1;
      const y = b.y + 0.35 + cycle * 6.5;
      const spiral = cycle * 7.5 + i * 1.1;
      bubbles.push({
        x: b.x + Math.cos(spiral) * 0.28,
        y,
        z: b.z + Math.sin(spiral) * 0.28,
        scale: (0.07 + (i % 3) * 0.025) * (1 - cycle * 0.35),
      });
    }
  }
  return bubbles;
}
