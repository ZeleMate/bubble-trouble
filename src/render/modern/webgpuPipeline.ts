import {
  ACESFilmicToneMapping,
  BackSide,
  Color,
  CylinderGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Scene,
  type BufferGeometry,
  type Material,
  type PerspectiveCamera,
} from "three";
import { ao } from "three/addons/tsl/display/GTAONode.js";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { dof } from "three/addons/tsl/display/DepthOfFieldNode.js";
import {
  PMREMGenerator,
  RenderPipeline,
  TSL,
  WebGPURenderer,
  type CubeRenderTarget,
  type Node,
} from "three/webgpu";
import type { LevelTheme } from "../../sim/index.js";
import type { ResolvedRendererOptions } from "../renderer.js";
import {
  FALLBACK_VIEWPORT_HEIGHT,
  FALLBACK_VIEWPORT_WIDTH,
} from "./cameraPlanner.js";
import {
  resolveQualityPreset,
  type ModernThemePalette,
  type QualityPresetConfig,
} from "./palette3d.js";
import { clampAnisotropy } from "./proceduralTextures.js";

const {
  builtinAOContext,
  emissive,
  mrt,
  normalView,
  output,
  pass,
  screenUV,
  uniform,
} = TSL;

/** Imperative WebGPU / WebGL2 pipeline seam allowing headless testing of ModernRenderer. */
export interface ModernRenderBackend {
  readonly canvas: HTMLCanvasElement;
  readonly isWebGLFallback: boolean;
  readonly maxAnisotropy: number;
  applyOptions(options: ResolvedRendererOptions): void;
  /** Bake/bind per-biome studio PMREM reflection dome and exposure. */
  setEnvironmentTheme(palette: ModernThemePalette): void;
  /** Move the depth-of-field focal plane; called whenever the camera pose changes. */
  setFocusDistance(distance: number): void;
  render(): void;
  setSize(width: number, height: number, dpr: number): void;
  dispose(): void;
}

function buildBiomeStudioEnv(
  pmremGenerator: PMREMGenerator,
  palette: ModernThemePalette,
): CubeRenderTarget {
  const envScene = new Scene();
  envScene.background = new Color(palette.iblNadirColor);

  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];

  const addPanel = (
    geo: BufferGeometry,
    colorHex: string,
    hdrGain: number,
    px: number,
    py: number,
    pz: number,
    rx: number,
    ry: number,
    side: typeof DoubleSide | typeof BackSide = DoubleSide,
  ): void => {
    const color = new Color(colorHex).multiplyScalar(hdrGain);
    const mat = new MeshBasicMaterial({ color, side });
    const mesh = new Mesh(geo, mat);
    mesh.position.set(px, py, pz);
    mesh.rotation.set(rx, ry, 0);
    envScene.add(mesh);
    geometries.push(geo);
    materials.push(mat);
  };

  // Dark abyssal nadir floor
  addPanel(
    new PlaneGeometry(40, 40),
    palette.iblNadirColor,
    1,
    0,
    -8,
    0,
    -Math.PI / 2,
    0,
  );

  // Deep underwater horizon ring
  addPanel(
    new CylinderGeometry(18, 18, 14, 24, 1, true),
    palette.iblHorizonColor,
    1,
    0,
    1,
    0,
    0,
    0,
    BackSide,
  );

  // 3 crisp Snell's-window overhead specular strips for sharp glass & bronze highlights
  // without flooding the PMREM diffuse irradiance mip levels
  for (const offsetZ of [-3.5, 0, 3.5]) {
    addPanel(
      new PlaneGeometry(8, 1.15),
      palette.iblZenithColor,
      2.2,
      0,
      12,
      offsetZ,
      Math.PI / 2,
      0,
    );
  }

  // Slim warm lateral brazier accent strips (left/right) and cool abyssal accent strips (fore/aft)
  addPanel(
    new PlaneGeometry(7, 2.2),
    palette.iblWarmBounceColor,
    1.15,
    -15,
    2.5,
    0,
    0,
    Math.PI / 2,
  );
  addPanel(
    new PlaneGeometry(7, 2.2),
    palette.iblWarmBounceColor,
    1.05,
    15,
    2.5,
    0,
    0,
    -Math.PI / 2,
  );
  addPanel(
    new PlaneGeometry(7, 2.2),
    palette.iblCoolBounceColor,
    0.95,
    0,
    2.5,
    -15,
    0,
    0,
  );
  addPanel(
    new PlaneGeometry(7, 2.2),
    palette.iblCoolBounceColor,
    0.95,
    0,
    2.5,
    15,
    0,
    Math.PI,
  );

  try {
    return pmremGenerator.fromScene(envScene, 0.04);
  } finally {
    envScene.clear();
    for (const geo of geometries) {
      geo.dispose();
    }
    for (const mat of materials) {
      mat.dispose();
    }
  }
}

