import type { LevelTheme, PearlLetter } from "../../sim/index.js";
import {
  RETRO_FOREGROUND_PALETTE,
  THEME_PALETTES,
  hexToRgba,
  type RgbaColor,
} from "./palette.js";
import {
  applyBayerDither,
  applyOutlineAndShadow,
  blitBuffer,
  createPixelBuffer,
  drawLine,
  drawPattern,
  fillEllipse,
  fillRect,
  strokeEllipse,
} from "./pixelSurface.js";
import {
  KRAKEN_SPRITE_SIZE,
  RETRO_TILE_SIZE,
  SPRITE_DEFINITIONS,
  SPRITE_IDS,
  normalizeFrameIndex,
  type PixelBuffer,
  type SpriteAtlas,
  type SpriteFrame,
  type SpriteId,
} from "./spriteManifest.js";

const OUTLINE = hexToRgba(RETRO_FOREGROUND_PALETTE.outline);
const SHADOW = hexToRgba(RETRO_FOREGROUND_PALETTE.shadow, 130);
const WHITE = hexToRgba("#FFFFFF");

const PEARL_GLYPHS: Readonly<Record<PearlLetter, readonly string[]>> = {
  P: ["XXXX.", "X...X", "XXXX.", "X....", "X...."],
  E: ["XXXXX", "X....", "XXXX.", "X....", "XXXXX"],
  A: [".XXX.", "X...X", "XXXXX", "X...X", "X...X"],
  R: ["XXXX.", "X...X", "XXXX.", "X..X.", "X...X"],
  L: ["X....", "X....", "X....", "X....", "XXXXX"],
};

function finishActorSprite(buf: PixelBuffer): PixelBuffer {
  applyOutlineAndShadow(buf, OUTLINE, SHADOW);
  return buf;
}

function paintFloorTile(theme: LevelTheme, frame: number): PixelBuffer {
  const palette = THEME_PALETTES[theme];
  const primary = hexToRgba(palette.floorPrimary);
  const alt = hexToRgba(palette.floorAlt);
  const buf = createPixelBuffer(RETRO_TILE_SIZE, RETRO_TILE_SIZE);

  applyBayerDither(
    buf,
    0,
    0,
    RETRO_TILE_SIZE,
    RETRO_TILE_SIZE,
    primary,
    alt,
    frame === 0 ? 0.3 : 0.5,
  );

  const speck = hexToRgba(palette.wallShadow, 110);
  const offset = frame * 9;
  fillRect(buf, (6 + offset) % 36, 7, 2, 2, speck);
  fillRect(buf, (25 + offset) % 36, 28, 3, 2, speck);

  if (palette.floorGlint !== null) {
    const glint = hexToRgba(palette.floorGlint, frame === 0 ? 185 : 230);
    fillRect(buf, frame === 0 ? 11 : 26, 12, 2, 2, glint);
    fillRect(buf, frame === 0 ? 28 : 14, 30, 2, 2, glint);
  }
  return buf;
}

function paintWallTile(
  theme: LevelTheme,
  kind: "wall_outer" | "wall_inner",
): PixelBuffer {
  const palette = THEME_PALETTES[theme];
  const base = hexToRgba(palette.wallBase);
  const highlight = hexToRgba(palette.wallHighlight);
  const shadow = hexToRgba(palette.wallShadow);
  const buf = createPixelBuffer(RETRO_TILE_SIZE, RETRO_TILE_SIZE);

  if (kind === "wall_outer") {
    applyBayerDither(
      buf,
      0,
      0,
      RETRO_TILE_SIZE,
      RETRO_TILE_SIZE,
      base,
      shadow,
      0.25,
    );
    fillRect(buf, 0, 0, RETRO_TILE_SIZE, 4, highlight);
    fillRect(buf, 0, 0, 4, RETRO_TILE_SIZE, highlight);
    fillRect(buf, 0, 36, RETRO_TILE_SIZE, 4, shadow);
    fillRect(buf, 36, 0, 4, RETRO_TILE_SIZE, shadow);
    fillRect(buf, 6, 8, 28, 2, hexToRgba(palette.wallHighlight, 130));
    fillRect(buf, 8, 19, 24, 2, shadow);
    fillRect(buf, 19, 10, 2, 20, shadow);
    return buf;
  }

  applyBayerDither(buf, 2, 2, 36, 36, base, shadow, 0.3);
  fillRect(buf, 2, 2, 36, 3, highlight);
  fillRect(buf, 2, 2, 3, 36, highlight);
  fillRect(buf, 2, 35, 36, 3, shadow);
  fillRect(buf, 35, 2, 3, 36, shadow);
  fillEllipse(buf, 20, 19, 8, 6, highlight);
  fillEllipse(buf, 20, 19, 5, 4, base);
  applyOutlineAndShadow(buf, OUTLINE, SHADOW);
  return buf;
}

