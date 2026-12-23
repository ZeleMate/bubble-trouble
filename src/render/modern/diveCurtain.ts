import {
  Color,
  ColorManagement,
  CustomBlending,
  NoBlending,
  NoToneMapping,
  OneFactor,
  OneMinusSrcAlphaFactor,
  SRGBColorSpace,
  Vector2,
} from "three";
import {
  dot,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  screenSize,
  screenUV,
  sin,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
  workingToColorSpace,
} from "three/tsl";
import {
  MeshBasicNodeMaterial,
  QuadMesh,
  RenderTarget,
  type Node,
  type WebGPURenderer,
} from "three/webgpu";
import type { DiveCurtain } from "./divePlanner.js";

/** Layers of bubbles from far to near: bubbles per height of the picture, and their speed. */
const LAYERS = [
  { perHeight: 30, speed: 0.72 },
  { perHeight: 19, speed: 0.82 },
  { perHeight: 11.5, speed: 0.94 },
  { perHeight: 7, speed: 1.08 },
  { perHeight: 4.2, speed: 1.25 },
] as const;

/** Bubbles are soft and fast, so on a sharp screen a smaller picture of them will do. */
const MAX_LINES = 800;

/** Draws the wall of bubbles of a dive over the finished picture. It costs nothing in play. */
export interface DiveCurtainPass {
  set(curtain: DiveCurtain | null): void;
  /** Draw it, if there is one. */
  render(renderer: WebGPURenderer): void;
  /** Draw it once without showing anything, to build its shader. */
  warmUp(renderer: WebGPURenderer): void;
  dispose(): void;
}

/** Three random numbers for a cell of a grid, without a slow sine (Hoskins' `hash32`). */
function scatter(cell: Node<"vec2">, seed: number): Node<"vec3"> {
  const mixed = fract(
    vec3(cell.x, cell.y, cell.x)
      .add(seed)
      .mul(vec3(0.1031, 0.103, 0.0973)),
  );
  const stirred = mixed.add(dot(mixed, mixed.yxz.add(33.33)));
  return fract(stirred.xxy.add(stirred.yzz).mul(stirred.zyx));
}

export function createDiveCurtainPass(): DiveCurtainPass {
  const uTop = uniform(-1);
  const uBottom = uniform(-1);
  const uRise = uniform(0);
  const uDeep = uniform(new Color());
  const uLight = uniform(new Color());

  // Work in picture heights with y upwards, so that bubbles are round.
  const at = vec2(
    screenUV.x.mul(screenSize.x).div(screenSize.y),
    screenUV.y.oneMinus(),
  );
  // Both edges are uneven and swell as they rise.
  const swell = sin(at.x.mul(4.3).add(uRise.mul(5)))
    .mul(0.05)
    .add(sin(at.x.mul(9.7).sub(uRise.mul(7))).mul(0.025));
  const top = uTop.add(swell);
  const bottom = uBottom.add(swell);
  /** How far inside the wall a height lies, close to this column of the picture. */
  const depthIn = (height: Node<"float">): Node<"float"> =>
    min(top.sub(height), height.sub(bottom));

  const inside = depthIn(at.y);
  const foam = smoothstep(0, 0.14, inside).oneMinus();
  const water = mix(uDeep, uLight, smoothstep(-0.1, 1.1, at.y));
  let alpha: Node<"float"> = smoothstep(0.03, 0.075, inside);
  // Colour times coverage, from the back to the front.
  let picture: Node<"vec3"> = mix(
    water,
    vec3(0.75, 0.93, 1),
    foam.mul(0.38),
  ).mul(alpha);

  for (const [i, { perHeight, speed }] of LAYERS.entries()) {
    const carried = uRise.mul(speed);
    const grid = vec2(at.x, at.y.sub(carried)).mul(perHeight);
    const row = floor(grid.y);
    // Every row is shifted, or the grid would show.
    const shift = fract(row.mul(0.618034).add(i * 0.37));
    const shifted = vec2(grid.x.add(shift), grid.y);
    const cell = floor(shifted);
    const random = scatter(cell, i * 3.1);
    const middle = random.xy.sub(0.5).mul(0.42).add(0.5);
    const depth = depthIn(cell.y.add(middle.y).div(perHeight).add(carried));
    // The first bubbles run ahead of the wall and are small.
    const radius = mix(0.1, 0.28, random.z).mul(smoothstep(-0.16, 0.12, depth));
    const across = fract(shifted).sub(middle).div(max(radius, 1e-3));
    const out = length(across);
    const soft = (1.2 * perHeight) / 900;
    const disc = smoothstep(1, 0.93 - soft, out);
    const near = min(out, 1).mul(min(out, 1));
    const rim = near.mul(near);
    const glint = smoothstep(0.34, 0.16, length(across.sub(vec2(-0.38, 0.42))));
    const under = smoothstep(0.7, 0.2, length(across.sub(vec2(0.3, -0.45))));
    const cover = disc.mul(
      rim.mul(0.62).add(glint).add(under.mul(0.16)).add(0.1).min(1),
    );
    const shine = mix(uLight, vec3(0.86, 0.97, 1), rim.mul(0.55).add(0.4)).add(
      glint.mul(0.4),
    );
    picture = mix(picture, shine, cover);
    alpha = mix(alpha, 1, cover);
  }

  const flat = { depthTest: false, depthWrite: false, fog: false };
  const material = new MeshBasicNodeMaterial({ ...flat, blending: NoBlending });
  material.name = "DiveCurtainMaterial";
  // The picture below is finished, with its colours as the screen wants them.
  const shown = workingToColorSpace(
    vec4(picture.div(max(alpha, 1e-3)), 1),
    SRGBColorSpace,
  );
  material.fragmentNode = vec4(shown.rgb.mul(alpha), alpha);
  const quad = new QuadMesh(material);

  const small = new RenderTarget(1, 1, { depthBuffer: false });
  const overlay = new MeshBasicNodeMaterial({
    ...flat,
    transparent: true,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });
  overlay.name = "DiveOverlayMaterial";
  overlay.fragmentNode = texture(small.texture);
  const overlayQuad = new QuadMesh(overlay);

  const size = new Vector2();
  let isShown = false;

  const draw = (renderer: WebGPURenderer): void => {
    const { toneMapping, outputColorSpace, autoClear } = renderer;
    const target = renderer.getRenderTarget();
    renderer.getDrawingBufferSize(size);
    size.multiplyScalar(Math.min(1, MAX_LINES / Math.max(1, size.y))).ceil();
    small.setSize(size.x, size.y);
    renderer.toneMapping = NoToneMapping;
    renderer.outputColorSpace = ColorManagement.workingColorSpace;
    renderer.setRenderTarget(small);
    quad.render(renderer);
    renderer.setRenderTarget(target);
    renderer.autoClear = false;
    overlayQuad.render(renderer);
    renderer.toneMapping = toneMapping;
    renderer.outputColorSpace = outputColorSpace;
    renderer.autoClear = autoClear;
  };

  const hide = (): void => {
    isShown = false;
    uTop.value = -1;
    uBottom.value = 2;
  };
  hide();

  return {
    set(curtain) {
      if (curtain === null) {
        hide();
        return;
      }
      isShown = true;
      uTop.value = curtain.top;
      uBottom.value = curtain.bottom;
      uRise.value = curtain.rise;
      uDeep.value.copy(curtain.deep);
      uLight.value.copy(curtain.light);
    },
    render(renderer) {
      if (isShown) {
        draw(renderer);
      }
    },
    warmUp: draw,
    dispose() {
      material.dispose();
      overlay.dispose();
      small.dispose();
    },
  };
}
