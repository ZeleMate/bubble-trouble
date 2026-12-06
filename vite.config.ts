import { defineConfig } from "vite";
import { createAgentProxyVitePlugin } from "./src/server/agentProxy.js";

export default defineConfig({
  plugins: [createAgentProxyVitePlugin()],
  server: {
    host: "127.0.0.1",
    strictPort: false,
  },
  preview: {
    host: "127.0.0.1",
  },
  build: {
    outDir: "dist/web",
    emptyOutDir: true,
  },
});
