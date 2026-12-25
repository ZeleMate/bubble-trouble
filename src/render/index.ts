import type { ModernRendererConfig } from "./modern/modernRenderer.js";
import type { Renderer, RendererKind } from "./renderer.js";
import {
  RetroRenderer,
  type RetroRendererConfig,
} from "./retro/retroRenderer.js";
import { loadSheetSpriteAtlas } from "./retro/sheetAtlas.js";

export {
  DEFAULT_RENDERER_OPTIONS,
  DIVE_CLOSE_SEC,
  nextCameraMode,
  type ActionShotCue,
  type CameraMode,
  type RenderFrame,
  type Renderer,
  type RendererKind,
  type RendererOptions,
} from "./renderer.js";
export { CalloutWatcher, type Callout } from "./callouts.js";
export type { GhostPip } from "./ghost.js";
export { advanceHitStop, planHitStopFrames } from "./hitStop.js";
export {
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
} from "./retro/layoutPlanner.js";
export { StarTrail } from "./retro/starTrail.js";
export { TitlePainter } from "./retro/titlePainter.js";

/**
 * Create one of the two Renderers. Modern is large and loads on demand. Retro is always there,
 * because the game falls back to it when Modern does not start.
 */
export async function createRenderer(
  kind: "retro",
  config?: RetroRendererConfig,
): Promise<Renderer>;
export async function createRenderer(
  kind: "modern",
  config?: ModernRendererConfig,
): Promise<Renderer>;
export async function createRenderer(
  kind: RendererKind,
  config?: RetroRendererConfig | ModernRendererConfig,
): Promise<Renderer>;
export async function createRenderer(
  kind: RendererKind,
  config?: RetroRendererConfig | ModernRendererConfig,
): Promise<Renderer> {
  if (kind === "retro") {
    const retroConfig = config as RetroRendererConfig | undefined;
    if (retroConfig?.atlas !== undefined || typeof Image === "undefined") {
      return new RetroRenderer(retroConfig);
    }
    const { atlas } = await loadSheetSpriteAtlas({
      onWarning: (message) => {
        console.warn(message);
      },
    });
    return new RetroRenderer({ ...retroConfig, atlas });
  }
  const { ModernRenderer } = await import("./modern/modernRenderer.js");
  return new ModernRenderer(config);
}
