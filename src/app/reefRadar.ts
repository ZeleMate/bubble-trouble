import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type CardinalDir,
  type RunState,
} from "../sim/index.js";

export type EdgeFlareSide = "top" | "bottom" | "left" | "right";
export type EdgeFlareColor = "crimson" | "amber" | "cyan";

export interface EdgeThreatFlare {
  readonly side: EdgeFlareSide;
  readonly intensity: number;
  readonly color: EdgeFlareColor;
}

export interface RadarBlip {
  readonly rx: number;
  readonly ry: number;
  readonly kind:
    | "enemy"
    | "trapped_enemy"
    | "sliding_bubble"
    | "dynamite_lit"
    | "jewel"
    | "pearl"
    | "ink_trap";
}

export interface RadarSegment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly kind: "wall" | "current";
}

export interface ReefRadarSnapshot {
  readonly cameraYawRad: number;
  readonly pip: {
    readonly rx: number;
    readonly ry: number;
    readonly coneAngleRad: number;
  };
  readonly caldera: {
    readonly rx: number;
    readonly ry: number;
    readonly r: number;
  } | null;
  readonly segments: readonly RadarSegment[];
  readonly blips: readonly RadarBlip[];
  readonly edgeFlares: readonly EdgeThreatFlare[];
}

export interface DeriveReefRadarOptions {
  /** Include static walls/currents, caldera ring, and entity blips (false computes edge flares only). */
  readonly includeMap?: boolean;
}

const MAX_THREAT_DISTANCE_TILES = 4.2;
const ARENA_CENTER_X = (ARENA_WIDTH - 1) * 0.5;
const ARENA_CENTER_Y = (ARENA_HEIGHT - 1) * 0.5;
const ARENA_MAX_RADIUS = Math.hypot(
  (ARENA_WIDTH + 1) * 0.5,
  (ARENA_HEIGHT + 1) * 0.5,
);

function rotateIntoRadar(
  tileX: number,
  tileY: number,
  cosYaw: number,
  sinYaw: number,
): { readonly rx: number; readonly ry: number } {
  const dx = (tileX - ARENA_CENTER_X) / ARENA_MAX_RADIUS;
  const dy = (tileY - ARENA_CENTER_Y) / ARENA_MAX_RADIUS;
  return {
    rx: dx * cosYaw - dy * sinYaw,
    ry: dx * sinYaw + dy * cosYaw,
  };
}

function cardinalDirScreenAngleRad(
  facing: CardinalDir,
  cameraYawRad: number,
): number {
  let worldAngle = -Math.PI * 0.5; // up -> North (-Y)
  if (facing === "right") {
    worldAngle = 0;
  } else if (facing === "down") {
    worldAngle = Math.PI * 0.5;
  } else if (facing === "left") {
    worldAngle = Math.PI;
  }
  return worldAngle + cameraYawRad;
}

function pushThreatFlare(
  bestBySide: Map<EdgeFlareSide, EdgeThreatFlare>,
  threatX: number,
  threatY: number,
  pipX: number,
  pipY: number,
  cosYaw: number,
  sinYaw: number,
  color: EdgeFlareColor,
): void {
  const tx = threatX - pipX;
  const ty = threatY - pipY;
  const dist = Math.hypot(tx, ty);
  if (dist > MAX_THREAT_DISTANCE_TILES || dist <= 1e-4) {
    return;
  }
  const camRight = tx * cosYaw - ty * sinYaw;
  const camBack = tx * sinYaw + ty * cosYaw;
  const intensity =
    Math.round(
      Math.max(0.18, Math.min(1, 1 - dist / MAX_THREAT_DISTANCE_TILES)) * 100,
    ) / 100;

  let side: EdgeFlareSide;
  if (camBack > 0.35 && Math.abs(camBack) >= Math.abs(camRight) * 0.75) {
    side = "bottom";
  } else if (Math.abs(camRight) >= Math.abs(camBack)) {
    side = camRight >= 0 ? "right" : "left";
  } else {
    side = "top";
  }

  const prev = bestBySide.get(side);
  if (prev === undefined || intensity > prev.intensity) {
    bestBySide.set(side, { side, intensity, color });
  }
}

