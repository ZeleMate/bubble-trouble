import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  SHOWCASE_LEVELS,
  deserializeReplay,
  serializeReplay,
  type LevelDefinition,
} from "../src/index.js";
import { rehashReplay } from "../src/controllers/replay/record.js";

export const DEFAULT_REPLAY_FIXTURES_DIR = "test/fixtures/replays";

export interface RehashFileResult {
  readonly filePath: string;
  readonly changed: boolean;
  readonly rulesVersion: string;
  readonly checkpoints: number;
}

export interface RehashSummary {
  readonly files: readonly RehashFileResult[];
  readonly changedCount: number;
}

function collectReplayFilesFromDir(dirPath: string, out: string[]): void {
  const entries = readdirSync(dirPath, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    const fullPath = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectReplayFilesFromDir(fullPath, out);
    } else if (entry.isFile() && entry.name.endsWith(".replay.json")) {
      out.push(fullPath);
    }
  }
}

/** Discover all `*.replay.json` files from the provided file or directory targets. */
export function discoverReplayFiles(targets: readonly string[]): string[] {
  const discovered: string[] = [];
  for (const target of targets) {
    const absPath = resolve(target);
    if (!existsSync(absPath)) {
      throw new Error(`Replay path does not exist: ${target}`);
    }
    const stat = statSync(absPath);
    if (stat.isDirectory()) {
      collectReplayFilesFromDir(absPath, discovered);
    } else if (stat.isFile()) {
      discovered.push(absPath);
    }
  }
  return [...new Set(discovered)].sort((a, b) => a.localeCompare(b));
}

/** Rehash all discovered Replay fixtures against the current rules version. */
export function rehashReplayFiles(
  targets: readonly string[],
  options?: {
    readonly check?: boolean;
    readonly levels?: readonly LevelDefinition[];
  },
): RehashSummary {
  const checkOnly = options?.check === true;
  const filePaths = discoverReplayFiles(targets);

  const pendingWrites: {
    readonly filePath: string;
    readonly nextJson: string;
  }[] = [];
  const files: RehashFileResult[] = [];
  let changedCount = 0;

  for (const filePath of filePaths) {
    const raw = readFileSync(filePath, "utf8");
    const parsed = deserializeReplay(raw);
    if (!parsed.ok) {
      const detail = parsed.issues
        .map((issue) => `${issue.path}: ${issue.message}`)
        .join("; ");
      throw new Error(`Invalid replay fixture "${filePath}": ${detail}`);
    }

    const levelsForReplay =
      options?.levels ??
      (parsed.replay.mode === "showcase"
        ? SHOWCASE_LEVELS
        : CLASSIC_CAMPAIGN_LEVELS);
    const updated = rehashReplay(parsed.replay, levelsForReplay);
    const nextJson = serializeReplay(updated);
    const changed = serializeReplay(parsed.replay) !== nextJson;

    if (changed) {
      changedCount += 1;
      if (!checkOnly) {
        pendingWrites.push({ filePath, nextJson });
      }
    }

    files.push({
      filePath,
      changed,
      rulesVersion: updated.rulesVersion,
      checkpoints: updated.checkpoints.length,
    });
  }

  for (const write of pendingWrites) {
    writeFileSync(write.filePath, write.nextJson, "utf8");
  }

  return { files, changedCount };
}

export interface RunRehashCliOptions {
  readonly cwd?: string;
  readonly log?: (message: string) => void;
  readonly levels?: readonly LevelDefinition[];
}

/** Execute the replays:rehash CLI workflow and return an exit status code. */
export function runRehashCli(
  argv: readonly string[],
  options?: RunRehashCliOptions,
): number {
  const cwd = options?.cwd ?? process.cwd();
  const log =
    options?.log ??
    ((msg: string) => {
      console.log(msg);
    });
  // pnpm forwards a bare "--" separator to the script.
  const args = argv.filter((arg) => arg !== "--");
  const unknownFlags = args.filter(
    (arg) => arg.startsWith("-") && arg !== "--check",
  );
  if (unknownFlags.length > 0) {
    log(
      `Unknown option(s): ${unknownFlags.join(", ")}. Only --check is supported; no files were changed.`,
    );
    return 2;
  }
  const check = args.includes("--check");
  const rawTargets = args.filter((arg) => arg !== "--check");

  let targets: string[];
  if (rawTargets.length === 0) {
    const defaultDir = resolve(cwd, DEFAULT_REPLAY_FIXTURES_DIR);
    if (!existsSync(defaultDir)) {
      log(
        `No replay fixtures directory found at ${DEFAULT_REPLAY_FIXTURES_DIR}; 0 fixtures rehashed.`,
      );
      return 0;
    }
    targets = [defaultDir];
  } else {
    targets = rawTargets.map((target) => resolve(cwd, target));
  }

  const summary = rehashReplayFiles(targets, {
    check,
    ...(options?.levels !== undefined ? { levels: options.levels } : {}),
  });

  if (summary.files.length === 0) {
    log("No *.replay.json fixtures found.");
    return 0;
  }

  for (const file of summary.files) {
    const verb = file.changed
      ? check
        ? "outdated"
        : "rehashed"
      : "up-to-date";
    log(
      `[${verb}] ${file.filePath} (rules=${file.rulesVersion}, checkpoints=${String(file.checkpoints)})`,
    );
  }

  if (check && summary.changedCount > 0) {
    log(
      `${String(summary.changedCount)} replay fixture(s) require rehashing. Run "pnpm run replays:rehash".`,
    );
    return 1;
  }

  return 0;
}

const isMainModule =
  process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isMainModule) {
  process.exitCode = runRehashCli(process.argv.slice(2));
}