function paintPipSprite(spriteId: SpriteId, frame: number): PixelBuffer {
  const buf = createPixelBuffer(RETRO_TILE_SIZE, RETRO_TILE_SIZE);
  const gold = hexToRgba(RETRO_FOREGROUND_PALETTE.pipPrimary);
  const trim = hexToRgba(RETRO_FOREGROUND_PALETTE.pipTrim);
  const cheek = hexToRgba("#FFB347");
  const dark = OUTLINE;

  if (spriteId === "pip_dying") {
    const radius = Math.max(4, 13 - frame * 2);
    fillEllipse(buf, 20, 20, radius, radius, frame % 2 === 0 ? gold : trim);
    drawLine(buf, 12 + frame, 12, 28 - frame, 28, dark);
    drawLine(buf, 28 - frame, 12, 12 + frame, 28, dark);
    return finishActorSprite(buf);
  }

  const bob = frame % 2 === 0 ? 0 : -1;
  const rx = spriteId.startsWith("pip_push") ? 14 : 13;
  const ry = spriteId.startsWith("pip_push") ? 11 : 13;

  // Tail & dorsal fins
  if (spriteId === "pip_swim_up" || spriteId === "pip_push_up") {
    fillRect(buf, 16, 31 + bob, 8, 4, trim);
  } else if (spriteId === "pip_swim_down" || spriteId === "pip_push_down") {
    fillRect(buf, 16, 5 + bob, 8, 4, trim);
  } else {
    const finSpread = frame % 2 === 0 ? 0 : 1;
    fillRect(buf, 3, 16 + bob - finSpread, 5, 8 + finSpread, trim);
  }

  fillEllipse(buf, 20, 20 + bob, rx, ry, gold);
  fillEllipse(buf, 20, 24 + bob, rx - 4, ry - 6, trim);
  fillRect(buf, 14, 12 + bob, 5, 3, WHITE);

  // Subtle puffer spines
  fillRect(buf, 19, 5 + bob, 2, 3, trim);
  fillRect(buf, 19, 32 + bob, 2, 3, trim);

  if (spriteId === "pip_swim_up" || spriteId === "pip_push_up") {
    fillRect(buf, 12, 11 + bob, 4, 4, WHITE);
    fillRect(buf, 24, 11 + bob, 4, 4, WHITE);
    fillRect(buf, 13, 11 + bob, 3, 3, dark);
    fillRect(buf, 25, 11 + bob, 3, 3, dark);
  } else if (spriteId === "pip_swim_down" || spriteId === "pip_push_down") {
    fillRect(buf, 12, 21 + bob, 4, 4, WHITE);
    fillRect(buf, 24, 21 + bob, 4, 4, WHITE);
    fillRect(buf, 13, 22 + bob, 3, 3, dark);
    fillRect(buf, 25, 22 + bob, 3, 3, dark);
  } else {
    fillRect(buf, 22, 15 + bob, 5, 5, WHITE);
    fillRect(buf, 25, 16 + bob, 3, 3, dark);
    fillRect(buf, 26, 21 + bob, 4, 3, cheek);
    if (spriteId === "pip_push_h") {
      fillRect(buf, 31, 16 + bob, 4, 8, trim);
    }
  }

  return finishActorSprite(buf);
}

