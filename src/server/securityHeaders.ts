import type { Plugin } from "vite";

/**
 * Content Security Policy of the built game. Everything it loads is same-origin; `blob:` and
 * `data:` cover textures and buffers embedded in `.glb` model overrides.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' blob: data:",
  "connect-src 'self' blob: data:",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/**
 * Headers of the local dev and preview servers. No other page may frame the game, or it could
 * trick the player into clicking "Start Agent" and spending OpenRouter credits.
 * `frame-ancestors` has no effect in a `<meta>` tag, so it has to be a header.
 */
export const LOCAL_SERVER_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

/**
 * Put the policy into the built `index.html`, so it applies on any static host too. The dev
 * server is left out: its hot reload needs inline styles and scripts.
 */
export function createContentSecurityPolicyPlugin(): Plugin {
  return {
    name: "tide-poppers-content-security-policy",
    apply: "build",
    transformIndexHtml: () => [
      {
        tag: "meta",
        attrs: {
          "http-equiv": "Content-Security-Policy",
          content: CONTENT_SECURITY_POLICY,
        },
        injectTo: "head-prepend",
      },
    ],
  };
}