/**
 * Initialize Three.js WebGPURenderer (with transparent WebGL2 fallback), boot-baked
 * studio PMREM IBL, and native TSL RenderPipeline (half-res GTAO, selective HDR ACES
 * Bloom, and hero-tracking distance Depth of Field on high; HDR Bloom only on balanced / WebGL2).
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
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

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

  const focusDistanceUniform = uniform(28);
  const renderPipeline = new RenderPipeline(renderer);
  let disposableNodes: { dispose(): void }[] = [];
  let activeQualityKey = "";

  const rebuildPipeline = (nextOptions: ResolvedRendererOptions): void => {
    const preset = resolvePreset(nextOptions);
    const key = `${preset.quality}:${String(isWebGLFallback)}`;
    if (key === activeQualityKey) {
      return;
    }
    activeQualityKey = key;
    renderer.shadowMap.enabled = preset.shadowsEnabled;

    for (const node of disposableNodes) {
      node.dispose();
    }
    disposableNodes = [];

    const scenePass = pass(scene, camera);
    const scenePassColor = scenePass.getTextureNode("output");
    disposableNodes.push(scenePass);

    // @types/three models TSL Node via a NodeClass & interface intersection

    let composed: Node = scenePassColor;
    if (preset.bloomEnabled) {
      scenePass.setMRT(mrt({ output, emissive }));
      const bloomPass = bloom(
        scenePass.getTextureNode("emissive"),
        preset.bloomStrength,
        preset.bloomRadius,
        preset.bloomThreshold,
      );
      bloomPass.setResolutionScale(isWebGLFallback ? 0.25 : 0.5);
      disposableNodes.push(bloomPass);
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      composed = scenePassColor.add(bloomPass);
    }

    if (preset.gtaoEnabled) {
      const prePass = pass(scene, camera);
      prePass.setMRT(mrt({ output: normalView }));
      const aoPass = ao(
        prePass.getTextureNode("depth"),
        prePass.getTextureNode(),
        camera,
      );
      aoPass.resolutionScale = preset.gtaoResolutionScale;
      aoPass.samples.value = preset.gtaoSamples;
      scenePass.contextNode = builtinAOContext(
        aoPass.getTextureNode().sample(screenUV).r,
      );
      disposableNodes.push(prePass, aoPass);
    }

    if (preset.dofEnabled) {
      const dofPass = dof(
        composed,
        scenePass.getViewZNode(),
        focusDistanceUniform,
        preset.dofFocalLength,
        preset.dofBokehScale,
      );
      disposableNodes.push(dofPass);
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      renderPipeline.outputNode = dofPass;
    } else {
      renderPipeline.outputNode = composed;
    }
    renderPipeline.needsUpdate = true;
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
    const clampedDpr = Math.max(1, Math.min(preset.maxDpr, rawDpr));
    renderer.setPixelRatio(clampedDpr);
    renderer.setSize(Math.max(1, width), Math.max(1, height), false);
    camera.aspect = Math.max(1, width) / Math.max(1, height);
    camera.updateProjectionMatrix();
  };

  rebuildPipeline(options);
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
      rebuildPipeline(nextOptions);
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
    setFocusDistance(distance) {
      focusDistanceUniform.value = distance;
    },
    render() {
      if (disposed) {
        return;
      }
      renderPipeline.render();
    },
    setSize(width, height, dpr) {
      if (disposed) {
        return;
      }
      renderer.setPixelRatio(dpr);
      renderer.setSize(Math.max(1, width), Math.max(1, height), false);
      camera.aspect = Math.max(1, width) / Math.max(1, height);
      camera.updateProjectionMatrix();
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
      void renderer.dispose();
      canvas.remove();
    },
  };
}
