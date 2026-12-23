import {
  MaterialBlending,
  NeutralToneMapping,
  Scene,
  type PerspectiveCamera,
  type Texture,
} from "three";
import { ao } from "three/addons/tsl/display/GTAONode.js";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { dof } from "three/addons/tsl/display/DepthOfFieldNode.js";
import { fsr1 } from "three/addons/tsl/display/FSR1Node.js";
import {
  BlendMode,
  PMREMGenerator,
  RenderPipeline,
  TSL,
  WebGPURenderer,
  type CubeRenderTarget,
  type Node,
  type PassNode,
  type TextureNode,
} from "three/webgpu";
import type { LevelTheme } from "../../sim/index.js";
import type { ResolvedRendererOptions } from "../renderer.js";
import { createArenaLighting } from "./arenaLighting.js";
import {
  FALLBACK_VIEWPORT_HEIGHT,
  FALLBACK_VIEWPORT_WIDTH,
} from "./cameraPlanner.js";
import {
  resolveQualityPreset,
  resolveSceneResolutionScale,
  type ModernThemePalette,
  type QualityPresetConfig,
} from "./palette3d.js";
import { createStudioDome } from "./picture/studioDome.js";
import { createWaterLens, type WaterLens } from "./picture/waterLens.js";
import { clampAnisotropy } from "./proceduralTextures.js";
import { createDiveCurtainPass } from "./diveCurtain.js";
import type { DiveCurtain } from "./divePlanner.js";
import type { WaterBend } from "./waterBend.js";

const {
  builtinAOContext,
  emissive,
  mrt,
  normalView,
  output,
  pass,
  passTexture,
  renderOutput,
  rtt,
  screenUV,
  smoothstep,
  uniform,
  vec4,
} = TSL;

/** In stops below FSR1's maximum sharpening; higher is softer. */
const FSR1_SHARPNESS = 0.7;

/** Share of the light that is missing in the corners of the picture. */
const VIGNETTE = 0.42;

/** Tiles away from the action at which a shot is fully out of focus. */
const SHOT_FOCUS_RANGE = 11;
const SHOT_BOKEH_SCALE = 2.4;

/** Imperative WebGPU / WebGL2 pipeline seam allowing headless testing of ModernRenderer. */
export interface ModernRenderBackend {
  readonly canvas: HTMLCanvasElement;
  readonly isWebGLFallback: boolean;
  readonly maxAnisotropy: number;
  applyOptions(options: ResolvedRendererOptions): void;
  /** Bake/bind per-biome studio PMREM reflection dome and exposure. */
  setEnvironmentTheme(palette: ModernThemePalette): void;
  /** Execute one off-loop pipeline pass to compile shaders during mount. */
  warmUp?(): void;
  /** Bend the pictures from now on where pressure waves pass through the water. */
  setWaterBends?(bends: readonly WaterBend[]): void;
  /** Draw a wall of bubbles over the pictures from now on, or none. */
  setDive?(curtain: DiveCurtain | null): void;
  /** `shotFocus` is the distance of the action in a shot, for depth of field. */
  render(shotFocus?: number): void;
  setSize(width: number, height: number, dpr: number): void;
  dispose(): void;
}

/** The picture that an effect makes. The types of three's effects misname this method. */
function textureOf(effect: unknown): TextureNode {
  return (effect as { getTextureNode(): TextureNode }).getTextureNode();
}

/** The passes that turn the scene into a finished picture, in play and in a shot. */
interface Pictures {
  /** Set the passes up again if this quality on this screen needs others. */
  prepare(preset: QualityPresetConfig, pixelRatio: number): void;
  readonly bend: WaterLens["bend"];
  /** Draw every kind of picture once, to build its shaders. */
  warmUp(): void;
  /** `shotFocus` is the distance of the action in a shot. */
  render(shotFocus?: number): void;
  dispose(): void;
}

/**
 * Half-res occlusion and FSR1 upscaling on High, selective HDR bloom on both presets, and depth of
 * field in a shot.
 */
