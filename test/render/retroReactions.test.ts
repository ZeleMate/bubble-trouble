import { Window } from "happy-dom";
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_RENDERER_OPTIONS,
  type RenderFrame,
} from "../../src/render/renderer.js";
import {
  planRetroScene,
  type RetroScenePlan,
} from "../../src/render/retro/animationPlanner.js";
import {
  INITIAL_RETRO_VFX_STATE,
  RETRO_KNOCKOUT_FRAMES,
  RETRO_PARTY_BEAT_FRAMES,
  advanceVfxState,
  type RetroVfxState,
} from "../../src/render/retro/retroEffects.js";
import { HUD_DIVIDER_Y } from "../../src/render/retro/layoutPlanner.js";
import { RetroRenderer } from "../../src/render/retro/retroRenderer.js";
import { getPanicBadgeBuffer } from "../../src/render/retro/retroVfx.js";
import {
  RETRO_TILE_SIZE,
  type SpriteAtlas,
} from "../../src/render/retro/spriteManifest.js";
import {
  SHOWCASE_LEVELS,
  createInitialRunState,
  type EnemyState,
  type RunState,
  type SimEvent,
} from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";

function playingState(): RunState {
  const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
    mode: "classic",
    seed: 1,
  });
  return { ...base, phase: "playing", phaseTicksRemaining: 0 };
}

function crushEvent(comboCount = 1, x = 4, y = 4, entityId = 11): SimEvent {
  return {
    type: "enemyCrushed",
    tick: 10,
    entityId,
    archetype: "urchin",
    x,
    y,
    comboCount,
    points: 100 * comboCount,
    bounces: 0,
    multiplier: 1,
  };
}

function stepRetro(
  state: RunState,
  events: readonly SimEvent[],
  frames: number,
  options: {
    readonly reducedMotion?: boolean;
    readonly simSpeedMultiplier?: number;
  } = {},
): { readonly vfx: RetroVfxState; readonly plan: RetroScenePlan } {
  const resolved = {
    ...DEFAULT_RENDERER_OPTIONS,
    reducedMotion: options.reducedMotion ?? false,
  };
  let vfx = INITIAL_RETRO_VFX_STATE;
  let plan = planRetroScene(
    { prevState: state, currState: state, alpha: 1, events: [] },
    vfx,
    resolved,
  );
  for (let i = 0; i < frames; i += 1) {
    const frame: RenderFrame = {
      prevState: state,
      currState: state,
      alpha: 1,
      events: i === 0 ? events : [],
      ...(options.simSpeedMultiplier !== undefined
        ? { simSpeedMultiplier: options.simSpeedMultiplier }
        : {}),
    };
    vfx = advanceVfxState(vfx, frame, resolved, 1);
    plan = planRetroScene(frame, vfx, resolved);
  }
  return { vfx, plan };
}

