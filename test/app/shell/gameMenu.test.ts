import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deriveHudSnapshot } from "../../../src/app/hudState.js";
import {
  mountGameShell,
  type GameShellHandle,
} from "../../../src/app/shell.js";
import {
  createInitialRunState,
  type RunState,
} from "../../../src/sim/index.js";
import { ACT1_CLASSIC_LEVELS } from "../../../src/sim/levels/act1.js";

const RUN = createInitialRunState(ACT1_CLASSIC_LEVELS, {
  mode: "classic",
  seed: 1,
});

function show(
  shell: GameShellHandle,
  phase: RunState["phase"],
  paused = false,
  muted = false,
): void {
  shell.updateHud(
    deriveHudSnapshot({ ...RUN, phase }, 3000, { paused, muted }),
  );
}

describe.each(["retro", "modern"] as const)("the %s game menu", (kind) => {
  const callbacks = {
    onTogglePause: vi.fn(),
    onToggleMenu: vi.fn(),
    onToggleMute: vi.fn(),
    onRestartRun: vi.fn(),
    onOpenLevelBoard: vi.fn(),
    onOpenAgentDrawer: vi.fn(),
    onOpenMainMenu: vi.fn(),
  };
  let shell: GameShellHandle;

  const find = (id: string): HTMLElement => {
    const el = document.querySelector(`[data-testid="${id}"]`);
    if (!(el instanceof HTMLElement)) {
      throw new Error(`Expected "${id}"`);
    }
    return el;
  };
  const rows = (): string[] =>
    [...find("game-menu").querySelectorAll<HTMLElement>(".menu-row")]
      .filter((row) => !row.hidden)
      .map((row) => row.querySelector(".menu-row-name")?.textContent ?? "");
  const focused = (): string | null | undefined =>
    document.activeElement?.getAttribute("data-testid");
  const press = (key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
    const event = new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    const container = document.createElement("div");
    document.body.append(container);
    shell = mountGameShell(kind, container, callbacks);
    show(shell, "playing");
  });

  afterEach(() => {
    shell.dispose();
    document.body.replaceChildren();
  });

  it("holds everything but Pause, and says where the Run stands", () => {
    expect(shell.isMenuOpen()).toBe(false);
    find("btn-menu").click();
    expect(callbacks.onToggleMenu).toHaveBeenCalledOnce();

    shell.setMenuOpen(true);
    expect(rows()).toEqual([
      "Resume",
      "Restart",
      "Levels",
      "Replays",
      "Agent run",
      "Sound",
      "Look",
      "Settings",
      "Main menu",
    ]);
    const page = find("game-menu").textContent;
    expect(page).toContain("Tidepool Warmup");
    expect(page).toContain("BEST 3,000");
    expect(page.includes("V camera")).toBe(kind === "modern");
    expect(find("btn-menu").textContent).toBe("Close");
    expect(find("btn-menu").getAttribute("aria-expanded")).toBe("true");

    for (const id of [
      "btn-restart",
      "btn-levels",
      "btn-mute",
      "btn-main-menu",
    ]) {
      find(id).click();
    }
    expect(callbacks.onRestartRun).toHaveBeenCalledOnce();
    expect(callbacks.onOpenLevelBoard).toHaveBeenCalledOnce();
    expect(callbacks.onToggleMute).toHaveBeenCalledOnce();
    expect(callbacks.onOpenMainMenu).toHaveBeenCalledOnce();

    expect(find("btn-mute").textContent).toBe("SoundOn");
    show(shell, "playing", true, true);
    expect(find("btn-mute").textContent).toBe("SoundOff");
  });

  it("is walked with the arrow keys or Tab, around both ends", () => {
    shell.setMenuOpen(true);
    expect(focused()).toBe("btn-resume");
    press("ArrowDown");
    expect(focused()).toBe("btn-restart");
    press("Tab");
    expect(focused()).toBe("btn-levels");
    press("Tab", { shiftKey: true });
    press("ArrowUp");
    press("ArrowUp");
    expect(focused()).toBe("btn-main-menu");
    press("ArrowDown");
    expect(focused()).toBe("btn-resume");

    // A click beside the rows takes the focus to the page itself.
    find("game-menu").focus();
    press("ArrowUp");
    expect(focused()).toBe("btn-main-menu");
    find("game-menu").focus();
    press("ArrowDown");
    expect(focused()).toBe("btn-resume");

    find("btn-levels").dispatchEvent(new Event("pointermove"));
    expect(focused()).toBe("btn-levels");
    expect(press("a").defaultPrevented).toBe(false);
  });

  it("closes with Escape, and keeps that key from the game", () => {
    const heard = vi.fn();
    document.addEventListener("keydown", heard);
    shell.setMenuOpen(true);
    press("Escape");
    document.removeEventListener("keydown", heard);
    expect(callbacks.onToggleMenu).toHaveBeenCalledOnce();
    expect(heard).not.toHaveBeenCalled();
    shell.setMenuOpen(false);
    expect(document.activeElement).toBe(document.body);
  });

  it("gets the keyboard back from the Level Board over it", () => {
    shell.setMenuOpen(true);
    shell.setLevelBoardOpen(true);
    shell.setLevelBoardOpen(false);
    expect(focused()).toBe("btn-levels");

    shell.setMenuOpen(false);
    shell.setLevelBoardOpen(true);
    shell.setLevelBoardOpen(false);
    expect(document.activeElement).toBe(document.body);
  });

  it("stays open while the Escape that opened it is held", () => {
    shell.setMenuOpen(true);
    expect(press("Escape", { repeat: true }).defaultPrevented).toBe(true);
    expect(callbacks.onToggleMenu).not.toHaveBeenCalled();
  });

  it("keeps its arrow keys after a click with the mouse", () => {
    shell.setMenuOpen(true);
    find("btn-mute").focus();
    find("btn-mute").dispatchEvent(new MouseEvent("click", { detail: 1 }));
    expect(focused()).toBe("btn-mute");
    press("ArrowDown");
    expect(focused()).toBe("setting-renderer");
  });

  it("ignores an Enter that was held since before it opened", () => {
    shell.setMenuOpen(true);
    expect(press("Enter", { repeat: true }).defaultPrevented).toBe(true);
    expect(press("Enter").defaultPrevented).toBe(false);
  });

  it("makes way for a drawer, which takes the focus only from the keyboard", () => {
    shell.setMenuOpen(true);
    // `detail` is 0 for Enter and Space.
    find("btn-settings").dispatchEvent(new MouseEvent("click", { detail: 0 }));
    expect(shell.isMenuOpen()).toBe(false);
    expect(shell.isSettingsOpen()).toBe(true);
    expect(focused()).toBe("settings-drawer");

    shell.setMenuOpen(true);
    find("btn-agent").dispatchEvent(new MouseEvent("click", { detail: 1 }));
    expect(shell.isAgentDrawerOpen()).toBe(true);
    expect(callbacks.onOpenAgentDrawer).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(document.body);
  });

  it("has nothing to resume after the end of a Run", () => {
    show(shell, "game_over");
    expect(rows()[0]).toBe("Restart");
    show(shell, "playing");
    expect(rows()[0]).toBe("Resume");
  });

  it("offers only the sound and the look on the title screen", () => {
    shell.setTitleScreenVisible(true);
    expect(rows()).toEqual(["Sound", "Look"]);
    expect(find("btn-pause").hidden).toBe(true);
    shell.setTitleScreenVisible(false);
    expect(rows()).toHaveLength(9);
    expect(find("btn-pause").hidden).toBe(false);
  });

  it("names the two buttons while there is time to read", () => {
    const isNamed = (): boolean =>
      document.querySelector(".hud-buttons--named") !== null;
    show(shell, "ready");
    expect(isNamed()).toBe(true);
    show(shell, "playing");
    expect(isNamed()).toBe(false);
    expect(find("btn-pause").textContent).toBe("Pause");
    show(shell, "playing", true);
    expect(isNamed()).toBe(true);
    expect(find("btn-pause").textContent).toBe("Resume");
  });
});
