import { afterEach, beforeEach, vi } from "vitest";

// The Title Screen asks for its seabed, and no unit test may use the network. A test
// that needs an answer passes or stubs its own fetch.
beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<never>(() => undefined));
});

afterEach(() => {
  vi.unstubAllGlobals();
});
