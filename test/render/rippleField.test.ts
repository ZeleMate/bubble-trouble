import { describe, expect, it } from "vitest";
import {
  RIPPLE_COLS,
  RIPPLE_ROWS,
  RippleField,
  planRippleMovers,
  planRippleSplashes,
  type RippleMover,
} from "../../src/render/modern/rippleField.js";
import {
  INITIAL_MODERN_VFX_STATE,
  planModernScene,
} from "../../src/render/modern/vfxPlanner3d.js";
import { DEFAULT_RENDERER_OPTIONS } from "../../src/render/renderer.js";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  createInitialRunState,
  type SimEvent,
} from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";

const FRAME_SEC = 1 / 60;

/** Slope along x and z and gathered light at a place, where 0 is flat water. */
function waterAt(
  field: RippleField,
  x: number,
  z: number,
): readonly [number, number, number] {
  const col = Math.floor((x / ARENA_WIDTH + 0.5) * RIPPLE_COLS);
  const row = Math.floor((z / ARENA_HEIGHT + 0.5) * RIPPLE_ROWS);
  const i = (row * RIPPLE_COLS + col) * 4;
  const read = (channel: number): number =>
    (field.texels[i + channel] ?? NaN) - 128;
  return [read(0), read(1), read(2)];
}

/** How far any place is from flat water. */
function unrest(field: RippleField): number {
  return field.texels.reduce(
    (most, texel) => Math.max(most, Math.abs(texel - 128)),
    0,
  );
}

function pip(x: number, z = 0): RippleMover {
  return { id: "pip", x, z, depth: 0.5 };
}

describe("the water over the Arena", () => {
  it("stays flat, and costs nothing, while nobody moves", () => {
    const field = new RippleField();
    for (let i = 0; i < 5; i += 1) {
      expect(field.advance([pip(1)], [], FRAME_SEC)).toBe(false);
    }
    expect(unrest(field)).toBe(0);
  });

  it("shows a wake behind a swimmer that spreads to both sides, then settles", () => {
    const field = new RippleField();
    for (let i = 0; i <= 40; i += 1) {
      field.advance([pip(-3 + i * 0.1)], [], FRAME_SEC);
    }
    // Pip is at x = 1. The water ahead hasn't felt it yet, the water behind has.
    const stir = (x: number, z: number): number =>
      Math.max(...waterAt(field, x, z).map(Math.abs));
    const behind = [-0.5, 0, 0.5, 1].map((z) => stir(-0.6, z));
    expect(Math.max(...behind)).toBeGreaterThan(8);
    expect(stir(4.5, 0)).toBe(0);
    // The same on both sides.
    expect(stir(-0.6, 0.94)).toBeCloseTo(stir(-0.6, -0.94), -1);

    let frames = 0;
    while (field.advance([pip(1)], [], FRAME_SEC)) {
      frames += 1;
      expect(frames).toBeLessThan(900);
    }
    expect(unrest(field)).toBe(0);
  });

  it("sends rings out from a splash and back from the walls", () => {
    const field = new RippleField();
    const splash = { x: 6, z: 0, radius: 1, height: 1.5 };
    field.advance([], [splash], FRAME_SEC);
    expect(waterAt(field, 6, 0)[2]).toBeGreaterThan(20);
    expect(waterAt(field, 3, 0)).toEqual([0, 0, 0]);
    let ring = 0;
    for (let i = 0; i < 90; i += 1) {
      field.advance([], [], FRAME_SEC);
      ring = Math.max(ring, waterAt(field, 3, 0)[2]);
    }
    expect(ring).toBeGreaterThan(3);
  });

  it("never blows up, whatever happens in it", () => {
    const field = new RippleField();
    for (let i = 0; i < 400; i += 1) {
      const splashes = Array.from({ length: 8 }, (_, n) => ({
        x: Math.sin(i * 1.3 + n) * 9,
        z: Math.cos(i * 0.7 + n * 2) * 6,
        radius: 1.5,
        height: i < 60 ? 1.5 : 0,
      }));
      field.advance([], i < 60 ? splashes : [], i % 7 === 0 ? 0.05 : FRAME_SEC);
    }
    expect(unrest(field)).toBeLessThan(40);
  });

  it("moves at the same speed on a fast display", () => {
    const splash = { x: 0, z: 0, radius: 0.8, height: 1 };
    const run = (rate: number): Uint8Array => {
      const field = new RippleField();
      for (let i = 0; i < rate / 2; i += 1) {
        field.advance([], i === 0 ? [splash] : [], 1 / rate);
      }
      return field.texels;
    };
    const slow = run(60);
    const fast = run(120);
    const apart = slow.reduce(
      (most, texel, i) => Math.max(most, Math.abs(texel - (fast[i] ?? 0))),
      0,
    );
    expect(apart).toBeLessThanOrEqual(6);
  });

  it("makes no wake for something that was put elsewhere", () => {
    const field = new RippleField();
    field.advance([pip(-5)], [], FRAME_SEC);
    expect(field.advance([pip(5)], [], FRAME_SEC)).toBe(false);
  });

  it("can be made flat at once", () => {
    const field = new RippleField();
    field.advance([], [{ x: 0, z: 0, radius: 1, height: 1 }], FRAME_SEC);
    expect(unrest(field)).toBeGreaterThan(0);
    expect(field.reset()).toBe(true);
    expect(unrest(field)).toBe(0);
    expect(field.reset()).toBe(false);
  });
});

describe("what stirs the water", () => {
  it("is everything that swims, but not Bubbles at rest", () => {
    const state = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 3,
    });
    const plan = planModernScene(
      { prevState: state, currState: state, alpha: 1, events: [] },
      INITIAL_MODERN_VFX_STATE,
      DEFAULT_RENDERER_OPTIONS,
    );
    const still = planRippleMovers(plan);
    expect(still[0]).toMatchObject({ id: "pip", x: plan.pip.x, z: plan.pip.z });
    const [first] = plan.bubbles;
    if (first === undefined) throw new Error("Expected a Bubble");
    expect(still.some(({ id }) => id === first.entityId)).toBe(false);
    const sliding = planRippleMovers({
      ...plan,
      bubbles: [{ ...first, isSliding: true }],
    });
    expect(sliding.some(({ id }) => id === first.entityId)).toBe(true);
  });

  it("is every hit, the big ones most", () => {
    const at = { tick: 1, entityId: 4, x: 5, y: 5 };
    const events = [
      { ...at, type: "dynamiteDetonated", kind: "dynamite_super" },
      { ...at, type: "dynamiteDetonated", kind: "dynamite_std" },
      { ...at, type: "enemyCrushed" },
      { ...at, type: "bubbleStopped" },
    ] as unknown as readonly SimEvent[];
    const force = events.map((event) => {
      const [splash] = planRippleSplashes([event]);
      return (splash?.height ?? 0) * (splash?.radius ?? 0) ** 2;
    });
    expect(force).toEqual(force.toSorted((a, b) => b - a));
    expect(force.at(-1)).toBeGreaterThan(0);
    const tiles = [
      { x: 1, y: 1 },
      { x: 2, y: 1 },
    ];
    for (const type of ["jewelFused", "bossSlam"]) {
      const event = { type, tick: 1, tiles } as unknown as SimEvent;
      expect(planRippleSplashes([event])).toHaveLength(2);
    }
    const quiet = { type: "levelCleared", tick: 1 } as unknown as SimEvent;
    expect(planRippleSplashes([quiet])).toEqual([]);
  });
});
