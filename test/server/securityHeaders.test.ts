import { describe, expect, it } from "vitest";
import {
  CONTENT_SECURITY_POLICY,
  LOCAL_SERVER_HEADERS,
  createContentSecurityPolicyPlugin,
} from "../../src/server/securityHeaders.js";
import viteConfig from "../../vite.config.js";

describe("Browser security policy (src/server/securityHeaders.ts)", () => {
  it("allows same-origin scripts only, with no inline or eval escape hatch", () => {
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'none'");
    expect(CONTENT_SECURITY_POLICY).toContain("script-src 'self';");
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/unsafe-|https?:|\*/);
  });

  it("puts the policy first in the head of the built page and leaves the dev server alone", () => {
    const plugin = createContentSecurityPolicyPlugin();
    expect(plugin.apply).toBe("build");

    const hook = plugin.transformIndexHtml;
    if (typeof hook !== "function") {
      throw new Error("Expected transformIndexHtml to be a function.");
    }
    expect(hook.call({} as never, "", {} as never)).toEqual([
      {
        tag: "meta",
        attrs: {
          "http-equiv": "Content-Security-Policy",
          content: CONTENT_SECURITY_POLICY,
        },
        injectTo: "head-prepend",
      },
    ]);
  });

  it("stops other pages from framing the dev and preview servers", () => {
    expect(LOCAL_SERVER_HEADERS["X-Frame-Options"]).toBe("DENY");
    expect(LOCAL_SERVER_HEADERS["Content-Security-Policy"]).toBe(
      "frame-ancestors 'none'",
    );
    expect(viteConfig.server?.headers).toEqual(LOCAL_SERVER_HEADERS);
    expect(viteConfig.preview?.headers).toEqual(LOCAL_SERVER_HEADERS);
  });

  it("does not let pages on other localhost ports read what the servers serve", () => {
    expect(viteConfig.server?.cors).toBe(false);
    expect(viteConfig.preview?.cors).toBe(false);
  });
});