function paintTrappedShell(buf: PixelBuffer, frame: number): void {
  const shellRim = hexToRgba(RETRO_FOREGROUND_PALETTE.trappedShell, 210);
  const shellFill = hexToRgba(RETRO_FOREGROUND_PALETTE.bubbleClear, 75);
  fillEllipse(buf, 20, 20, 16, 16, shellFill);
  strokeEllipse(buf, 20, 20, 16, 16, 2, shellRim);
  fillRect(buf, 11 + frame, 10, 4, 2, WHITE);
}

function paintEnemySprite(spriteId: SpriteId, frame: number): PixelBuffer {
  const buf = createPixelBuffer(RETRO_TILE_SIZE, RETRO_TILE_SIZE);

  if (spriteId === "enemy_incubating") {
    const r = 6 + frame * 3;
    fillEllipse(
      buf,
      20,
      20,
      r,
      r,
      hexToRgba(RETRO_FOREGROUND_PALETTE.incubatingShell, 190),
    );
    strokeEllipse(buf, 20, 20, r, r, 2, WHITE);
    return finishActorSprite(buf);
  }

  if (spriteId === "ink_trap") {
    const core = hexToRgba(RETRO_FOREGROUND_PALETTE.inkTrapCore);
    const ring = hexToRgba(RETRO_FOREGROUND_PALETTE.inkTrapPrimary);
    fillEllipse(buf, 20, 20, 9, 9, ring);
    fillEllipse(buf, 20, 20, 5, 5, core);
    fillRect(buf, 16 + frame * 4, 15, 3, 2, WHITE);
    return finishActorSprite(buf);
  }

  const trapped = spriteId.endsWith("_trapped");
  const bob = frame % 2 === 0 ? 0 : -1;

  if (spriteId.startsWith("urchin_")) {
    const body = hexToRgba(RETRO_FOREGROUND_PALETTE.urchinPrimary);
    const deep = hexToRgba(RETRO_FOREGROUND_PALETTE.urchinDeep);
    const spikeReach = 13 + (frame % 2);
    for (let i = 0; i < 8; i += 1) {
      const ang = (i * Math.PI) / 4 + (frame * Math.PI) / 16;
      drawLine(
        buf,
        20,
        20,
        20 + Math.cos(ang) * spikeReach,
        20 + Math.sin(ang) * spikeReach,
        deep,
      );
    }
    fillEllipse(buf, 20, 20, 9, 9, body);
    fillRect(buf, 15, 17, 3, 4, WHITE);
    fillRect(buf, 22, 17, 3, 4, WHITE);
    fillRect(buf, 16, 18, 2, 3, OUTLINE);
    fillRect(buf, 23, 18, 2, 3, OUTLINE);
  } else if (spriteId.startsWith("crab_")) {
    const body = hexToRgba(RETRO_FOREGROUND_PALETTE.crabPrimary);
    const deep = hexToRgba(RETRO_FOREGROUND_PALETTE.crabDeep);
    const legShift = frame % 2 === 0 ? 0 : 2;
    if (spriteId === "crab_move_v") {
      fillRect(buf, 7, 19 + legShift, 4, 8, deep);
      fillRect(buf, 29, 21 - legShift, 4, 8, deep);
      fillEllipse(buf, 20, 21 + bob, 10, 10, body);
      fillRect(buf, 10, 9 + (frame % 2), 5, 6, body);
      fillRect(buf, 25, 9 + ((frame + 1) % 2), 5, 6, body);
    } else {
      fillRect(buf, 6, 22 + legShift, 4, 6, deep);
      fillRect(buf, 30, 24 - legShift, 4, 6, deep);
      fillEllipse(buf, 20, 21 + bob, 11, 9, body);
      const clawY = spriteId === "crab_telegraph" ? 7 - frame : 11 + bob;
      fillRect(buf, 7, clawY, 5, 6, body);
      fillRect(buf, 28, clawY, 5, 6, body);
    }
    fillRect(buf, 15, 17 + bob, 3, 4, WHITE);
    fillRect(buf, 22, 17 + bob, 3, 4, WHITE);
    fillRect(buf, 16, 18 + bob, 2, 3, OUTLINE);
    fillRect(buf, 23, 18 + bob, 2, 3, OUTLINE);
  } else if (spriteId.startsWith("squid_")) {
    const body = hexToRgba(RETRO_FOREGROUND_PALETTE.squidPrimary);
    const deep = hexToRgba(RETRO_FOREGROUND_PALETTE.squidDeep);
    fillEllipse(buf, 20, 16 + bob, 10, 10, body);
    const tentacleShift = frame % 2 === 0 ? 0 : 3;
    fillRect(buf, 12, 25 + tentacleShift, 3, 8, deep);
    fillRect(buf, 19, 26 - tentacleShift, 3, 8, deep);
    fillRect(buf, 25, 25 + tentacleShift, 3, 8, deep);
    fillRect(buf, 15, 15 + bob, 4, 4, WHITE);
    fillRect(buf, 22, 15 + bob, 4, 4, WHITE);
    if (spriteId === "squid_spit_telegraph") {
      fillEllipse(
        buf,
        20,
        24,
        4,
        4,
        hexToRgba(RETRO_FOREGROUND_PALETTE.inkTrapPrimary),
      );
    } else if (spriteId === "squid_push_telegraph") {
      fillRect(
        buf,
        14,
        8,
        12,
        3,
        hexToRgba(RETRO_FOREGROUND_PALETTE.telegraphWarn),
      );
    }
  } else {
    const body = hexToRgba(RETRO_FOREGROUND_PALETTE.jellyPrimary);
    const deep = hexToRgba(RETRO_FOREGROUND_PALETTE.jellyDeep);
    fillEllipse(buf, 20, 16 + bob, 11, 9, body);
    fillRect(buf, 11, 19 + bob, 18, 4, deep);
    const wave = frame % 2 === 0 ? 2 : -2;
    drawLine(buf, 13, 23, 12 + wave, 33, body);
    drawLine(buf, 20, 23, 20 - wave, 34, body);
    drawLine(buf, 27, 23, 28 + wave, 33, body);
    if (spriteId === "jelly_telegraph") {
      fillRect(
        buf,
        16,
        9,
        8,
        3,
        hexToRgba(RETRO_FOREGROUND_PALETTE.telegraphWarn),
      );
    }
    fillRect(buf, 15, 14 + bob, 3, 4, WHITE);
    fillRect(buf, 22, 14 + bob, 3, 4, WHITE);
  }

  if (trapped) {
    paintTrappedShell(buf, frame);
  }
  return finishActorSprite(buf);
}