interface RawStaticSegment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly kind: "wall" | "current";
}

interface CachedLevelRadarGeometry {
  readonly rawSegments: readonly RawStaticSegment[];
  lastYaw: number;
  rotatedSegments: readonly RadarSegment[];
}

const staticSegmentCache = new WeakMap<
  object,
  Map<number, CachedLevelRadarGeometry>
>();

function scanStaticSegments(
  arena: RunState["arena"],
): readonly RawStaticSegment[] {
  const raw: RawStaticSegment[] = [];
  for (let y = 0; y < arena.height; y += 1) {
    for (let x = 0; x < arena.width; x += 1) {
      if (arena.walls[y]?.[x] === true) {
        raw.push({
          x1: x - 0.32,
          y1: y - 0.32,
          x2: x + 0.32,
          y2: y + 0.32,
          kind: "wall",
        });
      }
      const cur = arena.currentGrid?.[y]?.[x];
      if (cur === "up" || cur === "down" || cur === "left" || cur === "right") {
        const dx = cur === "right" ? 0.35 : cur === "left" ? -0.35 : 0;
        const dy = cur === "down" ? 0.35 : cur === "up" ? -0.35 : 0;
        raw.push({
          x1: x - dx,
          y1: y - dy,
          x2: x + dx,
          y2: y + dy,
          kind: "current",
        });
      }
    }
  }
  return raw;
}

function rotateStaticSegments(
  rawSegments: readonly RawStaticSegment[],
  cosYaw: number,
  sinYaw: number,
): readonly RadarSegment[] {
  return rawSegments.map((seg) => {
    const p1 = rotateIntoRadar(seg.x1, seg.y1, cosYaw, sinYaw);
    const p2 = rotateIntoRadar(seg.x2, seg.y2, cosYaw, sinYaw);
    return {
      x1: p1.rx,
      y1: p1.ry,
      x2: p2.rx,
      y2: p2.ry,
      kind: seg.kind,
    };
  });
}

function getCachedStaticSegments(
  state: Readonly<RunState>,
  safeYaw: number,
  cosYaw: number,
  sinYaw: number,
): readonly RadarSegment[] {
  const levelDef = state.levels[state.levelIndex];
  const bossPhase = state.arena.boss?.phase ?? -1;
  if (levelDef === undefined) {
    return rotateStaticSegments(
      scanStaticSegments(state.arena),
      cosYaw,
      sinYaw,
    );
  }
  let byPhase = staticSegmentCache.get(levelDef);
  if (byPhase === undefined) {
    byPhase = new Map<number, CachedLevelRadarGeometry>();
    staticSegmentCache.set(levelDef, byPhase);
  }
  let entry = byPhase.get(bossPhase);
  if (entry === undefined) {
    const rawSegments = scanStaticSegments(state.arena);
    entry = {
      rawSegments,
      lastYaw: safeYaw,
      rotatedSegments: rotateStaticSegments(rawSegments, cosYaw, sinYaw),
    };
    byPhase.set(bossPhase, entry);
    return entry.rotatedSegments;
  }
  if (entry.lastYaw !== safeYaw) {
    entry.lastYaw = safeYaw;
    entry.rotatedSegments = rotateStaticSegments(
      entry.rawSegments,
      cosYaw,
      sinYaw,
    );
  }
  return entry.rotatedSegments;
}

/**
 * Derive a camera-oriented circular astrolabe radar snapshot and screen-edge
 * caustic threat flares from pure simulation state.
 */
