import type {
  CardinalDir,
  GridCoord,
  RunState,
  SimEvent,
} from "../sim/index.js";
import type { Callout } from "./callouts.js";
import type { GhostPip } from "./ghost.js";

/** What the camera needs to film a slowed-down hit. Places are in Arena tiles. */
export interface ActionShotCue {
  /** Where the hit happens. */
  readonly target: GridCoord;
  /** What to follow at this moment: the Bubble on its way, then the hit. */
  readonly subject: GridCoord;
  readonly dir: CardinalDir;
  /** Something explodes, so the picture has to be wider. */
  readonly blast: boolean;
  /** 0 at the start of the shot, 1 at its end. */
  readonly progress: number;
  /** Simulation time per real time. Effects slow down with it. */
  readonly timeScale: number;
}

/** How long the wall of bubbles takes to fill the picture before the next Level. */
export const DIVE_CLOSE_SEC = 0.45;

/** Per-frame input snapshot and batched SimEvents passed from host to Renderer. */
export interface RenderFrame {
  readonly prevState: Readonly<RunState>;
  readonly currState: Readonly<RunState>;
  readonly alpha: number;
  readonly events: readonly SimEvent[];
  readonly simSpeedMultiplier?: number;
  /** Close calls and the like since the last picture. */
  readonly callouts?: readonly Callout[];
  /** The best Run of this Level, to race against. */
  readonly ghost?: GhostPip;
  /** Nobody is playing yet: Modern shows its opening shot behind the Title Screen. */
  readonly openingShot?: boolean;
  /** A hit is shown again: Modern films it from close by. Retro ignores it. */
  readonly actionShot?: ActionShotCue;
  /**
   * Seconds until the next Level takes the place of this one, once nothing else comes in
   * between. Modern hides the change behind a wall of bubbles. Retro ignores it.
   */
  readonly nextLevelInSec?: number;
}

/** Supported camera viewing modes across the Modern 3D renderer and UI settings. */
export type CameraMode = "third_person" | "diorama" | "overhead";

/** Cycle CameraMode in canonical V-hotkey order: Raised (diorama) -> Overhead -> 3rd-Person. */
export function nextCameraMode(mode: CameraMode): CameraMode {
  switch (mode) {
    case "third_person":
      return "diorama";
    case "diorama":
      return "overhead";
    case "overhead":
      return "third_person";
  }
}

/** Presentation options shared across Retro and Modern renderers. */
export interface RendererOptions {
  readonly reducedMotion: boolean;
  readonly quality: "high" | "balanced";
  readonly cameraMode: CameraMode;
  readonly cameraYawSteps?: number;
  readonly scanlines: boolean;
  readonly retroScaling?: "integer" | "fit";
}

/** Normalized renderer options with optional fields materialized. */
export interface ResolvedRendererOptions {
  readonly reducedMotion: boolean;
  readonly quality: "high" | "balanced";
  readonly cameraMode: CameraMode;
  readonly cameraYawSteps: number;
  readonly scanlines: boolean;
  readonly retroScaling: "integer" | "fit";
}

export const DEFAULT_RENDERER_OPTIONS: ResolvedRendererOptions = Object.freeze({
  reducedMotion: false,
  quality: "high",
  cameraMode: "diorama",
  cameraYawSteps: 0,
  scanlines: false,
  retroScaling: "fit",
});

/** Normalize RendererOptions with default values for optional fields. */
export function resolveRendererOptions(
  options?: Partial<RendererOptions>,
): ResolvedRendererOptions {
  const rawYaw = options?.cameraYawSteps;
  const cameraYawSteps =
    typeof rawYaw === "number" && Number.isFinite(rawYaw)
      ? Math.round(rawYaw)
      : DEFAULT_RENDERER_OPTIONS.cameraYawSteps;
  return {
    reducedMotion:
      options?.reducedMotion ?? DEFAULT_RENDERER_OPTIONS.reducedMotion,
    quality: options?.quality ?? DEFAULT_RENDERER_OPTIONS.quality,
    cameraMode: options?.cameraMode ?? DEFAULT_RENDERER_OPTIONS.cameraMode,
    cameraYawSteps,
    scanlines: options?.scanlines ?? DEFAULT_RENDERER_OPTIONS.scanlines,
    retroScaling:
      options?.retroScaling ?? DEFAULT_RENDERER_OPTIONS.retroScaling,
  };
}

export type RendererKind = "retro" | "modern";

/** Symmetric 4-method Renderer seam hiding Retro2D and Modern WebGPU implementations. */
export interface Renderer {
  mount(container: HTMLElement): Promise<void>;
  render(frame: RenderFrame): void;
  setOptions(options: RendererOptions): void;
  dispose(): void;
}