function paintBubbleSprite(spriteId: SpriteId, frame: number): PixelBuffer {
  const buf = createPixelBuffer(RETRO_TILE_SIZE, RETRO_TILE_SIZE);

  if (spriteId === "bubble_clear") {
    const fill = hexToRgba(RETRO_FOREGROUND_PALETTE.bubbleClear, 150);
    const rim = hexToRgba(RETRO_FOREGROUND_PALETTE.bubbleClearHighlight);
    fillEllipse(buf, 20, 20, 18, 18, fill);
    strokeEllipse(buf, 20, 20, 18, 18, 2, rim);
    fillRect(buf, 11, 10, 5, 2, WHITE);
    fillRect(buf, 10, 12, 2, 4, WHITE);
    return finishActorSprite(buf);
  }

  if (
    spriteId === "bubble_bounce_1" ||
    spriteId === "bubble_bounce_2" ||
    spriteId === "bubble_bounce_3"
  ) {
    const primary =
      spriteId === "bubble_bounce_1"
        ? hexToRgba(RETRO_FOREGROUND_PALETTE.bubbleBounce1)
        : spriteId === "bubble_bounce_2"
          ? hexToRgba(RETRO_FOREGROUND_PALETTE.bubbleBounce2)
          : hexToRgba(RETRO_FOREGROUND_PALETTE.bubbleBounce3);
    const deep =
      spriteId === "bubble_bounce_1"
        ? hexToRgba(RETRO_FOREGROUND_PALETTE.bubbleBounce1Deep)
        : spriteId === "bubble_bounce_2"
          ? hexToRgba(RETRO_FOREGROUND_PALETTE.bubbleBounce2Deep)
          : hexToRgba(RETRO_FOREGROUND_PALETTE.bubbleBounce3Deep);

    fillEllipse(buf, 20, 20, 18, 18, primary);
    strokeEllipse(buf, 20, 20, 18, 18, 2, deep);
    fillEllipse(buf, 20, 20, 10, 10, hexToRgba("#0B1020", 110));
    fillRect(buf, 11, 10, 5, 2, WHITE);
    return finishActorSprite(buf);
  }

  if (spriteId === "jewel") {
    const primary = hexToRgba(RETRO_FOREGROUND_PALETTE.jewelPrimary);
    const deep = hexToRgba(RETRO_FOREGROUND_PALETTE.jewelDeep);
    for (let dy = -13; dy <= 13; dy += 1) {
      const halfW = Math.max(2, 13 - Math.abs(dy));
      fillRect(
        buf,
        20 - halfW,
        20 + dy,
        halfW * 2 + 1,
        1,
        dy > 0 ? deep : primary,
      );
    }
    fillRect(buf, 15, 14, 10, 8, WHITE);
    fillRect(buf, 16, 15, 8, 6, primary);
    const glintX = 12 + ((frame * 5) % 16);
    fillRect(buf, glintX, 10 + (frame % 2) * 3, 2, 2, WHITE);
    return finishActorSprite(buf);
  }

  const isSuper = spriteId.startsWith("dynamite_super");
  const isLit = spriteId.endsWith("_fuse");
  const body = hexToRgba(
    isSuper
      ? RETRO_FOREGROUND_PALETTE.dynamiteSuper
      : RETRO_FOREGROUND_PALETTE.dynamiteBody,
  );
  const dark = hexToRgba(RETRO_FOREGROUND_PALETTE.dynamiteDark);
  const spark = hexToRgba(RETRO_FOREGROUND_PALETTE.dynamiteSpark);

  fillRect(buf, 10, 13, 20, 17, body);
  fillRect(buf, 15, 13, 4, 17, dark);
  fillRect(buf, 22, 13, 4, 17, dark);
  fillRect(buf, 9, 18, 22, 4, WHITE);
  if (isSuper) {
    fillRect(buf, 18, 15, 4, 10, spark);
  }
  drawLine(buf, 20, 13, 24, 7, WHITE);
  if (isLit) {
    const sparkSize = 3 + (frame % 2);
    fillRect(buf, 23 + (frame % 2), 5, sparkSize, sparkSize, spark);
    fillRect(buf, 27, 6 - (frame % 2), 2, 2, WHITE);
  }
  return finishActorSprite(buf);
}

