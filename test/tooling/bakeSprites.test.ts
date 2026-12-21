import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  SpriteManifestHeaderSchema,
  SpriteOverrideEntrySchema,
  parseSpriteManifest,
} from "../../src/render/retro/spriteManifest.js";
import { CAST_SPRITES } from "../../scripts/sprites/castFrames.js";
import {
  createContactSheet,
  mergeManifest,
  packSheet,
} from "../../scripts/sprites/castSheets.js";
import {
  createImage,
  crop,
  reduceFrame,
  type RgbaImage,
} from "../../scripts/sprites/pixels.js";
import { decodePng, encodePng } from "../../scripts/sprites/png.js";

const SPRITE_DIR = resolve("public/assets/sprites");
const TILE = 40;

/** The committed sheets, cut back into frames. */
function loadBakedFrames(): Map<string, RgbaImage[]> {
  const manifest = SpriteManifestHeaderSchema.parse(
    JSON.parse(readFileSync(`${SPRITE_DIR}/manifest.json`, "utf8")),
  );
  const sheets = new Map<string, RgbaImage>();
  const frames = new Map<string, RgbaImage[]>();
  for (const { id } of CAST_SPRITES) {
    const entry = SpriteOverrideEntrySchema.parse(manifest.sprites[id]);
    const src = manifest.sheets[entry.sheet]?.src ?? "";
    const sheet =
      sheets.get(src) ?? decodePng(readFileSync(resolve(`public${src}`)));
    sheets.set(src, sheet);
    frames.set(
      id,
      entry.frames.map(({ sx, sy, sw, sh }) => crop(sheet, sx, sy, sw, sh)),
    );
  }
  return frames;
}

function countPixels(
  image: RgbaImage,
  test: (r: number, g: number, b: number, x: number, y: number) => boolean,
): number {
  let count = 0;
  for (let i = 0; i < image.data.length; i += 4) {
    const [r = 0, g = 0, b = 0, a = 0] = image.data.subarray(i, i + 4);
    const pixel = i / 4;
    if (
      a > 0 &&
      test(r, g, b, pixel % image.width, Math.floor(pixel / image.width))
    ) {
      count += 1;
    }
  }
  return count;
}

const isEyeWhite = (r: number, g: number, b: number): boolean =>
  Math.max(r, g, b) > 183 && Math.max(r, g, b) - Math.min(r, g, b) < 41;

const sprites = new Map(CAST_SPRITES.map((sprite) => [sprite.id, sprite]));
const baked = loadBakedFrames();

