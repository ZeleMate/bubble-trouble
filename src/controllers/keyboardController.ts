import type {
  CardinalDir,
  InputController,
  Intent,
  PollIntentResult,
  RunState,
} from "../sim/index.js";

/** Minimal keyboard event shape compatible with DOM KeyboardEvent and Node tests. */
export interface KeyInputEvent {
  readonly code?: string;
  readonly key?: string;
  readonly repeat?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
  readonly target?: unknown;
  readonly preventDefault?: () => void;
}

/** Minimal event host interface compatible with Window without requiring DOM lib types. */
export interface KeyboardListenerHost {
  addEventListener(
    type: "keydown" | "keyup",
    listener: (event: KeyInputEvent) => void,
  ): void;
  addEventListener(type: "blur", listener: () => void): void;
  removeEventListener(
    type: "keydown" | "keyup",
    listener: (event: KeyInputEvent) => void,
  ): void;
  removeEventListener(type: "blur", listener: () => void): void;
}

type KeyAction =
  | { readonly kind: "move"; readonly keyId: string; readonly dir: CardinalDir }
  | { readonly kind: "push"; readonly keyId: string };

interface ActiveMoveKey {
  readonly keyId: string;
  readonly dir: CardinalDir;
}

const CODE_ACTION_MAP: Readonly<Record<string, KeyAction>> = {
  ArrowUp: { kind: "move", keyId: "ArrowUp", dir: "up" },
  KeyW: { kind: "move", keyId: "KeyW", dir: "up" },
  ArrowDown: { kind: "move", keyId: "ArrowDown", dir: "down" },
  KeyS: { kind: "move", keyId: "KeyS", dir: "down" },
  ArrowLeft: { kind: "move", keyId: "ArrowLeft", dir: "left" },
  KeyA: { kind: "move", keyId: "KeyA", dir: "left" },
  ArrowRight: { kind: "move", keyId: "ArrowRight", dir: "right" },
  KeyD: { kind: "move", keyId: "KeyD", dir: "right" },
  Space: { kind: "push", keyId: "Space" },
  KeyZ: { kind: "push", keyId: "KeyZ" },
  KeyJ: { kind: "push", keyId: "KeyJ" },
  Enter: { kind: "push", keyId: "Enter" },
};

const KEY_FALLBACK_MAP: Readonly<Record<string, KeyAction>> = {
  arrowup: { kind: "move", keyId: "ArrowUp", dir: "up" },
  w: { kind: "move", keyId: "KeyW", dir: "up" },
  arrowdown: { kind: "move", keyId: "ArrowDown", dir: "down" },
  s: { kind: "move", keyId: "KeyS", dir: "down" },
  arrowleft: { kind: "move", keyId: "ArrowLeft", dir: "left" },
  a: { kind: "move", keyId: "KeyA", dir: "left" },
  arrowright: { kind: "move", keyId: "ArrowRight", dir: "right" },
  d: { kind: "move", keyId: "KeyD", dir: "right" },
  " ": { kind: "push", keyId: "Space" },
  spacebar: { kind: "push", keyId: "Space" },
  z: { kind: "push", keyId: "KeyZ" },
  j: { kind: "push", keyId: "KeyJ" },
  enter: { kind: "push", keyId: "Enter" },
};

function getTargetTagName(target: unknown): string | null {
  if (typeof target !== "object" || target === null) {
    return null;
  }
  const candidate = target as {
    readonly tagName?: unknown;
    readonly isContentEditable?: unknown;
  };
  if (candidate.isContentEditable === true) {
    return "CONTENTEDITABLE";
  }
  return typeof candidate.tagName === "string"
    ? candidate.tagName.toUpperCase()
    : null;
}

export function isEditableTarget(target: unknown): boolean {
  const tag = getTargetTagName(target);
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    tag === "CONTENTEDITABLE"
  );
}

/** Space and Enter belong to a focused button or link, not to the game. */
export function isInteractiveControlTarget(target: unknown): boolean {
  const tag = getTargetTagName(target);
  return tag === "BUTTON" || tag === "A" || tag === "SUMMARY";
}

function resolveKeyAction(event: KeyInputEvent): KeyAction | null {
  if (typeof event.code === "string" && event.code.length > 0) {
    const byCode = Object.hasOwn(CODE_ACTION_MAP, event.code)
      ? CODE_ACTION_MAP[event.code]
      : undefined;
    if (byCode !== undefined) {
      return byCode;
    }
  }
  if (typeof event.key === "string" && event.key.length > 0) {
    const lower = event.key.toLowerCase();
    return Object.hasOwn(KEY_FALLBACK_MAP, lower)
      ? (KEY_FALLBACK_MAP[lower] ?? null)
      : null;
  }
  return null;
}

const CCW_CARDINAL_ORDER: readonly CardinalDir[] = [
  "up",
  "left",
  "down",
  "right",
];

/**
 * Remap a camera-relative cardinal move intent into world cardinal space for a
 * Q/E camera yaw orbit step (+1 rotates camera view 90° CCW, -1 rotates 90° CW).
 */
