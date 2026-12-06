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

  applyBayerDither(buf, 0, 0, 32, 32, primary, alt, frame === 0 ? 0.3 : 0.5);

  const speck = hexToRgba(palette.wallShadow, 110);
  const offset = frame * 7;
  fillRect(buf, (5 + offset) % 28, 6, 2, 2, speck);
  fillRect(buf, (20 + offset) % 28, 22, 2, 1, speck);

  if (palette.floorGlint !== null) {
    const glint = hexToRgba(palette.floorGlint, frame === 0 ? 185 : 230);
    fillRect(buf, frame === 0 ? 9 : 21, 10, 2, 2, glint);
    fillRect(buf, frame === 0 ? 22 : 11, 24, 1, 2, glint);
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
    applyBayerDither(buf, 0, 0, 32, 32, base, shadow, 0.25);
    fillRect(buf, 0, 0, 32, 3, highlight);
    fillRect(buf, 0, 0, 3, 32, highlight);
    fillRect(buf, 0, 29, 32, 3, shadow);
    fillRect(buf, 29, 0, 3, 32, shadow);
    fillRect(buf, 5, 6, 22, 2, hexToRgba(palette.wallHighlight, 130));
    fillRect(buf, 6, 15, 20, 2, shadow);
    fillRect(buf, 15, 8, 2, 16, shadow);
    return buf;
  }

  applyBayerDither(buf, 2, 2, 28, 28, base, shadow, 0.3);
  fillRect(buf, 2, 2, 28, 2, highlight);
  fillRect(buf, 2, 2, 2, 28, highlight);
  fillRect(buf, 2, 28, 28, 2, shadow);
  fillRect(buf, 28, 2, 2, 28, shadow);
  fillEllipse(buf, 16, 15, 6, 5, highlight);
  fillEllipse(buf, 16, 15, 4, 3, base);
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
    const radius = Math.max(3, 10 - frame * 2);
    fillEllipse(buf, 16, 16, radius, radius, frame % 2 === 0 ? gold : trim);
    drawLine(buf, 10 + frame, 10, 22 - frame, 22, dark);
    drawLine(buf, 22 - frame, 10, 10 + frame, 22, dark);
    return finishActorSprite(buf);
  }

  const bob = frame % 2 === 0 ? 0 : -1;
  const rx = spriteId.startsWith("pip_push") ? 11 : 10;
  const ry = spriteId.startsWith("pip_push") ? 9 : 10;

  // Tail & dorsal fins
  if (spriteId === "pip_swim_up" || spriteId === "pip_push_up") {
    fillRect(buf, 13, 25 + bob, 6, 3, trim);
  } else if (spriteId === "pip_swim_down" || spriteId === "pip_push_down") {
    fillRect(buf, 13, 4 + bob, 6, 3, trim);
  } else {
    const finSpread = frame % 2 === 0 ? 0 : 1;
    fillRect(buf, 3, 13 + bob - finSpread, 4, 6 + finSpread, trim);
  }

  fillEllipse(buf, 16, 16 + bob, rx, ry, gold);
  fillEllipse(buf, 16, 19 + bob, rx - 3, ry - 5, trim);
  fillRect(buf, 11, 10 + bob, 4, 2, WHITE);

  // Subtle puffer spines
  fillRect(buf, 15, 4 + bob, 2, 2, trim);
  fillRect(buf, 15, 26 + bob, 2, 2, trim);

  if (spriteId === "pip_swim_up" || spriteId === "pip_push_up") {
    fillRect(buf, 10, 9 + bob, 3, 3, WHITE);
    fillRect(buf, 19, 9 + bob, 3, 3, WHITE);
    fillRect(buf, 11, 9 + bob, 2, 2, dark);
    fillRect(buf, 20, 9 + bob, 2, 2, dark);
  } else if (spriteId === "pip_swim_down" || spriteId === "pip_push_down") {
    fillRect(buf, 10, 17 + bob, 3, 3, WHITE);
    fillRect(buf, 19, 17 + bob, 3, 3, WHITE);
    fillRect(buf, 11, 18 + bob, 2, 2, dark);
    fillRect(buf, 20, 18 + bob, 2, 2, dark);
  } else {
    fillRect(buf, 18, 12 + bob, 4, 4, WHITE);
    fillRect(buf, 20, 13 + bob, 2, 2, dark);
    fillRect(buf, 21, 17 + bob, 3, 2, cheek);
    if (spriteId === "pip_push_h") {
      fillRect(buf, 25, 13 + bob, 3, 6, trim);
    }
  }

  return finishActorSprite(buf);
}

