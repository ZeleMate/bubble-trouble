import type { RunState, SimEvent } from "../sim/index.js";

/** Per-frame input snapshot and batched SimEvents passed from host to Renderer. */
export interface RenderFrame {
  readonly prevState: Readonly<RunState>;
  readonly currState: Readonly<RunState>;
  readonly alpha: number;
  readonly events: readonly SimEvent[];
  readonly simSpeedMultiplier?: number;
  /** Nobody is playing yet: Modern shows its opening shot behind the Title Screen. */
  readonly openingShot?: boolean;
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
