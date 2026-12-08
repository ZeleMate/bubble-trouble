/** Code-drawn art: shapes are painted large with gradients, then sampled down to hard-edged pixels. */

export const CELL = 40;
const SUPERSAMPLE = 4;

type Ctx = CanvasRenderingContext2D;
type Paint = (g: Ctx) => void;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  if (g === null) {
    throw new Error("The prototype needs a 2D canvas context.");
  }
  return [canvas, g];
}

function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Reduce to a 256-color-era look with ordered dithering and hard alpha edges. */
function quantize(g: Ctx, w: number, h: number, step: number): void {
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const p = i / 4;
    const bayer = BAYER[((Math.floor(p / w) % 4) << 2) + ((p % w) % 4)] ?? 0;
    const offset = ((bayer + 0.5) / 16) * step;
    for (let c = 0; c < 3; c += 1) {
      d[i + c] = Math.floor(((d[i + c] ?? 0) + offset) / step) * step;
    }
    d[i + 3] = (d[i + 3] ?? 0) > 120 ? 255 : 0;
  }
  g.putImageData(img, 0, 0);
}

/** Paint in a 40x40 space centred on (0, 0). */
function bake(paint: Paint): HTMLCanvasElement {
  const [big, bg] = makeCanvas(CELL * SUPERSAMPLE, CELL * SUPERSAMPLE);
  bg.scale(SUPERSAMPLE, SUPERSAMPLE);
  bg.translate(CELL / 2, CELL / 2);
  bg.lineCap = "round";
  bg.lineJoin = "round";
  paint(bg);
  const [out, g] = makeCanvas(CELL, CELL);
  g.imageSmoothingQuality = "high";
  g.drawImage(big, 0, 0, CELL, CELL);
  quantize(g, CELL, CELL, 17);
  return out;
}

function disc(g: Ctx, x: number, y: number, rx: number, ry = rx, rot = 0) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
}

function sphere(
  g: Ctx,
  r: number,
  stops: readonly [number, string][],
  outline: string,
): void {
  const grad = g.createRadialGradient(-r * 0.35, -r * 0.4, 1, 0, 0, r * 1.08);
  for (const [at, color] of stops) {
    grad.addColorStop(at, color);
  }
  disc(g, 0, 0, r);
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = outline;
  g.lineWidth = 1.2;
  g.stroke();
}

function pearlBubble(g: Ctx): void {
  sphere(
    g,
    19,
    [
      [0, "#ffffff"],
      [0.3, "#dcf3ff"],
      [0.65, "#a9c3f5"],
      [1, "#5a62c4"],
    ],
    "#252a7c",
  );
  g.save();
  disc(g, 0, 0, 18);
  g.clip();
  // Mother-of-pearl sheen: pink below, aqua to the right.
  g.lineWidth = 4;
  g.strokeStyle = "rgba(255, 150, 222, 0.6)";
  g.beginPath();
  g.arc(0, 0, 13.5, 0.75, 2.2);
  g.stroke();
  g.strokeStyle = "rgba(90, 236, 230, 0.65)";
  g.beginPath();
  g.arc(0, 0, 13.5, -0.5, 0.6);
  g.stroke();
  g.restore();
  g.fillStyle = "#ffffff";
  disc(g, -7, -9, 5, 2.8, -0.65);
  g.fill();
}

function blueBubble(g: Ctx): void {
  sphere(
    g,
    19,
    [
      [0, "#a9d4ff"],
      [0.2, "#3f7dff"],
      [0.6, "#1737dc"],
      [1, "#060b66"],
    ],
    "#02053a",
  );
  g.strokeStyle = "rgba(96, 200, 255, 0.75)";
  g.lineWidth = 2;
  g.beginPath();
  g.arc(0, 0, 15.5, 0.5, 1.9);
  g.stroke();
  g.fillStyle = "#ffffff";
  disc(g, -7, -9, 4, 2.2, -0.65);
  g.fill();
  // One dot for one bounce, so the tier never depends on colour alone.
  g.fillStyle = "#e8f7ff";
  disc(g, 0, 1, 2.8);
  g.fill();
}

function jewelBubble(frame: number): Paint {
  return (g) => {
    pearlBubble(g);
    const face = (points: readonly number[], color: string): void => {
      g.beginPath();
      for (let i = 0; i < points.length; i += 2) {
        g.lineTo(points[i] ?? 0, points[i + 1] ?? 0);
      }
      g.closePath();
      g.fillStyle = color;
      g.fill();
    };
    // A tall hexagonal sea crystal.
    face([0, -14, 9, -7, 9, 6, 0, 14, -9, 6, -9, -7], "#05583f");
    face([0, -12, 0, 12, -7, 5, -7, -6], "#2ee59d");
    face([0, -12, 7, -6, 7, 5, 0, 12], "#0fa36e");
    face([0, -12, 4, -5, 0, 0, -4, -5], "#b6ffe0");
    face([0, 0, 4, 4, 0, 12, -4, 4], "#17c585");
    g.fillStyle = "#ffffff";
    disc(g, -3 + frame * 2, -7 + frame * 3, 1.5);
    g.fill();
  };
}

