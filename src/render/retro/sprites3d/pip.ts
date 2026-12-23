import {
  hexToRgbFloat,
  mixRgb,
  drawCapsule3D,
  drawEllipsoid3D,
  drawSoftShadow,
  type Material3D,
  type StudioCanvas,
} from "../ray3d.js";
import type { SpriteId } from "../spriteManifest.js";
import { addGlossyEye } from "./studioParts.js";

/** Pip, facing right wherever a side is drawn. */
export function paintPip(
  studio: StudioCanvas,
  spriteId: SpriteId,
  frame: number,
): void {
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
    return;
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
    return;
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
    return;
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
}
