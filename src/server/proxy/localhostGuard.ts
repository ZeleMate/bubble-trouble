import type { IncomingMessage } from "node:http";
import { getHeader } from "./http.js";
import { refuse, type ProxyFailure } from "./outcome.js";

const ALLOWED_LOCALHOST_HOSTNAMES = new Set([
  "localhost",
  "127.0.0.1",
  "[::1]",
]);
const ALLOWED_REMOTE_ADDRESSES = new Set([
  "127.0.0.1",
  "::1",
  "::ffff:127.0.0.1",
]);
const LOCALHOST_HOST_HEADER_REGEX =
  /^(localhost|127\.0\.0\.1|\[::1\])(?::(\d{1,5}))?$/i;

/** Reading the health is harmless, so it also works from the address bar. */
type GuardedRoute = "health" | "act";

interface Authority {
  readonly hostname: string;
  readonly port: number;
}

function parseHostHeader(
  rawHost: string | null,
  defaultPort: number,
): Authority | null {
  const match = LOCALHOST_HOST_HEADER_REGEX.exec(rawHost?.trim() ?? "");
  if (match?.[1] === undefined) {
    return null;
  }
  const port = match[2] === undefined ? defaultPort : Number(match[2]);
  return port >= 1 && port <= 65535
    ? { hostname: match[1].toLowerCase(), port }
    : null;
}

/** The Origin has to name the very server that was asked, so another local port is foreign. */
function isSameOrigin(rawOrigin: string, rawHost: string | null): boolean {
  let origin: URL;
  try {
    origin = new URL(rawOrigin.trim());
  } catch {
    return false;
  }
  if (
    (origin.protocol !== "http:" && origin.protocol !== "https:") ||
    origin.username.length > 0 ||
    origin.password.length > 0
  ) {
    return false;
  }
  const defaultPort = origin.protocol === "https:" ? 443 : 80;
  const originPort = origin.port.length > 0 ? Number(origin.port) : defaultPort;
  const host = parseHostHeader(rawHost, defaultPort);
  return (
    host !== null &&
    ALLOWED_LOCALHOST_HOSTNAMES.has(host.hostname) &&
    host.hostname === origin.hostname.toLowerCase() &&
    host.port === originPort
  );
}

/**
 * Let only the game's own page on this machine through (ASI03): the proxy spends the
 * owner's money, and any website can send requests to localhost. Returns null if allowed.
 */
export function rejectForeignCaller(
  req: IncomingMessage,
  route: GuardedRoute,
): ProxyFailure | null {
  const socket = req.socket as { readonly remoteAddress?: unknown } | undefined;
  const remoteAddress = socket?.remoteAddress;
  if (
    typeof remoteAddress !== "string" ||
    !ALLOWED_REMOTE_ADDRESSES.has(remoteAddress.toLowerCase())
  ) {
    return refuse(
      403,
      "forbidden_remote_addr",
      "Rejected missing or non-loopback client address.",
    );
  }

  const rawHost = getHeader(req, "host");
  if (parseHostHeader(rawHost, 80) === null) {
    return refuse(403, "forbidden_host", "Rejected non-localhost Host header.");
  }

  const rawOrigin = getHeader(req, "origin");
  const originOk =
    rawOrigin === null ? route === "health" : isSameOrigin(rawOrigin, rawHost);
  if (!originOk) {
    return refuse(
      403,
      "forbidden_origin",
      route === "act"
        ? "Rejected missing or cross-origin Origin header."
        : "Rejected invalid or cross-origin Origin header.",
    );
  }

  const fetchSite =
    getHeader(req, "sec-fetch-site")?.trim().toLowerCase() ?? null;
  const fetchSiteOk =
    fetchSite === "same-origin" ||
    (route === "health" && (fetchSite === null || fetchSite === "none"));
  if (!fetchSiteOk) {
    return refuse(
      403,
      "forbidden_fetch_site",
      route === "act"
        ? "Rejected non-same-origin Sec-Fetch-Site header."
        : "Rejected cross-site Sec-Fetch-Site header.",
    );
  }
  return null;
}
