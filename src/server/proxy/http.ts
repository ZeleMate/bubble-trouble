import type { IncomingMessage, ServerResponse } from "node:http";

/** A header that may be sent once. Repeated ones count as missing. */
export function getHeader(req: IncomingMessage, name: string): string | null {
  const value = req.headers[name.toLowerCase()];
  return typeof value === "string" ? value : null;
}

export class PayloadTooLargeError extends Error {
  constructor(message = "Request payload exceeds maximum allowed size.") {
    super(message);
    this.name = "PayloadTooLargeError";
  }
}

/** Read the whole body, but stop as soon as it is larger than allowed. */
export async function readRequestBodyUtf8(
  req: IncomingMessage,
  maxBytes: number,
): Promise<string> {
  const declaredLenHeader = getHeader(req, "content-length");
  if (declaredLenHeader !== null) {
    const declaredLen = Number.parseInt(declaredLenHeader.trim(), 10);
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      req.resume();
      throw new PayloadTooLargeError();
    }
  }

  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const cleanup = (): void => {
      req.off("data", onData);
      req.off("end", onEnd);
      req.off("error", onError);
      req.off("aborted", onAborted);
    };

    const fail = (err: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(err);
    };

    const onData = (chunk: Buffer | string): void => {
      if (settled) {
        return;
      }
      const buf =
        typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      totalBytes += buf.byteLength;
      if (totalBytes > maxBytes) {
        req.resume();
        fail(new PayloadTooLargeError());
        return;
      }
      chunks.push(buf);
    };

    const onEnd = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(Buffer.concat(chunks).toString("utf8"));
    };

    const onError = (err: Error): void => {
      fail(err);
    };

    const onAborted = (): void => {
      const abortErr = new Error("Client request aborted.");
      abortErr.name = "AbortError";
      fail(abortErr);
    };

    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
    req.on("aborted", onAborted);
  });
}

/** Parse a fetched JSON body, but stop reading as soon as it is larger than allowed. */
export async function readResponseJson(
  response: Response,
  maxBytes: number,
): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  // Leaving the loop early also cancels the download.
  for await (const chunk of response.body ?? []) {
    totalBytes += chunk.byteLength;
    if (totalBytes > maxBytes) {
      throw new PayloadTooLargeError("Upstream answer is too large.");
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders?: Readonly<Record<string, string>>,
): void {
  if (res.writableEnded || res.destroyed) {
    return;
  }
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (extraHeaders !== undefined) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v);
    }
  }
  res.end(payload);
}
