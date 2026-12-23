import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { LineReader } from "./bridge/lineReader.js";
import {
  MAX_BRIDGE_LINE_BYTES,
  makeErrorResponse,
  type BridgeResponse,
} from "./bridge/protocol.js";
import { EvalBridgeSession } from "./bridge/session.js";

export type * from "./bridge/protocol.js";
export { EvalBridgeSession };

const MIN_LINE_BYTES = 1024;

export interface RunBridgeStdioOptions {
  readonly input?: NodeJS.ReadableStream;
  readonly output?: NodeJS.WritableStream;
  readonly session?: EvalBridgeSession;
  readonly maxLineBytes?: number;
}

/** Run the memory-bounded JSON-lines stdio loop on input/output streams until EOF. */
export async function runBridgeStdio({
  input = process.stdin,
  output = process.stdout,
  session = new EvalBridgeSession(),
  maxLineBytes: requestedLineBytes = MAX_BRIDGE_LINE_BYTES,
}: RunBridgeStdioOptions = {}): Promise<void> {
  const maxLineBytes = Math.max(MIN_LINE_BYTES, requestedLineBytes);
  const respond = (response: BridgeResponse): void => {
    output.write(`${JSON.stringify(response)}\n`);
  };
  const lines = new LineReader({
    maxLineBytes,
    onLine: (line) => {
      respond(session.handleLine(line));
    },
    onOversizedLine: () => {
      respond(
        makeErrorResponse(
          "PAYLOAD_TOO_LARGE",
          `Request line exceeds ${String(maxLineBytes)} byte limit.`,
        ),
      );
    },
  });
  for await (const chunk of input) {
    lines.push(chunk);
  }
  lines.end();
}

export function isDirectCliExecution(
  entry: string | undefined = process.argv[1],
  moduleUrl: string = import.meta.url,
): boolean {
  if (entry === undefined || entry.length === 0) {
    return false;
  }
  try {
    const selfPath = realpathSync(fileURLToPath(moduleUrl));
    const argPath = realpathSync(resolve(entry));
    return selfPath === argPath;
  } catch {
    return false;
  }
}

if (isDirectCliExecution()) {
  runBridgeStdio().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
