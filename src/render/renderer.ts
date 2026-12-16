import type { RunState, SimEvent } from "../sim/index.js";

/** Per-frame input snapshot and batched SimEvents passed from host to Renderer. */
export interface RenderFrame {
  readonly prevState: Readonly<RunState>;
  readonly currState: Readonly<RunState>;
  readonly alpha: number;
  readonly events: readonly SimEvent[];
  readonly simSpeedMultiplier?: number;
}

/** Presentation options shared across Retro and Modern renderers. */
export interface RendererOptions {
  readonly reducedMotion: boolean;
  readonly quality: "high" | "balanced";
  readonly cameraMode: "diorama" | "overhead";
  readonly scanlines: boolean;
  readonly retroScaling?: "integer" | "fit";
}

/** Normalized renderer options with retroScaling materialized. */
export interface ResolvedRendererOptions {
  readonly reducedMotion: boolean;
  readonly quality: "high" | "balanced";
  readonly cameraMode: "diorama" | "overhead";
  readonly scanlines: boolean;
  readonly retroScaling: "integer" | "fit";
}

export const DEFAULT_RENDERER_OPTIONS: ResolvedRendererOptions = Object.freeze({
  reducedMotion: false,
  quality: "high",
  cameraMode: "diorama",
  scanlines: false,
  retroScaling: "integer",
});

/** Normalize RendererOptions with default values for optional fields. */
export function resolveRendererOptions(
  options?: Partial<RendererOptions>,
): ResolvedRendererOptions {
  return {
    reducedMotion:
      options?.reducedMotion ?? DEFAULT_RENDERER_OPTIONS.reducedMotion,
    quality: options?.quality ?? DEFAULT_RENDERER_OPTIONS.quality,
    cameraMode: options?.cameraMode ?? DEFAULT_RENDERER_OPTIONS.cameraMode,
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
