import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { HIGH_SCORE_STORAGE_KEY, HighScore } from "../../src/app/highScore.js";
import { StoredIds, StoredValue } from "../../src/app/storage.js";
import { BLOCKED_STORAGE, memoryStorage } from "../support/storage.js";

describe("StoredValue", () => {
  const open = (storage: Parameters<typeof memoryStorage>[0]) =>
    new StoredValue(memoryStorage(storage), "k", z.object({ n: z.number() }), {
      n: 0,
    });

  it("reads back what it wrote, and what another tab wrote since", () => {
    const storage = memoryStorage();
    const value = new StoredValue(storage, "k", z.number(), 0);
    value.write(3);
    expect(value.read()).toBe(3);
    storage.setItem("k", "4");
    expect(value.read()).toBe(4);
  });

  it.each([
    ["nothing", {}],
    ["broken JSON", { k: "{" }],
    ["another form", { k: '{"n":"3"}' }],
  ])("is empty with %s", (_name, stored) => {
    expect(open(stored).read()).toEqual({ n: 0 });
  });

  it.each([
    ["missing", null],
    ["blocked", BLOCKED_STORAGE],
  ])("never throws with %s storage", (_name, storage) => {
    const value = new StoredValue(storage, "k", z.number(), 0);
    expect(() => {
      value.write(1);
    }).not.toThrow();
    expect(value.read()).toBe(0);
  });
});

describe("StoredIds", () => {
  it("keeps the ids of another tab", () => {
    const storage = memoryStorage();
    const first = new StoredIds(storage, "ids");
    const second = new StoredIds(storage, "ids");
    first.add("classic-02");
    second.add("classic-03");
    expect(JSON.parse(storage.items.get("ids") ?? "")).toEqual([
      "classic-02",
      "classic-03",
    ]);
    expect(new StoredIds(storage, "ids").has("classic-02")).toBe(true);
  });

  it.each([
    ["missing storage", null],
    ["blocked storage", BLOCKED_STORAGE],
    ["another form", memoryStorage({ ids: '{"a":1}' })],
  ])("remembers until the page is closed with %s", (_name, storage) => {
    const ids = new StoredIds(storage, "ids");
    expect(ids.has("classic-02")).toBe(false);
    ids.add("classic-02");
    expect(ids.has("classic-02")).toBe(true);
  });
});

describe("StoredIds after a failed write", () => {
  it("saves a known id when it is added again", () => {
    const storage = memoryStorage();
    const ids = new StoredIds(storage, "ids");
    vi.spyOn(storage, "setItem").mockImplementationOnce(() => {
      throw new Error("full");
    });
    ids.add("trick-01");
    expect(new StoredIds(storage, "ids").has("trick-01")).toBe(false);
    ids.add("trick-01");
    expect(new StoredIds(storage, "ids").has("trick-01")).toBe(true);
  });
});

describe("HighScore", () => {
  it("keeps only a better score", () => {
    const storage = memoryStorage({ [HIGH_SCORE_STORAGE_KEY]: "4321" });
    const highScore = new HighScore(storage);
    highScore.offer(4000);
    expect(highScore.value).toBe(4321);
    highScore.offer(5000);
    expect(highScore.value).toBe(5000);
    expect(new HighScore(storage).value).toBe(5000);
  });

  it.each(["-12", "not-a-number", '"12"', "null"])(
    "starts at 0 when %s is stored",
    (stored) => {
      const storage = memoryStorage({ [HIGH_SCORE_STORAGE_KEY]: stored });
      expect(new HighScore(storage).value).toBe(0);
    },
  );

  it("counts without storage until the page is closed", () => {
    const highScore = new HighScore(BLOCKED_STORAGE);
    highScore.offer(100);
    expect(highScore.value).toBe(100);
  });
});
