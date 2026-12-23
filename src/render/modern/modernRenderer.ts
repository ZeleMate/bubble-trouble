import { PerspectiveCamera, Scene } from "three";
import type { LevelTheme } from "../../sim/index.js";
import { observeResize } from "../observeResize.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  resolveRendererOptions,
  type RenderFrame,
  type Renderer,
  type RendererOptions,
  type ResolvedRendererOptions,
} from "../renderer.js";
import {
  CAMERA_FAR,
  CAMERA_FOV_DEG,
  CAMERA_NEAR,
  FALLBACK_VIEWPORT_HEIGHT,
  FALLBACK_VIEWPORT_WIDTH,
  advanceCameraState,
  computeCameraPose,
  createInitialCameraState,
  viewDistance,
  type CameraPose,
  type ModernCameraState,
  type Vec3Tuple,
} from "./cameraPlanner.js";
import { NO_DIVE, advanceDive } from "./divePlanner.js";
import { planSanctuaryBraziers } from "./environmentPlanner.js";
import {
  DEFAULT_MODEL_MANIFEST_URL,
  GlbModelRegistry,
  type ModelRegistry,
} from "./modelRegistry.js";
import {
  getModernThemePalette,
  resolveQualityPreset,
  type ModernThemePalette,
  type QualityPresetConfig,
} from "./palette3d.js";
import { disposeObject3DResources } from "./models/objectResources.js";
import {
  createProceduralPbrTextureSet,
  type ProceduralPbrTextureSet,
} from "./proceduralTextures.js";
import { ModernStage } from "./stage/modernStage.js";
import type { StageLook } from "./stage/stage.js";
import {
  createSharedTslMaterials,
  type SharedTslMaterials,
} from "./tslMaterials.js";
import {
  INITIAL_MODERN_VFX_STATE,
  advanceModernVfxState,
  planModernScene,
  type ModernVfxState,
} from "./vfxPlanner3d.js";
import {
  createWaterAtmosphere,
  type WaterAtmosphere,
} from "./waterAtmosphere.js";
import { planWaterBends } from "./waterBend.js";
import type { ModernRenderBackend } from "./webgpuPipeline.js";

/** After a longer break than this, time goes on as if it had been this long. */
const MAX_FRAME_SEC = 0.05;

/** Optional dependency injection hooks for ModernRenderer testing and custom hosts. */
export interface ModernRendererConfig {
  readonly modelRegistry?: ModelRegistry;
  readonly manifestUrl?: string;
  /** Load the optional .glb override manifest before the first frame (default true). */
  readonly loadManifestOnMount?: boolean;
  readonly options?: Partial<RendererOptions>;
  readonly nowMs?: () => number;
  readonly createBackend?: (
    container: HTMLElement,
    scene: Scene,
    camera: PerspectiveCamera,
    options: ResolvedRendererOptions,
  ) => Promise<ModernRenderBackend>;
  readonly createMaterials?: (
    palette: ModernThemePalette,
    preset: QualityPresetConfig,
    textures?: ProceduralPbrTextureSet,
  ) => SharedTslMaterials;
  readonly observeResize?: (
    container: HTMLElement,
    onResize: () => void,
  ) => () => void;
}

/** What exists from one mount to the next. */
interface Mounted {
  readonly container: HTMLElement;
  readonly camera: PerspectiveCamera;
  readonly water: WaterAtmosphere;
  readonly backend: ModernRenderBackend;
  readonly stage: ModernStage;
}

async function defaultCreateBackend(
  container: HTMLElement,
  scene: Scene,
  camera: PerspectiveCamera,
  options: ResolvedRendererOptions,
): Promise<ModernRenderBackend> {
  const { createWebGpuRenderBackend } = await import("./webgpuPipeline.js");
  return createWebGpuRenderBackend(container, scene, camera, options);
}

function viewportOf(container: HTMLElement): {
  readonly width: number;
  readonly height: number;
  readonly aspect: number;
} {
  const width = Math.max(1, container.clientWidth || FALLBACK_VIEWPORT_WIDTH);
  const height = Math.max(
    1,
    container.clientHeight || FALLBACK_VIEWPORT_HEIGHT,
  );
  return { width, height, aspect: width / height };
}

function devicePixelRatioUpTo(max: number): number {
  const ratio =
    typeof window !== "undefined" && typeof window.devicePixelRatio === "number"
      ? window.devicePixelRatio
      : 1;
  return Math.max(1, Math.min(max, ratio));
}

function clockMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/** Lazy-loaded Three.js WebGPU 3D diorama Renderer with WebGL2 fallback and full GPU disposal. */
export class ModernRenderer implements Renderer {
  private readonly modelRegistry: ModelRegistry;
  private readonly ownsRegistry: boolean;
  private readonly manifestUrl: string;
  private readonly loadManifestOnMount: boolean;
  private readonly nowMs: () => number;
  private readonly createBackend: NonNullable<
    ModernRendererConfig["createBackend"]
  >;
  private readonly createMaterials: NonNullable<
    ModernRendererConfig["createMaterials"]
  >;
  private readonly observeResize: NonNullable<
    ModernRendererConfig["observeResize"]
  >;

