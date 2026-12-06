import {
  coordKey,
  DIR_DELTA,
  EPS,
  inBounds,
  initialBouncesForKind,
  isDynamiteKind,
  isInsideBossFootprint,
  OPPOSITE_DIR,
  snapNearZero,
} from "../grid.js";
import type { CardinalDir } from "../types.js";
import {
  clearRestingBubble,
  getRestingBubble,
  type MutableSlidingBubble,
  type TickContext,
} from "./context.js";

function areOppositeDirs(a: string, b: string): boolean {
  return (
    (a === "left" && b === "right") ||
    (a === "right" && b === "left") ||
    (a === "up" && b === "down") ||
    (a === "down" && b === "up")
  );
}

function arePerpendicularDirs(a: CardinalDir, b: CardinalDir): boolean {
  return (a === "left" || a === "right") !== (b === "left" || b === "right");
}

/**
 * Pre-detect head-on sliding Bubble pairs on the same integer lane moving toward
 * each other whose swept paths would cross or meet within this tick.
 */
function findHeadOnPairs(
  bubbles: readonly MutableSlidingBubble[],
  tickDist: number,
): Map<number, Set<number>> {
  const headOnMap = new Map<number, Set<number>>();
  const addPair = (a: number, b: number): void => {
    let setA = headOnMap.get(a);
    if (setA === undefined) {
      setA = new Set();
      headOnMap.set(a, setA);
    }
    setA.add(b);
  };

  for (const [i, a] of bubbles.entries()) {
    for (let j = i + 1; j < bubbles.length; j += 1) {
      const b = bubbles[j];
      if (b === undefined || !areOppositeDirs(a.dir, b.dir)) {
        continue;
      }
      const isHoriz = a.dir === "left" || a.dir === "right";
      const sameLane = isHoriz
        ? Math.abs(a.y - b.y) <= EPS
        : Math.abs(a.x - b.x) <= EPS;
      if (!sameLane) {
        continue;
      }

      const deltaA = DIR_DELTA[a.dir];
      const posA = isHoriz ? a.x : a.y;
      const posB = isHoriz ? b.x : b.y;
      const dAxisA = isHoriz ? deltaA.x : deltaA.y;
      const signedSeparation = (posB - posA) * dAxisA;
      if (
        signedSeparation > EPS &&
        signedSeparation <= 1 + 2 * tickDist + EPS
      ) {
        addPair(a.entityId, b.entityId);
        addPair(b.entityId, a.entityId);
      }
    }
  }

  return headOnMap;
}