function paintDrifterSprite(spriteId: SpriteId, frame: number): PixelBuffer {
  const buf = createPixelBuffer(RETRO_TILE_SIZE, RETRO_TILE_SIZE);
  const shimmer = frame % 2 === 0 ? 0 : 1;

  if (spriteId === "drifter_freeze") {
    const cyan = hexToRgba(RETRO_FOREGROUND_PALETTE.freezeCyan);
    fillEllipse(
      buf,
      20,
      20,
      13,
      13,
      hexToRgba(RETRO_FOREGROUND_PALETTE.bubbleBounce1, 180),
    );
    strokeEllipse(buf, 20, 20, 13, 13, 2, cyan);
    drawLine(buf, 20, 11, 20, 29, WHITE);
    drawLine(buf, 11, 20, 29, 20, WHITE);
    drawLine(buf, 14 + shimmer, 14, 26 - shimmer, 26, cyan);
    drawLine(buf, 26 - shimmer, 14, 14 + shimmer, 26, cyan);
    return finishActorSprite(buf);
  }

  if (spriteId === "drifter_invis") {
    const violet = hexToRgba(RETRO_FOREGROUND_PALETTE.invisViolet);
    fillEllipse(
      buf,
      20,
      20,
      13,
      13,
      hexToRgba(RETRO_FOREGROUND_PALETTE.squidDeep, 180),
    );
    strokeEllipse(buf, 20, 20, 13, 13, 2, violet);
    strokeEllipse(buf, 20, 20, 7 + shimmer, 7 + shimmer, 2, WHITE);
    return finishActorSprite(buf);
  }

  const letterChar = spriteId.slice(-1).toUpperCase() as PearlLetter;
  const gold = hexToRgba(RETRO_FOREGROUND_PALETTE.pearlGold);
  const trim = hexToRgba(RETRO_FOREGROUND_PALETTE.pipTrim);
  fillEllipse(buf, 20, 20, 13, 13, gold);
  strokeEllipse(buf, 20, 20, 13, 13, 2, trim);
  drawPattern(buf, 15, 15, 2, PEARL_GLYPHS[letterChar], {
    X: OUTLINE,
  });
  fillRect(buf, 12 + shimmer, 10, 2, 2, WHITE);
  return finishActorSprite(buf);
}

