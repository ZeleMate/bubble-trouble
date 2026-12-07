// @ts-check
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import prettier from "eslint-config-prettier/flat";
import tseslint from "typescript-eslint";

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
  {
    files: ["**/*.js"],
    extends: [tseslint.configs.disableTypeChecked],
  },
  prettier,
);
