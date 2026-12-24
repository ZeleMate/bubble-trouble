import { describe, expect, it, vi } from "vitest";
import {
  deriveReefRadarSnapshot,
  drawAstrolabeRadar,
} from "../../src/app/reefRadar.js";
import {
  SHOWCASE_LEVELS,
  createInitialRunState,
  type RunState,
} from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";

describe("Astrolabe Reef Radar & Screen-Edge Threat Flares", () => {
  it("projects walls, currents, caldera, blips, and camera-rotated edge threat flares", () => {
    const base = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 7,
      startLevelIndex: 2,
    });
    const resting = base.arena.bubbles.resting.map((row, ry) =>
      row.map((cell, rx) => {
        if (ry === 4 && rx === 3) {
          return { entityId: 901, kind: "jewel" as const, x: 3, y: 4 };
        }
        if (ry === 4 && rx === 4) {
          return {
            entityId: 902,
            kind: "dynamite_std" as const,
            x: 4,
            y: 4,
            fuseTicksRemaining: 10,
          };
        }
        return cell;
      }),
    );

    const state: RunState = {
      ...base,
      tick: 30,
      phase: "playing",
      arena: {
        ...base.arena,
        pip: { ...base.arena.pip, x: 7, y: 7, facing: "up", alive: true },
        bubbles: {
          resting,
          sliding: [
            {
              entityId: 903,
              kind: "bounce2",
              x: 4.5,
              y: 7,
              dir: "right",
              remainingBounces: 2,
              launchGraceTicks: 0,
              startMultiplier: 1,
              slideKills: 0,
              currentDeflections: 0,
            },
          ],
        },
        enemies: [
          {
            entityId: 911,
            archetype: "crab",
            state: "active",
            x: 7,
            y: 9.2, // behind Pip when camera faces North (yaw = 0) -> bottom flare
            dir: "up",
            stateTicks: 0,
            cooldownTicks: 0,
          },
          {
            entityId: 912,
            archetype: "jelly",
            state: "trapped",
            x: 11,
            y: 4,
            dir: "down",
            stateTicks: 12,
            cooldownTicks: 0,
          },
        ],
        inkTraps: [
          {
            entityId: 913,
            x: 9.5,
            y: 7,
            dir: "left",
            hasBounced: false,
            ownerId: 911,
          },
        ],
        drifters: [
          {
            entityId: 914,
            kind: "pearl",
            letter: "P",
            x: 5,
            y: 5,
            spawnTick: 1,
          },
        ],
      },
    };

    const northSnap = deriveReefRadarSnapshot(state, 0);
    expect(northSnap.caldera).not.toBeNull();
    expect(northSnap.segments.some((s) => s.kind === "current")).toBe(true);
    expect(northSnap.blips.some((b) => b.kind === "jewel")).toBe(true);
    expect(northSnap.blips.some((b) => b.kind === "dynamite_lit")).toBe(true);
    expect(northSnap.blips.some((b) => b.kind === "sliding_bubble")).toBe(true);
    expect(northSnap.blips.some((b) => b.kind === "enemy")).toBe(true);
    expect(northSnap.blips.some((b) => b.kind === "trapped_enemy")).toBe(true);
    expect(northSnap.blips.some((b) => b.kind === "ink_trap")).toBe(true);
    expect(northSnap.blips.some((b) => b.kind === "pearl")).toBe(true);

    // Enemy behind Pip -> bottom crimson; sliding bubble to left -> left amber; ink trap to right -> right crimson
    const bySide = new Map(northSnap.edgeFlares.map((f) => [f.side, f]));
    expect(bySide.get("bottom")?.color).toBe("crimson");
    expect(bySide.get("left")?.color).toBe("amber");
    expect(bySide.get("right")?.color).toBe("crimson");

    // Rotating 90° CCW (Q pressed once) puts the South enemy on the LEFT edge instead of BOTTOM
    const qSnap = deriveReefRadarSnapshot(state, Math.PI * 0.5);
    const qBySide = new Map(qSnap.edgeFlares.map((f) => [f.side, f]));
    expect(qBySide.get("left")?.color).toBe("crimson");
    expect(qBySide.get("bottom")?.color).toBe("crimson");
    expect(qSnap.pip.coneAngleRad).toBeCloseTo(0, 5);
  });

  it("draws the transparent wireframe astrolabe onto Canvas 2D and no-ops without context", () => {
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    const snap = deriveReefRadarSnapshot(base, 0);

    const noCtxCanvas = {
      width: 156,
      height: 156,
      getContext: () => null,
    } as unknown as HTMLCanvasElement;
    expect(() => {
      drawAstrolabeRadar(noCtxCanvas, snap, false);
    }).not.toThrow();

    const ctxStub = {
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      strokeStyle: "",
      fillStyle: "",
      lineWidth: 1,
    };
    const canvas = {
      width: 156,
      height: 156,
      getContext: () => ctxStub,
    } as unknown as HTMLCanvasElement;

    drawAstrolabeRadar(canvas, snap, false);
    expect(ctxStub.clearRect).toHaveBeenCalledWith(0, 0, 156, 156);
    expect(ctxStub.stroke).toHaveBeenCalled();
    expect(ctxStub.fill).toHaveBeenCalled();

    // Verify drawAstrolabeRadar with boss caldera & all blip variants
    const showcase = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 2,
      startLevelIndex: 2,
    });
    const showcaseSnap = deriveReefRadarSnapshot(showcase, -Math.PI * 0.5);
    drawAstrolabeRadar(canvas, showcaseSnap, true);
    expect(ctxStub.clearRect).toHaveBeenCalledTimes(2);
  });

  it("caches static map segments per level/phase and supports includeMap: false (edge flares only)", () => {
    const base = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 7,
      startLevelIndex: 2,
    });
    const state: RunState = {
      ...base,
      tick: 12,
      phase: "playing",
      arena: {
        ...base.arena,
        pip: { ...base.arena.pip, x: 7, y: 7, facing: "up", alive: true },
        enemies: [
          {
            entityId: 911,
            archetype: "crab",
            state: "active",
            x: 7,
            y: 9.2,
            dir: "up",
            stateTicks: 0,
            cooldownTicks: 0,
          },
        ],
      },
    };

    // includeMap: false skips static segments, blips, and caldera while keeping threat edge flares
    const flaresOnly = deriveReefRadarSnapshot(state, 0, {
      includeMap: false,
    });
    expect(flaresOnly.segments).toEqual([]);
    expect(flaresOnly.blips).toEqual([]);
    expect(flaresOnly.caldera).toBeNull();
    expect(flaresOnly.edgeFlares).toHaveLength(1);
    expect(flaresOnly.edgeFlares[0]?.side).toBe("bottom");
    expect(flaresOnly.edgeFlares[0]?.color).toBe("crimson");
    expect(flaresOnly.edgeFlares[0]?.intensity).toBeGreaterThan(0);

    // Consecutive ticks with freshly cloned walls/currentGrid hit the same cached segments reference
    const snap1 = deriveReefRadarSnapshot(state, 0);
    const clonedNextTick: RunState = {
      ...state,
      tick: 13,
      arena: {
        ...state.arena,
        walls: state.arena.walls.map((row) => [...row]),
        ...(state.arena.currentGrid !== undefined
          ? { currentGrid: state.arena.currentGrid.map((row) => [...row]) }
          : {}),
      },
    };
    const snap2 = deriveReefRadarSnapshot(clonedNextTick, 0);
    expect(snap2.segments).toBe(snap1.segments);

    // Rotating the camera or advancing boss phase refreshes the cached segments
    const rotated = deriveReefRadarSnapshot(clonedNextTick, Math.PI * 0.5);
    expect(rotated.segments).not.toBe(snap1.segments);

    const nextPhaseState: RunState = {
      ...clonedNextTick,
      arena: {
        ...clonedNextTick.arena,
        ...(clonedNextTick.arena.boss !== undefined
          ? { boss: { ...clonedNextTick.arena.boss, phase: 2 } }
          : {}),
      },
    };
    const nextPhaseSnap = deriveReefRadarSnapshot(nextPhaseState, 0);
    expect(nextPhaseSnap.segments).not.toBe(rotated.segments);

    // Out-of-bounds levelIndex falls back safely without caching
    const fallbackSnap = deriveReefRadarSnapshot(
      { ...state, levelIndex: 999 },
      0,
    );
    expect(fallbackSnap.segments.length).toBe(snap1.segments.length);
  });
});
