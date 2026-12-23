import { RETRO_FOREGROUND_PALETTE } from "../palette.js";
import {
  fbm3,
  hexToRgbFloat,
  marbleField,
  mixRgb,
  drawEllipsoid3D,
  type RgbFloat,
  type StudioCanvas,
  type SurfaceEvalContext,
  type SurfacePatch,
} from "../ray3d.js";

export const WHITE_RGB: RgbFloat = [1, 1, 1];
const DARK_EYE_RGB: RgbFloat = [0.05, 0.07, 0.14];

const CLEAR_MARBLE_RGB = hexToRgbFloat(
  RETRO_FOREGROUND_PALETTE.bubbleClearMarble,
);
export const CLEAR_SHADE_RGB = hexToRgbFloat(
  RETRO_FOREGROUND_PALETTE.bubbleClearShade,
);
const CLEAR_RIM_RGB = hexToRgbFloat(RETRO_FOREGROUND_PALETTE.bubbleClearRim);

export function addGlossyEye(
  studio: StudioCanvas,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  lookOffsetX = 0,
  lookOffsetY = 0,
  pupilColor: RgbFloat = DARK_EYE_RGB,
): void {
  drawEllipsoid3D(studio, {
    cx,
    cy,
    cz,
    rx: radius,
    ry: radius * 1.08,
    rz: radius,
    material: {
      base: WHITE_RGB,
      deep: [0.78, 0.84, 0.94],
      specular: 0.95,
      shininess: 90,
      rimStrength: 0.2,
    },
  });
  drawEllipsoid3D(studio, {
    cx: cx + lookOffsetX * radius * 0.32,
    cy: cy + lookOffsetY * radius * 0.32,
    cz: cz + radius * 0.66,
    rx: radius * 0.56,
    ry: radius * 0.6,
    rz: radius * 0.52,
    material: {
      base: pupilColor,
      deep: [0.02, 0.03, 0.06],
      specular: 1.1,
      shininess: 140,
      rimStrength: 0.1,
    },
  });
}

/** The shell of a clear Bubble. A translucent one keeps its middle clear for what it holds. */
export function paintPearlescentBubbleShell(
  studio: StudioCanvas,
  cx: number,
  cy: number,
  radius: number,
  translucent: boolean,
): void {
  drawEllipsoid3D(studio, {
    cx,
    cy,
    cz: 0,
    rx: radius,
    ry: radius,
    rz: radius,
    translucent,
    material: {
      base: CLEAR_MARBLE_RGB,
      deep: CLEAR_SHADE_RGB,
      rim: CLEAR_RIM_RGB,
      rimPower: 4.0,
      rimStrength: 0.9,
      specular: 1.22,
      shininess: 120,
      bumpScale: 0.065,
      bumpFreq: 1.85,
    },
    surfaceModifier: (ctx: SurfaceEvalContext): SurfacePatch => {
      const swirl = marbleField(ctx.x, ctx.y, ctx.z, 1.85);
      const mist = fbm3(ctx.x * 2.2, ctx.y * 2.2, ctx.z * 2.2, 3);
      const base = mixRgb(CLEAR_MARBLE_RGB, WHITE_RGB, 0.28 + swirl * 0.38);
      const deep = mixRgb(
        CLEAR_SHADE_RGB,
        CLEAR_MARBLE_RGB,
        0.18 + mist * 0.32,
      );
      const rimMask = ctx.nz < 0.21 ? (0.21 - ctx.nz) / 0.21 : 0;
      const specHot =
        ctx.nx < -0.22 && ctx.ny < -0.22 && ctx.nz > 0.54 ? 0.36 : 0;
      if (!translucent) {
        return {
          base: mixRgb(base, CLEAR_RIM_RGB, rimMask * 0.78),
          deep: mixRgb(deep, CLEAR_RIM_RGB, rimMask * 0.88),
          ...(ctx.nx > 0.28 && ctx.ny > 0.28 && ctx.nz > 0.42
            ? { emissive: [0.05, 0.08, 0.2] as RgbFloat }
            : {}),
        };
      }
      // Translucent shell keeps center clear so encased gem/enemy pops brightly
      const edgeOpacity =
        0.14 + Math.pow(1 - ctx.nz, 1.75) * 0.68 + rimMask * 0.22;
      return {
        base: mixRgb(base, CLEAR_RIM_RGB, rimMask * 0.75),
        deep: mixRgb(deep, CLEAR_RIM_RGB, rimMask * 0.85),
        opacity: Math.min(0.95, edgeOpacity + specHot),
      };
    },
  });
}
