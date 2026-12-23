import type { PearlLetter } from "../../../sim/index.js";
import { RETRO_FOREGROUND_PALETTE } from "../palette.js";
import {
  hexToRgbFloat,
  drawCapsule3D,
  drawEllipsoid3D,
  drawSoftShadow,
  drawTorus3D,
  type Material3D,
  type StudioCanvas,
} from "../ray3d.js";
import type { SpriteId } from "../spriteManifest.js";
import { WHITE_RGB } from "./studioParts.js";

const PEARL_GLYPH_SEGMENTS: Readonly<
  Record<PearlLetter, readonly (readonly [number, number, number, number])[]>
> = {
  P: [
    [-0.42, -0.68, -0.42, 0.68],
    [-0.42, -0.68, 0.28, -0.68],
    [0.28, -0.68, 0.45, -0.35],
    [0.45, -0.35, 0.28, -0.02],
    [0.28, -0.02, -0.42, -0.02],
  ],
  E: [
    [-0.42, -0.68, -0.42, 0.68],
    [-0.42, -0.68, 0.44, -0.68],
    [-0.42, 0, 0.3, 0],
    [-0.42, 0.68, 0.44, 0.68],
  ],
  A: [
    [0, -0.7, -0.48, 0.68],
    [0, -0.7, 0.48, 0.68],
    [-0.28, 0.18, 0.28, 0.18],
  ],
  R: [
    [-0.42, -0.68, -0.42, 0.68],
    [-0.42, -0.68, 0.28, -0.68],
    [0.28, -0.68, 0.44, -0.35],
    [0.44, -0.35, 0.26, -0.02],
    [0.26, -0.02, -0.42, -0.02],
    [0.02, -0.02, 0.46, 0.68],
  ],
  L: [
    [-0.38, -0.68, -0.38, 0.68],
    [-0.38, 0.68, 0.44, 0.68],
  ],
};

/** Bonus drifters and the PEARL letters. */
export function paintDrifter(
  studio: StudioCanvas,
  spriteId: SpriteId,
  frame: number,
): void {
  const pulse = frame === 0 ? 0 : 2;
  drawSoftShadow(studio, 83, 86, 56, 56, 0.3);

  if (spriteId === "drifter_freeze") {
    const iceBase = hexToRgbFloat("#8CF5FF");
    const iceDeep = hexToRgbFloat("#1A7CB8");
    const rotZ = frame * 0.14;
    // Sculpted 3D 6-branch snowflake inside translucent ice orb
    for (let i = 0; i < 3; i += 1) {
      const a = (i * Math.PI) / 3 + rotZ;
      const dx = Math.cos(a) * 34;
      const dy = Math.sin(a) * 34;
      drawCapsule3D(studio, {
        p0: [80 - dx, 80 - dy, 0],
        p1: [80 + dx, 80 + dy, 0],
        r0: 4.5,
        r1: 4.5,
        material: {
          base: WHITE_RGB,
          deep: iceBase,
          emissive: [0.18, 0.32, 0.38],
          specular: 1.0,
        },
      });
    }
    drawEllipsoid3D(studio, {
      cx: 80,
      cy: 80,
      cz: 0,
      rx: 56 + pulse,
      ry: 56 + pulse,
      rz: 56 + pulse,
      translucent: true,
      material: {
        base: iceBase,
        deep: iceDeep,
        rim: WHITE_RGB,
        rimPower: 2.6,
        rimStrength: 0.78,
        specular: 1.15,
        shininess: 120,
        opacity: 0.56,
      },
    });
    return;
  }

  if (spriteId === "drifter_invis") {
    const violetBase = hexToRgbFloat("#DFB5FF");
    const violetDeep = hexToRgbFloat("#4D1E96");
    drawTorus3D(studio, {
      cx: 80,
      cy: 80,
      cz: 0,
      majorRadius: 34 + pulse,
      minorRadius: 6.5,
      rotX: 0.72,
      rotY: frame * 0.5,
      material: {
        base: WHITE_RGB,
        deep: violetBase,
        emissive: [0.22, 0.14, 0.34],
        specular: 1.0,
      },
    });
    drawEllipsoid3D(studio, {
      cx: 80,
      cy: 80,
      cz: 0,
      rx: 56 + pulse,
      ry: 56 + pulse,
      rz: 56 + pulse,
      translucent: true,
      material: {
        base: violetBase,
        deep: violetDeep,
        rim: WHITE_RGB,
        rimPower: 2.5,
        rimStrength: 0.76,
        specular: 1.12,
        shininess: 115,
        opacity: 0.54,
      },
    });
    return;
  }

  // PEARL drifter orbs
  const letter = spriteId.slice(-1).toUpperCase() as PearlLetter;
  const pearlGold = hexToRgbFloat(RETRO_FOREGROUND_PALETTE.pearlGold);
  const pearlDeep = hexToRgbFloat("#A8660C");
  drawEllipsoid3D(studio, {
    cx: 80,
    cy: 80,
    cz: -4,
    rx: 56 + pulse,
    ry: 56 + pulse,
    rz: 54 + pulse,
    material: {
      base: pearlGold,
      deep: pearlDeep,
      rim: WHITE_RGB,
      rimStrength: 0.5,
      specular: 1.05,
      shininess: 100,
      metallic: 0.35,
    },
  });

  const letterMat: Material3D = {
    base: hexToRgbFloat("#2C1606"),
    deep: hexToRgbFloat("#120802"),
    rim: pearlGold,
    rimStrength: 0.35,
    specular: 0.75,
    shininess: 70,
  };
  for (const [x0, y0, x1, y1] of PEARL_GLYPH_SEGMENTS[letter]) {
    drawCapsule3D(studio, {
      p0: [80 + x0 * 34, 80 + y0 * 34, 48],
      p1: [80 + x1 * 34, 80 + y1 * 34, 48],
      r0: 6.2,
      r1: 6.2,
      material: letterMat,
    });
  }
}
