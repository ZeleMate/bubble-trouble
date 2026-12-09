import {
  ACESFilmicToneMapping,
  type PerspectiveCamera,
  type Scene,
} from "three";
import { ao } from "three/addons/tsl/display/GTAONode.js";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { dof } from "three/addons/tsl/display/DepthOfFieldNode.js";
import { RenderPipeline, TSL, WebGPURenderer, type Node } from "three/webgpu";
import type { ResolvedRendererOptions } from "../renderer.js";
import {
  FALLBACK_VIEWPORT_HEIGHT,
  FALLBACK_VIEWPORT_WIDTH,
} from "./cameraPlanner.js";
import { resolveQualityPreset } from "./palette3d.js";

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
  applyOptions(options: ResolvedRendererOptions): void;
  /** Move the depth-of-field focal plane; called whenever the camera pose changes. */
  setFocusDistance(distance: number): void;
  render(): void;
  setSize(width: number, height: number, dpr: number): void;
  dispose(): void;
}

/**
 * Initialize Three.js WebGPURenderer (with transparent WebGL2 fallback) and native
 * TSL RenderPipeline (GTAO, selective HDR ACES Bloom, and tilt-shift Depth of Field on high;
 * HDR Bloom only on balanced / WebGL2 fallback).
 */
export async function createWebGpuRenderBackend(
  container: HTMLElement,
  scene: Scene,
  camera: PerspectiveCamera,
  options: ResolvedRendererOptions,
): Promise<ModernRenderBackend> {
  const doc = container.ownerDocument;
  const canvas = doc.createElement("canvas");
  canvas.style.display = "block";
  canvas.style.width = "100%";
  canvas.style.height = "100%";

  const renderer = new WebGPURenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;

  await renderer.init();

  const isWebGLFallback = Boolean(
    (renderer.backend as { readonly isWebGLBackend?: boolean }).isWebGLBackend,
  );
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
    const preset = resolveQualityPreset(nextOptions.quality, isWebGLFallback);
    const key = `${preset.quality}:${String(isWebGLFallback)}`;
    if (key === activeQualityKey) {
      return;
    }
    activeQualityKey = key;

    for (const node of disposableNodes) {
      node.dispose();
    }
    disposableNodes = [];

    const scenePass = pass(scene, camera);
    scenePass.setMRT(mrt({ output, emissive }));

    const scenePassColor = scenePass.getTextureNode("output");
    const emissivePass = scenePass.getTextureNode("emissive");
    const bloomPass = bloom(
      emissivePass,
      preset.bloomStrength,
      preset.bloomRadius,
      preset.bloomThreshold,
    );
    disposableNodes.push(scenePass, bloomPass);

    if (preset.gtaoEnabled) {
      const prePass = pass(scene, camera);
      prePass.setMRT(mrt({ output: normalView }));
      const aoPass = ao(
        prePass.getTextureNode("depth"),
        prePass.getTextureNode(),
        camera,
      );
      scenePass.contextNode = builtinAOContext(
        aoPass.getTextureNode().sample(screenUV).r,
      );
      disposableNodes.push(prePass, aoPass);
    }

    if (preset.dofEnabled) {
      // @types/three models TSL Node via a NodeClass & interface intersection
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      const dofInput: Node = scenePassColor.add(bloomPass);
      const dofPass = dof(
        dofInput,
        scenePass.getViewZNode(),
        focusDistanceUniform,
        16,
        1.2,
      );
      disposableNodes.push(dofPass);
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      renderPipeline.outputNode = dofPass;
    } else {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      renderPipeline.outputNode = scenePassColor.add(bloomPass);
    }
    renderPipeline.needsUpdate = true;
  };

  const applyPresetSizing = (
    nextOptions: ResolvedRendererOptions,
    width: number,
    height: number,
  ): void => {
    const preset = resolveQualityPreset(nextOptions.quality, isWebGLFallback);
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
    applyOptions(nextOptions) {
      if (disposed) {
        return;
      }
      rebuildPipeline(nextOptions);
      const w = Math.max(1, container.clientWidth || initialW);
      const h = Math.max(1, container.clientHeight || initialH);
      applyPresetSizing(nextOptions, w, h);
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