describe("baked cast sprites", () => {
  it("matches the frame plan", () => {
    for (const sprite of CAST_SPRITES) {
      expect(baked.get(sprite.id), sprite.id).toHaveLength(sprite.poses.length);
    }
  });

  it("gives every looping animation at least 6 distinct poses", () => {
    for (const [id, frames] of baked) {
      if (sprites.get(id)?.loops === true) {
        const distinct = new Set(
          frames.map(({ data }) => Buffer.from(data).toString("base64")),
        );
        expect(distinct.size, id).toBeGreaterThanOrEqual(6);
      }
    }
  });

  it("is accepted by the game without warnings, with every seabed and the bubbles", () => {
    const parsed = parseSpriteManifest(
      JSON.parse(readFileSync(`${SPRITE_DIR}/manifest.json`, "utf8")),
    );
    expect(parsed.warnings).toEqual([]);
    expect(Object.keys(parsed.validSeabeds)).toHaveLength(6);
    for (const { id } of CAST_SPRITES) {
      expect(Object.keys(parsed.validSprites)).toContain(id);
    }
    expect(parsed.validSprites.bubble_clear).toBeDefined();
    for (const { src, width, height } of Object.values(parsed.sheets)) {
      // Width and height sit at fixed places in the PNG header.
      const png = readFileSync(resolve(`public${src}`));
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], src).toEqual([
        width,
        height,
      ]);
    }
  });

  it("shows Pip's eyes during the peeks of the idle seen from behind", () => {
    const eyes = (baked.get("pip_idle_up") ?? []).map((frame) =>
      countPixels(frame, isEyeWhite),
    );
    expect(eyes.filter((count) => count >= 4).length).toBeGreaterThanOrEqual(4);
  });

  it("opens every Enemy's eyes just before it hatches", () => {
    const eggs = [...baked].filter(([id]) => id.endsWith("_incubating"));
    expect(eggs).toHaveLength(4);
    for (const [id, frames] of eggs) {
      // Pupils are the only near-black pixels in the middle of the egg.
      const pupils = frames.map((frame) =>
        countPixels(
          frame,
          (r, g, b, x, y) =>
            Math.max(r, g, b) < 80 && Math.hypot(x - 20, y - 20) < 12,
        ),
      );
      expect(pupils[0], id).toBe(0);
      expect(pupils.at(-1), id).toBeGreaterThanOrEqual(4);
    }
  });

  it("draws each Drifter with its own glyph", () => {
    const drifters = [...baked].filter(([id]) => id.startsWith("drifter_"));
    const first = drifters.map(([, [frame]]) =>
      Buffer.from(frame?.data ?? []).toString("base64"),
    );
    expect(new Set(first).size).toBe(7);
  });

  it("lights the fuse only on burning Dynamite", () => {
    const fire = (id: string): number[] =>
      (baked.get(id) ?? []).map((frame) =>
        countPixels(
          frame,
          (r, g, b, _x, y) => y < 18 && r > 230 && g > 120 && b < 190 && g > b,
        ),
      );
    for (const kind of ["std", "super"]) {
      const [unlit = NaN] = fire(`dynamite_${kind}_idle`);
      // The bare fuse shares a few warm pixels with the flame.
      expect(Math.min(...fire(`dynamite_${kind}_fuse`)), kind).toBeGreaterThan(
        unlit + 10,
      );
    }
  });

  it("points each Current the way it flows", () => {
    // The ripples bow forward, so their middle runs ahead of their ends.
    const lead = (id: string): readonly [number, number] => {
      const sum = { midX: 0, midY: 0, mid: 0, endX: 0, endY: 0, end: 0 };
      const across = id === "current_e" || id === "current_w";
      for (const frame of baked.get(id) ?? []) {
        countPixels(frame, (_r, _g, _b, x, y) => {
          if (Math.abs((across ? y : x) - 19.5) < 5) {
            sum.midX += x;
            sum.midY += y;
            sum.mid += 1;
          } else {
            sum.endX += x;
            sum.endY += y;
            sum.end += 1;
          }
          return false;
        });
      }
      return [
        sum.midX / sum.mid - sum.endX / sum.end,
        sum.midY / sum.mid - sum.endY / sum.end,
      ];
    };
    expect(lead("current_e")[0]).toBeGreaterThan(1);
    expect(lead("current_w")[0]).toBeLessThan(-1);
    expect(lead("current_n")[1]).toBeLessThan(-1);
    expect(lead("current_s")[1]).toBeGreaterThan(1);
  });

  it("shows the Kraken's golden eyes, shut only for a blink", () => {
    for (const phase of [1, 2, 3]) {
      const id = `kraken_phase${String(phase)}`;
      const gold = (baked.get(id) ?? []).map((frame) =>
        countPixels(
          frame,
          (r, g, b, _x, y) =>
            y > 55 && y < 90 && r > 150 && g > 120 && g < r && b < 90,
        ),
      );
      const open = gold.filter((_, i) => i !== 12);
      expect(Math.min(...open), `${id}: ${gold.join()}`).toBeGreaterThan(100);
      // Embers near the eyes share the colour, so the blink is not quite zero.
      expect(gold[12], `${id}: ${gold.join()}`).toBeLessThan(
        Math.min(...open) * 0.6,
      );
    }
  });

  it("gives the Kraken a bright edge along the top of its shell", () => {
    for (const phase of [1, 2, 3]) {
      const id = `kraken_phase${String(phase)}`;
      const edge = (baked.get(id) ?? []).map((frame) =>
        countPixels(
          frame,
          (r, g, b, x, y) =>
            y < 55 && x > 30 && x < 90 && b > 140 && b > r && r > g + 15,
        ),
      );
      expect(Math.min(...edge), `${id}: ${edge.join()}`).toBeGreaterThan(10);
    }
  });

  it("opens more ember fissures in each Kraken phase", () => {
    // Count lava above the eyes, away from the glowing mouth.
    const lava = [1, 2, 3].map((phase) => {
      const frames = baked.get(`kraken_phase${String(phase)}`) ?? [];
      const total = frames
        .map((frame) =>
          countPixels(
            frame,
            (r, g, b, _x, y) => y < 55 && r > 200 && g > 70 && b < 0.6 * r,
          ),
        )
        .reduce((sum, count) => sum + count, 0);
      return total / frames.length;
    });
    const [calm = 0, angry = 0, furious = 0] = lava;
    expect(angry).toBeGreaterThan(calm + 60);
    expect(furious).toBeGreaterThan(angry * 1.5);
  });

  it("gives the Tentacle Slam a different picture in every frame", () => {
    const slam = baked.get("kraken_tentacle_slam") ?? [];
    expect(
      new Set(slam.map(({ data }) => Buffer.from(data).toString("base64")))
        .size,
    ).toBe(6);
  });

  it("gives each attack a wind-up and a strike that look different", () => {
    const attacks = [...baked].filter(([id]) => id.includes("_telegraph"));
    expect(attacks).toHaveLength(13);
    for (const [id, frames] of attacks) {
      const distinct = new Set(
        frames.map(({ data }) => Buffer.from(data).toString("base64")),
      );
      expect(distinct.size, id).toBe(frames.length);
    }
  });

  it("keeps the eyes visible in every heading except directly away", () => {
    // Views from behind hide the face, the dying Pip shrinks to nothing, eggs
    // hold sleeping Enemies, and ink, items and scenery have no eyes. The Kraken's are golden.
    const exempt =
      /^pip_dying$|_up$|_incubating$|^(ink_trap|jewel|dynamite|drifter|current|ammo|kraken)/;
    for (const [id, frames] of baked) {
      if (exempt.test(id)) continue;
      const visible = frames.map((frame) => countPixels(frame, isEyeWhite));
      // Blinks may close them, but never for more than three frames of a cycle.
      const open = visible.filter((count) => count >= 6).length;
      expect(open, `${id}: ${visible.join(",")}`).toBeGreaterThanOrEqual(
        frames.length - 3,
      );
    }
  });

  it("uses hard edges and does not cut creatures off at the tile edge", () => {
    for (const [id, frames] of baked) {
      frames.forEach((frame, i) => {
        const soft = frame.data.filter(
          (value, at) => at % 4 === 3 && value !== 0 && value !== 255,
        );
        expect(soft, id).toHaveLength(0);
        for (const edge of [
          (x: number) => x === 0,
          (x: number) => x === frame.width - 1,
          (_x: number, y: number) => y === 0,
          (_x: number, y: number) => y === frame.height - 1,
        ]) {
          expect(
            countPixels(frame, (_r, _g, _b, x, y) => edge(x, y)),
            `${id} frame ${String(i)}`,
          ).toBeLessThanOrEqual(5);
        }
      });
    }
  });

  it("needs no Three.js in the Retro renderer", () => {
    const retroDir = resolve("src/render/retro");
    const files = readdirSync(retroDir).filter((name) => name.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      expect(readFileSync(`${retroDir}/${name}`, "utf8"), name).not.toMatch(
        /from "(three|\.\.\/cast)/,
      );
    }
  });
});