export function deriveReefRadarSnapshot(
  state: Readonly<RunState>,
  cameraYawRad = 0,
  options?: DeriveReefRadarOptions,
): ReefRadarSnapshot {
  const safeYaw = Number.isFinite(cameraYawRad) ? cameraYawRad : 0;
  const includeMap = options?.includeMap ?? true;
  const cosYaw = Math.cos(safeYaw);
  const sinYaw = Math.sin(safeYaw);
  const { arena } = state;

  const segments = includeMap
    ? getCachedStaticSegments(state, safeYaw, cosYaw, sinYaw)
    : [];

  const blips: RadarBlip[] = [];
  const bestBySide = new Map<EdgeFlareSide, EdgeThreatFlare>();
  const pipX = arena.pip.x;
  const pipY = arena.pip.y;

  for (let y = 0; y < arena.height; y += 1) {
    for (let x = 0; x < arena.width; x += 1) {
      const b = arena.bubbles.resting[y]?.[x] ?? null;
      if (b === null) {
        continue;
      }
      if (b.kind === "jewel") {
        if (includeMap) {
          const pt = rotateIntoRadar(b.x, b.y, cosYaw, sinYaw);
          blips.push({ rx: pt.rx, ry: pt.ry, kind: "jewel" });
        }
      } else if (b.fuseTicksRemaining !== undefined) {
        if (includeMap) {
          const pt = rotateIntoRadar(b.x, b.y, cosYaw, sinYaw);
          blips.push({ rx: pt.rx, ry: pt.ry, kind: "dynamite_lit" });
        }
        pushThreatFlare(
          bestBySide,
          b.x,
          b.y,
          pipX,
          pipY,
          cosYaw,
          sinYaw,
          "amber",
        );
      }
    }
  }

  for (const s of arena.bubbles.sliding) {
    if (includeMap) {
      const pt = rotateIntoRadar(s.x, s.y, cosYaw, sinYaw);
      blips.push({ rx: pt.rx, ry: pt.ry, kind: "sliding_bubble" });
    }
    pushThreatFlare(
      bestBySide,
      s.x,
      s.y,
      pipX,
      pipY,
      cosYaw,
      sinYaw,
      s.fuseTicksRemaining !== undefined ? "crimson" : "amber",
    );
  }

  for (const trap of arena.inkTraps) {
    if (includeMap) {
      const pt = rotateIntoRadar(trap.x, trap.y, cosYaw, sinYaw);
      blips.push({ rx: pt.rx, ry: pt.ry, kind: "ink_trap" });
    }
    pushThreatFlare(
      bestBySide,
      trap.x,
      trap.y,
      pipX,
      pipY,
      cosYaw,
      sinYaw,
      "crimson",
    );
  }

  for (const enemy of arena.enemies) {
    const trapped = enemy.state === "trapped" || enemy.state === "incubating";
    if (includeMap) {
      const pt = rotateIntoRadar(enemy.x, enemy.y, cosYaw, sinYaw);
      blips.push({
        rx: pt.rx,
        ry: pt.ry,
        kind: trapped ? "trapped_enemy" : "enemy",
      });
    }
    if (!trapped) {
      pushThreatFlare(
        bestBySide,
        enemy.x,
        enemy.y,
        pipX,
        pipY,
        cosYaw,
        sinYaw,
        "crimson",
      );
    }
  }

  if (includeMap) {
    for (const d of arena.drifters) {
      const pt = rotateIntoRadar(d.x, d.y, cosYaw, sinYaw);
      blips.push({ rx: pt.rx, ry: pt.ry, kind: "pearl" });
    }
  }

  const pipPt = rotateIntoRadar(pipX, pipY, cosYaw, sinYaw);
  const caldera =
    includeMap && arena.boss !== undefined && arena.boss.hp > 0
      ? {
          ...rotateIntoRadar(
            arena.boss.anchorX + (arena.boss.width - 1) * 0.5,
            arena.boss.anchorY + (arena.boss.height - 1) * 0.5,
            cosYaw,
            sinYaw,
          ),
          r: 1.65 / ARENA_MAX_RADIUS,
        }
      : null;

  return {
    cameraYawRad: safeYaw,
    pip: {
      rx: pipPt.rx,
      ry: pipPt.ry,
      coneAngleRad: cardinalDirScreenAngleRad(arena.pip.facing, safeYaw),
    },
    caldera,
    segments,
    blips,
    edgeFlares: [...bestBySide.values()],
  };
}

