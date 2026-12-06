import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { URL, fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      specifier.endsWith(".js") &&
      context.parentURL !== undefined
    ) {
      const tsSpecifier = `${specifier.slice(0, -3)}.ts`;
      const tsUrl = new URL(tsSpecifier, context.parentURL);
      if (tsUrl.protocol === "file:" && existsSync(fileURLToPath(tsUrl))) {
        return nextResolve(tsSpecifier, context);
      }
    }
    return nextResolve(specifier, context);
  },
});
