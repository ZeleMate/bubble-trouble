import { defineConfig, devices } from "@playwright/test";

const E2E_PORT = 4179;
const BASE_URL = `http://127.0.0.1:${String(E2E_PORT)}`;
const IS_CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./test/e2e",
  timeout: 120_000,
  expect: {
    timeout: 30_000,
  },
  workers: 1,
  forbidOnly: IS_CI,
  // The flows are meant to be deterministic: a retry would only hide a flaky one.
  retries: 0,
  reporter: IS_CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: BASE_URL,
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
        launchOptions: {
          // Software WebGL2, so the Modern renderer runs the same with and without a GPU.
          args: [
            "--use-gl=angle",
            "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader",
            "--ignore-gpu-blocklist",
          ],
        },
      },
    },
  ],
  webServer: {
    command: `pnpm run build && pnpm exec vite preview --host 127.0.0.1 --port ${String(E2E_PORT)} --strictPort`,
    url: BASE_URL,
    // Never reuse a server: it could be serving a stale build or another worktree.
    reuseExistingServer: false,
    timeout: 120_000,
    // The preview server mounts the real agent proxy. Keep a developer's own key out of it.
    env: { OPENROUTER_API_KEY: "" },
  },
});
