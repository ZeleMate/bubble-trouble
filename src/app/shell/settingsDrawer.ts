import {
  DEFAULT_RENDERER_OPTIONS,
  type CameraMode,
} from "../../render/index.js";
import type { GameShellCallbacks, ShellUiSettings } from "./contract.js";
import type { ControlKit } from "./controlKit.js";
import { Drawer } from "./drawer.js";

const CAMERA_BUTTON_LABELS: Readonly<Record<CameraMode, string>> = {
  diorama: "Raised",
  overhead: "Overhead",
  third_person: "3rd-Person",
};

function toCameraMode(value: string): CameraMode {
  return value === "overhead" || value === "diorama" ? value : "third_person";
}

type VolumeKey = "masterVolume" | "musicVolume" | "sfxVolume";

/** The picture and sound settings, and their two shortcuts in the toolbar. */
export class SettingsDrawer {
  readonly drawer: Drawer;
  readonly rendererSelect: HTMLSelectElement;
  readonly cameraButton: HTMLButtonElement;
  private readonly camera: HTMLSelectElement;
  private readonly quality: HTMLSelectElement;
  private readonly scaling: HTMLSelectElement;
  private readonly scanlines: HTMLInputElement;
  private readonly radar: HTMLInputElement;
  private readonly ghost: HTMLSelectElement;
  private readonly motion: HTMLSelectElement;
  private readonly volumes = new Map<VolumeKey, HTMLInputElement>();

  constructor(
    private readonly kit: ControlKit,
    private readonly callbacks: GameShellCallbacks,
  ) {
    const p = kit.prefix;
    this.drawer = new Drawer(kit, {
      name: "settings",
      ariaLabel: kit.pick("Classic Mac Settings", "Modern Settings"),
      modernTitle: "Settings",
      toggleLabel: "Settings",
    });
    this.rendererSelect = kit.select(
      "setting-renderer",
      kit.pick("mac-select mac-mode-select", "modern-select"),
      [
        { value: "retro", label: "Retro" },
        { value: "modern", label: "Modern" },
      ],
      (value) => {
        callbacks.onSelectRenderer?.(value === "modern" ? "modern" : "retro");
      },
      "Renderer",
    );
    this.cameraButton = kit.button(
      "View",
      "btn-camera",
      () => {
        callbacks.onCycleCamera?.();
      },
      "modern-util-btn",
    );

    this.camera = kit.select(
      "setting-camera",
      `${p}-select`,
      [
        { value: "diorama", label: "Raised 40°" },
        { value: "overhead", label: "Overhead 85°" },
        { value: "third_person", label: "3rd-Person" },
      ],
      (value) => {
        this.change({ cameraMode: toCameraMode(value) });
      },
      "Camera Mode",
    );
    this.quality = kit.select(
      "setting-quality",
      `${p}-select`,
      [
        { value: "high", label: "High" },
        { value: "balanced", label: "Balanced" },
      ],
      (value) => {
        this.change({ quality: value === "balanced" ? "balanced" : "high" });
      },
      "Render Quality",
    );
    this.scaling = kit.select(
      "setting-scaling",
      `${p}-select`,
      [
        { value: "integer", label: "Integer" },
        { value: "fit", label: "Fit" },
      ],
      (value) => {
        this.change({ scaling: value === "fit" ? "fit" : "integer" });
      },
    );
    const scanlines = kit.checkboxRow(
      "Scanlines",
      "setting-scanlines",
      (checked) => {
        this.change({ scanlines: checked });
      },
    );
    this.scanlines = scanlines.input;
    const radar = kit.checkboxRow("Reef Radar", "setting-radar", (checked) => {
      this.change({ showRadar: checked });
    });
    this.radar = radar.input;
    this.radar.checked = true;
    if (p === "mac") {
      radar.row.hidden = true;
    }
    this.ghost = kit.select(
      "setting-ghost",
      `${p}-select`,
      [
        { value: "best", label: "My best" },
        { value: "agent", label: "Agent" },
        { value: "off", label: "Off" },
      ],
      (value) => {
        this.change({
          ghost: value === "agent" || value === "off" ? value : "best",
        });
      },
    );
    this.motion = kit.select(
      "setting-motion",
      `${p}-select`,
      [
        { value: "auto", label: "Auto" },
        { value: "off", label: "Full" },
        { value: "on", label: "Reduced" },
      ],
      (value) => {
        this.change({
          reducedMotion: value === "on" || value === "off" ? value : "auto",
        });
      },
    );

    this.drawer.panel.append(
      kit.settingRow("Camera", this.camera),
      kit.settingRow("Quality", this.quality),
      kit.settingRow("Zoom", this.scaling),
      scanlines.row,
      radar.row,
      kit.settingRow("Ghost", this.ghost),
      kit.settingRow("Motion", this.motion),
      this.volumeRow("Master", "setting-master-vol", "masterVolume"),
      this.volumeRow("Music", "setting-music-vol", "musicVolume"),
      this.volumeRow("SFX", "setting-sfx-vol", "sfxVolume"),
    );
  }

  update(settings: ShellUiSettings): void {
    const cameraMode =
      settings.cameraMode ?? DEFAULT_RENDERER_OPTIONS.cameraMode;
    this.rendererSelect.value = settings.renderer ?? "retro";
    this.camera.value = cameraMode;
    this.cameraButton.textContent = CAMERA_BUTTON_LABELS[cameraMode];
    this.quality.value = settings.quality ?? "high";
    this.scaling.value = settings.scaling;
    this.scanlines.checked = settings.scanlines;
    this.radar.checked = settings.showRadar ?? true;
    this.ghost.value = settings.ghost ?? "best";
    this.motion.value = settings.reducedMotion;
    for (const [key, input] of this.volumes) {
      input.value = String(Math.round(settings[key] * 100));
    }
  }

  private change(patch: Partial<ShellUiSettings>): void {
    this.callbacks.onChangeSettings?.(patch);
  }

  private volumeRow(
    label: string,
    testId: string,
    key: VolumeKey,
  ): HTMLElement {
    const input = this.kit.tagged("input", testId, `${this.kit.prefix}-range`);
    input.type = "range";
    input.min = "0";
    input.max = "100";
    input.step = "5";
    const row = this.kit.settingRow(label, input);
    this.kit.onRange(row, input, (value) => {
      this.change({ [key]: value / 100 });
    });
    this.volumes.set(key, input);
    return row;
  }
}
