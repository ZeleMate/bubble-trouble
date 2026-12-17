import {
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  FogExp2,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Quaternion,
  Scene,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Texture,
} from "three";
import type { LevelTheme, PearlLetter } from "../../sim/index.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  resolveRendererOptions,
  type RenderFrame,
  type Renderer,
  type RendererOptions,
  type ResolvedRendererOptions,
} from "../renderer.js";
import {
  ARENA_WORLD_DEPTH,
  ARENA_WORLD_WIDTH,
  FALLBACK_VIEWPORT_HEIGHT,
  FALLBACK_VIEWPORT_WIDTH,
  CAMERA_FAR,
  CAMERA_FOV_DEG,
  CAMERA_NEAR,
  advanceCameraState,
  computeCameraPose,
  computeHeroFocusDistance,
  createInitialCameraState,
  type ModernCameraState,
  type Vec3Tuple,
} from "./cameraPlanner.js";
import {
  createAbyssalSeabedBowlGeometry,
  createAnemoneRosetteGeometry,
  createBrokenArchGeometry,
  createFlutedColumnGeometry,
  createKelpRibbonGeometry,
  createMantaSilhouetteGeometry,
  createPearlClamGeometry,
  createReefFishGeometry,
  createSanctuaryBrazierGeometries,
  createStaghornCoralGeometry,
  createStrataLedgeGeometry,
  createTableCoralGeometry,
  createTemplePlinthGeometry,
} from "./environmentGeometry.js";
import {
  computeFlagstoneVariation,
  planBrazierCelebrationBubbles,
  planCathedralEnvironment,
  planDistantWildlife,
  planPlanktonMotes,
  planSanctuaryBraziers,
  SANCTUARY_BRAZIER_COORDS,
  type PlannedBrazier3d,
} from "./environmentPlanner.js";
import type { ModelId } from "./modelManifest.js";
import {
  DEFAULT_MODEL_MANIFEST_URL,
  GlbModelRegistry,
  type ModelInstance,
  type ModelRegistry,
} from "./modelRegistry.js";
import {
  MODERN_ENTITY_COLORS,
  getModernThemePalette,
  resolveQualityPreset,
  type ModernThemePalette,
} from "./palette3d.js";
import {
  bakeModelGeometry,
  createPearlDecalTexture,
  disposeObject3DResources,
} from "./proceduralModels.js";
import {
  createProceduralPbrTextureSet,
  type ProceduralPbrTextureSet,
} from "./proceduralTextures.js";
import {
  createSharedTslMaterials,
  type SharedTslMaterials,
} from "./tslMaterials.js";
import {
  INITIAL_MODERN_VFX_STATE,
  advanceModernVfxState,
  planModernScene,
  type ModernScenePlan,
  type ModernVfxState,
  type PlannedBubble3d,
  type PlannedEnemy3d,
  type PlannedPip3d,
  type PlannedPushAimLane3d,
} from "./vfxPlanner3d.js";
import type { ModernRenderBackend } from "./webgpuPipeline.js";

const MAX_FLOOR_INSTANCES = 195;
const MAX_WALL_INSTANCES = 260;
const MAX_BUBBLE_INSTANCES = 195;
const MAX_TELEGRAPH_INSTANCES = 195;
const MAX_EXPLOSION_INSTANCES = 64;
const MAX_PARTICLE_INSTANCES = 448;
const MAX_SPAWNER_INSTANCES = 16;
const MAX_DYNAMIC_LIGHT_POOL = 8;
const MAX_CAPTURE_FLASH_POOL = 12;
const MAX_SCORE_POPUP_POOL = 12;
const MAX_COLONNADE_COLUMNS = 32;
const MAX_COLONNADE_ARCHES = 16;
const MAX_STRATA_LEDGES = 28;
const MAX_CORAL_INSTANCES = 36;
const MAX_KELP_INSTANCES = 48;
const MAX_PLANKTON_MOTES = 64;
const MAX_MANTA_INSTANCES = 4;
const MAX_REEF_FISH_INSTANCES = 32;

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
    preset: ReturnType<typeof resolveQualityPreset>,
    textures?: ProceduralPbrTextureSet,
  ) => SharedTslMaterials;
  readonly observeResize?: (
    container: HTMLElement,
    onResize: () => void,
  ) => () => void;
}

