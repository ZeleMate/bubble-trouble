import type { CardinalDir } from "../../../sim/index.js";
import { getKrakenHealthBar } from "../hud/hudIcons.js";
import { HUD_DIVIDER_Y, RETRO_PLAYFIELD_WIDTH } from "../layoutPlanner.js";
import { RETRO_FOREGROUND_PALETTE } from "../palette.js";
import {
  AMBIENT_BUBBLE_PADDING,
  getAmbientBubbleBuffer,
  getCaptureFlashBuffer,
  getEnemySilhouetteBuffer,
  getPanicBadgeBuffer,
  getScatterStarBuffer,
  getStarburstBuffer,
  planScorePopupGlyphs,
} from "../retroVfx.js";
import type {
  BouncePipOverlay,
  PlannedBossDraw,
  PlannedEnemyDraw,
  PlannedFloorHighlight,
  PlannedKnockoutDraw,
  PlannedSpriteDraw,
  RetroScenePlan,
} from "../scene/plannedDraws.js";
import { KRAKEN_SPRITE_SIZE, RETRO_TILE_SIZE } from "../spriteManifest.js";
import type { PixelPainter } from "./pixelPainter.js";

/** Paint all that stands on the seabed, from the back to the front. */
export function paintScene(
  ctx: CanvasRenderingContext2D,
  scene: RetroScenePlan,
  painter: PixelPainter,
): void {
  const paintSprites = (draws: readonly PlannedSpriteDraw[]): void => {
    for (const draw of draws) {
      painter.paintSprite(ctx, draw);
    }
  };

  // The seabed is the floor.
  paintSprites(
    scene.tiles.filter(({ spriteId }) => !spriteId.startsWith("tile_floor_")),
  );
  paintSprites(scene.currents);
  paintSprites(scene.ammoSpawners);
  for (const highlight of scene.floorHighlights) {
    paintFloorHighlight(ctx, highlight);
  }
  paintAirBubbles(ctx, scene, "back", painter);
  paintGhost(ctx, scene, painter);
  for (const bubble of scene.bubbles) {
    painter.paintSprite(ctx, bubble);
    if (bubble.bouncePips !== null) {
      paintBouncePips(ctx, bubble.x, bubble.y, bubble.bouncePips);
    }
  }
  if (scene.boss !== null) {
    paintBoss(ctx, scene.boss, painter);
  }
  for (const enemy of scene.enemies) {
    paintEnemy(ctx, enemy, painter);
  }
  paintSprites(scene.inkTraps);
  painter.paintSprite(ctx, scene.pip);
  if (scene.pip.statusRingColor !== null) {
    paintStatusRing(ctx, scene.pip.x, scene.pip.y, scene.pip.statusRingColor);
  }
  paintKnockouts(ctx, scene.knockouts, painter);
  paintSprites(scene.drifters);
  paintSprites(scene.tentacles);
  paintSprites(scene.explosions);
  paintSprites(scene.vfx);
  paintSparks(ctx, scene, painter);
  paintAirBubbles(ctx, scene, "front", painter);
  paintScorePopups(ctx, scene, painter);
}

function paintAirBubbles(
  ctx: CanvasRenderingContext2D,
  { ambientBubbles }: RetroScenePlan,
  layer: "back" | "front",
  painter: PixelPainter,
): void {
  for (const bubble of ambientBubbles) {
    if (bubble.layer === layer) {
      painter.paintOnPlayfield(
        ctx,
        getAmbientBubbleBuffer(bubble.diameterPx, bubble.wobbleStep),
        {
          x: bubble.x - AMBIENT_BUBBLE_PADDING,
          y: bubble.y - AMBIENT_BUBBLE_PADDING,
          alpha: bubble.alpha,
        },
      );
    }
  }
}

function paintGhost(
  ctx: CanvasRenderingContext2D,
  { ghost }: RetroScenePlan,
  painter: PixelPainter,
): void {
  if (ghost === null) {
    return;
  }
  painter.paintSprite(ctx, ghost);
  if (ghost.ring !== null) {
    paintStatusRing(ctx, ghost.x, ghost.y, ghost.ring.color, ghost.ring.alpha);
  }
}

function paintBoss(
  ctx: CanvasRenderingContext2D,
  boss: PlannedBossDraw,
  painter: PixelPainter,
): void {
  painter.paintSprite(ctx, boss);
  if (boss.shield !== null) {
    painter.paintSprite(ctx, boss.shield);
  }
  if (boss.hurtFlash) {
    // Adding the sprite lights up the creature, not the box around it. A hit
    // also raises the shield, so the flash goes on top at full strength.
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    painter.paintSprite(ctx, { ...boss, alpha: 1 });
    ctx.restore();
  }

  const bar = getKrakenHealthBar(boss.hp, boss.maxHp, !boss.vulnerable);
  painter.paintOnPlayfield(ctx, bar, {
    x: boss.x + Math.floor((KRAKEN_SPRITE_SIZE - bar.width) / 2),
    // Below the arms, but inside the 3x3 footprint, so no other tile is covered.
    y: boss.y + KRAKEN_SPRITE_SIZE - bar.height,
    alpha: 1,
  });
}

