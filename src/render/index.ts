import type { ModernRendererConfig } from "./modern/modernRenderer.js";
import type { Renderer, RendererKind } from "./renderer.js";
import type { RetroRendererConfig } from "./retro/retroRenderer.js";

export * from "./renderer.js";
export * from "./hitStop.js";
export * from "./retro/index.js";

export type { ModernRendererConfig };

/** Instantiate a Renderer adapter behind the symmetric Renderer seam (lazy-loading Modern 3D). */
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
    const { RetroRenderer } = await import("./retro/retroRenderer.js");
    return new RetroRenderer(config);
  }
  const { ModernRenderer } = await import("./modern/modernRenderer.js");
  return new ModernRenderer(config);
}
