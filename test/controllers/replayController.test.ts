import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  ACT1_CLASSIC_LEVELS,
  CLASSIC_01,
  MAX_REPLAY_TICKS,
  REPLAY_CHECKPOINT_INTERVAL_TICKS,
  ReplayController,
  SIM_RULES_VERSION,
  createInitialRunState,
  decodeIntentRuns,
  deserializeReplay,
  encodeIntentRuns,
  hashRunState,
  parseReplayArtifact,
  recordReplay,
  rehashReplay,
  serializeReplay,
  verifyReplay,
  type ClassicLevelDefinition,
  type Intent,
  type ReplayArtifact,
} from "../../src/index.js";
import {
  discoverReplayFiles,
  rehashReplayFiles,
  runRehashCli,
} from "../../scripts/rehash-replays.js";

const IDLE: Intent = { move: null, push: false };

function makeShortClearLevel(): ClassicLevelDefinition {
  return {
    schemaVersion: 1,
    mode: "classic",
    act: 1,
    id: "test-clear",
    order: 1,
    name: "Quick Clear",
    theme: "act1_shallows",
    musicTrack: "act1",
    width: 15,
    height: 13,
    grid: [
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      ".......#.......",
      ".....Pc.#..1.1.",
      ".......#.......",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ],
    enemies: [{ archetype: "urchin", x: 7, y: 6 }],
    parSeconds: 60,
    parTimeBonus: 2000,
    rulesOverrides: {
      readyTicks: 0,
      levelClearTicks: 5,
      playerDyingTicks: 2,
      respawnInvulnTicks: 0,
    },
  };
}