function createPictures(
  renderer: WebGPURenderer,
  scene: Scene,
  camera: PerspectiveCamera,
  isWebGLFallback: boolean,
): Pictures {
  const playPipeline = new RenderPipeline(renderer);
  const shotPipeline = new RenderPipeline(renderer);
  const shotFocusDistance = uniform(5);
  const lens = createWaterLens();
  let shotReady = false;
  let shotWarm = false;
  let passes: { dispose(): void }[] = [];
  let activeKey = "";

  const disposePasses = (): void => {
    for (const item of passes) {
      item.dispose();
    }
    passes = [];
  };

  // @types/three models TSL Node via a NodeClass & interface intersection
  /* eslint-disable @typescript-eslint/no-unsafe-class-instance-assignment */
  const addGlow = (
    scenePass: PassNode,
    preset: QualityPresetConfig,
    scale: number,
  ): TextureNode => {
    // Glow blends like the surface it comes from. Otherwise thin gas would glow like solid
    // fire, and clear water in front of a lamp would put out its halo.
    scenePass.setMRT(
      mrt({ output, emissive: vec4(emissive, output.a) }).setBlendMode(
        "emissive",
        new BlendMode(MaterialBlending),
      ),
    );
    const bloomPass = bloom(
      scenePass.getTextureNode("emissive"),
      preset.bloomStrength,
      preset.bloomRadius,
      preset.bloomThreshold,
    );
    bloomPass.setResolutionScale((isWebGLFallback ? 0.25 : 0.5) * scale);
    passes.push(bloomPass);
    return textureOf(bloomPass);
  };

  const addOcclusion = (
    scenePass: PassNode,
    preset: QualityPresetConfig,
    scale: number,
  ): void => {
    // Occlusion is computed at half resolution from opaque surfaces, so this pass
    // needs neither the glass shells nor multisampling.
    const prePass = pass(scene, camera, { samples: 0 });
    prePass.transparent = false;
    prePass.setResolutionScale(scale);
    prePass.setMRT(mrt({ output: normalView }));
    const aoPass = ao(
      prePass.getTextureNode("depth"),
      prePass.getTextureNode(),
      camera,
    );
    aoPass.resolutionScale = preset.gtaoResolutionScale * scale;
    aoPass.samples.value = preset.gtaoSamples;
    scenePass.contextNode = builtinAOContext(
      aoPass.getTextureNode().sample(screenUV).r,
    );
    passes.push(prePass, aoPass);
  };

  /** Bend, shade and upscale `picture`, and let `pipeline` show it. */
  const finish = (
    pipeline: RenderPipeline,
    picture: TextureNode,
    glow: TextureNode | null,
    scale: number,
  ): void => {
    const seen = picture.sample(lens.at);
    let composed: Node<"vec4"> = (
      glow === null ? seen : seen.add(glow.sample(lens.at))
    ).mul(lens.gathered);
    // Dimmer corners draw the eye to the Arena.
    const fromMiddle = screenUV.sub(0.5).length();
    composed = composed.mul(
      smoothstep(0.38, 0.86, fromMiddle).mul(VIGNETTE).oneMinus(),
    );
    const upscaled = scale < 1;
    pipeline.outputColorTransform = !upscaled;
    if (upscaled) {
      // FSR1 works on the final display colours, so tone mapping has to come first. The
      // explicit render target keeps its input small: `fsr1` alone would resize it.
      const smallPicture = rtt(
        renderOutput(composed, renderer.toneMapping, renderer.outputColorSpace),
        null,
        null,
        { depthBuffer: false, resolutionScale: scale },
      );
      const fsrPass = fsr1(smallPicture, FSR1_SHARPNESS);
      passes.push(smallPicture, fsrPass);
      composed = fsrPass;
    }
    pipeline.outputNode = composed;
    pipeline.needsUpdate = true;
  };

  const prepare = (preset: QualityPresetConfig, pixelRatio: number): void => {
    const scale = resolveSceneResolutionScale(preset, pixelRatio);
    const key = `${preset.quality}:${String(scale)}`;
    if (key === activeKey) {
      return;
    }
    activeKey = key;
    renderer.shadowMap.enabled = preset.shadowsEnabled;
    disposePasses();

    const scenePass = pass(scene, camera);
    scenePass.setResolutionScale(scale);
    const picture = scenePass.getTextureNode("output");
    passes.push(scenePass);
    const glow = preset.bloomEnabled ? addGlow(scenePass, preset, scale) : null;
    if (preset.gtaoEnabled) {
      addOcclusion(scenePass, preset, scale);
    }
    finish(playPipeline, picture, glow, scale);

    shotReady = preset.shotDepthOfField;
    shotWarm = false;
    if (shotReady) {
      const blurred = dof(
        picture,
        scenePass.getViewZNode(),
        shotFocusDistance,
        SHOT_FOCUS_RANGE,
        SHOT_BOKEH_SCALE,
      );
      passes.push(blurred);
      // Its texture alone would not make the renderer draw the blur first, so it is tied to
      // the node that does.
      const blurPass = blurred as unknown as PassNode;
      finish(
        shotPipeline,
        passTexture(blurPass, textureOf(blurred).value),
        glow,
        scale,
      );
    }
  };
  /* eslint-enable @typescript-eslint/no-unsafe-class-instance-assignment */

  /**
   * Build the shaders of a shot together with the others, or the first shot would stutter. This
   * picture is never seen: the first one that the blur makes is empty.
   */
  const warmUpShot = (): void => {
    if (shotReady && !shotWarm) {
      shotWarm = true;
      shotPipeline.render();
    }
  };

  return {
    prepare,
    bend: lens.bend,
    warmUp() {
      warmUpShot();
      playPipeline.render();
    },
    render(shotFocus) {
      warmUpShot();
      if (shotFocus !== undefined && shotReady) {
        shotFocusDistance.value = shotFocus;
        shotPipeline.render();
      } else {
        playPipeline.render();
      }
    },
    dispose() {
      disposePasses();
      playPipeline.dispose();
      shotPipeline.dispose();
    },
  };
}

