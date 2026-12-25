import {
  DEFAULT_AUDIO_SETTINGS,
  resolveAudioSettings,
  type AudioSettings,
} from "../../audio/index.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  nextCameraMode,
  type CameraMode,
  type RendererKind,
  type RendererOptions,
} from "../../render/index.js";
import type { ShellUiSettings } from "../shell.js";

const QUARTER_TURN_RAD = Math.PI * 0.5;

export interface PlayerSettingsContext {
  readonly initialRenderer: RendererKind;
  /** The kind on screen. While another one mounts, that is still the old one. */
  readonly rendererKind: () => RendererKind;
  /** What the system asks for. It counts while the setting is `auto`. */
  readonly prefersReducedMotion: () => boolean;
}

/**
 * What the player has chosen for the picture and the sound, and what follows from it for the
 * Renderer, the AudioSink and the camera. It changes nothing by itself: the host passes the
 * results on.
 */
export class PlayerSettings {
  private uiSettings: ShellUiSettings;
  private audioSettings: AudioSettings;
  private orbitSteps = 0;

  constructor(private readonly context: PlayerSettingsContext) {
    this.uiSettings = {
      scaling: "fit",
      scanlines: false,
      reducedMotion: "auto",
      masterVolume: DEFAULT_AUDIO_SETTINGS.masterVolume,
      musicVolume: DEFAULT_AUDIO_SETTINGS.musicVolume,
      sfxVolume: DEFAULT_AUDIO_SETTINGS.sfxVolume,
      renderer: context.initialRenderer,
      cameraMode: DEFAULT_RENDERER_OPTIONS.cameraMode,
      quality: DEFAULT_RENDERER_OPTIONS.quality,
      showRadar: true,
      ghost: "best",
    };
    this.audioSettings = resolveAudioSettings({
      ...DEFAULT_AUDIO_SETTINGS,
      profile: context.initialRenderer,
    });
  }

  /** What the settings drawer shows. */
  get ui(): ShellUiSettings {
    return this.uiSettings;
  }

  get audio(): AudioSettings {
    return this.audioSettings;
  }

  get reducedMotion(): boolean {
    return this.uiSettings.reducedMotion === "auto"
      ? this.context.prefersReducedMotion()
      : this.uiSettings.reducedMotion === "on";
  }

  get isThirdPerson(): boolean {
    return (
      this.context.rendererKind() === "modern" &&
      this.cameraMode === "third_person"
    );
  }

  /** Quarter turns. Only the 3rd-person camera orbits. The others always look north. */
  get yawSteps(): number {
    return this.isThirdPerson ? this.orbitSteps : 0;
  }

  get yawRad(): number {
    return this.yawSteps * QUARTER_TURN_RAD;
  }

  get rendererOptions(): RendererOptions {
    return {
      ...DEFAULT_RENDERER_OPTIONS,
      reducedMotion: this.reducedMotion,
      cameraMode: this.cameraMode,
      cameraYawSteps: this.yawSteps,
      quality: this.uiSettings.quality ?? DEFAULT_RENDERER_OPTIONS.quality,
      scanlines: this.uiSettings.scanlines,
      retroScaling: this.uiSettings.scaling,
    };
  }

  /** The camera that comes after the current one. */
  get nextCamera(): CameraMode {
    return nextCameraMode(this.cameraMode);
  }

  change(patch: Partial<ShellUiSettings>): void {
    this.uiSettings = { ...this.uiSettings, ...patch };
    if (patch.cameraMode !== undefined && patch.cameraMode !== "third_person") {
      this.lookNorth();
    }
    const { masterVolume, musicVolume, sfxVolume } = this.uiSettings;
    this.changeAudio({ masterVolume, musicVolume, sfxVolume });
  }

  toggleMute(): void {
    this.changeAudio({ muted: !this.audioSettings.muted });
  }

  /**
   * Follow the Renderer on screen: each kind has a sound of its own. True if that changed
   * the sound.
   */
  useRenderer(kind: RendererKind): boolean {
    this.uiSettings = { ...this.uiSettings, renderer: kind };
    if (this.audioSettings.profile === kind) {
      return false;
    }
    this.changeAudio({ profile: kind });
    return true;
  }

  orbit(steps: number): void {
    this.orbitSteps = (this.orbitSteps + steps + 4) % 4;
  }

  lookNorth(): void {
    this.orbitSteps = 0;
  }

  private get cameraMode(): CameraMode {
    return this.uiSettings.cameraMode ?? DEFAULT_RENDERER_OPTIONS.cameraMode;
  }

  private changeAudio(patch: Partial<AudioSettings>): void {
    this.audioSettings = resolveAudioSettings({
      ...this.audioSettings,
      ...patch,
    });
  }
}
