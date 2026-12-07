import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";

import {
  ACT1_CLASSIC_LEVELS,
  AgentRunAdapter,
  CLASSIC_01,
  CLASSIC_CAMPAIGN_LEVELS,
  MAX_REPLAY_JSON_BYTES,
  MAX_REPLAY_TICKS,
  MockAgentTransport,
  REPLAY_CHECKPOINT_INTERVAL_TICKS,
  ReplayController,
  SHOWCASE_LEVELS,
  SIM_RULES_VERSION,
  createInitialRunState,
  decodeIntentRuns,
  deserializeReplay,
  encodeIntentRuns,
  hashRunState,
  isReplayJsonWithinByteLimit,
  parseReplayArtifact,
  recordReplay,
  rehashReplay,
  serializeReplay,
  stepSimulation,
  verifyReplay,
  type AgentPlan,
  type ClassicLevelDefinition,
  type Intent,
  type LevelDefinition,
  type RecordReplayOptions,
  type ReplayArtifact,
  type SimEvent,
  type VerifyReplayOptions,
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

    // start() with non-zero tick seeks cleanly, including seeking past totalTicks
    controller.start({ ...initial, tick: 2 });
    expect(controller.pollIntent(initial, 2)).toEqual({
      kind: "intent",
      intent: { move: "right", push: true },
    });
    controller.start({ ...initial, tick: 99 });
    expect(controller.pollIntent(initial, 99)).toEqual({ kind: "waiting" });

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

    const { replay: campaignReplay } = recordReplay(CLASSIC_CAMPAIGN_LEVELS, {
      levelId: "classic-01",
      mode: "classic",
      seed: 77,
      intents: Array.from({ length: 65 }, () => ({
        move: "left" as const,
        push: false,
      })),
    });
    const staleCampaign: ReplayArtifact = {
      ...campaignReplay,
      rulesVersion: "0.0.1-old",
      checkpoints: campaignReplay.checkpoints.map((cp) => ({
        ...cp,
        stateHash: "0000000000000000",
      })),
      expectedOutcome: { phase: "game_over", score: 123, lives: 0 },
    };

    const tempRoot = mkdtempSync(join(tmpdir(), "bt-rehash-"));
    try {
      const fixturePath = join(tempRoot, "sample.replay.json");
      writeFileSync(fixturePath, serializeReplay(staleCampaign), "utf8");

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
        expect(verifyReplay(reloaded.replay, CLASSIC_CAMPAIGN_LEVELS).ok).toBe(
          true,
        );
      }

      const checkAfter = runRehashCli(["--check", fixturePath], {
        cwd: tempRoot,
        log: () => undefined,
      });
      expect(checkAfter).toBe(0);

      // Prettier-formatted JSON with identical canonical replay data stays up-to-date
      const compactFixturePath = join(tempRoot, "compact.replay.json");
      writeFileSync(
        compactFixturePath,
        `${JSON.stringify(reloaded.ok ? reloaded.replay : campaignReplay)}\n`,
        "utf8",
      );
      expect(
        runRehashCli(["--check", compactFixturePath], {
          cwd: tempRoot,
          log: () => undefined,
        }),
      ).toBe(0);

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

  it("keeps Replays reproducible from the artifact and its Levels alone, with no run-level rules overrides", () => {
    // Checked by tsc: the artifact cannot store overrides, so no entry point may accept them
    expectTypeOf<RecordReplayOptions>().not.toHaveProperty("rulesOverrides");
    expectTypeOf<VerifyReplayOptions>().not.toHaveProperty("rulesOverrides");
    expectTypeOf(rehashReplay).parameters.toEqualTypeOf<
      [ReplayArtifact, readonly LevelDefinition[]]
    >();

    // Even an untyped caller gets an artifact that verifies and rehashes cleanly
    const untypedOptions = {
      levelId: "classic-01",
      mode: "classic" as const,
      seed: 2,
      intents: [IDLE, IDLE],
      rulesOverrides: { readyTicks: 1 },
    };
    const { replay } = recordReplay([CLASSIC_01], untypedOptions);
    expect(verifyReplay(replay, [CLASSIC_01]).ok).toBe(true);
    expect(rehashReplay(replay, [CLASSIC_01])).toEqual(replay);

    // Level-owned overrides travel with the Level definition and still apply
    const fastLevel: ClassicLevelDefinition = {
      ...CLASSIC_01,
      rulesOverrides: { readyTicks: 1 },
    };
    const fast = recordReplay([fastLevel], {
      levelId: "classic-01",
      mode: "classic",
      seed: 2,
      intents: [IDLE, IDLE],
    });
    expect(fast.finalState.phase).toBe("playing");
    expect(verifyReplay(fast.replay, [fastLevel]).ok).toBe(true);
    expect(rehashReplay(fast.replay, [fastLevel])).toEqual(fast.replay);
  });

  it("refuses unknown replays:rehash options instead of rewriting fixtures", () => {
    const { replay } = recordReplay(CLASSIC_CAMPAIGN_LEVELS, {
      levelId: "classic-01",
      mode: "classic",
      seed: 5,
      intents: [IDLE],
    });
    const staleJson = serializeReplay({ ...replay, rulesVersion: "0.0.1-old" });
    const tempRoot = mkdtempSync(join(tmpdir(), "bt-rehash-flags-"));
    try {
      const fixturePath = join(tempRoot, "stale.replay.json");
      writeFileSync(fixturePath, staleJson, "utf8");
      const logs: string[] = [];
      const run = (...argv: string[]): number =>
        runRehashCli(argv, { cwd: tempRoot, log: (msg) => logs.push(msg) });

      for (const typo of ["--chek", "--check=true", "-c"]) {
        logs.length = 0;
        expect(run(typo, fixturePath)).toBe(2);
        expect(logs).toHaveLength(1);
        expect(logs[0]).toContain(`Unknown option(s): ${typo}.`);
        expect(readFileSync(fixturePath, "utf8")).toBe(staleJson);
      }

      // `pnpm run replays:rehash -- --check` forwards the separator
      expect(run("--", "--check", fixturePath)).toBe(1);
      expect(readFileSync(fixturePath, "utf8")).toBe(staleJson);
      expect(run(fixturePath)).toBe(0);
      expect(readFileSync(fixturePath, "utf8")).toBe(serializeReplay(replay));
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("rejects oversized Replay JSON (UTF-16 and multi-byte UTF-8) before parsing and enforces identifier bounds", () => {
    expect(isReplayJsonWithinByteLimit("é", 2)).toBe(true);
    expect(isReplayJsonWithinByteLimit("é", 1)).toBe(false);

    const oversized = " ".repeat(MAX_REPLAY_JSON_BYTES + 1);
    const oversizedResult = deserializeReplay(oversized);
    expect(oversizedResult.ok).toBe(false);
    if (!oversizedResult.ok) {
      expect(oversizedResult.issues[0]?.message).toContain(
        "exceeds maximum allowed length",
      );
    }

    const multibyteOversized = "é".repeat(MAX_REPLAY_JSON_BYTES / 2 + 1);
    expect(multibyteOversized.length).toBeLessThan(MAX_REPLAY_JSON_BYTES);
    const multibyteResult = deserializeReplay(multibyteOversized);
    expect(multibyteResult.ok).toBe(false);
    if (!multibyteResult.ok) {
      expect(multibyteResult.issues[0]?.message).toContain(
        "exceeds maximum allowed length",
      );
    }

    const { replay } = recordReplay(CLASSIC_CAMPAIGN_LEVELS, {
      levelId: "classic-01",
      mode: "classic",
      seed: 1,
      intents: [IDLE],
    });
    expect(
      parseReplayArtifact({ ...replay, rulesVersion: "r".repeat(65) }).ok,
    ).toBe(false);
    expect(parseReplayArtifact({ ...replay, levelId: "l".repeat(65) }).ok).toBe(
      false,
    );
    expect(() =>
      recordReplay([CLASSIC_01], {
        levelId: "missing-level",
        mode: "classic",
        seed: 1,
        intents: [IDLE],
      }),
    ).toThrow(RangeError);
    expect(() =>
      rehashReplay({ ...replay, levelId: "missing-level" }, [CLASSIC_01]),
    ).toThrow(RangeError);

    // Long enough to outlast the ready phase, so dropping the inputs changes the outcome
    const moveTicks = 100;
    const movingRec = recordReplay([CLASSIC_01], {
      levelId: "classic-01",
      mode: "classic",
      seed: 2,
      intents: Array.from({ length: moveTicks }, () => ({
        move: "left" as const,
        push: false,
      })),
    });

    // Defensive fallback when ReplayArtifact has mismatched totalTicks > decoded inputs
    const truncatedInputsReplay: ReplayArtifact = {
      ...movingRec.replay,
      inputs: [],
    };
    const truncatedController = new ReplayController(truncatedInputsReplay);
    expect(
      truncatedController.pollIntent(
        createInitialRunState([CLASSIC_01], { mode: "classic", seed: 1 }),
        0,
      ),
    ).toEqual({ kind: "waiting" });
    expect(verifyReplay(truncatedInputsReplay, [CLASSIC_01]).ok).toBe(false);
    expect(rehashReplay(truncatedInputsReplay, [CLASSIC_01]).totalTicks).toBe(
      moveTicks,
    );
  });

  it("verifies all 8 golden regression fixtures (Classic, Showcase, and Tactical Agent Run) and their invariants", async () => {
    const fixturesDir = resolve(process.cwd(), "test/fixtures/replays");
    const files = readdirSync(fixturesDir)
      .filter((name) => name.endsWith(".replay.json"))
      .sort();

    expect(files).toEqual([
      "01-classic-02-bounce-chain.replay.json",
      "02-classic-01-blocked-push.replay.json",
      "03-classic-09-dynamite-cascade.replay.json",
      "04-classic-07-jewel-fusion-jelly.replay.json",
      "05-classic-03-pearl-freeze.replay.json",
      "06-classic-08-ink-squid-trap.replay.json",
      "07-showcase-01-currents-kraken.replay.json",
      "08-classic-01-tactical-agent-run.replay.json",
    ]);

    for (const filename of files) {
      const parsed = deserializeReplay(
        readFileSync(join(fixturesDir, filename), "utf8"),
      );
      expect(parsed.ok, `${filename} failed schema validation`).toBe(true);
      if (!parsed.ok) continue;

      const { replay } = parsed;
      const levelsForReplay =
        replay.mode === "showcase" ? SHOWCASE_LEVELS : CLASSIC_CAMPAIGN_LEVELS;
      const verified = verifyReplay(replay, levelsForReplay);
      expect(verified.ok, `${filename} failed checkpoint verification`).toBe(
        true,
      );
      if (verified.ok) {
        expect(verified.verifiedCheckpoints).toBe(replay.checkpoints.length);
      }

      const expectedPhase =
        filename === "08-classic-01-tactical-agent-run.replay.json"
          ? "level_clear"
          : "run_won";
      expect(replay.expectedOutcome.phase).toBe(expectedPhase);

      const startLevelIndex = levelsForReplay.findIndex(
        (l) => l.id === replay.levelId && l.mode === replay.mode,
      );
      expect(startLevelIndex).toBeGreaterThanOrEqual(0);

      let state = createInitialRunState(levelsForReplay, {
        mode: replay.mode,
        seed: replay.seed,
        startLevelIndex,
      });
      const eventsByLevel = new Map<string, SimEvent[]>();
      const allEvents: SimEvent[] = [];
      let jewelOverlapDetonation = false;
      let jewelsAtClassic09Clear = -1;
      let inkTrappedOwnSquid = false;
      let jellySpawnedOnClassic07 = false;

      for (const intent of decodeIntentRuns(replay.inputs)) {
        const currentLevelId = state.levelId;
        const result = stepSimulation(state, intent);
        state = result.state;
        const levelList = eventsByLevel.get(currentLevelId) ?? [];
        levelList.push(...result.events);
        eventsByLevel.set(currentLevelId, levelList);
        allEvents.push(...result.events);

        if (currentLevelId === "classic-07") {
          if (state.arena.enemies.some((e) => e.archetype === "jelly")) {
            jellySpawnedOnClassic07 = true;
          }
        }
        if (currentLevelId === "classic-08") {
          for (const ev of result.events) {
            if (ev.type === "enemyTrapped" && ev.source === "ink_trap") {
              inkTrappedOwnSquid = true;
            }
          }
        }
        if (currentLevelId === "classic-09") {
          for (const ev of result.events) {
            if (ev.type === "dynamiteDetonated") {
              for (const tile of ev.blastTiles) {
                if (
                  state.arena.bubbles.resting[tile.y]?.[tile.x]?.kind ===
                  "jewel"
                ) {
                  jewelOverlapDetonation = true;
                }
              }
            }
            if (ev.type === "levelCleared" && ev.levelId === "classic-09") {
              jewelsAtClassic09Clear = state.arena.bubbles.resting
                .flat()
                .filter((b) => b?.kind === "jewel").length;
            }
          }
        }
      }

      expect(state.phase).toBe(expectedPhase);
      if (expectedPhase === "run_won") {
        expect(allEvents.some((e) => e.type === "runWon")).toBe(true);
      }

      switch (filename) {
        case "01-classic-02-bounce-chain.replay.json": {
          expect(replay.levelId).toBe("classic-02");
          const c02 = eventsByLevel.get("classic-02") ?? [];
          const c02Bounces = c02.filter((e) => e.type === "bubbleBounced");
          expect(c02Bounces.length).toBeGreaterThanOrEqual(2);
          const allBounces = allEvents.filter(
            (e) => e.type === "bubbleBounced",
          );
          expect(allBounces.length).toBeGreaterThanOrEqual(10);
          expect(allBounces.some((e) => e.remainingBounces >= 1)).toBe(true);
          break;
        }
        case "02-classic-01-blocked-push.replay.json": {
          expect(replay.levelId).toBe("classic-01");
          const c01 = eventsByLevel.get("classic-01") ?? [];
          expect(
            c01.some(
              (e) => e.type === "bubblePopped" && e.reason === "blocked_push",
            ),
          ).toBe(true);
          expect(allEvents.some((e) => e.type === "bubblePushBlocked")).toBe(
            true,
          );
          const clearedIds = allEvents
            .filter((e) => e.type === "levelCleared")
            .map((e) => e.levelId);
          expect(clearedIds).toEqual(CLASSIC_CAMPAIGN_LEVELS.map((l) => l.id));
          break;
        }
        case "03-classic-09-dynamite-cascade.replay.json": {
          expect(replay.levelId).toBe("classic-09");
          const c09 = eventsByLevel.get("classic-09") ?? [];
          expect(
            c09.some((e) => e.type === "dynamiteFuseLit" && e.fuseTicks === 10),
          ).toBe(true);
          expect(
            c09.filter((e) => e.type === "dynamiteDetonated").length,
          ).toBeGreaterThanOrEqual(2);
          expect(jewelOverlapDetonation).toBe(true);
          expect(jewelsAtClassic09Clear).toBe(3);
          break;
        }
        case "04-classic-07-jewel-fusion-jelly.replay.json": {
          expect(replay.levelId).toBe("classic-07");
          const c07 = eventsByLevel.get("classic-07") ?? [];
          expect(c07.some((e) => e.type === "jewelFused")).toBe(true);
          expect(
            c07.some(
              (e) => e.type === "enemyTrapped" && e.source === "jewel_fusion",
            ),
          ).toBe(true);
          expect(jellySpawnedOnClassic07).toBe(true);
          break;
        }
        case "05-classic-03-pearl-freeze.replay.json": {
          expect(replay.levelId).toBe("classic-03");
          const c03 = eventsByLevel.get("classic-03") ?? [];
          expect(
            c03.some(
              (e) => e.type === "extraLife" && e.reason === "pearl_completed",
            ),
          ).toBe(true);
          expect(
            c03.some((e) => e.type === "enemyTrapped" && e.source === "pearl"),
          ).toBe(true);
          expect(
            c03.some(
              (e) => e.type === "drifterCollected" && e.kind === "freeze",
            ),
          ).toBe(true);
          expect(
            c03.some((e) => e.type === "enemyTrapped" && e.source === "freeze"),
          ).toBe(true);
          break;
        }
        case "06-classic-08-ink-squid-trap.replay.json": {
          expect(replay.levelId).toBe("classic-08");
          const c08 = eventsByLevel.get("classic-08") ?? [];
          expect(c08.some((e) => e.type === "inkTrapFired")).toBe(true);
          expect(inkTrappedOwnSquid).toBe(true);
          break;
        }
        case "07-showcase-01-currents-kraken.replay.json": {
          expect(replay.mode).toBe("showcase");
          expect(replay.levelId).toBe("showcase-01");
          const s01 = eventsByLevel.get("showcase-01") ?? [];
          const s03 = eventsByLevel.get("showcase-03") ?? [];
          expect(s01.some((e) => e.type === "currentDeflect")).toBe(true);
          expect(
            s03.filter((e) => e.type === "bossDamaged").length,
          ).toBeGreaterThanOrEqual(3);
          const bossPhases = s03
            .filter(
              (e): e is Extract<SimEvent, { type: "bossPhaseChanged" }> =>
                e.type === "bossPhaseChanged",
            )
            .map((e) => e.phase);
          expect(bossPhases).toEqual([2, 3]);
          expect(s03.some((e) => e.type === "currentsShifted")).toBe(true);
          expect(s03.some((e) => e.type === "bossDefeated")).toBe(true);
          const clearedShowcaseIds = allEvents
            .filter((e) => e.type === "levelCleared")
            .map((e) => e.levelId);
          expect(clearedShowcaseIds).toEqual(SHOWCASE_LEVELS.map((l) => l.id));
          break;
        }
        case "08-classic-01-tactical-agent-run.replay.json": {
          expect(replay.mode).toBe("classic");
          expect(replay.levelId).toBe("classic-01");
          expect(state.lives).toBe(3);
          const c01 = eventsByLevel.get("classic-01") ?? [];
          expect(
            c01.some(
              (e) => e.type === "levelCleared" && e.levelId === "classic-01",
            ),
          ).toBe(true);

          // Confirm exact Tactical AgentRunAdapter parity against the recorded Replay
          const tacticalPlans: AgentPlan[] = [
            {
              thought: "Navigate to (7, 7) and push left.",
              actions: [
                { action: "move", dir: "up", amount: 3 },
                { action: "push", dir: "left", amount: 9 },
              ],
            },
            {
              thought: "Navigate to (7, 5) and push right.",
              actions: [
                { action: "move", dir: "up", amount: 2 },
                { action: "push", dir: "right", amount: 9 },
              ],
            },
            {
              thought: "Navigate to (6, 3) and push left.",
              actions: [
                { action: "move", dir: "up", amount: 2 },
                { action: "move", dir: "left", amount: 1 },
                { action: "push", dir: "left", amount: 9 },
              ],
            },
            {
              thought: "Navigate to (6, 2) and push up.",
              actions: [
                { action: "move", dir: "up", amount: 1 },
                { action: "push", dir: "up", amount: 9 },
              ],
            },
          ];
          const transport = new MockAgentTransport({
            responses: tacticalPlans,
            repeatLast: false,
          });
          const adapter = new AgentRunAdapter({
            transport,
            pacing: "tactical",
          });
          let simState = createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
            mode: "classic",
            seed: replay.seed,
          });
          adapter.start(simState);
          const recordedIntents: Intent[] = [];
          for (
            let i = 0;
            i < 1000 && simState.phase !== "level_clear";
            i += 1
          ) {
            let polled = adapter.pollIntent(simState, simState.tick);
            if (polled.kind === "waiting") {
              await adapter.waitForPendingDecision();
              polled = adapter.pollIntent(simState, simState.tick);
            }
            expect(polled.kind).toBe("intent");
            if (polled.kind !== "intent") break;
            recordedIntents.push(polled.intent);
            const stepped = stepSimulation(simState, polled.intent);
            simState = stepped.state;
            adapter.recordSimEvents(stepped.events);
          }
          adapter.dispose();

          const agentRecorded = recordReplay(CLASSIC_CAMPAIGN_LEVELS, {
            levelId: "classic-01",
            mode: "classic",
            seed: replay.seed,
            intents: recordedIntents,
          });
          expect(agentRecorded.replay).toEqual(replay);
          expect(transport.requests).toHaveLength(4);
          break;
        }
      }
    }
  }, 30_000);
});