/** A square image filled with one premultiplied colour. */
function solid(size: number, rgba: readonly number[]): RgbaImage {
  const image = createImage(size, size);
  for (let i = 0; i < image.data.length; i += 4) {
    image.data.set(rgba, i);
  }
  return image;
}

describe("reduceFrame", () => {
  it("averages each block and keeps full colour inside the shape", () => {
    const [r = 0, g = 0, b = 0, a = 0] = reduceFrame(
      solid(32, [255, 0, 0, 255]),
      4,
    ).data;
    expect(r).toBeGreaterThan(240);
    expect(g).toBeLessThan(15);
    expect(b).toBeLessThan(15);
    expect(a).toBe(255);
  });

  it("drops thin coverage and darkens the kept rim", () => {
    const thin = reduceFrame(solid(8, [60, 60, 60, 60]), 1);
    expect([...thin.data]).toEqual([0, 0, 0, 0]);
    const rim = reduceFrame(solid(8, [180, 180, 180, 180]), 1);
    expect(rim.data[3]).toBe(255);
    expect(rim.data[0]).toBeLessThan(170);
    expect(rim.data[0]).toBeGreaterThan(130);
  });

  it("rejects renders that do not divide evenly", () => {
    expect(() => reduceFrame(createImage(30, 30), 4)).toThrow("multiple of 4");
    expect(() => reduceFrame(createImage(8, 16), 4)).toThrow("8x16");
    expect(() =>
      reduceFrame({ width: 8, height: 8, data: new Uint8Array() }, 4),
    ).toThrow("got 0");
  });
});

/** Replace the pixel rows of a PNG from `encodePng`, filter bytes included. */
function withRows(png: Buffer, rows: readonly number[]): Buffer {
  const start = 33;
  const oldLength = png.readUInt32BE(start);
  const data = deflateSync(Uint8Array.from(rows));
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length);
  chunk.write("IDAT", 4, "latin1");
  chunk.set(data, 8);
  return Buffer.concat([
    png.subarray(0, start),
    chunk,
    png.subarray(start + oldLength + 12),
  ]);
}