function paintShowcaseOrVfxSprite(
  spriteId: SpriteId,
  frame: number,
): PixelBuffer {
  if (
    spriteId === "kraken_phase1" ||
    spriteId === "kraken_phase2" ||
    spriteId === "kraken_phase3" ||
    spriteId === "kraken_shield"
  ) {
    const buf = createPixelBuffer(KRAKEN_SPRITE_SIZE, KRAKEN_SPRITE_SIZE);
    const body = hexToRgba(RETRO_FOREGROUND_PALETTE.krakenBody);
    const armor = hexToRgba(RETRO_FOREGROUND_PALETTE.krakenArmor);
    const glow = hexToRgba(RETRO_FOREGROUND_PALETTE.krakenGlow);

    if (spriteId === "kraken_shield") {
      const cyan = hexToRgba(RETRO_FOREGROUND_PALETTE.freezeCyan, 190);
      strokeEllipse(buf, 60, 60, 52 - frame * 3, 52 - frame * 3, 4, cyan);
      return buf;
    }

    const pulse = (frame % 2) * 3;
    fillEllipse(buf, 60, 55 + pulse, 40, 32, body);
    fillEllipse(buf, 60, 48 + pulse, 30, 22, armor);
    for (let t = 0; t < 4; t += 1) {
      const tx = 25 + t * 22;
      fillRect(buf, tx, 80, 10, 26 + ((frame + t) % 2) * 5, body);
    }
    fillRect(buf, 42, 52 + pulse, 10, 8, glow);
    fillRect(buf, 68, 52 + pulse, 10, 8, glow);
    if (spriteId === "kraken_phase2" || spriteId === "kraken_phase3") {
      drawLine(buf, 42, 30, 58, 45, OUTLINE);
    }
    if (spriteId === "kraken_phase3") {
      drawLine(buf, 78, 30, 62, 45, glow);
    }
    applyOutlineAndShadow(buf, OUTLINE, SHADOW);
    return buf;
  }

  const buf = createPixelBuffer(RETRO_TILE_SIZE, RETRO_TILE_SIZE);

  if (spriteId.startsWith("current_")) {
    const arrow = hexToRgba(RETRO_FOREGROUND_PALETTE.currentArrow, 180);
    const shift = (frame * 6) % 20;
    if (spriteId === "current_n" || spriteId === "current_s") {
      const dir = spriteId === "current_n" ? -1 : 1;
      const cy = ((20 + dir * shift + 30) % 30) + 5;
      drawLine(buf, 12, cy - dir * 5, 20, cy, arrow);
      drawLine(buf, 28, cy - dir * 5, 20, cy, arrow);
    } else {
      const dir = spriteId === "current_w" ? -1 : 1;
      const cx = ((20 + dir * shift + 30) % 30) + 5;
      drawLine(buf, cx - dir * 5, 12, cx, 20, arrow);
      drawLine(buf, cx - dir * 5, 28, cx, 20, arrow);
    }
    return buf;
  }

  if (spriteId === "ammo_spawner") {
    const rim = hexToRgba(RETRO_FOREGROUND_PALETTE.krakenGlow);
    strokeEllipse(buf, 20, 20, 13, 13, 3, rim);
    fillEllipse(buf, 20, 20, 5 + frame, 5 + frame, WHITE);
    return buf;
  }

  if (spriteId === "kraken_tentacle_telegraph") {
    const warn = hexToRgba(RETRO_FOREGROUND_PALETTE.telegraphWarn, 200);
    strokeEllipse(buf, 20, 20, 14 - frame * 2, 14 - frame * 2, 2, warn);
    return buf;
  }

  if (spriteId === "kraken_tentacle_slam") {
    const body = hexToRgba(RETRO_FOREGROUND_PALETTE.krakenBody);
    fillEllipse(buf, 20, 20, 14 - frame, 14 - frame, body);
    return finishActorSprite(buf);
  }

  if (spriteId === "vfx_pop") {
    const ring = hexToRgba(RETRO_FOREGROUND_PALETTE.bubbleClearHighlight);
    strokeEllipse(buf, 20, 20, 6 + frame * 4, 6 + frame * 4, 2, ring);
    return buf;
  }

  if (spriteId === "vfx_blast_core" || spriteId === "vfx_blast_arm") {
    const core = hexToRgba(RETRO_FOREGROUND_PALETTE.blastCore);
    const mid = hexToRgba(RETRO_FOREGROUND_PALETTE.blastMid);
    const outer = hexToRgba(RETRO_FOREGROUND_PALETTE.blastOuter);
    const radius = Math.max(5, 17 - frame * 3);
    fillEllipse(buf, 20, 20, radius, radius, outer);
    fillEllipse(
      buf,
      20,
      20,
      Math.max(3, radius - 4),
      Math.max(3, radius - 4),
      mid,
    );
    if (spriteId === "vfx_blast_core") {
      fillEllipse(
        buf,
        20,
        20,
        Math.max(2, radius - 8),
        Math.max(2, radius - 8),
        core,
      );
    }
    return buf;
  }

  if (spriteId === "vfx_jewel_fusion") {
    const jewel = hexToRgba(RETRO_FOREGROUND_PALETTE.jewelPrimary);
    const span = 8 + frame * 3;
    drawLine(buf, 20 - span, 20, 20 + span, 20, WHITE);
    drawLine(buf, 20, 20 - span, 20, 20 + span, WHITE);
    strokeEllipse(buf, 20, 20, span, span, 2, jewel);
    return buf;
  }

  // vfx_push_glint
  const spark = hexToRgba(RETRO_FOREGROUND_PALETTE.telegraphWarn);
  fillRect(buf, 17 - frame, 12, 6 + frame * 2, 16, spark);
  fillRect(buf, 12, 17 - frame, 16, 6 + frame * 2, WHITE);
  return buf;
}