  private options: ResolvedRendererOptions;
  private mounted: Mounted | null = null;
  private stopObservingResize: (() => void) | null = null;
  private mountVersion = 0;
  private disposed = false;

  private theme: LevelTheme = "act1_shallows";
  private cameraState: ModernCameraState;
  private vfxState: ModernVfxState = INITIAL_MODERN_VFX_STATE;
  private dive = NO_DIVE;
  private pipHead: Vec3Tuple | null = null;
  private lastRenderMs: number | null = null;
  private lastFrame: RenderFrame | null = null;

  constructor(config: ModernRendererConfig = {}) {
    this.ownsRegistry = config.modelRegistry === undefined;
    this.modelRegistry =
      config.modelRegistry ??
      new GlbModelRegistry({
        onWarning: (message) => {
          console.warn(message);
        },
      });
    this.manifestUrl = config.manifestUrl ?? DEFAULT_MODEL_MANIFEST_URL;
    this.loadManifestOnMount = config.loadManifestOnMount ?? true;
    this.nowMs = config.nowMs ?? clockMs;
    this.createBackend = config.createBackend ?? defaultCreateBackend;
    this.createMaterials = config.createMaterials ?? createSharedTslMaterials;
    this.observeResize = config.observeResize ?? observeResize;
    this.options = resolveRendererOptions(
      config.options ?? DEFAULT_RENDERER_OPTIONS,
    );
    this.cameraState = this.createCameraState();
  }

  async mount(container: HTMLElement): Promise<void> {
    this.unmount();
    this.disposed = false;
    this.mountVersion += 1;
    this.lastRenderMs = null;
    const token = this.mountVersion;
    const isStale = (): boolean => this.disposed || token !== this.mountVersion;

    if (this.loadManifestOnMount) {
      await this.modelRegistry.load(this.manifestUrl);
      if (isStale()) return;
    }

    const scene = new Scene();
    const water = createWaterAtmosphere(getModernThemePalette(this.theme));
    scene.backgroundNode = water.backgroundNode;
    scene.fogNode = water.fogNode;
    const { aspect } = viewportOf(container);
    const camera = new PerspectiveCamera(
      CAMERA_FOV_DEG,
      aspect,
      CAMERA_NEAR,
      CAMERA_FAR,
    );

    let backend: ModernRenderBackend | null = null;
    let stage: ModernStage | null = null;
    try {
      backend = await this.createBackend(
        container,
        scene,
        camera,
        this.options,
      );
      if (!isStale()) stage = this.buildStage(scene, camera, backend);
    } finally {
      if (stage === null || isStale()) {
        stage?.dispose();
        backend?.dispose();
        disposeObject3DResources(scene);
        scene.clear();
      }
    }
    if (stage === null || isStale()) return;

    const mounted = { container, camera, water, backend, stage };
    this.mounted = mounted;
    this.aimCamera(mounted, aspect);
    container.replaceChildren(backend.canvas);
    backend.applyOptions(this.options);
    if (backend.warmUp !== undefined) {
      stage.rehearse(() => backend.warmUp?.());
    }
    this.stopObservingResize = this.observeResize(container, () => {
      this.resize(mounted);
    });
  }

  setOptions(options: RendererOptions): void {
    this.options = resolveRendererOptions(options);
    if (this.disposed) return;
    const { reducedMotion, cameraMode } = this.options;
    if (reducedMotion) {
      this.cameraState = {
        ...this.cameraState,
        mode: cameraMode,
        blendProgress: cameraMode === "overhead" ? 1 : 0,
        trauma: 0,
      };
    }
    if (this.mounted === null) return;
    this.mounted.backend.applyOptions(this.options);
    if (this.lastFrame !== null) {
      this.drawFrame(this.mounted, this.lastFrame, 0);
    }
  }

  render(frame: RenderFrame): void {
    if (this.mounted === null) return;
    const now = this.nowMs();
    const sec =
      this.lastRenderMs === null
        ? 1 / 60
        : Math.max(
            0,
            Math.min(MAX_FRAME_SEC, (now - this.lastRenderMs) / 1000),
          );
    this.lastRenderMs = now;
    // Drawn again when the options change. What happened in it must not happen twice.
    this.lastFrame = { ...frame, events: [], callouts: [] };
    this.drawFrame(this.mounted, frame, sec);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mountVersion += 1;
    this.unmount();
    if (this.ownsRegistry) this.modelRegistry.dispose();
    this.lastFrame = null;
    this.vfxState = INITIAL_MODERN_VFX_STATE;
    this.cameraState = this.createCameraState();
  }