function paintEnemy(
  ctx: CanvasRenderingContext2D,
  enemy: PlannedEnemyDraw,
  painter: PixelPainter,
): void {
  const { x, y, alpha, silhouetteArchetype, silhouetteMode } = enemy;
  painter.paintSprite(ctx, enemy);
  // Baked sheets already show the creature, so only procedural sprites need the overlay.
  if (
    silhouetteArchetype !== null &&
    silhouetteMode !== null &&
    !painter.isBaked(enemy.spriteId)
  ) {
    painter.paintOnPlayfield(
      ctx,
      getEnemySilhouetteBuffer(silhouetteArchetype, silhouetteMode),
      { x, y, alpha },
    );
  }
  if (enemy.trappedWarningRing) {
    paintStatusRing(ctx, x, y, RETRO_FOREGROUND_PALETTE.telegraphWarn);
  }
  if (enemy.telegraphDir !== null) {
    paintTelegraphChevron(ctx, x, y, enemy.telegraphDir);
  } else if (enemy.dread > 0) {
    const badge = getPanicBadgeBuffer();
    painter.paintOnPlayfield(ctx, badge, {
      x: x + Math.floor((RETRO_TILE_SIZE - badge.width) / 2),
      y: Math.max(0, y - badge.height + 4),
      alpha: 1,
    });
  }
}

/** Beaten Enemies tumble down and vanish behind the HUD. */
function paintKnockouts(
  ctx: CanvasRenderingContext2D,
  knockouts: readonly PlannedKnockoutDraw[],
  painter: PixelPainter,
): void {
  if (knockouts.length === 0) {
    return;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, RETRO_PLAYFIELD_WIDTH, HUD_DIVIDER_Y);
  ctx.clip();
  for (const knockout of knockouts) {
    if (knockout.y < HUD_DIVIDER_Y) {
      painter.paintSprite(ctx, knockout);
    }
  }
  ctx.restore();
}

function paintSparks(
  ctx: CanvasRenderingContext2D,
  { flashes, starbursts, scatterStars }: RetroScenePlan,
  painter: PixelPainter,
): void {
  for (const flash of flashes) {
    const buffer = getCaptureFlashBuffer(flash.kind, flash.frameIndex);
    painter.paintCentred(ctx, buffer, flash);
  }
  for (const burst of starbursts) {
    const buffer = getStarburstBuffer(burst.variant, burst.frameIndex);
    painter.paintCentred(ctx, buffer, burst);
  }
  for (const star of scatterStars) {
    const { color, sizeVariant, rotationStep } = star;
    const buffer = getScatterStarBuffer(color, sizeVariant, rotationStep);
    painter.paintCentred(ctx, buffer, star);
  }
}

function paintScorePopups(
  ctx: CanvasRenderingContext2D,
  { scorePopups }: RetroScenePlan,
  painter: PixelPainter,
): void {
  for (const { points, paletteOffset, x, y, alpha } of scorePopups) {
    for (const glyph of planScorePopupGlyphs(points, paletteOffset)) {
      painter.paintOnPlayfield(ctx, glyph.buffer, {
        x: x + glyph.offsetX,
        y: y + glyph.offsetY,
        alpha,
      });
    }
  }
}

/** A square on the floor that warns of a blast, a push or an arm of the Kraken. */
function paintFloorHighlight(
  ctx: CanvasRenderingContext2D,
  hl: PlannedFloorHighlight,
): void {
  ctx.save();
  ctx.strokeStyle = hl.color;
  ctx.lineWidth = 2;
  if (hl.dashed) {
    ctx.setLineDash([4, 4]);
  }
  ctx.strokeRect(hl.x + 2, hl.y + 2, RETRO_TILE_SIZE - 4, RETRO_TILE_SIZE - 4);
  ctx.restore();
}

/** One bead for each bounce a Bubble has left. */
function paintBouncePips(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  pips: BouncePipOverlay,
): void {
  ctx.save();
  if (pips.mode === "hollow_ring") {
    ctx.strokeStyle = pips.color;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 27, y + 27, 6, 6);
    ctx.restore();
    return;
  }

  const offsets: readonly (readonly [number, number])[] =
    pips.count === 1
      ? [[29, 29]]
      : pips.count === 2
        ? [
            [24, 30],
            [30, 25],
          ]
        : [
            [20, 31],
            [26, 29],
            [30, 24],
          ];

  for (const [ox, oy] of offsets) {
    // A white bead with cut corners and a soft dark ring, like a small air bubble.
    ctx.fillStyle = "rgba(11, 16, 32, 0.5)";
    ctx.fillRect(x + ox - 1, y + oy, 5, 3);
    ctx.fillRect(x + ox, y + oy - 1, 3, 5);
    ctx.fillStyle = RETRO_FOREGROUND_PALETTE.pipDotFill;
    ctx.fillRect(x + ox, y + oy, 3, 3);
    ctx.fillStyle = pips.color;
    ctx.fillRect(x + ox + 2, y + oy + 2, 1, 1);
  }
  ctx.restore();
}

/** A small mark at the edge of an Enemy that is about to act in a direction. */
function paintTelegraphChevron(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: CardinalDir,
): void {
  ctx.save();
  ctx.fillStyle = RETRO_FOREGROUND_PALETTE.telegraphWarn;
  ctx.strokeStyle = RETRO_FOREGROUND_PALETTE.outline;
  ctx.lineWidth = 1;

  const mid = Math.floor(RETRO_TILE_SIZE / 2) - 3;
  const far = RETRO_TILE_SIZE - 6;
  let rx = x + mid;
  let ry = y + 2;
  let rw = 6;
  let rh = 4;
  if (dir === "down") {
    ry = y + far;
  } else if (dir === "left") {
    rx = x + 2;
    ry = y + mid;
    rw = 4;
    rh = 6;
  } else if (dir === "right") {
    rx = x + far;
    ry = y + mid;
    rw = 4;
    rh = 6;
  }
  ctx.fillRect(rx, ry, rw, rh);
  ctx.strokeRect(rx, ry, rw, rh);
  ctx.restore();
}

/** A square outline around a creature. */
function paintStatusRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  alpha = 1,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 3, y + 3, RETRO_TILE_SIZE - 6, RETRO_TILE_SIZE - 6);
  ctx.restore();
}
