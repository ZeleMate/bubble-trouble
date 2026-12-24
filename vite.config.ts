import { defineConfig } from "vite";
import { createAgentProxyVitePlugin } from "./src/server/agentProxy.js";
import {
  LOCAL_SERVER_HEADERS,
  createContentSecurityPolicyPlugin,
} from "./src/server/securityHeaders.js";

export default defineConfig({
  plugins: [createAgentProxyVitePlugin(), createContentSecurityPolicyPlugin()],
  server: {
    host: "127.0.0.1",
    strictPort: false,
    headers: { ...LOCAL_SERVER_HEADERS },
  },
  preview: {
    host: "127.0.0.1",
    headers: { ...LOCAL_SERVER_HEADERS },
  },
  build: {
    outDir: "dist/web",
    emptyOutDir: true,
  },
});
