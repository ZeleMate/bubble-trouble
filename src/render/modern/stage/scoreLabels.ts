import {
  CanvasTexture,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  type Texture,
} from "three";
import type { PlannedScorePopup3d } from "../vfxPlanner3d.js";
import type { Rehearsal } from "./rehearsal.js";
import { SpareObjects } from "./spareObjects.js";
import type { Stage, StageFrame, StageView } from "./stage.js";

const MAX_LABELS = 12;
const MAX_TEXTURES = 64;
const WIDTH = 512;
const HEIGHT = 160;
/** How wide a label is in the world. */
const SIZES: Readonly<Record<PlannedScorePopup3d["emphasis"], number>> = {
  normal: 2.1,
  combo: 3.1,
  mega: 4.4,
};

type Label = Pick<PlannedScorePopup3d, "label" | "color" | "emphasis">;

function drawLabel({ label, color, emphasis }: Label): Texture {
  const canvas =
    typeof document !== "undefined"
      ? document.createElement("canvas")
      : ({} as HTMLCanvasElement);
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx =
    typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
  if (ctx !== null) {
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    const font = (px: number): string =>
      `italic 900 ${String(px)}px "Arial Rounded MT Bold", "Arial Black", system-ui, sans-serif`;
    const fullSize = emphasis === "normal" ? 92 : 104;
    ctx.font = font(fullSize);
    // Long labels shrink until they fit.
    const room = (WIDTH - 56) / Math.max(1, ctx.measureText(label).width);
    ctx.font = font(Math.floor(fullSize * Math.min(1, room)));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = 26;
    ctx.strokeStyle = "#0A1030";
    ctx.strokeText(label, WIDTH / 2, 86);
    const fill = ctx.createLinearGradient(0, 40, 0, 124);
    fill.addColorStop(0, "#FFFFFF");
    fill.addColorStop(0.42, color);
    fill.addColorStop(1, emphasis === "normal" ? color : "#FF8A2A");
    ctx.fillStyle = fill;
    ctx.fillText(label, WIDTH / 2, 82);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Drawn labels. The same few scores come up all the time, so the oldest ones go first. */
class LabelTextures {
  private readonly drawn = new Map<string, Texture>();

  get(label: Label): Texture {
    const key = `${label.label}|${label.color}|${label.emphasis}`;
    let texture = this.drawn.get(key);
    if (texture === undefined) {
      this.makeRoom();
      texture = drawLabel(label);
      this.drawn.set(key, texture);
    }
    return texture;
  }

  dispose(): void {
    for (const texture of this.drawn.values()) texture.dispose();
  }

  private makeRoom(): void {
    const [oldest] = this.drawn;
    if (oldest === undefined || this.drawn.size < MAX_TEXTURES) return;
    const [key, texture] = oldest;
    texture.dispose();
    this.drawn.delete(key);
  }
}

/** Points and praise that pop up over the Arena, like stickers. */
export class ScoreLabels implements StageView {
  private readonly stage: Stage;
  private readonly textures = new LabelTextures();
  private readonly sprites: SpareObjects<Sprite>;

  constructor(stage: Stage) {
    this.stage = stage;
    this.sprites = new SpareObjects(stage.scene, MAX_LABELS, () => {
      const sprite = new Sprite(
        new SpriteMaterial({
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      );
      sprite.name = "vfx_score_popup";
      sprite.renderOrder = 3;
      return sprite;
    });
  }

  sync({ plan }: StageFrame): void {
    this.sprites.show(plan.scorePopups, (sprite, popup) => {
      this.place(sprite, popup);
    });
  }

  rehearse(rehearsal: Rehearsal): void {
    const sprite = this.sprites.first();
    this.write(sprite, { label: "100", color: "#FFFFFF", emphasis: "normal" });
    rehearsal.object(sprite);
  }

  dispose(): void {
    this.sprites.dispose();
    this.textures.dispose();
  }

  private write({ material }: Sprite, label: Label): void {
    const texture = this.textures.get(label);
    if (material.map === texture) return;
    material.map = texture;
    material.needsUpdate = true;
  }

  private place(sprite: Sprite, popup: PlannedScorePopup3d): void {
    const { x, y, z, progress } = popup;
    const eye = this.stage.camera.position;
    const distance = Math.hypot(eye.x - x, eye.y - y, eye.z - z);
    // It pops up too big and settles, slightly tilted, like a sticker.
    const width =
      SIZES[popup.emphasis] *
      (popup.pop * Math.max(0.85, Math.min(1.5, distance / 14)));
    sprite.position.set(x, y + 0.3, z);
    sprite.scale.set(width, width * (HEIGHT / WIDTH), 1);
    this.write(sprite, popup);
    sprite.material.rotation =
      Math.sin(x * 5.1 + z * 3.7) * 0.12 * (1 - progress);
    sprite.material.opacity =
      progress > 0.7 ? Math.max(0.15, (1 - progress) / 0.3) : 1;
  }
}
