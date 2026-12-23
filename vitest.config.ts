import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "node",
          environment: "node",
          testTimeout: 15_000,
          include: ["test/**/*.test.ts", "src/**/*.test.ts"],
          exclude: [
            "test/app/**/*.test.ts",
            "src/app/**/*.test.ts",
            "test/e2e/**",
          ],
        },
      },
      {
        test: {
          name: "app",
          environment: "happy-dom",
          testTimeout: 15_000,
          setupFiles: ["test/app/setup.ts"],
          include: ["test/app/**/*.test.ts", "src/app/**/*.test.ts"],
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: [
        "src/**/*.test.ts",
        "src/app/main.ts",
        "src/render/modern/webgpu*.ts",
        "src/render/modern/tsl*.ts",
      ],
      reporter: ["text", "lcov", "cobertura"],
      thresholds: {
        lines: 90,
        branches: 90,
      },
    },
  },
});
