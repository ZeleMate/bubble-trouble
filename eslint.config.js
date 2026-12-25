// @ts-check
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import prettier from "eslint-config-prettier/flat";
import tseslint from "typescript-eslint";

/**
 * What each layer may import. Everything points towards the pure simulation core, and only
 * the app knows how the layers fit together (docs/decisions/0014-deep-modules-inside-layers.md).
 */
const LAYER_IMPORTS = {
  controllers: ["sim"],
  render: ["sim"],
  audio: ["sim"],
  server: ["sim", "controllers"],
  eval: ["sim", "controllers"],
  app: ["sim", "controllers", "render", "audio"],
};
const LAYERS = ["sim", ...Object.keys(LAYER_IMPORTS)];

/** Retro and Modern are two adapters of one seam: they share src/render/, not each other. */
const RENDERER_SIBLINGS = {
  "render/retro": ["modern"],
  "render/modern": ["retro"],
  "render/cast": ["retro", "modern"],
};

/**
 * @param {string} dir
 * @param {readonly string[]} forbidden
 */
function forbidImports(dir, forbidden) {
  return {
    files: [`src/${dir}/**/*.ts`],
    rules: {
      /** @type {["error", { patterns: { regex: string, message: string }[] }]} */
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: `^\\.\\.?/(.*/)?(${forbidden.join("|")})/`,
              message: `src/${dir}/ must not depend on ${forbidden.join(", ")} (ADR 0014).`,
            },
            {
              regex: `^(\\.\\./)+(${LAYERS.join("|")})/(?!index\\.js$)`,
              message:
                "Import another layer through its index.js, which names what it offers (ADR 0014).",
            },
          ],
        },
      ],
    },
  };
}

/** @param {readonly string[]} allowed */
const layersExcept = (allowed) => LAYERS.filter((l) => !allowed.includes(l));

const layerRules = [
  ...Object.entries(LAYER_IMPORTS).map(([layer, allowed]) =>
    forbidImports(layer, layersExcept([layer, ...allowed])),
  ),
  ...Object.entries(RENDERER_SIBLINGS).map(([dir, siblings]) =>
    forbidImports(dir, [...layersExcept(["render", "sim"]), ...siblings]),
  ),
];

export default defineConfig(
  {
    ignores: [
      "dist/",
      "coverage/",
      "playwright-report/",
      "test-results/",
      "**/.venv/",
      ".github/",
    ],
  },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // What a layer offers to the others is a decision, so its entry names every export.
    files: ["src/*/index.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "ExportAllDeclaration",
          message: "Name what this layer exports (ADR 0014).",
        },
      ],
    },
  },
  {
    files: ["src/sim/**/*.ts"],
    ignores: ["src/sim/**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex:
                "(^|/)(controllers|render|audio|server|eval|app)(/|$)|^\\.\\./index(\\.js|\\.ts)?$",
              message:
                "Simulation core (src/sim/) must stay pure and cannot import sibling layers or src/index.",
            },
            {
              regex: "^(node:|vite(/|$)|happy-dom(/|$)|three(/|$))",
              message:
                "Simulation core (src/sim/) cannot depend on Node built-ins or browser/rendering libraries.",
            },
          ],
        },
      ],
      "no-restricted-globals": [
        "error",
        "window",
        "document",
        "self",
        "globalThis",
        "navigator",
        "location",
        "history",
        "localStorage",
        "sessionStorage",
        "fetch",
        "HTMLElement",
        "HTMLCanvasElement",
        "CanvasRenderingContext2D",
        "AudioContext",
        "WebGLRenderingContext",
        "WebGL2RenderingContext",
        "requestAnimationFrame",
        "cancelAnimationFrame",
        "performance",
        "setTimeout",
        "clearTimeout",
        "setInterval",
        "clearInterval",
        "alert",
        "confirm",
        "prompt",
        "XMLHttpRequest",
        "WebSocket",
        "EventSource",
        "Worker",
        "process",
        "Buffer",
        "console",
      ],
      "no-restricted-properties": [
        "error",
        {
          object: "Math",
          property: "random",
          message:
            "Use the deterministic seeded PRNG in src/sim/ instead of Math.random().",
        },
        {
          object: "Date",
          property: "now",
          message:
            "Use the integer simulation tick counter instead of Date.now().",
        },
      ],
    },
  },
  layerRules,
  {
    files: ["**/*.js"],
    extends: [tseslint.configs.disableTypeChecked],
  },
  prettier,
);