/** Pip is a round brass-gold puffer with teal fins, seen from the side and facing right. */
function pip(frame: number, angle: number, pushing: boolean): Paint {
  return (g) => {
    g.rotate(angle);
    const flap = [0, 2.5, 0, -2.5][frame % 4] ?? 0;
    g.fillStyle = "#12b5a6";
    g.strokeStyle = "#063f4e";
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(-10, 0);
    g.quadraticCurveTo(-17, -10 + flap, -19, -8 + flap);
    g.quadraticCurveTo(-15, 0, -19, 8 + flap);
    g.quadraticCurveTo(-17, 10 + flap, -10, 0);
    g.fill();
    g.stroke();
    g.fillStyle = "#c26a12";
    for (let a = 0.7; a < 5.8; a += 0.56) {
      g.beginPath();
      g.moveTo(Math.cos(a - 0.14) * 13, Math.sin(a - 0.14) * 13);
      g.lineTo(Math.cos(a) * 18.5, Math.sin(a) * 18.5);
      g.lineTo(Math.cos(a + 0.14) * 13, Math.sin(a + 0.14) * 13);
      g.fill();
    }
    g.save();
    g.scale(pushing ? 1.08 : 1, pushing ? 0.94 : 1);
    sphere(
      g,
      14.5,
      [
        [0, "#fffbd0"],
        [0.25, "#ffe03a"],
        [0.65, "#f5a30a"],
        [1, "#8f4304"],
      ],
      "#4a1d00",
    );
    g.restore();
    g.fillStyle = "rgba(255, 246, 205, 0.75)";
    disc(g, 3, 9, 8, 3.4, -0.25);
    g.fill();
    g.fillStyle = "#19cdbb";
    g.strokeStyle = "#063f4e";
    disc(g, -4, 3 + flap * 0.4, 5, 3, 0.5 + flap * 0.12);
    g.fill();
    g.stroke();
    g.fillStyle = "#ffffff";
    g.strokeStyle = "#4a1d00";
    disc(g, 6, -4, 5);
    g.fill();
    g.stroke();
    g.fillStyle = "#10142e";
    disc(g, 7.8, -3.6, 2.6);
    g.fill();
    g.fillStyle = "#ffffff";
    disc(g, 8.6, -4.6, 0.9);
    g.fill();
    g.fillStyle = "#e0455e";
    disc(g, 13, 4, pushing ? 3 : 2.3, pushing ? 2.8 : 1.9);
    g.fill();
  };
}

function urchin(frame: number): Paint {
  return (g) => {
    const spin = frame * 0.11;
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 14) * Math.PI * 2 + spin;
      const len = i % 2 === 0 ? 19 : 15.5;
      const grad = g.createLinearGradient(
        0,
        0,
        Math.cos(a) * len,
        Math.sin(a) * len,
      );
      grad.addColorStop(0.5, "#b0125c");
      grad.addColorStop(1, "#ffb3ef");
      g.fillStyle = grad;
      g.strokeStyle = "#31001f";
      g.lineWidth = 0.8;
      g.beginPath();
      g.moveTo(Math.cos(a - 0.22) * 10, Math.sin(a - 0.22) * 10);
      g.lineTo(Math.cos(a) * len, Math.sin(a) * len);
      g.lineTo(Math.cos(a + 0.22) * 10, Math.sin(a + 0.22) * 10);
      g.fill();
      g.stroke();
    }
    sphere(
      g,
      11.5,
      [
        [0, "#ffd0f1"],
        [0.3, "#ff4fa8"],
        [0.7, "#c01468"],
        [1, "#55022f"],
      ],
      "#31001f",
    );
    for (const x of [-4, 4]) {
      g.fillStyle = "#ffffff";
      disc(g, x, -1, 3.2, 3.8);
      g.fill();
      g.fillStyle = "#1a0012";
      disc(g, x * 0.8, 0.2, 1.6, 2);
      g.fill();
    }
    g.strokeStyle = "#31001f";
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(-7, -6);
    g.lineTo(-2, -4);
    g.moveTo(7, -6);
    g.lineTo(2, -4);
    g.stroke();
  };
}

function airBubble(g: Ctx, r: number): void {
  g.strokeStyle = "#e9fbff";
  g.lineWidth = 1.5;
  disc(g, 0, 0, r, r * 0.94);
  g.stroke();
  g.lineWidth = 2.4;
  g.beginPath();
  g.arc(0, 0, r * 0.66, 3.5, 4.4);
  g.stroke();
}

