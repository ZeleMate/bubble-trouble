import {
  MAX_REPLAY_JSON_BYTES,
  isReplayJsonWithinByteLimit,
} from "../../controllers/index.js";
import type {
  GameShellCallbacks,
  ReplaySpeed,
  ReplayUiState,
} from "./contract.js";
import type { ControlKit } from "./controlKit.js";
import { setFlag, setHidden, setText } from "../dom.js";
import { Drawer } from "./drawer.js";

const REPLAY_SPEEDS: readonly ReplaySpeed[] = [1, 2, 4];

/** Export, load, speed and stop for Replays. */
export class ReplayDrawer {
  readonly drawer: Drawer;
  private readonly speedButtons = new Map<ReplaySpeed, HTMLButtonElement>();
  private readonly stopButton: HTMLButtonElement;
  private readonly status: HTMLElement;

  constructor(
    kit: ControlKit,
    private readonly callbacks: GameShellCallbacks,
  ) {
    const p = kit.prefix;
    this.drawer = new Drawer(kit, {
      name: "replay",
      ariaLabel: "Replay Controls",
      modernTitle: "Replay",
      toggleLabel: "Replay",
      retroToggleClass: "mac-button--wide",
    });

    const fileInput = kit.tagged(
      "input",
      "replay-file-input",
      `${p}-replay-file-input`,
    );
    fileInput.type = "file";
    fileInput.accept = ".json,.replay.json,application/json";
    fileInput.hidden = true;
    kit.listen(fileInput, "change", () => {
      const file = fileInput.files?.[0];
      // Cleared, so that the same file can be picked again.
      fileInput.value = "";
      if (file !== undefined) {
        void this.loadFile(file);
      }
    });

    const exportButton = kit.button("Export", "btn-export-replay", () => {
      callbacks.onExportReplay?.();
    });
    exportButton.setAttribute("aria-label", "Export Replay");
    const loadButton = kit.button("Load", "btn-load-replay", () => {
      fileInput.click();
    });
    loadButton.setAttribute("aria-label", "Load Replay");
    const actions = kit.el("div", `${p}-replay-actions`);
    actions.append(exportButton, loadButton, fileInput);

    const speedGroup = kit.el("div", `${p}-replay-speeds`);
    for (const speed of REPLAY_SPEEDS) {
      const button = kit.button(
        `${String(speed)}×`,
        `replay-speed-${String(speed)}`,
        () => {
          callbacks.onChangeReplaySpeed?.(speed);
        },
        `${p}-replay-speed-btn`,
      );
      setFlag(button, "aria-pressed", speed === 1);
      this.speedButtons.set(speed, button);
      speedGroup.append(button);
    }
    const speedRow = kit.el("div", `${p}-setting-row`);
    speedRow.append(kit.settingLabel("Speed"), speedGroup);

    this.stopButton = kit.button("Stop Replay", "btn-stop-replay", () => {
      callbacks.onStopReplay?.();
    });
    this.stopButton.hidden = true;
    this.status = kit.tagged(
      "div",
      "replay-status",
      `${p}-replay-status`,
      "Live run",
    );
    this.status.setAttribute("role", "status");
    this.status.setAttribute("aria-live", "polite");

    this.drawer.panel.append(actions, speedRow, this.stopButton, this.status);
  }

  update(replay: ReplayUiState): void {
    setHidden(this.stopButton, !replay.active);
    setText(this.status, replay.statusText);
    for (const [speed, button] of this.speedButtons) {
      setFlag(button, "aria-pressed", speed === replay.speed);
    }
  }

  /** Read a picked file, unless it is too large to be a Replay. */
  private async loadFile(file: File): Promise<void> {
    const { onLoadReplayError, onLoadReplayJson } = this.callbacks;
    const tooLarge = `Replay file exceeds ${String(MAX_REPLAY_JSON_BYTES)} bytes.`;
    if (file.size > MAX_REPLAY_JSON_BYTES) {
      onLoadReplayError?.(tooLarge);
      return;
    }
    try {
      const json = await file.text();
      if (isReplayJsonWithinByteLimit(json)) {
        onLoadReplayJson?.(json);
      } else {
        onLoadReplayError?.(tooLarge);
      }
    } catch {
      onLoadReplayError?.("Failed to read replay file.");
    }
  }
}
