import { describe, expect, it, vi } from "vitest";

import { RendererSlot } from "../../../src/app/host/rendererSlot.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  type Renderer,
  type RendererKind,
} from "../../../src/render/index.js";
import { createInitialRunState } from "../../../src/sim/index.js";
import { CLASSIC_01 } from "../../../src/sim/levels/act1.js";

const STATE = createInitialRunState([CLASSIC_01], { mode: "classic", seed: 1 });
const FRAME = { prevState: STATE, currState: STATE, alpha: 0, events: [] };

/** A Renderer whose mount() ends when the test says so. */
function fakeRenderer() {
  const mounted = Promise.withResolvers<undefined>();
  const renderer = {
    mount: vi.fn<Renderer["mount"]>(() => mounted.promise),
    render: vi.fn<Renderer["render"]>(),
    setOptions: vi.fn<Renderer["setOptions"]>(),
    dispose: vi.fn<Renderer["dispose"]>(),
  };
  return { ...renderer, mounted };
}

type FakeRenderer = ReturnType<typeof fakeRenderer>;

function setup(create: (kind: RendererKind) => Promise<Renderer>) {
  const settled: RendererKind[] = [];
  const shells: RendererKind[] = [];
  const slot = new RendererSlot("retro", null, {
    createRenderer: create,
    showShell: (kind) => shells.push(kind),
    arenaMount: () => document.createElement("div"),
    onKindSettled: (kind) => settled.push(kind),
    firstFrame: () => ({ options: DEFAULT_RENDERER_OPTIONS, frame: FRAME }),
  });
  return { slot, settled, shells };
}

function readyRenderer(): FakeRenderer {
  const renderer = fakeRenderer();
  renderer.mounted.resolve(undefined);
  return renderer;
}

describe("RendererSlot", () => {
  it("shows a first Frame as soon as a Renderer is mounted", async () => {
    const retro = readyRenderer();
    const { slot, settled } = setup(() => Promise.resolve(retro));
    await slot.start();

    expect(retro.setOptions).toHaveBeenCalledWith(DEFAULT_RENDERER_OPTIONS);
    expect(retro.render).toHaveBeenCalledWith(FRAME);
    expect(settled).toEqual(["retro"]);
  });

  it("lets the last choice win and disposes the one it overtook", async () => {
    const slow = fakeRenderer();
    const first = readyRenderer();
    const last = readyRenderer();
    const queue = [first, slow, last];
    const { slot, settled } = setup(() =>
      Promise.resolve(queue.shift() ?? readyRenderer()),
    );
    await slot.start();

    const toModern = slot.select("modern");
    await vi.waitFor(() => {
      expect(slow.mount).toHaveBeenCalled();
    });
    const backToRetro = slot.select("retro");
    slow.mounted.resolve(undefined);
    await Promise.all([toModern, backToRetro]);

    expect(slow.dispose).toHaveBeenCalled();
    expect(slow.render).not.toHaveBeenCalled();
    expect(last.render).toHaveBeenCalledTimes(1);
    expect(slot.kind).toBe("retro");
    expect(settled).toEqual(["retro", "retro"]);
  });

  it("falls back to Retro when a Renderer fails to mount", async () => {
    const broken = fakeRenderer();
    broken.mounted.reject(new Error("no GPU"));
    const fallback = readyRenderer();
    const { slot, shells } = setup((kind) =>
      Promise.resolve(kind === "modern" ? broken : fallback),
    );
    await slot.select("modern");
    await slot.start();

    expect(broken.dispose).toHaveBeenCalled();
    expect(fallback.render).toHaveBeenCalledWith(FRAME);
    expect(slot.kind).toBe("retro");
    expect(shells.at(-1)).toBe("retro");
  });

  it("keeps the current Renderer when the new one cannot be created", async () => {
    const retro = readyRenderer();
    const { slot, settled } = setup((kind) =>
      kind === "modern"
        ? Promise.reject(new Error("chunk failed to load"))
        : Promise.resolve(retro),
    );
    await slot.start();
    await slot.select("modern");

    expect(retro.dispose).not.toHaveBeenCalled();
    expect(slot.kind).toBe("retro");
    expect(settled).toEqual(["retro", "retro"]);
  });

  it("disposes a Renderer that finishes loading after the slot is gone", async () => {
    const late = readyRenderer();
    const created = Promise.withResolvers<Renderer>();
    const { slot } = setup(() => created.promise);
    const starting = slot.start();
    slot.dispose();
    created.resolve(late);
    await starting;

    expect(late.mount).not.toHaveBeenCalled();
    expect(late.dispose).toHaveBeenCalledTimes(1);
  });
});
