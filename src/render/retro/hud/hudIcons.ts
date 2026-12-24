import { RETRO_FOREGROUND_PALETTE, hexToRgba } from "../palette.js";
import {
  createStudioCanvas,
  downsampleStudioCanvas,
  drawCapsule3D,
  drawEllipsoid3D,
  drawGlowOrb3D,
  drawSoftShadow,
  hexToRgbFloat,
  mixRgb,
  type Material3D,
  type RgbFloat,
} from "../ray3d.js";
import type { PixelBuffer } from "../spriteManifest.js";
import { HUD_EDGE_COLOR } from "./markerGlyphs.js";

export type HudOrbVariant = "active" | "shielded" | "empty";

let cachedPipIcon: PixelBuffer | null = null;
const cachedKrakenIcons = new Map<boolean, PixelBuffer>();
const cachedHealthBars = new Map<string, PixelBuffer>();
const cachedHpOrbs = new Map<HudOrbVariant, PixelBuffer>();

/** Return the cached 28×28 mini 3D Phong-shaded Pip icon for the HUD Lives slot. */
export function getHudPipIcon(): PixelBuffer {
  if (cachedPipIcon !== null) {
    return cachedPipIcon;
  }

  const size = 28;
  const ss = 4;
  const studio = createStudioCanvas(size * ss, size * ss); // 112x112
  const gold = hexToRgbFloat("#FFD33D");
  const deepAmber = hexToRgbFloat("#CC5F0C");
  const bellyCream = hexToRgbFloat("#FFEFA8");
  const finRed = hexToRgbFloat("#FF4E1B");
  const finDeep = hexToRgbFloat("#981B08");
  const lipCoral = hexToRgbFloat("#FF7256");
  const white: RgbFloat = [1, 1, 1];
  const darkPupil: RgbFloat = [0.05, 0.07, 0.14];

  const bodyMat: Material3D = {
    base: gold,
    deep: deepAmber,
    rim: [1.0, 0.9, 0.48],
    rimStrength: 0.45,
    specular: 0.82,
    shininess: 68,
  };
  const finMat: Material3D = {
    base: finRed,
    deep: finDeep,
    specular: 0.65,
    shininess: 48,
    rimStrength: 0.35,
  };

  drawSoftShadow(studio, 58, 66, 44, 38, 0.34);

  // Tail fins
  drawCapsule3D(studio, {
    p0: [34, 56, -4],
    p1: [14, 42, -8],
    r0: 10,
    r1: 4.5,
    material: finMat,
  });
  drawCapsule3D(studio, {
    p0: [34, 56, -4],
    p1: [14, 70, -8],
    r0: 10,
    r1: 4.5,
    material: finMat,
  });

  // Dorsal crest
  drawCapsule3D(studio, {
    p0: [50, 24, 4],
    p1: [38, 10, -2],
    r0: 9,
    r1: 3,
    material: finMat,
  });
  drawCapsule3D(studio, {
    p0: [62, 22, 5],
    p1: [53, 9, 0],
    r0: 8.5,
    r1: 3,
    material: finMat,
  });

  // Plump puffer body
  drawEllipsoid3D(studio, {
    cx: 58,
    cy: 57,
    cz: 0,
    rx: 38,
    ry: 35,
    rz: 36,
    material: bodyMat,
    surfaceModifier: (ctx) =>
      ctx.y > 0.25 ? { base: mixRgb(gold, bellyCream, 0.45) } : null,
  });

  // Pectoral fin
  drawCapsule3D(studio, {
    p0: [52, 64, 30],
    p1: [38, 72, 34],
    r0: 8.5,
    r1: 4.5,
    material: finMat,
  });

  // Glossy 3/4 eyes
  for (const [ex, ey, ez, er] of [
    [52, 48, 32, 9.5],
    [80, 48, 26, 8.8],
  ] as const) {
    drawEllipsoid3D(studio, {
      cx: ex,
      cy: ey,
      cz: ez,
      rx: er,
      ry: er * 1.08,
      rz: er,
      material: {
        base: white,
        deep: [0.78, 0.84, 0.94],
        specular: 0.95,
        shininess: 90,
      },
    });
    drawEllipsoid3D(studio, {
      cx: ex + er * 0.14,
      cy: ey,
      cz: ez + er * 0.66,
      rx: er * 0.56,
      ry: er * 0.6,
      rz: er * 0.52,
      material: {
        base: darkPupil,
        deep: [0.02, 0.03, 0.06],
        specular: 1.1,
        shininess: 140,
      },
    });
  }

  // Coral smile lip
  drawEllipsoid3D(studio, {
    cx: 69,
    cy: 66,
    cz: 33,
    rx: 7.5,
    ry: 5,
    rz: 6,
    material: {
      base: lipCoral,
      deep: finDeep,
      specular: 0.65,
      shininess: 48,
    },
  });

  cachedPipIcon = downsampleStudioCanvas(studio, size, size, 3 / 255);
  return cachedPipIcon;
}