describe("ReplayController, serialization, verification, and rehash CLI", () => {
  it("encodes and decodes Intent runs via RLE losslessly", () => {
    const intents: Intent[] = [
      { move: null, push: false },
      { move: null, push: false },
      { move: "left", push: false },
      { move: "left", push: true },
      { move: "left", push: true },
      { move: "right", push: false },
    ];

    const encoded = encodeIntentRuns(intents);
    expect(encoded).toEqual([
      [2, null, false],
      [1, "left", false],
      [2, "left", true],
      [1, "right", false],
    ]);
    expect(decodeIntentRuns(encoded)).toEqual(intents);
    expect(encodeIntentRuns([])).toEqual([]);
    expect(decodeIntentRuns([])).toEqual([]);
  });

  it("drives sequential playback, seek, start reset, and waiting past totalTicks", () => {
    const { replay } = recordReplay(ACT1_CLASSIC_LEVELS, {
      levelId: "classic-01",
      mode: "classic",
      seed: 123,
      intents: [
        { move: "up", push: false },
        { move: "up", push: false },
        { move: "right", push: true },
      ],
    });

    const controller = new ReplayController(replay);
    const initial = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 123,
    });
    expect(controller.artifact).toBe(replay);
    expect(controller.totalTicks).toBe(3);

    controller.start(initial);
    expect(controller.pollIntent(initial, 0)).toEqual({
      kind: "intent",
      intent: { move: "up", push: false },
    });
    expect(controller.pollIntent(initial, 1)).toEqual({
      kind: "intent",
      intent: { move: "up", push: false },
    });
    expect(controller.pollIntent(initial, 2)).toEqual({
      kind: "intent",
      intent: { move: "right", push: true },
    });
    expect(controller.isFinished(3)).toBe(true);
    expect(controller.pollIntent(initial, 3)).toEqual({ kind: "waiting" });
    expect(controller.pollIntent(initial, -1)).toEqual({ kind: "waiting" });

    // Seek out of order
    expect(controller.pollIntent(initial, 2)).toEqual({
      kind: "intent",
      intent: { move: "right", push: true },
    });
    expect(controller.pollIntent(initial, 0)).toEqual({
      kind: "intent",
      intent: { move: "up", push: false },
    });

    // start() with non-zero tick seeks cleanly
    controller.start({ ...initial, tick: 2 });
    expect(controller.pollIntent(initial, 2)).toEqual({
      kind: "intent",
      intent: { move: "right", push: true },
    });

    controller.dispose();
    expect(controller.isFinished(0)).toBe(false);
  });

  it("records, serializes, deserializes, and verifies checkpoints every 60 ticks and terminal transitions", () => {
    const intents: Intent[] = [
      ...Array.from({ length: 90 }, () => IDLE),
      ...Array.from({ length: 18 }, () => ({
        move: "left" as const,
        push: false,
      })),
      { move: "up", push: true },
      ...Array.from({ length: 40 }, () => ({
        move: "right" as const,
        push: false,
      })),
    ];

    const { replay, finalState } = recordReplay(ACT1_CLASSIC_LEVELS, {
      levelId: "classic-01",
      mode: "classic",
      seed: 42,
      intents,
    });

    expect(replay.schemaVersion).toBe(1);
    expect(replay.rulesVersion).toBe(SIM_RULES_VERSION);
    expect(replay.totalTicks).toBe(intents.length);
    expect(replay.checkpoints.map((c) => c.tick)).toEqual([
      0,
      REPLAY_CHECKPOINT_INTERVAL_TICKS,
      2 * REPLAY_CHECKPOINT_INTERVAL_TICKS,
      intents.length,
    ]);

    const json = serializeReplay(replay);
    const parsed = deserializeReplay(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }

    const verified = verifyReplay(parsed.replay, ACT1_CLASSIC_LEVELS);
    expect(verified.ok).toBe(true);
    if (!verified.ok) {
      return;
    }
    expect(verified.verifiedCheckpoints).toBe(replay.checkpoints.length);
    expect(hashRunState(verified.finalState)).toBe(hashRunState(finalState));
  });

  it("records terminal checkpoints on level_clear, run_won, and game_over", () => {
    const clearLevel = makeShortClearLevel();
    const winIntents: Intent[] = [
      { move: "right", push: true },
      ...Array.from({ length: 40 }, () => IDLE),
    ];

    const wonResult = recordReplay([clearLevel], {
      levelId: clearLevel.id,
      mode: "classic",
      seed: 1,
      intents: winIntents,
    });

    expect(wonResult.finalState.phase).toBe("run_won");
    expect(wonResult.replay.expectedOutcome.phase).toBe("run_won");
    expect(wonResult.replay.checkpoints.length).toBeGreaterThanOrEqual(4);
    expect(verifyReplay(wonResult.replay, [clearLevel]).ok).toBe(true);

    // Game over path: stand next to urchin until all lives are lost
    const gameOverLevel: ClassicLevelDefinition = {
      ...clearLevel,
      id: "test-gameover",
      grid: [
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
        ".......#.......",
        "......P.#c.1.1.",
        ".......#.......",
        "...............",
        "...............",
        "...............",
        "...............",
        "...............",
      ],
      enemies: [{ archetype: "urchin", x: 7, y: 6 }],
    };

    const loseIntents: Intent[] = Array.from({ length: 120 }, () => ({
      move: "right",
      push: false,
    }));
    const loseResult = recordReplay([gameOverLevel], {
      levelId: gameOverLevel.id,
      mode: "classic",
      seed: 5,
      intents: loseIntents,
    });
    expect(loseResult.finalState.phase).toBe("game_over");
    expect(verifyReplay(loseResult.replay, [gameOverLevel]).ok).toBe(true);
  });

  it("reports specific verification failures and rejects malformed replay payloads", () => {
    const { replay } = recordReplay([CLASSIC_01], {
      levelId: "classic-01",
      mode: "classic",
      seed: 10,
      intents: Array.from({ length: 65 }, () => IDLE),
    });

    const staleVersion: ReplayArtifact = {
      ...replay,
      rulesVersion: "0.0.1-stale",
    };
    expect(verifyReplay(staleVersion, [CLASSIC_01])).toEqual({
      ok: false,
      reason: "rules_version_mismatch",
      expected: SIM_RULES_VERSION,
      actual: "0.0.1-stale",
    });
    expect(
      verifyReplay(staleVersion, [CLASSIC_01], { ignoreRulesVersion: true }).ok,
    ).toBe(true);

    expect(
      verifyReplay({ ...replay, levelId: "missing-level" }, [CLASSIC_01]),
    ).toEqual({
      ok: false,
      reason: "level_not_found",
      levelId: "missing-level",
      mode: "classic",
    });

    const badInitialHash: ReplayArtifact = {
      ...replay,
      checkpoints: replay.checkpoints.map((cp, idx) =>
        idx === 0 ? { ...cp, stateHash: "0000000000000000" } : cp,
      ),
    };
    const initialFail = verifyReplay(badInitialHash, [CLASSIC_01]);
    expect(initialFail.ok).toBe(false);
    if (!initialFail.ok) {
      expect(initialFail.reason).toBe("checkpoint_hash_mismatch");
    }

    const badLaterHash: ReplayArtifact = {
      ...replay,
      checkpoints: replay.checkpoints.map((cp, idx) =>
        idx === 1 ? { ...cp, stateHash: "ffffffffffffffff" } : cp,
      ),
    };
    const laterFail = verifyReplay(badLaterHash, [CLASSIC_01]);
    expect(laterFail.ok).toBe(false);
    if (!laterFail.ok) {
      expect(laterFail.reason).toBe("checkpoint_hash_mismatch");
    }

    const missingCheckpoint: ReplayArtifact = {
      ...replay,
      checkpoints: [
        ...replay.checkpoints,
        { tick: 999, stateHash: "0123456789abcdef" },
      ],
    };
    expect(verifyReplay(missingCheckpoint, [CLASSIC_01])).toEqual({
      ok: false,
      reason: "missing_checkpoint",
      tick: 999,
    });

    const badOutcome: ReplayArtifact = {
      ...replay,
      expectedOutcome: { ...replay.expectedOutcome, score: 999999 },
    };
    const outcomeFail = verifyReplay(badOutcome, [CLASSIC_01]);
    expect(outcomeFail.ok).toBe(false);
    if (!outcomeFail.ok) {
      expect(outcomeFail.reason).toBe("outcome_mismatch");
    }

    expect(deserializeReplay("{bad json").ok).toBe(false);
    expect(
      parseReplayArtifact({
        ...replay,
        totalTicks: 999,
      }).ok,
    ).toBe(false);
    expect(
      parseReplayArtifact({
        ...replay,
        totalTicks: MAX_REPLAY_TICKS + 1,
        inputs: [[MAX_REPLAY_TICKS + 1, null, false]],
      }).ok,
    ).toBe(false);
    expect(
      parseReplayArtifact({
        ...replay,
        checkpoints: [
          { tick: 10, stateHash: "0123456789abcdef" },
          { tick: 10, stateHash: "0123456789abcdef" },
          { tick: 999, stateHash: "0123456789abcdef" },
        ],
      }).ok,
    ).toBe(false);
  });

  it("validates the entire rehash batch before writing any files", () => {
    const { replay } = recordReplay(ACT1_CLASSIC_LEVELS, {
      levelId: "classic-01",
      mode: "classic",
      seed: 12,
      intents: Array.from({ length: 10 }, () => IDLE),
    });
    const stale: ReplayArtifact = {
      ...replay,
      rulesVersion: "0.0.1-old",
    };
    const staleJson = serializeReplay(stale);

    const tempRoot = mkdtempSync(join(tmpdir(), "bt-rehash-atomic-"));
    try {
      const firstPath = join(tempRoot, "01-valid.replay.json");
      const secondPath = join(tempRoot, "02-invalid.replay.json");
      writeFileSync(firstPath, staleJson, "utf8");
      writeFileSync(secondPath, "{not valid json", "utf8");

      expect(() => rehashReplayFiles([tempRoot])).toThrow();
      expect(readFileSync(firstPath, "utf8")).toBe(staleJson);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("rehashes stale replays cleanly in-memory and via the replays:rehash CLI script", () => {
    const { replay } = recordReplay(ACT1_CLASSIC_LEVELS, {
      levelId: "classic-01",
      mode: "classic",
      seed: 77,
      intents: Array.from({ length: 65 }, () => ({
        move: "left" as const,
        push: false,
      })),
    });

    const stale: ReplayArtifact = {
      ...replay,
      rulesVersion: "0.0.1-old",
      checkpoints: replay.checkpoints.map((cp) => ({
        ...cp,
        stateHash: "0000000000000000",
      })),
      expectedOutcome: { phase: "game_over", score: 123, lives: 0 },
    };

    const rehashed = rehashReplay(stale, ACT1_CLASSIC_LEVELS);
    expect(rehashed).toEqual(replay);
    expect(verifyReplay(rehashed, ACT1_CLASSIC_LEVELS).ok).toBe(true);

    const tempRoot = mkdtempSync(join(tmpdir(), "bt-rehash-"));
    try {
      const fixturePath = join(tempRoot, "sample.replay.json");
      writeFileSync(fixturePath, serializeReplay(stale), "utf8");

      const logs: string[] = [];
      const checkBefore = runRehashCli(["--check", tempRoot], {
        cwd: tempRoot,
        log: (msg) => logs.push(msg),
      });
      expect(checkBefore).toBe(1);
      expect(logs.some((line) => line.includes("[outdated]"))).toBe(true);

      // Real subprocess execution via Node TS loader
      const stdout = execFileSync(
        process.execPath,
        [
          "--import",
          "./scripts/ts-loader.js",
          "scripts/rehash-replays.ts",
          tempRoot,
        ],
        { cwd: process.cwd(), encoding: "utf8" },
      );
      expect(stdout).toContain("[rehashed]");

      const reloaded = deserializeReplay(readFileSync(fixturePath, "utf8"));
      expect(reloaded.ok).toBe(true);
      if (reloaded.ok) {
        expect(verifyReplay(reloaded.replay, ACT1_CLASSIC_LEVELS).ok).toBe(
          true,
        );
      }

      const checkAfter = runRehashCli(["--check", fixturePath], {
        cwd: tempRoot,
        log: () => undefined,
      });
      expect(checkAfter).toBe(0);

      // Empty dir & missing default dir return 0 cleanly
      const emptyDir = join(tempRoot, "empty");
      rmSync(emptyDir, { recursive: true, force: true });
      expect(
        runRehashCli([], {
          cwd: tempRoot,
          log: () => undefined,
        }),
      ).toBe(0);

      expect(() => discoverReplayFiles([join(tempRoot, "nope")])).toThrow();

      writeFileSync(fixturePath, "{invalid", "utf8");
      expect(() => rehashReplayFiles([fixturePath])).toThrow();
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
