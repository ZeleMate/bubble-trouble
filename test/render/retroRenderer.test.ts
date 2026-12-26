import { Window } from "happy-dom";
import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_RENDERER_OPTIONS,
  createRenderer,
  type RenderFrame,
} from "../../src/render/index.js";
import { ProceduralSpriteAtlas } from "../../src/render/retro/proceduralAtlas.js";
import { RetroRenderer } from "../../src/render/retro/retroRenderer.js";
import { SheetSpriteAtlas } from "../../src/render/retro/sheetAtlas.js";
import {
  SHOWCASE_LEVELS,
  createInitialRunState,
  type RunState,
  type SimEvent,
} from "../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../src/sim/levels/act1.js";

function createSpy2dContext(withImageData = true) {
  const calls = {
    drawImage: 0,
    clearRect: 0,
    fillRect: 0,
    strokeRect: 0,
    fillText: 0,
    scale: 0,
    setLineDash: 0,
    putImageData: 0,
    rects: [] as (readonly [number, number, number, number])[],
    drawDestRects: [] as (readonly [number, number, number, number])[],
    translates: [] as (readonly [number, number])[],
  };

  const ctx = {
    imageSmoothingEnabled: true,
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn((x: number, y: number) => {
      calls.translates.push([x, y]);
    }),
    scale: vi.fn(() => {
      calls.scale += 1;
    }),
    rotate: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    clearRect: vi.fn(() => {
      calls.clearRect += 1;
    }),
    fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
      calls.fillRect += 1;
      calls.rects.push([x, y, w, h]);
    }),
    strokeRect: vi.fn(() => {
      calls.strokeRect += 1;
    }),
    fillText: vi.fn(() => {
      calls.fillText += 1;
    }),
    setLineDash: vi.fn(() => {
      calls.setLineDash += 1;
    }),
    drawImage: vi.fn(
      (
        _source: unknown,
        _sx: number,
        _sy: number,
        _sw: number,
        _sh: number,
        dx: number,
        dy: number,
        dw: number,
        dh: number,
      ) => {
        calls.drawImage += 1;
        calls.drawDestRects.push([dx, dy, dw, dh]);
      },
    ),
    ...(withImageData
      ? {
          createImageData: vi.fn((w: number, h: number) => ({
            width: w,
            height: h,
            data: new Uint8ClampedArray(w * h * 4),
          })),
          putImageData: vi.fn(() => {
            calls.putImageData += 1;
          }),
        }
      : {}),
  } as unknown as CanvasRenderingContext2D;

  return { ctx, calls };
}