/** Return the cached 26×26 mini 3D Phong-shaded Abyssal Kraken icon. */
export function getHudKrakenIcon(shielded: boolean): PixelBuffer {
  const existing = cachedKrakenIcons.get(shielded);
  if (existing !== undefined) {
    return existing;
  }

  const size = 26;
  const ss = 4;
  const studio = createStudioCanvas(size * ss, size * ss); // 104x104
  const bodyMat: Material3D = {
    // Lighter than the Arena Kraken, which would vanish on the dark HUD strip.
    base: hexToRgbFloat("#A8468A"),
    deep: hexToRgbFloat("#4A1840"),
    rim: hexToRgbFloat(
      shielded ? RETRO_FOREGROUND_PALETTE.freezeCyan : "#FF9AD2",
    ),
    rimStrength: shielded ? 0.92 : 0.8,
    specular: 0.85,
    shininess: 78,
  };
  const armorMat: Material3D = {
    base: hexToRgbFloat(RETRO_FOREGROUND_PALETTE.krakenArmor),
    deep: hexToRgbFloat("#471710"),
    rim: hexToRgbFloat(
      shielded ? RETRO_FOREGROUND_PALETTE.freezeCyan : "#FF9B70",
    ),
    rimStrength: shielded ? 0.78 : 0.45,
    specular: 1.0,
    shininess: 96,
    metallic: 0.68,
  };

  drawSoftShadow(studio, 52, 58, 40, 36, 0.36);

  // Tiny curved tentacles
  for (let t = 0; t < 4; t += 1) {
    const tx = 24 + t * 18.5;
    drawCapsule3D(studio, {
      p0: [tx, 64, -2],
      p1: [tx + (t < 2 ? -4 : 4), 92, -10],
      r0: 7,
      r1: 3,
      material: bodyMat,
    });
  }

  // Mantle
  drawEllipsoid3D(studio, {
    cx: 52,
    cy: 46,
    cz: 0,
    rx: 34,
    ry: 28,
    rz: 28,
    material: bodyMat,
  });

  // Armor crest
  drawEllipsoid3D(studio, {
    cx: 52,
    cy: 34,
    cz: 10,
    rx: 26,
    ry: 15,
    rz: 20,
    material: armorMat,
  });

  // Molten amber eyes (or frost-tinted rim when shielded)
  const eyeGlow = hexToRgbFloat(RETRO_FOREGROUND_PALETTE.krakenGlow);
  for (const sign of [-1, 1] as const) {
    drawEllipsoid3D(studio, {
      cx: 52 + sign * 13,
      cy: 49,
      cz: 23,
      rx: 6.5,
      ry: 5.5,
      rz: 5.5,
      rotZ: sign * -0.22,
      material: {
        base: hexToRgbFloat("#FFF066"),
        deep: eyeGlow,
        emissive: [0.45, 0.2, 0.04],
        specular: 1.0,
        shininess: 110,
      },
    });
  }

  const baked = downsampleStudioCanvas(studio, size, size, 3 / 255);
  const result = shielded
    ? addCrispRimEdge(baked, RETRO_FOREGROUND_PALETTE.freezeCyan)
    : baked;
  cachedKrakenIcons.set(shielded, result);
  return result;
}

/** Return a cached 14×14 3D Phong-shaded Kraken HP orb. */
export function getHudKrakenHpOrb(variant: HudOrbVariant): PixelBuffer {
  const existing = cachedHpOrbs.get(variant);
  if (existing !== undefined) {
    return existing;
  }

  const size = 14;
  const ss = 4;
  const studio = createStudioCanvas(size * ss, size * ss); // 56x56

  if (variant === "active") {
    drawGlowOrb3D(
      studio,
      28,
      28,
      25,
      hexToRgbFloat("#FFF066"),
      hexToRgbFloat("#FF7838"),
      hexToRgbFloat("#8A1A08"),
      0.45,
    );
    drawEllipsoid3D(studio, {
      cx: 28,
      cy: 28,
      cz: 0,
      rx: 20,
      ry: 20,
      rz: 20,
      material: {
        base: hexToRgbFloat("#FF9436"),
        deep: hexToRgbFloat("#9E2210"),
        rim: hexToRgbFloat("#FFF066"),
        rimStrength: 0.72,
        emissive: [0.35, 0.14, 0.02],
        specular: 1.1,
        shininess: 100,
      },
    });
  } else if (variant === "shielded") {
    drawGlowOrb3D(
      studio,
      28,
      28,
      25,
      hexToRgbFloat("#FFFFFF"),
      hexToRgbFloat(RETRO_FOREGROUND_PALETTE.freezeCyan),
      hexToRgbFloat("#0F4A78"),
      0.45,
    );
    drawEllipsoid3D(studio, {
      cx: 28,
      cy: 28,
      cz: 0,
      rx: 20,
      ry: 20,
      rz: 20,
      material: {
        base: hexToRgbFloat(RETRO_FOREGROUND_PALETTE.freezeCyan),
        deep: hexToRgbFloat("#10548A"),
        rim: [1, 1, 1],
        rimStrength: 0.75,
        emissive: [0.12, 0.34, 0.42],
        specular: 1.15,
        shininess: 110,
      },
    });
  } else {
    drawEllipsoid3D(studio, {
      cx: 28,
      cy: 28,
      cz: 0,
      rx: 19,
      ry: 19,
      rz: 19,
      material: {
        base: hexToRgbFloat("#1D233D"),
        deep: hexToRgbFloat("#0C1020"),
        rim: hexToRgbFloat("#364572"),
        rimStrength: 0.28,
        specular: 0.35,
        shininess: 32,
      },
    });
  }

  const baked = addCrispRimEdge(
    downsampleStudioCanvas(studio, size, size, 2 / 255),
    HUD_EDGE_COLOR,
  );
  cachedHpOrbs.set(variant, baked);
  return baked;
}