/**
 * Draw the frameless circular wireframe Astrolabe Reef Radar onto a transparent canvas.
 */
export function drawAstrolabeRadar(
  canvas: HTMLCanvasElement,
  snapshot: ReefRadarSnapshot,
  reducedMotion: boolean,
): void {
  const ctx =
    typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
  if (ctx === null) {
    return;
  }

  const w = canvas.width;
  const h = canvas.height;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const radius = Math.max(12, Math.min(w, h) * 0.44);

  ctx.clearRect(0, 0, w, h);

  // Outer ghostly ivory/cyan architectural rings (no filled box background)
  ctx.save();
  ctx.strokeStyle = "rgba(232, 224, 198, 0.36)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "rgba(116, 242, 255, 0.22)";
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.72, 0, Math.PI * 2);
  ctx.stroke();

  // Rotating compass ticks (North tick accented in warm gold)
  for (let i = 0; i < 4; i += 1) {
    const a = -Math.PI * 0.5 + snapshot.cameraYawRad + (i * Math.PI) / 2;
    const ix = cx + Math.cos(a) * (radius - 4);
    const iy = cy + Math.sin(a) * (radius - 4);
    const ox = cx + Math.cos(a) * (radius + 3);
    const oy = cy + Math.sin(a) * (radius + 3);
    ctx.strokeStyle =
      i === 0 ? "rgba(255, 214, 102, 0.85)" : "rgba(232, 224, 198, 0.38)";
    ctx.beginPath();
    ctx.moveTo(ix, iy);
    ctx.lineTo(ox, oy);
    ctx.stroke();
  }

  // Internal walls & hydrodynamic current vectors
  for (const seg of snapshot.segments) {
    ctx.strokeStyle =
      seg.kind === "current"
        ? "rgba(116, 242, 255, 0.34)"
        : "rgba(232, 224, 198, 0.28)";
    ctx.lineWidth = seg.kind === "current" ? 1.2 : 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + seg.x1 * radius, cy + seg.y1 * radius);
    ctx.lineTo(cx + seg.x2 * radius, cy + seg.y2 * radius);
    ctx.stroke();
  }

  // Volcanic Caldera ring
  if (snapshot.caldera !== null) {
    ctx.strokeStyle = "rgba(255, 118, 56, 0.68)";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(
      cx + snapshot.caldera.rx * radius,
      cy + snapshot.caldera.ry * radius,
      snapshot.caldera.r * radius,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
  }

  // Pip directional view cone
  const px = cx + snapshot.pip.rx * radius;
  const py = cy + snapshot.pip.ry * radius;
  ctx.fillStyle = reducedMotion
    ? "rgba(255, 224, 128, 0.16)"
    : "rgba(116, 242, 255, 0.18)";
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.arc(
    px,
    py,
    radius * 0.28,
    snapshot.pip.coneAngleRad - 0.48,
    snapshot.pip.coneAngleRad + 0.48,
  );
  ctx.closePath();
  ctx.fill();

  // Entity blips
  for (const blip of snapshot.blips) {
    const bx = cx + blip.rx * radius;
    const by = cy + blip.ry * radius;
    let color = "rgba(255, 108, 128, 0.92)";
    let r = 2.4;
    if (blip.kind === "trapped_enemy") {
      color = "rgba(130, 215, 255, 0.72)";
      r = 2.0;
    } else if (blip.kind === "sliding_bubble") {
      color = "rgba(116, 242, 255, 0.95)";
      r = 2.3;
    } else if (blip.kind === "dynamite_lit") {
      color = "rgba(255, 166, 64, 0.96)";
      r = 2.6;
    } else if (blip.kind === "jewel") {
      color = "rgba(92, 245, 178, 0.92)";
      r = 2.1;
    } else if (blip.kind === "pearl") {
      color = "rgba(255, 224, 102, 0.98)";
      r = 2.6;
    }
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hero Pip center pip
  ctx.fillStyle = "#FFF4D2";
  ctx.beginPath();
  ctx.arc(px, py, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
