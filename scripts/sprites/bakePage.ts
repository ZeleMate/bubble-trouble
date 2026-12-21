/** Browser side of `pnpm run sprites:bake`: draws one pose and returns its pixels. */
import {
  DirectionalLight,
  HemisphereLight,
  OrthographicCamera,
  Scene,
  WebGLRenderer,
} from "three";
import {
  createBubbleShell,
  createDriftUrchinModel,
  createHatchingShell,
  createInkSquidModel,
  createInkTrapModel,
  createPinchCrabModel,
  createPipModel,
  createVoltJellyModel,
  type CastModel,
  type CastPose,
} from "../../src/render/cast/index.js";
import {
  hatchProgress,
  type BakedCreature,
  type BakedShell,
} from "./castFrames.js";

export interface BakeRequest {
  readonly creature: BakedCreature;
  readonly shell: BakedShell;
  readonly frame: number;
  readonly pose: Partial<CastPose>;
  readonly size: number;
}

declare global {
  interface Window {
    /** Draws a pose and returns base64 RGBA, premultiplied, top row first. */
    bakeFrame?: (request: BakeRequest) => string;
  }
}

/** Half the width of the view, in body radii. */
const VIEW_RADIUS = 1.39;
/** Raised three-quarter view, so faces stay readable in most headings. */
const VIEW_ELEVATION = 0.5;

const scene = new Scene();
scene.add(new HemisphereLight("#fff4e0", "#5a3a90", 1.15));
const key = new DirectionalLight("#fffaf0", 2.5);
key.position.set(-3, 6, 5);
const fill = new DirectionalLight("#8fb4ff", 0.8);
fill.position.set(5, -1, -3);
scene.add(key, fill);

const camera = new OrthographicCamera(
  -VIEW_RADIUS,
  VIEW_RADIUS,
  VIEW_RADIUS,
  -VIEW_RADIUS,
  0.1,
  30,
);
camera.position.set(
  0,
  Math.sin(VIEW_ELEVATION) * 10,
  Math.cos(VIEW_ELEVATION) * 10,
);
camera.lookAt(0, 0, 0);

const renderer = new WebGLRenderer({ antialias: true, alpha: true });
renderer.setClearColor(0x000000, 0);

const models: Record<BakedCreature, CastModel> = {
  pip: createPipModel(),
  drift_urchin: createDriftUrchinModel(),
  pinch_crab: createPinchCrabModel(),
  ink_squid: createInkSquidModel(),
  volt_jelly: createVoltJellyModel(),
  ink_trap: createInkTrapModel(),
};
const bubble = createBubbleShell();
const egg = createHatchingShell();
scene.add(
  bubble,
  egg.root,
  ...Object.values(models).map((model) => model.root),
);

window.bakeFrame = ({ creature, shell, frame, pose, size }) => {
  renderer.setSize(size, size, false);
  for (const [name, model] of Object.entries(models)) {
    model.root.visible = name === creature;
  }
  bubble.visible = shell === "trapped";
  egg.root.visible = shell === "hatching";
  egg.set(hatchProgress(frame), Math.sin((frame * Math.PI) / 2));
  models[creature].pose(pose);
  renderer.render(scene, camera);

  const gl = renderer.getContext();
  const pixels = new Uint8Array(size * size * 4);
  gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  // WebGL returns the bottom row first.
  const rows: string[] = [];
  for (let y = size - 1; y >= 0; y -= 1) {
    rows.push(
      String.fromCharCode(...pixels.subarray(y * size * 4, (y + 1) * size * 4)),
    );
  }
  return btoa(rows.join(""));
};
