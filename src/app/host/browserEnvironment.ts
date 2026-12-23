import type {
  AgentTransportResponse,
  KeyInputEvent,
  KeyboardListenerHost,
} from "../../controllers/index.js";
import type { StorageLike } from "../hudState.js";

/** Some browsers read the blob after click() returns; revoking early cancels the download. */
const REPLAY_URL_REVOKE_DELAY_MS = 30_000;

export interface HostWindowTarget extends KeyboardListenerHost {
  addEventListener(
    type: "keydown" | "keyup",
    listener: (event: KeyInputEvent) => void,
  ): void;
  addEventListener(type: "blur" | "pointerdown", listener: () => void): void;
  removeEventListener(
    type: "keydown" | "keyup",
    listener: (event: KeyInputEvent) => void,
  ): void;
  removeEventListener(type: "blur" | "pointerdown", listener: () => void): void;
}

export interface HostFetchRequestInit {
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly signal: AbortSignal;
}

export type HostFetch = (
  input: string,
  init: HostFetchRequestInit,
) => Promise<AgentTransportResponse>;

/** Everything the game host takes from the browser. Tests pass their own. */
export interface HostEnvironment {
  readonly fetchImpl: HostFetch;
  readonly storage: StorageLike | null;
  readonly requestFrame: (cb: (timestampMs: number) => void) => number;
  readonly cancelFrame: (handle: number) => void;
  readonly matchReducedMotion: () => boolean;
  readonly windowTarget: HostWindowTarget | null;
  readonly downloadReplay: (filename: string, json: string) => void;
  readonly now: () => number;
}

function matchReducedMotion(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function browserFetch(
  input: string,
  init: HostFetchRequestInit,
): Promise<AgentTransportResponse> {
  return globalThis.fetch(input, {
    method: init.method,
    headers: { ...init.headers },
    ...(init.body !== undefined ? { body: init.body } : {}),
    signal: init.signal,
  });
}

function downloadReplay(filename: string, json: string): void {
  if (
    typeof document === "undefined" ||
    typeof Blob === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return;
  }
  const blob = new Blob([json], { type: "application/json" });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  link.style.display = "none";
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, REPLAY_URL_REVOKE_DELAY_MS);
  }
}

/** Fill whatever the caller did not inject with the real browser. */
export function resolveHostEnvironment(
  overrides: Partial<HostEnvironment>,
): HostEnvironment {
  return {
    fetchImpl: overrides.fetchImpl ?? browserFetch,
    // null is a choice (play without storage or keys), so only undefined falls back.
    storage:
      overrides.storage !== undefined ? overrides.storage : browserStorage(),
    windowTarget:
      overrides.windowTarget !== undefined
        ? overrides.windowTarget
        : typeof window === "undefined"
          ? null
          : window,
    requestFrame:
      overrides.requestFrame ?? ((cb) => globalThis.requestAnimationFrame(cb)),
    cancelFrame:
      overrides.cancelFrame ??
      ((handle) => {
        globalThis.cancelAnimationFrame(handle);
      }),
    matchReducedMotion: overrides.matchReducedMotion ?? matchReducedMotion,
    downloadReplay: overrides.downloadReplay ?? downloadReplay,
    now: overrides.now ?? (() => Date.now()),
  };
}
