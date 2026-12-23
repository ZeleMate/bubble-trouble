import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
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
  type Material,
  type Object3D,
  type Texture,
} from "three";
import { lights } from "three/tsl";
import {
  MeshStandardNodeMaterial,
  type Node as ShaderNode,
} from "three/webgpu";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type LevelTheme,
  type PearlLetter,
} from "../../sim/index.js";
import { AIR_PER_TILE, PUFFS_PER_TILE } from "./blastPuffs.js";
import { ArenaGlow, planGlowSources } from "./arenaGlow.js";
import { ArenaMirror, planMirroredBodies } from "./arenaMirror.js";
import {
  RippleField,
  planRippleMovers,
  planRippleSplashes,
} from "./rippleField.js";
import { mineSparkPoint, type ToyMaterial } from "./toyModels.js";
import { planWaterBends } from "./waterBend.js";
import { advanceDive, NO_DIVE } from "./divePlanner.js";
import { AimRibbon } from "./aimRibbon.js";
import type { PushPath } from "./pushPath.js";
import {
  createKrakenShieldModel,
  type CastMaterialFactory,
  type CastModel,
} from "../cast/index.js";
import {
  DEFAULT_RENDERER_OPTIONS,
  resolveRendererOptions,
  type RenderFrame,
  type Renderer,
  type RendererOptions,
  type ResolvedRendererOptions,
} from "../renderer.js";
import {
  planEnemyCastPose,
  planKrakenCastPose,
  planKrakenTentacleCastPose,
  planPipCastPose,
  turnToward,
} from "./castPosePlanner.js";
import {
  SteadyRimLight,
  SteadySkyLight,
  SteadySunLight,
} from "./arenaLighting.js";
import {
  arenaTileToWorld,
  ARENA_WORLD_DEPTH,
  ARENA_WORLD_WIDTH,
  FALLBACK_VIEWPORT_HEIGHT,
  FALLBACK_VIEWPORT_WIDTH,
  CAMERA_FAR,
  CAMERA_FOV_DEG,
  CAMERA_NEAR,
  advanceCameraState,
  computeCameraPose,
  viewDistance,
  type CameraPose,
  createInitialCameraState,
  type ModernCameraState,
  type Vec3Tuple,
} from "./cameraPlanner.js";
import {
  createCalderaRimGeometry,
  createMantaGeometry,
  createReefFishGeometry,
} from "./environmentGeometry.js";
import {
  FLORA_KINDS,
  REEF_PROP_KINDS,
  createReefPropGeometry,
  type ReefDetail,
  type ReefPropKind,
} from "./reefGeometry.js";
import { planReef, type PlannedReefProp } from "./reefPlanner.js";
import {
  createArchesGeometry,
  createColumnBaseGeometry,
  createColumnCapitalGeometry,
  createColumnShaftGeometry,
  createColumnStumpGeometry,
  createShrineLampGeometries,
  createTerraceGeometry,
  getRuinArchitecture,
  type RuinArchitecture,
} from "./ruinGeometry.js";
import { createSeabedGeometry, distanceFromTerrace } from "./seabedTerrain.js";
import {
  ModelAnimationController,
  type CanonicalAnimClipState,
} from "./animationMixer.js";
import {
  computeFlagstoneVariation,
  planBrazierCelebrationBubbles,
  planCathedralEnvironment,
  planDistantWildlife,
  planPlanktonMotes,
  planSanctuaryBraziers,
  SANCTUARY_BRAZIER_COORDS,
  type PlannedBrazier3d,
  type PlannedColumn3d,
  aimGodRay,
} from "./environmentPlanner.js";
import {
  planKrakenFall,
  planLoosePlate,
  type KrakenFallPose,
} from "./bossDrama.js";
import type { ParticleShape } from "./burstPlanner.js";
import {
  createImpactStarTexture,
  createScorchTexture,
  createShardGeometry,
  createShockRingTexture,
  createStarGeometry,
} from "./impactArt.js";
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
  type PlannedGhost3d,
  type PlannedPip3d,
} from "./vfxPlanner3d.js";
import {
  createWaterAtmosphere,
  type WaterAtmosphere,
} from "./waterAtmosphere.js";
import { buildGhostGeometry } from "./ghostGeometry.js";
import type { ModernRenderBackend } from "./webgpuPipeline.js";

const MAX_FLOOR_INSTANCES = 195;
const MAX_WALL_INSTANCES = 260;
const MAX_BUBBLE_INSTANCES = 195;
const MAX_ACTOR_SHADOWS = 64;
/** After blasts and sparks, which its depth would cut holes in, and before score labels. */
const GHOST_RENDER_ORDER = 1.5;
const MAX_TELEGRAPH_INSTANCES = 195;
/** A fusion takes three Jewels. */
const MAX_AIM_RIPPLES = 3;
/** Fire on every tile at once, and as much smoke again. Fire comes first in the plan. */
const MAX_EXPLOSION_INSTANCES = ARENA_WIDTH * ARENA_HEIGHT * PUFFS_PER_TILE * 2;
/** Enough for air from every tile of the Arena on top of everything else. */
const MAX_PARTICLE_INSTANCES = 448 + ARENA_WIDTH * ARENA_HEIGHT * AIR_PER_TILE;
/** Times the size that the crystal shield is modelled in. */
const BOSS_SHIELD_SIZE = 1.06;
/** Where the armour plates of the Kraken sit: left, right and back. */
const PLATE_SIDES = [
  [0, 1],
  [0, -1],
  [-1, 0],
] as const;
/** Too small to see, but drawn all the same. */
const REHEARSAL_SIZE = 0.0001;
const MAX_TOY_INSTANCES = 192;
const PARTICLE_SHAPES = ["bead", "ember", "star", "shard"] as const;
const SOOT = "#080A12";
const MAX_SPAWNER_INSTANCES = 16;
const MAX_DYNAMIC_LIGHT_POOL = 8;
const MAX_CAPTURE_FLASH_POOL = 12;
const MAX_SCORE_POPUP_POOL = 12;
const MAX_COLONNADE_COLUMNS = 32;
const MAX_PLANKTON_MOTES = 64;
const MAX_MANTA_INSTANCES = 4;
const MAX_REEF_FISH_INSTANCES = 96;
const MAX_PARKED_PER_MODEL = 8;
const Y_AXIS = new Vector3(0, 1, 0);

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

/** Reef within this distance of the terrace is drawn in full detail and casts shadows. */
const CLOSE_REEF = 4.5;

/** Radius of a Bubble, and the height of its middle above the floor. */
const BUBBLE_RADIUS = 0.44;

/** How long a ring takes to fly off a Bounce Bubble, and how much it grows on the way. */
const RING_FLIGHT_SEC = 0.34;
const RING_FLIGHT = 1.1;

/** Height of the water surface. */
const SURFACE_HEIGHT = 22.5;
/**
 * Snell's window is straight above a diver and moves along with them. The low camera only
 * sees up to 26 degrees above the horizon, so the window is drawn this far ahead instead.
 */
const SURFACE_WINDOW_DISTANCE = 62;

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
  readonly mineHull: Object3D | undefined;
  readonly mineSpark: Object3D | undefined;
  readonly mineSuperRing: Object3D | undefined;
  /** Whose rings these were in the last picture, or `null` to put them in place at once. */
  readonly rings: { entityId: number | null };
  appliedBronze: boolean | null;
}

interface PooledEnemyRefs {
  readonly gossamerFins: readonly Object3D[];
  readonly urchinSpines: Mesh | null;
  readonly chromatophoreMaterials: readonly MeshStandardMaterial[];
  readonly squidMantleMaterials: readonly MeshStandardMaterial[];
  readonly bronzeMaterials: readonly MeshStandardMaterial[];
  readonly coralMaterials: readonly MeshStandardMaterial[];
  readonly volcanicMaterials: readonly MeshStandardMaterial[];
  readonly crabClawLeft: Object3D | undefined;
  readonly crabClawRight: Object3D | undefined;
  readonly jellyBell: Mesh | null;
  readonly jellyNucleus: Mesh | null;
  appliedChromatophore: boolean;
  appliedBronze: boolean | null;
  appliedCoral: boolean | null;
  appliedVolcanic: boolean | null;
}

interface PipAlphaMaterialState {
  readonly mat: MeshStandardMaterial | MeshStandardNodeMaterial;
  readonly baseEmissiveHex: string;
  readonly baseEmissiveIntensity: number;
  readonly baseOpacity: number;
}

interface PipRigRefs {
  readonly tailFin: Object3D | undefined;
  readonly finLeft: Object3D | undefined;
  readonly finRight: Object3D | undefined;
  readonly dorsalFin: Object3D | undefined;
  readonly bronzeMaterials: readonly MeshStandardMaterial[];
  readonly alphaMaterials: readonly PipAlphaMaterialState[];
  /** The window lights in the eyes, which fade with the rest of Pip. */
  readonly glintMaterials: ReadonlyMap<MeshBasicMaterial, number>;
  readonly clonedMaterials: readonly Material[];
  appliedBronze: boolean | null;
  readonly mixer: ModelAnimationController | null;
}

/** Whether it is one of our own parts. Those of a custom `.glb` stay where its author put them. */
function isToy(part: Object3D): boolean {
  return part.userData.toyMaterial !== undefined;
}

/** Draw it even where the camera doesn't look, so that its shaders are built. */
function neverCull(root: Object3D): void {
  root.traverse((obj) => {
    obj.frustumCulled = false;
  });
}

interface ArmorPlateRig {
  readonly object: Object3D;
  /** 0 is `armor_plate_1`. A custom model may leave some out. */
  readonly index: number;
  readonly home: Vector3;
  readonly homeRotation: Euler;
  readonly homeScale: Vector3;
  /** Level, and away from the middle of the head. */
  readonly outward: Vector3;
}

/** Find the armour plates of the Kraken, and remember how they sit. */
export function rigArmorPlates(root: Object3D): ArmorPlateRig[] {
  return PLATE_SIDES.flatMap(([x, z], index) => {
    const object = root.getObjectByName(`armor_plate_${String(index + 1)}`);
    if (object === undefined) {
      return [];
    }
    const outward = new Vector3(object.position.x, 0, object.position.z);
    if (outward.length() < 0.05) {
      // The plate of a custom model may have its pivot in the middle of the head.
      outward.set(x, 0, z);
    }
    return [
      {
        object,
        index,
        home: object.position.clone(),
        homeRotation: object.rotation.clone(),
        homeScale: object.scale.clone(),
        outward: outward.normalize(),
      },
    ];
  });
}

interface BossRigRefs {
  readonly volcanicMaterials: readonly (
    MeshStandardMaterial | MeshStandardNodeMaterial
  )[];
  readonly bronzeMaterials: readonly MeshStandardMaterial[];
  readonly plateCrackMaterials: readonly MeshStandardMaterial[];
  readonly armorPlates: readonly ArmorPlateRig[];
  readonly crownGem: Mesh | null;
  appliedBronze: boolean | null;
  appliedVolcanic: boolean | null;
  readonly mixer: ModelAnimationController | null;
}

interface PooledEntityEntry {
  readonly instance: ModelInstance;
  readonly modelId: ModelId;
  readonly extraRing: Mesh | null;
  readonly extraGeo: BufferGeometry | null;
  readonly extraMat: Material | null;
  readonly trappedBubble: Mesh | null;
  readonly trappedBubbleGeo: BufferGeometry | null;
  readonly bubbleRefs: PooledBubbleRefs | null;
  readonly enemyRefs: PooledEnemyRefs | null;
  readonly clonedMaterials: readonly Material[];
  readonly mixer: ModelAnimationController | null;
}

const COLUMN_PARTS = ["base", "shaft", "capital", "stump"] as const;
type ColumnPart = (typeof COLUMN_PARTS)[number];

interface BrazierRig {
  readonly bronzeRingMesh: Mesh;
  readonly flameMesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  light: PointLight | null;
}

/** Direction from the scene to the sun. It stands to one side, so everything gets a shape. */
const SUN_POSITION = new Vector3(11.5, 19, 6.5);