function burst(frame: number): Paint {
  return (g) => {
    const r = 8 + frame * 3.4;
    for (let i = 0; i < 9; i += 1) {
      const a = (i / 9) * Math.PI * 2 + frame * 0.15;
      g.strokeStyle = i % 2 === 0 ? "#ffffff" : "#9ce8ff";
      g.lineWidth = 1.6;
      disc(g, Math.cos(a) * r, Math.sin(a) * r, Math.max(0.8, 3.6 - frame));
      g.stroke();
    }
  };
}

// Hand-drawn-style glyphs as polylines on a 10x16 box.
const GLYPHS: Readonly<Record<string, readonly (readonly number[])[]>> = {
  "0": [[5, 1, 1, 5, 1, 11, 4, 15, 8, 13, 9, 7, 8, 2, 5, 1]],
  "1": [[3, 4, 6, 1, 5, 15]],
  "2": [[1, 4, 4, 1, 8, 3, 7, 8, 1, 15, 9, 14]],
  "3": [[1, 2, 7, 1, 8, 5, 4, 7, 9, 10, 7, 14, 1, 15]],
  "4": [
    [4, 1, 1, 9, 9, 8],
    [7, 4, 6, 15],
  ],
  "5": [[8, 1, 2, 1, 2, 7, 7, 7, 9, 11, 6, 15, 1, 14]],
  "6": [[7, 1, 2, 7, 1, 12, 5, 15, 9, 11, 6, 8, 2, 10]],
  "7": [[1, 2, 9, 1, 4, 15]],
  "8": [[5, 7, 1, 4, 4, 1, 8, 3, 5, 7, 1, 11, 4, 15, 9, 12, 5, 7]],
  "9": [[9, 5, 5, 8, 1, 5, 4, 1, 9, 3, 8, 10, 5, 15]],
  P: [[2, 15, 2, 1, 8, 2, 8, 7, 2, 9]],
  E: [
    [8, 1, 2, 2, 2, 14, 9, 15],
    [2, 8, 7, 7],
  ],
  A: [
    [1, 15, 5, 1, 9, 15],
    [3, 10, 7, 9],
  ],
  R: [[2, 15, 2, 1, 8, 2, 8, 7, 2, 9, 9, 15]],
  L: [[2, 1, 2, 14, 9, 15]],
};

export function drawGlyph(
  g: Ctx,
  char: string,
  x: number,
  y: number,
  scale: number,
  color: string,
): void {
  const trace = (width: number, stroke: string): void => {
    g.strokeStyle = stroke;
    g.lineWidth = width;
    for (const line of GLYPHS[char] ?? []) {
      g.beginPath();
      for (let i = 0; i < line.length; i += 2) {
        g.lineTo(x + (line[i] ?? 0) * scale, y + (line[i + 1] ?? 0) * scale);
      }
      g.stroke();
    }
  };
  g.save();
  g.lineCap = "round";
  g.lineJoin = "round";
  trace(6.4, "#05031a");
  trace(3.4, color);
  g.restore();
}

function letterDrifter(letter: string, color: string): Paint {
  return (g) => {
    airBubble(g, 17);
    drawGlyph(g, letter, -6, -9.5, 1.2, color);
  };
}

function range(n: number, make: (i: number) => Paint): HTMLCanvasElement[] {
  return Array.from({ length: n }, (_, i) => bake(make(i)));
}

/** Replacement frames by SpriteId. Anything missing falls back to the current atlas. */
export function bakeSprites(): Map<string, readonly HTMLCanvasElement[]> {
  const up = -Math.PI / 2;
  const sprites = new Map<string, readonly HTMLCanvasElement[]>([
    ["bubble_clear", [bake(pearlBubble)]],
    ["bubble_bounce_1", [bake(blueBubble)]],
    ["jewel", range(4, jewelBubble)],
    ["pip_idle", range(2, (i) => pip(i, 0, false))],
    ["pip_swim_h", range(4, (i) => pip(i, 0, false))],
    ["pip_swim_up", range(4, (i) => pip(i, up, false))],
    ["pip_swim_down", range(4, (i) => pip(i, -up, false))],
    ["pip_push_h", range(2, (i) => pip(i, 0, true))],
    ["pip_push_up", range(2, (i) => pip(i, up, true))],
    ["pip_push_down", range(2, (i) => pip(i, -up, true))],
    ["pip_dying", range(4, (i) => pip(i, (i + 1) * 1.57, false))],
    ["urchin_move", range(4, urchin)],
    ["vfx_pop", range(4, burst)],
    [
      "ambient",
      [4, 6, 9].map((r) =>
        bake((g) => {
          airBubble(g, r);
        }),
      ),
    ],
  ]);
  PEARL_COLORS.forEach((color, i) => {
    const letter = "PEARL"[i] ?? "P";
    sprites.set(`drifter_pearl_${letter.toLowerCase()}`, [
      bake(letterDrifter(letter, color)),
    ]);
  });
  return sprites;
}