describe("Retro playful reactions", () => {
  describe("panicking Enemies", () => {
    function enemyUnderThreat(
      enemyX: number,
      blocked: boolean,
      around: Partial<RunState["arena"]> = {},
      opts: {
        readonly reducedMotion?: boolean;
        readonly simSpeedMultiplier?: number;
      } = {},
    ) {
      const base = playingState();
      const enemy: EnemyState = {
        entityId: 50,
        archetype: "urchin",
        x: enemyX,
        y: 5,
        dir: "left",
        state: "active",
        stateTicks: 0,
      } as EnemyState;
      const resting = base.arena.bubbles.resting.map((row) =>
        row.map(() => null as (typeof row)[number]),
      );
      const row = resting[5];
      if (blocked && row !== undefined) {
        row[5] = { entityId: 77, kind: "clear", x: 5, y: 5 };
      }
      const state: RunState = {
        ...base,
        arena: {
          ...base.arena,
          ...around,
          enemies: [enemy],
          bubbles: {
            resting,
            sliding: [
              {
                entityId: 60,
                kind: "clear",
                x: 3,
                y: 5,
                dir: "right",
                remainingBounces: 0,
              } as RunState["arena"]["bubbles"]["sliding"][number],
            ],
          },
        },
      };
      return stepRetro(state, [], 2, opts).plan.enemies[0];
    }

    it("panics more as the Bubble gets closer and stretches/trembles unless blocked", () => {
      const close = enemyUnderThreat(4, false);
      const far = enemyUnderThreat(8, false);
      const blocked = enemyUnderThreat(8, true);
      const behind = enemyUnderThreat(1, false);
      const outOfRange = enemyUnderThreat(12, false);

      expect(close?.dread).toBeGreaterThan(far?.dread ?? 1);
      expect(far?.dread).toBeGreaterThan(0);
      expect(close?.scaleY).toBeGreaterThan(1);
      expect(close?.scaleX).toBeLessThan(1);
      expect(blocked?.dread).toBe(0);
      expect(blocked?.scaleY).toBeUndefined();
      expect(behind?.dread).toBe(0);
      expect(outOfRange?.dread).toBe(0);
    });

    it("stays calm when a wall, living Kraken, reduced motion or fast-forward applies", () => {
      const base = playingState();
      const walls = base.arena.walls.map((row, y) =>
        row.map((wall, x) => (x === 5 && y === 5 ? true : wall)),
      );
      expect(enemyUnderThreat(8, false, { walls })?.dread).toBe(0);

      const boss = SHOWCASE_LEVELS.map((_, i) =>
        createInitialRunState(SHOWCASE_LEVELS, {
          mode: "showcase",
          seed: 1,
          startLevelIndex: i,
        }),
      ).find((s) => s.arena.boss !== undefined)?.arena.boss;
      if (boss === undefined) {
        throw new Error("Expected a Showcase level with the Kraken");
      }
      const kraken = { ...boss, anchorX: 5, anchorY: 4 };
      expect(enemyUnderThreat(8, false, { boss: kraken })?.dread).toBe(0);
      expect(
        enemyUnderThreat(8, false, { boss: { ...kraken, hp: 0 } })?.dread,
      ).toBeGreaterThan(0);

      expect(
        enemyUnderThreat(4, false, {}, { reducedMotion: true })?.dread,
      ).toBe(0);
      expect(
        enemyUnderThreat(4, false, {}, { simSpeedMultiplier: 2 })?.dread,
      ).toBe(0);
    });

    it("bakes and caches a crisp 12x16 panic badge buffer", () => {
      const badge = getPanicBadgeBuffer();
      expect(badge.width).toBe(12);
      expect(badge.height).toBe(16);
      expect(getPanicBadgeBuffer()).toBe(badge);
      let opaque = 0;
      for (let i = 3; i < badge.data.length; i += 4) {
        if ((badge.data[i] ?? 0) > 200) opaque += 1;
      }
      expect(opaque).toBeGreaterThan(40);
    });
  });

  describe("tumbling crushed Enemies", () => {
    it("flattens on impact, tumbles away along an arc, and clears after its flight", () => {
      const state = playingState();
      const splat = stepRetro(state, [crushEvent(1, 3, 3, 21)], 3).plan
        .knockouts[0];
      expect(splat).toBeDefined();
      expect(splat?.squash).toBeGreaterThan(0.5);
      expect(splat?.scaleX).toBeGreaterThan(1.2);
      expect(splat?.scaleY).toBeLessThan(0.7);
      expect(splat?.rotationRad).toBe(0);

      const flying = stepRetro(state, [crushEvent(1, 3, 3, 21)], 24).plan
        .knockouts[0];
      expect(flying).toBeDefined();
      expect(Math.abs(flying?.rotationRad ?? 0)).toBeGreaterThan(2);
      expect(
        Math.hypot(
          (flying?.x ?? 0) - (splat?.x ?? 0),
          (flying?.y ?? 0) - (splat?.y ?? 0),
        ),
      ).toBeGreaterThan(20);

      const done = stepRetro(
        state,
        [crushEvent(1, 3, 3, 21)],
        Math.ceil(RETRO_KNOCKOUT_FRAMES) + 2,
      );
      expect(done.plan.knockouts).toHaveLength(0);
    });

    it("suppresses knockouts under reduced motion and fast-forward", () => {
      const state = playingState();
      expect(
        stepRetro(state, [crushEvent()], 12, { reducedMotion: true }).plan
          .knockouts,
      ).toEqual([]);
      expect(
        stepRetro(state, [crushEvent()], 12, { simSpeedMultiplier: 2 }).plan
          .knockouts,
      ).toEqual([]);
    });
  });

  describe("Pip's hops and spins", () => {
    it("hops after a crush, spins on combos, and keeps the stronger cheer", () => {
      const state = playingState();
      const calm = stepRetro(state, [], 6).plan.pip;
      const single = stepRetro(state, [crushEvent(1)], 6).plan.pip;
      expect(calm.cheer).toBe(0);
      expect(calm.hopPx).toBe(0);
      expect(single.cheer).toBeGreaterThan(0.9);
      expect(single.hopPx).toBeGreaterThan(0);
      expect(single.y).toBeLessThan(calm.y);
      expect(single.scaleY).toBeGreaterThan(1);

      const comboFrames = [3, 6, 10, 14, 18].map(
        (f) => stepRetro(state, [crushEvent(4)], f).plan.pip.spriteId,
      );
      expect(new Set(comboFrames).size).toBeGreaterThan(1);

      const kept = stepRetro(state, [crushEvent(5), crushEvent(1)], 1).vfx
        .cheer;
      expect(kept?.spins).toBe(2);

      const settled = stepRetro(state, [crushEvent(1)], 90).plan.pip;
      expect(settled.cheer).toBe(0);
      expect(settled.hopPx).toBe(0);
      expect(settled.y).toBe(calm.y);

      const reduced = stepRetro(state, [crushEvent(4)], 6, {
        reducedMotion: true,
      }).plan.pip;
      expect(reduced.cheer).toBe(0);
      expect(reduced.hopPx).toBe(0);
      expect(reduced.y).toBe(calm.y);
    });

    it("suppresses hops when Pip is dying", () => {
      const dying: RunState = {
        ...playingState(),
        phase: "player_dying",
        phaseTicksRemaining: 20,
      };
      const pip = stepRetro(dying, [crushEvent(4)], 6).plan.pip;
      expect(pip.cheer).toBe(0);
      expect(pip.hopPx).toBe(0);
      expect(pip.celebrating).toBe(false);
    });
  });

  describe("level-clear party", () => {
    it("ripples waves so resting Bubbles hop, spins Pip, bursts stars, and stops with the phase", () => {
      const won: RunState = { ...playingState(), phase: "level_clear" };
      const hopped = new Set<string>();
      const pipSprites = new Set<string>();
      let maxStars = 0;

      for (let frames = 1; frames <= 42; frames += 3) {
        const { plan } = stepRetro(won, [], frames);
        expect(plan.pip.celebrating).toBe(true);
        pipSprites.add(plan.pip.spriteId);
        maxStars = Math.max(maxStars, plan.scatterStars.length);
        for (const bubble of plan.bubbles) {
          if (bubble.hopPx > 0) {
            hopped.add(
              `${String(bubble.x)},${String(bubble.y + bubble.hopPx)}`,
            );
          }
        }
      }

      const totalBubbles = stepRetro(won, [], 1).plan.bubbles.length;
      expect(hopped.size).toBe(totalBubbles);
      expect(pipSprites.size).toBeGreaterThan(1);
      expect(maxStars).toBeGreaterThan(10);

      const multiBeat = stepRetro(
        won,
        [],
        Math.ceil(RETRO_PARTY_BEAT_FRAMES * 2.2),
      );
      expect(multiBeat.vfx.partyWaves.length).toBeGreaterThan(1);

      expect(stepRetro(playingState(), [], 15).vfx.partyFrames).toBeNull();
      const calm = stepRetro(won, [], 15, { reducedMotion: true });
      expect(calm.vfx.partyFrames).toBeNull();
      expect(calm.plan.bubbles.every((b) => b.hopPx === 0)).toBe(true);
      expect(calm.plan.pip.celebrating).toBe(false);
    });
  });

  describe("RetroRenderer transforms, panic badge, and knockout clipping", () => {
    it("draws panic badges, scaled/rotated knockouts, and clips knockouts above the HUD", async () => {
      const win = new Window();
      const doc = win.document;
      const container = doc.createElement("div") as unknown as HTMLElement;
      Object.defineProperty(container, "clientWidth", {
        value: 640,
        configurable: true,
      });
      Object.defineProperty(container, "clientHeight", {
        value: 480,
        configurable: true,
      });

      const rotates: number[] = [];
      const clips: (readonly [number, number, number, number])[] = [];
      const ctx = {
        imageSmoothingEnabled: true,
        globalAlpha: 1,
        fillStyle: "",
        strokeStyle: "",
        lineWidth: 1,
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn((r: number) => rotates.push(r)),
        scale: vi.fn(),
        beginPath: vi.fn(),
        rect: vi.fn((x: number, y: number, w: number, h: number) =>
          clips.push([x, y, w, h]),
        ),
        clip: vi.fn(),
        clearRect: vi.fn(),
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        setLineDash: vi.fn(),
        drawImage: vi.fn(),
        createImageData: vi.fn((w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
        })),
        putImageData: vi.fn(),
      } as unknown as CanvasRenderingContext2D;

      const blankTile = {
        kind: "pixel_buffer" as const,
        width: RETRO_TILE_SIZE,
        height: RETRO_TILE_SIZE,
        data: new Uint8ClampedArray(RETRO_TILE_SIZE * RETRO_TILE_SIZE * 4),
      };
      const stubAtlas: SpriteAtlas = {
        tileSize: RETRO_TILE_SIZE,
        getFrame: () => ({
          source: blankTile,
          sx: 0,
          sy: 0,
          sw: RETRO_TILE_SIZE,
          sh: RETRO_TILE_SIZE,
        }),
        getFrameCount: () => 4,
        getSeabedTile: () => blankTile,
      };
      let nowMs = 0;
      const renderer = new RetroRenderer({
        atlas: stubAtlas,
        createCanvas: () => {
          const canvas = doc.createElement(
            "canvas",
          ) as unknown as HTMLCanvasElement;
          canvas.getContext = vi.fn(
            () => ctx,
          ) as unknown as typeof canvas.getContext;
          return canvas;
        },
        observeResize: () => () => undefined,
        now: () => nowMs,
      });
      await renderer.mount(container);

      const base = playingState();
      const threatEnemy: EnemyState = {
        entityId: 91,
        archetype: "crab",
        x: 5,
        y: 5,
        dir: "left",
        state: "active",
        stateTicks: 0,
      } as EnemyState;
      const resting = base.arena.bubbles.resting.map((row) =>
        row.map(() => null as (typeof row)[number]),
      );
      const state: RunState = {
        ...base,
        arena: {
          ...base.arena,
          enemies: [threatEnemy],
          bubbles: {
            resting,
            sliding: [
              {
                entityId: 92,
                kind: "clear",
                x: 3,
                y: 5,
                dir: "right",
                remainingBounces: 0,
              } as RunState["arena"]["bubbles"]["sliding"][number],
            ],
          },
        },
      };

      renderer.render({
        prevState: state,
        currState: state,
        alpha: 1,
        events: [crushEvent(2, 4, 4, 99)],
      });
      for (let i = 0; i < 15; i += 1) {
        nowMs += 1000 / 60;
        renderer.render({
          prevState: state,
          currState: state,
          alpha: 1,
          events: [],
        });
      }

      expect(rotates.some((r) => Math.abs(r) > 0.1)).toBe(true);
      expect(clips.some(([, , , h]) => h === HUD_DIVIDER_Y)).toBe(true);
      renderer.dispose();
    });
  });
});
