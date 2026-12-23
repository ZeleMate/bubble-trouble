import {
  BackSide,
  BufferAttribute,
  Color,
  MaterialBlending,
  Mesh,
  MeshBasicMaterial,
  NeutralToneMapping,
  Scene,
  SphereGeometry,
  Vector4,
  type PerspectiveCamera,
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
  type UniformNode,
} from "three/webgpu";
import type { LevelTheme } from "../../sim/index.js";
import type { ResolvedRendererOptions } from "../renderer.js";
import { createArenaLighting } from "./arenaLighting.js";
import {
  FALLBACK_VIEWPORT_HEIGHT,
  FALLBACK_VIEWPORT_WIDTH,
} from "./cameraPlanner.js";
import { smoothRamp } from "./meshSketch.js";
import {
  resolveQualityPreset,
  resolveSceneResolutionScale,
  type ModernThemePalette,
  type QualityPresetConfig,
} from "./palette3d.js";
import { clampAnisotropy } from "./proceduralTextures.js";
import { MAX_REEF_PULSES } from "./reefPulse.js";
import { createDiveCurtainPass } from "./diveCurtain.js";
import type { DiveCurtain } from "./divePlanner.js";
import type { WaterBend } from "./waterBend.js";

const {
  builtinAOContext,
  emissive,
  exp,
  float,
  length,
  max,
  mrt,
  normalView,
  output,
  pass,
  passTexture,
  renderOutput,
  rtt,
  screenSize,
  screenUV,
  smoothstep,
  uniform,
  vec2,
  vec4,
} = TSL;

/** In stops below FSR1's maximum sharpening; higher is softer. */
const FSR1_SHARPNESS = 0.7;

/** Share of the light that is missing in the corners of the picture. */
const VIGNETTE = 0.42;

/** Tiles away from the action at which a shot is fully out of focus. */
const SHOT_FOCUS_RANGE = 11;
const SHOT_BOKEH_SCALE = 2.4;

/** How strongly the front of a pressure wave catches the light. */
const CREST_LIGHT = 14;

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

/** Where the picture is read from at each point, and how much light the waves gather there. */
function bendPicture(waves: readonly UniformNode<"vec4">[]): {
  readonly at: Node<"vec2">;
  readonly gathered: Node<"float">;
} {
  // Work in picture heights, or a ring would be an ellipse on a wide screen.
  const perHeight = vec2(screenSize.x.div(screenSize.y), 1);
  let at: Node<"vec2"> = screenUV;
  let gathered: Node<"float"> = float(1);
  for (const wave of waves) {
    const away = screenUV.sub(wave.xy).mul(perHeight);
    const distance = max(length(away), 1e-4);
    // The front gets wider as it spreads out.
    const offset = distance.sub(wave.z).div(wave.z.mul(0.16).add(0.022));
    const front = exp(offset.mul(offset).negate());
    at = at.sub(away.div(distance).div(perHeight).mul(front).mul(wave.w));
    // Light at the edge of the front, shade just behind it.
    gathered = gathered.add(front.mul(offset).mul(wave.w).mul(CREST_LIGHT));
  }
  return { at, gathered };
}

/** Height of a ripple in the reflected water surface, from 0 to 1. */
function surfaceRipple(x: number, z: number): number {
  return (
    0.5 +
    0.25 * Math.sin(x * 1.9 + Math.sin(z * 1.3) * 1.6) +
    0.25 * Math.sin(z * 2.3 + Math.sin(x * 1.1) * 1.9)
  );
}

/**
 * Bake what shiny things reflect: water that brightens towards a rippled window of
 * daylight overhead, dark reef along the horizon, and sand that throws warm light back up.
 */