export const PEARL_COLORS = [
  "#ffe14d",
  "#ff7ad9",
  "#5ff0ff",
  "#8dff6a",
  "#ffa24d",
] as const;

function brainCoral(g: Ctx, r: number, hue: number, rand: () => number): void {
  const grad = g.createRadialGradient(-r * 0.3, -r * 0.4, 1, 0, 0, r);
  grad.addColorStop(0, `hsl(${String(hue)} 75% 52%)`);
  grad.addColorStop(1, `hsl(${String(hue)} 80% 16%)`);
  g.fillStyle = grad;
  disc(g, 0, 0, r, r * 0.9);
  g.fill();
  g.save();
  g.clip();
  g.strokeStyle = `hsla(${String(hue + 15)}, 85%, 14%, 0.8)`;
  g.lineWidth = 2;
  for (let k = -r; k < r; k += 5) {
    g.beginPath();
    const phase = rand() * 6;
    for (let x = -r; x <= r; x += 3) {
      g.lineTo(x, k + Math.sin(x * 0.4 + phase) * 2.6);
    }
    g.stroke();
  }
  g.restore();
}

function branchCoral(
  g: Ctx,
  len: number,
  width: number,
  hue: number,
  rand: () => number,
): void {
  g.strokeStyle = `hsl(${String(hue)} 80% ${String(24 + (7 - width) * 5)}%)`;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(0, -len);
  g.stroke();
  if (width < 1.6) {
    return;
  }
  for (const side of [-1, 1]) {
    g.save();
    g.translate(0, -len);
    g.rotate(side * (0.35 + rand() * 0.45));
    branchCoral(g, len * (0.65 + rand() * 0.2), width * 0.68, hue, rand);
    g.restore();
  }
}

function anemone(g: Ctx, r: number, hue: number, rand: () => number): void {
  for (let i = 0; i < 26; i += 1) {
    const a = (i / 26) * Math.PI * 2;
    const l = r * (0.7 + rand() * 0.35);
    g.strokeStyle = `hsl(${String(hue)} 75% ${String(22 + rand() * 24)}%)`;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(
      Math.cos(a + 0.5) * l * 0.6,
      Math.sin(a + 0.5) * l * 0.6,
      Math.cos(a) * l,
      Math.sin(a) * l,
    );
    g.stroke();
  }
  g.fillStyle = `hsl(${String(hue)} 70% 12%)`;
  disc(g, 0, 0, r * 0.25);
  g.fill();
}

/** A busy coral garden, kept darker than the foreground so play stays readable. */
export function bakeBackground(w: number, h: number): HTMLCanvasElement {
  const rand = seededRandom(1996);
  const [canvas, g] = makeCanvas(w, h);
  g.lineCap = "round";
  g.fillStyle = "#06426b";
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i += 1) {
    const r = 3 + rand() * 11;
    const hue = 186 + rand() * 40;
    const x = rand() * w;
    const y = rand() * h;
    const grad = g.createRadialGradient(x - r / 3, y - r / 3, 0, x, y, r);
    grad.addColorStop(
      0,
      `hsl(${String(hue)} 85% ${String(36 + rand() * 20)}%)`,
    );
    grad.addColorStop(1, `hsl(${String(hue + 12)} 90% 19%)`);
    g.fillStyle = grad;
    disc(g, x, y, r, r * (0.6 + rand() * 0.4), rand() * 3);
    g.fill();
  }
  const hues = [318, 282, 150, 338, 262, 128];
  const spacing = 68;
  let n = 0;
  for (let y = 20; y < h + 30; y += spacing) {
    for (let x = 16; x < w + 30; x += spacing) {
      const hue = hues[Math.floor(rand() * hues.length)] ?? 300;
      g.save();
      g.translate(x + (rand() - 0.5) * 44, y + (rand() - 0.5) * 44);
      g.rotate((rand() - 0.5) * 1.6);
      const kind = (n + Math.floor(rand() * 2)) % 3;
      if (kind === 0) {
        brainCoral(g, 15 + rand() * 13, hue, rand);
      } else if (kind === 1) {
        g.translate(0, 18);
        branchCoral(g, 15 + rand() * 6, 7, hue, rand);
      } else {
        anemone(g, 18 + rand() * 12, hue, rand);
      }
      g.restore();
      n += 1;
    }
  }
  g.fillStyle = "rgba(2, 6, 34, 0.06)";
  g.fillRect(0, 0, w, h);
  quantize(g, w, h, 36);
  return canvas;
}