  private createCameraState(): ModernCameraState {
    const { cameraMode, reducedMotion } = this.options;
    return createInitialCameraState(cameraMode, reducedMotion);
  }

  private lookOf(theme: LevelTheme, backend: ModernRenderBackend): StageLook {
    const preset = resolveQualityPreset(
      this.options.quality,
      backend.isWebGLFallback,
    );
    return {
      palette: getModernThemePalette(theme),
      preset,
      isHigh: preset.quality === "high",
    };
  }

  private buildStage(
    scene: Scene,
    camera: PerspectiveCamera,
    backend: ModernRenderBackend,
  ): ModernStage {
    const look = this.lookOf(this.theme, backend);
    const textures = createProceduralPbrTextureSet(backend.maxAnisotropy);
    let materials: SharedTslMaterials | null = null;
    try {
      materials = this.createMaterials(look.palette, look.preset, textures);
      backend.setEnvironmentTheme(look.palette);
      const models = this.modelRegistry;
      return new ModernStage(
        { scene, camera, materials, textures, models },
        look,
      );
    } catch (error) {
      materials?.dispose();
      textures.dispose();
      throw error;
    }
  }

  private unmount(): void {
    this.stopObservingResize?.();
    this.stopObservingResize = null;
    this.mounted?.stage.dispose();
    this.mounted?.backend.dispose();
    this.mounted = null;
    this.pipHead = null;
  }

  private resize(mounted: Mounted): void {
    if (this.mounted !== mounted) return;
    const { container, backend } = mounted;
    const { width, height, aspect } = viewportOf(container);
    const { preset } = this.lookOf(this.theme, backend);
    backend.setSize(width, height, devicePixelRatioUpTo(preset.maxDpr));
    this.aimCamera(mounted, aspect);
    if (this.lastFrame !== null) backend.render();
  }

  /** `realSec` is the time since the last picture. Shots run slower than that. */
  private drawFrame(
    mounted: Mounted,
    frame: RenderFrame,
    realSec: number,
  ): void {
    const { container, backend, stage, water } = mounted;
    const { options } = this;
    const dtSec = realSec * (frame.actionShot?.timeScale ?? 1);
    const { levelId, tick } = frame.currState;
    const jumped =
      levelId !== this.vfxState.levelId || tick < this.vfxState.lastTick;

    this.cameraState = advanceCameraState(
      this.cameraState,
      frame,
      dtSec,
      options,
    );
    this.dive = advanceDive(this.dive, frame, realSec, options.reducedMotion);
    backend.setDive?.(this.dive.curtain);
    this.vfxState = advanceModernVfxState(
      this.vfxState,
      frame,
      dtSec,
      options.reducedMotion,
    );

    const plan = planModernScene(
      frame,
      this.vfxState,
      options,
      backend.isWebGLFallback,
    );
    const look = this.lookOf(plan.theme, backend);
    if (this.theme !== plan.theme) {
      this.theme = plan.theme;
      water.setPalette(look.palette);
      backend.setEnvironmentTheme(look.palette);
    }
    stage.sync({
      ...look,
      plan,
      shrineLamps: planSanctuaryBraziers(
        look.palette,
        plan.lamps,
        plan.brazierCelebrationSec,
        plan.celebrationActive,
        plan.elapsedSec,
        plan.suppressMotion,
      ),
      events: frame.events,
      dtSec,
      jumped,
      inShot: frame.actionShot !== undefined,
    });

    const { x, y, z } = plan.pip;
    this.pipHead = { x, y: y + 0.45, z };
    const { aspect } = viewportOf(container);
    const pose = this.aimCamera(mounted, aspect);
    backend.setWaterBends?.(planWaterBends(plan.reefPulses, pose, aspect));
    const focus = this.cameraState.shot?.focus;
    backend.render(focus === undefined ? undefined : viewDistance(focus, pose));
  }

  private aimCamera(
    { camera, stage }: Pick<Mounted, "camera" | "stage">,
    aspect: number,
  ): CameraPose {
    const pose = computeCameraPose(
      this.cameraState,
      aspect,
      this.options.reducedMotion,
    );
    const { position, lookAt } = pose;
    camera.fov = pose.fovDeg;
    camera.near = pose.near;
    camera.far = pose.far;
    camera.aspect = aspect;
    camera.position.set(position.x, position.y, position.z);
    camera.lookAt(lookAt.x, lookAt.y, lookAt.z);
    if (pose.shakeRollRad !== 0) camera.rotateZ(pose.shakeRollRad);
    camera.updateProjectionMatrix();
    // Nothing fades in a shot: Pip is not what it is about.
    const inShot = this.cameraState.shot !== null;
    stage.aim(pose, inShot ? position : (this.pipHead ?? lookAt));
    return pose;
  }
}