describe("RetroRenderer and createRenderer seam", () => {
  it(
    "mounts into DOM, snaps logical canvas 640x480, scales integer/fit, draws sprites, the HUD strip & scanlines, and disposes cleanly",
    { timeout: 45_000 },
    async () => {
      const win = new Window();
      const doc = win.document;
      const container = doc.createElement("div") as unknown as HTMLElement;
      Object.defineProperty(container, "clientWidth", {
        value: 1300,
        configurable: true,
      });
      Object.defineProperty(container, "clientHeight", {
        value: 1000,
        configurable: true,
      });

      const spy = createSpy2dContext();
      const resizeRef: { cb: (() => void) | null } = { cb: null };
      const disconnectSpy = vi.fn();

      const renderer = new RetroRenderer({
        createCanvas: () => {
          const canvas = doc.createElement(
            "canvas",
          ) as unknown as HTMLCanvasElement;
          vi.spyOn(canvas, "getContext").mockImplementation((kind: string) =>
            kind === "2d" ? spy.ctx : null,
          );
          return canvas;
        },
        observeResize: (_el, cb) => {
          resizeRef.cb = cb;
          return disconnectSpy;
        },
      });

      await renderer.mount(container);

      const mountedCanvas = container.querySelector("canvas");
      expect(mountedCanvas).not.toBeNull();
      expect(mountedCanvas?.width).toBe(640);
      expect(mountedCanvas?.height).toBe(480);
      expect(mountedCanvas?.style.imageRendering).toBe("pixelated");
      expect(mountedCanvas?.style.width).toBe("1300px");
      expect(mountedCanvas?.style.height).toBe("975px");

      const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
        mode: "classic",
        seed: 1,
      });
      const state: RunState = {
        ...base,
        tick: 12,
        phase: "playing",
        arena: {
          ...base.arena,
          pip: { ...base.arena.pip, facing: "left" },
          bubbles: {
            resting: base.arena.bubbles.resting,
            sliding: [
              {
                entityId: 901,
                kind: "bounce2",
                x: 5,
                y: 5,
                dir: "right",
                remainingBounces: 0,
                launchGraceTicks: 0,
                startMultiplier: 1,
                slideKills: 0,
                currentDeflections: 0,
              },
              {
                entityId: 902,
                kind: "dynamite_std",
                x: 6,
                y: 5,
                dir: "left",
                remainingBounces: 0,
                launchGraceTicks: 0,
                startMultiplier: 1,
                slideKills: 0,
                currentDeflections: 0,
                fuseTicksRemaining: 15,
              },
            ],
          },
          enemies: [
            {
              entityId: 950,
              archetype: "crab",
              state: "active",
              x: 8,
              y: 5,
              dir: "left",
              stateTicks: 0,
              cooldownTicks: 0,
              telegraphKind: "push",
              telegraphTicksRemaining: 8,
              pushTarget: { x: 7, y: 5 },
            },
          ],
        },
      };
      const frame: RenderFrame = {
        prevState: state,
        currState: state,
        alpha: 0.5,
        events: [],
      };

      renderer.render(frame);
      expect(spy.calls.clearRect).toBe(1);
      // The atlas and the seabed.
      const initialUploads = spy.calls.putImageData;
      expect(initialUploads).toBeGreaterThanOrEqual(2);
      expect(spy.calls.drawDestRects.slice(0, 6)).toEqual([
        [0, 0, 256, 256],
        [256, 0, 256, 256],
        [512, 0, 128, 256],
        [0, 256, 256, 224],
        [256, 256, 256, 224],
        [512, 256, 128, 224],
      ]);
      // Floor tiles are NOT overdrawn per 40x40 cell; only seabed + playfield sprites.
      expect(spy.calls.drawImage).toBeLessThan(140);
      expect(spy.calls.scale).toBeGreaterThan(0);
      expect(spy.calls.strokeRect).toBeGreaterThan(0);
      // The strip is only darkened. The shell shows the HUD on it.
      expect(spy.calls.rects).toContainEqual([0, 440, 640, 40]);
      expect(spy.calls.fillText).toBe(0);
      expect(spy.calls.drawDestRects.filter(([, dy]) => dy >= 440)).toEqual([]);

      const fillBeforeScanlines = spy.calls.fillRect;
      renderer.setOptions({
        ...DEFAULT_RENDERER_OPTIONS,
        scanlines: true,
        retroScaling: "fit",
      });
      // Cached PixelBuffers (atlas + seabed) do not re-upload on re-render.
      expect(spy.calls.putImageData).toBe(initialUploads);
      // One scanline every other row of the 480 px canvas: 240 rows
      expect(spy.calls.fillRect - fillBeforeScanlines).toBeGreaterThanOrEqual(
        240,
      );

      Object.defineProperty(container, "clientWidth", {
        value: 960,
        configurable: true,
      });
      Object.defineProperty(container, "clientHeight", {
        value: 720,
        configurable: true,
      });
      resizeRef.cb?.();
      expect(mountedCanvas?.style.width).toBe("960px");
      expect(mountedCanvas?.style.height).toBe("720px");

      renderer.setOptions({
        ...DEFAULT_RENDERER_OPTIONS,
        scanlines: true,
        retroScaling: "integer",
      });
      expect(mountedCanvas?.style.width).toBe("640px");
      expect(mountedCanvas?.style.height).toBe("480px");

      renderer.dispose();
      expect(disconnectSpy).toHaveBeenCalledTimes(1);
      expect(container.querySelector("canvas")).toBeNull();

      // Post-dispose render is a safe no-op
      const drawsAfterDispose = spy.calls.drawImage;
      renderer.render(frame);
      expect(spy.calls.drawImage).toBe(drawsAfterDispose);

      win.close();
    },
  );

  it("throws when 2D context is unavailable and respects createRenderer seam", async () => {
    const win = new Window();
    const container = win.document.createElement(
      "div",
    ) as unknown as HTMLElement;

    const renderer = new RetroRenderer({
      createCanvas: () =>
        win.document.createElement("canvas") as unknown as HTMLCanvasElement,
    });

    await expect(renderer.mount(container)).rejects.toThrow(
      "2D canvas rendering context",
    );

    const seamRetro = await createRenderer("retro");
    expect(seamRetro).toBeInstanceOf(RetroRenderer);

    const seamModern = await createRenderer("modern");
    expect(typeof seamModern.mount).toBe("function");
    expect(typeof seamModern.render).toBe("function");
    expect(typeof seamModern.setOptions).toBe("function");
    expect(typeof seamModern.dispose).toBe("function");
    seamModern.dispose();

    win.close();
  });

  it("loads the sprite sheets in a browser and falls back with a console warning when that fails", async () => {
    const onWarn = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const fetchStub = vi.fn(() => Promise.reject(new Error("offline")));
    vi.stubGlobal("Image", vi.fn());
    vi.stubGlobal("fetch", fetchStub);
    try {
      expect(await createRenderer("retro")).toBeInstanceOf(RetroRenderer);
      expect(fetchStub).toHaveBeenCalledWith("/assets/sprites/manifest.json");
      expect(onWarn).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining("offline"),
      );

      // A caller's own atlas is used as it is.
      fetchStub.mockClear();
      await createRenderer("retro", { atlas: new ProceduralSpriteAtlas() });
      expect(fetchStub).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      onWarn.mockRestore();
    }
  });

  it("draws the sheet's seabed, lives icon and trapped Urchin instead of the procedural ones", async () => {
    const win = new Window();
    const doc = win.document;
    const container = doc.createElement("div") as unknown as HTMLElement;
    const sheet = {
      width: 80,
      height: 80,
      getContext: () => null,
    } as unknown as HTMLCanvasElement;
    const frames = [{ sx: 40, sy: 0, sw: 40, sh: 40 }];
    const { atlas } = SheetSpriteAtlas.fromManifest(
      {
        schemaVersion: 1,
        tileSize: 40,
        sheets: {
          custom: { src: "/assets/custom.png", width: 80, height: 80 },
        },
        seabeds: { act1_shallows: "custom" },
        sprites: {
          pip_idle: { sheet: "custom", frames },
          urchin_trapped: { sheet: "custom", frames },
        },
      },
      { custom: sheet },
    );
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 3,
    });
    const state: RunState = {
      ...base,
      phase: "playing",
      arena: {
        ...base.arena,
        enemies: [
          {
            entityId: 90,
            archetype: "urchin",
            state: "trapped",
            x: 2,
            y: 2,
            dir: "up",
            stateTicks: 100,
            cooldownTicks: 0,
          },
        ],
      },
    };
    const draws: unknown[][] = [];
    const spy = createSpy2dContext();
    vi.spyOn(spy.ctx, "drawImage").mockImplementation((...call: unknown[]) => {
      if (call[0] === sheet) {
        draws.push(call);
      }
    });
    const renderer = new RetroRenderer({
      atlas,
      createCanvas: () => {
        const c = doc.createElement("canvas") as unknown as HTMLCanvasElement;
        vi.spyOn(c, "getContext").mockImplementation(() => spy.ctx);
        return c;
      },
    });
    await renderer.mount(container);
    renderer.render({
      prevState: state,
      currState: state,
      alpha: 1,
      events: [],
    });
    renderer.dispose();

    const size = (call: unknown[]): string => call.slice(-2).join("x");
    // 640 × 480 px in 80 px tiles.
    expect(draws.filter((call) => size(call) === "80x80")).toHaveLength(48);
    expect(draws.filter((call) => size(call) === "40x40")).toHaveLength(1);
    win.close();
  });

  it("lights only the creature when the baked Kraken is hit", async () => {
    const win = new Window();
    const doc = win.document;
    const container = doc.createElement("div") as unknown as HTMLElement;
    const sheet = {
      width: 120,
      height: 120,
      getContext: () => null,
    } as unknown as HTMLCanvasElement;
    const { atlas } = SheetSpriteAtlas.fromManifest(
      {
        schemaVersion: 1,
        tileSize: 40,
        sheets: {
          custom: { src: "/assets/custom.png", width: 120, height: 120 },
        },
        sprites: {
          kraken_phase1: {
            sheet: "custom",
            frames: [{ sx: 0, sy: 0, sw: 120, sh: 120 }],
          },
        },
      },
      { custom: sheet },
    );
    const base = createInitialRunState(SHOWCASE_LEVELS, {
      mode: "showcase",
      seed: 3,
      startLevelIndex: 2,
    });
    const state: RunState = { ...base, tick: 24, phase: "playing" };
    const spy = createSpy2dContext();
    const draws: { size: string; blend: string }[] = [];
    vi.spyOn(spy.ctx, "drawImage").mockImplementation((...call: unknown[]) => {
      if (call[0] === sheet) {
        draws.push({
          size: call.slice(-2).join("x"),
          blend: spy.ctx.globalCompositeOperation,
        });
      }
    });
    const renderer = new RetroRenderer({
      atlas,
      createCanvas: () => {
        const c = doc.createElement("canvas") as unknown as HTMLCanvasElement;
        vi.spyOn(c, "getContext").mockImplementation(() => spy.ctx);
        return c;
      },
    });
    await renderer.mount(container);
    renderer.render({
      prevState: state,
      currState: state,
      alpha: 1,
      events: [
        {
          type: "bossDamaged",
          tick: 24,
          hpRemaining: 2,
          source: "dynamite_blast",
          x: 7,
          y: 5,
        },
      ],
    });
    renderer.dispose();
    const boss = draws.filter(({ size }) => size === "120x120");
    expect(boss).toHaveLength(2);
    expect(boss[1]?.blend).toBe("lighter");
    win.close();
  });

  it("keeps the ghost in the picture when only the options change", async () => {
    const win = new Window();
    const doc = win.document;
    const spy = createSpy2dContext();
    const drawnAlphas: number[] = [];
    const drawImage = vi.spyOn(spy.ctx, "drawImage");
    drawImage.mockImplementation(() => {
      drawnAlphas.push(spy.ctx.globalAlpha);
    });
    const renderer = new RetroRenderer({
      createCanvas: () => {
        const c = doc.createElement("canvas") as unknown as HTMLCanvasElement;
        vi.spyOn(c, "getContext").mockImplementation(() => spy.ctx);
        return c;
      },
      observeResize: () => () => undefined,
    });
    await renderer.mount(doc.createElement("div") as unknown as HTMLElement);
    const state = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    renderer.render({
      prevState: state,
      currState: state,
      alpha: 0,
      events: [],
      ghost: {
        x: 2,
        y: 3,
        facing: "left",
        moving: true,
        opacity: 0.4,
        byAgent: false,
      },
    });
    // Nothing else is this faint: a ghost is drawn at half of its opacity.
    expect(drawnAlphas.filter((alpha) => alpha === 0.2)).toHaveLength(1);

    drawnAlphas.length = 0;
    renderer.setOptions({ ...DEFAULT_RENDERER_OPTIONS, scanlines: true });
    expect(drawnAlphas.filter((alpha) => alpha === 0.2)).toHaveLength(1);
    renderer.dispose();
    win.close();
  });

  it("slides the old Level out sideways over half a second, and cuts under reduced motion", async () => {
    const win = new Window();
    const doc = win.document;
    const spy = createSpy2dContext();
    let nowMs = 0;
    const renderer = new RetroRenderer({
      now: () => nowMs,
      createCanvas: () => {
        const canvas = doc.createElement(
          "canvas",
        ) as unknown as HTMLCanvasElement;
        vi.spyOn(canvas, "getContext").mockReturnValue(spy.ctx);
        return canvas;
      },
      observeResize: () => () => undefined,
    });
    await renderer.mount(doc.createElement("div") as unknown as HTMLElement);

    const stateAt = (levelIndex: number, tick: number): RunState => ({
      ...createInitialRunState(ACT1_CLASSIC_LEVELS, {
        mode: "classic",
        seed: 3,
        startLevelIndex: levelIndex,
      }),
      tick,
    });
    /** Render one frame and return where the old Level and the new one were drawn. */
    const renderAt = (
      ms: number,
      currState: RunState,
      simSpeedMultiplier = 1,
    ): { oldX: number | null; newX: number | null } => {
      nowMs = ms;
      spy.calls.drawDestRects.length = 0;
      spy.calls.translates.length = 0;
      renderer.render({
        prevState: currState,
        currState,
        alpha: 0,
        events: [],
        simSpeedMultiplier,
      });
      const old = spy.calls.drawDestRects.find(
        ([, , w, h]) => w === 640 && h === 480,
      );
      if (old === undefined) {
        return { oldX: null, newX: null };
      }
      // Flipped sprites translate too, so look for the move that puts the Levels edge to edge.
      const newX = old[0] + 640;
      const moved = spy.calls.translates.some(
        ([x, y]) => x === newX && y === 0,
      );
      return { oldX: old[0], newX: moved ? newX : null };
    };
    const cut = { oldX: null, newX: null };

    expect(renderAt(0, stateAt(0, 100))).toEqual(cut);
    expect(renderAt(16, stateAt(1, 101))).toEqual({ oldX: 0, newX: 640 });
    // The simulation keeps running while the picture slides.
    renderAt(100, stateAt(1, 106));
    renderAt(200, stateAt(1, 112));
    expect(renderAt(266, stateAt(1, 116))).toEqual({ oldX: -320, newX: 320 });
    renderAt(366, stateAt(1, 122));
    renderAt(466, stateAt(1, 128));
    expect(renderAt(516, stateAt(1, 131))).toEqual(cut);

    // Turning reduced motion on ends a slide at once, and later changes are cuts.
    expect(renderAt(600, stateAt(2, 140)).oldX).toBe(0);
    renderer.setOptions({ ...DEFAULT_RENDERER_OPTIONS, reducedMotion: true });
    expect(renderAt(616, stateAt(2, 141))).toEqual(cut);
    expect(renderAt(632, stateAt(0, 0))).toEqual(cut);
    expect(renderAt(648, stateAt(1, 1))).toEqual(cut);

    // A new Run that interrupts a slide is a cut too.
    renderer.setOptions(DEFAULT_RENDERER_OPTIONS);
    expect(renderAt(664, stateAt(2, 2)).oldX).toBe(0);
    expect(renderAt(680, stateAt(0, 0))).toEqual(cut);

    renderer.dispose();
    win.close();
  });

  it("covers remount, ResizeObserver, status rings, all telegraph dirs, VFX, and SheetSpriteAtlas sources", async () => {
    const win = new Window();
    const doc = win.document;
    const container = doc.createElement("div") as unknown as HTMLElement;
    Object.defineProperty(container, "clientWidth", {
      value: 1700,
      configurable: true,
    });
    Object.defineProperty(container, "clientHeight", {
      value: 1500,
      configurable: true,
    });

    const spy = createSpy2dContext(false);
    const observerInstances: { cb: () => void; disconnected: boolean }[] = [];
    class FakeResizeObserver {
      private readonly cb: () => void;
      constructor(cb: () => void) {
        this.cb = cb;
      }
      observe(): void {
        observerInstances.push({ cb: this.cb, disconnected: false });
      }
      disconnect(): void {
        const last = observerInstances[observerInstances.length - 1];
        if (last !== undefined) {
          last.disconnected = true;
        }
      }
    }

    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    vi.stubGlobal("document", doc);
    try {
      const sheetImg = {} as CanvasImageSource;
      const { atlas } = SheetSpriteAtlas.fromManifest(
        {
          schemaVersion: 1,
          tileSize: 40,
          sheets: {
            custom: { src: "/assets/custom.png", width: 80, height: 80 },
          },
          sprites: {
            bubble_clear: {
              sheet: "custom",
              frames: [{ sx: 0, sy: 0, sw: 40, sh: 40 }],
            },
          },
        },
        { custom: sheetImg },
      );

      const renderer = new RetroRenderer({
        atlas,
        createCanvas: () => {
          const c = doc.createElement("canvas") as unknown as HTMLCanvasElement;
          vi.spyOn(c, "getContext").mockImplementation(() => spy.ctx);
          return c;
        },
      });

      // setOptions before mount is safe
      renderer.setOptions({
        ...DEFAULT_RENDERER_OPTIONS,
        reducedMotion: true,
      });

      await renderer.mount(container);
      // Remount cleans up the previous canvas & observer cleanly
      await renderer.mount(container);
      expect(observerInstances[0]?.disconnected).toBe(true);
      observerInstances[1]?.cb();

      const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
        mode: "classic",
        seed: 7,
      });
      const state: RunState = {
        ...base,
        tick: 10,
        phase: "playing",
        arena: {
          ...base.arena,
          pip: { ...base.arena.pip, invisTicks: 50 },
          bubbles: {
            resting: base.arena.bubbles.resting,
            sliding: [
              {
                entityId: 801,
                kind: "bounce1",
                x: 2,
                y: 5,
                dir: "right",
                remainingBounces: 1,
                launchGraceTicks: 0,
                startMultiplier: 1,
                slideKills: 0,
                currentDeflections: 0,
              },
              {
                entityId: 802,
                kind: "bounce2",
                x: 3,
                y: 5,
                dir: "right",
                remainingBounces: 2,
                launchGraceTicks: 0,
                startMultiplier: 1,
                slideKills: 0,
                currentDeflections: 0,
              },
              {
                entityId: 803,
                kind: "bounce3",
                x: 4,
                y: 5,
                dir: "right",
                remainingBounces: 3,
                launchGraceTicks: 0,
                startMultiplier: 1,
                slideKills: 0,
                currentDeflections: 0,
              },
            ],
          },
          enemies: [
            {
              entityId: 810,
              archetype: "crab",
              state: "trapped",
              x: 6,
              y: 5,
              dir: "up",
              stateTicks: 20,
              cooldownTicks: 0,
            },
            {
              entityId: 811,
              archetype: "crab",
              state: "active",
              x: 7,
              y: 5,
              dir: "up",
              stateTicks: 0,
              cooldownTicks: 0,
              telegraphKind: "push",
              telegraphTicksRemaining: 5,
              pushTarget: { x: 7, y: 4 },
            },
            {
              entityId: 812,
              archetype: "crab",
              state: "active",
              x: 8,
              y: 5,
              dir: "down",
              stateTicks: 0,
              cooldownTicks: 0,
              telegraphKind: "push",
              telegraphTicksRemaining: 5,
              pushTarget: { x: 8, y: 6 },
            },
            {
              entityId: 813,
              archetype: "crab",
              state: "active",
              x: 9,
              y: 5,
              dir: "right",
              stateTicks: 0,
              cooldownTicks: 0,
              telegraphKind: "push",
              telegraphTicksRemaining: 5,
              pushTarget: { x: 10, y: 5 },
            },
          ],
          inkTraps: [
            {
              entityId: 820,
              x: 5,
              y: 7,
              dir: "right",
              hasBounced: false,
              ownerId: 1,
            },
          ],
          drifters: [
            { entityId: 830, kind: "freeze", x: 6, y: 7, spawnTick: 1 },
          ],
          explosions: [{ x: 7, y: 7, ticksRemaining: 4, isCore: true }],
        },
      };
      const events: SimEvent[] = [
        {
          type: "bubblePushBlocked",
          tick: 10,
          entityId: 999,
          kind: "bounce1",
          x: 5,
          y: 5,
          dir: "left",
        },
      ];

      renderer.render({ prevState: state, currState: state, alpha: 0, events });
      expect(spy.calls.drawImage).toBeGreaterThan(0);
      // Bounce pips tuck cleanly into the lower-right crystal rim for tiers 1, 2, 3
      expect(spy.calls.rects).toContainEqual([2 * 40 + 29, 5 * 40 + 29, 3, 3]);
      expect(spy.calls.rects).toContainEqual([3 * 40 + 24, 5 * 40 + 30, 3, 3]);
      expect(spy.calls.rects).toContainEqual([4 * 40 + 30, 5 * 40 + 24, 3, 3]);

      renderer.dispose();
    } finally {
      vi.unstubAllGlobals();
      win.close();
    }
  });

  it("renders Showcase themes, directional Currents, ammo spawners, Kraken boss, shield, hurt flash, and tentacles", async () => {
    const win = new Window();
    const doc = win.document;
    const container = doc.createElement("div") as unknown as HTMLElement;
    const spy = createSpy2dContext(false);

    vi.stubGlobal("document", doc);
    try {
      const renderer = new RetroRenderer({
        createCanvas: () => {
          const c = doc.createElement("canvas") as unknown as HTMLCanvasElement;
          vi.spyOn(c, "getContext").mockImplementation(() => spy.ctx);
          return c;
        },
      });
      await renderer.mount(container);

      // Render showcase-02 (bioluminescent theme + currents + inner walls)
      const biolumState = createInitialRunState(SHOWCASE_LEVELS, {
        mode: "showcase",
        seed: 2,
        startLevelIndex: 1,
      });
      spy.calls.drawDestRects.length = 0;
      renderer.render({
        prevState: biolumState,
        currState: { ...biolumState, tick: 4, phase: "playing" },
        alpha: 0,
        events: [],
      });
      expect(spy.calls.drawDestRects.slice(0, 6)).toEqual([
        [0, 0, 256, 256],
        [256, 0, 256, 256],
        [512, 0, 128, 256],
        [0, 256, 256, 224],
        [256, 256, 256, 224],
        [512, 256, 128, 224],
      ]);
      // Inner walls from showcase-02 are still drawn atop the seamless seabed.
      const hasInnerWallDraw = spy.calls.drawDestRects
        .slice(6)
        .some(([, , w, h]) => w === 40 && h === 40);
      expect(hasInnerWallDraw).toBe(true);

      // Render showcase-03 (volcanic theme + 96x96 Kraken + shield + hurt flash + slam)
      const bossBase = createInitialRunState(SHOWCASE_LEVELS, {
        mode: "showcase",
        seed: 3,
        startLevelIndex: 2,
      });
      if (bossBase.arena.boss === undefined) {
        throw new Error("Expected boss on showcase-03");
      }
      const bossState: RunState = {
        ...bossBase,
        tick: 24,
        phase: "playing",
        bonusMultiplier: 3,
        pearlProgress: ["P", "A"],
        arena: {
          ...bossBase.arena,
          levelTicksRemaining: 5 * 60,
          boss: {
            ...bossBase.arena.boss,
            hp: 2,
            phase: 2,
            shieldTicks: 30,
            slamState: {
              status: "striking",
              activeLanes: ["N", "S"],
              ticksRemaining: 8,
            },
          },
        },
      };
      const frame: RenderFrame = {
        prevState: bossBase,
        currState: bossState,
        alpha: 0.5,
        events: [
          {
            type: "bossDamaged",
            tick: 24,
            hpRemaining: 2,
            source: "dynamite_blast",
            x: 7,
            y: 5,
          },
        ],
      };
      const drawsBeforeVolcanic = spy.calls.drawDestRects.length;
      renderer.render(frame);
      expect(
        spy.calls.drawDestRects.slice(
          drawsBeforeVolcanic,
          drawsBeforeVolcanic + 6,
        ),
      ).toEqual([
        [0, 0, 256, 256],
        [256, 0, 256, 256],
        [512, 0, 128, 256],
        [0, 256, 256, 224],
        [256, 256, 256, 224],
        [512, 256, 128, 224],
      ]);
      expect(spy.calls.drawImage).toBeGreaterThan(0);
      expect(spy.calls.fillRect).toBeGreaterThan(0);
      expect(spy.calls.strokeRect).toBeGreaterThan(0);
      expect(spy.calls.fillText).toBe(0);

      // Verify arcade VFX draws (starburst, scatter stars, capture rings, score pop-ups, silhouettes)
      const c01 = createInitialRunState(ACT1_CLASSIC_LEVELS, {
        mode: "classic",
        seed: 5,
      });
      const vfxState: RunState = {
        ...c01,
        tick: 15,
        phase: "playing",
        arena: {
          ...c01.arena,
          enemies: [
            {
              entityId: 501,
              archetype: "crab",
              state: "incubating",
              x: 4,
              y: 5,
              dir: "right",
              stateTicks: 30,
              cooldownTicks: 0,
            },
          ],
        },
      };
      const beforeVfxDraws = spy.calls.drawDestRects.length;
      renderer.render({
        prevState: vfxState,
        currState: vfxState,
        alpha: 0,
        events: [
          {
            type: "enemyCrushed",
            tick: 15,
            entityId: 502,
            archetype: "urchin",
            x: 5,
            y: 5,
            points: 200,
            comboCount: 2,
            bounces: 0,
            multiplier: 2,
          },
          {
            type: "enemyTrapped",
            tick: 15,
            entityId: 503,
            archetype: "jelly",
            x: 6,
            y: 5,
            source: "freeze",
          },
        ],
      });
      const vfxDraws = spy.calls.drawDestRects.slice(beforeVfxDraws);
      // Should draw 80x80 combo starburst, 44x44 white burst, 48x48 capture ring, 14x20 score popup digits, and ambient bubbles (all above y=440)
      expect(
        vfxDraws.some(
          ([dx, dy, dw, dh]) => dw === 80 && dh === 80 && dx > 0 && dy < 440,
        ),
      ).toBe(true);
      expect(
        vfxDraws.some(([, dy, dw, dh]) => dw === 48 && dh === 48 && dy < 440),
      ).toBe(true);
      expect(
        vfxDraws.some(([, dy, dw, dh]) => dw === 14 && dh === 20 && dy < 440),
      ).toBe(true);

      renderer.dispose();
    } finally {
      vi.unstubAllGlobals();
      win.close();
    }
  });
});
