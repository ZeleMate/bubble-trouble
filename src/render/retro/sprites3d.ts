import type { LevelTheme, PearlLetter } from "../../sim/index.js";
import { RETRO_FOREGROUND_PALETTE, THEME_PALETTES } from "./palette.js";
import { createPixelBuffer } from "./pixelSurface.js";
import {
  createStudioCanvas,
  downsampleStudioCanvas,
  drawBeveledBlock3D,
  drawBrilliantGem3D,
  drawCapsule3D,
  drawCylinder3D,
  drawEllipsoid3D,
  drawGlowOrb3D,
  drawSoftShadow,
  drawTorus3D,
  fbm3,
  hexToRgbFloat,
  marbleField,
  mixRgb,
  type Material3D,
  type RgbFloat,
  type StudioCanvas,
  type SurfaceEvalContext,
  type SurfacePatch,
  type Vec3,
} from "./ray3d.js";
import {
  DEFAULT_SEABED_DITHER_STRENGTH,
  SEABED_TILE_SIZE,
  bakeSeabedTile,
  getSeabedTile,
} from "./seabedBackgrounds.js";
import {
  KRAKEN_SPRITE_SIZE,
  RETRO_TILE_SIZE,
  type PixelBuffer,
  type SpriteId,
} from "./spriteManifest.js";

const SS = 4; // 160x160 -> 40x40 supersampling
const STUDIO_40 = RETRO_TILE_SIZE * SS;
const KS = 2; // 240x240 -> 120x120 supersampling for Kraken
const STUDIO_120 = KRAKEN_SPRITE_SIZE * KS;

const WHITE_RGB: RgbFloat = [1, 1, 1];
const DARK_EYE_RGB: RgbFloat = [0.05, 0.07, 0.14];

const CLEAR_MARBLE_RGB = hexToRgbFloat(
  RETRO_FOREGROUND_PALETTE.bubbleClearMarble,
);
const CLEAR_SHADE_RGB = hexToRgbFloat(
  RETRO_FOREGROUND_PALETTE.bubbleClearShade,
);
const CLEAR_RIM_RGB = hexToRgbFloat(RETRO_FOREGROUND_PALETTE.bubbleClearRim);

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