function paintSpriteFrame(spriteId: SpriteId, frame: number): PixelBuffer {
  if (spriteId.startsWith("tile_")) {
    const parts = spriteId.split("_");
    if (parts[1] === "floor") {
      const theme = parts.slice(2).join("_") as LevelTheme;
      return paintFloorTile(theme, frame);
    }
    const kind =
      parts[1] === "wall" && parts[2] === "outer" ? "wall_outer" : "wall_inner";
    const theme = parts.slice(3).join("_") as LevelTheme;
    return paintWallTile(theme, kind);
  }

  if (spriteId.startsWith("pip_")) {
    return paintPipSprite(spriteId, frame);
  }
  if (
    spriteId.startsWith("urchin_") ||
    spriteId.startsWith("crab_") ||
    spriteId.startsWith("squid_") ||
    spriteId.startsWith("jelly_") ||
    spriteId === "enemy_incubating" ||
    spriteId === "ink_trap"
  ) {
    return paintEnemySprite(spriteId, frame);
  }
  if (
    spriteId.startsWith("bubble_") ||
    spriteId.startsWith("dynamite_") ||
    spriteId === "jewel"
  ) {
    return paintBubbleSprite(spriteId, frame);
  }
  if (spriteId.startsWith("drifter_")) {
    return paintDrifterSprite(spriteId, frame);
  }
  return paintShowcaseOrVfxSprite(spriteId, frame);
}