function advanceSlidingBubbles(ctx: TickContext): void {
  ctx.sliding.sort((a, b) => a.entityId - b.entityId);
  const tickDist = ctx.rules.bubbleSpeed / ctx.rules.tickRateHz;
  const excludedLaunchCells = new Map<number, string>();
  const preDeflectedIds = new Set<number>();

  // Resolve tick-start launch-cell exclusions and integer-center Current deflections
  // before head-on pair detection so oncoming peers see post-deflection directions symmetrically.
  for (const bubble of ctx.sliding) {
    const delta = DIR_DELTA[bubble.dir];
    const isHoriz = delta.x !== 0;
    const pos = isHoriz ? bubble.x : bubble.y;
    if (Math.abs(pos - Math.round(pos)) > EPS) {
      continue;
    }

    const cx = Math.round(bubble.x);
    const cy = Math.round(bubble.y);
    bubble.x = cx;
    bubble.y = cy;

    if (ctx.justLaunchedBubbleIds.delete(bubble.entityId)) {
      excludedLaunchCells.set(bubble.entityId, coordKey(cx, cy));
      continue;
    }

    if (
      ctx.currentGrid !== undefined &&
      bubble.currentDeflections < ctx.rules.maxCurrentDeflections
    ) {
      const currentDir = ctx.currentGrid[cy]?.[cx] ?? null;
      if (currentDir !== null && arePerpendicularDirs(bubble.dir, currentDir)) {
        const fromDir = bubble.dir;
        bubble.dir = currentDir;
        bubble.currentDeflections += 1;
        preDeflectedIds.add(bubble.entityId);
        ctx.events.push({
          type: "currentDeflect",
          tick: ctx.tick,
          entityId: bubble.entityId,
          x: cx,
          y: cy,
          fromDir,
          toDir: currentDir,
          deflections: bubble.currentDeflections,
        });
      }
    }
  }

  const initialPos = new Map(
    ctx.sliding.map((b) => [b.entityId, { x: b.x, y: b.y }]),
  );
  const headOnMap = findHeadOnPairs(ctx.sliding, tickDist);
  const claimedCells = new Set<string>();
  const terminatedIds = new Set<number>();
  const remaining: MutableSlidingBubble[] = [];

  for (const bubble of ctx.sliding) {
    let remDist = tickDist;
    let active = true;
    let deflectedThisTick = false;
    let safety = 0;
    const headOnPeers = headOnMap.get(bubble.entityId);

    while (remDist > EPS && safety < 16) {
      safety += 1;
      const delta = DIR_DELTA[bubble.dir];
      const isHoriz = delta.x !== 0;
      const dAxis = isHoriz ? delta.x : delta.y;
      const pos = isHoriz ? bubble.x : bubble.y;
      const atCenter = Math.abs(pos - Math.round(pos)) <= EPS;

      let nextCenter: number;
      if (atCenter) {
        const cx = Math.round(bubble.x);
        const cy = Math.round(bubble.y);
        bubble.x = cx;
        bubble.y = cy;

        const cellKey = coordKey(cx, cy);
        const skipCurrentDeflect =
          excludedLaunchCells.get(bubble.entityId) === cellKey ||
          (safety === 1 && preDeflectedIds.has(bubble.entityId));

        if (
          !skipCurrentDeflect &&
          ctx.currentGrid !== undefined &&
          bubble.currentDeflections < ctx.rules.maxCurrentDeflections
        ) {
          const currentDir = ctx.currentGrid[cy]?.[cx] ?? null;
          if (
            currentDir !== null &&
            arePerpendicularDirs(bubble.dir, currentDir)
          ) {
            const fromDir = bubble.dir;
            bubble.dir = currentDir;
            bubble.currentDeflections += 1;
            deflectedThisTick = true;
            ctx.events.push({
              type: "currentDeflect",
              tick: ctx.tick,
              entityId: bubble.entityId,
              x: cx,
              y: cy,
              fromDir,
              toDir: currentDir,
              deflections: bubble.currentDeflections,
            });
            continue;
          }
        }

        const nx = cx + delta.x;
        const ny = cy + delta.y;
        const nextKey = coordKey(nx, ny);

        const outOfBounds = !inBounds(nx, ny);
        const hitsWall = !outOfBounds && ctx.walls[ny]?.[nx] === true;
        const hitsBoss =
          !outOfBounds && isInsideBossFootprint(ctx.boss, nx, ny);
        const restingObstacle = getRestingBubble(ctx, nx, ny);
        const hitsClaimed = claimedCells.has(nextKey);

        let hitsHeadOn = false;
        if (headOnPeers !== undefined) {
          for (const other of ctx.sliding) {
            if (!headOnPeers.has(other.entityId)) {
              continue;
            }
            const otherPos = initialPos.get(other.entityId);
            if (
              otherPos !== undefined &&
              Math.round(otherPos.x) === nx &&
              Math.round(otherPos.y) === ny
            ) {
              hitsHeadOn = true;
              break;
            }
          }
        }
        if (!hitsHeadOn && deflectedThisTick) {
          for (const other of ctx.sliding) {
            if (
              other.entityId === bubble.entityId ||
              terminatedIds.has(other.entityId) ||
              !areOppositeDirs(bubble.dir, other.dir)
            ) {
              continue;
            }
            const otherPos = initialPos.get(other.entityId);
            if (
              otherPos !== undefined &&
              Math.round(otherPos.x) === nx &&
              Math.round(otherPos.y) === ny
            ) {
              hitsHeadOn = true;
              break;
            }
          }
        }

        if (hitsBoss) {
          if (isDynamiteKind(bubble.kind)) {
            ctx.immediateDetonations.push({
              entityId: bubble.entityId,
              kind: bubble.kind,
              x: cx,
              y: cy,
            });
            active = false;
            break;
          }

          if (bubble.kind !== "jewel") {
            const bouncesTaken =
              initialBouncesForKind(bubble.kind) - bubble.remainingBounces;
            const isRicocheted =
              bouncesTaken >= 1 || bubble.currentDeflections >= 1;
            ctx.pendingBossBubbleHits.push({
              bubble,
              hitX: nx,
              hitY: ny,
              isRicocheted,
            });
            active = false;
            break;
          }
        }

        if (
          outOfBounds ||
          hitsWall ||
          hitsBoss ||
          restingObstacle !== null ||
          hitsClaimed ||
          hitsHeadOn
        ) {
          if (
            restingObstacle !== null &&
            isDynamiteKind(restingObstacle.kind)
          ) {
            clearRestingBubble(ctx, nx, ny);
            ctx.immediateDetonations.push({
              entityId: restingObstacle.entityId,
              kind: restingObstacle.kind,
              x: nx,
              y: ny,
            });
          }

          if (isDynamiteKind(bubble.kind)) {
            ctx.immediateDetonations.push({
              entityId: bubble.entityId,
              kind: bubble.kind,
              x: cx,
              y: cy,
            });
            active = false;
            break;
          }

          if (bubble.remainingBounces > 0) {
            bubble.remainingBounces -= 1;
            bubble.dir = OPPOSITE_DIR[bubble.dir];
            bubble.launchGraceTicks = 0;
            ctx.events.push({
              type: "bubbleBounced",
              tick: ctx.tick,
              entityId: bubble.entityId,
              kind: bubble.kind,
              x: cx,
              y: cy,
              dir: bubble.dir,
              remainingBounces: bubble.remainingBounces,
            });
            continue;
          }

          const row = ctx.resting[cy];
          if (row !== undefined) {
            row[cx] = {
              entityId: bubble.entityId,
              kind: bubble.kind,
              x: cx,
              y: cy,
              fuseTicksRemaining: bubble.fuseTicksRemaining,
            };
          }
          claimedCells.add(coordKey(cx, cy));
          ctx.events.push({
            type: "bubbleStopped",
            tick: ctx.tick,
            entityId: bubble.entityId,
            kind: bubble.kind,
            x: cx,
            y: cy,
          });
          if (bubble.kind === "jewel") {
            ctx.stoppedJewels.push({ x: cx, y: cy });
          }
          active = false;
          break;
        }

        nextCenter = Math.round(pos) + dAxis;
        claimedCells.add(nextKey);
      } else {
        nextCenter = dAxis > 0 ? Math.ceil(pos - EPS) : Math.floor(pos + EPS);
      }

      const distToCenter = Math.abs(nextCenter - pos);
      const stepDist = Math.min(remDist, distToCenter);
      const x0 = bubble.x;
      const y0 = bubble.y;
      const x1 = isHoriz ? bubble.x + dAxis * stepDist : bubble.x;
      const y1 = isHoriz ? bubble.y : bubble.y + dAxis * stepDist;

      ctx.bubbleSweeps.push({
        bubble,
        x0,
        y0,
        x1,
        y1,
        launchGraceActive: bubble.launchGraceTicks > 0,
      });

      bubble.x = snapNearZero(x1, Math.round(x1));
      bubble.y = snapNearZero(y1, Math.round(y1));
      remDist -= stepDist;
    }

    if (active) {
      remaining.push(bubble);
    } else {
      terminatedIds.add(bubble.entityId);
    }
  }

  ctx.sliding = remaining;
}