describe("PNG files", () => {
  it("round-trips pixels and always writes the same bytes", () => {
    const image = createImage(3, 2);
    image.data.set(Array.from({ length: 24 }, (_, i) => i * 10));
    const png = encodePng(image);
    expect(encodePng(image).equals(png)).toBe(true);
    expect(decodePng(png)).toEqual(image);
  });

  it("leaves out the alpha channel of opaque pictures", () => {
    const image = solid(2, [10, 20, 30, 255]);
    const png = encodePng(image, { opaque: true });
    expect(png[25]).toBe(2);
    expect(decodePng(png)).toEqual(image);
  });

  it("reads every row filter other tools may use", () => {
    const image = createImage(3, 5);
    for (let i = 0; i < image.data.length; i += 1) {
      image.data[i] = (i * i * 7) % 256;
    }
    const at = (x: number, y: number): number =>
      x < 0 || y < 0 ? 0 : (image.data[y * 12 + x] ?? 0);
    const predictors = [
      () => 0,
      (x: number, y: number) => at(x - 4, y),
      (x: number, y: number) => at(x, y - 1),
      (x: number, y: number) => (at(x - 4, y) + at(x, y - 1)) >> 1,
      (x: number, y: number) => {
        const [a, b, c] = [at(x - 4, y), at(x, y - 1), at(x - 4, y - 1)];
        const near = (value: number): number => Math.abs(a + b - c - value);
        if (near(a) <= near(b) && near(a) <= near(c)) return a;
        return near(b) <= near(c) ? b : c;
      },
    ];
    const rows = predictors.flatMap((predictor, y) => [
      y,
      ...Array.from({ length: 12 }, (_, x) => at(x, y) - predictor(x, y)),
    ]);
    expect(decodePng(withRows(encodePng(image), rows))).toEqual(image);
    rows[0] = 9;
    expect(() => decodePng(withRows(encodePng(image), rows))).toThrow(
      "filter 9",
    );
  });

  it("rejects files it did not write", () => {
    expect(() => decodePng(Buffer.from("not a png file"))).toThrow("Not a PNG");
    const palette = encodePng(createImage(1, 1));
    palette[25] = 3;
    expect(() => decodePng(palette)).toThrow("RGBA");
  });
});

describe("sprite sheets and manifest", () => {
  const [idle, , , swim] = CAST_SPRITES;
  if (idle === undefined || swim === undefined) {
    throw new Error("Expected Pip sprites in the frame plan.");
  }
  const red = solid(TILE, [255, 0, 0, 255]);
  const blue = solid(TILE, [0, 0, 255, 255]);
  const packed = packSheet("pip", [
    { sprite: idle, frames: [red, blue] },
    { sprite: swim, frames: [blue] },
  ]);

  it("puts each sprite on its own row", () => {
    expect([packed.image.width, packed.image.height]).toEqual([80, 80]);
    expect(packed.sprites[swim.id]?.frames).toEqual([
      { sx: 0, sy: 40, sw: 40, sh: 40 },
    ]);
    expect(crop(packed.image, 40, 0, TILE, TILE)).toEqual(blue);
    expect(packSheet("drift_urchin", []).image.data).toHaveLength(0);
  });

  it("refuses to pack an empty frame", () => {
    expect(() =>
      packSheet("pip", [
        { sprite: idle, frames: [red, createImage(TILE, TILE)] },
      ]),
    ).toThrow(`Frame 1 of ${idle.id} is empty`);
  });

  it("refuses sprites of different sizes on one sheet", () => {
    expect(() =>
      packSheet("pip", [
        { sprite: idle, frames: [red] },
        { sprite: { ...swim, tiles: 3 }, frames: [blue] },
      ]),
    ).toThrow(`${swim.id} does not fit the grid of sheet pip`);
  });

  it("writes a manifest the game accepts", () => {
    const manifest = SpriteManifestHeaderSchema.parse(
      mergeManifest(undefined, [packed]),
    );
    expect(manifest.sheets.cast_pip).toEqual({
      src: "/assets/sprites/cast-pip.png",
      width: 80,
      height: 80,
    });
    expect(Object.keys(manifest.sprites)).toEqual([idle.id, swim.id]);
  });

  it("replaces its own entries and leaves everything else alone", () => {
    const other = { sheet: "bubbles", frames: [] };
    const merged = mergeManifest(
      {
        schemaVersion: 1,
        tileSize: TILE,
        sheets: { bubbles: { src: "/b.png" } },
        seabeds: { act1_shallows: "bubbles" },
        sprites: { bubble_clear: other, old_pose: { sheet: "cast_pip" } },
      },
      [packed],
    );
    expect(merged.seabeds).toEqual({ act1_shallows: "bubbles" });
    expect(Object.keys(merged.sheets as object)).toEqual([
      "bubbles",
      "cast_pip",
    ]);
    expect(Object.keys(merged.sprites as object)).toEqual([
      "bubble_clear",
      idle.id,
      swim.id,
    ]);
    expect(() => mergeManifest({ schemaVersion: 2 }, [packed])).toThrow();
  });

  it("draws an enlarged overview on a floor colour", () => {
    const overview = createContactSheet([packed], 2);
    expect([overview.width, overview.height]).toEqual([160, 160]);
    expect([...overview.data.subarray(0, 4)]).toEqual([255, 0, 0, 255]);
    expect([...overview.data.subarray(-4)]).toEqual([10, 51, 64, 255]);
  });
});
