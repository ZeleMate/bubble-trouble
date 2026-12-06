import type { Renderer, RendererKind } from "./renderer.js";
import type { RetroRendererConfig } from "./retro/retroRenderer.js";

export * from "./renderer.js";
export * from "./hitStop.js";
export * from "./retro/index.js";

/** Instantiate a Renderer adapter behind the symmetric Renderer seam. */
export async function createRenderer(
  kind: RendererKind,
  config?: RetroRendererConfig,
): Promise<Renderer> {
  if (kind === "retro") {
    const { RetroRenderer } = await import("./retro/retroRenderer.js");
    return new RetroRenderer(config);
  }
  throw new Error("Modern WebGPU renderer is not available until M5b.");
}
