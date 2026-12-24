import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  deserializeReplay,
  type ClassicLevelDefinition,
} from "../../src/index.js";
import { verifyReplay } from "../../src/controllers/replay/verify.js";
import {
  countGoal,
  eventGoal,
  runRecordCli,
  selectReplaySpecs,
  type ReplaySpec,
} from "../../scripts/record-replays.js";
import { arenaGrid } from "../support/arena.js";

// Pip, a row of Clear Bubbles and one slow Urchin across the Arena.
const TINY_LEVEL: ClassicLevelDefinition = {
  schemaVersion: 1,
  mode: "classic",
  act: 1,
  id: "tiny-01",
  order: 1,
  name: "Tiny",
  theme: "act1_shallows",
  musicTrack: "act1",
  width: ARENA_WIDTH,
  height: ARENA_HEIGHT,
  grid: arenaGrid(["", "", ".c.c.c", "", "...P"]),
  enemies: [{ archetype: "urchin", x: 9, y: 2 }],
  parSeconds: 60,
  parTimeBonus: 1000,
  rulesOverrides: { urchinSpeed: 0.5 },
};

function tinySpec(overrides: Partial<ReplaySpec> = {}): ReplaySpec {
  return {
    kind: "search",
    file: "01-tiny-win.replay.json",
    levels: [TINY_LEVEL],
    mode: "classic",
    levelId: "tiny-01",
    seed: 1,
    endAt: "level_clear",
    maxTicks: 3_000,
    goals: [eventGoal("an Enemy crushed", (e) => e.type === "enemyCrushed")],
    ...overrides,
  } as ReplaySpec;
}

describe("replays:record", () => {
  let outDir = "";
  const logs: string[] = [];
  const log = (msg: string): void => {
    logs.push(msg);
  };

  beforeEach(() => {
    outDir = mkdtempSync(join(tmpdir(), "record-replays-"));
    logs.length = 0;
  });

  afterEach(() => {
    rmSync(outDir, { recursive: true, force: true });
  });

  it("finds a win that meets the goals and writes the same file twice", async () => {
    const spec = tinySpec();
    expect(await runRecordCli([], { outDir, specs: [spec], log })).toBe(0);
    const path = join(outDir, spec.file);
    const first = readFileSync(path, "utf8");

    const parsed = deserializeReplay(first);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.replay.expectedOutcome.phase).toBe("level_clear");
    expect(verifyReplay(parsed.replay, [TINY_LEVEL]).ok).toBe(true);
    expect(logs[0]).toContain("[recorded] 01-tiny-win.replay.json");

    expect(await runRecordCli(["01"], { outDir, specs: [spec], log })).toBe(0);
    expect(readFileSync(path, "utf8")).toBe(first);
    expect(logs[1]).toContain("[unchanged] 01-tiny-win.replay.json");
  });

  it("names the Replay and the missing goal and leaves the old file alone", async () => {
    const spec = tinySpec({
      file: "02-tiny-impossible.replay.json",
      maxTicks: 600,
      seedAttempts: 2,
      goals: [
        countGoal(
          "three Jewel Fusions",
          3,
          (e) => e.type === "jewelFused",
          "tiny-01",
        ),
      ],
    });
    const path = join(outDir, spec.file);
    writeFileSync(path, "old", "utf8");

    expect(await runRecordCli([], { outDir, specs: [spec], log })).toBe(1);
    expect(readFileSync(path, "utf8")).toBe("old");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain("[failed] 02-tiny-impossible.replay.json");
    expect(logs[0]).toContain('Missing: "three Jewel Fusions"');
    expect(logs[0]).toContain("seeds 1–2 tried");
  }, 60_000);

  it("cuts an existing Replay at its start Level's clear and checks the goals", async () => {
    const levels = [TINY_LEVEL, { ...TINY_LEVEL, id: "tiny-02", order: 2 }];
    const file = "03-tiny-trim.replay.json";
    const path = join(outDir, file);
    const twoLevels = tinySpec({ file, levels, endAt: "run_won" });
    expect(await runRecordCli([], { outDir, specs: [twoLevels], log })).toBe(0);
    const full = deserializeReplay(readFileSync(path, "utf8"));
    expect(full.ok && full.replay.expectedOutcome.phase).toBe("run_won");

    const trim = {
      kind: "trim_existing",
      file,
      levels,
      mode: "classic",
      levelId: "tiny-01",
      seed: 1,
      goals: twoLevels.goals,
    } as const;
    expect(await runRecordCli([], { outDir, specs: [trim], log })).toBe(0);
    const cut = deserializeReplay(readFileSync(path, "utf8"));
    expect(cut.ok).toBe(true);
    if (!full.ok || !cut.ok) return;
    expect(cut.replay.expectedOutcome.phase).toBe("level_clear");
    expect(cut.replay.totalTicks).toBeLessThan(full.replay.totalTicks);
    expect(verifyReplay(cut.replay, levels).ok).toBe(true);

    // Cutting again changes nothing; a wrong seed or no file is refused.
    expect(await runRecordCli([], { outDir, specs: [trim], log })).toBe(0);
    expect(logs.at(-1)).toContain("[unchanged] 03-tiny-trim.replay.json");
    expect(
      await runRecordCli([], { outDir, specs: [{ ...trim, seed: 2 }], log }),
    ).toBe(1);
    expect(logs.at(-1)).toContain("not tiny-01 with seed 2");
    rmSync(path);
    expect(await runRecordCli([], { outDir, specs: [trim], log })).toBe(1);
    expect(logs.at(-1)).toContain("there is no Replay file to cut");
  }, 60_000);

  it("selects Replays by number or file name and rejects unknown names and options", async () => {
    const specs = [tinySpec(), tinySpec({ file: "02-tiny-other.replay.json" })];
    expect(selectReplaySpecs(specs, []).selected).toHaveLength(2);
    expect(
      selectReplaySpecs(specs, ["02"]).selected.map((s) => s.file),
    ).toEqual(["02-tiny-other.replay.json"]);
    expect(
      selectReplaySpecs(specs, ["01-tiny", "01"]).selected.map((s) => s.file),
    ).toEqual(["01-tiny-win.replay.json"]);
    expect(selectReplaySpecs(specs, ["09"]).unknown).toEqual(["09"]);
    expect(selectReplaySpecs(specs, ["2"]).selected.map((s) => s.file)).toEqual(
      ["02-tiny-other.replay.json"],
    );
    // A bare prefix must not select every Replay.
    expect(selectReplaySpecs(specs, ["0", "", "0-"]).unknown).toEqual([
      "0",
      "",
      "0-",
    ]);

    expect(await runRecordCli(["09"], { outDir, specs, log })).toBe(2);
    expect(await runRecordCli(["--all"], { outDir, specs, log })).toBe(2);
    expect(logs.join("\n")).toContain("No files were changed");
  });
});