export function remapCardinalDirByYawSteps(
  dir: CardinalDir,
  yawSteps: number,
): CardinalDir {
  const safeSteps = Number.isFinite(yawSteps) ? Math.round(yawSteps) : 0;
  const quarterTurns = ((safeSteps % 4) + 4) % 4;
  if (quarterTurns === 0) {
    return dir;
  }
  const index = CCW_CARDINAL_ORDER.indexOf(dir);
  const rotated = CCW_CARDINAL_ORDER[(index + quarterTurns) % 4];
  return rotated ?? dir;
}

/**
 * Keyboard InputController supporting Arrow keys / WASD movement (latest-pressed wins,
 * with optional camera-relative yaw remapping) and Space / Z / J / Enter push input.
 */
export class KeyboardController implements InputController {
  private readonly activeMoveKeys: ActiveMoveKey[] = [];
  private readonly heldPushKeys = new Set<string>();
  private queuedPush = false;
  private cameraYawSteps = 0;
  private detachHost: (() => void) | null = null;
  private lastStartTick = -1;
  private lastPolledTick = -1;

  /** Set the 90° camera yaw orbit steps used to remap directional inputs. */
  setCameraYawSteps(yawSteps: number): void {
    this.cameraYawSteps = Number.isFinite(yawSteps) ? Math.round(yawSteps) : 0;
  }

  /** Return the currently active 90° camera yaw orbit steps. */
  getCameraYawSteps(): number {
    return this.cameraYawSteps;
  }

  /** Attach keydown, keyup, and blur listeners to a host (e.g. window) and return a detach callback. */
  attach(host: KeyboardListenerHost): () => void {
    this.detach();

    const onKeyDown = (event: KeyInputEvent): void => {
      this.handleKeyDown(event);
    };
    const onKeyUp = (event: KeyInputEvent): void => {
      this.handleKeyUp(event);
    };
    const onBlur = (): void => {
      this.clear();
    };

    host.addEventListener("keydown", onKeyDown);
    host.addEventListener("keyup", onKeyUp);
    host.addEventListener("blur", onBlur);

    const detach = (): void => {
      host.removeEventListener("keydown", onKeyDown);
      host.removeEventListener("keyup", onKeyUp);
      host.removeEventListener("blur", onBlur);
      if (this.detachHost === detach) {
        this.detachHost = null;
      }
    };

    this.detachHost = detach;
    return detach;
  }

  /** Detach active listeners without clearing already-detached hosts. */
  detach(): void {
    if (this.detachHost !== null) {
      const fn = this.detachHost;
      this.detachHost = null;
      fn();
    }
  }

  /** Clear all currently held movement/push keys and any latched push tap. */
  clear(): void {
    this.activeMoveKeys.length = 0;
    this.heldPushKeys.clear();
    this.queuedPush = false;
  }

  /** Handle a keydown event, returning true when consumed as a gameplay control. */
  handleKeyDown(event: KeyInputEvent): boolean {
    if (
      event.ctrlKey === true ||
      event.metaKey === true ||
      event.altKey === true ||
      isEditableTarget(event.target)
    ) {
      return false;
    }
    const action = resolveKeyAction(event);
    if (action === null) {
      return false;
    }

    if (
      action.kind === "push" &&
      (action.keyId === "Space" || action.keyId === "Enter") &&
      isInteractiveControlTarget(event.target)
    ) {
      return false;
    }

    event.preventDefault?.();

    if (action.kind === "move") {
      this.removeMoveKey(action.keyId);
      this.activeMoveKeys.push({ keyId: action.keyId, dir: action.dir });
      return true;
    }

    this.heldPushKeys.add(action.keyId);
    if (event.repeat !== true) {
      this.queuedPush = true;
    }
    return true;
  }

  /** Handle a keyup event, releasing the matching movement or push key. */
  handleKeyUp(event: KeyInputEvent): boolean {
    const action = resolveKeyAction(event);
    if (action === null) {
      return false;
    }

    if (action.kind === "move") {
      this.removeMoveKey(action.keyId);
    } else {
      this.heldPushKeys.delete(action.keyId);
    }
    return true;
  }

  start(state: Readonly<RunState>): void {
    this.lastStartTick = state.tick;
    this.queuedPush = false;
  }

  pollIntent(state: Readonly<RunState>, tick: number): PollIntentResult {
    this.lastPolledTick = tick;
    const hadQueuedPush = this.queuedPush;
    this.queuedPush = false;

    if (state.phase !== "playing") {
      return {
        kind: "intent",
        intent: { move: null, push: false },
      };
    }

    const active = this.activeMoveKeys[this.activeMoveKeys.length - 1];
    const move =
      active !== undefined
        ? remapCardinalDirByYawSteps(active.dir, this.cameraYawSteps)
        : null;
    const intent: Intent = {
      move,
      push: hadQueuedPush || this.heldPushKeys.size > 0,
    };

    return { kind: "intent", intent };
  }

  dispose(): void {
    this.detach();
    this.clear();
  }

  getDiagnostics(): {
    readonly lastStartTick: number;
    readonly lastPolledTick: number;
  } {
    return {
      lastStartTick: this.lastStartTick,
      lastPolledTick: this.lastPolledTick,
    };
  }

  private removeMoveKey(keyId: string): void {
    const idx = this.activeMoveKeys.findIndex((entry) => entry.keyId === keyId);
    if (idx >= 0) {
      this.activeMoveKeys.splice(idx, 1);
    }
  }
}