function advanceInkTraps(ctx: TickContext): void {
  ctx.inkTraps.sort((a, b) => a.entityId - b.entityId);
  const tickDist = ctx.rules.inkTrapSpeed / ctx.rules.tickRateHz;
  const remaining = [];

  for (const trap of ctx.inkTraps) {
    let remDist = tickDist;
    let active = true;
    let safety = 0;

    while (remDist > EPS && safety < 16) {
      safety += 1;
      const delta = DIR_DELTA[trap.dir];
      const isHoriz = delta.x !== 0;
      const dAxis = isHoriz ? delta.x : delta.y;
      const pos = isHoriz ? trap.x : trap.y;
      const atCenter = Math.abs(pos - Math.round(pos)) <= EPS;

      let nextCenter: number;
      if (atCenter) {
        const cx = Math.round(trap.x);
        const cy = Math.round(trap.y);
        trap.x = cx;
        trap.y = cy;

        const nx = cx + delta.x;
        const ny = cy + delta.y;
        const blocked =
          !inBounds(nx, ny) ||
          ctx.walls[ny]?.[nx] === true ||
          isInsideBossFootprint(ctx.boss, nx, ny) ||
          getRestingBubble(ctx, nx, ny) !== null;

        if (blocked) {
          if (!trap.hasBounced) {
            trap.hasBounced = true;
            trap.dir = OPPOSITE_DIR[trap.dir];
            continue;
          }
          active = false;
          break;
        }
        nextCenter = Math.round(pos) + dAxis;
      } else {
        nextCenter = dAxis > 0 ? Math.ceil(pos - EPS) : Math.floor(pos + EPS);
      }

      const distToCenter = Math.abs(nextCenter - pos);
      const stepDist = Math.min(remDist, distToCenter);
      const x0 = trap.x;
      const y0 = trap.y;
      const x1 = isHoriz ? trap.x + dAxis * stepDist : trap.x;
      const y1 = isHoriz ? trap.y : trap.y + dAxis * stepDist;

      ctx.inkTrapSweeps.push({
        trap,
        x0,
        y0,
        x1,
        y1,
        hasBounced: trap.hasBounced,
      });

      trap.x = snapNearZero(x1, Math.round(x1));
      trap.y = snapNearZero(y1, Math.round(y1));
      remDist -= stepDist;
    }

    if (active) {
      remaining.push(trap);
    }
  }

  ctx.inkTraps = remaining;
}

/** Pass 4: Advance sliding Bubbles and Ink Traps using swept 1D axis checks and ascending entityId tie-breaking. */
export function advanceProjectiles(ctx: TickContext): void {
  advanceSlidingBubbles(ctx);
  advanceInkTraps(ctx);
}
