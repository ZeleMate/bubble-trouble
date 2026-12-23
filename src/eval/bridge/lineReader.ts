export interface LineReaderOptions {
  readonly maxLineBytes: number;
  readonly onLine: (line: string) => void;
  /** Called once for a line that is too long. The rest of that line is skipped. */
  readonly onOversizedLine: () => void;
}

/** Split a stream of bytes into lines, without ever holding more than one line in memory. */
export class LineReader {
  private readonly options: LineReaderOptions;
  private pending: Buffer[] = [];
  private pendingBytes = 0;
  private isSkipping = false;

  constructor(options: LineReaderOptions) {
    this.options = options;
  }

  push(chunk: Buffer | string): void {
    let rest = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
    for (;;) {
      const newline = rest.indexOf(0x0a);
      if (newline === -1) {
        this.append(rest);
        return;
      }
      this.append(rest.subarray(0, newline));
      this.endLine();
      rest = rest.subarray(newline + 1);
    }
  }

  /** The stream ended. What is left over is the last line. */
  end(): void {
    this.endLine();
  }

  private append(part: Buffer): void {
    if (this.isSkipping) {
      return;
    }
    if (this.pendingBytes + part.length > this.options.maxLineBytes) {
      this.pending = [];
      this.pendingBytes = 0;
      this.isSkipping = true;
      this.options.onOversizedLine();
      return;
    }
    this.pending.push(part);
    this.pendingBytes += part.length;
  }

  private endLine(): void {
    const line = Buffer.concat(this.pending).toString("utf8");
    const wasSkipping = this.isSkipping;
    this.pending = [];
    this.pendingBytes = 0;
    this.isSkipping = false;
    if (!wasSkipping && line.trim().length > 0) {
      this.options.onLine(line.replace(/\r$/, ""));
    }
  }
}