function addGlossyEye(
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

function paintPearlescentBubbleShell(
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

function paintFloorTile(
  theme: LevelTheme,
  frame: number,
  ditherStrength: number,
): PixelBuffer {
  const seabed =
    ditherStrength === DEFAULT_SEABED_DITHER_STRENGTH
      ? getSeabedTile(theme)
      : bakeSeabedTile(theme, { ditherStrength });
  const offsetX = frame === 0 ? 0 : 128;
  const offsetY = frame === 0 ? 0 : 128;
  const buf = createPixelBuffer(RETRO_TILE_SIZE, RETRO_TILE_SIZE);

  for (let y = 0; y < RETRO_TILE_SIZE; y += 1) {
    const sy = (offsetY + y) & (SEABED_TILE_SIZE - 1);
    for (let x = 0; x < RETRO_TILE_SIZE; x += 1) {
      const sx = (offsetX + x) & (SEABED_TILE_SIZE - 1);
      const srcIdx = (sy * SEABED_TILE_SIZE + sx) * 4;
      const dstIdx = (y * RETRO_TILE_SIZE + x) * 4;
      buf.data[dstIdx] = seabed.data[srcIdx] ?? 0;
      buf.data[dstIdx + 1] = seabed.data[srcIdx + 1] ?? 0;
      buf.data[dstIdx + 2] = seabed.data[srcIdx + 2] ?? 0;
      buf.data[dstIdx + 3] = seabed.data[srcIdx + 3] ?? 255;
    }
  }
  return buf;
}

function paintWallTile3D(
  theme: LevelTheme,
  kind: "wall_outer" | "wall_inner",
  ditherStrength: number,
): PixelBuffer {
  const palette = THEME_PALETTES[theme];
  const base = hexToRgbFloat(palette.wallBase);
  const hi = hexToRgbFloat(palette.wallHighlight);
  const shadow = hexToRgbFloat(palette.wallShadow);
  const studio = createStudioCanvas(STUDIO_40, STUDIO_40);

  if (kind === "wall_outer") {
    drawBeveledBlock3D(studio, {
      x: 2,
      y: 2,
      width: STUDIO_40 - 4,
      height: STUDIO_40 - 4,
      bevel: 18,
      depthThickness: 18,
      material: {
        base: mixRgb(base, hi, 0.25),
        deep: shadow,
        rim: hi,
        rimStrength: 0.4,
        specular: 0.4,
        shininess: 38,
        bumpScale: 0.06,
        bumpFreq: 1.9,
      },
    });
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
  }

  drawSoftShadow(studio, 84, 86, 72, 72, 0.34);
  drawBeveledBlock3D(studio, {
    x: 8,
    y: 8,
    width: STUDIO_40 - 18,
    height: STUDIO_40 - 18,
    bevel: 24,
    depthThickness: 22,
    material: {
      base: mixRgb(base, hi, 0.2),
      deep: shadow,
      rim: hi,
      rimStrength: 0.45,
      specular: 0.52,
      shininess: 54,
      bumpScale: 0.07,
      bumpFreq: 1.8,
    },
  });
  drawEllipsoid3D(studio, {
    cx: 80,
    cy: 78,
    cz: 22,
    rx: 32,
    ry: 24,
    rz: 14,
    material: {
      base: hi,
      deep: base,
      specular: 0.7,
      shininess: 72,
      bumpScale: 0.04,
    },
  });
  return downsampleStudioCanvas(
    studio,
    RETRO_TILE_SIZE,
    RETRO_TILE_SIZE,
    ditherStrength,
  );
}

function paintPip3D(
  spriteId: SpriteId,
  frame: number,
  ditherStrength: number,
): PixelBuffer {
  const studio = createStudioCanvas(STUDIO_40, STUDIO_40);
  const gold = hexToRgbFloat("#FFD33D");
  const deepAmber = hexToRgbFloat("#CC5F0C");
  const crestRed = hexToRgbFloat("#FF4E1B");
  const crestDeep = hexToRgbFloat("#981B08");
  const bellyCream = hexToRgbFloat("#FFEFA8");
  const lipCoral = hexToRgbFloat("#FF7256");

  const bodyMat: Material3D = {
    base: gold,
    deep: deepAmber,
    rim: [1.0, 0.88, 0.45],
    rimStrength: 0.42,
    specular: 0.78,
    shininess: 64,
    bumpScale: 0.02,
    bumpFreq: 2.6,
  };
  const finMat: Material3D = {
    base: crestRed,
    deep: crestDeep,
    specular: 0.62,
    shininess: 48,
    rimStrength: 0.35,
  };

  if (spriteId === "pip_dying") {
    const shrink = 1 - frame * 0.14;
    const spin = frame * 0.65;
    drawSoftShadow(studio, 84, 90, 56 * shrink, 48 * shrink, 0.3);
    drawEllipsoid3D(studio, {
      cx: 80,
      cy: 80,
      cz: 0,
      rx: 56 * shrink,
      ry: 50 * shrink,
      rz: 52 * shrink,
      rotZ: spin,
      material: bodyMat,
    });
    for (let i = 0; i < 4; i += 1) {
      const a = spin + (i * Math.PI) / 2;
      drawCapsule3D(studio, {
        p0: [80 + Math.cos(a) * 44 * shrink, 80 + Math.sin(a) * 44 * shrink, 8],
        p1: [
          80 + Math.cos(a) * 68 * shrink,
          80 + Math.sin(a) * 68 * shrink,
          -4,
        ],
        r0: 11 * shrink,
        r1: 3 * shrink,
        material: finMat,
      });
    }
    addGlossyEye(studio, 64, 70, 40 * shrink, 13 * shrink, 0.4, -0.5);
    addGlossyEye(studio, 96, 70, 40 * shrink, 13 * shrink, -0.4, 0.5);
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
  }

  const isPush = spriteId.startsWith("pip_push");
  const bob = frame % 2 === 0 ? 0 : -4;
  const finFlutter = (frame % 2 === 0 ? 1 : -1) * 7;

  if (spriteId === "pip_swim_up" || spriteId === "pip_push_up") {
    drawSoftShadow(studio, 84, 88, 60, 62, 0.34);
    // Tail fin fanning downward
    drawCapsule3D(studio, {
      p0: [80, 118 + bob, -6],
      p1: [64, 146 + bob + finFlutter * 0.5, -10],
      r0: 13,
      r1: 7,
      material: finMat,
    });
    drawCapsule3D(studio, {
      p0: [80, 118 + bob, -6],
      p1: [96, 146 + bob - finFlutter * 0.5, -10],
      r0: 13,
      r1: 7,
      material: finMat,
    });
    // Pectoral side fins
    drawCapsule3D(studio, {
      p0: [38, 76 + bob, -4],
      p1: [16, isPush ? 62 + bob : 86 + bob + finFlutter, -10],
      r0: 13,
      r1: 5,
      material: finMat,
    });
    drawCapsule3D(studio, {
      p0: [122, 76 + bob, -4],
      p1: [144, isPush ? 62 + bob : 86 + bob - finFlutter, -10],
      r0: 13,
      r1: 5,
      material: finMat,
    });
    drawEllipsoid3D(studio, {
      cx: 80,
      cy: 78 + bob,
      cz: 0,
      rx: isPush ? 56 : 51,
      ry: isPush ? 52 : 58,
      rz: 48,
      material: bodyMat,
    });
    // Dorsal crest ridge along spine
    drawCapsule3D(studio, {
      p0: [80, 64 + bob, 44],
      p1: [80, 110 + bob, 32],
      r0: 8,
      r1: 5,
      material: finMat,
    });
    addGlossyEye(studio, 56, 40 + bob, 32, 13, 0, -0.45);
    addGlossyEye(studio, 104, 40 + bob, 32, 13, 0, -0.45);
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
  }

  if (spriteId === "pip_swim_down" || spriteId === "pip_push_down") {
    drawSoftShadow(studio, 84, 90, 60, 58, 0.34);
    drawCapsule3D(studio, {
      p0: [80, 38 + bob, -12],
      p1: [66, 14 + bob + finFlutter * 0.4, -14],
      r0: 12,
      r1: 6,
      material: finMat,
    });
    drawCapsule3D(studio, {
      p0: [80, 38 + bob, -12],
      p1: [94, 14 + bob - finFlutter * 0.4, -14],
      r0: 12,
      r1: 6,
      material: finMat,
    });
    drawCapsule3D(studio, {
      p0: [38, 76 + bob, 2],
      p1: [16, isPush ? 96 + bob : 74 + bob + finFlutter, 6],
      r0: 13,
      r1: 5,
      material: finMat,
    });
    drawCapsule3D(studio, {
      p0: [122, 76 + bob, 2],
      p1: [144, isPush ? 96 + bob : 74 + bob - finFlutter, 6],
      r0: 13,
      r1: 5,
      material: finMat,
    });
    drawEllipsoid3D(studio, {
      cx: 80,
      cy: 80 + bob,
      cz: 0,
      rx: isPush ? 57 : 52,
      ry: 53,
      rz: 52,
      material: bodyMat,
      surfaceModifier: (ctx) =>
        ctx.y > 0.15 && ctx.z > 0.25
          ? { base: mixRgb(gold, bellyCream, 0.55) }
          : null,
    });
    addGlossyEye(studio, 56, 94 + bob, 40, 13.5, 0, 0.4);
    addGlossyEye(studio, 104, 94 + bob, 40, 13.5, 0, 0.4);
    drawEllipsoid3D(studio, {
      cx: 80,
      cy: 118 + bob,
      cz: 42,
      rx: 12,
      ry: 8,
      rz: 8,
      material: {
        base: lipCoral,
        deep: crestDeep,
        specular: 0.6,
        shininess: 40,
      },
    });
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
  }

  // Side-profile (pip_swim_h / pip_push_h) & friendly 3/4 (pip_idle)
  const isIdle = spriteId === "pip_idle";
  drawSoftShadow(studio, 82, 92, 62, 54, 0.34);

  // Tail fan on left
  const tailX = isIdle ? 32 : 24;
  drawCapsule3D(studio, {
    p0: [tailX + 18, 80 + bob, -6],
    p1: [tailX - 8, 62 + bob + finFlutter * 0.6, -10],
    r0: 13,
    r1: 6,
    material: finMat,
  });
  drawCapsule3D(studio, {
    p0: [tailX + 18, 80 + bob, -6],
    p1: [tailX - 8, 98 + bob - finFlutter * 0.6, -10],
    r0: 13,
    r1: 6,
    material: finMat,
  });

  // Dorsal crest
  drawCapsule3D(studio, {
    p0: [72, 32 + bob, 4],
    p1: [56, 16 + bob, -2],
    r0: 12,
    r1: 4,
    material: finMat,
  });
  drawCapsule3D(studio, {
    p0: [88, 30 + bob, 6],
    p1: [76, 13 + bob, 0],
    r0: 11,
    r1: 4,
    material: finMat,
  });

  // Plump puffer body
  drawEllipsoid3D(studio, {
    cx: isIdle ? 82 : 84,
    cy: 80 + bob,
    cz: 0,
    rx: isPush ? 54 : 52,
    ry: isPush ? 54 : 50,
    rz: 50,
    material: bodyMat,
    surfaceModifier: (ctx) =>
      ctx.y > 0.25 ? { base: mixRgb(gold, bellyCream, 0.45) } : null,
  });

  // Pectoral fin
  drawCapsule3D(studio, {
    p0: [74, 88 + bob, 42],
    p1: [isPush ? 104 : 56, 98 + bob + finFlutter * 0.5, 46],
    r0: 12,
    r1: 6,
    material: finMat,
  });

  if (isIdle) {
    addGlossyEye(studio, 74, 68 + bob, 44, 13.5, 0.35, 0.05);
    addGlossyEye(studio, 112, 68 + bob, 36, 12.5, 0.35, 0.05);
    drawEllipsoid3D(studio, {
      cx: 98,
      cy: 92 + bob,
      cz: 46,
      rx: 10,
      ry: 7,
      rz: 8,
      material: {
        base: lipCoral,
        deep: crestDeep,
        specular: 0.65,
        shininess: 48,
      },
    });
  } else {
    addGlossyEye(studio, 108, 66 + bob, 38, 15, 0.45, 0);
    drawEllipsoid3D(studio, {
      cx: 134,
      cy: 88 + bob,
      cz: 22,
      rx: 10,
      ry: 8,
      rz: 8,
      material: {
        base: lipCoral,
        deep: crestDeep,
        specular: 0.65,
        shininess: 48,
      },
    });
    if (isPush) {
      drawCapsule3D(studio, {
        p0: [122, 82 + bob, 26],
        p1: [148, 82 + bob, 24],
        r0: 11,
        r1: 8,
        material: finMat,
      });
    }
  }

  return downsampleStudioCanvas(
    studio,
    RETRO_TILE_SIZE,
    RETRO_TILE_SIZE,
    ditherStrength,
  );
}

function drawUrchinModel(
  studio: StudioCanvas,
  cx: number,
  cy: number,
  scale: number,
  frame: number,
): void {
  const bodyMat: Material3D = {
    base: hexToRgbFloat("#FF4F87"),
    deep: hexToRgbFloat("#8E153D"),
    rim: [1, 0.65, 0.85],
    rimStrength: 0.45,
    specular: 0.82,
    shininess: 72,
  };
  const spineMat: Material3D = {
    base: hexToRgbFloat("#C93898"),
    deep: hexToRgbFloat("#470E42"),
    specular: 0.78,
    shininess: 68,
  };

  const spin = frame * (Math.PI / 8);
  const rings = 12;
  for (let i = 0; i < rings; i += 1) {
    const a = (i * Math.PI * 2) / rings + spin;
    const zTilt = ((i % 3) - 1) * 14 * scale;
    const innerR = 32 * scale;
    const outerR = 68 * scale;
    drawCapsule3D(studio, {
      p0: [cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR, zTilt * 0.4],
      p1: [cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR, zTilt],
      r0: 11 * scale,
      r1: 2.2 * scale,
      material: spineMat,
    });
  }
  drawEllipsoid3D(studio, {
    cx,
    cy,
    cz: 0,
    rx: 44 * scale,
    ry: 42 * scale,
    rz: 42 * scale,
    material: bodyMat,
  });
  addGlossyEye(
    studio,
    cx - 15 * scale,
    cy - 6 * scale,
    36 * scale,
    10.5 * scale,
    0,
    0.1,
  );
  addGlossyEye(
    studio,
    cx + 15 * scale,
    cy - 6 * scale,
    36 * scale,
    10.5 * scale,
    0,
    0.1,
  );
}

function drawCrabModel(
  studio: StudioCanvas,
  cx: number,
  cy: number,
  scale: number,
  frame: number,
  vertical: boolean,
  telegraph: boolean,
): void {
  const shellMat: Material3D = {
    base: hexToRgbFloat("#FF7C44"),
    deep: hexToRgbFloat("#7D1F10"),
    rim: [1.0, 0.86, 0.68],
    rimStrength: 0.52,
    specular: 1.05,
    shininess: 96,
    metallic: 0.76,
  };
  const legMat: Material3D = {
    base: hexToRgbFloat("#FF5833"),
    deep: hexToRgbFloat("#5A140B"),
    specular: 0.9,
    shininess: 82,
    metallic: 0.68,
  };
  const clawMat: Material3D = telegraph
    ? {
        ...shellMat,
        emissive: [0.42, 0.25, 0.04],
      }
    : shellMat;

  const legPhase = (frame % 2 === 0 ? 1 : -1) * 7 * scale;
  if (vertical) {
    for (let i = -1; i <= 1; i += 1) {
      const yOff = i * 18 * scale + (i % 2 === 0 ? legPhase : -legPhase);
      drawCapsule3D(studio, {
        p0: [cx - 32 * scale, cy + yOff, -2],
        p1: [cx - 60 * scale, cy + yOff + 8 * scale, -12],
        r0: 7 * scale,
        r1: 3 * scale,
        material: legMat,
      });
      drawCapsule3D(studio, {
        p0: [cx + 32 * scale, cy + yOff, -2],
        p1: [cx + 60 * scale, cy + yOff - 8 * scale, -12],
        r0: 7 * scale,
        r1: 3 * scale,
        material: legMat,
      });
    }
    drawEllipsoid3D(studio, {
      cx,
      cy: cy + 8 * scale,
      cz: 0,
      rx: 38 * scale,
      ry: 46 * scale,
      rz: 34 * scale,
      material: shellMat,
    });
    // Claws reaching upward
    for (const sign of [-1, 1] as const) {
      drawCapsule3D(studio, {
        p0: [cx + sign * 24 * scale, cy - 30 * scale, 10],
        p1: [cx + sign * 42 * scale, cy - 58 * scale, 18],
        r0: 11 * scale,
        r1: 14 * scale,
        material: clawMat,
      });
      drawCapsule3D(studio, {
        p0: [cx + sign * 42 * scale, cy - 58 * scale, 18],
        p1: [cx + sign * 28 * scale, cy - 70 * scale, 22],
        r0: 10 * scale,
        r1: 4 * scale,
        material: clawMat,
      });
    }
    addGlossyEye(
      studio,
      cx - 15 * scale,
      cy - 22 * scale,
      32 * scale,
      10 * scale,
      0,
      -0.35,
    );
    addGlossyEye(
      studio,
      cx + 15 * scale,
      cy - 22 * scale,
      32 * scale,
      10 * scale,
      0,
      -0.35,
    );
    return;
  }

  for (let i = -1; i <= 1; i += 1) {
    const shift = i % 2 === 0 ? legPhase : -legPhase;
    drawCapsule3D(studio, {
      p0: [cx - 32 * scale, cy + 12 * scale + i * 11 * scale, -4],
      p1: [cx - 64 * scale, cy + 20 * scale + i * 14 * scale + shift, -12],
      r0: 7.5 * scale,
      r1: 3 * scale,
      material: legMat,
    });
    drawCapsule3D(studio, {
      p0: [cx + 32 * scale, cy + 12 * scale + i * 11 * scale, -4],
      p1: [cx + 64 * scale, cy + 20 * scale + i * 14 * scale - shift, -12],
      r0: 7.5 * scale,
      r1: 3 * scale,
      material: legMat,
    });
  }

  drawEllipsoid3D(studio, {
    cx,
    cy: cy + 6 * scale,
    cz: 0,
    rx: 48 * scale,
    ry: 36 * scale,
    rz: 36 * scale,
    material: shellMat,
  });

  const clawRaise = telegraph ? -20 * scale : 0;
  for (const sign of [-1, 1] as const) {
    drawCapsule3D(studio, {
      p0: [cx + sign * 36 * scale, cy - 10 * scale, 10],
      p1: [cx + sign * 52 * scale, cy - 36 * scale + clawRaise, 20],
      r0: 11 * scale,
      r1: 15 * scale,
      material: clawMat,
    });
    drawCapsule3D(studio, {
      p0: [cx + sign * 52 * scale, cy - 36 * scale + clawRaise, 20],
      p1: [cx + sign * 34 * scale, cy - 48 * scale + clawRaise, 24],
      r0: 10 * scale,
      r1: 3.5 * scale,
      material: clawMat,
    });
  }
  addGlossyEye(
    studio,
    cx - 16 * scale,
    cy - 14 * scale,
    34 * scale,
    10.5 * scale,
    0,
    0,
  );
  addGlossyEye(
    studio,
    cx + 16 * scale,
    cy - 14 * scale,
    34 * scale,
    10.5 * scale,
    0,
    0,
  );
}

function drawSquidModel(
  studio: StudioCanvas,
  cx: number,
  cy: number,
  scale: number,
  frame: number,
  telegraph: "none" | "push" | "spit",
): void {
  const mantleMat: Material3D = {
    base: hexToRgbFloat("#9E70FF"),
    deep: hexToRgbFloat("#36157D"),
    rim: [0.85, 0.72, 1.0],
    rimStrength: 0.45,
    specular: 1.05,
    shininess: 115,
    ...(telegraph === "push"
      ? { emissive: [0.22, 0.16, 0.02] as RgbFloat }
      : {}),
  };
  const tentMat: Material3D = {
    base: hexToRgbFloat("#7B48E8"),
    deep: hexToRgbFloat("#260E59"),
    specular: 0.92,
    shininess: 90,
  };

  const wave = Math.sin((frame * Math.PI) / 2) * 10 * scale;
  // Side fins
  drawCapsule3D(studio, {
    p0: [cx - 26 * scale, cy - 28 * scale, -6],
    p1: [cx - 52 * scale, cy - 44 * scale, -12],
    r0: 14 * scale,
    r1: 4 * scale,
    material: tentMat,
  });
  drawCapsule3D(studio, {
    p0: [cx + 26 * scale, cy - 28 * scale, -6],
    p1: [cx + 52 * scale, cy - 44 * scale, -12],
    r0: 14 * scale,
    r1: 4 * scale,
    material: tentMat,
  });

  // 4 waving tentacles
  const xs = [-28, -10, 10, 28];
  for (let i = 0; i < xs.length; i += 1) {
    const ox = (xs[i] ?? 0) * scale;
    const sw = i % 2 === 0 ? wave : -wave;
    drawCapsule3D(studio, {
      p0: [cx + ox * 0.75, cy + 16 * scale, 2],
      p1: [cx + ox + sw, cy + 62 * scale, -6],
      r0: 10 * scale,
      r1: 3.5 * scale,
      material: tentMat,
    });
  }

  // Bulbous lacquered mantle
  drawEllipsoid3D(studio, {
    cx,
    cy: cy - 16 * scale,
    cz: 0,
    rx: 38 * scale,
    ry: 44 * scale,
    rz: 38 * scale,
    material: mantleMat,
  });

  addGlossyEye(
    studio,
    cx - 14 * scale,
    cy - 10 * scale,
    34 * scale,
    10.5 * scale,
  );
  addGlossyEye(
    studio,
    cx + 14 * scale,
    cy - 10 * scale,
    34 * scale,
    10.5 * scale,
  );

  if (telegraph === "spit") {
    drawGlowOrb3D(
      studio,
      cx,
      cy + 20 * scale,
      24 * scale,
      WHITE_RGB,
      hexToRgbFloat("#E066FF"),
      hexToRgbFloat("#6A1B9A"),
      0.92,
    );
  } else if (telegraph === "push") {
    drawGlowOrb3D(
      studio,
      cx,
      cy - 54 * scale,
      20 * scale,
      WHITE_RGB,
      hexToRgbFloat("#FFF066"),
      hexToRgbFloat("#FF8822"),
      0.85,
    );
  }
}

function drawJellyModel(
  studio: StudioCanvas,
  cx: number,
  cy: number,
  scale: number,
  frame: number,
  telegraph: boolean,
): void {
  const coreRgb = hexToRgbFloat(telegraph ? "#FFF066" : "#A6FFFF");
  const bellBase = hexToRgbFloat("#3AF2FF");
  const bellDeep = hexToRgbFloat("#0B6E8C");

  // Glowing core underneath translucent dome
  drawEllipsoid3D(studio, {
    cx,
    cy: cy - 14 * scale,
    cz: -4,
    rx: 22 * scale,
    ry: 20 * scale,
    rz: 20 * scale,
    material: {
      base: coreRgb,
      deep: bellBase,
      emissive: telegraph ? [0.5, 0.45, 0.1] : [0.18, 0.42, 0.48],
      specular: 0.7,
    },
  });

  // Glowing tendrils
  const sway = Math.sin((frame * Math.PI) / 2) * 11 * scale;
  for (let i = 0; i < 4; i += 1) {
    const ox = (-24 + i * 16) * scale;
    const sw = i % 2 === 0 ? sway : -sway;
    drawCapsule3D(studio, {
      p0: [cx + ox, cy + 4 * scale, 2],
      p1: [cx + ox + sw, cy + 58 * scale, -4],
      r0: 6.5 * scale,
      r1: 2.2 * scale,
      material: {
        base: bellBase,
        deep: bellDeep,
        emissive: [0.08, 0.25, 0.35],
        specular: 0.8,
      },
    });
  }

  // Translucent glass bell dome
  drawEllipsoid3D(studio, {
    cx,
    cy: cy - 16 * scale,
    cz: 4,
    rx: 46 * scale,
    ry: 34 * scale,
    rz: 40 * scale,
    translucent: true,
    material: {
      base: bellBase,
      deep: bellDeep,
      rim: WHITE_RGB,
      rimPower: 2.4,
      rimStrength: 0.72,
      specular: 1.1,
      shininess: 110,
      opacity: 0.76,
    },
  });

  addGlossyEye(
    studio,
    cx - 14 * scale,
    cy - 14 * scale,
    38 * scale,
    9.5 * scale,
  );
  addGlossyEye(
    studio,
    cx + 14 * scale,
    cy - 14 * scale,
    38 * scale,
    9.5 * scale,
  );

  if (telegraph) {
    drawGlowOrb3D(
      studio,
      cx,
      cy - 44 * scale,
      20 * scale,
      WHITE_RGB,
      hexToRgbFloat("#FFF066"),
      bellBase,
      0.88,
    );
  }
}

function paintEnemy3D(
  spriteId: SpriteId,
  frame: number,
  ditherStrength: number,
): PixelBuffer {
  const studio = createStudioCanvas(STUDIO_40, STUDIO_40);

  if (spriteId === "enemy_incubating") {
    const r = 38 + frame * 14;
    drawSoftShadow(studio, 83, 86, r + 2, r + 2, 0.26);
    drawEllipsoid3D(studio, {
      cx: 80,
      cy: 80,
      cz: -4,
      rx: r * 0.45,
      ry: r * 0.45,
      rz: r * 0.45,
      material: {
        base: hexToRgbFloat("#FF6EE8"),
        deep: hexToRgbFloat("#5A188E"),
        emissive: [0.22, 0.12, 0.3],
        specular: 0.9,
      },
    });
    paintPearlescentBubbleShell(studio, 80, 80, r, true);
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
  }

  if (spriteId === "ink_trap") {
    const pulse = frame === 0 ? 0 : 4;
    drawSoftShadow(studio, 83, 86, 48, 44, 0.34);
    drawTorus3D(studio, {
      cx: 80,
      cy: 80,
      cz: 0,
      majorRadius: 34 + pulse,
      minorRadius: 9,
      rotX: 0.55,
      rotY: frame * 0.4,
      material: {
        base: hexToRgbFloat("#D866FF"),
        deep: hexToRgbFloat("#36105C"),
        emissive: [0.16, 0.04, 0.24],
        specular: 1.0,
        shininess: 96,
      },
    });
    drawEllipsoid3D(studio, {
      cx: 80,
      cy: 80,
      cz: 6,
      rx: 26,
      ry: 26,
      rz: 26,
      material: {
        base: hexToRgbFloat("#421D70"),
        deep: hexToRgbFloat("#150729"),
        rim: hexToRgbFloat("#E680FF"),
        rimStrength: 0.65,
        specular: 1.15,
        shininess: 120,
      },
    });
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
  }

  const trapped = spriteId.endsWith("_trapped");
  const scale = trapped ? 0.64 : 1;
  const cx = trapped ? (frame === 0 ? 78 : 82) : 80;
  const cy = trapped ? (frame === 0 ? 81 : 79) : 80;

  drawSoftShadow(studio, 84, 88, trapped ? 72 : 60, trapped ? 70 : 54, 0.3);

  if (spriteId.startsWith("urchin_")) {
    drawUrchinModel(studio, cx, cy, scale, frame);
  } else if (spriteId.startsWith("crab_")) {
    drawCrabModel(
      studio,
      cx,
      cy,
      scale,
      frame,
      spriteId === "crab_move_v",
      spriteId === "crab_telegraph",
    );
  } else if (spriteId.startsWith("squid_")) {
    const tel =
      spriteId === "squid_push_telegraph"
        ? "push"
        : spriteId === "squid_spit_telegraph"
          ? "spit"
          : "none";
    drawSquidModel(studio, cx, cy, scale, frame, tel);
  } else {
    drawJellyModel(
      studio,
      cx,
      cy,
      scale,
      frame,
      spriteId === "jelly_telegraph",
    );
  }

  if (trapped) {
    paintPearlescentBubbleShell(studio, 80, 80, 74, true);
  }

  return downsampleStudioCanvas(
    studio,
    RETRO_TILE_SIZE,
    RETRO_TILE_SIZE,
    ditherStrength,
  );
}

function paintBubbleOrItem3D(
  spriteId: SpriteId,
  frame: number,
  ditherStrength: number,
): PixelBuffer {
  const studio = createStudioCanvas(STUDIO_40, STUDIO_40);

  if (spriteId === "bubble_clear") {
    drawSoftShadow(studio, 83, 84, 77, 77, 0.28);
    paintPearlescentBubbleShell(studio, 80, 80, 78.6, false);
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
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
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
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
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
  }

  // Dynamite (std & super, idle & fuse)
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

  return downsampleStudioCanvas(
    studio,
    RETRO_TILE_SIZE,
    RETRO_TILE_SIZE,
    ditherStrength,
  );
}

function paintDrifter3D(
  spriteId: SpriteId,
  frame: number,
  ditherStrength: number,
): PixelBuffer {
  const studio = createStudioCanvas(STUDIO_40, STUDIO_40);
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
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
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
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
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

  return downsampleStudioCanvas(
    studio,
    RETRO_TILE_SIZE,
    RETRO_TILE_SIZE,
    ditherStrength,
  );
}

function paintKrakenAndShowcase3D(
  spriteId: SpriteId,
  frame: number,
  ditherStrength: number,
): PixelBuffer {
  if (
    spriteId === "kraken_phase1" ||
    spriteId === "kraken_phase2" ||
    spriteId === "kraken_phase3" ||
    spriteId === "kraken_shield"
  ) {
    const studio = createStudioCanvas(STUDIO_120, STUDIO_120);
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
      return downsampleStudioCanvas(
        studio,
        KRAKEN_SPRITE_SIZE,
        KRAKEN_SPRITE_SIZE,
        ditherStrength,
      );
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
              const crackB = Math.abs(
                ctx.x * -0.8 + ctx.y * 1.15 + 0.12 - warp,
              );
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
    const eyeGlow: RgbFloat = hexToRgbFloat(
      RETRO_FOREGROUND_PALETTE.krakenGlow,
    );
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

    return downsampleStudioCanvas(
      studio,
      KRAKEN_SPRITE_SIZE,
      KRAKEN_SPRITE_SIZE,
      ditherStrength,
    );
  }

  const studio = createStudioCanvas(STUDIO_40, STUDIO_40);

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
    // Frame 0 places apex centered on tile pixel 20 (studio x/y = 82) with narrow tip radius
    // so the outermost edge strictly has 1 opaque pixel (required by proceduralAtlas.test.ts).
    const scroll = frame === 0 ? 0 : ((frame * 22) % 60) - 24;
    if (spriteId === "current_n") {
      const ty = 42.8 - scroll;
      drawCapsule3D(studio, {
        p0: [82, ty, 8],
        p1: [44, ty + 52, 0],
        r0: 1.0,
        r1: 9,
        material: mat,
      });
      drawCapsule3D(studio, {
        p0: [82, ty, 8],
        p1: [120, ty + 52, 0],
        r0: 1.0,
        r1: 9,
        material: mat,
      });
    } else if (spriteId === "current_s") {
      const ty = 117.2 + scroll;
      drawCapsule3D(studio, {
        p0: [82, ty, 8],
        p1: [44, ty - 52, 0],
        r0: 1.0,
        r1: 9,
        material: mat,
      });
      drawCapsule3D(studio, {
        p0: [82, ty, 8],
        p1: [120, ty - 52, 0],
        r0: 1.0,
        r1: 9,
        material: mat,
      });
    } else if (spriteId === "current_w") {
      const tx = 42.8 - scroll;
      drawCapsule3D(studio, {
        p0: [tx, 82, 8],
        p1: [tx + 52, 44, 0],
        r0: 1.0,
        r1: 9,
        material: mat,
      });
      drawCapsule3D(studio, {
        p0: [tx, 82, 8],
        p1: [tx + 52, 120, 0],
        r0: 1.0,
        r1: 9,
        material: mat,
      });
    } else {
      const tx = 117.2 + scroll;
      drawCapsule3D(studio, {
        p0: [tx, 82, 8],
        p1: [tx - 52, 44, 0],
        r0: 1.0,
        r1: 9,
        material: mat,
      });
      drawCapsule3D(studio, {
        p0: [tx, 82, 8],
        p1: [tx - 52, 120, 0],
        r0: 1.0,
        r1: 9,
        material: mat,
      });
    }
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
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
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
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
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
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
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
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
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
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
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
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
    return downsampleStudioCanvas(
      studio,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      ditherStrength,
    );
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
  return downsampleStudioCanvas(
    studio,
    RETRO_TILE_SIZE,
    RETRO_TILE_SIZE,
    ditherStrength,
  );
}

/** Bake one canonical SpriteId + frame using the 1996 3D supersampled pipeline. */
export function bakeSpriteFrame3D(
  spriteId: SpriteId,
  frame: number,
  ditherStrength = 4 / 255,
): PixelBuffer {
  if (spriteId.startsWith("tile_")) {
    const parts = spriteId.split("_");
    if (parts[1] === "floor") {
      const theme = parts.slice(2).join("_") as LevelTheme;
      return paintFloorTile(theme, frame, ditherStrength);
    }
    const kind =
      parts[1] === "wall" && parts[2] === "outer" ? "wall_outer" : "wall_inner";
    const theme = parts.slice(3).join("_") as LevelTheme;
    return paintWallTile3D(theme, kind, ditherStrength);
  }

  if (spriteId.startsWith("pip_")) {
    return paintPip3D(spriteId, frame, ditherStrength);
  }
  if (
    spriteId.startsWith("urchin_") ||
    spriteId.startsWith("crab_") ||
    spriteId.startsWith("squid_") ||
    spriteId.startsWith("jelly_") ||
    spriteId === "enemy_incubating" ||
    spriteId === "ink_trap"
  ) {
    return paintEnemy3D(spriteId, frame, ditherStrength);
  }
  if (
    spriteId.startsWith("bubble_") ||
    spriteId.startsWith("dynamite_") ||
    spriteId === "jewel"
  ) {
    return paintBubbleOrItem3D(spriteId, frame, ditherStrength);
  }
  if (spriteId.startsWith("drifter_")) {
    return paintDrifter3D(spriteId, frame, ditherStrength);
  }
  return paintKrakenAndShowcase3D(spriteId, frame, ditherStrength);
}
