import { RETRO_FOREGROUND_PALETTE } from "../palette.js";
import {
  hexToRgbFloat,
  marbleField,
  mixRgb,
  drawBrilliantGem3D,
  drawCapsule3D,
  drawCylinder3D,
  drawEllipsoid3D,
  drawGlowOrb3D,
  drawSoftShadow,
  type Material3D,
  type RgbFloat,
  type StudioCanvas,
  type Vec3,
} from "../ray3d.js";
import type { SpriteId } from "../spriteManifest.js";
import { WHITE_RGB, paintPearlescentBubbleShell } from "./studioParts.js";

/** Bubbles, the Jewel and Dynamite. */
export function paintBubble(
  studio: StudioCanvas,
  spriteId: SpriteId,
  frame: number,
): void {
  if (spriteId === "bubble_clear") {
    drawSoftShadow(studio, 83, 84, 77, 77, 0.28);
    paintPearlescentBubbleShell(studio, 80, 80, 78.6, false);
    return;
  }

  if (
    spriteId === "bubble_bounce_1" ||
    spriteId === "bubble_bounce_2" ||
    spriteId === "bubble_bounce_3"
  ) {
    const primaryHex =
      spriteId === "bubble_bounce_1"
        ? RETRO_FOREGROUND_PALETTE.bubbleBounce1
        : spriteId === "bubble_bounce_2"
          ? RETRO_FOREGROUND_PALETTE.bubbleBounce2
          : RETRO_FOREGROUND_PALETTE.bubbleBounce3;
    const deepHex =
      spriteId === "bubble_bounce_1"
        ? RETRO_FOREGROUND_PALETTE.bubbleBounce1Deep
        : spriteId === "bubble_bounce_2"
          ? RETRO_FOREGROUND_PALETTE.bubbleBounce2Deep
          : RETRO_FOREGROUND_PALETTE.bubbleBounce3Deep;
    const primary = hexToRgbFloat(primaryHex);
    const deep = hexToRgbFloat(deepHex);
    const rim = mixRgb(primary, WHITE_RGB, 0.45);

    drawSoftShadow(studio, 83, 84, 77, 77, 0.32);
    drawEllipsoid3D(studio, {
      cx: 80,
      cy: 80,
      cz: 0,
      rx: 78.6,
      ry: 78.6,
      rz: 78.6,
      material: {
        base: primary,
        deep,
        rim,
        rimPower: 3.2,
        rimStrength: 0.54,
        specular: 1.24,
        shininess: 132,
        bumpScale: 0.035,
        bumpFreq: 2.0,
      },
      surfaceModifier: (ctx) => {
        const mottle = marbleField(ctx.x, ctx.y, ctx.z, 2.7);
        const caustic =
          ctx.nx > 0.12 && ctx.ny > 0.12 && ctx.nz > 0.35
            ? ctx.nx * ctx.ny * 0.45
            : 0;
        const rimMask = ctx.nz < 0.2 ? (0.2 - ctx.nz) / 0.2 : 0;
        return {
          base: mixRgb(
            mixRgb(primary, rim, mottle * 0.22),
            deep,
            rimMask * 0.65,
          ),
          ...(caustic > 0
            ? {
                emissive: [
                  primary[0] * caustic,
                  primary[1] * caustic,
                  primary[2] * caustic,
                ] as RgbFloat,
              }
            : {}),
        };
      },
    });
    return;
  }

  if (spriteId === "jewel") {
    drawSoftShadow(studio, 83, 84, 77, 77, 0.28);
    drawBrilliantGem3D(studio, {
      cx: 80,
      cy: 82,
      cz: 0,
      rx: 62,
      ry: 46,
      rz: 44,
      rotX: 0.32,
      rotY: (frame - 1.5) * 0.11,
      rotZ: 0.04,
      facetFlashSeed: frame * 19 + 5,
      material: {
        base: hexToRgbFloat(RETRO_FOREGROUND_PALETTE.jewelPrimary),
        deep: hexToRgbFloat(RETRO_FOREGROUND_PALETTE.jewelDeep),
        rim: hexToRgbFloat("#B8FFE6"),
        rimPower: 2.2,
        rimStrength: 0.45,
        specular: 1.2,
        shininess: 140,
      },
    });
    paintPearlescentBubbleShell(studio, 80, 80, 78.6, true);
    return;
  }
  paintDynamite(studio, spriteId, frame);
}

