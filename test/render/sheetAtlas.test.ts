import { describe, expect, it, vi } from "vitest";

import {
  SheetSpriteAtlas,
  loadSeabedTile,
  loadSheetSpriteAtlas,
} from "../../src/render/retro/sheetAtlas.js";
import {
  PROCEDURAL_STAND_INS,
  RETRO_TILE_SIZE,
  SPRITE_DEFINITIONS,
  SPRITE_IDS,
  normalizeFrameIndex,
  type PixelBuffer,
  type SpriteAtlas,
  type SpriteFrame,
  type SpriteId,
  type SpriteSource,
} from "../../src/render/retro/spriteManifest.js";

function makeFakeSheet(label: string): SpriteSource {
  return {
    kind: "pixel_buffer",
    width: 160,
    height: 80,
    data: new Uint8ClampedArray(160 * 80 * 4).fill(label.charCodeAt(0)),
  } satisfies PixelBuffer;
}

const SPRITE_INDEX = new Map<SpriteId, number>(
  SPRITE_IDS.map((id, index) => [id, index]),
);

function makeStubAtlas(): SpriteAtlas {
  const source = makeFakeSheet("P");
  return {
    tileSize: RETRO_TILE_SIZE,
    getFrameCount(spriteId: SpriteId): number {
      return SPRITE_DEFINITIONS[spriteId].frameCount;
    },
    getFrame(spriteId: SpriteId, frameIndex: number): SpriteFrame {
      const target = PROCEDURAL_STAND_INS[spriteId] ?? spriteId;
      const def = SPRITE_DEFINITIONS[spriteId];
      const normalized = normalizeFrameIndex(frameIndex, def.frameCount);
      return {
        source,
        sx: (SPRITE_INDEX.get(target) ?? 0) * RETRO_TILE_SIZE,
        sy: normalized * RETRO_TILE_SIZE,
        sw: def.width,
        sh: def.height,
      };
    },
  };
}