/** The key light. `syncThemeAndLighting` sets its colour, intensity and shadow switch. */
function createSunLight(
  shadowMapSize: number,
  sunlight: ShaderNode<"vec3">,
): DirectionalLight {
  const sun: DirectionalLight & { colorNode?: ShaderNode<"vec3"> } =
    new SteadySunLight();
  // Waves focus the light before it reaches the reef.
  sun.colorNode = sunlight;
  sun.position.copy(SUN_POSITION);
  sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 60;
  // Covers the Arena and the gardens next to it.
  sun.shadow.camera.left = -16;
  sun.shadow.camera.right = 16;
  sun.shadow.camera.top = 13;
  sun.shadow.camera.bottom = -13;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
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
  private water: WaterAtmosphere | null = null;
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
  private actorContactShadowInstanced: InstancedMesh | null = null;
  private telegraphInstanced: InstancedMesh | null = null;
  private aimThreadMesh: Mesh | null = null;
  private ghostMesh: Mesh | null = null;
  private ghostSwimPhase = 0;
  private aimRibbon: AimRibbon | null = null;
  private aimRipples: InstancedMesh | null = null;
  private calderaRiftMesh: Mesh | null = null;
  private calderaRimMesh: Mesh | null = null;
  private calderaMat: MeshStandardMaterial | null = null;
  private calderaUnderLight: PointLight | null = null;
  private appliedCalderaHigh: boolean | null = null;
  private readonly ripples = new RippleField();
  private readonly stoneGlow = new ArenaGlow();
  private readonly pearlGlow = new ArenaGlow();
  private readonly mirror = new ArenaMirror();
  private explosionInstanced: InstancedMesh | null = null;
  private puffState: InstancedBufferAttribute | null = null;
  private particleInstanced: Readonly<
    Record<ParticleShape, InstancedMesh>
  > | null = null;

  private canopyMesh: Mesh | null = null;
  private godRayMeshes: Mesh[] = [];
  private brazierRigs: BrazierRig[] = [];
  /** The sun that `lightsNode` of the reef materials holds. */
  private reefLitBy: DirectionalLight | null = null;
  private archesMesh: Mesh | null = null;
  private seabedMesh: Mesh | null = null;
  private terraceInstanced: InstancedMesh | null = null;
  private pedestalInstanced: InstancedMesh | null = null;
  private reefInstanced: InstancedMesh[] = [];
  private columnInstanced: ReadonlyMap<ColumnPart, InstancedMesh> = new Map();
  private planktonInstanced: InstancedMesh | null = null;
  private mantaInstanced: InstancedMesh | null = null;
  private fishInstanced: InstancedMesh | null = null;

  private pipInstance: ModelInstance | null = null;
  private pipRefs: PipRigRefs | null = null;
  private bossInstance: ModelInstance | null = null;
  private bossRefs: BossRigRefs | null = null;
  private bossShieldModel: CastModel | null = null;
  private tentaclePool: ModelInstance[] = [];
  private dive = NO_DIVE;
  private bubblePool = new Map<number, PooledEntityEntry>();
  private enemyPool = new Map<number, PooledEntityEntry>();
  private inkTrapPool = new Map<number, PooledEntityEntry>();
  private drifterPool = new Map<number, PooledEntityEntry>();
  private readonly parkedEntries = new Map<ModelId, PooledEntityEntry[]>();
  private warmUpMeshes: Mesh[] = [];
  private pearlTextures = new Map<PearlLetter, Texture>();
  private pearlMaterials = new Map<PearlLetter, MeshStandardMaterial>();
  private scorePopupTextures = new Map<string, Texture>();
  private scorePopupSprites: Sprite[] = [];
  private captureRingGeo: PlaneGeometry | null = null;
  private scorchGeo: PlaneGeometry | null = null;
  private captureRingPool: Mesh[] = [];
  private captureBurstPool: Sprite[] = [];
  private readonly impactTextures = {
    ring: createShockRingTexture(),
    star: createImpactStarTexture(),
    scorch: createScorchTexture(),
  };
  private scorchPool: Mesh[] = [];

  private cameraState: ModernCameraState;
  private lastPipPos: Vec3Tuple | null = null;
  private vfxState: ModernVfxState = INITIAL_MODERN_VFX_STATE;
  private lastRenderMs: number | null = null;
  private lastFrame: RenderFrame | null = null;
  private activeTheme: LevelTheme = "act1_shallows";
  private activeCathedralQuality: "high" | "balanced" | null = null;
  private activeRuinArchitecture: RuinArchitecture | null = null;
  private lastStaticArenaKey = "";
  private mountVersion = 0;
  private disposed = false;

  private readonly dummyMatrix = new Matrix4();
  /** Which way every cast member faces right now, while it may still be turning. */
  private readonly headings = new Map<number | "pip" | "ghost", number>();
  private readonly bubbleRolls = new Map<
    number,
    { x: number; z: number; readonly turn: Quaternion }
  >();
  private readonly rollAxis = new Vector3();
  private readonly rollStep = new Quaternion();
  private readonly rollMatrix = new Matrix4();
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
    const water = createWaterAtmosphere(palette);
    scene.backgroundNode = water.backgroundNode;
    scene.fogNode = water.fogNode;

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
    this.water = water;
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
    this.warmUpPipelines();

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
      ...(frame.openingShot === true ? { openingShot: true } : {}),
      ...(frame.actionShot !== undefined
        ? { actionShot: frame.actionShot }
        : {}),
      ...(frame.nextLevelInSec !== undefined
        ? { nextLevelInSec: frame.nextLevelInSec }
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
    for (const texture of Object.values(this.impactTextures)) {
      texture.dispose();
    }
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

    const hemi = new SteadySkyLight(
      palette.ambientSkyColor,
      palette.ambientGroundColor,
      palette.ambientIntensity,
    );
    const sun = createSunLight(preset.shadowMapSize, mats.sunlight);
    sun.color.set(palette.sunColor);
    sun.intensity = palette.sunIntensity;
    sun.castShadow = preset.shadowsEnabled;
    mats.setSunlight(sun.color, palette.sunIntensity, SUN_POSITION);

    const rim = new SteadyRimLight(
      palette.rimLightColor,
      palette.rimLightIntensity,
    );
    rim.position.set(-9, 8, -11);

    scene.add(hemi, sun, rim);
    this.hemiLight = hemi;
    this.sunLight = sun;
    this.rimLight = rim;
    this.bindReefLights(mats);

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
    const clearFallbackGeo = new SphereGeometry(0.44, 20, 12);
    clearFallbackGeo.translate(0, 0.44, 0);
    this.restingClearBubbleInstanced = mkInstanced(
      extractModelGeo("bubble_clear", clearFallbackGeo),
      mats.bubblePearl,
      MAX_BUBBLE_INSTANCES,
      true,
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
    const contactShadowGeo = new PlaneGeometry(1, 1);
    contactShadowGeo.rotateX(-Math.PI / 2);
    this.actorContactShadowInstanced = mkInstanced(
      contactShadowGeo,
      new MeshBasicMaterial({
        map: this.proceduralTextures?.contactShadow ?? null,
        color: "#ffffff",
        transparent: true,
        opacity: 0.76,
        depthWrite: false,
      }),
      MAX_ACTOR_SHADOWS,
      false,
      false,
      "instanced_actor_contact_shadows",
    );

    const calderaRiftGeo = new PlaneGeometry(3.05, 3.05);
    calderaRiftGeo.rotateX(-Math.PI / 2);
    const calderaRiftMesh = new Mesh(calderaRiftGeo, mats.magmaCaldera);
    calderaRiftMesh.name = "kraken_caldera_rift";
    // Seat cleanly above seabed_slab (top y = -0.04) and sunken just below y = 0 flagstones.
    calderaRiftMesh.position.set(0, -0.032, 0);
    calderaRiftMesh.visible = false;
    scene.add(calderaRiftMesh);
    this.calderaRiftMesh = calderaRiftMesh;

    const texCaldera = this.proceduralTextures;
    const calderaMat = new MeshStandardMaterial({
      color: "#1B131D",
      roughness: 0.6,
      metalness: 0.25,
      normalMap: texCaldera?.volcanicBasalt.normalMap ?? null,
      roughnessMap: texCaldera?.volcanicBasalt.roughnessMap ?? null,
      emissiveMap: texCaldera?.volcanicBasalt.emissiveMap ?? null,
      emissive: "#FF5A18",
      emissiveIntensity: 0.85,
    });
    this.calderaMat = calderaMat;
    const calderaRimMesh = new Mesh(createCalderaRimGeometry(), calderaMat);
    calderaRimMesh.name = "kraken_caldera_rim";
    calderaRimMesh.visible = false;
    scene.add(calderaRimMesh);
    this.calderaRimMesh = calderaRimMesh;
    this.telegraphInstanced = mkInstanced(
      new PlaneGeometry(0.9, 0.9),
      mats.telegraphFissure,
      MAX_TELEGRAPH_INSTANCES,
      false,
      false,
      "instanced_telegraphs",
    );
    const aimRibbon = new AimRibbon();
    this.aimRibbon = aimRibbon;
    const aimThreadMesh = new Mesh(aimRibbon.geometry, mats.aimThread);
    aimThreadMesh.name = "vfx_push_aim_thread";
    aimThreadMesh.visible = false;
    aimThreadMesh.frustumCulled = false;
    scene.add(aimThreadMesh);
    this.aimThreadMesh = aimThreadMesh;
    const ghostMesh = new Mesh(
      buildGhostGeometry(this.modelRegistry),
      mats.ghostPip,
    );
    ghostMesh.name = "ghost_pip";
    ghostMesh.visible = false;
    ghostMesh.renderOrder = GHOST_RENDER_ORDER + 0.1;
    const ghostDepth = new Mesh(ghostMesh.geometry, mats.ghostDepth);
    ghostDepth.renderOrder = GHOST_RENDER_ORDER;
    // The warm-up builds its shader out of sight.
    ghostDepth.frustumCulled = false;
    ghostMesh.add(ghostDepth);
    scene.add(ghostMesh);
    this.ghostMesh = ghostMesh;

    const aimRippleGeo = new PlaneGeometry(0.88, 0.88);
    aimRippleGeo.rotateX(-Math.PI / 2);
    this.aimRipples = mkInstanced(
      aimRippleGeo,
      mats.aimTargetRipple,
      MAX_AIM_RIPPLES,
      false,
      false,
      "vfx_push_aim_ripples",
    );
    const puffGeo = new IcosahedronGeometry(1, 4);
    this.puffState = new InstancedBufferAttribute(
      new Float32Array(MAX_EXPLOSION_INSTANCES * 3),
      3,
    );
    this.puffState.setUsage(DynamicDrawUsage);
    puffGeo.setAttribute("puff", this.puffState);
    this.explosionInstanced = mkInstanced(
      puffGeo,
      mats.fireball,
      MAX_EXPLOSION_INSTANCES,
      false,
      false,
      "instanced_explosions",
    );
    this.particleInstanced = {
      bead: mkInstanced(
        new SphereGeometry(0.5, 12, 9),
        mats.airBead,
        MAX_PARTICLE_INSTANCES,
        false,
        false,
        "instanced_particles",
      ),
      ember: mkInstanced(
        new SphereGeometry(0.5, 8, 6),
        mats.toyGlow,
        MAX_TOY_INSTANCES,
        false,
        false,
        "instanced_embers",
      ),
      star: mkInstanced(
        createStarGeometry(),
        mats.toyGlow,
        MAX_TOY_INSTANCES,
        false,
        false,
        "instanced_stars",
      ),
      shard: mkInstanced(
        createShardGeometry(),
        mats.toyGlow,
        MAX_TOY_INSTANCES,
        false,
        false,
        "instanced_shards",
      ),
    };
    // Marks on the floor lie under the gas of a blast, and air rises in front of it.
    this.explosionInstanced.renderOrder = 1;
    this.particleInstanced.bead.renderOrder = 1;

    // 360° Flooded Sunken Cathedral Dais, Colonnades, Sanctuary Braziers & Living Reef Biomes
    const tex = this.proceduralTextures;
    const isHigh = preset.quality === "high";
    this.terraceInstanced = mkInstanced(
      createTerraceGeometry(),
      mats.reefSolid,
      1,
      false,
      true,
      "cathedral_temple_plinth",
    );
    const seabedMesh = new Mesh(new BufferGeometry(), mats.seabedSand);
    seabedMesh.name = "cathedral_seabed_bowl";
    seabedMesh.receiveShadow = true;
    scene.add(seabedMesh);
    this.seabedMesh = seabedMesh;

    // 4 Corner Sanctuary Braziers (carved stone chalice + tarnished bronze collar + crystal flame)
    const brazierGeos = createShrineLampGeometries();
    const bronzeMat = new MeshStandardMaterial({
      color: "#B58246",
      metalness: 0.86,
      roughness: tex !== null ? 1.0 : 0.28,
      normalMap: tex?.bronze.normalMap ?? null,
      roughnessMap: tex?.bronze.roughnessMap ?? null,
    });
    const useBrazierLights = isHigh;
    this.pedestalInstanced = mkInstanced(
      brazierGeos.pedestalGeo,
      mats.reefSolid,
      SANCTUARY_BRAZIER_COORDS.length,
      true,
      true,
      "instanced_shrine_pedestals",
    );
    this.brazierRigs = SANCTUARY_BRAZIER_COORDS.map((coord, i) => {
      const bronzeRingMesh = new Mesh(brazierGeos.bronzeRingGeo, bronzeMat);
      bronzeRingMesh.name = `sanctuary_brazier_bronze_${String(i)}`;
      bronzeRingMesh.position.set(coord.x, coord.y, coord.z);

      // Each pearl shines on its own, but all four share one shader.
      const flameMesh = new Mesh(
        brazierGeos.flameGeo,
        new MeshStandardMaterial({
          color: palette.brazierColor,
          emissive: palette.brazierColor,
          roughness: 0.2,
        }),
      );
      flameMesh.name = `sanctuary_brazier_flame_${String(i)}`;
      flameMesh.position.set(coord.x, coord.y, coord.z);

      scene.add(bronzeRingMesh, flameMesh);
      let light: PointLight | null = null;
      if (useBrazierLights) {
        light = new PointLight(palette.brazierColor, 1.15, 9, 2);
        light.name = `sanctuary_brazier_light_${String(i)}`;
        light.position.set(coord.x, coord.y + 0.85, coord.z);
        scene.add(light);
      }
      return { bronzeRingMesh, flameMesh, light };
    });

    this.columnInstanced = new Map(
      COLUMN_PARTS.map((part) => [
        part,
        mkInstanced(
          new BufferGeometry(),
          mats.reefSolid,
          MAX_COLONNADE_COLUMNS,
          false,
          true,
          part === "shaft"
            ? "instanced_cathedral_columns"
            : `instanced_column_${part}s`,
        ),
      ]),
    );
    const archesMesh = new Mesh(new BufferGeometry(), mats.reefSolid);
    archesMesh.name = "cathedral_arches";
    archesMesh.frustumCulled = false;
    scene.add(archesMesh);
    this.archesMesh = archesMesh;
    this.planktonInstanced = mkInstanced(
      new SphereGeometry(1, 12, 8),
      mats.planktonGlow,
      MAX_PLANKTON_MOTES,
      false,
      false,
      "instanced_plankton_motes",
    );
    this.mantaInstanced = mkInstanced(
      createMantaGeometry(),
      mats.mantaGlide,
      MAX_MANTA_INSTANCES,
      false,
      false,
      "instanced_manta_rays",
    );
    this.fishInstanced = mkInstanced(
      createReefFishGeometry(),
      mats.fishSwim,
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
    canopyMesh.position.set(0, SURFACE_HEIGHT, 0);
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

  /** `realSec` is the time since the last picture. Shots run slower than that. */
  private drawFrame(frame: RenderFrame, realSec: number): void {
    const dtSec = realSec * (frame.actionShot?.timeScale ?? 1);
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
    const { levelId, tick } = frame.currState;
    if (levelId !== this.vfxState.levelId || tick < this.vfxState.lastTick) {
      // A new Level, or a jump back in time: the old waves never happened here.
      this.calmWater();
      for (const { bubbleRefs } of this.bubblePool.values()) {
        if (bubbleRefs !== null) {
          bubbleRefs.rings.entityId = null;
        }
      }
    }
    this.dive = advanceDive(
      this.dive,
      frame,
      realSec,
      this.options.reducedMotion,
    );
    backend.setDive?.(this.dive.curtain);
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
    this.materials?.setReefPulses(plan.reefPulses);
    this.stirWater(plan, frame.events, dtSec);
    this.spreadLight(plan);
    if (this.mirror.paint(planMirroredBodies(plan))) {
      this.materials?.setFloorMirror(this.mirror.texels);
    }
    const braziers = planSanctuaryBraziers(
      palette,
      plan.lamps,
      plan.brazierCelebrationSec,
      plan.celebrationActive,
      plan.elapsedSec,
      plan.suppressMotion,
    );
    this.syncEnvironmentInstances(plan, palette, braziers);
    this.syncCathedralReactivity(scene, plan, palette, preset, braziers);
    this.syncCaldera(scene, plan, preset);
    this.syncBubbles(plan, preset, dtSec);
    // Nobody aims in a shot.
    this.syncPushPath(frame.actionShot === undefined ? plan.pushPath : null);
    this.syncPip(plan.pip, plan, preset, dtSec);
    this.syncGhost(plan.ghost, dtSec, plan.suppressMotion);
    this.syncEnemies(plan.enemies, plan, preset, dtSec);
    this.syncInkTraps(plan);
    this.syncDrifters(plan);
    this.syncActorContactShadows(plan);
    this.syncBossAndTentacles(plan, preset, dtSec);
    this.syncArcadeVfx(plan);
    this.syncDynamicLights(plan, preset);

    const aspect = this.getViewportAspect();
    const pose = this.applyCameraPose(aspect);
    backend.setWaterBends?.(
      pose === null ? [] : planWaterBends(plan.reefPulses, pose, aspect),
    );
    const focus = this.cameraState.shot?.focus;
    backend.render(
      focus === undefined || pose === null
        ? undefined
        : viewDistance(focus, pose),
    );
  }

  /** Let everything that moves in the Arena leave a wake in the light on the floor. */
  private stirWater(
    plan: ModernScenePlan,
    events: RenderFrame["events"],
    dtSec: number,
  ): void {
    if (plan.suppressMotion) {
      this.calmWater();
    } else if (
      this.ripples.advance(
        planRippleMovers(plan),
        planRippleSplashes(events),
        dtSec,
      )
    ) {
      this.materials?.setRipples(this.ripples.texels);
    }
  }

  private spreadLight(plan: ModernScenePlan): void {
    const sources = planGlowSources(plan);
    if (this.stoneGlow.paint(sources)) {
      this.materials?.setStoneGlow(this.stoneGlow.texels);
    }
    if (this.pearlGlow.paint(sources.filter((s) => s.stoneOnly !== true))) {
      this.materials?.setPearlGlow(this.pearlGlow.texels);
    }
  }

  private calmWater(): void {
    if (this.ripples.reset()) {
      this.materials?.setRipples(this.ripples.texels);
    }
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

  private applyCameraPose(aspect: number): CameraPose | null {
    if (this.camera === null) {
      return null;
    }
    const pose = computeCameraPose(
      this.cameraState,
      aspect,
      this.options.reducedMotion,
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
    this.materials?.setCameraRayTargets(
      pose.position,
      // Nothing fades in a shot: Pip is not what it is about.
      this.cameraState.shot === null
        ? (this.lastPipPos ?? pose.lookAt)
        : pose.position,
    );
    this.aimSunlight(pose);
    return pose;
  }

  /**
   * Turn a Bubble by as much as it has moved since the last frame, so it rolls. Returns its
   * orientation, which stays when it comes to rest.
   */
  private rollBubble(
    bubble: PlannedBubble3d,
    suppressMotion: boolean,
  ): Quaternion {
    let roll = this.bubbleRolls.get(bubble.entityId);
    if (roll === undefined) {
      // Every pearl starts with its own side up.
      const turn = bubble.entityId * 2.39996;
      roll = {
        x: bubble.x,
        z: bubble.z,
        turn: new Quaternion().setFromEuler(
          new Euler(
            Math.sin(turn * 1.7) * 0.7,
            turn,
            Math.cos(turn * 1.3) * 0.7,
          ),
        ),
      };
      this.bubbleRolls.set(bubble.entityId, roll);
    }
    const dx = bubble.x - roll.x;
    const dz = bubble.z - roll.z;
    const distance = Math.hypot(dx, dz);
    roll.x = bubble.x;
    roll.z = bubble.z;
    // Anything farther than two tiles is a jump, not a roll.
    if (distance > 1e-5 && distance < 2 && !suppressMotion) {
      this.rollAxis.set(dz / distance, 0, -dx / distance);
      this.rollStep.setFromAxisAngle(this.rollAxis, distance / BUBBLE_RADIUS);
      roll.turn.premultiply(this.rollStep).normalize();
    }
    return roll.turn;
  }

  /** Swing an actor round to its new heading instead of snapping it there. */
  private easeHeading(
    actor: number | "pip" | "ghost",
    yaw: number,
    dtSec: number,
    suppressMotion: boolean,
  ): number {
    const from = this.headings.get(actor);
    const next =
      from === undefined || suppressMotion ? yaw : turnToward(from, yaw, dtSec);
    this.headings.set(actor, next);
    return next;
  }

  /** Keep the bright window in the surface ahead of the viewer and the shafts facing them. */
  private aimSunlight(pose: CameraPose): void {
    const dx = pose.lookAt.x - pose.position.x;
    const dz = pose.lookAt.z - pose.position.z;
    const length = Math.hypot(dx, dz) || 1;
    const ahead = { x: dx / length, z: dz / length };
    this.canopyMesh?.position.set(
      pose.position.x + ahead.x * SURFACE_WINDOW_DISTANCE,
      SURFACE_HEIGHT,
      pose.position.z + ahead.z * SURFACE_WINDOW_DISTANCE,
    );
    const { godRays } = planCathedralEnvironment(this.activeTheme);
    for (const [i, mesh] of this.godRayMeshes.entries()) {
      const ray = godRays[i];
      if (ray !== undefined) {
        const { yaw, lean, opening } = aimGodRay(ray, pose.position, ahead);
        mesh.rotation.set(0, yaw, -lean);
        mesh.scale.set(Math.max(0.001, ray.width * opening), ray.height, 1);
      }
    }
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
      this.water?.setPalette(palette);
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
    const mats = this.materials;
    if (this.sunLight !== null && mats !== null) {
      if (this.sunLight.shadow.mapSize.width !== preset.shadowMapSize) {
        // Replace the light instead of resizing its shadow map. Three.js draws a shadow once
        // per animation frame, so a second draw in that frame skips the resize but still
        // binds the old texture, and static meshes keep it after it is destroyed.
        const previous = this.sunLight;
        this.sunLight = createSunLight(preset.shadowMapSize, mats.sunlight);
        scene.add(this.sunLight);
        previous.removeFromParent();
        previous.dispose();
      }
      if (this.reefLitBy !== this.sunLight) {
        this.bindReefLights(mats);
      }
      this.sunLight.color.set(palette.sunColor);
      this.sunLight.intensity = palette.sunIntensity;
      this.sunLight.castShadow = preset.shadowsEnabled;
      mats.setSunlight(this.sunLight.color, palette.sunIntensity, SUN_POSITION);
    }
    if (this.rimLight !== null) {
      this.rimLight.color.set(palette.rimLightColor);
      this.rimLight.intensity = palette.rimLightIntensity;
    }
  }

  private bindReefLights(mats: SharedTslMaterials): void {
    // The lamps and blasts of the Arena hardly reach the reef, but every light costs
    // time on every pixel it covers.
    this.reefLitBy = this.sunLight;
    const reefLights = lights(
      [this.hemiLight, this.sunLight, this.rimLight].filter(
        (light) => light !== null,
      ),
    );
    for (const material of [
      mats.reefSolid,
      mats.reefFlora,
      mats.seabedSand,
      mats.mantaGlide,
      mats.fishSwim,
    ]) {
      material.lightsNode = reefLights;
      material.needsUpdate = true;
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

  /** Everything small that flies or floats, sorted into one instanced mesh per shape. */
  private syncParticles(
    plan: ModernScenePlan,
    braziers: ReturnType<typeof planSanctuaryBraziers>,
  ): void {
    const meshes = this.particleInstanced;
    if (meshes === null) {
      return;
    }
    const counts: Record<ParticleShape, number> = {
      bead: 0,
      ember: 0,
      star: 0,
      shard: 0,
    };
    const add = (
      shape: ParticleShape,
      at: { readonly x: number; readonly y: number; readonly z: number },
      scale: number,
      color: string,
      turn = 0,
    ): void => {
      const mesh = meshes[shape];
      const index = counts[shape];
      if (index >= mesh.instanceMatrix.count) {
        return;
      }
      counts[shape] = index + 1;
      this.setInstanceTransform(
        mesh,
        index,
        at.x,
        at.y,
        at.z,
        turn * 0.6,
        turn,
        turn * 0.35,
        scale,
        scale,
        scale,
        color,
      );
    };
    for (const p of plan.particles) {
      add(p.shape ?? "bead", p, p.scale, p.color, p.turn);
    }
    for (const bubble of plan.ambientBubbles) {
      add(
        "bead",
        bubble,
        bubble.radius * 1.4,
        MODERN_ENTITY_COLORS.bubbleClear,
      );
    }
    for (const bubble of planBrazierCelebrationBubbles(
      braziers,
      plan.elapsedSec,
      plan.suppressMotion,
    )) {
      add("bead", bubble, bubble.scale, "#74F2FF");
    }
    for (const shape of PARTICLE_SHAPES) {
      this.commitInstances(meshes[shape], counts[shape]);
    }
  }

  private commitInstances(inst: InstancedMesh, count: number): void {
    inst.count = count;
    inst.visible = count > 0;
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor !== null) {
      inst.instanceColor.needsUpdate = true;
    }
  }

  /** Rebuild the reef for a biome or quality. Balanced only shows what stands close by. */
  private syncReef(palette: ModernThemePalette, isHigh: boolean): void {
    const { scene, materials } = this;
    if (scene === null || materials === null) {
      return;
    }
    for (const inst of this.reefInstanced) {
      inst.removeFromParent();
      inst.geometry.dispose();
      inst.dispose();
    }
    this.reefInstanced = [];
    const props = planReef(palette.theme);
    const plant = (
      kind: ReefPropKind,
      items: readonly PlannedReefProp[],
      detail: ReefDetail,
      castShadow: boolean,
    ): void => {
      if (items.length === 0) return;
      const inst = new InstancedMesh(
        createReefPropGeometry(kind, detail),
        FLORA_KINDS.has(kind) ? materials.reefFlora : materials.reefSolid,
        items.length,
      );
      inst.name = `instanced_reef_${kind}_${detail}`;
      inst.frustumCulled = false;
      inst.castShadow = castShadow;
      inst.receiveShadow = true;
      for (const [i, item] of items.entries()) {
        this.setInstanceTransform(
          inst,
          i,
          item.x,
          item.y,
          item.z,
          0,
          item.yaw,
          0,
          item.scale,
          item.scale * item.stretch,
          item.scale,
          item.tint,
        );
      }
      this.commitInstances(inst, items.length);
      scene.add(inst);
      this.reefInstanced.push(inst);
    };
    for (const kind of REEF_PROP_KINDS) {
      const close = props[kind].filter(
        ({ x, z }) => distanceFromTerrace(x, z) < CLOSE_REEF,
      );
      plant(kind, close, isHigh ? "full" : "light", isHigh);
      if (isHigh) {
        // Out here the water blurs detail, and the shadow map has ended.
        const far = props[kind].filter((prop) => !close.includes(prop));
        plant(kind, far, "light", false);
      }
    }
  }

  /** Seabed and terrace shadows in the detail of the quality preset. */
  private buildScenery(isHigh: boolean): void {
    if (this.seabedMesh !== null) {
      this.seabedMesh.geometry.dispose();
      this.seabedMesh.geometry = createSeabedGeometry(isHigh ? 150 : 72);
    }
    if (this.terraceInstanced !== null) {
      this.terraceInstanced.castShadow = isHigh;
    }
  }

  /** Column geometries for the given biome ruin architecture and quality preset. */
  private buildColumnGeometries(
    architecture: RuinArchitecture,
    isHigh: boolean,
  ): void {
    const detail: ReefDetail = isHigh ? "full" : "light";
    const columns: Readonly<Record<ColumnPart, BufferGeometry>> = {
      base: createColumnBaseGeometry(detail, architecture),
      shaft: createColumnShaftGeometry(detail, architecture),
      capital: createColumnCapitalGeometry(detail, architecture),
      stump: createColumnStumpGeometry(detail, architecture),
    };
    for (const [part, inst] of this.columnInstanced) {
      inst.geometry.dispose();
      inst.geometry = columns[part];
    }
  }

  private syncCathedralBiome(
    palette: ModernThemePalette,
    preset: ReturnType<typeof resolveQualityPreset>,
  ): void {
    const isHigh = preset.quality === "high";
    const qualityChanged = this.activeCathedralQuality !== preset.quality;
    if (qualityChanged) {
      this.buildScenery(isHigh);
    }
    const architecture = getRuinArchitecture(palette.theme);
    if (qualityChanged || this.activeRuinArchitecture !== architecture) {
      this.buildColumnGeometries(architecture, isHigh);
    }
    this.activeCathedralQuality = preset.quality;
    this.activeRuinArchitecture = architecture;
    const layout = planCathedralEnvironment(palette.theme);

    const columns = layout.columns
      .filter((c) => isHigh || Math.hypot(c.x, c.z) <= 18.5)
      .slice(0, MAX_COLONNADE_COLUMNS);
    const writeColumns = (
      part: ColumnPart,
      items: readonly PlannedColumn3d[],
      height: (column: PlannedColumn3d) => number,
      scaleY: (column: PlannedColumn3d) => number,
    ): void => {
      const inst = this.columnInstanced.get(part);
      if (inst === undefined) return;
      for (const [i, c] of items.entries()) {
        this.setInstanceTransform(
          inst,
          i,
          c.x,
          c.yBase + height(c),
          c.z,
          0,
          c.yaw,
          0,
          c.radius,
          scaleY(c),
          c.radius,
          palette.colonnadeColor,
        );
      }
      this.commitInstances(inst, items.length);
    };
    const foot = (c: PlannedColumn3d): number => c.radius;
    const isWhole = (c: PlannedColumn3d): boolean => !c.isBroken;
    writeColumns("base", columns, () => 0, foot);
    writeColumns("shaft", columns, foot, (c) => c.height - c.radius);
    writeColumns("capital", columns.filter(isWhole), (c) => c.height, foot);
    writeColumns(
      "stump",
      columns.filter((c) => c.isBroken),
      (c) => c.height,
      foot,
    );

    if (this.archesMesh !== null) {
      this.archesMesh.geometry.dispose();
      this.archesMesh.geometry = createArchesGeometry(
        layout.arches.filter((a) => isHigh || Math.hypot(a.x, a.z) <= 18.5),
        palette.colonnadeColor,
        architecture,
      );
    }

    if (this.terraceInstanced !== null) {
      this.setInstanceTransform(
        this.terraceInstanced,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        1,
        1,
        1,
        palette.colonnadeColor,
      );
      this.commitInstances(this.terraceInstanced, 1);
    }
    if (this.pedestalInstanced !== null) {
      for (const [i, { x, y, z }] of SANCTUARY_BRAZIER_COORDS.entries()) {
        this.setInstanceTransform(
          this.pedestalInstanced,
          i,
          x,
          y,
          z,
          0,
          0,
          0,
          1,
          1,
          1,
          palette.colonnadeColor,
        );
      }
      this.commitInstances(
        this.pedestalInstanced,
        SANCTUARY_BRAZIER_COORDS.length,
      );
    }

    this.syncReef(palette, isHigh);

    for (let i = 0; i < this.godRayMeshes.length; i += 1) {
      const ray = this.godRayMeshes[i];
      const spec = layout.godRays[i];
      if (ray === undefined) continue;
      if (spec === undefined) {
        ray.visible = false;
        continue;
      }
      ray.position.set(spec.x, spec.y, spec.z);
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
      rig.flameMesh.material.color.set(spec.flameColor);
      rig.flameMesh.material.emissive.set(spec.flameColor);
      rig.flameMesh.material.emissiveIntensity = spec.glow;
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
          palette.waterDeep,
        );
      }
      this.mantaInstanced.count = count;
      this.mantaInstanced.instanceMatrix.needsUpdate = true;
      if (this.mantaInstanced.instanceColor !== null) {
        this.mantaInstanced.instanceColor.needsUpdate = true;
      }
    }

    if (this.fishInstanced !== null) {
      const schoolTints = palette.reefTints;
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
          schoolTints[f.school % schoolTints.length] ?? palette.canopyColor,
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
      const count = Math.min(plan.puffs.length, MAX_EXPLOSION_INSTANCES);
      for (let i = 0; i < count; i += 1) {
        const puff = plan.puffs[i];
        if (puff === undefined) continue;
        this.setInstanceTransform(
          this.explosionInstanced,
          i,
          puff.x,
          puff.y,
          puff.z,
          0,
          puff.seed,
          0,
          puff.scale,
          puff.scale,
          puff.scale,
        );
        this.puffState?.setXYZ(i, puff.heat, puff.erosion, puff.seed);
      }
      this.commitInstances(this.explosionInstanced, count);
      if (this.puffState !== null) {
        this.puffState.needsUpdate = true;
      }
    }

    this.syncParticles(plan, braziers);
  }

  private acquirePoolEntry(
    pool: Map<number, PooledEntityEntry>,
    id: number,
    modelId: ModelId,
    mode: "none" | "bubble" | "enemy" = "none",
  ): PooledEntityEntry {
    const existing = pool.get(id);
    if (existing !== undefined) {
      if (existing.modelId === modelId) {
        existing.instance.root.visible = true;
        return existing;
      }
      this.parkPoolEntry(existing);
    }

    const parked = this.parkedEntries.get(modelId)?.pop();
    if (parked !== undefined) {
      parked.instance.root.visible = true;
      pool.set(id, parked);
      return parked;
    }

    const instance = this.modelRegistry.createInstance(modelId);
    let extraRing: Mesh | null = null;
    let extraGeo: BufferGeometry | null = null;
    let extraMat: Material | null = null;
    let trappedBubble: Mesh | null = null;
    let trappedBubbleGeo: BufferGeometry | null = null;
    let bubbleRefs: PooledBubbleRefs | null = null;
    let enemyRefs: PooledEnemyRefs | null = null;
    const clonedMaterials: Material[] = [];

    if (mode !== "none") {
      extraGeo = new TorusGeometry(0.41, 0.032, 6, 18);
      extraMat = new MeshBasicMaterial({ color: "#ffffff", transparent: true });
      extraRing = new Mesh(extraGeo, extraMat);
      extraRing.rotation.x = Math.PI / 2;
      extraRing.position.y = 0.06;
      extraRing.visible = false;
      instance.root.add(extraRing);

      const bronzeMaterialSet = new Set<MeshStandardMaterial>();
      const coralMaterialSet = new Set<MeshStandardMaterial>();
      const volcanicMaterialSet = new Set<MeshStandardMaterial>();
      const chromatophoreMaterialSet = new Set<MeshStandardMaterial>();
      const squidMantleMaterialSet = new Set<MeshStandardMaterial>();
      const gossamerFins: Object3D[] = [];
      const clonedMatBySource = new Map<
        MeshStandardMaterial,
        MeshStandardMaterial
      >();
      const cloneEntryMat = (
        src: MeshStandardMaterial,
      ): MeshStandardMaterial => {
        const existingClone = clonedMatBySource.get(src);
        if (existingClone !== undefined) {
          return existingClone;
        }
        const copy = src.clone();
        clonedMatBySource.set(src, copy);
        clonedMaterials.push(copy);
        return copy;
      };

      instance.root.traverse((obj) => {
        if (!(obj instanceof Mesh)) {
          return;
        }
        if (obj.userData.gossamerFin === true) {
          gossamerFins.push(obj);
        }
        const toy = obj.userData.toyMaterial as ToyMaterial | undefined;
        if (toy !== undefined && this.materials !== null) {
          obj.material = this.materials[toy];
          return;
        }
        if (obj.material instanceof MeshStandardMaterial) {
          const needsClone =
            obj.userData.bronzeMap === true ||
            obj.userData.coralNormalMap === true ||
            obj.userData.volcanicMap === true ||
            obj.userData.chromatophore === true ||
            obj.userData.squidMantle === true ||
            obj.name === "jewel_aura";
          const mat = needsClone ? cloneEntryMat(obj.material) : obj.material;
          if (mat !== obj.material) {
            obj.material = mat;
          }
          if (obj.userData.bronzeMap === true) {
            bronzeMaterialSet.add(mat);
          }
          if (obj.userData.coralNormalMap === true) {
            coralMaterialSet.add(mat);
          }
          if (obj.userData.volcanicMap === true) {
            volcanicMaterialSet.add(mat);
          }
          if (obj.userData.chromatophore === true) {
            chromatophoreMaterialSet.add(mat);
          }
          if (obj.userData.squidMantle === true) {
            squidMantleMaterialSet.add(mat);
          }
          this.lightCharacter(mat);
        }
      });

      const clonedFinMat =
        mode === "enemy" && gossamerFins.length > 0 && this.materials !== null
          ? this.materials.finGossamerSss.clone()
          : null;
      if (clonedFinMat !== null) {
        clonedMaterials.push(clonedFinMat);
        const detachedFins = new Set<Material>();
        for (const fin of gossamerFins) {
          if (fin instanceof Mesh) {
            for (const m of [fin.material as Material | Material[]].flat()) {
              if (m !== clonedFinMat) {
                detachedFins.add(m);
              }
            }
            fin.material = clonedFinMat;
          }
        }
        for (const m of detachedFins) {
          m.dispose();
        }
      }

      if (mode === "bubble") {
        const shellObj = instance.root.getObjectByName("bubble_shell");
        const jewelCoreObj = instance.root.getObjectByName("jewel_core");
        const jewelAuraObj = instance.root.getObjectByName("jewel_aura");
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
          mineHull: instance.root.getObjectByName("mine_hull"),
          mineSpark: instance.root.getObjectByName("mine_spark"),
          mineSuperRing: instance.root.getObjectByName("mine_super_ring"),
          rings: { entityId: null },
          appliedBronze: null,
        };
      } else {
        const spinesObj = instance.root.getObjectByName("urchin_spines");
        const jellyBellObj = instance.root.getObjectByName("jelly_bell");
        const jellyNucObj = instance.root.getObjectByName("jelly_nucleus");
        trappedBubbleGeo = new SphereGeometry(0.42, 20, 12);
        trappedBubble = new Mesh(
          trappedBubbleGeo,
          this.materials?.trappedShell ?? extraMat,
        );
        trappedBubble.name = "enemy_trapped_bubble";
        trappedBubble.position.y = 0.42;
        trappedBubble.castShadow = false;
        trappedBubble.receiveShadow = false;
        trappedBubble.visible = false;
        instance.root.add(trappedBubble);

        enemyRefs = {
          gossamerFins,
          urchinSpines: spinesObj instanceof Mesh ? spinesObj : null,
          chromatophoreMaterials: [...chromatophoreMaterialSet],
          squidMantleMaterials: [...squidMantleMaterialSet],
          bronzeMaterials: [...bronzeMaterialSet],
          coralMaterials: [...coralMaterialSet],
          volcanicMaterials: [...volcanicMaterialSet],
          crabClawLeft: instance.root.getObjectByName("crab_claw_left"),
          crabClawRight: instance.root.getObjectByName("crab_claw_right"),
          jellyBell: jellyBellObj instanceof Mesh ? jellyBellObj : null,
          jellyNucleus: jellyNucObj instanceof Mesh ? jellyNucObj : null,
          appliedChromatophore: false,
          appliedBronze: null,
          appliedCoral: null,
          appliedVolcanic: null,
        };
      }
    }

    const mixer =
      instance.clips.length > 0
        ? new ModelAnimationController(instance.root, instance.clips)
        : null;

    this.scene?.add(instance.root);
    const entry: PooledEntityEntry = {
      instance,
      modelId,
      extraRing,
      extraGeo,
      extraMat,
      trappedBubble,
      trappedBubbleGeo,
      bubbleRefs,
      enemyRefs,
      clonedMaterials,
      mixer,
    };
    pool.set(id, entry);
    return entry;
  }

  private parkPoolEntry(entry: PooledEntityEntry): void {
    entry.instance.root.visible = false;
    if (entry.extraRing !== null) {
      entry.extraRing.visible = false;
    }
    if (entry.trappedBubble !== null) {
      entry.trappedBubble.visible = false;
    }
    if (entry.instance.subGroups.telegraph !== null) {
      entry.instance.subGroups.telegraph.visible = false;
    }
    const bucket = this.parkedEntries.get(entry.modelId);
    if (bucket !== undefined) {
      if (bucket.length < MAX_PARKED_PER_MODEL) {
        bucket.push(entry);
        return;
      }
    } else {
      this.parkedEntries.set(entry.modelId, [entry]);
      return;
    }
    this.disposePoolEntry(entry);
  }

  private disposePoolEntry(entry: PooledEntityEntry): void {
    entry.mixer?.dispose();
    entry.instance.dispose();
    for (const mat of entry.clonedMaterials) {
      mat.dispose();
    }
    entry.extraGeo?.dispose();
    entry.extraMat?.dispose();
    entry.trappedBubbleGeo?.dispose();
  }

  private pruneUnusedPool(
    pool: Map<number, PooledEntityEntry>,
    activeIds: ReadonlySet<number>,
  ): void {
    for (const [id, entry] of pool.entries()) {
      if (!activeIds.has(id)) {
        this.parkPoolEntry(entry);
        pool.delete(id);
      }
    }
  }

  private burnFuse(
    b: PlannedBubble3d,
    { mineHull, mineSpark, mineSuperRing }: PooledBubbleRefs,
    plan: ModernScenePlan,
  ): void {
    if (b.modelId !== "dynamite_std" && b.modelId !== "dynamite_super") {
      return;
    }
    const seconds = plan.suppressMotion ? 0 : plan.elapsedSec;
    if (mineHull !== undefined) {
      mineHull.userData.burnt = b.fuseUrgency;
    }
    if (mineSpark !== undefined) {
      mineSpark.visible = b.fuseLit;
    }
    if (mineSpark !== undefined && isToy(mineSpark)) {
      mineSparkPoint(b.modelId, b.fuseUrgency, mineSpark.position);
      // Uneven steps make it crackle instead of spin.
      const crackle = Math.floor(seconds * 24);
      mineSpark.rotation.set(crackle * 1.7, crackle * 2.3, 0);
      mineSpark.scale.setScalar(
        0.9 +
          b.fuseFinalUrgency * 0.5 +
          (plan.suppressMotion ? 0 : 0.28 * Math.sin(crackle * 2.6)),
      );
    }
    if (mineSuperRing !== undefined && isToy(mineSuperRing)) {
      mineSuperRing.rotation.set(
        Math.sin(seconds * 1.3) * 0.16,
        0,
        Math.cos(seconds * 1.3) * 0.16,
      );
    }
  }

  /** A ring flies off with each bounce, and comes back once the Bubble rests. */
  private turnBounceRings(
    b: PlannedBubble3d,
    { bouncePips, rings }: PooledBubbleRefs,
    limbs: Object3D | null,
    plan: ModernScenePlan,
    dtSec: number,
  ): void {
    const isNew = rings.entityId !== b.entityId;
    rings.entityId = b.entityId;
    for (const [i, ring] of bouncePips.entries()) {
      if (ring === undefined) {
        continue;
      }
      const goal = i < b.bouncePipCount ? 0 : 1;
      const was: unknown = ring.userData.loose;
      const step = dtSec / RING_FLIGHT_SEC;
      const loose =
        isNew || plan.suppressMotion || typeof was !== "number"
          ? goal
          : was + Math.max(-step, Math.min(step, goal - was));
      ring.userData.loose = loose;
      // One that flies off keeps the colour it had.
      ring.userData.tier = goal === 0 ? b.bouncePipCount : i + 1;
      if (isToy(ring)) {
        ring.visible = loose < 1;
        ring.scale.setScalar(1 + loose * RING_FLIGHT);
      } else {
        ring.visible = goal === 0;
      }
    }
    if (limbs !== null && b.bouncePipCount !== 0 && !plan.suppressMotion) {
      limbs.rotation.y += dtSec * (b.isSliding ? 4.2 : 0.7);
    }
  }

  /** Show where the Bubble in front of Pip goes, and which Jewels fuse when it gets there. */
  private syncPushPath(path: PushPath | null): void {
    const { aimThreadMesh, aimRipples } = this;
    if (aimThreadMesh === null || aimRipples === null) {
      return;
    }
    aimThreadMesh.visible = path !== null;
    aimRipples.count = 0;
    if (path === null) {
      return;
    }
    const fuses = path.fusion.length > 0;
    this.materials?.setAimTint(
      fuses ? "fusion" : path.bounces ? "bounce" : "plain",
    );
    this.aimRibbon?.lay(path);
    for (const tile of fuses ? path.fusion : path.out.slice(-1)) {
      const { x, y, z } = arenaTileToWorld(tile.x, tile.y, 0.034);
      const scale = fuses ? 1.25 : 1;
      this.dummyMatrix.makeScale(scale, 1, scale).setPosition(x, y, z);
      aimRipples.setMatrixAt(aimRipples.count, this.dummyMatrix);
      aimRipples.count += 1;
    }
    aimRipples.instanceMatrix.needsUpdate = true;
  }

  private getCausticPuddleTint(b: PlannedBubble3d): string {
    if (b.modelId === "jewel") {
      return "#8EFFEA";
    }
    if (b.modelId === "dynamite_std" || b.modelId === "dynamite_super") {
      return b.fuseLit ? "#FFAE78" : "#8FA0B4";
    }
    // A pearl lets no light through, so it only darkens the floor under it.
    return "#08141E";
  }

  private syncBubbles(
    plan: ModernScenePlan,
    preset: ReturnType<typeof resolveQualityPreset>,
    dtSec: number,
  ): void {
    const activeIds = new Set<number>();
    const seenIds = new Set<number>();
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

      seenIds.add(b.entityId);
      const roll = this.rollBubble(b, plan.suppressMotion);
      if (
        b.modelId === "bubble_clear" &&
        this.restingClearBubbleInstanced !== null &&
        clearInstCount < MAX_BUBBLE_INSTANCES
      ) {
        this.dummyPos.set(b.x, b.y, b.z);
        this.dummyQuat.setFromAxisAngle(Y_AXIS, b.yaw);
        this.dummyScale.set(b.scaleX, b.scaleY, b.scaleZ);
        this.dummyMatrix.compose(
          this.dummyPos,
          this.dummyQuat,
          this.dummyScale,
        );
        if (b.yaw !== 0) {
          this.rollMatrix.makeRotationY(-b.yaw);
          this.dummyMatrix.multiply(this.rollMatrix);
        }
        this.rollMatrix
          .makeRotationFromQuaternion(roll)
          .setPosition(0, BUBBLE_RADIUS, 0);
        this.dummyMatrix.multiply(this.rollMatrix);
        this.rollMatrix.makeTranslation(0, -BUBBLE_RADIUS, 0);
        this.dummyMatrix.multiply(this.rollMatrix);
        this.restingClearBubbleInstanced.setMatrixAt(
          clearInstCount,
          this.dummyMatrix,
        );
        clearInstCount += 1;
        continue;
      }

      activeIds.add(b.entityId);
      const entry = this.acquirePoolEntry(
        this.bubblePool,
        b.entityId,
        b.modelId,
        "bubble",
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
        if (b.modelId.startsWith("bubble_")) {
          refs.shell.quaternion.copy(roll);
        }
      }

      if (tex !== null && refs !== null && refs.bronzeMaterials.length > 0) {
        const wantBronze = isHigh;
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

      if (refs !== null) {
        this.burnFuse(b, refs, plan);
        this.turnBounceRings(b, refs, subGroups.limbs, plan, dtSec);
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
    for (const id of this.bubbleRolls.keys()) {
      if (!seenIds.has(id)) {
        this.bubbleRolls.delete(id);
      }
    }
  }

  private syncCaldera(
    scene: Scene,
    plan: ModernScenePlan,
    preset: ReturnType<typeof resolveQualityPreset>,
  ): void {
    const center = plan.calderaCenter;
    const active = center !== null;
    const isHigh = preset.quality === "high";

    if (this.calderaRiftMesh !== null) {
      this.calderaRiftMesh.visible = active;
      if (center !== null) {
        this.calderaRiftMesh.position.set(center.x, -0.032, center.z);
      }
    }
    if (this.calderaRimMesh !== null) {
      this.calderaRimMesh.visible = active;
      if (center !== null) {
        this.calderaRimMesh.position.set(center.x, 0, center.z);
      }
    }
    if (
      this.calderaMat !== null &&
      this.proceduralTextures !== null &&
      this.appliedCalderaHigh !== isHigh
    ) {
      this.appliedCalderaHigh = isHigh;
      const basalt = this.proceduralTextures.volcanicBasalt;
      this.calderaMat.normalMap = isHigh ? basalt.normalMap : null;
      this.calderaMat.roughnessMap = isHigh ? basalt.roughnessMap : null;
      this.calderaMat.emissiveMap = basalt.emissiveMap;
      this.calderaMat.needsUpdate = true;
    }

    if (center !== null && isHigh) {
      if (this.calderaUnderLight === null) {
        const light = new PointLight("#FF5A1F", 4.2, 9.5, 1.7);
        light.name = "kraken_caldera_underlight";
        scene.add(light);
        this.calderaUnderLight = light;
      }
      const pulse = plan.suppressMotion
        ? 4.2
        : 3.9 + 0.65 * Math.sin(plan.elapsedSec * 4.2);
      this.calderaUnderLight.intensity = pulse;
      this.calderaUnderLight.position.set(center.x, 0.42, center.z);
    } else if (this.calderaUnderLight !== null) {
      this.calderaUnderLight.removeFromParent();
      this.calderaUnderLight.dispose();
      this.calderaUnderLight = null;
    }
  }

  private syncActorContactShadows(plan: ModernScenePlan): void {
    const inst = this.actorContactShadowInstanced;
    if (inst === null) {
      return;
    }
    let count = 0;
    const addShadow = (x: number, z: number, scale: number): void => {
      if (count >= MAX_ACTOR_SHADOWS) return;
      this.setInstanceTransform(
        inst,
        count,
        x,
        0.012,
        z,
        0,
        0,
        0,
        scale,
        1,
        scale,
      );
      count += 1;
    };

    if (plan.pip.alpha > 0.05) {
      addShadow(plan.pip.x, plan.pip.z, 0.72 * plan.pip.scale);
    }
    for (const enemy of plan.enemies) {
      addShadow(enemy.x, enemy.z, (0.74 * enemy.scale) / (1 + enemy.y));
    }
    for (const drifter of plan.drifters) {
      addShadow(drifter.x, drifter.z, 0.64);
    }
    for (const tentacle of plan.tentacles) {
      addShadow(tentacle.x, tentacle.z, 0.78);
    }
    inst.count = count;
    inst.instanceMatrix.needsUpdate = true;
  }

  private syncPip(
    pip: PlannedPip3d,
    plan: ModernScenePlan,
    preset: ReturnType<typeof resolveQualityPreset>,
    dtSec: number,
  ): void {
    if (this.scene === null) {
      return;
    }
    if (this.pipInstance === null) {
      const inst = this.modelRegistry.createInstance("pip");
      this.scene.add(inst.root);
      this.pipInstance = inst;

      const bronzeSet = new Set<MeshStandardMaterial>();
      const alphaMap = new Map<
        MeshStandardMaterial | MeshStandardNodeMaterial,
        PipAlphaMaterialState
      >();
      const clonedMaterials: Material[] = [];
      const pipFinMaterial =
        this.materials !== null ? this.materials.finGossamerSss.clone() : null;
      if (pipFinMaterial !== null) {
        clonedMaterials.push(pipFinMaterial);
      }
      const clonedStdBySource = new Map<
        MeshStandardMaterial,
        MeshStandardMaterial
      >();
      const glintMaterials = new Map<MeshBasicMaterial, number>();
      const clonePipStdMat = (
        src: MeshStandardMaterial,
      ): MeshStandardMaterial => {
        const existingClone = clonedStdBySource.get(src);
        if (existingClone !== undefined) {
          return existingClone;
        }
        const copy = src.clone();
        clonedStdBySource.set(src, copy);
        clonedMaterials.push(copy);
        return copy;
      };

      const detachedSet = new Set<Material>();
      inst.root.traverse((obj) => {
        if (!(obj instanceof Mesh)) {
          return;
        }
        if (obj.userData.gossamerFin === true && pipFinMaterial !== null) {
          for (const m of [obj.material as Material | Material[]].flat()) {
            if (m !== pipFinMaterial) {
              detachedSet.add(m);
            }
          }
          obj.material = pipFinMaterial;
        }
        const rawMat: unknown = obj.material;
        let alphaMat: MeshStandardMaterial | MeshStandardNodeMaterial | null =
          null;
        if (rawMat instanceof MeshStandardMaterial) {
          alphaMat = clonePipStdMat(rawMat);
          if (alphaMat !== rawMat) {
            detachedSet.add(rawMat);
          }
          obj.material = alphaMat;
          this.lightCharacter(alphaMat);
          if (obj.userData.bronzeMap === true) {
            bronzeSet.add(alphaMat);
          }
        } else if (rawMat instanceof MeshStandardNodeMaterial) {
          alphaMat = rawMat;
        } else if (
          rawMat instanceof MeshBasicMaterial &&
          rawMat.userData.characterPart === "glint"
        ) {
          const glintMat = rawMat.clone();
          glintMat.transparent = true;
          clonedMaterials.push(glintMat);
          detachedSet.add(rawMat);
          glintMaterials.set(glintMat, rawMat.opacity);
          obj.material = glintMat;
        }
        if (alphaMat !== null && !alphaMap.has(alphaMat)) {
          // Keep Pip's materials in the transparent queue permanently so invuln blinking
          // never flips WebGPU's material cache key and evicts/recompiles pipelines.
          alphaMat.transparent = true;
          alphaMap.set(alphaMat, {
            mat: alphaMat,
            baseEmissiveHex: `#${alphaMat.emissive.getHexString()}`,
            baseEmissiveIntensity: alphaMat.emissiveIntensity,
            baseOpacity: alphaMat.opacity,
          });
        }
      });
      for (const m of detachedSet) {
        m.dispose();
      }
      this.pipRefs = {
        tailFin: inst.root.getObjectByName("pip_tail"),
        finLeft: inst.root.getObjectByName("pip_fin_left"),
        finRight: inst.root.getObjectByName("pip_fin_right"),
        dorsalFin: inst.root.getObjectByName("pip_dorsal_fin"),
        bronzeMaterials: [...bronzeSet],
        alphaMaterials: [...alphaMap.values()],
        glintMaterials,
        clonedMaterials,
        appliedBronze: null,
        mixer:
          inst.clips.length > 0
            ? new ModelAnimationController(inst.root, inst.clips)
            : null,
      };
    }

    const { root, subGroups, castModel } = this.pipInstance;
    const refs = this.pipRefs;
    const isHigh = preset.quality === "high";
    const tex = this.proceduralTextures;

    root.position.set(pip.x, pip.y, pip.z);
    if (castModel !== undefined) {
      root.rotation.set(
        0,
        this.easeHeading("pip", pip.yaw, dtSec, plan.suppressMotion),
        0,
      );
      root.scale.setScalar(pip.scale);
      castModel.pose(
        planPipCastPose(pip, plan.elapsedSec, plan.suppressMotion),
      );
    } else {
      if (pip.celebrating && !plan.suppressMotion) {
        root.rotation.set(
          Math.sin(plan.elapsedSec * 5) * 0.14,
          pip.yaw,
          plan.elapsedSec * Math.PI * 2.2,
        );
      } else if (pip.animState === "push" && !plan.suppressMotion) {
        root.rotation.set(0.14, pip.yaw, 0);
      } else {
        root.rotation.set(0, pip.yaw, 0);
      }

      if (pip.animState === "push" && !plan.suppressMotion) {
        root.scale.set(pip.scale * 1.1, pip.scale * 1.04, pip.scale * 0.94);
      } else {
        root.scale.setScalar(pip.scale);
      }
    }

    if (tex !== null && refs !== null && refs.appliedBronze !== isHigh) {
      refs.appliedBronze = isHigh;
      for (const mat of refs.bronzeMaterials) {
        mat.normalMap = isHigh ? tex.bronze.normalMap : null;
        mat.roughnessMap = isHigh ? tex.bronze.roughnessMap : null;
        mat.roughness = isHigh ? 1.0 : 0.32;
        mat.needsUpdate = true;
      }
    }

    if (refs !== null) {
      if (castModel === undefined) {
        const finFreq = pip.celebrating
          ? 18
          : pip.animState === "move"
            ? 13
            : 3.5;
        const finAmp = pip.celebrating
          ? 0.42
          : pip.animState === "move"
            ? 0.32
            : 0.1;
        const wave = plan.suppressMotion
          ? 0
          : Math.sin(pip.animPhase * finFreq) * finAmp;
        if (refs.tailFin !== undefined) {
          refs.tailFin.rotation.y = wave * 1.25;
        }
        if (refs.finLeft !== undefined) {
          refs.finLeft.rotation.z = wave;
        }
        if (refs.finRight !== undefined) {
          refs.finRight.rotation.z = -wave;
        }
        if (refs.dorsalFin !== undefined) {
          refs.dorsalFin.rotation.z = wave * 0.45;
        }
        if (subGroups.limbs !== null) {
          subGroups.limbs.rotation.z = pip.animState === "push" ? 0.18 : 0;
        }
      }
      for (const [mat, baseOpacity] of refs.glintMaterials) {
        mat.opacity = baseOpacity * pip.alpha;
      }
      for (const state of refs.alphaMaterials) {
        const targetOpacity = state.baseOpacity * pip.alpha;
        if (state.mat.opacity !== targetOpacity) {
          state.mat.opacity = targetOpacity;
        }
        if (pip.isInvisible) {
          state.mat.emissive.set(MODERN_ENTITY_COLORS.invisViolet);
          state.mat.emissiveIntensity = Math.max(
            0.35,
            state.baseEmissiveIntensity,
          );
        } else {
          state.mat.emissive.set(state.baseEmissiveHex);
          state.mat.emissiveIntensity = state.baseEmissiveIntensity;
        }
      }
      if (refs.mixer !== null) {
        const clipState: CanonicalAnimClipState =
          pip.animState === "dying"
            ? "hit"
            : pip.animState === "push"
              ? "telegraph"
              : pip.animState === "move"
                ? "move"
                : "idle";
        refs.mixer.update(clipState, dtSec, plan.suppressMotion);
      }
    }

    if (subGroups.telegraph !== null) {
      subGroups.telegraph.visible = pip.statusColor !== null;
    }
  }

  private syncGhost(
    ghost: PlannedGhost3d | null,
    dtSec: number,
    suppressMotion: boolean,
  ): void {
    const { ghostMesh, materials } = this;
    if (ghostMesh === null) {
      return;
    }
    ghostMesh.visible = ghost !== null;
    if (ghost === null) {
      this.headings.delete("ghost");
      return;
    }
    if (!suppressMotion) {
      this.ghostSwimPhase += dtSec * (ghost.moving ? 13 : 3.5);
    }
    ghostMesh.position.set(
      ghost.x,
      suppressMotion ? 0 : 0.04 + Math.sin(this.ghostSwimPhase * 0.4) * 0.03,
      ghost.z,
    );
    ghostMesh.rotation.y = this.easeHeading(
      "ghost",
      ghost.yaw,
      dtSec,
      suppressMotion,
    );
    materials?.setGhost(
      ghost.opacity,
      suppressMotion ? 0 : ghost.moving ? 0.1 : 0.03,
      this.ghostSwimPhase,
      ghost.byAgent,
    );
  }

  private syncEnemies(
    enemies: readonly PlannedEnemy3d[],
    plan: ModernScenePlan,
    preset: ReturnType<typeof resolveQualityPreset>,
    dtSec: number,
  ): void {
    const activeIds = new Set<number>();
    const mats = this.materials;
    const tex = this.proceduralTextures;
    const isHigh = preset.quality === "high";

    for (const enemy of enemies) {
      activeIds.add(enemy.entityId);
      const entry = this.acquirePoolEntry(
        this.enemyPool,
        enemy.entityId,
        enemy.modelId,
        "enemy",
      );
      const { root, subGroups, castModel } = entry.instance;
      const refs = entry.enemyRefs;
      root.position.set(enemy.x, enemy.y, enemy.z);
      root.rotation.set(
        0,
        this.easeHeading(enemy.entityId, enemy.yaw, dtSec, plan.suppressMotion),
        0,
      );
      root.scale.setScalar(enemy.scale);
      if (enemy.knockout !== undefined) {
        const { squash, tumble } = enemy.knockout;
        root.rotation.set(tumble, 0, tumble * 0.45);
        root.scale.set(
          enemy.scale * (1 + squash * 0.5),
          enemy.scale * (1 - squash * 0.78),
          enemy.scale * (1 + squash * 0.5),
        );
      }

      if (mats !== null && refs !== null && castModel === undefined) {
        if (
          refs.urchinSpines !== null &&
          refs.urchinSpines.material !== mats.urchinSpineSss
        ) {
          refs.urchinSpines.material = mats.urchinSpineSss;
        }
        for (const fin of refs.gossamerFins) {
          if (fin instanceof Mesh && fin.material !== mats.finGossamerSss) {
            fin.material = mats.finGossamerSss;
          }
        }
      }

      if (tex !== null && refs !== null) {
        if (
          !refs.appliedChromatophore &&
          refs.chromatophoreMaterials.length > 0
        ) {
          refs.appliedChromatophore = true;
          for (const mat of refs.chromatophoreMaterials) {
            mat.map = tex.chromatophore.map;
            mat.emissiveMap = tex.chromatophore.emissiveMap;
            mat.needsUpdate = true;
          }
        }
        if (refs.appliedBronze !== isHigh && refs.bronzeMaterials.length > 0) {
          refs.appliedBronze = isHigh;
          for (const mat of refs.bronzeMaterials) {
            mat.normalMap = isHigh ? tex.bronze.normalMap : null;
            mat.roughnessMap = isHigh ? tex.bronze.roughnessMap : null;
            mat.needsUpdate = true;
          }
        }
        if (refs.appliedCoral !== isHigh && refs.coralMaterials.length > 0) {
          refs.appliedCoral = isHigh;
          for (const mat of refs.coralMaterials) {
            mat.normalMap = isHigh ? tex.coralStone.normalMap : null;
            mat.roughnessMap = isHigh ? tex.coralStone.roughnessMap : null;
            mat.needsUpdate = true;
          }
        }
        if (
          refs.appliedVolcanic !== isHigh &&
          refs.volcanicMaterials.length > 0
        ) {
          refs.appliedVolcanic = isHigh;
          for (const mat of refs.volcanicMaterials) {
            mat.normalMap = isHigh ? tex.volcanicBasalt.normalMap : null;
            mat.roughnessMap = isHigh ? tex.volcanicBasalt.roughnessMap : null;
            mat.needsUpdate = true;
          }
        }
      }

      if (refs !== null) {
        for (const mat of refs.chromatophoreMaterials) {
          mat.emissiveIntensity =
            enemy.telegraphKind === "spit"
              ? 1.15 + enemy.telegraphIntensity * 1.45
              : 0.55;
        }
        for (const mat of refs.squidMantleMaterials) {
          mat.emissiveIntensity =
            enemy.telegraphKind === "spit"
              ? 0.95 + enemy.telegraphIntensity * 1.35
              : 0.18;
        }
      }

      if (castModel !== undefined) {
        castModel.pose(
          planEnemyCastPose(enemy, plan.elapsedSec, plan.suppressMotion),
        );
      } else {
        if (refs !== null) {
          if (
            enemy.archetype === "crab" &&
            refs.crabClawLeft !== undefined &&
            refs.crabClawRight !== undefined
          ) {
            const pinch =
              enemy.telegraphKind === "push"
                ? -0.35 - Math.sin(enemy.animPhase * 22) * 0.25
                : Math.sin(enemy.animPhase * 6) * 0.12;
            refs.crabClawLeft.rotation.x = pinch;
            refs.crabClawRight.rotation.x = pinch;
          }
          if (enemy.archetype === "jelly") {
            const bellPulse = plan.suppressMotion
              ? 1
              : 1 + Math.sin(enemy.animPhase * 5.2) * 0.12;
            if (refs.jellyBell !== null) {
              refs.jellyBell.scale.set(
                bellPulse,
                1 / Math.max(0.85, bellPulse),
                bellPulse,
              );
            }
            if (refs.jellyNucleus !== null && !plan.suppressMotion) {
              refs.jellyNucleus.rotation.y = enemy.animPhase * 1.8;
            }
          }
        }
        if (subGroups.limbs !== null) {
          subGroups.limbs.rotation.y =
            enemy.archetype === "urchin"
              ? enemy.animPhase * (enemy.telegraphKind !== null ? 2.6 : 1.4)
              : Math.sin(enemy.animPhase * 8) * 0.22;
        }
        if (subGroups.tentacles !== null) {
          subGroups.tentacles.rotation.y = Math.sin(enemy.animPhase * 6) * 0.25;
        }
      }
      if (subGroups.telegraph !== null) {
        subGroups.telegraph.visible = enemy.telegraphKind !== null;
      }

      const isCaged =
        enemy.lifecycle === "trapped" || enemy.lifecycle === "incubating";
      if (entry.trappedBubble !== null) {
        entry.trappedBubble.visible = isCaged;
        if (isCaged) {
          const bubbleMat =
            enemy.lifecycle === "incubating"
              ? mats?.incubatingShell
              : mats?.trappedShell;
          if (
            bubbleMat !== undefined &&
            entry.trappedBubble.material !== bubbleMat
          ) {
            entry.trappedBubble.material = bubbleMat;
          }
          const wobble =
            enemy.trappedWarning && !plan.suppressMotion
              ? 1 + Math.sin(plan.elapsedSec * 28) * 0.08
              : 1;
          entry.trappedBubble.scale.setScalar(wobble);
        }
      }

      if (
        entry.extraRing !== null &&
        entry.extraMat instanceof MeshBasicMaterial
      ) {
        if (isCaged) {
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

      if (entry.mixer !== null) {
        const clipState: CanonicalAnimClipState = isCaged
          ? "trapped"
          : enemy.telegraphKind !== null
            ? "telegraph"
            : "move";
        entry.mixer.update(clipState, dtSec, plan.suppressMotion);
      }
    }

    this.pruneUnusedPool(this.enemyPool, activeIds);
    for (const actor of this.headings.keys()) {
      if (typeof actor === "number" && !activeIds.has(actor)) {
        this.headings.delete(actor);
      }
    }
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

  private syncBossAndTentacles(
    plan: ModernScenePlan,
    preset: ReturnType<typeof resolveQualityPreset>,
    dtSec: number,
  ): void {
    const tex = this.proceduralTextures;
    const isHigh = preset.quality === "high";

    // A new Kraken shows its shield and a tentacle for one frame, too small to see. Their
    // shaders are ready then, and the first hit and the first slam don't stutter.
    const rehearse = plan.boss !== null && this.bossInstance === null;

    if (plan.boss === null) {
      if (this.bossInstance !== null) {
        this.bossInstance.root.visible = false;
      }
    } else {
      if (this.bossInstance === null && this.scene !== null) {
        const inst = this.modelRegistry.createInstance("abyssal_kraken");
        const shieldFactory: CastMaterialFactory = (surface) => {
          if (surface.role === "glint") {
            return new MeshBasicMaterial({
              color: surface.color,
              transparent: true,
              opacity: 0.72,
              depthWrite: false,
            });
          }
          return new MeshStandardMaterial({
            color: surface.vertexColors === true ? "#ffffff" : surface.color,
            vertexColors: surface.vertexColors === true,
            roughness: 0.12,
            metalness: 0.1,
            emissive: MODERN_ENTITY_COLORS.krakenShield,
            emissiveIntensity: surface.role === "spine" ? 0.95 : 0.45,
            transparent: true,
            opacity: surface.role === "spine" ? 0.65 : 0.26,
            depthWrite: false,
            side: DoubleSide,
          });
        };
        const shieldModel = createKrakenShieldModel(shieldFactory);
        shieldModel.root.position.y = 1.2;
        shieldModel.root.visible = false;
        neverCull(shieldModel.root);
        inst.root.add(shieldModel.root);
        this.bossShieldModel = shieldModel;
        this.scene.add(inst.root);
        this.bossInstance = inst;

        const volcanicSet = new Set<
          MeshStandardMaterial | MeshStandardNodeMaterial
        >();
        const bronzeSet = new Set<MeshStandardMaterial>();
        const plateCrackSet = new Set<MeshStandardMaterial>();
        const krakenMantleClone =
          this.materials !== null
            ? this.materials.krakenVolcanicMantle.clone()
            : null;
        const detachedBossMats = new Set<Material>();
        const worn = new Set<Material>();
        this.wearKrakenHide(inst.root);
        inst.root.traverse((obj) => {
          if (!(obj instanceof Mesh)) {
            return;
          }
          if (
            obj.userData.krakenMantle === true &&
            krakenMantleClone !== null
          ) {
            for (const m of [obj.material as Material | Material[]].flat()) {
              if (m !== krakenMantleClone) {
                detachedBossMats.add(m);
              }
            }
            obj.material = krakenMantleClone;
            worn.add(krakenMantleClone);
            return;
          }
          if (
            obj.material instanceof MeshStandardNodeMaterial &&
            obj.userData.volcanicMap === true
          ) {
            volcanicSet.add(obj.material);
          }
          if (obj.material instanceof MeshStandardMaterial) {
            if (obj.userData.volcanicMap === true) {
              volcanicSet.add(obj.material);
            }
            if (obj.userData.bronzeMap === true) {
              bronzeSet.add(obj.material);
            }
            if (obj.name.startsWith("armor_plate_crack_")) {
              plateCrackSet.add(obj.material);
            }
          }
        });
        for (const m of detachedBossMats) {
          m.dispose();
        }
        if (worn.size === 0) {
          krakenMantleClone?.dispose();
        }
        const gemObj = inst.root.getObjectByName("kraken_crown_gem");
        this.bossRefs = {
          volcanicMaterials: [...volcanicSet],
          bronzeMaterials: [...bronzeSet],
          plateCrackMaterials: [...plateCrackSet],
          armorPlates: rigArmorPlates(inst.root),
          crownGem: gemObj instanceof Mesh ? gemObj : null,
          appliedBronze: null,
          appliedVolcanic: null,
          mixer:
            inst.clips.length > 0
              ? new ModelAnimationController(inst.root, inst.clips)
              : null,
        };
      }
      if (this.bossInstance !== null) {
        const b = plan.boss;
        const { root, subGroups, castModel } = this.bossInstance;
        const refs = this.bossRefs;
        root.visible = true;
        const fall = planKrakenFall(b.fallSec ?? 0);
        root.position.set(b.x + fall.x, b.y + fall.y, b.z);
        root.rotation.y = Math.sin(b.animPhase * 1.4) * 0.08;
        root.rotation.z = fall.tilt;
        this.materials?.setKrakenHeat(b.heat);

        if (castModel !== undefined) {
          castModel.pose(
            planKrakenCastPose(
              b,
              plan.tentacles.length > 0,
              plan.suppressMotion,
            ),
          );
        }

        if (tex !== null && refs !== null) {
          if (refs.appliedVolcanic !== isHigh) {
            refs.appliedVolcanic = isHigh;
            for (const mat of refs.volcanicMaterials) {
              mat.normalMap = isHigh ? tex.volcanicBasalt.normalMap : null;
              mat.roughnessMap = isHigh
                ? tex.volcanicBasalt.roughnessMap
                : null;
              mat.needsUpdate = true;
            }
          }
          if (refs.appliedBronze !== isHigh) {
            refs.appliedBronze = isHigh;
            for (const mat of refs.bronzeMaterials) {
              mat.normalMap = isHigh ? tex.bronze.normalMap : null;
              mat.roughnessMap = isHigh ? tex.bronze.roughnessMap : null;
              mat.needsUpdate = true;
            }
          }
        }

        if (refs !== null) {
          for (const plate of refs.armorPlates) {
            const { object, index } = plate;
            const loose =
              b.loosePlate?.index === index
                ? planLoosePlate(b.loosePlate.ageSec)
                : null;
            object.visible = index < b.hp || loose !== null;
            object.position
              .copy(plate.home)
              .addScaledVector(plate.outward, loose?.out ?? 0);
            object.position.y += loose?.up ?? 0;
            object.rotation.copy(plate.homeRotation);
            object.rotation.z += loose?.turn ?? 0;
            object.scale
              .copy(plate.homeScale)
              .multiplyScalar(loose?.scale ?? 1);
            if (loose !== null) {
              this.freeFromFall(object, root, fall);
            }
          }
          for (const mat of refs.volcanicMaterials) {
            mat.emissiveIntensity = b.hurtFlash
              ? 1.95
              : 0.12 + (b.phase - 1) * 0.18;
          }
          for (const mat of refs.plateCrackMaterials) {
            mat.emissiveIntensity = b.hurtFlash
              ? 2.6
              : 0.9 + (b.phase - 1) * 0.65;
          }
          if (
            castModel === undefined &&
            refs.crownGem !== null &&
            !plan.suppressMotion
          ) {
            refs.crownGem.rotation.y = plan.elapsedSec * 2.1;
          }
          if (refs.mixer !== null) {
            const clipState: CanonicalAnimClipState = b.hurtFlash
              ? "hit"
              : plan.tentacles.length > 0
                ? "telegraph"
                : "idle";
            refs.mixer.update(clipState, dtSec, plan.suppressMotion);
          }
        }

        if (castModel === undefined && subGroups.tentacles !== null) {
          subGroups.tentacles.rotation.y = Math.sin(b.animPhase * 2.1) * 0.14;
        }
        if (subGroups.telegraph !== null) {
          subGroups.telegraph.visible =
            b.hurtFlash || plan.tentacles.length > 0;
        }
        if (this.bossShieldModel !== null) {
          this.bossShieldModel.root.visible = b.shielded || rehearse;
          this.bossShieldModel.root.scale.setScalar(
            b.shielded ? BOSS_SHIELD_SIZE : REHEARSAL_SIZE,
          );
          if (b.shielded) {
            this.bossShieldModel.pose({
              heading: 0,
              phase: plan.suppressMotion ? 0 : (plan.elapsedSec * 0.45) % 1,
              scale: b.shieldScale,
            });
          }
        }
      }
    }

    while (
      this.tentaclePool.length <
        Math.max(plan.tentacles.length, rehearse ? 1 : 0) &&
      this.scene !== null
    ) {
      const inst = this.modelRegistry.createInstance("kraken_tentacle");
      // The same skin as the arms, and so the same shader: no stutter at the first slam.
      this.wearKrakenHide(inst.root);
      if (rehearse) {
        neverCull(inst.root);
      }
      this.scene.add(inst.root);
      this.tentaclePool.push(inst);
    }
    for (let i = 0; i < this.tentaclePool.length; i += 1) {
      const inst = this.tentaclePool[i];
      const spec = plan.tentacles[i];
      if (inst === undefined) continue;
      if (spec === undefined) {
        inst.root.visible = rehearse;
        if (rehearse) {
          inst.root.position.set(0, 1, 0);
          inst.root.scale.setScalar(REHEARSAL_SIZE);
        }
        continue;
      }
      inst.root.visible = true;
      inst.root.position.set(spec.x, spec.y, spec.z);
      if (inst.castModel !== undefined) {
        inst.root.scale.set(1, 1, 1);
        inst.castModel.pose(
          planKrakenTentacleCastPose(
            spec,
            plan.elapsedSec,
            i,
            plan.suppressMotion,
          ),
        );
      } else {
        inst.root.scale.set(1, spec.scaleY, 1);
      }
      if (inst.subGroups.telegraph !== null) {
        inst.subGroups.telegraph.visible = spec.status === "telegraphing";
      }
    }
  }

  /** Copies of a material lose this light, so only light the one that is drawn. */
  private lightCharacter(material: MeshStandardMaterial): void {
    const part: unknown = material.userData.characterPart;
    if (part === "body" || part === "eye") {
      this.materials?.lightCharacter(material, part);
    }
  }

  /** Give the dark parts of the Kraken an outline that stands clear of the dark stone. */
  private wearKrakenHide(root: Object3D): void {
    const { materials } = this;
    if (materials === null) {
      return;
    }
    const hides = new Map<Material, MeshStandardNodeMaterial>();
    root.traverse((obj) => {
      const plain: unknown = obj instanceof Mesh ? obj.material : null;
      if (
        obj instanceof Mesh &&
        obj.userData.krakenMantle !== true &&
        plain instanceof MeshStandardMaterial &&
        plain.userData.krakenHide === true
      ) {
        const hide = hides.get(plain) ?? materials.createKrakenHide(plain);
        hides.set(plain, hide);
        obj.material = hide;
      }
    });
    for (const plain of hides.keys()) {
      plain.dispose();
    }
  }

  /** A plate that has broken off no longer shakes, leans and sinks with the Kraken. */
  private freeFromFall(
    plate: Object3D,
    root: Object3D,
    fall: KrakenFallPose,
  ): void {
    const { parent } = plate;
    if (parent === null) {
      return;
    }
    parent.updateWorldMatrix(true, false);
    const freed = this.dummyMatrix.copy(parent.matrixWorld).invert();
    const { x, y } = root.position;
    root.position.x = x - fall.x;
    root.position.y = y - fall.y;
    root.rotation.z = 0;
    parent.updateWorldMatrix(true, false);
    plate.updateMatrix();
    freed
      .multiply(parent.matrixWorld)
      .multiply(plate.matrix)
      .decompose(plate.position, plate.quaternion, plate.scale);
    root.position.x = x;
    root.position.y = y;
    root.rotation.z = fall.tilt;
  }

  private getScorePopupTexture(
    label: string,
    colorHex: string,
    emphasis: "normal" | "combo" | "mega",
  ): Texture {
    const key = `${label}|${colorHex}|${emphasis}`;
    const cached = this.scorePopupTextures.get(key);
    if (cached !== undefined) {
      return cached;
    }
    if (this.scorePopupTextures.size >= 64) {
      const oldestKey = this.scorePopupTextures.keys().next().value;
      if (oldestKey !== undefined) {
        this.scorePopupTextures.get(oldestKey)?.dispose();
        this.scorePopupTextures.delete(oldestKey);
      }
    }
    const width = 512;
    const height = 160;
    const canvas =
      typeof document !== "undefined"
        ? document.createElement("canvas")
        : ({ width, height } as unknown as HTMLCanvasElement);
    canvas.width = width;
    canvas.height = height;
    const ctx =
      typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
    if (ctx !== null) {
      ctx.clearRect(0, 0, width, height);
      const font = (px: number): string =>
        `italic 900 ${String(px)}px "Arial Rounded MT Bold", "Arial Black", system-ui, sans-serif`;
      const fullSize = emphasis === "normal" ? 92 : 104;
      ctx.font = font(fullSize);
      // Long labels shrink until they fit.
      const room = (width - 56) / Math.max(1, ctx.measureText(label).width);
      ctx.font = font(Math.floor(fullSize * Math.min(1, room)));
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      ctx.lineWidth = 26;
      ctx.strokeStyle = "#0A1030";
      ctx.strokeText(label, width / 2, 86);
      const fill = ctx.createLinearGradient(0, 40, 0, 124);
      fill.addColorStop(0, "#FFFFFF");
      fill.addColorStop(0.42, colorHex);
      fill.addColorStop(1, emphasis === "normal" ? colorHex : "#FF8A2A");
      ctx.fillStyle = fill;
      ctx.fillText(label, width / 2, 82);
    }
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.needsUpdate = true;
    this.scorePopupTextures.set(key, tex);
    return tex;
  }

  private ensureCaptureRingPool(count: number): void {
    const scene = this.scene;
    if (scene === null || count <= 0) {
      return;
    }
    if (this.captureRingGeo === null) {
      this.captureRingGeo = new PlaneGeometry(1.1, 1.1);
      this.captureRingGeo.rotateX(-Math.PI / 2);
    }
    while (this.captureRingPool.length < count) {
      const mat = new MeshBasicMaterial({
        color: "#ffffff",
        transparent: true,
        opacity: 1,
        depthWrite: false,
      });
      mat.map = this.impactTextures.ring;
      mat.blending = AdditiveBlending;
      const mesh = new Mesh(this.captureRingGeo, mat);
      mesh.name = "vfx_capture_ring";
      mesh.visible = false;
      scene.add(mesh);
      this.captureRingPool.push(mesh);
    }
  }

  private ensureScorchPool(count: number): void {
    const scene = this.scene;
    if (scene === null || count <= 0) {
      return;
    }
    if (this.scorchGeo === null) {
      this.scorchGeo = new PlaneGeometry(2, 2);
      this.scorchGeo.rotateX(-Math.PI / 2);
    }
    while (this.scorchPool.length < count) {
      const mat = new MeshBasicMaterial({
        color: "#FF6A1A",
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      });
      mat.map = this.impactTextures.scorch;
      const mesh = new Mesh(this.scorchGeo, mat);
      mesh.name = "vfx_blast_scorch";
      mesh.visible = false;
      scene.add(mesh);
      this.scorchPool.push(mesh);
    }
  }

  private ensureCaptureBurstPool(count: number): void {
    const scene = this.scene;
    if (scene === null || count <= 0) {
      return;
    }
    while (this.captureBurstPool.length < count) {
      const sprite = new Sprite(
        new SpriteMaterial({
          map: this.impactTextures.star,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      );
      sprite.name = "vfx_white_burst";
      sprite.visible = false;
      sprite.renderOrder = 2;
      scene.add(sprite);
      this.captureBurstPool.push(sprite);
    }
  }

  private ensureScorePopupSprites(count: number): void {
    const scene = this.scene;
    if (scene === null || count <= 0) {
      return;
    }
    while (this.scorePopupSprites.length < count) {
      const mat = new SpriteMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      const sprite = new Sprite(mat);
      sprite.name = "vfx_score_popup";
      sprite.visible = false;
      scene.add(sprite);
      this.scorePopupSprites.push(sprite);
    }
  }

  private warmUpPipelines(): void {
    const backend = this.backend;
    const scene = this.scene;
    const mats = this.materials;
    if (backend?.warmUp === undefined || scene === null || mats === null) {
      return;
    }

    const restoreInstanced: {
      readonly inst: InstancedMesh;
      readonly visible: boolean;
    }[] = [];
    const warmInstanced = (
      inst: InstancedMesh | null,
      withColor: boolean,
    ): void => {
      if (inst === null) {
        return;
      }
      if (inst.count > 0) {
        return;
      }
      restoreInstanced.push({ inst, visible: inst.visible });
      this.setInstanceTransform(
        inst,
        0,
        0,
        -50,
        0,
        0,
        0,
        0,
        0.0001,
        0.0001,
        0.0001,
        withColor ? "#ffffff" : undefined,
      );
      inst.count = 1;
      inst.visible = true;
      inst.instanceMatrix.needsUpdate = true;
      if (withColor && inst.instanceColor !== null) {
        inst.instanceColor.needsUpdate = true;
      }
    };

    warmInstanced(this.floorInstanced, true);
    warmInstanced(this.outerWallInstanced, true);
    warmInstanced(this.innerWallInstanced, true);
    warmInstanced(this.currentInstanced, false);
    warmInstanced(this.spawnerInstanced, false);
    warmInstanced(this.aimRipples, false);
    warmInstanced(this.restingClearBubbleInstanced, false);
    warmInstanced(this.bubbleCausticPuddleInstanced, true);
    warmInstanced(this.actorContactShadowInstanced, false);
    warmInstanced(this.telegraphInstanced, true);
    warmInstanced(this.explosionInstanced, false);
    if (this.puffState !== null) {
      this.puffState.setXYZ(0, 1, 0, 0);
      this.puffState.needsUpdate = true;
    }
    if (this.particleInstanced !== null) {
      for (const shape of PARTICLE_SHAPES) {
        warmInstanced(this.particleInstanced[shape], true);
      }
    }
    warmInstanced(this.planktonInstanced, true);
    warmInstanced(this.mantaInstanced, true);
    warmInstanced(this.fishInstanced, true);

    this.ensureCaptureRingPool(1);
    this.ensureScorchPool(1);
    this.ensureCaptureBurstPool(1);
    this.ensureScorePopupSprites(1);

    const savedObjects: {
      readonly obj: Object3D;
      readonly visible: boolean;
      readonly frustumCulled: boolean;
      readonly px: number;
      readonly py: number;
      readonly pz: number;
      readonly sx: number;
      readonly sy: number;
      readonly sz: number;
    }[] = [];
    const stageWarmObject = (obj: Object3D | null | undefined): void => {
      if (obj === null || obj === undefined) {
        return;
      }
      savedObjects.push({
        obj,
        visible: obj.visible,
        frustumCulled: obj.frustumCulled,
        px: obj.position.x,
        py: obj.position.y,
        pz: obj.position.z,
        sx: obj.scale.x,
        sy: obj.scale.y,
        sz: obj.scale.z,
      });
      obj.position.set(0, -50, 0);
      obj.scale.setScalar(0.0001);
      obj.frustumCulled = false;
      obj.visible = true;
    };

    stageWarmObject(this.aimThreadMesh);
    stageWarmObject(this.ghostMesh);
    stageWarmObject(this.calderaRiftMesh);
    stageWarmObject(this.calderaRimMesh);
    stageWarmObject(this.captureRingPool[0]);
    stageWarmObject(this.scorchPool[0]);
    stageWarmObject(this.captureBurstPool[0]);
    const popupSprite = this.scorePopupSprites[0];
    if (popupSprite !== undefined) {
      popupSprite.material.map = this.getScorePopupTexture(
        "100",
        "#FFFFFF",
        "normal",
      );
      popupSprite.material.needsUpdate = true;
      stageWarmObject(popupSprite);
    }

    const warmSphereGeo = new SphereGeometry(0.01, 4, 4);
    const warmTorusGeo = new TorusGeometry(0.01, 0.002, 4, 6);
    const warmExtraMat = new MeshBasicMaterial({
      color: "#ffffff",
      transparent: true,
    });
    const addWarmMesh = (geo: BufferGeometry, mat: Material): void => {
      const mesh = new Mesh(geo, mat);
      mesh.position.set(0, -50, 0);
      mesh.frustumCulled = false;
      mesh.visible = true;
      scene.add(mesh);
      this.warmUpMeshes.push(mesh);
    };
    addWarmMesh(warmSphereGeo, mats.trappedShell);
    addWarmMesh(warmSphereGeo, mats.incubatingShell);
    addWarmMesh(warmSphereGeo, mats.getBubbleTierMaterial(1));
    addWarmMesh(warmSphereGeo, mats.getBubbleTierMaterial(2));
    addWarmMesh(warmSphereGeo, mats.getBubbleTierMaterial(3));
    addWarmMesh(warmTorusGeo, warmExtraMat);

    const warmCulledChildren: {
      readonly obj: Object3D;
      readonly frustumCulled: boolean;
    }[] = [];
    const warmEntities: PooledEntityEntry[] = [];
    const stageWarmEntity = (
      pool: Map<number, PooledEntityEntry>,
      id: number,
      modelId: ModelId,
      mode: "none" | "bubble" = "none",
    ): PooledEntityEntry => {
      const entry = this.acquirePoolEntry(pool, id, modelId, mode);
      entry.instance.root.position.set(0, -50, 0);
      entry.instance.root.scale.setScalar(0.0001);
      entry.instance.root.visible = true;
      entry.instance.root.traverse((child) => {
        warmCulledChildren.push({
          obj: child,
          frustumCulled: child.frustumCulled,
        });
        child.frustumCulled = false;
      });
      warmEntities.push(entry);
      return entry;
    };

    stageWarmEntity(this.inkTrapPool, -1, "ink_trap");
    const warmPearl = stageWarmEntity(this.drifterPool, -2, "drifter_pearl");
    const decal = warmPearl.instance.root.getObjectByName("pearl_decal");
    if (decal instanceof Mesh) {
      decal.material = this.getPearlLetterMaterial("P");
    }
    stageWarmEntity(this.drifterPool, -3, "drifter_freeze");
    stageWarmEntity(this.drifterPool, -4, "drifter_invis");
    // Both can turn up in the middle of a Level, as new ammo.
    stageWarmEntity(this.bubblePool, -5, "dynamite_super", "bubble");
    stageWarmEntity(this.bubblePool, -6, "bubble_bounce_3", "bubble");

    backend.warmUp();

    for (const { inst, visible } of restoreInstanced) {
      inst.count = 0;
      inst.visible = visible;
    }
    for (const saved of savedObjects) {
      saved.obj.position.set(saved.px, saved.py, saved.pz);
      saved.obj.scale.set(saved.sx, saved.sy, saved.sz);
      saved.obj.frustumCulled = saved.frustumCulled;
      saved.obj.visible = saved.visible;
    }
    for (const mesh of this.warmUpMeshes) {
      mesh.visible = false;
    }
    for (const child of warmCulledChildren) {
      child.obj.frustumCulled = child.frustumCulled;
    }
    for (const entry of warmEntities) {
      entry.instance.root.scale.setScalar(1);
    }
    this.pruneUnusedPool(this.inkTrapPool, new Set());
    this.pruneUnusedPool(this.drifterPool, new Set());
    this.pruneUnusedPool(this.bubblePool, new Set());
  }

  private syncArcadeVfx(plan: ModernScenePlan): void {
    const scene = this.scene;
    if (scene === null) {
      return;
    }

    const rings = plan.captureFlashes.filter(
      (f) =>
        f.kind === "capture_ring" ||
        f.kind === "shockwave" ||
        f.kind === "frost_sweep",
    );
    const bursts = plan.captureFlashes.filter((f) => f.kind === "white_burst");
    const scorches = plan.captureFlashes.filter((f) => f.kind === "scorch");

    this.ensureCaptureRingPool(Math.min(rings.length, MAX_CAPTURE_FLASH_POOL));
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

    this.ensureScorchPool(Math.min(scorches.length, MAX_CAPTURE_FLASH_POOL));
    for (let i = 0; i < this.scorchPool.length; i += 1) {
      const mesh = this.scorchPool[i];
      const spec = scorches[i];
      if (mesh === undefined) continue;
      if (spec === undefined) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.set(spec.x, spec.y, spec.z);
      mesh.scale.setScalar(spec.scale);
      if (mesh.material instanceof MeshBasicMaterial) {
        // It glows for a moment, then only soot is left.
        mesh.material.color
          .set(SOOT)
          .lerp(this.dummyColor.set(spec.color), spec.glow);
        mesh.material.opacity = spec.opacity;
      }
    }

    this.ensureCaptureBurstPool(
      Math.min(bursts.length, MAX_CAPTURE_FLASH_POOL),
    );
    for (const [i, sprite] of this.captureBurstPool.entries()) {
      const spec = bursts[i];
      sprite.visible = spec !== undefined;
      if (spec === undefined) {
        continue;
      }
      sprite.position.set(spec.x, spec.y, spec.z);
      sprite.scale.setScalar(spec.scale * 1.5);
      sprite.material.rotation = spec.x * 1.7 + spec.z * 2.3;
      sprite.material.color.set(spec.color);
      sprite.material.opacity = Math.min(1, spec.opacity * 2.2);
    }

    this.ensureScorePopupSprites(
      Math.min(plan.scorePopups.length, MAX_SCORE_POPUP_POOL),
    );
    const camPos = this.camera?.position;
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
      const distScale =
        camPos !== undefined
          ? Math.max(
              0.85,
              Math.min(
                1.5,
                Math.hypot(
                  camPos.x - spec.x,
                  camPos.y - spec.y,
                  camPos.z - spec.z,
                ) / 14,
              ),
            )
          : 1;
      const width =
        spec.emphasis === "mega" ? 4.4 : spec.emphasis === "combo" ? 3.1 : 2.1;
      // It pops up too big and settles, slightly tilted, like a sticker.
      const pop = spec.pop * distScale;
      sprite.scale.set(width * pop, width * 0.3125 * pop, 1);
      sprite.material.rotation =
        Math.sin(spec.x * 5.1 + spec.z * 3.7) * 0.12 * (1 - spec.progress);
      sprite.renderOrder = 3;
      const tex = this.getScorePopupTexture(
        spec.label,
        spec.color,
        spec.emphasis,
      );
      if (sprite.material.map !== tex) {
        sprite.material.map = tex;
        sprite.material.needsUpdate = true;
      }
      sprite.material.opacity =
        spec.progress > 0.7 ? Math.max(0.15, (1 - spec.progress) / 0.3) : 1;
    }
  }

  private syncDynamicLights(
    plan: ModernScenePlan,
    preset: ReturnType<typeof resolveQualityPreset>,
  ): void {
    for (let i = 0; i < this.dynamicLights.length; i += 1) {
      const light = this.dynamicLights[i];
      const spec = plan.dynamicLights[i];
      if (light === undefined) continue;
      // Every visible light costs time on every pixel of the Arena, even when it is dark.
      // The count may change during play: `DynamicLighting` does not recompile for it.
      light.visible = i < preset.maxDynamicLights && spec !== undefined;
      if (spec === undefined || !light.visible) {
        light.intensity = 0;
        continue;
      }
      light.position.set(spec.x, spec.y, spec.z);
      light.color.set(spec.color);
      light.intensity = spec.intensity;
      light.distance = spec.distance;
    }
  }

  private teardownSceneObjectsOnly(): void {
    this.ripples.reset();
    this.stoneGlow.forget();
    this.pearlGlow.forget();
    this.mirror.forget();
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

    for (const bucket of this.parkedEntries.values()) {
      for (const entry of bucket) {
        this.disposePoolEntry(entry);
      }
    }
    this.parkedEntries.clear();

    this.warmUpMeshes = [];

    for (const inst of this.tentaclePool) {
      inst.dispose();
    }
    this.tentaclePool = [];

    this.pipRefs?.mixer?.dispose();
    if (this.pipRefs !== null) {
      for (const mat of this.pipRefs.clonedMaterials) {
        mat.dispose();
      }
    }
    this.pipRefs = null;
    this.pipInstance?.dispose();
    this.pipInstance = null;

    if (this.bossShieldModel !== null) {
      this.bossShieldModel.root.removeFromParent();
      this.bossShieldModel.dispose();
      this.bossShieldModel = null;
    }
    this.bossRefs?.mixer?.dispose();
    this.bossRefs = null;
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

    for (const sprite of this.captureBurstPool) {
      sprite.material.dispose();
      sprite.removeFromParent();
    }
    this.captureBurstPool = [];

    for (const mesh of this.scorchPool) {
      if (mesh.material instanceof MeshBasicMaterial) {
        mesh.material.dispose();
      }
      mesh.removeFromParent();
    }
    this.scorchPool = [];
    this.scorchGeo?.dispose();
    this.scorchGeo = null;

    this.floorInstanced?.dispose();
    this.outerWallInstanced?.dispose();
    this.innerWallInstanced?.dispose();
    this.currentInstanced?.dispose();
    this.spawnerInstanced?.dispose();
    this.restingClearBubbleInstanced?.dispose();
    this.bubbleCausticPuddleInstanced?.dispose();
    this.actorContactShadowInstanced?.dispose();
    this.telegraphInstanced?.dispose();
    this.explosionInstanced?.dispose();
    for (const mesh of Object.values(this.particleInstanced ?? {})) {
      mesh.dispose();
    }
    for (const inst of this.columnInstanced.values()) {
      inst.dispose();
    }
    for (const inst of this.reefInstanced) {
      inst.dispose();
    }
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
    this.actorContactShadowInstanced = null;
    this.telegraphInstanced = null;
    this.aimThreadMesh = null;
    this.ghostMesh?.geometry.dispose();
    this.ghostMesh = null;
    this.aimRibbon?.dispose();
    this.aimRibbon = null;
    this.aimRipples?.dispose();
    this.aimRipples = null;
    this.calderaRiftMesh = null;
    this.calderaRimMesh = null;
    this.calderaMat = null;
    this.calderaUnderLight?.dispose();
    this.calderaUnderLight = null;
    this.appliedCalderaHigh = null;
    this.explosionInstanced = null;
    this.particleInstanced = null;
    this.puffState = null;
    this.planktonInstanced = null;
    this.mantaInstanced = null;
    this.fishInstanced = null;

    for (const rig of this.brazierRigs) {
      rig.light?.dispose();
    }
    this.brazierRigs = [];
    this.godRayMeshes = [];
    this.canopyMesh = null;
    this.archesMesh = null;
    this.seabedMesh = null;
    this.terraceInstanced?.dispose();
    this.terraceInstanced = null;
    this.pedestalInstanced?.dispose();
    this.pedestalInstanced = null;
    this.reefInstanced = [];
    this.reefLitBy = null;
    this.columnInstanced = new Map();
    this.activeCathedralQuality = null;
    this.activeRuinArchitecture = null;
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
      this.water = null;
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