function paintDynamite(
  studio: StudioCanvas,
  spriteId: SpriteId,
  frame: number,
): void {
  const isSuper = spriteId.startsWith("dynamite_super");
  const isLit = spriteId.endsWith("_fuse");
  const bodyHex = isSuper
    ? RETRO_FOREGROUND_PALETTE.dynamiteSuper
    : RETRO_FOREGROUND_PALETTE.dynamiteBody;
  const deepHex = isSuper ? "#7C0D4E" : "#80100E";
  const bodyRgb = hexToRgbFloat(bodyHex);
  const deepRgb = hexToRgbFloat(deepHex);
  const starYellow = hexToRgbFloat(RETRO_FOREGROUND_PALETTE.dynamiteSpark);

  drawSoftShadow(studio, 82, 92, 62, 46, 0.34);

  const p0: Vec3 = [36, 106, -8];
  const p1: Vec3 = [116, 58, 12];
  drawCylinder3D(studio, {
    p0,
    p1,
    radius: 26,
    material: {
      base: bodyRgb,
      deep: deepRgb,
      rim: [1, 0.85, 0.9],
      rimStrength: 0.35,
      specular: 0.95,
      shininess: 88,
    },
    capMaterial: {
      base: hexToRgbFloat("#E6ECF8"),
      deep: hexToRgbFloat("#5C6880"),
      specular: 1.05,
      shininess: 100,
      metallic: 0.82,
    },
    surfaceModifier: (ctx) => {
      if (isSuper) {
        // Wrap 3 stars around cylinder so one crisp 5-pointed yellow star always faces viewer
        const starV = ((((ctx.v * 3) % 1) + 1) % 1) - 0.5;
        const starU = (ctx.u - 0.5) * 1.45;
        if (isInsideFivePointStar(starV * 2.2, starU * 2.2, 0.72)) {
          return {
            base: starYellow,
            deep: hexToRgbFloat("#CC7E0A"),
            emissive: [0.16, 0.12, 0.02],
          };
        }
        return null;
      }
      if ((ctx.u > 0.21 && ctx.u < 0.33) || (ctx.u > 0.67 && ctx.u < 0.79)) {
        return {
          base: WHITE_RGB,
          deep: [0.76, 0.82, 0.92],
        };
      }
      return null;
    },
  });

  // Curved braided fuse
  const cordMat: Material3D = {
    base: hexToRgbFloat("#E6D4B8"),
    deep: hexToRgbFloat("#786042"),
    specular: 0.35,
    shininess: 24,
  };
  drawCapsule3D(studio, {
    p0: [114, 58, 12],
    p1: [126, 41, 18],
    r0: 4.5,
    r1: 4.0,
    material: cordMat,
  });
  drawCapsule3D(studio, {
    p0: [126, 41, 18],
    p1: [137, 34, 15],
    r0: 4.0,
    r1: 3.5,
    material: cordMat,
  });

  if (isLit) {
    const sparkR = 22 + (frame % 2) * 6;
    const sx = 137 + (frame % 2) * 2;
    const sy = 33 - (frame % 2) * 2;
    drawGlowOrb3D(
      studio,
      sx,
      sy,
      sparkR,
      WHITE_RGB,
      starYellow,
      hexToRgbFloat(isSuper ? "#FF4FD8" : "#FF5A14"),
      0.98,
    );
  }
}

function isInsideFivePointStar(u: number, v: number, scale: number): boolean {
  const x = u / scale;
  const y = v / scale;
  const r = Math.hypot(x, y);
  if (r > 1.0) {
    return false;
  }
  const angle = Math.atan2(y, x) + Math.PI / 2;
  const sector =
    ((angle % ((2 * Math.PI) / 5)) + (2 * Math.PI) / 5) % ((2 * Math.PI) / 5);
  const halfSector = Math.PI / 5;
  const dAngle = Math.abs(sector - halfSector);
  // Star polygon boundary from outer tip (r=1 at dAngle=0) to inner notch (r=0.41 at dAngle=pi/5)
  const rInner = 0.41;
  const cos0 = Math.cos(0);
  const sin0 = Math.sin(0);
  const cos1 = rInner * Math.cos(halfSector);
  const sin1 = rInner * Math.sin(halfSector);
  const px = r * Math.cos(dAngle);
  const py = r * Math.sin(dAngle);
  const cross = (cos1 - cos0) * (py - sin0) - (sin1 - sin0) * (px - cos0);
  return cross >= 0;
}
