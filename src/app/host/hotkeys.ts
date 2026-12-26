import {
  isEditableTarget,
  isInteractiveControlTarget,
  type KeyInputEvent,
} from "../../controllers/index.js";

export type HostCommand =
  | "skipShot"
  | "togglePause"
  | "toggleMenu"
  | "retry"
  | "toggleMute"
  | "cycleCamera"
  | "orbitLeft"
  | "orbitRight";

/** What is on screen decides which hotkeys mean something. */
export interface HotkeyContext {
  readonly titleScreenVisible: boolean;
  readonly shotSkippable: boolean;
  readonly cameraOrbits: boolean;
  /** A Trick Shot can be started again at any time. In a Run too much would be lost. */
  readonly canRetry: boolean;
}

/** The host command behind a key press, or null if the key is not for the host. */
export function hostCommandForKey(
  event: KeyInputEvent,
  context: HotkeyContext,
): HostCommand | null {
  if (
    event.ctrlKey === true ||
    event.metaKey === true ||
    event.altKey === true ||
    event.repeat === true ||
    isEditableTarget(event.target)
  ) {
    return null;
  }
  const { code } = event;
  // Letters also match by character, so they stay where the keyboard layout prints them.
  const key = typeof event.key === "string" ? event.key.toLowerCase() : "";

  if (
    context.shotSkippable &&
    (code === "Escape" ||
      ((code === "Space" || code === "Enter") &&
        !isInteractiveControlTarget(event.target)))
  ) {
    return "skipShot";
  }
  if (code === "Escape" || key === "escape") {
    return "toggleMenu";
  }
  if (!context.titleScreenVisible && (code === "KeyP" || key === "p")) {
    return "togglePause";
  }
  if (
    !context.titleScreenVisible &&
    context.canRetry &&
    (code === "KeyR" || key === "r")
  ) {
    return "retry";
  }
  if (code === "KeyM" || key === "m") {
    return "toggleMute";
  }
  if (code === "KeyV" || key === "v") {
    return "cycleCamera";
  }
  if (!context.titleScreenVisible && context.cameraOrbits) {
    if (code === "KeyQ" || key === "q") {
      return "orbitLeft";
    }
    if (code === "KeyE" || key === "e") {
      return "orbitRight";
    }
  }
  return null;
}