interface PackedSlot {
  readonly sx: number;
  readonly sy: number;
  readonly sw: number;
  readonly sh: number;
}

/**
 * Boot-baked procedural 1996 pixel sprite atlas across all canonical SpriteIds.
 * Runs synchronously in pure Node or Browser without external image assets.
 */
export class ProceduralSpriteAtlas implements SpriteAtlas {
  readonly tileSize = RETRO_TILE_SIZE;
  readonly sheetBuffer: PixelBuffer;
  private readonly slots = new Map<SpriteId, readonly PackedSlot[]>();

  constructor() {
    const sheetWidth = 600;
    const rawFrames: {
      readonly spriteId: SpriteId;
      readonly frameIdx: number;
      readonly buf: PixelBuffer;
    }[] = [];

    for (const spriteId of SPRITE_IDS) {
      const def = SPRITE_DEFINITIONS[spriteId];
      for (let f = 0; f < def.frameCount; f += 1) {
        rawFrames.push({
          spriteId,
          frameIdx: f,
          buf: paintSpriteFrame(spriteId, f),
        });
      }
    }

    let cursorX = 0;
    let cursorY = 0;
    let rowHeight = 0;
    const placements = new Map<SpriteId, PackedSlot[]>();

    for (const item of rawFrames) {
      if (cursorX + item.buf.width > sheetWidth) {
        cursorX = 0;
        cursorY += rowHeight;
        rowHeight = 0;
      }
      const slot: PackedSlot = {
        sx: cursorX,
        sy: cursorY,
        sw: item.buf.width,
        sh: item.buf.height,
      };
      const existing = placements.get(item.spriteId) ?? [];
      existing.push(slot);
      placements.set(item.spriteId, existing);

      cursorX += item.buf.width;
      rowHeight = Math.max(rowHeight, item.buf.height);
    }

    const sheetHeight = Math.max(RETRO_TILE_SIZE, cursorY + rowHeight);
    this.sheetBuffer = createPixelBuffer(sheetWidth, sheetHeight);

    for (const item of rawFrames) {
      const slot = placements.get(item.spriteId)?.[item.frameIdx];
      if (slot !== undefined) {
        blitBuffer(this.sheetBuffer, slot.sx, slot.sy, item.buf);
      }
    }

    for (const [spriteId, list] of placements.entries()) {
      this.slots.set(spriteId, list);
    }
  }

  getFrameCount(spriteId: SpriteId): number {
    return SPRITE_DEFINITIONS[spriteId].frameCount;
  }

  getFrame(spriteId: SpriteId, frameIndex: number): SpriteFrame {
    const frames = this.slots.get(spriteId);
    const count = this.getFrameCount(spriteId);
    const normalized = normalizeFrameIndex(frameIndex, count);
    const slot = frames?.[normalized];
    const def = SPRITE_DEFINITIONS[spriteId];
    if (slot === undefined) {
      return {
        source: this.sheetBuffer,
        sx: 0,
        sy: 0,
        sw: def.width,
        sh: def.height,
      };
    }
    return {
      source: this.sheetBuffer,
      sx: slot.sx,
      sy: slot.sy,
      sw: slot.sw,
      sh: slot.sh,
    };
  }
}

export type RgbaColorTuple = RgbaColor;