function paintTrappedShell(buf: PixelBuffer, frame: number): void {
  const shellRim = hexToRgba(RETRO_FOREGROUND_PALETTE.trappedShell, 210);
  const shellFill = hexToRgba(RETRO_FOREGROUND_PALETTE.bubbleClear, 75);
  fillEllipse(buf, 16, 16, 12, 12, shellFill);
  strokeEllipse(buf, 16, 16, 12, 12, 2, shellRim);
  fillRect(buf, 9 + frame, 8, 3, 2, WHITE);
}

function paintEnemySprite(spriteId: SpriteId, frame: number): PixelBuffer {
  const buf = createPixelBuffer(RETRO_TILE_SIZE, RETRO_TILE_SIZE);

  if (spriteId === "enemy_incubating") {
    const r = 5 + frame * 2;
    fillEllipse(
      buf,
      16,
      16,
      r,
      r,
      hexToRgba(RETRO_FOREGROUND_PALETTE.incubatingShell, 190),
    );
    strokeEllipse(buf, 16, 16, r, r, 1.5, WHITE);
    return finishActorSprite(buf);
  }

  if (spriteId === "ink_trap") {
    const core = hexToRgba(RETRO_FOREGROUND_PALETTE.inkTrapCore);
    const ring = hexToRgba(RETRO_FOREGROUND_PALETTE.inkTrapPrimary);
    fillEllipse(buf, 16, 16, 7, 7, ring);
    fillEllipse(buf, 16, 16, 4, 4, core);
    fillRect(buf, 13 + frame * 3, 12, 2, 2, WHITE);
    return finishActorSprite(buf);
  }

  const trapped = spriteId.endsWith("_trapped");
  const bob = frame % 2 === 0 ? 0 : -1;

  if (spriteId.startsWith("urchin_")) {
    const body = hexToRgba(RETRO_FOREGROUND_PALETTE.urchinPrimary);
    const deep = hexToRgba(RETRO_FOREGROUND_PALETTE.urchinDeep);
    const spikeReach = 10 + (frame % 2);
    for (let i = 0; i < 8; i += 1) {
      const ang = (i * Math.PI) / 4 + (frame * Math.PI) / 16;
      drawLine(
        buf,
        16,
        16,
        16 + Math.cos(ang) * spikeReach,
        16 + Math.sin(ang) * spikeReach,
        deep,
      );
    }
    fillEllipse(buf, 16, 16, 7, 7, body);
    fillRect(buf, 12, 14, 2, 3, WHITE);
    fillRect(buf, 18, 14, 2, 3, WHITE);
    fillRect(buf, 13, 15, 1, 2, OUTLINE);
    fillRect(buf, 19, 15, 1, 2, OUTLINE);
  } else if (spriteId.startsWith("crab_")) {
    const body = hexToRgba(RETRO_FOREGROUND_PALETTE.crabPrimary);
    const deep = hexToRgba(RETRO_FOREGROUND_PALETTE.crabDeep);
    const legShift = frame % 2 === 0 ? 0 : 2;
    if (spriteId === "crab_move_v") {
      fillRect(buf, 6, 15 + legShift, 3, 6, deep);
      fillRect(buf, 23, 17 - legShift, 3, 6, deep);
      fillEllipse(buf, 16, 17 + bob, 8, 8, body);
      fillRect(buf, 8, 7 + (frame % 2), 4, 5, body);
      fillRect(buf, 20, 7 + ((frame + 1) % 2), 4, 5, body);
    } else {
      fillRect(buf, 5, 18 + legShift, 3, 5, deep);
      fillRect(buf, 24, 20 - legShift, 3, 5, deep);
      fillEllipse(buf, 16, 17 + bob, 9, 7, body);
      const clawY = spriteId === "crab_telegraph" ? 6 - frame : 9 + bob;
      fillRect(buf, 6, clawY, 4, 5, body);
      fillRect(buf, 22, clawY, 4, 5, body);
    }
    fillRect(buf, 12, 14 + bob, 2, 3, WHITE);
    fillRect(buf, 18, 14 + bob, 2, 3, WHITE);
    fillRect(buf, 13, 15 + bob, 1, 2, OUTLINE);
    fillRect(buf, 19, 15 + bob, 1, 2, OUTLINE);
  } else if (spriteId.startsWith("squid_")) {
    const body = hexToRgba(RETRO_FOREGROUND_PALETTE.squidPrimary);
    const deep = hexToRgba(RETRO_FOREGROUND_PALETTE.squidDeep);
    fillEllipse(buf, 16, 13 + bob, 8, 8, body);
    const tentacleShift = frame % 2 === 0 ? 0 : 2;
    fillRect(buf, 10, 20 + tentacleShift, 2, 6, deep);
    fillRect(buf, 15, 21 - tentacleShift, 2, 6, deep);
    fillRect(buf, 20, 20 + tentacleShift, 2, 6, deep);
    fillRect(buf, 12, 12 + bob, 3, 3, WHITE);
    fillRect(buf, 18, 12 + bob, 3, 3, WHITE);
    if (spriteId === "squid_spit_telegraph") {
      fillEllipse(
        buf,
        16,
        19,
        3,
        3,
        hexToRgba(RETRO_FOREGROUND_PALETTE.inkTrapPrimary),
      );
    } else if (spriteId === "squid_push_telegraph") {
      fillRect(
        buf,
        11,
        7,
        10,
        2,
        hexToRgba(RETRO_FOREGROUND_PALETTE.telegraphWarn),
      );
    }
  } else {
    const body = hexToRgba(RETRO_FOREGROUND_PALETTE.jellyPrimary);
    const deep = hexToRgba(RETRO_FOREGROUND_PALETTE.jellyDeep);
    fillEllipse(buf, 16, 13 + bob, 9, 7, body);
    fillRect(buf, 9, 15 + bob, 14, 3, deep);
    const wave = frame % 2 === 0 ? 1 : -1;
    drawLine(buf, 11, 18, 10 + wave, 26, body);
    drawLine(buf, 16, 18, 16 - wave, 27, body);
    drawLine(buf, 21, 18, 22 + wave, 26, body);
    if (spriteId === "jelly_telegraph") {
      fillRect(
        buf,
        13,
        8,
        6,
        2,
        hexToRgba(RETRO_FOREGROUND_PALETTE.telegraphWarn),
      );
    }
    fillRect(buf, 12, 11 + bob, 2, 3, WHITE);
    fillRect(buf, 18, 11 + bob, 2, 3, WHITE);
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
    fillEllipse(buf, 16, 16, 11, 11, fill);
    strokeEllipse(buf, 16, 16, 11, 11, 2, rim);
    fillRect(buf, 9, 9, 4, 2, WHITE);
    fillRect(buf, 8, 11, 2, 3, WHITE);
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

    fillEllipse(buf, 16, 16, 11, 11, primary);
    strokeEllipse(buf, 16, 16, 11, 11, 2, deep);
    fillEllipse(buf, 16, 16, 7, 7, hexToRgba("#0B1020", 110));
    fillRect(buf, 9, 9, 4, 2, WHITE);
    return finishActorSprite(buf);
  }

  if (spriteId === "jewel") {
    const primary = hexToRgba(RETRO_FOREGROUND_PALETTE.jewelPrimary);
    const deep = hexToRgba(RETRO_FOREGROUND_PALETTE.jewelDeep);
    for (let dy = -10; dy <= 10; dy += 1) {
      const halfW = Math.max(1, 10 - Math.abs(dy));
      fillRect(
        buf,
        16 - halfW,
        16 + dy,
        halfW * 2 + 1,
        1,
        dy > 0 ? deep : primary,
      );
    }
    fillRect(buf, 12, 11, 8, 6, WHITE);
    fillRect(buf, 13, 12, 6, 4, primary);
    const glintX = 10 + ((frame * 4) % 12);
    fillRect(buf, glintX, 8 + (frame % 2) * 3, 2, 2, WHITE);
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

  fillRect(buf, 8, 10, 16, 14, body);
  fillRect(buf, 12, 10, 3, 14, dark);
  fillRect(buf, 18, 10, 3, 14, dark);
  fillRect(buf, 7, 14, 18, 4, WHITE);
  if (isSuper) {
    fillRect(buf, 14, 12, 4, 8, spark);
  }
  drawLine(buf, 16, 10, 19, 6, WHITE);
  if (isLit) {
    const sparkSize = 2 + (frame % 2);
    fillRect(buf, 18 + (frame % 2), 4, sparkSize, sparkSize, spark);
    fillRect(buf, 21, 5 - (frame % 2), 2, 2, WHITE);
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
      16,
      16,
      10,
      10,
      hexToRgba(RETRO_FOREGROUND_PALETTE.bubbleBounce1, 180),
    );
    strokeEllipse(buf, 16, 16, 10, 10, 2, cyan);
    drawLine(buf, 16, 9, 16, 23, WHITE);
    drawLine(buf, 9, 16, 23, 16, WHITE);
    drawLine(buf, 11 + shimmer, 11, 21 - shimmer, 21, cyan);
    drawLine(buf, 21 - shimmer, 11, 11 + shimmer, 21, cyan);
    return finishActorSprite(buf);
  }

  if (spriteId === "drifter_invis") {
    const violet = hexToRgba(RETRO_FOREGROUND_PALETTE.invisViolet);
    fillEllipse(
      buf,
      16,
      16,
      10,
      10,
      hexToRgba(RETRO_FOREGROUND_PALETTE.squidDeep, 180),
    );
    strokeEllipse(buf, 16, 16, 10, 10, 2, violet);
    strokeEllipse(buf, 16, 16, 5 + shimmer, 5 + shimmer, 1.5, WHITE);
    return finishActorSprite(buf);
  }

  const letterChar = spriteId.slice(-1).toUpperCase() as PearlLetter;
  const gold = hexToRgba(RETRO_FOREGROUND_PALETTE.pearlGold);
  const trim = hexToRgba(RETRO_FOREGROUND_PALETTE.pipTrim);
  fillEllipse(buf, 16, 16, 10, 10, gold);
  strokeEllipse(buf, 16, 16, 10, 10, 2, trim);
  drawPattern(buf, 11, 11, 2, PEARL_GLYPHS[letterChar], {
    X: OUTLINE,
  });
  fillRect(buf, 9 + shimmer, 8, 2, 2, WHITE);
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
      strokeEllipse(buf, 48, 48, 42 - frame * 2, 42 - frame * 2, 3, cyan);
      return buf;
    }

    const pulse = (frame % 2) * 2;
    fillEllipse(buf, 48, 44 + pulse, 32, 26, body);
    fillEllipse(buf, 48, 38 + pulse, 24, 18, armor);
    for (let t = 0; t < 4; t += 1) {
      const tx = 20 + t * 18;
      fillRect(buf, tx, 64, 8, 20 + ((frame + t) % 2) * 4, body);
    }
    fillRect(buf, 34, 42 + pulse, 8, 6, glow);
    fillRect(buf, 54, 42 + pulse, 8, 6, glow);
    if (spriteId === "kraken_phase2" || spriteId === "kraken_phase3") {
      drawLine(buf, 34, 24, 46, 36, OUTLINE);
    }
    if (spriteId === "kraken_phase3") {
      drawLine(buf, 62, 24, 50, 36, glow);
    }
    applyOutlineAndShadow(buf, OUTLINE, SHADOW);
    return buf;
  }

  const buf = createPixelBuffer(RETRO_TILE_SIZE, RETRO_TILE_SIZE);

  if (spriteId.startsWith("current_")) {
    const arrow = hexToRgba(RETRO_FOREGROUND_PALETTE.currentArrow, 180);
    const shift = (frame * 5) % 16;
    if (spriteId === "current_n" || spriteId === "current_s") {
      const dir = spriteId === "current_n" ? -1 : 1;
      const cy = ((16 + dir * shift + 24) % 24) + 4;
      drawLine(buf, 10, cy - dir * 4, 16, cy, arrow);
      drawLine(buf, 22, cy - dir * 4, 16, cy, arrow);
    } else {
      const dir = spriteId === "current_w" ? -1 : 1;
      const cx = ((16 + dir * shift + 24) % 24) + 4;
      drawLine(buf, cx - dir * 4, 10, cx, 16, arrow);
      drawLine(buf, cx - dir * 4, 22, cx, 16, arrow);
    }
    return buf;
  }

  if (spriteId === "ammo_spawner") {
    const rim = hexToRgba(RETRO_FOREGROUND_PALETTE.krakenGlow);
    strokeEllipse(buf, 16, 16, 10, 10, 2, rim);
    fillEllipse(buf, 16, 16, 4 + frame, 4 + frame, WHITE);
    return buf;
  }

  if (spriteId === "kraken_tentacle_telegraph") {
    const warn = hexToRgba(RETRO_FOREGROUND_PALETTE.telegraphWarn, 200);
    strokeEllipse(buf, 16, 16, 11 - frame * 2, 11 - frame * 2, 2, warn);
    return buf;
  }

  if (spriteId === "kraken_tentacle_slam") {
    const body = hexToRgba(RETRO_FOREGROUND_PALETTE.krakenBody);
    fillEllipse(buf, 16, 16, 11 - frame, 11 - frame, body);
    return finishActorSprite(buf);
  }

  if (spriteId === "vfx_pop") {
    const ring = hexToRgba(RETRO_FOREGROUND_PALETTE.bubbleClearHighlight);
    strokeEllipse(buf, 16, 16, 5 + frame * 3, 5 + frame * 3, 2, ring);
    return buf;
  }

  if (spriteId === "vfx_blast_core" || spriteId === "vfx_blast_arm") {
    const core = hexToRgba(RETRO_FOREGROUND_PALETTE.blastCore);
    const mid = hexToRgba(RETRO_FOREGROUND_PALETTE.blastMid);
    const outer = hexToRgba(RETRO_FOREGROUND_PALETTE.blastOuter);
    const radius = Math.max(4, 14 - frame * 2);
    fillEllipse(buf, 16, 16, radius, radius, outer);
    fillEllipse(
      buf,
      16,
      16,
      Math.max(2, radius - 3),
      Math.max(2, radius - 3),
      mid,
    );
    if (spriteId === "vfx_blast_core") {
      fillEllipse(
        buf,
        16,
        16,
        Math.max(1, radius - 6),
        Math.max(1, radius - 6),
        core,
      );
    }
    return buf;
  }

  if (spriteId === "vfx_jewel_fusion") {
    const jewel = hexToRgba(RETRO_FOREGROUND_PALETTE.jewelPrimary);
    const span = 6 + frame * 2;
    drawLine(buf, 16 - span, 16, 16 + span, 16, WHITE);
    drawLine(buf, 16, 16 - span, 16, 16 + span, WHITE);
    strokeEllipse(buf, 16, 16, span, span, 2, jewel);
    return buf;
  }

  // vfx_push_glint
  const spark = hexToRgba(RETRO_FOREGROUND_PALETTE.telegraphWarn);
  fillRect(buf, 14 - frame, 10, 4 + frame * 2, 12, spark);
  fillRect(buf, 10, 14 - frame, 12, 4 + frame * 2, WHITE);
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
    const sheetWidth = 512;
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