/** Pixels between the sockets of the health bar under the Abyssal Kraken. */
const HEALTH_SOCKET_STEP = 15;
const KRAKEN_HEALTH_BAR_HEIGHT = 18;

/** Return the cached health bar under the Abyssal Kraken: ember gems in a carved basalt setting. */
export function getKrakenHealthBar(
  hp: number,
  maxHp: number,
  shielded: boolean,
): PixelBuffer {
  const sockets = Math.max(1, maxHp);
  const key = `${String(hp)}/${String(sockets)}/${String(shielded)}`;
  const existing = cachedHealthBars.get(key);
  if (existing !== undefined) {
    return existing;
  }

  const ss = 4;
  const width = sockets * HEALTH_SOCKET_STEP + 17;
  const height = KRAKEN_HEALTH_BAR_HEIGHT;
  const studio = createStudioCanvas(width * ss, height * ss);
  const midY = (height * ss) / 2;
  const stone: Material3D = {
    base: hexToRgbFloat("#5A4262"),
    deep: hexToRgbFloat("#1A1024"),
    rim: hexToRgbFloat(
      shielded ? RETRO_FOREGROUND_PALETTE.freezeCyan : "#C88CB0",
    ),
    rimStrength: 0.5,
    specular: 0.8,
    shininess: 60,
  };
  // Horn tips at both ends echo the crown on its head.
  for (const [root, tip] of [
    [34, 5],
    [width * ss - 34, width * ss - 5],
  ] as const) {
    drawCapsule3D(studio, {
      p0: [root, midY, 0],
      p1: [tip, midY - 24, 0],
      r0: 14,
      r1: 3,
      material: {
        base: hexToRgbFloat("#D8C4A4"),
        deep: hexToRgbFloat("#5C4634"),
        specular: 0.8,
        shininess: 60,
      },
    });
  }
  drawCapsule3D(studio, {
    p0: [46, midY, 0],
    p1: [width * ss - 46, midY, 0],
    r0: 26,
    r1: 26,
    material: stone,
  });
  const bar = downsampleStudioCanvas(studio, width, height, 3 / 255);
  const result = addCrispRimEdge(bar, HUD_EDGE_COLOR);
  for (let i = 0; i < sockets; i += 1) {
    const orb = getHudKrakenHpOrb(
      i < hp ? (shielded ? "shielded" : "active") : "empty",
    );
    stampBuffer(result, orb, 9 + i * HEALTH_SOCKET_STEP, 2);
  }
  cachedHealthBars.set(key, result);
  return result;
}

/** Copy the solid pixels of `source` onto `target`. */
function stampBuffer(
  target: PixelBuffer,
  source: PixelBuffer,
  left: number,
  top: number,
): void {
  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      const from = (y * source.width + x) * 4;
      const to = ((y + top) * target.width + x + left) * 4;
      const alpha = (source.data[from + 3] ?? 0) / 255;
      if (alpha === 0) continue;
      for (let c = 0; c < 3; c += 1) {
        target.data[to + c] = Math.round(
          (source.data[from + c] ?? 0) * alpha +
            (target.data[to + c] ?? 0) * (1 - alpha),
        );
      }
      target.data[to + 3] = Math.max(
        target.data[to + 3] ?? 0,
        source.data[from + 3] ?? 0,
      );
    }
  }
}

/** Darken or tint the soft pixels around a shape, so that it stands out from the strip. */
function addCrispRimEdge(buf: PixelBuffer, edgeHex: string): PixelBuffer {
  const [er, eg, eb] = hexToRgba(edgeHex, 255);
  const copy = new Uint8ClampedArray(buf.data);
  const { width, height, data } = buf;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      if ((data[idx + 3] ?? 0) >= 64) {
        continue;
      }
      const hasOpaqueNeighbor =
        (x > 0 && (data[idx - 4 + 3] ?? 0) >= 120) ||
        (x + 1 < width && (data[idx + 4 + 3] ?? 0) >= 120) ||
        (y > 0 && (data[(y - 1) * width * 4 + x * 4 + 3] ?? 0) >= 120) ||
        (y + 1 < height && (data[(y + 1) * width * 4 + x * 4 + 3] ?? 0) >= 120);
      if (hasOpaqueNeighbor) {
        copy[idx] = er;
        copy[idx + 1] = eg;
        copy[idx + 2] = eb;
        copy[idx + 3] = 210;
      }
    }
  }

  return {
    kind: "pixel_buffer",
    width,
    height,
    data: copy,
  };
}
