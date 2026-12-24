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
  PlannedBossDraw,
  PlannedEnemyDraw,
  PlannedKnockoutDraw,
  PlannedSpriteDraw,
  RetroScenePlan,
} from "../scene/plannedDraws.js";
import { KRAKEN_SPRITE_SIZE, RETRO_TILE_SIZE } from "../spriteManifest.js";
import type { PixelPainter } from "./pixelPainter.js";
import {
  paintBouncePips,
  paintFloorHighlight,
  paintStatusRing,
  paintTelegraphChevron,
} from "./tileMarks.js";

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