function buildBiomeStudioEnv(
  pmremGenerator: PMREMGenerator,
  palette: ModernThemePalette,
): CubeRenderTarget {
  const envScene = new Scene();
  const zenith = new Color(palette.iblZenithColor);
  const horizon = new Color(palette.iblHorizonColor);
  const nadir = new Color(palette.iblNadirColor);
  const sand = new Color(palette.seabed);
  const warm = new Color(palette.iblWarmBounceColor);
  const cool = new Color(palette.iblCoolBounceColor);

  const dome = new SphereGeometry(20, 96, 64);
  const position = dome.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const color = new Color();
  const mark = new Color();
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i) / 20;
    const y = position.getY(i) / 20;
    const z = position.getZ(i) / 20;
    if (y >= 0) {
      color.lerpColors(horizon, zenith, smoothRamp(0.05, 0.85, y) * 0.75);
      const ripple = surfaceRipple(x * 7, z * 7);
      const window = smoothRamp(0.74, 0.88, y + (ripple - 0.5) * 0.12);
      color.lerp(mark.copy(zenith).multiplyScalar(2.6 + ripple * 2.2), window);
      const angle = Math.atan2(z, x);
      const reef =
        0.1 +
        0.09 * Math.sin(angle * 5 + 1) +
        0.06 * Math.sin(angle * 11) +
        0.03 * Math.sin(angle * 23);
      color.lerp(mark.copy(nadir).multiplyScalar(0.8), y < reef ? 0.75 : 0);
      // Lamps and lit coral show as soft spots left and right.
      const glow = smoothRamp(
        0.32,
        0.02,
        Math.hypot(Math.abs(x) - 0.96, y - 0.14),
      );
      color.lerp(mark.copy(warm).multiplyScalar(1.7), glow);
      const chill = smoothRamp(
        0.36,
        0.02,
        Math.hypot(Math.abs(z) - 0.95, y - 0.24),
      );
      color.lerp(mark.copy(cool).multiplyScalar(1.2), chill * 0.8);
    } else {
      color.lerpColors(nadir, sand, smoothRamp(0.05, 0.6, -y) * 0.42);
    }
    color.toArray(colors, i * 3);
  }
  dome.setAttribute("color", new BufferAttribute(colors, 3));
  const material = new MeshBasicMaterial({
    vertexColors: true,
    side: BackSide,
  });
  envScene.add(new Mesh(dome, material));

  try {
    return pmremGenerator.fromScene(envScene, 0.04);
  } finally {
    envScene.clear();
    dome.dispose();
    material.dispose();
  }
}

