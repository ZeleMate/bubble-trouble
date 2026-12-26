import { RETRO_FOREGROUND_PALETTE, hexToRgba } from "../palette.js";
import {
  createStudioCanvas,
  downsampleStudioCanvas,
  drawCapsule3D,
  drawEllipsoid3D,
  drawGlowOrb3D,
  hexToRgbFloat,
  type Material3D,
} from "../ray3d.js";
import type { PixelBuffer } from "../spriteManifest.js";
import { HUD_EDGE_COLOR } from "./markerGlyphs.js";

type HudOrbVariant = "active" | "shielded" | "empty";

const cachedHealthBars = new Map<string, PixelBuffer>();
const cachedHpOrbs = new Map<HudOrbVariant, PixelBuffer>();

/** Return a cached 14×14 3D Phong-shaded Kraken HP orb. */
function getHudKrakenHpOrb(variant: HudOrbVariant): PixelBuffer {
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

/** Darken or tint the soft pixels around a shape, so that it stands out. */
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
