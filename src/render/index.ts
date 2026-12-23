import type { ModernRendererConfig } from "./modern/modernRenderer.js";
import type { Renderer, RendererKind } from "./renderer.js";
import type { RetroRendererConfig } from "./retro/retroRenderer.js";

export * from "./renderer.js";
export * from "./callouts.js";
export * from "./ghost.js";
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
    const retroConfig = config as RetroRendererConfig | undefined;
    const [{ RetroRenderer }, sheetModule] = await Promise.all([
      import("./retro/retroRenderer.js"),
      retroConfig?.atlas === undefined && typeof Image !== "undefined"
        ? import("./retro/sheetAtlas.js")
        : Promise.resolve(null),
    ]);
    let resolvedConfig = retroConfig;
    if (sheetModule !== null) {
      const loaded = await sheetModule.loadSheetSpriteAtlas({
        onWarning: (message) => {
          console.warn(message);
        },
      });
      resolvedConfig = { ...retroConfig, atlas: loaded.atlas };
    }
    return new RetroRenderer(resolvedConfig);
  }
  const { ModernRenderer } = await import("./modern/modernRenderer.js");
  return new ModernRenderer(config);
}