describe("SheetSpriteAtlas and loadSheetSpriteAtlas", () => {
  it("overrides valid sprites and falls back per-SpriteId to ProceduralSpriteAtlas", () => {
    const fallback = makeStubAtlas();
    const sheetSource = makeFakeSheet("A");

    const { atlas, overriddenCount, warnings } = SheetSpriteAtlas.fromManifest(
      {
        schemaVersion: 1,
        tileSize: 40,
        sheets: {
          actors: {
            src: "/assets/sprites/actors.png",
            width: 160,
            height: 80,
          },
          missing_img: {
            src: "/assets/sprites/missing.png",
            width: 160,
            height: 80,
          },
        },
        seabeds: {
          act1_shallows: "actors",
          act2_coral: "missing_img",
        },
        sprites: {
          pip_idle: {
            sheet: "actors",
            frames: [
              { sx: 0, sy: 0, sw: 40, sh: 40 },
              { sx: 40, sy: 0, sw: 40, sh: 40 },
            ],
          },
          bubble_clear: {
            sheet: "missing_img",
            frames: [{ sx: 0, sy: 0, sw: 40, sh: 40 }],
          },
          jewel: {
            sheet: "actors",
            frames: Array.from({ length: 33 }, () => ({
              sx: 0,
              sy: 0,
              sw: 40,
              sh: 40,
            })),
          },
          urchin_trapped: {
            sheet: "actors",
            frames: [0, 40, 80].map((sx) => ({
              sx,
              sy: 0,
              sw: 40,
              sh: 40,
            })),
          },
        },
      },
      { actors: sheetSource },
      fallback,
    );

    expect(overriddenCount).toBe(3);
    expect(warnings.length).toBe(3);

    expect(atlas).toBeInstanceOf(SheetSpriteAtlas);
    expect(atlas.hasOverride("pip_idle")).toBe(true);
    expect(atlas.hasOverride("bubble_clear")).toBe(false);
    expect(atlas.getSeabedTile("act1_shallows")).toBe(sheetSource);
    expect(atlas.getSeabedTile("act2_coral")).toBeNull();
    expect(atlas.getFrameCount("pip_idle")).toBe(2);
    // A sheet may hold more frames than the procedural sprite it replaces.
    expect(atlas.getFrameCount("urchin_trapped")).toBe(3);
    expect(fallback.getFrameCount("urchin_trapped")).toBe(2);
    // Views without a sheet borrow the nearest procedural sprite.
    expect(atlas.getFrame("pip_idle_up", 0)).toEqual(
      fallback.getFrame("pip_swim_up", 0),
    );

    expect(atlas.getFrame("pip_idle", 1)).toEqual({
      source: sheetSource,
      sx: 40,
      sy: 0,
      sw: 40,
      sh: 40,
    });
    expect(atlas.getFrame("bubble_clear", 0)).toEqual(
      fallback.getFrame("bubble_clear", 0),
    );
    expect(atlas.getFrame("urchin_move", 2)).toEqual(
      fallback.getFrame("urchin_move", 2),
    );
  });

  it("loads overrides via fetchFn and loadImageFn and degrades gracefully on failures", async () => {
    const fallback = makeStubAtlas();
    const sheetA = makeFakeSheet("A");
    const warnings: string[] = [];

    const validManifest = {
      schemaVersion: 1,
      tileSize: 40,
      sheets: {
        a: { src: "/assets/sprites/a.png", width: 160, height: 80 },
        b: { src: "/assets/sprites/b.png", width: 160, height: 80 },
      },
      sprites: {
        bubble_clear: {
          sheet: "a",
          frames: [{ sx: 0, sy: 0, sw: 40, sh: 40 }],
        },
        bubble_bounce_1: {
          sheet: "b",
          frames: [{ sx: 0, sy: 0, sw: 40, sh: 40 }],
        },
      },
    };

    const resPartial = await loadSheetSpriteAtlas({
      fallback,
      fetchFn: () =>
        Promise.resolve(
          new Response(JSON.stringify(validManifest), { status: 200 }),
        ),
      loadImageFn: (src) => {
        if (src.endsWith("a.png")) {
          return Promise.resolve(sheetA);
        }
        return Promise.reject(new Error("404 b.png"));
      },
      onWarning: (msg) => {
        warnings.push(msg);
      },
    });

    expect(resPartial.overriddenCount).toBe(1);
    expect(resPartial.warnings.some((w) => w.includes("b"))).toBe(true);
    expect(warnings.length).toBeGreaterThan(0);
    expect(resPartial.atlas.getFrame("bubble_clear", 0).source).toBe(sheetA);
    expect(resPartial.atlas.getFrame("bubble_bounce_1", 0)).toEqual(
      fallback.getFrame("bubble_bounce_1", 0),
    );
  });

  it("starts without sheets whose request never finishes", async () => {
    const fallback = makeStubAtlas();
    const stalled = new Promise<never>(() => undefined);
    const noManifest = await loadSheetSpriteAtlas({
      fallback,
      timeoutMs: 5,
      fetchFn: () => stalled,
    });
    expect(noManifest.atlas).toBe(fallback);
    expect(noManifest.warnings[0]).toContain("timed out after 5 ms");

    const frames = [{ sx: 0, sy: 0, sw: 40, sh: 40 }];
    const partial = await loadSheetSpriteAtlas({
      fallback,
      timeoutMs: 20,
      fetchFn: () =>
        Promise.resolve(
          Response.json({
            schemaVersion: 1,
            tileSize: 40,
            sheets: {
              a: { src: "/assets/sprites/a.png", width: 160, height: 80 },
              b: { src: "/assets/sprites/b.png", width: 160, height: 80 },
            },
            sprites: {
              bubble_clear: { sheet: "a", frames },
              bubble_bounce_1: { sheet: "b", frames },
            },
          }),
        ),
      loadImageFn: (src) =>
        src.endsWith("a.png") ? Promise.resolve(makeFakeSheet("A")) : stalled,
    });
    expect(partial.overriddenCount).toBe(1);
    expect(partial.warnings.some((w) => w.includes("timed out"))).toBe(true);
  });

  it("falls back cleanly on 404 manifest, fetch error, or missing global fetch", async () => {
    const fallback = makeStubAtlas();

    const notFound = await loadSheetSpriteAtlas({
      fallback,
      fetchFn: () => Promise.resolve(new Response("nope", { status: 404 })),
    });
    expect(notFound.overriddenCount).toBe(0);
    expect(notFound.atlas).toBe(fallback);

    const networkErr = await loadSheetSpriteAtlas({
      fallback,
      fetchFn: () => Promise.reject(new Error("ECONNREFUSED")),
    });
    expect(networkErr.overriddenCount).toBe(0);
    expect(networkErr.atlas).toBe(fallback);

    vi.stubGlobal("fetch", undefined);
    try {
      const noFetch = await loadSheetSpriteAtlas({ fallback });
      expect(noFetch.overriddenCount).toBe(0);
      expect(noFetch.atlas).toBe(fallback);
    } finally {
      vi.unstubAllGlobals();
    }

    // Exercise default Image loader failure path in Node where Image is undefined.
    const noImage = await loadSheetSpriteAtlas({
      fallback,
      fetchFn: () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              schemaVersion: 1,
              tileSize: 40,
              sheets: { s: { src: "/assets/s.png", width: 80, height: 80 } },
              sprites: {
                bubble_clear: {
                  sheet: "s",
                  frames: [{ sx: 0, sy: 0, sw: 40, sh: 40 }],
                },
              },
            }),
            { status: 200 },
          ),
        ),
    });
    expect(noImage.overriddenCount).toBe(0);
    expect(
      noImage.warnings.some((w) => w.includes("Image constructor unavailable")),
    ).toBe(true);

    // Exercise default Image loader onload & onerror when Image constructor is available.
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private _src = "";
      set src(value: string) {
        this._src = value;
        if (value.includes("ok")) {
          this.onload?.();
        } else {
          this.onerror?.();
        }
      }
      get src(): string {
        return this._src;
      }
    }
    vi.stubGlobal("Image", FakeImage);
    try {
      const okImg = await loadSheetSpriteAtlas({
        fallback,
        fetchFn: () =>
          Promise.resolve(
            new Response(
              JSON.stringify({
                schemaVersion: 1,
                tileSize: 40,
                sheets: {
                  ok: { src: "/assets/ok.png", width: 80, height: 80 },
                  bad: { src: "/assets/bad.png", width: 80, height: 80 },
                },
                sprites: {
                  bubble_clear: {
                    sheet: "ok",
                    frames: [{ sx: 0, sy: 0, sw: 40, sh: 40 }],
                  },
                  bubble_bounce_1: {
                    sheet: "bad",
                    frames: [{ sx: 0, sy: 0, sw: 40, sh: 40 }],
                  },
                },
              }),
              { status: 200 },
            ),
          ),
      });
      expect(okImg.overriddenCount).toBe(1);
      expect(okImg.warnings.some((w) => w.includes("bad"))).toBe(true);

      // Exercise default global fetch path when fetchFn is omitted.
      vi.stubGlobal("fetch", () =>
        Promise.resolve(new Response("not found", { status: 404 })),
      );
      const viaGlobalFetch = await loadSheetSpriteAtlas({ fallback });
      expect(viaGlobalFetch.overriddenCount).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("loadSeabedTile", () => {
  const manifest = {
    schemaVersion: 1,
    tileSize: 40,
    sheets: {
      floor: { src: "/assets/floor.png", width: 256, height: 128 },
      cast: { src: "/assets/cast.png", width: 160, height: 80 },
    },
    sprites: {
      bubble_clear: {
        sheet: "cast",
        frames: [{ sx: 0, sy: 0, sw: 40, sh: 40 }],
      },
    },
    seabeds: { act1_shallows: "floor" },
  };
  const fetchFn = () => Promise.resolve(Response.json(manifest));

  it("loads only the seabed that the manifest names", async () => {
    const source = makeFakeSheet("F");
    const loadImageFn = vi.fn(() => Promise.resolve(source));
    const onWarning = vi.fn();
    expect(
      await loadSeabedTile("act1_shallows", {
        fetchFn,
        loadImageFn,
        onWarning,
      }),
    ).toEqual({ source, width: 256, height: 128 });
    expect(loadImageFn.mock.calls).toEqual([["/assets/floor.png"]]);
    expect(onWarning).not.toHaveBeenCalled();
  });

  it.each([
    [
      "the manifest is missing",
      "act1_shallows",
      { fetchFn: () => Promise.resolve(new Response("", { status: 404 })) },
      "HTTP 404",
    ],
    ["the theme has no seabed", "act2_coral", { fetchFn }, "has no seabed"],
    [
      "the picture fails",
      "act1_shallows",
      { fetchFn, loadImageFn: () => Promise.reject(new Error("broken")) },
      "broken",
    ],
    [
      "the picture stalls",
      "act1_shallows",
      {
        fetchFn,
        loadImageFn: () => new Promise<never>(() => undefined),
        timeoutMs: 20,
      },
      "timed out after 20 ms",
    ],
  ] as const)(
    "warns and gives nothing when %s",
    async (_case, theme, options, reason) => {
      const onWarning = vi.fn();
      expect(await loadSeabedTile(theme, { ...options, onWarning })).toBeNull();
      expect(onWarning).toHaveBeenCalledTimes(1);
      expect(onWarning).toHaveBeenCalledWith(expect.stringContaining(reason));
    },
  );
});