/**
 * Initialize Three.js WebGPURenderer (with transparent WebGL2 fallback), boot-baked
 * studio PMREM IBL, and native TSL RenderPipeline (half-res GTAO and FSR1 upscaling on
 * high; selective HDR ACES Bloom on both presets). `presetOverrides` lets the frame benchmark in
 * `scripts/bench/` switch one effect off at a time.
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
  const resolvePreset = (
    nextOptions: ResolvedRendererOptions,
  ): QualityPresetConfig => ({
    ...resolveQualityPreset(nextOptions.quality, isWebGLFallback),
    ...presetOverrides,
  });
  const maxAnisotropy = clampAnisotropy(renderer.getMaxAnisotropy());
  const pmremGenerator = new PMREMGenerator(renderer);
  const pmremCache = new Map<LevelTheme, CubeRenderTarget>();

  const initialW = Math.max(
    1,
    container.clientWidth || FALLBACK_VIEWPORT_WIDTH,
  );
  const initialH = Math.max(
    1,
    container.clientHeight || FALLBACK_VIEWPORT_HEIGHT,
  );

  const renderPipeline = new RenderPipeline(renderer);
  const shotPipeline = new RenderPipeline(renderer);
  const shotFocusDistance = uniform(5);
  /** Middle, radius and shift of each wave that bends the picture. */
  const bendUniforms = Array.from({ length: MAX_REEF_PULSES }, () =>
    uniform(new Vector4(0, 0, 0, 0)),
  );
  const bent = bendPicture(bendUniforms);
  let shotPipelineReady = false;
  let shotPipelineWarm = false;
  let disposableNodes: { dispose(): void }[] = [];
  let activePipelineKey = "";

  const rebuildPipeline = (
    preset: QualityPresetConfig,
    pixelRatio: number,
  ): void => {
    const scale = resolveSceneResolutionScale(preset, pixelRatio);
    const key = `${preset.quality}:${String(scale)}`;
    if (key === activePipelineKey) {
      return;
    }
    activePipelineKey = key;
    renderer.shadowMap.enabled = preset.shadowsEnabled;

    for (const node of disposableNodes) {
      node.dispose();
    }
    disposableNodes = [];

    const scenePass = pass(scene, camera);
    scenePass.setResolutionScale(scale);
    const scenePassColor = scenePass.getTextureNode("output");
    disposableNodes.push(scenePass);

    // @types/three models TSL Node via a NodeClass & interface intersection
    /* eslint-disable @typescript-eslint/no-unsafe-class-instance-assignment */
    let glow: TextureNode | null = null;
    if (preset.bloomEnabled) {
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
      disposableNodes.push(bloomPass);
      glow = textureOf(bloomPass);
    }

    if (preset.gtaoEnabled) {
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
      disposableNodes.push(prePass, aoPass);
    }

    // FSR1 works on the final display colours, so tone mapping has to come first. The
    // explicit render target keeps its input small: `fsr1` alone would resize it.
    const upscaled = scale < 1;
    const finish = (pipeline: RenderPipeline, picture: TextureNode): void => {
      const seen = picture.sample(bent.at);
      let composed: Node<"vec4"> = (
        glow === null ? seen : seen.add(glow.sample(bent.at))
      ).mul(bent.gathered);
      // Dimmer corners draw the eye to the Arena.
      const fromMiddle = screenUV.sub(0.5).length();
      composed = composed.mul(
        smoothstep(0.38, 0.86, fromMiddle).mul(VIGNETTE).oneMinus(),
      );
      pipeline.outputColorTransform = !upscaled;
      if (upscaled) {
        const smallPicture = rtt(
          renderOutput(
            composed,
            renderer.toneMapping,
            renderer.outputColorSpace,
          ),
          null,
          null,
          { depthBuffer: false, resolutionScale: scale },
        );
        const fsrPass = fsr1(smallPicture, FSR1_SHARPNESS);
        disposableNodes.push(smallPicture, fsrPass);
        composed = fsrPass;
      }
      pipeline.outputNode = composed;
      pipeline.needsUpdate = true;
    };
    finish(renderPipeline, scenePassColor);

    shotPipelineReady = preset.shotDepthOfField;
    shotPipelineWarm = false;
    if (shotPipelineReady) {
      const blurred = dof(
        scenePassColor,
        scenePass.getViewZNode(),
        shotFocusDistance,
        SHOT_FOCUS_RANGE,
        SHOT_BOKEH_SCALE,
      );
      disposableNodes.push(blurred);
      // Its texture alone would not make the renderer draw the blur first, so it is tied to
      // the node that does.
      const blurPass = blurred as unknown as PassNode;
      finish(shotPipeline, passTexture(blurPass, textureOf(blurred).value));
    }
    /* eslint-enable @typescript-eslint/no-unsafe-class-instance-assignment */
  };

  const applyPresetSizing = (
    nextOptions: ResolvedRendererOptions,
    width: number,
    height: number,
  ): void => {
    const preset = resolvePreset(nextOptions);
    const rawDpr =
      typeof window !== "undefined" &&
      typeof window.devicePixelRatio === "number"
        ? window.devicePixelRatio
        : 1;
    resize(preset, width, height, Math.max(1, Math.min(preset.maxDpr, rawDpr)));
  };

  const resize = (
    preset: QualityPresetConfig,
    width: number,
    height: number,
    pixelRatio: number,
  ): void => {
    rebuildPipeline(preset, pixelRatio);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(Math.max(1, width), Math.max(1, height), false);
    camera.aspect = Math.max(1, width) / Math.max(1, height);
    camera.updateProjectionMatrix();
  };

  const divePass = createDiveCurtainPass();

  let activeOptions = options;
  applyPresetSizing(options, initialW, initialH);

  let disposed = false;

  return {
    canvas,
    isWebGLFallback,
    maxAnisotropy,
    applyOptions(nextOptions) {
      if (disposed) {
        return;
      }
      activeOptions = nextOptions;
      const w = Math.max(1, container.clientWidth || initialW);
      const h = Math.max(1, container.clientHeight || initialH);
      applyPresetSizing(nextOptions, w, h);
    },
    setEnvironmentTheme(palette) {
      if (disposed) {
        return;
      }
      let envTarget = pmremCache.get(palette.theme);
      if (envTarget === undefined) {
        envTarget = buildBiomeStudioEnv(pmremGenerator, palette);
        pmremCache.set(palette.theme, envTarget);
      }
      scene.environment = envTarget.texture;
      scene.environmentIntensity = palette.environmentIntensity;
      renderer.toneMappingExposure = palette.toneMappingExposure;
    },
    warmUp() {
      if (disposed) {
        return;
      }
      if (shotPipelineReady && !shotPipelineWarm) {
        // Build its shaders together with the others, or the first shot would stutter. This
        // picture is never seen: the first one that the blur makes is empty.
        shotPipelineWarm = true;
        shotPipeline.render();
      }
      renderPipeline.render();
      divePass.warmUp(renderer);
    },
    setDive(curtain) {
      divePass.set(curtain);
    },
    setWaterBends(bends) {
      for (const [i, wave] of bendUniforms.entries()) {
        const bend = bends[i];
        wave.value.set(
          bend?.u ?? 0,
          bend?.v ?? 0,
          bend?.radius ?? 0,
          bend?.shift ?? 0,
        );
      }
    },
    render(shotFocus) {
      if (disposed) {
        return;
      }
      if (shotPipelineReady && !shotPipelineWarm) {
        // Build its shaders together with the others, or the first shot would stutter. This
        // picture is never seen: the first one that the blur makes is empty.
        shotPipelineWarm = true;
        shotPipeline.render();
      }
      if (shotFocus !== undefined && shotPipelineReady) {
        shotFocusDistance.value = shotFocus;
        shotPipeline.render();
      } else {
        renderPipeline.render();
      }
      divePass.render(renderer);
    },
    setSize(width, height, dpr) {
      if (disposed) {
        return;
      }
      resize(resolvePreset(activeOptions), width, height, dpr);
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      scene.environment = null;
      for (const target of pmremCache.values()) {
        target.dispose();
      }
      pmremCache.clear();
      pmremGenerator.dispose();
      for (const node of disposableNodes) {
        node.dispose();
      }
      disposableNodes = [];
      renderPipeline.dispose();
      shotPipeline.dispose();
      divePass.dispose();
      void renderer.dispose();
      canvas.remove();
    },
  };
}