/** What shiny things reflect in each biome, baked the first time that a biome shows up. */
interface Reflections {
  of(palette: ModernThemePalette): Texture;
  dispose(): void;
}

function createReflections(renderer: WebGPURenderer): Reflections {
  const generator = new PMREMGenerator(renderer);
  const baked = new Map<LevelTheme, CubeRenderTarget>();
  const bake = (palette: ModernThemePalette): CubeRenderTarget => {
    const studio = new Scene();
    const dome = createStudioDome(palette);
    studio.add(dome);
    try {
      return generator.fromScene(studio, 0.04);
    } finally {
      studio.clear();
      dome.geometry.dispose();
      dome.material.dispose();
    }
  };
  return {
    of(palette) {
      let target = baked.get(palette.theme);
      if (target === undefined) {
        target = bake(palette);
        baked.set(palette.theme, target);
      }
      return target.texture;
    },
    dispose() {
      for (const target of baked.values()) {
        target.dispose();
      }
      baked.clear();
      generator.dispose();
    },
  };
}

/** Pixels per CSS pixel of the screen, as far as this quality makes use of them. */
function pixelRatioFor(preset: QualityPresetConfig): number {
  const screenRatio =
    typeof window !== "undefined" && typeof window.devicePixelRatio === "number"
      ? window.devicePixelRatio
      : 1;
  return Math.max(1, Math.min(preset.maxDpr, screenRatio));
}

/**
 * Draw with WebGPU, or with WebGL2 where there is none. `presetOverrides` lets the frame benchmark
 * in `scripts/bench/` switch one effect off at a time.
 */
export async function createWebGpuRenderBackend(
  container: HTMLElement,
  scene: Scene,
  camera: PerspectiveCamera,
  options: ResolvedRendererOptions,
  presetOverrides: Partial<QualityPresetConfig> = {},
): Promise<ModernRenderBackend> {
  const doc = container.ownerDocument;
  const canvas = doc.createElement("canvas");
  canvas.style.display = "block";
  canvas.style.width = "100%";
  canvas.style.height = "100%";

  const hasWebGpu =
    typeof navigator !== "undefined" &&
    (navigator as { readonly gpu?: unknown }).gpu !== undefined;
  const renderer = new WebGPURenderer({
    canvas,
    antialias: hasWebGpu,
    powerPreference: "high-performance",
  });
  // Keeps corals and Pip as colourful in bright light as they are in the shade.
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.1;

  renderer.lighting = createArenaLighting(scene);

  await renderer.init();

  const isWebGLFallback = Boolean(
    (renderer.backend as { readonly isWebGLBackend?: boolean }).isWebGLBackend,
  );
  const pictures = createPictures(renderer, scene, camera, isWebGLFallback);
  const reflections = createReflections(renderer);
  const divePass = createDiveCurtainPass();

  const presetFor = ({
    quality,
  }: ResolvedRendererOptions): QualityPresetConfig => ({
    ...resolveQualityPreset(quality, isWebGLFallback),
    ...presetOverrides,
  });
  const resize = (
    preset: QualityPresetConfig,
    width: number,
    height: number,
    pixelRatio: number,
  ): void => {
    pictures.prepare(preset, pixelRatio);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(Math.max(1, width), Math.max(1, height), false);
    camera.aspect = Math.max(1, width) / Math.max(1, height);
    camera.updateProjectionMatrix();
  };

  let preset = presetFor(options);
  const initialWidth = container.clientWidth || FALLBACK_VIEWPORT_WIDTH;
  const initialHeight = container.clientHeight || FALLBACK_VIEWPORT_HEIGHT;
  resize(preset, initialWidth, initialHeight, pixelRatioFor(preset));

  let disposed = false;

  return {
    canvas,
    isWebGLFallback,
    maxAnisotropy: clampAnisotropy(renderer.getMaxAnisotropy()),
    applyOptions(nextOptions) {
      if (disposed) {
        return;
      }
      preset = presetFor(nextOptions);
      resize(
        preset,
        container.clientWidth || initialWidth,
        container.clientHeight || initialHeight,
        pixelRatioFor(preset),
      );
    },
    setEnvironmentTheme(palette) {
      if (disposed) {
        return;
      }
      scene.environment = reflections.of(palette);
      scene.environmentIntensity = palette.environmentIntensity;
      renderer.toneMappingExposure = palette.toneMappingExposure;
    },
    warmUp() {
      if (disposed) {
        return;
      }
      pictures.warmUp();
      divePass.warmUp(renderer);
    },
    setDive(curtain) {
      divePass.set(curtain);
    },
    setWaterBends(bends) {
      pictures.bend(bends);
    },
    render(shotFocus) {
      if (disposed) {
        return;
      }
      pictures.render(shotFocus);
      divePass.render(renderer);
    },
    setSize(width, height, dpr) {
      if (disposed) {
        return;
      }
      resize(preset, width, height, dpr);
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      scene.environment = null;
      reflections.dispose();
      pictures.dispose();
      divePass.dispose();
      void renderer.dispose();
      canvas.remove();
    },
  };
}
