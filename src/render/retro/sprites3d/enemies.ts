import {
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
import {
  WHITE_RGB,
  addGlossyEye,
  paintPearlescentBubbleShell,
} from "./studioParts.js";

/** Enemies in every state, and the ink traps of the squid. */
export function paintEnemy(
  studio: StudioCanvas,
  spriteId: SpriteId,
  frame: number,
): void {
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
    return;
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
    return;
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
