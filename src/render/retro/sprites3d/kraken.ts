import { RETRO_FOREGROUND_PALETTE } from "../palette.js";
import {
  fbm3,
  hexToRgbFloat,
  drawCapsule3D,
  drawEllipsoid3D,
  drawGlowOrb3D,
  drawSoftShadow,
  drawTorus3D,
  type Material3D,
  type RgbFloat,
  type StudioCanvas,
} from "../ray3d.js";
import type { SpriteId } from "../spriteManifest.js";
import { WHITE_RGB } from "./studioParts.js";

/** The Kraken in each phase, and its shield. */
export function paintKraken(
  studio: StudioCanvas,
  spriteId: SpriteId,
  frame: number,
): void {
  if (spriteId === "kraken_shield") {
    drawTorus3D(studio, {
      cx: 120,
      cy: 120,
      cz: 0,
      majorRadius: 102 - frame * 5,
      minorRadius: 10,
      rotX: 0.15,
      translucent: true,
      material: {
        base: hexToRgbFloat(RETRO_FOREGROUND_PALETTE.freezeCyan),
        deep: hexToRgbFloat("#106A96"),
        rim: WHITE_RGB,
        rimStrength: 0.8,
        emissive: [0.1, 0.32, 0.4],
        specular: 1.1,
        opacity: 0.78,
      },
    });
    return;
  }

  const pulse = (frame % 2) * 4;
  const isP2 = spriteId === "kraken_phase2";
  const isP3 = spriteId === "kraken_phase3";
  const bodyMat: Material3D = {
    base: hexToRgbFloat(RETRO_FOREGROUND_PALETTE.krakenBody),
    deep: hexToRgbFloat("#2C0B22"),
    rim: hexToRgbFloat(isP3 ? "#FF7838" : "#B8528C"),
    rimStrength: 0.48,
    specular: 0.85,
    shininess: 78,
    bumpScale: 0.14,
    bumpFreq: 2.6,
  };
  const armorMat: Material3D = {
    base: hexToRgbFloat(RETRO_FOREGROUND_PALETTE.krakenArmor),
    deep: hexToRgbFloat("#471710"),
    rim: hexToRgbFloat("#FF9B70"),
    rimStrength: 0.45,
    specular: 1.0,
    shininess: 96,
    metallic: 0.68,
  };

  drawSoftShadow(studio, 124, 134, 96, 86, 0.36);

  // 6 thick curved 3D tentacles
  for (let t = 0; t < 6; t += 1) {
    const tx = 44 + t * 30;
    const sway = Math.sin((frame + t) * 1.4) * 10;
    drawCapsule3D(studio, {
      p0: [tx, 146 + pulse, -4],
      p1: [tx + sway, 212, -16],
      r0: 15,
      r1: 6.5,
      material: bodyMat,
    });
  }

  // Muscular mantle
  drawEllipsoid3D(studio, {
    cx: 120,
    cy: 106 + pulse,
    cz: 0,
    rx: 78,
    ry: 64,
    rz: 66,
    material: bodyMat,
    ...(isP2 || isP3
      ? {
          surfaceModifier: (ctx) => {
            const warp =
              (fbm3(ctx.x * 4.6, ctx.y * 4.6, ctx.z * 4.6, 2) - 0.5) * 0.28;
            const crackA = Math.abs(ctx.x * 1.1 + ctx.y * 0.75 - 0.08 + warp);
            const crackB = Math.abs(ctx.x * -0.8 + ctx.y * 1.15 + 0.12 - warp);
            const threshold = isP3 ? 0.085 : 0.052;
            if (
              (crackA < threshold || (isP3 && crackB < 0.065)) &&
              ctx.z > 0.22
            ) {
              return {
                base: hexToRgbFloat("#FF7838"),
                emissive: isP3 ? [0.78, 0.34, 0.05] : [0.48, 0.2, 0.03],
              };
            }
            return null;
          },
        }
      : {}),
  });

  // Layered metallic armor pauldrons (shattered in phase 3)
  if (!isP3) {
    drawEllipsoid3D(studio, {
      cx: 120,
      cy: 78 + pulse,
      cz: 22,
      rx: 60,
      ry: 34,
      rz: 44,
      material: armorMat,
    });
  } else {
    drawEllipsoid3D(studio, {
      cx: 84,
      cy: 74 + pulse,
      cz: 24,
      rx: 28,
      ry: 24,
      rz: 30,
      rotZ: -0.25,
      material: armorMat,
    });
    drawEllipsoid3D(studio, {
      cx: 156,
      cy: 74 + pulse,
      cz: 24,
      rx: 28,
      ry: 24,
      rz: 30,
      rotZ: 0.25,
      material: armorMat,
    });
    drawGlowOrb3D(
      studio,
      120,
      92 + pulse,
      36,
      WHITE_RGB,
      hexToRgbFloat("#FFF066"),
      hexToRgbFloat("#FF5A14"),
      0.72,
    );
  }

  // Fierce glowing molten-amber eyes
  const eyeGlow: RgbFloat = hexToRgbFloat(RETRO_FOREGROUND_PALETTE.krakenGlow);
  for (const sign of [-1, 1] as const) {
    drawEllipsoid3D(studio, {
      cx: 120 + sign * 30,
      cy: 112 + pulse,
      cz: 52,
      rx: 15,
      ry: 12,
      rz: 12,
      rotZ: sign * -0.22,
      material: {
        base: hexToRgbFloat("#FFF066"),
        deep: eyeGlow,
        emissive: [0.48, 0.2, 0.04],
        specular: 1.0,
        shininess: 110,
      },
    });
  }
}
