import { RETRO_FOREGROUND_PALETTE } from "../palette.js";
import {
  hexToRgbFloat,
  drawCapsule3D,
  drawEllipsoid3D,
  drawGlowOrb3D,
  drawSoftShadow,
  drawTorus3D,
  type Material3D,
  type StudioCanvas,
  type Vec3,
} from "../ray3d.js";
import type { SpriteId } from "../spriteManifest.js";
import { WHITE_RGB, CLEAR_SHADE_RGB } from "./studioParts.js";

/** Currents, the spawner, the arms of the Kraken and short-lived effects. */
export function paintEffect(
  studio: StudioCanvas,
  spriteId: SpriteId,
  frame: number,
): void {
  if (spriteId.startsWith("current_")) {
    const arrowRgb = hexToRgbFloat(RETRO_FOREGROUND_PALETTE.currentArrow);
    const arrowDeep = hexToRgbFloat("#147D9E");
    const mat: Material3D = {
      base: arrowRgb,
      deep: arrowDeep,
      emissive: [0.12, 0.34, 0.4],
      specular: 0.95,
      shininess: 90,
    };
    // Frame 0 places the tip in the middle of pixel 20 of the tile, and thin enough that its
    // outermost edge is a single opaque pixel (required by proceduralAtlas.test.ts).
    const scroll = frame === 0 ? 0 : ((frame * 22) % 60) - 24;
    const isUpright = spriteId === "current_n" || spriteId === "current_s";
    const isForward = spriteId === "current_s" || spriteId === "current_e";
    const tip = isForward ? 117.2 + scroll : 42.8 - scroll;
    const tail = isForward ? tip - 52 : tip + 52;
    const at = (along: number, across: number, z: number): Vec3 =>
      isUpright ? [across, along, z] : [along, across, z];
    for (const across of [44, 120]) {
      drawCapsule3D(studio, {
        p0: at(tip, 82, 8),
        p1: at(tail, across, 0),
        r0: 1.0,
        r1: 9,
        material: mat,
      });
    }
    return;
  }

  if (spriteId === "ammo_spawner") {
    drawTorus3D(studio, {
      cx: 80,
      cy: 80,
      cz: 0,
      majorRadius: 44,
      minorRadius: 13,
      rotX: 0.25,
      material: {
        base: hexToRgbFloat(RETRO_FOREGROUND_PALETTE.krakenGlow),
        deep: hexToRgbFloat("#6A1D0D"),
        specular: 0.9,
        shininess: 85,
        metallic: 0.55,
      },
    });
    drawGlowOrb3D(
      studio,
      80,
      80,
      26 + frame * 5,
      WHITE_RGB,
      hexToRgbFloat("#FFF066"),
      hexToRgbFloat("#FF5A14"),
      0.92,
    );
    return;
  }

  if (spriteId === "kraken_tentacle_telegraph") {
    drawTorus3D(studio, {
      cx: 80,
      cy: 80,
      cz: 0,
      majorRadius: 52 - frame * 8,
      minorRadius: 8,
      rotX: 0.2,
      material: {
        base: hexToRgbFloat(RETRO_FOREGROUND_PALETTE.telegraphWarn),
        deep: hexToRgbFloat("#B8620A"),
        emissive: [0.35, 0.25, 0.04],
        specular: 0.9,
      },
    });
    return;
  }

  if (spriteId === "kraken_tentacle_slam") {
    drawSoftShadow(studio, 84, 88, 56 - frame * 4, 54 - frame * 4, 0.34);
    drawEllipsoid3D(studio, {
      cx: 80,
      cy: 80,
      cz: 0,
      rx: 56 - frame * 5,
      ry: 54 - frame * 5,
      rz: 52 - frame * 5,
      material: {
        base: hexToRgbFloat(RETRO_FOREGROUND_PALETTE.krakenBody),
        deep: hexToRgbFloat("#2C0B22"),
        rim: hexToRgbFloat(RETRO_FOREGROUND_PALETTE.krakenArmor),
        rimStrength: 0.55,
        specular: 0.9,
        shininess: 85,
      },
    });
    return;
  }

  if (spriteId === "vfx_pop") {
    const r = 24 + frame * 15;
    drawTorus3D(studio, {
      cx: 80,
      cy: 80,
      cz: 0,
      majorRadius: r,
      minorRadius: Math.max(4, 10 - frame * 1.5),
      translucent: true,
      material: {
        base: WHITE_RGB,
        deep: CLEAR_SHADE_RGB,
        emissive: [0.25, 0.32, 0.45],
        specular: 1.0,
        opacity: 0.88 - frame * 0.14,
      },
    });
    return;
  }

  if (spriteId === "vfx_blast_core" || spriteId === "vfx_blast_arm") {
    const radius = Math.max(24, 72 - frame * 12);
    drawGlowOrb3D(
      studio,
      80,
      80,
      radius,
      hexToRgbFloat(RETRO_FOREGROUND_PALETTE.blastCore),
      hexToRgbFloat(RETRO_FOREGROUND_PALETTE.blastMid),
      hexToRgbFloat(RETRO_FOREGROUND_PALETTE.blastOuter),
      spriteId === "vfx_blast_core" ? 1 : 0.88,
    );
    return;
  }

  if (spriteId === "vfx_jewel_fusion") {
    const span = 30 + frame * 13;
    const jewelRgb = hexToRgbFloat(RETRO_FOREGROUND_PALETTE.jewelPrimary);
    drawGlowOrb3D(
      studio,
      80,
      80,
      span,
      WHITE_RGB,
      jewelRgb,
      hexToRgbFloat("#0D7E58"),
      0.92,
    );
    return;
  }

  // vfx_push_glint
  const glintR = 46 - frame * 8;
  drawGlowOrb3D(
    studio,
    80,
    80,
    glintR,
    WHITE_RGB,
    hexToRgbFloat(RETRO_FOREGROUND_PALETTE.telegraphWarn),
    hexToRgbFloat("#FF8A2B"),
    0.94,
  );
}