function defaultObserveResize(
  container: HTMLElement,
  onResize: () => void,
): () => void {
  if (typeof ResizeObserver === "undefined") {
    return () => undefined;
  }
  const observer = new ResizeObserver(() => {
    onResize();
  });
  observer.observe(container);
  return () => {
    observer.disconnect();
  };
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

interface PooledBubbleRefs {
  readonly shell: Mesh | null;
  readonly bronzeMaterials: readonly MeshStandardMaterial[];
  readonly bouncePips: readonly (Object3D | undefined)[];
  readonly jewelCore: Mesh | null;
  readonly jewelFiligree: Object3D | undefined;
  readonly jewelAura: Mesh | null;
  readonly mineVents: Mesh | null;
  readonly mineSpark: Object3D | undefined;
  readonly mineSuperRing: Object3D | undefined;
  appliedBronze: boolean | null;
}

interface PooledEntityEntry {
  readonly instance: ModelInstance;
  readonly modelId: ModelId;
  readonly extraRing: Mesh | null;
  readonly extraGeo: BufferGeometry | null;
  readonly extraMat: Material | null;
  readonly bubbleRefs: PooledBubbleRefs | null;
}

interface BrazierRig {
  readonly pedestalMesh: Mesh;
  readonly bronzeRingMesh: Mesh;
  readonly flameMesh: Mesh;
  light: PointLight | null;
}

/** The key light. `syncThemeAndLighting` sets its colour, intensity and shadow switch. */
function createSunLight(shadowMapSize: number): DirectionalLight {
  const sun = new DirectionalLight();
  sun.position.set(7.5, 19, 10.5);
  sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 48;
  sun.shadow.camera.left = -10;
  sun.shadow.camera.right = 10;
  sun.shadow.camera.top = 10;
  sun.shadow.camera.bottom = -10;
  sun.shadow.bias = -0.0005;
  return sun;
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
  private readonly observeResize: (
    container: HTMLElement,
    onResize: () => void,
  ) => () => void;

  private options: ResolvedRendererOptions;
  private container: HTMLElement | null = null;
  private backend: ModernRenderBackend | null = null;
  private materials: SharedTslMaterials | null = null;
  private proceduralTextures: ProceduralPbrTextureSet | null = null;
  private cleanupResize: (() => void) | null = null;

  private scene: Scene | null = null;
  private camera: PerspectiveCamera | null = null;
  private sunLight: DirectionalLight | null = null;
  private hemiLight: HemisphereLight | null = null;
  private rimLight: DirectionalLight | null = null;
  private dynamicLights: PointLight[] = [];

  private floorInstanced: InstancedMesh | null = null;
  private outerWallInstanced: InstancedMesh | null = null;
  private innerWallInstanced: InstancedMesh | null = null;
  private currentInstanced: InstancedMesh | null = null;
  private spawnerInstanced: InstancedMesh | null = null;
  private restingClearBubbleInstanced: InstancedMesh | null = null;
  private bubbleCausticPuddleInstanced: InstancedMesh | null = null;
  private telegraphInstanced: InstancedMesh | null = null;
  private aimThreadMesh: Mesh | null = null;
  private aimTargetRippleMesh: Mesh | null = null;
  private explosionInstanced: InstancedMesh | null = null;
  private particleInstanced: InstancedMesh | null = null;

  private plinthMesh: Mesh | null = null;
  private seabedBowlMesh: Mesh | null = null;
  private canopyMesh: Mesh | null = null;
  private godRayMeshes: Mesh[] = [];
  private brazierRigs: BrazierRig[] = [];
  private colonnadeMat: MeshStandardMaterial | null = null;
  private columnInstanced: InstancedMesh | null = null;
  private archInstanced: InstancedMesh | null = null;
  private ledgeInstanced: InstancedMesh | null = null;
  private staghornInstanced: InstancedMesh | null = null;
  private tableCoralInstanced: InstancedMesh | null = null;
  private anemoneInstanced: InstancedMesh | null = null;
  private clamInstanced: InstancedMesh | null = null;
  private kelpInstanced: InstancedMesh | null = null;
  private planktonInstanced: InstancedMesh | null = null;
  private mantaInstanced: InstancedMesh | null = null;
  private fishInstanced: InstancedMesh | null = null;

  private pipInstance: ModelInstance | null = null;
  private bossInstance: ModelInstance | null = null;
  private bossShieldMesh: Mesh | null = null;
  private tentaclePool: ModelInstance[] = [];
  private bubblePool = new Map<number, PooledEntityEntry>();
  private enemyPool = new Map<number, PooledEntityEntry>();
  private inkTrapPool = new Map<number, PooledEntityEntry>();
  private drifterPool = new Map<number, PooledEntityEntry>();
  private pearlTextures = new Map<PearlLetter, Texture>();
  private pearlMaterials = new Map<PearlLetter, MeshStandardMaterial>();
  private scorePopupTextures = new Map<string, Texture>();
  private scorePopupSprites: Sprite[] = [];
  private captureRingGeo: TorusGeometry | null = null;
  private captureBurstGeo: SphereGeometry | null = null;
  private captureRingPool: Mesh[] = [];
  private captureBurstPool: Mesh[] = [];

  private cameraState: ModernCameraState;
  private lastPipPos: Vec3Tuple | null = null;
  private vfxState: ModernVfxState = INITIAL_MODERN_VFX_STATE;
  private lastRenderMs: number | null = null;
  private lastFrame: RenderFrame | null = null;
  private activeTheme: LevelTheme = "act1_shallows";
  private activeCathedralQuality: "high" | "balanced" | null = null;
  private lastStaticArenaKey = "";
  private mountVersion = 0;
  private disposed = false;

  private readonly dummyMatrix = new Matrix4();
  private readonly dummyPos = new Vector3();
  private readonly dummyEuler = new Euler();
  private readonly dummyQuat = new Quaternion();
  private readonly dummyScale = new Vector3();
  private readonly dummyColor = new Color();

  constructor(config?: ModernRendererConfig) {
    this.ownsRegistry = config?.modelRegistry === undefined;
    this.modelRegistry =
      config?.modelRegistry ??
      new GlbModelRegistry({
        onWarning: (message) => {
          console.warn(message);
        },
      });
    this.manifestUrl = config?.manifestUrl ?? DEFAULT_MODEL_MANIFEST_URL;
    this.loadManifestOnMount = config?.loadManifestOnMount ?? true;
    this.nowMs =
      config?.nowMs ??
      (() =>
        typeof performance !== "undefined" ? performance.now() : Date.now());
    this.createBackend = config?.createBackend ?? defaultCreateBackend;
    this.createMaterials = config?.createMaterials ?? createSharedTslMaterials;
    this.observeResize = config?.observeResize ?? defaultObserveResize;
    this.options = resolveRendererOptions(
      config?.options ?? DEFAULT_RENDERER_OPTIONS,
    );
    this.cameraState = createInitialCameraState(
      this.options.cameraMode,
      this.options.reducedMotion,
    );
  }

  async mount(container: HTMLElement): Promise<void> {
    if (this.backend !== null || this.scene !== null) {
      this.teardownSceneAndBackend();
    }

    this.disposed = false;
    this.mountVersion += 1;
    const token = this.mountVersion;
    this.container = container;
    this.lastRenderMs = null;

    const isMountStale = (): boolean =>
      this.disposed || token !== this.mountVersion;

    if (this.loadManifestOnMount) {
      await this.modelRegistry.load(this.manifestUrl);
      if (isMountStale()) {
        return;
      }
    }

    const palette = getModernThemePalette(this.activeTheme);
    const scene = new Scene();
    scene.background = new Color(palette.waterBackground);
    scene.fog = new FogExp2(palette.fogColor, palette.fogDensity);

    const width = Math.max(1, container.clientWidth || FALLBACK_VIEWPORT_WIDTH);
    const height = Math.max(
      1,
      container.clientHeight || FALLBACK_VIEWPORT_HEIGHT,
    );
    const aspect = width / height;
    const camera = new PerspectiveCamera(
      CAMERA_FOV_DEG,
      aspect,
      CAMERA_NEAR,
      CAMERA_FAR,
    );

    let backend: ModernRenderBackend;
    try {
      backend = await this.createBackend(
        container,
        scene,
        camera,
        this.options,
      );
    } catch (err) {
      disposeObject3DResources(scene);
      scene.clear();
      throw err;
    }

    if (isMountStale()) {
      backend.dispose();
      disposeObject3DResources(scene);
      scene.clear();
      return;
    }

    this.scene = scene;
    this.camera = camera;
    this.backend = backend;
    const preset = resolveQualityPreset(
      this.options.quality,
      backend.isWebGLFallback,
    );
    this.proceduralTextures = createProceduralPbrTextureSet(
      backend.maxAnisotropy,
    );
    this.materials = this.createMaterials(
      palette,
      preset,
      this.proceduralTextures,
    );
    backend.setEnvironmentTheme(palette);
    this.buildStaticSceneScaffold(scene, palette, preset);
    this.applyCameraPose(aspect);

    if (isMountStale()) {
      this.teardownSceneAndBackend();
      return;
    }

    container.replaceChildren(backend.canvas);
    backend.applyOptions(this.options);

    this.cleanupResize = this.observeResize(container, () => {
      this.handleResize();
    });
  }

  setOptions(options: RendererOptions): void {
    this.options = resolveRendererOptions(options);
    if (this.disposed) {
      return;
    }
    if (this.options.reducedMotion) {
      this.cameraState = {
        ...this.cameraState,
        mode: this.options.cameraMode,
        blendProgress: this.options.cameraMode === "overhead" ? 1 : 0,
        trauma: 0,
      };
    }

    this.backend?.applyOptions(this.options);
    if (this.lastFrame !== null) {
      this.drawFrame(this.lastFrame, 0);
    }
  }

  render(frame: RenderFrame): void {
    if (this.disposed || this.scene === null || this.camera === null) {
      return;
    }
    const now = this.nowMs();
    const dtSec =
      this.lastRenderMs === null
        ? 1 / 60
        : Math.max(0, Math.min(0.05, (now - this.lastRenderMs) / 1000));
    this.lastRenderMs = now;

    this.lastFrame = {
      prevState: frame.prevState,
      currState: frame.currState,
      alpha: frame.alpha,
      events: [],
      ...(frame.simSpeedMultiplier !== undefined
        ? { simSpeedMultiplier: frame.simSpeedMultiplier }
        : {}),
    };
    this.drawFrame(frame, dtSec);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.mountVersion += 1;
    this.teardownSceneAndBackend();
    if (this.ownsRegistry) {
      this.modelRegistry.dispose();
    }
    this.lastFrame = null;
    this.vfxState = INITIAL_MODERN_VFX_STATE;
    this.cameraState = createInitialCameraState(
      this.options.cameraMode,
      this.options.reducedMotion,
    );
  }

  private getViewportAspect(): number {
    if (this.container === null) {
      return 16 / 9;
    }
    const w = Math.max(
      1,
      this.container.clientWidth || FALLBACK_VIEWPORT_WIDTH,
    );
    const h = Math.max(
      1,
      this.container.clientHeight || FALLBACK_VIEWPORT_HEIGHT,
    );
    return w / h;
  }

  private handleResize(): void {
    if (this.disposed || this.container === null || this.backend === null) {
      return;
    }
    const w = Math.max(
      1,
      this.container.clientWidth || FALLBACK_VIEWPORT_WIDTH,
    );
    const h = Math.max(
      1,
      this.container.clientHeight || FALLBACK_VIEWPORT_HEIGHT,
    );
    const preset = resolveQualityPreset(
      this.options.quality,
      this.backend.isWebGLFallback,
    );
    const rawDpr =
      typeof window !== "undefined" &&
      typeof window.devicePixelRatio === "number"
        ? window.devicePixelRatio
        : 1;
    const dpr = Math.max(1, Math.min(preset.maxDpr, rawDpr));
    this.backend.setSize(w, h, dpr);
    this.applyCameraPose(w / h);
    if (this.lastFrame !== null) {
      this.backend.render();
    }
  }

  private buildStaticSceneScaffold(
    scene: Scene,
    palette: ModernThemePalette,
    preset: ReturnType<typeof resolveQualityPreset>,
  ): void {
    const mats = this.materials;
    if (mats === null) {
      return;
    }

    const hemi = new HemisphereLight(
      palette.ambientSkyColor,
      palette.ambientGroundColor,
      palette.ambientIntensity,
    );
    const sun = createSunLight(preset.shadowMapSize);

    const rim = new DirectionalLight(
      palette.rimLightColor,
      palette.rimLightIntensity,
    );
    rim.position.set(-9, 8, -11);

    scene.add(hemi, sun, rim);
    this.hemiLight = hemi;
    this.sunLight = sun;
    this.rimLight = rim;

    this.dynamicLights = [];
    for (let i = 0; i < MAX_DYNAMIC_LIGHT_POOL; i += 1) {
      const pl = new PointLight("#ffffff", 0, 6, 2);
      pl.visible = false;
      scene.add(pl);
      this.dynamicLights.push(pl);
    }

    // Continuous seabed foundation slab underneath tile_floor tiles
    const slabMat = new MeshStandardMaterial({
      color: palette.bedrock,
      roughness: 0.9,
    });
    this.applySeabedSlabTextures(slabMat, palette.theme);
    const slab = new Mesh(
      new BoxGeometry(ARENA_WORLD_WIDTH, 0.35, ARENA_WORLD_DEPTH),
      slabMat,
    );
    slab.name = "seabed_slab";
    slab.position.set(0, -0.215, 0);
    slab.receiveShadow = true;
    scene.add(slab);

    const mkInstanced = (
      geo: BufferGeometry,
      mat: Material,
      count: number,
      castShadow: boolean,
      receiveShadow: boolean,
      name: string,
    ): InstancedMesh => {
      const inst = new InstancedMesh(geo, mat, count);
      inst.name = name;
      inst.count = 0;
      inst.castShadow = castShadow;
      inst.receiveShadow = receiveShadow;
      inst.instanceMatrix.setUsage(DynamicDrawUsage);
      inst.frustumCulled = false;
      scene.add(inst);
      return inst;
    };

    const extractModelGeo = (
      id: ModelId,
      fallback: BufferGeometry,
    ): BufferGeometry => {
      const inst = this.modelRegistry.createInstance(id);
      const baked = bakeModelGeometry(inst.root);
      inst.dispose();
      if (baked !== null) {
        fallback.dispose();
        return baked;
      }
      return fallback;
    };

    this.floorInstanced = mkInstanced(
      extractModelGeo("tile_floor", new BoxGeometry(0.9, 0.04, 0.9)),
      mats.reefCausticsFloor,
      MAX_FLOOR_INSTANCES,
      false,
      true,
      "instanced_floor_tiles",
    );
    this.outerWallInstanced = mkInstanced(
      extractModelGeo("tile_wall_outer", new BoxGeometry(0.9, 0.24, 0.9)),
      mats.reefCausticsWall,
      MAX_WALL_INSTANCES,
      true,
      true,
      "instanced_outer_walls",
    );
    this.innerWallInstanced = mkInstanced(
      extractModelGeo("tile_wall_inner", new BoxGeometry(0.86, 0.68, 0.86)),
      mats.reefCausticsInnerWall,
      MAX_WALL_INSTANCES,
      true,
      true,
      "instanced_inner_walls",
    );
    this.currentInstanced = mkInstanced(
      extractModelGeo("current_ribbon", new PlaneGeometry(0.84, 0.84)),
      mats.currentFlow,
      MAX_FLOOR_INSTANCES,
      false,
      false,
      "instanced_currents",
    );
    this.spawnerInstanced = mkInstanced(
      extractModelGeo("ammo_spawner", new TorusGeometry(0.34, 0.06, 6, 16)),
      mats.biolumEmissive,
      MAX_SPAWNER_INSTANCES,
      false,
      true,
      "instanced_spawners",
    );
    const clearFallbackGeo = new SphereGeometry(0.44, 12, 8);
    clearFallbackGeo.translate(0, 0.44, 0);
    this.restingClearBubbleInstanced = mkInstanced(
      extractModelGeo("bubble_clear", clearFallbackGeo),
      mats.bubblePhysical,
      MAX_BUBBLE_INSTANCES,
      false,
      false,
      "instanced_clear_bubbles",
    );
    const puddleGeo = new PlaneGeometry(0.92, 0.92);
    puddleGeo.rotateX(-Math.PI / 2);
    this.bubbleCausticPuddleInstanced = mkInstanced(
      puddleGeo,
      new MeshBasicMaterial({
        map: this.proceduralTextures?.bubbleCausticPuddle ?? null,
        color: "#ffffff",
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      }),
      MAX_BUBBLE_INSTANCES,
      false,
      false,
      "instanced_bubble_caustic_puddles",
    );
    this.telegraphInstanced = mkInstanced(
      new PlaneGeometry(0.9, 0.9),
      mats.telegraphFissure,
      MAX_TELEGRAPH_INSTANCES,
      false,
      false,
      "instanced_telegraphs",
    );
    const aimThreadGeo = new PlaneGeometry(0.34, 1);
    aimThreadGeo.rotateX(-Math.PI / 2);
    const aimThreadMesh = new Mesh(aimThreadGeo, mats.aimThread);
    aimThreadMesh.name = "vfx_push_aim_thread";
    aimThreadMesh.visible = false;
    scene.add(aimThreadMesh);
    this.aimThreadMesh = aimThreadMesh;

    const aimRippleGeo = new PlaneGeometry(0.88, 0.88);
    aimRippleGeo.rotateX(-Math.PI / 2);
    const aimTargetRippleMesh = new Mesh(aimRippleGeo, mats.aimTargetRipple);
    aimTargetRippleMesh.name = "vfx_push_aim_ripple";
    aimTargetRippleMesh.visible = false;
    scene.add(aimTargetRippleMesh);
    this.aimTargetRippleMesh = aimTargetRippleMesh;
    this.explosionInstanced = mkInstanced(
      new SphereGeometry(0.42, 10, 8),
      new MeshStandardMaterial({
        color: "#ffffff",
        emissive: MODERN_ENTITY_COLORS.blastCore,
        emissiveIntensity: 1.6,
        transparent: true,
        opacity: 0.86,
      }),
      MAX_EXPLOSION_INSTANCES,
      false,
      false,
      "instanced_explosions",
    );
    this.particleInstanced = mkInstanced(
      new SphereGeometry(0.5, 6, 5),
      new MeshBasicMaterial({ color: "#ffffff" }),
      MAX_PARTICLE_INSTANCES,
      false,
      false,
      "instanced_particles",
    );

    // 360° Flooded Sunken Cathedral Dais, Colonnades, Sanctuary Braziers & Living Reef Biomes
    const tex = this.proceduralTextures;
    const isHigh = preset.quality === "high";
    const colonnadeMat = new MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.84,
      metalness: 0.04,
      map: tex?.coralStone.map ?? null,
      normalMap: isHigh ? (tex?.coralStone.normalMap ?? null) : null,
      roughnessMap: isHigh ? (tex?.coralStone.roughnessMap ?? null) : null,
    });
    this.colonnadeMat = colonnadeMat;

    const plinthMat = new MeshStandardMaterial({
      color: palette.colonnadeColor,
      roughness: 0.8,
      metalness: 0.05,
      map: tex?.coralStone.map ?? null,
      normalMap: isHigh ? (tex?.coralStone.normalMap ?? null) : null,
      roughnessMap: isHigh ? (tex?.coralStone.roughnessMap ?? null) : null,
    });
    const plinthMesh = new Mesh(createTemplePlinthGeometry(), plinthMat);
    plinthMesh.name = "cathedral_temple_plinth";
    plinthMesh.receiveShadow = true;
    scene.add(plinthMesh);
    this.plinthMesh = plinthMesh;

    const bowlMat = isHigh
      ? slabMat
      : new MeshLambertMaterial({
          color: palette.bedrock,
        });
    const seabedBowlMesh = new Mesh(createAbyssalSeabedBowlGeometry(), bowlMat);
    seabedBowlMesh.name = "cathedral_seabed_bowl";
    seabedBowlMesh.receiveShadow = false;
    scene.add(seabedBowlMesh);
    this.seabedBowlMesh = seabedBowlMesh;

    // 4 Corner Sanctuary Braziers (carved stone chalice + tarnished bronze collar + crystal flame)
    const brazierGeos = createSanctuaryBrazierGeometries();
    const bronzeMat = new MeshStandardMaterial({
      color: "#B58246",
      metalness: 0.86,
      roughness: tex !== null ? 1.0 : 0.28,
      normalMap: tex?.bronze.normalMap ?? null,
      roughnessMap: tex?.bronze.roughnessMap ?? null,
    });
    const flameMat = new MeshStandardMaterial({
      color: palette.brazierColor,
      emissive: palette.brazierColor,
      emissiveIntensity: 1.85,
      roughness: 0.2,
    });
    const useBrazierLights = isHigh;
    this.brazierRigs = SANCTUARY_BRAZIER_COORDS.map((coord, i) => {
      const pedestalMesh = new Mesh(brazierGeos.pedestalGeo, plinthMat);
      pedestalMesh.name = `sanctuary_brazier_pedestal_${String(i)}`;
      pedestalMesh.position.set(coord.x, coord.y, coord.z);
      pedestalMesh.castShadow = false;
      pedestalMesh.receiveShadow = true;

      const bronzeRingMesh = new Mesh(brazierGeos.bronzeRingGeo, bronzeMat);
      bronzeRingMesh.name = `sanctuary_brazier_bronze_${String(i)}`;
      bronzeRingMesh.position.set(coord.x, coord.y, coord.z);

      const flameMesh = new Mesh(brazierGeos.flameGeo, flameMat);
      flameMesh.name = `sanctuary_brazier_flame_${String(i)}`;
      flameMesh.position.set(coord.x, coord.y, coord.z);

      scene.add(pedestalMesh, bronzeRingMesh, flameMesh);
      let light: PointLight | null = null;
      if (useBrazierLights) {
        light = new PointLight(palette.brazierColor, 1.15, 9, 2);
        light.name = `sanctuary_brazier_light_${String(i)}`;
        light.position.set(coord.x, coord.y + 0.85, coord.z);
        scene.add(light);
      }
      return { pedestalMesh, bronzeRingMesh, flameMesh, light };
    });

    this.columnInstanced = mkInstanced(
      createFlutedColumnGeometry(),
      colonnadeMat,
      MAX_COLONNADE_COLUMNS,
      false,
      false,
      "instanced_cathedral_columns",
    );
    this.archInstanced = mkInstanced(
      createBrokenArchGeometry(),
      colonnadeMat,
      MAX_COLONNADE_ARCHES,
      false,
      false,
      "instanced_cathedral_arches",
    );
    this.ledgeInstanced = mkInstanced(
      createStrataLedgeGeometry(),
      colonnadeMat,
      MAX_STRATA_LEDGES,
      false,
      false,
      "instanced_strata_ledges",
    );
    this.staghornInstanced = mkInstanced(
      createStaghornCoralGeometry(),
      mats.coralSss,
      MAX_CORAL_INSTANCES,
      false,
      false,
      "instanced_staghorn_corals",
    );
    this.tableCoralInstanced = mkInstanced(
      createTableCoralGeometry(),
      mats.coralSss,
      MAX_CORAL_INSTANCES,
      false,
      false,
      "instanced_table_corals",
    );
    this.anemoneInstanced = mkInstanced(
      createAnemoneRosetteGeometry(),
      mats.coralSss,
      MAX_CORAL_INSTANCES,
      false,
      false,
      "instanced_anemone_rosettes",
    );
    this.clamInstanced = mkInstanced(
      createPearlClamGeometry(),
      colonnadeMat,
      MAX_CORAL_INSTANCES,
      false,
      false,
      "instanced_pearl_clams",
    );
    this.kelpInstanced = mkInstanced(
      createKelpRibbonGeometry(),
      mats.kelpSway,
      MAX_KELP_INSTANCES,
      false,
      false,
      "instanced_kelp_curtains",
    );
    this.planktonInstanced = mkInstanced(
      new OctahedronGeometry(1, 0),
      new MeshBasicMaterial({
        color: "#ffffff",
        transparent: true,
        opacity: 0.7,
      }),
      MAX_PLANKTON_MOTES,
      false,
      false,
      "instanced_plankton_motes",
    );
    const wildlifeMat = new MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.65,
      metalness: 0.15,
    });
    this.mantaInstanced = mkInstanced(
      createMantaSilhouetteGeometry(),
      wildlifeMat,
      MAX_MANTA_INSTANCES,
      false,
      false,
      "instanced_manta_rays",
    );
    this.fishInstanced = mkInstanced(
      createReefFishGeometry(),
      wildlifeMat,
      MAX_REEF_FISH_INSTANCES,
      false,
      false,
      "instanced_reef_fish",
    );

    // Overhead Snell's Window / Biolum Spore / Hydrothermal Canopy (gated to high preset)
    const canopyGeo = new CircleGeometry(38, 40);
    canopyGeo.rotateX(Math.PI / 2);
    const canopyMesh = new Mesh(canopyGeo, mats.snellsWindowCanopy);
    canopyMesh.name = "cathedral_overhead_canopy";
    canopyMesh.position.set(0, 22.5, 0);
    canopyMesh.visible = isHigh;
    scene.add(canopyMesh);
    this.canopyMesh = canopyMesh;

    // 8 Soft-edge Additive Cathedral God-Ray Curtains (gated to high preset)
    const rayGeo = new PlaneGeometry(1, 1);
    this.godRayMeshes = [];
    for (let i = 0; i < 8; i += 1) {
      const ray = new Mesh(rayGeo, mats.godRayCurtain);
      ray.name = `cathedral_god_ray_${String(i)}`;
      ray.visible = isHigh;
      scene.add(ray);
      this.godRayMeshes.push(ray);
    }

    this.activeTheme = palette.theme;
    this.syncCathedralBiome(palette, preset);
  }

  private drawFrame(frame: RenderFrame, dtSec: number): void {
    const scene = this.scene;
    const camera = this.camera;
    const backend = this.backend;
    if (scene === null || camera === null || backend === null) {
      return;
    }

    this.cameraState = advanceCameraState(
      this.cameraState,
      frame,
      dtSec,
      this.options,
    );
    this.vfxState = advanceModernVfxState(
      this.vfxState,
      frame,
      dtSec,
      this.options.reducedMotion,
    );

    const plan = planModernScene(
      frame,
      this.vfxState,
      this.options,
      backend.isWebGLFallback,
    );
    const palette = getModernThemePalette(plan.theme);
    const preset = resolveQualityPreset(
      this.options.quality,
      backend.isWebGLFallback,
    );

    this.lastPipPos = { x: plan.pip.x, y: plan.pip.y + 0.45, z: plan.pip.z };
    this.syncThemeAndLighting(scene, palette, preset, plan);
    this.materials?.update(
      plan.elapsedSec,
      palette,
      preset,
      plan.suppressMotion,
    );
    const braziers = planSanctuaryBraziers(
      palette,
      plan.bonusMultiplier,
      plan.brazierCelebrationSec,
      plan.celebrationActive,
      plan.elapsedSec,
      plan.suppressMotion,
    );
    this.syncEnvironmentInstances(plan, palette, braziers);
    this.syncCathedralReactivity(scene, plan, palette, preset, braziers);
    this.syncBubbles(plan, preset);
    this.syncPushAimLane(plan.pushAimLane);
    this.syncPip(plan.pip);
    this.syncEnemies(plan.enemies);
    this.syncInkTraps(plan);
    this.syncDrifters(plan);
    this.syncBossAndTentacles(plan);
    this.syncArcadeVfx(plan);
    this.syncDynamicLights(plan);

    this.applyCameraPose(this.getViewportAspect());
    backend.render();
  }

  private applySeabedSlabTextures(
    mat: MeshStandardMaterial,
    theme: LevelTheme,
  ): void {
    const tex = this.proceduralTextures;
    if (tex === null) {
      return;
    }
    const useVolcanic = theme === "showcase_volcanic";
    const source = useVolcanic ? tex.volcanicBasalt : tex.sand;
    mat.map = source.map;
    mat.normalMap = source.normalMap;
    mat.roughnessMap = source.roughnessMap;
    mat.emissiveMap = useVolcanic ? tex.volcanicBasalt.emissiveMap : null;
    mat.emissive.set(useVolcanic ? "#ff7a33" : "#000000");
    mat.emissiveIntensity = useVolcanic ? 1.15 : 0;
    mat.needsUpdate = true;
  }

  private applyCameraPose(aspect: number): void {
    if (this.camera === null) {
      return;
    }
    const pose = computeCameraPose(
      this.cameraState,
      aspect,
      this.options.reducedMotion,
    );
    const preset = resolveQualityPreset(
      this.options.quality,
      this.backend?.isWebGLFallback ?? false,
    );
    this.camera.fov = pose.fovDeg;
    this.camera.near = pose.near;
    this.camera.far = pose.far;
    this.camera.aspect = aspect;
    this.camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    this.camera.lookAt(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);
    if (pose.shakeRollRad !== 0) {
      this.camera.rotateZ(pose.shakeRollRad);
    }
    this.camera.updateProjectionMatrix();
    const pipTarget = this.lastPipPos;
    const focusDistance =
      pipTarget !== null
        ? computeHeroFocusDistance(
            pose,
            pipTarget,
            preset.dofFocusLookAheadTiles,
          )
        : pose.focusDistance;
    this.backend?.setFocusDistance(focusDistance);
    this.materials?.setCameraRayTargets(
      pose.position,
      pipTarget ?? pose.lookAt,
    );
  }

  private syncThemeAndLighting(
    scene: Scene,
    palette: ModernThemePalette,
    preset: ReturnType<typeof resolveQualityPreset>,
    plan: ModernScenePlan,
  ): void {
    const themeChanged = this.activeTheme !== plan.theme;
    const qualityChanged = this.activeCathedralQuality !== preset.quality;
    if (themeChanged) {
      this.activeTheme = plan.theme;
      if (scene.background instanceof Color) {
        scene.background.set(palette.waterBackground);
      }
      if (scene.fog instanceof FogExp2) {
        scene.fog.color.set(palette.fogColor);
        scene.fog.density = palette.fogDensity;
      }
      this.backend?.setEnvironmentTheme(palette);
      const slab = scene.getObjectByName("seabed_slab");
      if (
        slab instanceof Mesh &&
        slab.material instanceof MeshStandardMaterial
      ) {
        slab.material.color.set(palette.bedrock);
        this.applySeabedSlabTextures(slab.material, plan.theme);
      }
    }
    if (themeChanged || qualityChanged) {
      this.syncCathedralBiome(palette, preset);
    }

    if (this.hemiLight !== null) {
      this.hemiLight.color.set(palette.ambientSkyColor);
      this.hemiLight.groundColor.set(palette.ambientGroundColor);
      this.hemiLight.intensity = palette.ambientIntensity;
    }
    if (this.sunLight !== null) {
      if (this.sunLight.shadow.mapSize.width !== preset.shadowMapSize) {
        // Replace the light instead of resizing its shadow map. Three.js draws a shadow once
        // per animation frame, so a second draw in that frame skips the resize but still
        // binds the old texture, and static meshes keep it after it is destroyed.
        const previous = this.sunLight;
        this.sunLight = createSunLight(preset.shadowMapSize);
        scene.add(this.sunLight);
        previous.removeFromParent();
        previous.dispose();
      }
      this.sunLight.color.set(palette.sunColor);
      this.sunLight.intensity = palette.sunIntensity;
      this.sunLight.castShadow = preset.shadowsEnabled;
    }
    if (this.rimLight !== null) {
      this.rimLight.color.set(palette.rimLightColor);
      this.rimLight.intensity = palette.rimLightIntensity;
    }
  }

  private setInstanceTransform(
    inst: InstancedMesh,
    index: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
    colorHex?: string,
  ): void {
    this.dummyPos.set(x, y, z);
    this.dummyQuat.setFromEuler(this.dummyEuler.set(rx, ry, rz));
    this.dummyScale.set(sx, sy, sz);
    this.dummyMatrix.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
    inst.setMatrixAt(index, this.dummyMatrix);
    if (colorHex !== undefined) {
      this.dummyColor.set(colorHex);
      inst.setColorAt(index, this.dummyColor);
    }
  }

  private syncCathedralBiome(
    palette: ModernThemePalette,
    preset: ReturnType<typeof resolveQualityPreset>,
  ): void {
    this.activeCathedralQuality = preset.quality;
    const isHigh = preset.quality === "high";
    const tex = this.proceduralTextures;
    const isVolcanic = palette.theme === "showcase_volcanic";

    if (this.colonnadeMat !== null && tex !== null) {
      const stoneSet = isVolcanic ? tex.volcanicBasalt : tex.coralStone;
      this.colonnadeMat.map = stoneSet.map;
      this.colonnadeMat.normalMap = isHigh ? stoneSet.normalMap : null;
      this.colonnadeMat.roughnessMap = isHigh ? stoneSet.roughnessMap : null;
      this.colonnadeMat.needsUpdate = true;
    }

    if (
      this.plinthMesh !== null &&
      this.plinthMesh.material instanceof MeshStandardMaterial
    ) {
      this.plinthMesh.material.color.set(palette.colonnadeColor);
      if (tex !== null) {
        const plinthSet = isVolcanic ? tex.volcanicBasalt : tex.coralStone;
        this.plinthMesh.material.map = plinthSet.map;
        this.plinthMesh.material.normalMap = isHigh
          ? plinthSet.normalMap
          : null;
        this.plinthMesh.material.roughnessMap = isHigh
          ? plinthSet.roughnessMap
          : null;
        this.plinthMesh.material.needsUpdate = true;
      }
    }

    if (
      this.seabedBowlMesh !== null &&
      (this.seabedBowlMesh.material instanceof MeshStandardMaterial ||
        this.seabedBowlMesh.material instanceof MeshLambertMaterial) &&
      !isHigh
    ) {
      this.seabedBowlMesh.material.color.set(palette.bedrock);
    }

    const layout = planCathedralEnvironment(palette.theme);
    const keepArchCol = (x: number, z: number): boolean =>
      isHigh || Math.hypot(x, z) <= 18.5;
    const keepLedgeProp = (x: number, z: number): boolean =>
      isHigh || Math.hypot(x, z) <= 15.0;

    if (this.columnInstanced !== null) {
      const columns = isHigh
        ? layout.columns
        : layout.columns.filter((c) => keepArchCol(c.x, c.z));
      const count = Math.min(columns.length, MAX_COLONNADE_COLUMNS);
      for (let i = 0; i < count; i += 1) {
        const c = columns[i];
        if (c === undefined) continue;
        this.setInstanceTransform(
          this.columnInstanced,
          i,
          c.x,
          c.yBase,
          c.z,
          0,
          c.yaw,
          0,
          c.radius,
          c.height,
          c.radius,
          palette.colonnadeColor,
        );
      }
      this.columnInstanced.count = count;
      this.columnInstanced.instanceMatrix.needsUpdate = true;
      if (this.columnInstanced.instanceColor !== null) {
        this.columnInstanced.instanceColor.needsUpdate = true;
      }
    }

    if (this.archInstanced !== null) {
      const arches = isHigh
        ? layout.arches
        : layout.arches.filter((a) => keepArchCol(a.x, a.z));
      const count = Math.min(arches.length, MAX_COLONNADE_ARCHES);
      for (let i = 0; i < count; i += 1) {
        const a = arches[i];
        if (a === undefined) continue;
        this.setInstanceTransform(
          this.archInstanced,
          i,
          a.x,
          a.y,
          a.z,
          0,
          a.yaw,
          0,
          a.span,
          a.height,
          1,
          palette.colonnadeColor,
        );
      }
      this.archInstanced.count = count;
      this.archInstanced.instanceMatrix.needsUpdate = true;
      if (this.archInstanced.instanceColor !== null) {
        this.archInstanced.instanceColor.needsUpdate = true;
      }
    }

    if (this.ledgeInstanced !== null) {
      const ledges = isHigh
        ? layout.strataLedges
        : layout.strataLedges.filter((l) => keepLedgeProp(l.x, l.z));
      const count = Math.min(ledges.length, MAX_STRATA_LEDGES);
      for (let i = 0; i < count; i += 1) {
        const l = ledges[i];
        if (l === undefined) continue;
        this.setInstanceTransform(
          this.ledgeInstanced,
          i,
          l.x,
          l.yTop,
          l.z,
          0,
          l.yaw,
          0,
          l.scaleXZ,
          l.scaleY,
          l.scaleXZ,
          palette.colonnadeColor,
        );
      }
      this.ledgeInstanced.count = count;
      this.ledgeInstanced.instanceMatrix.needsUpdate = true;
      if (this.ledgeInstanced.instanceColor !== null) {
        this.ledgeInstanced.instanceColor.needsUpdate = true;
      }
    }

    const writeProps = (
      inst: InstancedMesh | null,
      items: readonly {
        readonly x: number;
        readonly y: number;
        readonly z: number;
        readonly scale: number;
        readonly yaw: number;
        readonly tint: string;
      }[],
    ): void => {
      if (inst === null) return;
      const filtered = isHigh
        ? items
        : items.filter((p) => keepLedgeProp(p.x, p.z));
      const count = Math.min(filtered.length, MAX_CORAL_INSTANCES);
      for (let i = 0; i < count; i += 1) {
        const p = filtered[i];
        if (p === undefined) continue;
        this.setInstanceTransform(
          inst,
          i,
          p.x,
          p.y,
          p.z,
          0,
          p.yaw,
          0,
          p.scale,
          p.scale,
          p.scale,
          p.tint,
        );
      }
      inst.count = count;
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor !== null) {
        inst.instanceColor.needsUpdate = true;
      }
    };

    writeProps(this.staghornInstanced, layout.staghornCorals);
    writeProps(this.tableCoralInstanced, layout.tableCorals);
    writeProps(this.anemoneInstanced, layout.anemones);
    writeProps(this.clamInstanced, layout.pearlClams);

    if (this.kelpInstanced !== null) {
      const kelpList = isHigh
        ? layout.kelpCurtains
        : layout.kelpCurtains.filter((k) => keepLedgeProp(k.x, k.z));
      const count = Math.min(kelpList.length, MAX_KELP_INSTANCES);
      for (let i = 0; i < count; i += 1) {
        const k = kelpList[i];
        if (k === undefined) continue;
        this.setInstanceTransform(
          this.kelpInstanced,
          i,
          k.x,
          k.y,
          k.z,
          0,
          k.yaw,
          0,
          k.widthScale,
          k.height,
          k.widthScale,
          k.tint,
        );
      }
      this.kelpInstanced.count = count;
      this.kelpInstanced.instanceMatrix.needsUpdate = true;
      if (this.kelpInstanced.instanceColor !== null) {
        this.kelpInstanced.instanceColor.needsUpdate = true;
      }
    }

    for (let i = 0; i < this.godRayMeshes.length; i += 1) {
      const ray = this.godRayMeshes[i];
      const spec = layout.godRays[i];
      if (ray === undefined) continue;
      if (spec === undefined) {
        ray.visible = false;
        continue;
      }
      ray.position.set(spec.x, spec.y, spec.z);
      ray.rotation.set(spec.tiltX, spec.yaw, spec.tiltZ);
      ray.scale.set(spec.width, spec.height, 1);
    }
  }

  private syncCathedralReactivity(
    scene: Scene,
    plan: ModernScenePlan,
    palette: ModernThemePalette,
    preset: ReturnType<typeof resolveQualityPreset>,
    braziers: readonly PlannedBrazier3d[],
  ): void {
    const isHigh = preset.quality === "high";
    if (this.canopyMesh !== null) {
      this.canopyMesh.visible = isHigh;
    }
    for (const ray of this.godRayMeshes) {
      ray.visible = isHigh;
    }
    const wantBrazierLights = isHigh;
    for (let i = 0; i < this.brazierRigs.length; i += 1) {
      const rig = this.brazierRigs[i];
      const spec = braziers[i];
      if (rig === undefined || spec === undefined) continue;
      rig.flameMesh.scale.setScalar(spec.flameScale);
      if (wantBrazierLights) {
        if (rig.light === null) {
          const coord = SANCTUARY_BRAZIER_COORDS[i];
          const light = new PointLight(
            spec.flameColor,
            spec.lightIntensity,
            spec.lightDistance,
            2,
          );
          light.name = `sanctuary_brazier_light_${String(i)}`;
          if (coord !== undefined) {
            light.position.set(coord.x, coord.y + 0.85, coord.z);
          }
          scene.add(light);
          rig.light = light;
        } else {
          rig.light.color.set(spec.flameColor);
          rig.light.intensity = spec.lightIntensity;
          rig.light.distance = spec.lightDistance;
        }
      } else if (rig.light !== null) {
        rig.light.removeFromParent();
        rig.light.dispose();
        rig.light = null;
      }
    }
    const sharedFlameMat = this.brazierRigs[0]?.flameMesh.material;
    const leadSpec = braziers[0];
    if (
      sharedFlameMat instanceof MeshStandardMaterial &&
      leadSpec !== undefined
    ) {
      sharedFlameMat.color.set(leadSpec.flameColor);
      sharedFlameMat.emissive.set(leadSpec.flameColor);
      sharedFlameMat.emissiveIntensity = 1.45 + leadSpec.lightIntensity * 0.45;
    }

    const wildlife = planDistantWildlife(
      plan.elapsedSec,
      plan.wildlifeScareSec,
      plan.suppressMotion,
    );
    if (this.mantaInstanced !== null) {
      const count = Math.min(wildlife.mantas.length, MAX_MANTA_INSTANCES);
      for (let i = 0; i < count; i += 1) {
        const m = wildlife.mantas[i];
        if (m === undefined) continue;
        this.setInstanceTransform(
          this.mantaInstanced,
          i,
          m.x,
          m.y,
          m.z,
          0,
          m.yaw,
          m.roll,
          m.scale,
          m.scale,
          m.scale,
          palette.colonnadeColor,
        );
      }
      this.mantaInstanced.count = count;
      this.mantaInstanced.instanceMatrix.needsUpdate = true;
      if (this.mantaInstanced.instanceColor !== null) {
        this.mantaInstanced.instanceColor.needsUpdate = true;
      }
    }

    if (this.fishInstanced !== null) {
      const count = Math.min(wildlife.reefFish.length, MAX_REEF_FISH_INSTANCES);
      for (let i = 0; i < count; i += 1) {
        const f = wildlife.reefFish[i];
        if (f === undefined) continue;
        this.setInstanceTransform(
          this.fishInstanced,
          i,
          f.x,
          f.y,
          f.z,
          0,
          f.yaw,
          f.roll,
          f.scale,
          f.scale,
          f.scale,
          "#C8F0FF",
        );
      }
      this.fishInstanced.count = count;
      this.fishInstanced.instanceMatrix.needsUpdate = true;
      if (this.fishInstanced.instanceColor !== null) {
        this.fishInstanced.instanceColor.needsUpdate = true;
      }
    }

    if (this.planktonInstanced !== null) {
      const motes = planPlanktonMotes(
        palette,
        plan.elapsedSec,
        plan.suppressMotion,
      );
      const count = Math.min(motes.length, MAX_PLANKTON_MOTES);
      for (let i = 0; i < count; i += 1) {
        const m = motes[i];
        if (m === undefined) continue;
        this.setInstanceTransform(
          this.planktonInstanced,
          i,
          m.x,
          m.y,
          m.z,
          0,
          0,
          0,
          m.scale,
          m.scale,
          m.scale,
          m.tint,
        );
      }
      this.planktonInstanced.count = count;
      this.planktonInstanced.instanceMatrix.needsUpdate = true;
      if (this.planktonInstanced.instanceColor !== null) {
        this.planktonInstanced.instanceColor.needsUpdate = true;
      }
    }
  }

  private syncEnvironmentInstances(
    plan: ModernScenePlan,
    palette: ModernThemePalette,
    braziers: readonly PlannedBrazier3d[],
  ): void {
    let coordSum = 0;
    for (const t of plan.floorTiles) {
      coordSum += (t.x + 16) * 31 + (t.z + 16);
    }
    for (const w of plan.outerWalls) {
      coordSum += (w.x + 16) * 97 + (w.z + 16) * 3;
    }
    for (const w of plan.innerWalls) {
      coordSum += (w.x + 16) * 131 + (w.z + 16) * 7;
    }
    const arenaKey = `${plan.theme}:${String(plan.floorTiles.length)}:${String(plan.outerWalls.length)}:${String(plan.innerWalls.length)}:${String(Math.round(coordSum * 100))}`;

    const writeWalls = (
      inst: InstancedMesh | null,
      items: readonly { readonly x: number; readonly z: number }[],
      colorHex: string,
    ): void => {
      if (inst === null) return;
      const count = Math.min(items.length, MAX_WALL_INSTANCES);
      for (let i = 0; i < count; i += 1) {
        const w = items[i];
        if (w === undefined) continue;
        this.setInstanceTransform(
          inst,
          i,
          w.x,
          0,
          w.z,
          0,
          0,
          0,
          1,
          1,
          1,
          colorHex,
        );
      }
      inst.count = count;
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor !== null) {
        inst.instanceColor.needsUpdate = true;
      }
    };

    if (this.lastStaticArenaKey !== arenaKey) {
      this.lastStaticArenaKey = arenaKey;
      if (this.floorInstanced !== null) {
        const count = Math.min(plan.floorTiles.length, MAX_FLOOR_INSTANCES);
        for (let i = 0; i < count; i += 1) {
          const t = plan.floorTiles[i];
          if (t === undefined) continue;
          const v = computeFlagstoneVariation(t.x, t.z);
          this.setInstanceTransform(
            this.floorInstanced,
            i,
            t.x,
            v.dy,
            t.z,
            v.rx,
            v.yaw,
            v.rz,
            1,
            1,
            1,
            t.checker === 0 ? palette.floorPrimary : palette.floorAlt,
          );
        }
        this.floorInstanced.count = count;
        this.floorInstanced.instanceMatrix.needsUpdate = true;
        if (this.floorInstanced.instanceColor !== null) {
          this.floorInstanced.instanceColor.needsUpdate = true;
        }
      }

      writeWalls(this.outerWallInstanced, plan.outerWalls, palette.wallOuter);
      writeWalls(this.innerWallInstanced, plan.innerWalls, palette.wallInner);
    }

    if (this.currentInstanced !== null) {
      const count = Math.min(plan.currents.length, MAX_FLOOR_INSTANCES);
      for (let i = 0; i < count; i += 1) {
        const c = plan.currents[i];
        if (c === undefined) continue;
        this.setInstanceTransform(
          this.currentInstanced,
          i,
          c.x,
          c.y,
          c.z,
          0,
          c.yaw,
          0,
        );
      }
      this.currentInstanced.count = count;
      this.currentInstanced.instanceMatrix.needsUpdate = true;
    }

    if (this.spawnerInstanced !== null) {
      const count = Math.min(plan.ammoSpawners.length, MAX_SPAWNER_INSTANCES);
      for (let i = 0; i < count; i += 1) {
        const s = plan.ammoSpawners[i];
        if (s === undefined) continue;
        const sc = 0.92 + s.pulse * 0.14;
        this.setInstanceTransform(
          this.spawnerInstanced,
          i,
          s.x,
          s.y,
          s.z,
          0,
          0,
          0,
          sc,
          1,
          sc,
        );
      }
      this.spawnerInstanced.count = count;
      this.spawnerInstanced.instanceMatrix.needsUpdate = true;
    }

    if (this.telegraphInstanced !== null) {
      const count = Math.min(
        plan.floorTelegraphs.length,
        MAX_TELEGRAPH_INSTANCES,
      );
      for (let i = 0; i < count; i += 1) {
        const hl = plan.floorTelegraphs[i];
        if (hl === undefined) continue;
        this.setInstanceTransform(
          this.telegraphInstanced,
          i,
          hl.x,
          hl.y,
          hl.z,
          -Math.PI / 2,
          0,
          0,
          1,
          1,
          1,
          hl.color,
        );
      }
      this.telegraphInstanced.count = count;
      this.telegraphInstanced.instanceMatrix.needsUpdate = true;
      if (this.telegraphInstanced.instanceColor !== null) {
        this.telegraphInstanced.instanceColor.needsUpdate = true;
      }
    }

    if (this.explosionInstanced !== null) {
      const count = Math.min(plan.explosions.length, MAX_EXPLOSION_INSTANCES);
      for (let i = 0; i < count; i += 1) {
        const ex = plan.explosions[i];
        if (ex === undefined) continue;
        this.setInstanceTransform(
          this.explosionInstanced,
          i,
          ex.x,
          ex.y,
          ex.z,
          0,
          0,
          0,
          ex.scale,
          ex.scale,
          ex.scale,
          ex.color,
        );
      }
      this.explosionInstanced.count = count;
      this.explosionInstanced.instanceMatrix.needsUpdate = true;
      if (this.explosionInstanced.instanceColor !== null) {
        this.explosionInstanced.instanceColor.needsUpdate = true;
      }
    }

    if (this.particleInstanced !== null) {
      let particleCount = 0;
      for (const p of plan.particles) {
        if (particleCount >= MAX_PARTICLE_INSTANCES) break;
        this.setInstanceTransform(
          this.particleInstanced,
          particleCount,
          p.x,
          p.y,
          p.z,
          0,
          0,
          0,
          p.scale,
          p.scale,
          p.scale,
          p.color,
        );
        particleCount += 1;
      }
      for (const ab of plan.ambientBubbles) {
        if (particleCount >= MAX_PARTICLE_INSTANCES) break;
        const s = ab.radius * 1.4;
        this.setInstanceTransform(
          this.particleInstanced,
          particleCount,
          ab.x,
          ab.y,
          ab.z,
          0,
          0,
          0,
          s,
          s,
          s,
          MODERN_ENTITY_COLORS.bubbleClear,
        );
        particleCount += 1;
      }
      for (const bb of planBrazierCelebrationBubbles(
        braziers,
        plan.elapsedSec,
        plan.suppressMotion,
      )) {
        if (particleCount >= MAX_PARTICLE_INSTANCES) break;
        this.setInstanceTransform(
          this.particleInstanced,
          particleCount,
          bb.x,
          bb.y,
          bb.z,
          0,
          0,
          0,
          bb.scale,
          bb.scale,
          bb.scale,
          "#74F2FF",
        );
        particleCount += 1;
      }
      this.particleInstanced.count = particleCount;
      this.particleInstanced.instanceMatrix.needsUpdate = true;
      if (this.particleInstanced.instanceColor !== null) {
        this.particleInstanced.instanceColor.needsUpdate = true;
      }
    }
  }

  private acquirePoolEntry(
    pool: Map<number, PooledEntityEntry>,
    id: number,
    modelId: ModelId,
    withRing = false,
  ): PooledEntityEntry {
    const existing = pool.get(id);
    if (existing?.modelId === modelId) {
      return existing;
    }
    if (existing !== undefined) {
      this.disposePoolEntry(existing);
    }

    const instance = this.modelRegistry.createInstance(modelId);
    let extraRing: Mesh | null = null;
    let extraGeo: BufferGeometry | null = null;
    let extraMat: Material | null = null;
    let bubbleRefs: PooledBubbleRefs | null = null;
    if (withRing) {
      extraGeo = new TorusGeometry(0.41, 0.032, 6, 18);
      extraMat = new MeshBasicMaterial({ color: "#ffffff", transparent: true });
      extraRing = new Mesh(extraGeo, extraMat);
      extraRing.rotation.x = Math.PI / 2;
      extraRing.position.y = 0.06;
      extraRing.visible = false;
      instance.root.add(extraRing);

      const bronzeMaterialSet = new Set<MeshStandardMaterial>();
      instance.root.traverse((obj) => {
        if (
          obj instanceof Mesh &&
          obj.userData.bronzeMap === true &&
          obj.material instanceof MeshStandardMaterial
        ) {
          bronzeMaterialSet.add(obj.material);
        }
      });
      const shellObj = instance.root.getObjectByName("bubble_shell");
      const jewelCoreObj = instance.root.getObjectByName("jewel_core");
      const jewelAuraObj = instance.root.getObjectByName("jewel_aura");
      const mineVentsObj = instance.root.getObjectByName("mine_ember_vents");
      const { limbs } = instance.subGroups;
      bubbleRefs = {
        shell: shellObj instanceof Mesh ? shellObj : null,
        bronzeMaterials: [...bronzeMaterialSet],
        bouncePips: [1, 2, 3].map((i) =>
          limbs?.getObjectByName(`bounce_pip_${String(i)}`),
        ),
        jewelCore: jewelCoreObj instanceof Mesh ? jewelCoreObj : null,
        jewelFiligree: instance.root.getObjectByName("jewel_filigree"),
        jewelAura: jewelAuraObj instanceof Mesh ? jewelAuraObj : null,
        mineVents: mineVentsObj instanceof Mesh ? mineVentsObj : null,
        mineSpark: instance.root.getObjectByName("mine_spark"),
        mineSuperRing: instance.root.getObjectByName("mine_super_ring"),
        appliedBronze: null,
      };
    }

    this.scene?.add(instance.root);
    const entry: PooledEntityEntry = {
      instance,
      modelId,
      extraRing,
      extraGeo,
      extraMat,
      bubbleRefs,
    };
    pool.set(id, entry);
    return entry;
  }

  private disposePoolEntry(entry: PooledEntityEntry): void {
    entry.instance.dispose();
    entry.extraGeo?.dispose();
    entry.extraMat?.dispose();
  }

  private pruneUnusedPool(
    pool: Map<number, PooledEntityEntry>,
    activeIds: ReadonlySet<number>,
  ): void {
    for (const [id, entry] of pool.entries()) {
      if (!activeIds.has(id)) {
        this.disposePoolEntry(entry);
        pool.delete(id);
      }
    }
  }

  private syncPushAimLane(aim: PlannedPushAimLane3d | null): void {
    const mats = this.materials;
    if (mats !== null && aim !== null) {
      mats.setAimThreadBounceAccent(aim.isBounceRelic);
    }
    if (this.aimThreadMesh !== null) {
      if (aim === null) {
        this.aimThreadMesh.visible = false;
      } else {
        this.aimThreadMesh.visible = true;
        this.aimThreadMesh.position.set(aim.midX, 0.032, aim.midZ);
        this.aimThreadMesh.rotation.set(0, aim.yaw, 0);
        this.aimThreadMesh.scale.set(1, 1, Math.max(0.4, aim.length));
      }
    }
    if (this.aimTargetRippleMesh !== null) {
      if (aim === null) {
        this.aimTargetRippleMesh.visible = false;
      } else {
        this.aimTargetRippleMesh.visible = true;
        this.aimTargetRippleMesh.position.set(aim.targetX, 0.034, aim.targetZ);
      }
    }
  }

  private getCausticPuddleTint(b: PlannedBubble3d): string {
    if (b.modelId === "bubble_clear") {
      return "#D6F8FF";
    }
    if (b.modelId === "jewel") {
      return "#8EFFEA";
    }
    if (b.modelId === "dynamite_std" || b.modelId === "dynamite_super") {
      return b.fuseLit ? "#FFAE78" : "#8FA0B4";
    }
    return b.color;
  }

  private syncBubbles(
    plan: ModernScenePlan,
    preset: ReturnType<typeof resolveQualityPreset>,
  ): void {
    const activeIds = new Set<number>();
    const mats = this.materials;
    const biolumMat = mats?.biolumEmissive;
    const tex = this.proceduralTextures;
    const isHigh = preset.quality === "high";

    let clearInstCount = 0;
    let puddleInstCount = 0;

    for (const b of plan.bubbles) {
      if (
        this.bubbleCausticPuddleInstanced !== null &&
        puddleInstCount < MAX_BUBBLE_INSTANCES
      ) {
        this.setInstanceTransform(
          this.bubbleCausticPuddleInstanced,
          puddleInstCount,
          b.x,
          0.015,
          b.z,
          0,
          b.yaw,
          0,
          0.96 * b.scaleX,
          1,
          0.96 * b.scaleZ,
          this.getCausticPuddleTint(b),
        );
        puddleInstCount += 1;
      }

      if (
        b.isInstancedClear &&
        this.restingClearBubbleInstanced !== null &&
        clearInstCount < MAX_BUBBLE_INSTANCES
      ) {
        this.setInstanceTransform(
          this.restingClearBubbleInstanced,
          clearInstCount,
          b.x,
          b.y,
          b.z,
          0,
          0,
          0,
          b.scaleX,
          b.scaleY,
          b.scaleZ,
        );
        clearInstCount += 1;
        continue;
      }

      activeIds.add(b.entityId);
      const entry = this.acquirePoolEntry(
        this.bubblePool,
        b.entityId,
        b.modelId,
        true,
      );
      const { root, subGroups } = entry.instance;
      const refs = entry.bubbleRefs;
      root.position.set(b.x, b.y, b.z);
      root.rotation.set(0, b.yaw, 0);
      root.scale.set(b.scaleX, b.scaleY, b.scaleZ);

      if (refs?.shell !== null && refs?.shell !== undefined && mats !== null) {
        const tierMat = mats.getBubbleTierMaterial(b.remainingBounces);
        if (refs.shell.material !== tierMat) {
          refs.shell.material = tierMat;
        }
      }

      const isMine =
        b.modelId === "dynamite_std" || b.modelId === "dynamite_super";
      if (tex !== null && refs !== null && refs.bronzeMaterials.length > 0) {
        const wantBronze = isHigh || isMine;
        if (refs.appliedBronze !== wantBronze) {
          refs.appliedBronze = wantBronze;
          const targetNormal = wantBronze ? tex.bronze.normalMap : null;
          const targetRough = wantBronze ? tex.bronze.roughnessMap : null;
          for (const mat of refs.bronzeMaterials) {
            mat.normalMap = targetNormal;
            mat.roughnessMap = targetRough;
            mat.roughness = wantBronze ? 1.0 : 0.28;
            mat.needsUpdate = true;
          }
        }
      }

      if (b.modelId === "jewel" && refs !== null) {
        if (
          refs.jewelCore !== null &&
          biolumMat !== undefined &&
          refs.jewelCore.material !== biolumMat
        ) {
          refs.jewelCore.material = biolumMat;
        }
        if (refs.jewelFiligree !== undefined && !plan.suppressMotion) {
          refs.jewelFiligree.rotation.y =
            plan.elapsedSec * 1.65 + b.entityId * 0.4;
          refs.jewelFiligree.rotation.x =
            Math.sin(plan.elapsedSec * 1.2) * 0.16;
        }
        if (
          refs.jewelAura !== null &&
          refs.jewelAura.material instanceof MeshStandardMaterial
        ) {
          const linkPulse =
            b.adjacentJewelLink && !plan.suppressMotion
              ? 0.5 + 0.5 * Math.sin(plan.elapsedSec * 6.5)
              : b.adjacentJewelLink
                ? 0.8
                : 0;
          refs.jewelAura.scale.setScalar(1 + linkPulse * 0.1);
          refs.jewelAura.material.opacity = b.adjacentJewelLink
            ? 0.12 + linkPulse * 0.1
            : 0.08;
          refs.jewelAura.material.emissiveIntensity = b.adjacentJewelLink
            ? 0.55 + linkPulse * 0.45
            : 0.28;
        }
      }

      if (isMine && refs !== null) {
        if (
          refs.mineVents !== null &&
          refs.mineVents.material instanceof MeshStandardMaterial
        ) {
          const throb =
            b.fuseLit && !plan.suppressMotion
              ? 0.5 +
                0.5 *
                  Math.sin(
                    plan.elapsedSec *
                      (12 + b.fuseUrgency * 16 + b.fuseFinalUrgency * 16),
                  )
              : b.fuseLit
                ? 0.75
                : 0.25;
          refs.mineVents.material.emissiveIntensity =
            0.85 +
            throb * (0.9 + b.fuseUrgency * 1.2 + b.fuseFinalUrgency * 2.2);
        }
        if (refs.mineSpark !== undefined) {
          refs.mineSpark.visible = b.fuseLit;
          if (b.fuseLit && !plan.suppressMotion) {
            const sparkScale =
              1 +
              b.fuseUrgency * 0.35 +
              b.fuseFinalUrgency * 0.85 +
              Math.sin(plan.elapsedSec * 28) * 0.25;
            refs.mineSpark.scale.setScalar(sparkScale);
            refs.mineSpark.rotation.y = plan.elapsedSec * 9.5;
            refs.mineSpark.rotation.x = plan.elapsedSec * 7.2;
          }
        }
        if (refs.mineSuperRing !== undefined && !plan.suppressMotion) {
          refs.mineSuperRing.rotation.z =
            plan.elapsedSec * (b.fuseLit ? 2.4 : 0.6);
        }
      }

      if (refs !== null) {
        for (let i = 0; i < 3; i += 1) {
          const pipObj = refs.bouncePips[i];
          if (pipObj !== undefined) {
            pipObj.visible = i + 1 <= Math.max(0, b.bouncePipCount);
            if (pipObj.visible && !plan.suppressMotion) {
              const tierIdx = i + 1;
              const speed =
                (b.isSliding ? 2.8 : 1.15) * (tierIdx % 2 === 0 ? -1 : 1);
              pipObj.rotation.y = plan.elapsedSec * speed + tierIdx * 0.9;
              pipObj.rotation.x =
                (tierIdx === 1 ? 0.68 : tierIdx === 2 ? -0.64 : 0.22) +
                Math.sin(plan.elapsedSec * 1.4 + tierIdx) * 0.14;
            }
          }
        }
      }

      if (subGroups.telegraph !== null) {
        subGroups.telegraph.visible = b.fuseLit;
      }

      if (
        entry.extraRing !== null &&
        entry.extraMat instanceof MeshBasicMaterial
      ) {
        if (b.bouncePipCount === -1) {
          entry.extraRing.visible = true;
          entry.extraRing.position.y = 0.44;
          entry.extraMat.color.set(MODERN_ENTITY_COLORS.bubbleHollowRing);
        } else {
          entry.extraRing.visible = false;
        }
      }
    }

    if (this.restingClearBubbleInstanced !== null) {
      this.restingClearBubbleInstanced.count = clearInstCount;
      this.restingClearBubbleInstanced.instanceMatrix.needsUpdate = true;
    }
    if (this.bubbleCausticPuddleInstanced !== null) {
      this.bubbleCausticPuddleInstanced.count = puddleInstCount;
      this.bubbleCausticPuddleInstanced.instanceMatrix.needsUpdate = true;
      if (this.bubbleCausticPuddleInstanced.instanceColor !== null) {
        this.bubbleCausticPuddleInstanced.instanceColor.needsUpdate = true;
      }
    }

    this.pruneUnusedPool(this.bubblePool, activeIds);
  }

  private syncPip(pip: PlannedPip3d): void {
    if (this.scene === null) {
      return;
    }
    this.pipInstance ??= (() => {
      const inst = this.modelRegistry.createInstance("pip");
      this.scene.add(inst.root);
      return inst;
    })();

    const { root, subGroups } = this.pipInstance;
    root.position.set(pip.x, pip.y, pip.z);
    root.rotation.set(0, pip.yaw, 0);
    root.scale.setScalar(pip.scale);

    if (subGroups.limbs !== null) {
      const flap =
        pip.animState === "move"
          ? Math.sin(pip.animPhase * 12) * 0.25
          : pip.animState === "push"
            ? 0.4
            : Math.sin(pip.animPhase * 3) * 0.08;
      subGroups.limbs.rotation.z = flap;
    }

    if (subGroups.telegraph !== null) {
      subGroups.telegraph.visible = pip.statusColor !== null;
    }

    root.traverse((obj) => {
      if (obj instanceof Mesh && obj.material instanceof MeshStandardMaterial) {
        obj.material.transparent = pip.alpha < 1;
        obj.material.opacity = pip.alpha;
      }
    });
  }

  private syncEnemies(enemies: readonly PlannedEnemy3d[]): void {
    const activeIds = new Set<number>();

    for (const enemy of enemies) {
      activeIds.add(enemy.entityId);
      const entry = this.acquirePoolEntry(
        this.enemyPool,
        enemy.entityId,
        enemy.modelId,
        true,
      );
      const { root, subGroups } = entry.instance;
      root.position.set(enemy.x, enemy.y, enemy.z);
      root.rotation.set(0, enemy.yaw, 0);
      root.scale.setScalar(enemy.scale);

      if (subGroups.limbs !== null) {
        subGroups.limbs.rotation.y =
          enemy.archetype === "urchin"
            ? enemy.animPhase * 1.4
            : Math.sin(enemy.animPhase * 8) * 0.22;
      }
      if (subGroups.tentacles !== null) {
        subGroups.tentacles.rotation.y = Math.sin(enemy.animPhase * 6) * 0.25;
      }
      if (subGroups.telegraph !== null) {
        subGroups.telegraph.visible = enemy.telegraphKind !== null;
      }
      if (
        entry.extraRing !== null &&
        entry.extraMat instanceof MeshBasicMaterial
      ) {
        if (enemy.lifecycle === "trapped" || enemy.lifecycle === "incubating") {
          entry.extraRing.visible = true;
          entry.extraRing.position.y = 0.35;
          entry.extraMat.color.set(
            enemy.trappedWarning
              ? MODERN_ENTITY_COLORS.telegraphWarn
              : enemy.lifecycle === "incubating"
                ? MODERN_ENTITY_COLORS.incubatingShell
                : MODERN_ENTITY_COLORS.trappedShell,
          );
        } else {
          entry.extraRing.visible = false;
        }
      }
    }

    this.pruneUnusedPool(this.enemyPool, activeIds);
  }

  private syncInkTraps(plan: ModernScenePlan): void {
    const activeIds = new Set<number>();
    for (const trap of plan.inkTraps) {
      activeIds.add(trap.entityId);
      const entry = this.acquirePoolEntry(
        this.inkTrapPool,
        trap.entityId,
        "ink_trap",
      );
      entry.instance.root.position.set(trap.x, trap.y, trap.z);
      entry.instance.root.rotation.set(0, trap.yaw, 0);
      if (entry.instance.subGroups.limbs !== null) {
        entry.instance.subGroups.limbs.rotation.y = trap.spinRad;
      }
    }
    this.pruneUnusedPool(this.inkTrapPool, activeIds);
  }

  private getPearlLetterMaterial(letter: PearlLetter): MeshStandardMaterial {
    const existing = this.pearlMaterials.get(letter);
    if (existing !== undefined) {
      return existing;
    }
    const tex = createPearlDecalTexture(letter);
    this.pearlTextures.set(letter, tex);
    const mat = new MeshStandardMaterial({
      map: tex,
      transparent: true,
      emissive: MODERN_ENTITY_COLORS.pearlGold,
      emissiveIntensity: 0.45,
      roughness: 0.25,
      side: DoubleSide,
    });
    this.pearlMaterials.set(letter, mat);
    return mat;
  }

  private syncDrifters(plan: ModernScenePlan): void {
    const activeIds = new Set<number>();
    for (const drifter of plan.drifters) {
      activeIds.add(drifter.entityId);
      const entry = this.acquirePoolEntry(
        this.drifterPool,
        drifter.entityId,
        drifter.modelId,
      );
      entry.instance.root.position.set(drifter.x, drifter.y, drifter.z);
      entry.instance.root.rotation.set(0, drifter.spinRad, 0);
      if (drifter.letter !== null) {
        const decal = entry.instance.root.getObjectByName("pearl_decal");
        if (decal instanceof Mesh) {
          decal.material = this.getPearlLetterMaterial(drifter.letter);
        }
      }
    }
    this.pruneUnusedPool(this.drifterPool, activeIds);
  }

  private syncBossAndTentacles(plan: ModernScenePlan): void {
    if (plan.boss === null) {
      if (this.bossInstance !== null) {
        this.bossInstance.root.visible = false;
      }
    } else {
      if (this.bossInstance === null && this.scene !== null) {
        this.bossInstance = this.modelRegistry.createInstance("abyssal_kraken");
        const shieldGeo = new SphereGeometry(1.42, 16, 12);
        const shieldMat = new MeshBasicMaterial({
          color: MODERN_ENTITY_COLORS.krakenShield,
          transparent: true,
          opacity: 0.28,
          wireframe: true,
        });
        this.bossShieldMesh = new Mesh(shieldGeo, shieldMat);
        this.bossShieldMesh.position.y = 1.05;
        this.bossInstance.root.add(this.bossShieldMesh);
        this.scene.add(this.bossInstance.root);
      }
      if (this.bossInstance !== null) {
        const b = plan.boss;
        const { root, subGroups } = this.bossInstance;
        root.visible = true;
        root.position.set(b.x, b.y, b.z);
        root.rotation.y = Math.sin(b.animPhase * 1.4) * 0.08;

        if (subGroups.armorPlates !== null) {
          for (let i = 1; i <= 3; i += 1) {
            const plate = subGroups.armorPlates.getObjectByName(
              `armor_plate_${String(i)}`,
            );
            if (plate !== undefined) {
              plate.visible = i <= b.hp;
            }
          }
        }
        if (subGroups.tentacles !== null) {
          subGroups.tentacles.rotation.y = Math.sin(b.animPhase * 2.1) * 0.14;
        }
        if (subGroups.telegraph !== null) {
          subGroups.telegraph.visible =
            b.hurtFlash || plan.tentacles.length > 0;
        }
        if (this.bossShieldMesh !== null) {
          this.bossShieldMesh.visible = b.shielded;
          if (this.bossShieldMesh.material instanceof MeshBasicMaterial) {
            this.bossShieldMesh.material.opacity = 0.22 * b.shieldPulse;
          }
        }
      }
    }

    while (
      this.tentaclePool.length < plan.tentacles.length &&
      this.scene !== null
    ) {
      const inst = this.modelRegistry.createInstance("kraken_tentacle");
      this.scene.add(inst.root);
      this.tentaclePool.push(inst);
    }
    for (let i = 0; i < this.tentaclePool.length; i += 1) {
      const inst = this.tentaclePool[i];
      const spec = plan.tentacles[i];
      if (inst === undefined) continue;
      if (spec === undefined) {
        inst.root.visible = false;
        continue;
      }
      inst.root.visible = true;
      inst.root.position.set(spec.x, spec.y, spec.z);
      inst.root.scale.set(1, spec.scaleY, 1);
      if (inst.subGroups.telegraph !== null) {
        inst.subGroups.telegraph.visible = spec.status === "telegraphing";
      }
    }
  }

  private getScorePopupTexture(points: number, colorHex: string): Texture {
    const rounded = Math.max(0, Math.round(points));
    const key = `${String(rounded)}|${colorHex}`;
    const cached = this.scorePopupTextures.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const canvas =
      typeof document !== "undefined"
        ? document.createElement("canvas")
        : ({ width: 128, height: 64 } as unknown as HTMLCanvasElement);
    canvas.width = 128;
    canvas.height = 64;
    const ctx =
      typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
    if (ctx !== null) {
      ctx.clearRect(0, 0, 128, 64);
      ctx.font = "900 34px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 6;
      ctx.strokeStyle = "#060812";
      ctx.strokeText(String(rounded), 64, 34);
      ctx.fillStyle = colorHex;
      ctx.fillText(String(rounded), 64, 34);
    }
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.needsUpdate = true;
    this.scorePopupTextures.set(key, tex);
    return tex;
  }

  private syncArcadeVfx(plan: ModernScenePlan): void {
    const scene = this.scene;
    if (scene === null) {
      return;
    }

    const rings = plan.captureFlashes.filter((f) => f.kind === "capture_ring");
    const bursts = plan.captureFlashes.filter((f) => f.kind === "white_burst");

    if (rings.length > 0 && this.captureRingGeo === null) {
      this.captureRingGeo = new TorusGeometry(0.46, 0.05, 6, 24);
    }
    while (
      this.captureRingPool.length <
        Math.min(rings.length, MAX_CAPTURE_FLASH_POOL) &&
      this.captureRingGeo !== null
    ) {
      const mat = new MeshBasicMaterial({
        color: "#ffffff",
        transparent: true,
        opacity: 1,
        depthWrite: false,
      });
      const mesh = new Mesh(this.captureRingGeo, mat);
      mesh.rotation.x = Math.PI / 2;
      mesh.name = "vfx_capture_ring";
      scene.add(mesh);
      this.captureRingPool.push(mesh);
    }
    for (let i = 0; i < this.captureRingPool.length; i += 1) {
      const mesh = this.captureRingPool[i];
      const spec = rings[i];
      if (mesh === undefined) continue;
      if (spec === undefined) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.set(spec.x, spec.y, spec.z);
      mesh.scale.setScalar(spec.scale);
      if (mesh.material instanceof MeshBasicMaterial) {
        mesh.material.color.set(spec.color);
        mesh.material.opacity = spec.opacity;
      }
    }

    if (bursts.length > 0 && this.captureBurstGeo === null) {
      this.captureBurstGeo = new SphereGeometry(0.42, 10, 8);
    }
    while (
      this.captureBurstPool.length <
        Math.min(bursts.length, MAX_CAPTURE_FLASH_POOL) &&
      this.captureBurstGeo !== null
    ) {
      const mat = new MeshBasicMaterial({
        color: "#ffffff",
        transparent: true,
        opacity: 1,
        depthWrite: false,
      });
      const mesh = new Mesh(this.captureBurstGeo, mat);
      mesh.name = "vfx_white_burst";
      scene.add(mesh);
      this.captureBurstPool.push(mesh);
    }
    for (let i = 0; i < this.captureBurstPool.length; i += 1) {
      const mesh = this.captureBurstPool[i];
      const spec = bursts[i];
      if (mesh === undefined) continue;
      if (spec === undefined) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.set(spec.x, spec.y, spec.z);
      mesh.scale.setScalar(spec.scale);
      if (mesh.material instanceof MeshBasicMaterial) {
        mesh.material.color.set(spec.color);
        mesh.material.opacity = spec.opacity;
      }
    }

    while (
      this.scorePopupSprites.length <
      Math.min(plan.scorePopups.length, MAX_SCORE_POPUP_POOL)
    ) {
      const mat = new SpriteMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      const sprite = new Sprite(mat);
      sprite.name = "vfx_score_popup";
      scene.add(sprite);
      this.scorePopupSprites.push(sprite);
    }
    for (let i = 0; i < this.scorePopupSprites.length; i += 1) {
      const sprite = this.scorePopupSprites[i];
      const spec = plan.scorePopups[i];
      if (sprite === undefined) continue;
      if (spec === undefined) {
        sprite.visible = false;
        continue;
      }
      sprite.visible = true;
      sprite.position.set(spec.x, spec.y + 0.3, spec.z);
      sprite.scale.set(1.1, 0.55, 1);
      const tex = this.getScorePopupTexture(spec.points, spec.color);
      if (sprite.material.map !== tex) {
        sprite.material.map = tex;
        sprite.material.needsUpdate = true;
      }
      sprite.material.opacity =
        spec.progress > 0.7 ? Math.max(0.15, (1 - spec.progress) / 0.3) : 1;
    }
  }

  private syncDynamicLights(plan: ModernScenePlan): void {
    for (let i = 0; i < this.dynamicLights.length; i += 1) {
      const light = this.dynamicLights[i];
      const spec = plan.dynamicLights[i];
      if (light === undefined) continue;
      if (spec === undefined) {
        light.visible = false;
        light.intensity = 0;
        continue;
      }
      light.visible = true;
      light.position.set(spec.x, spec.y, spec.z);
      light.color.set(spec.color);
      light.intensity = spec.intensity;
      light.distance = spec.distance;
    }
  }

  private teardownSceneObjectsOnly(): void {
    for (const entry of this.bubblePool.values()) {
      this.disposePoolEntry(entry);
    }
    this.bubblePool.clear();

    for (const entry of this.enemyPool.values()) {
      this.disposePoolEntry(entry);
    }
    this.enemyPool.clear();

    for (const entry of this.inkTrapPool.values()) {
      this.disposePoolEntry(entry);
    }
    this.inkTrapPool.clear();

    for (const entry of this.drifterPool.values()) {
      this.disposePoolEntry(entry);
    }
    this.drifterPool.clear();

    for (const inst of this.tentaclePool) {
      inst.dispose();
    }
    this.tentaclePool = [];

    this.pipInstance?.dispose();
    this.pipInstance = null;

    if (this.bossShieldMesh !== null) {
      disposeObject3DResources(this.bossShieldMesh);
      this.bossShieldMesh.removeFromParent();
      this.bossShieldMesh = null;
    }
    this.bossInstance?.dispose();
    this.bossInstance = null;

    for (const mat of this.pearlMaterials.values()) {
      mat.dispose();
    }
    this.pearlMaterials.clear();
    for (const tex of this.pearlTextures.values()) {
      tex.dispose();
    }
    this.pearlTextures.clear();

    for (const sprite of this.scorePopupSprites) {
      sprite.material.dispose();
      sprite.removeFromParent();
    }
    this.scorePopupSprites = [];
    for (const tex of this.scorePopupTextures.values()) {
      tex.dispose();
    }
    this.scorePopupTextures.clear();

    for (const mesh of this.captureRingPool) {
      if (mesh.material instanceof MeshBasicMaterial) {
        mesh.material.dispose();
      }
      mesh.removeFromParent();
    }
    this.captureRingPool = [];
    this.captureRingGeo?.dispose();
    this.captureRingGeo = null;

    for (const mesh of this.captureBurstPool) {
      if (mesh.material instanceof MeshBasicMaterial) {
        mesh.material.dispose();
      }
      mesh.removeFromParent();
    }
    this.captureBurstPool = [];
    this.captureBurstGeo?.dispose();
    this.captureBurstGeo = null;

    this.floorInstanced?.dispose();
    this.outerWallInstanced?.dispose();
    this.innerWallInstanced?.dispose();
    this.currentInstanced?.dispose();
    this.spawnerInstanced?.dispose();
    this.restingClearBubbleInstanced?.dispose();
    this.bubbleCausticPuddleInstanced?.dispose();
    this.telegraphInstanced?.dispose();
    this.explosionInstanced?.dispose();
    this.particleInstanced?.dispose();
    this.columnInstanced?.dispose();
    this.archInstanced?.dispose();
    this.ledgeInstanced?.dispose();
    this.staghornInstanced?.dispose();
    this.tableCoralInstanced?.dispose();
    this.anemoneInstanced?.dispose();
    this.clamInstanced?.dispose();
    this.kelpInstanced?.dispose();
    this.planktonInstanced?.dispose();
    this.mantaInstanced?.dispose();
    this.fishInstanced?.dispose();
    this.floorInstanced = null;
    this.outerWallInstanced = null;
    this.innerWallInstanced = null;
    this.currentInstanced = null;
    this.spawnerInstanced = null;
    this.restingClearBubbleInstanced = null;
    this.bubbleCausticPuddleInstanced = null;
    this.telegraphInstanced = null;
    this.aimThreadMesh = null;
    this.aimTargetRippleMesh = null;
    this.explosionInstanced = null;
    this.particleInstanced = null;
    this.columnInstanced = null;
    this.archInstanced = null;
    this.ledgeInstanced = null;
    this.staghornInstanced = null;
    this.tableCoralInstanced = null;
    this.anemoneInstanced = null;
    this.clamInstanced = null;
    this.kelpInstanced = null;
    this.planktonInstanced = null;
    this.mantaInstanced = null;
    this.fishInstanced = null;

    for (const rig of this.brazierRigs) {
      rig.light?.dispose();
    }
    this.brazierRigs = [];
    this.godRayMeshes = [];
    this.canopyMesh = null;
    this.plinthMesh = null;
    this.seabedBowlMesh = null;
    this.colonnadeMat = null;
    this.activeCathedralQuality = null;
    this.lastStaticArenaKey = "";

    for (const pl of this.dynamicLights) {
      pl.dispose();
    }
    this.dynamicLights = [];
    this.sunLight?.dispose();
    this.hemiLight?.dispose();
    this.rimLight?.dispose();
    this.sunLight = null;
    this.hemiLight = null;
    this.rimLight = null;

    if (this.scene !== null) {
      disposeObject3DResources(this.scene);
      this.scene.clear();
      this.scene = null;
    }
    this.camera = null;

    this.materials?.dispose();
    this.materials = null;
    this.proceduralTextures?.dispose();
    this.proceduralTextures = null;
    this.lastPipPos = null;
  }

  private teardownSceneAndBackend(): void {
    if (this.cleanupResize !== null) {
      this.cleanupResize();
      this.cleanupResize = null;
    }
    this.teardownSceneObjectsOnly();
    if (this.backend !== null) {
      this.backend.dispose();
      this.backend = null;
    }
    this.container = null;
  }
}
