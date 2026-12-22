/**
 * All six Retro seabeds. Every surface and underwater motif is an original
 * clean-room procedural design.
 */
import type { LevelTheme } from "../../src/sim/index.js";
import {
  SIZE,
  TILE,
  clamp01,
  createCells,
  createField,
  createFractal,
  createNoise,
  createRandom,
  smoothstep,
  wrapDelta,
  type Field,
} from "./field.js";
import {
  causticLight,
  heightAt,
  hex,
  scatter,
  stamp,
  type Ramp,
  type Relief,
  type SeabedScene,
} from "./render.js";

const TAU = Math.PI * 2;

const ramp = (...colors: string[]): Ramp => colors.map(hex);

function createRelief(height: Field, tint?: Field): Relief {
  return {
    height,
    material: new Uint8Array(SIZE * SIZE),
    tint: tint ?? new Float32Array(SIZE * SIZE).fill(1),
  };
}

/** Chipped boulders with steep sides, smaller stones and gaps between them. */
function createRock(
  cells: number,
  seed: number,
  { depth, rough }: { readonly depth: number; readonly rough: number },
): Field {
  const bend = createFractal(3, 6, seed, { gain: 0.6 });
  const bendY = createFractal(3, 6, seed + 1, { gain: 0.6 });
  const boulders = createCells(cells, seed + 2);
  const stones = createCells(cells * 2 + 1, seed + 3);
  const chips = createCells(cells * 4, seed + 4);
  const surface = createFractal(8, 5, seed + 5, { gain: 0.52 });
  return createField((x, y) => {
    const wx = x + bend(x, y) * 30;
    const wy = y + bendY(x, y) * 30;
    const boulder = boulders(wx, wy);
    const stone = stones(wx, wy);
    const chip = chips(wx, wy);
    // Each chip is a small plane that leans its own way, like broken stone.
    const lean = chip.id * TAU;
    const facet = chip.dx * Math.cos(lean) + chip.dy * Math.sin(lean);
    const top = smoothstep(0, 0.42, boulder.border);
    return (
      depth * top * (0.6 + boulder.id * 0.4) +
      depth * 0.32 * smoothstep(0, 0.3, stone.border) * (0.4 + stone.id) +
      rough * (facet * 1.5 + surface(x, y) * 2.4)
    );
  });
}

/** Uneven brightness of bare stone. */
function createStoneTint(seed: number, amount: number, cells = 6): Field {
  const broad = createFractal(cells, 4, seed);
  const fine = createNoise(64, seed + 9);
  return createField((x, y) => 1 + amount * (broad(x, y) + fine(x, y) * 0.35));
}

function createCaustics(
  cells: number,
  seed: number,
  strength: number,
  width: number,
): Field {
  const bend = createFractal(4, 3, seed);
  const bendY = createFractal(4, 3, seed + 1);
  const net = createCells(cells, seed + 2);
  const patches = createFractal(3, 2, seed + 3);
  return createField(
    (x, y) =>
      strength *
      causticLight(
        net(x + bend(x, y) * 22, y + bendY(x, y) * 22).border,
        patches(x, y),
        width,
      ),
  );
}

/** Local peak height around (x, y) so seafloor props rest on top of rock shelves. */
function shelfHeight(
  relief: Relief,
  x: number,
  y: number,
  reach: number,
): number {
  let peak = heightAt(relief, x, y);
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * TAU;
    peak = Math.max(
      peak,
      heightAt(
        relief,
        x + Math.cos(a) * reach * 0.65,
        y + Math.sin(a) * reach * 0.65,
      ),
    );
  }
  return peak;
}

/** A coiled nautilus shell with a flaring curved aperture and ribbed whorl. */
function addNautilusShell(
  relief: Relief,
  x: number,
  y: number,
  radius: number,
  rotation: number,
  material: number,
): void {
  const ground = shelfHeight(relief, x, y, radius) - 1.5;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  stamp(relief, x, y, radius * 1.15, material, (dx, dy) => {
    const lx = dx * cos + dy * sin;
    const ly = dy * cos - dx * sin;
    // Offset spire center so the outer chamber flares asymmetrically like a real nautilus
    const sx = lx + radius * 0.14;
    const sy = ly - radius * 0.08;
    const r = Math.hypot(sx, sy);
    const ang = Math.atan2(sy, sx);
    // Asymmetric flaring nautilus silhouette (wider on +x/+y aperture side)
    const flare =
      radius * (0.78 + 0.28 * Math.cos(ang - 0.55) + 0.08 * Math.cos(2 * ang));
    if (r >= flare) return null;
    const q = r / flare;
    // Deep logarithmic coil groove spiraling inward 2.2 turns
    const spiral = Math.log(Math.max(0.1, q)) * 2.2 + ang / TAU;
    const seam = 0.5 + 0.5 * Math.cos(spiral * TAU);
    // Curved growth-band stripes across the shell chambers
    const bands = 0.5 + 0.5 * Math.cos((ang - q * 1.6) * 10);
    const dome = Math.sqrt(Math.max(0.04, 1 - q * q));
    const groove = 0.48 + 0.52 * smoothstep(0.12, 0.78, seam);
    return {
      height: ground + 2.4 + radius * 0.44 * dome * groove + bands * 0.4,
      tint: 0.85 + 0.42 * groove + 0.2 * bands,
    };
  });
}

/** A fan-ribbed giant scallop shell resting cleanly on a reef shelf. */
function addScallopShell(
  relief: Relief,
  x: number,
  y: number,
  radius: number,
  rotation: number,
  material: number,
): void {
  const ground = shelfHeight(relief, x, y, radius) - 1.5;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  stamp(relief, x, y, radius * 1.2, material, (dx, dy) => {
    const lx = dx * cos + dy * sin + radius * 0.36;
    const ly = dy * cos - dx * sin;
    const r = Math.hypot(lx, ly);
    if (r > radius * 1.18) return null;
    const ang = Math.atan2(ly, lx);
    const halfSpan = 0.96;
    // Small triangular hinge ears near the umbo
    const inEar =
      r < radius * 0.32 && Math.abs(ang) < 1.35 && lx > -radius * 0.08;
    if (!inEar && Math.abs(ang) > halfSpan) return null;
    const ribWave = Math.cos((ang / halfSpan) * Math.PI * 7);
    const fanEdge = inEar
      ? radius * 0.32
      : radius * (0.98 + 0.09 * ribWave) * Math.cos((ang / halfSpan) * 0.36);
    if (r >= fanEdge) return null;
    const q = r / fanEdge;
    const radialArch = Math.sin(q * Math.PI * 0.86);
    const flute = 0.5 + 0.5 * ribWave;
    const growthRing = 0.5 + 0.5 * Math.cos(q * Math.PI * 4);
    return {
      height:
        ground +
        2.2 +
        radius * 0.38 * radialArch * (0.64 + 0.36 * flute) +
        growthRing * 0.45,
      tint: 1.25 + 0.5 * flute - 0.1 * (1 - growthRing),
    };
  });
}

/** Grainy teal limestone reef with coiled nautilus & fluted scallop shells. */
function act1Shallows(): SeabedScene {
  const relief = createRelief(
    createRock(3, 107, { depth: 15, rough: 1.3 }),
    createStoneTint(113, 0.22, 4),
  );
  // Coiled warm sandy-amber nautilus shells nestled on reef shelves
  for (const [x, y, radius, rot] of [
    [54, 52, 16, 0.45],
    [178, 122, 15, 2.25],
    [94, 212, 14, -1.05],
  ] as const) {
    addNautilusShell(relief, x, y, radius, rot, 1);
  }
  // Fluted pearl-ivory scallop shells resting in rock pockets
  for (const [x, y, radius, rot] of [
    [142, 44, 15, -0.75],
    [224, 204, 16, 2.45],
    [34, 156, 14, 1.15],
  ] as const) {
    addScallopShell(relief, x, y, radius, rot, 2);
  }
  return {
    relief,
    ramps: [
      // Deep oceanic teal limestone rock with shimmering aqua caustic highlights
      ramp(
        "#08131a",
        "#162a31",
        "#26444c",
        "#3a606a",
        "#4b828c",
        "#5cb4bc",
        "#9aeef0",
      ),
      // Warm sandy-ochre & cream nautilus shell
      ramp("#1a120a", "#523b20", "#966f3e", "#cca062", "#ecd09c", "#faf0d8"),
      // Pearl-ivory & soft sand-slate fluted scallop shell
      ramp("#101e24", "#32525a", "#668b90", "#9ebcb8", "#cfe0da", "#f0f6f2"),
    ],
    caustics: createCaustics(4, 131, 1.2, 0.024),
    // Thin bright lines, as sunlight draws them through moving water
    glow: createCaustics(4, 131, 0.36, 0.015),
    glowColor: hex("#74e4e8"),
    tones: [0.085, 0.215, 0.33],
    shoulder: 0.275,
    grain: 0.16,
  };
}

/** A cluster of round hydrothermal basalt chimney tubes with recessed dark vents. */
function addVentCluster(
  relief: Relief,
  x: number,
  y: number,
  scale: number,
  material: number,
  seed: number,
): void {
  const random = createRandom(seed);
  const ground = shelfHeight(relief, x, y, scale * 1.1) - 2;
  const tubes = 3 + (seed % 3);
  for (let t = 0; t < tubes; t += 1) {
    const a = (t / tubes) * TAU + random() * 0.9;
    const dist = t === 0 ? 0 : scale * (0.5 + random() * 0.32);
    const tx = x + Math.cos(a) * dist;
    const ty = y + Math.sin(a) * dist;
    const radius = scale * (t === 0 ? 0.56 : 0.36 + random() * 0.14);
    const tall = scale * (t === 0 ? 0.62 : 0.42 + random() * 0.18);
    stamp(relief, tx, ty, radius * 1.1, material, (dx, dy) => {
      const r = Math.hypot(dx, dy) / radius;
      if (r >= 1) return null;
      // Round cylindrical mineral chimney wall with recessed circular vent pore
      const wall = smoothstep(1, 0.62, r);
      const throat = smoothstep(0.56, 0.24, r);
      const lip = Math.exp(-(((r - 0.62) / 0.16) ** 2));
      const height = ground + 2 + tall * wall * (1 - throat * 0.82) + lip * 0.9;
      const tint =
        throat > 0.35 ? 0.22 + (1 - throat) * 0.4 : 0.85 + 0.32 * lip;
      return { height, tint };
    });
  }
}

/** Scarlet volcanic basalt reef with clustered bronze-amber hydrothermal vents. */
function act2Coral(): SeabedScene {
  const relief = createRelief(
    createRock(4, 211, { depth: 8, rough: 0.42 }),
    createStoneTint(219, 0.25, 3),
  );
  scatter(7, 66, 29).forEach(({ x, y }, i) => {
    addVentCluster(relief, x, y, 10 + (i % 3) * 2.2, 1, 230 + i);
  });
  return {
    relief,
    ramps: [
      ramp("#1c0006", "#6a0406", "#b80a08", "#e01606", "#f6300c", "#ff7a4c"),
      // Warm volcanic bronze-amber & obsidian chimney ramp (zero olive)
      ramp("#180305", "#561208", "#a42c0c", "#e05c18", "#ff9e3e", "#ffda84"),
    ],
    caustics: createCaustics(5, 241, 0.7, 0.05),
    tones: [0.108, 0.2, 0.452],
    shoulder: 0.265,
    grain: 0.16,
  };
}

/** Curling arms of a fossil brittle star, low against the stone. */
function addTentacles(
  relief: Relief,
  x: number,
  y: number,
  size: number,
  arms: number,
  material: number,
  seed: number,
): void {
  const random = createRandom(seed);
  const disc = size * 0.15;
  const ground = heightAt(relief, x, y);
  const bead = (
    bx: number,
    by: number,
    radius: number,
    base: number,
    tint: number,
  ): void => {
    stamp(relief, bx, by, radius, material, (dx, dy) => {
      const q = Math.hypot(dx, dy) / radius;
      return q < 1
        ? { height: base + radius * 0.95 * Math.sqrt(1 - q * q), tint }
        : null;
    });
  };
  for (let arm = 0; arm < arms; arm += 1) {
    let angle = ((arm + random() * 0.35) / arms) * TAU;
    let px = x;
    let py = y;
    const curl = (random() < 0.5 ? -1 : 1) * (0.05 + random() * 0.05);
    const length = Math.round(size * (0.9 + random() * 0.4));
    for (let step = 0; step < length; step += 1) {
      const t = step / length;
      angle += curl * (0.2 + t * 2.2) + Math.sin(step * 0.35 + arm) * 0.06;
      px += Math.cos(angle);
      py += Math.sin(angle);
      const radius = size * 0.07 * (1 - t * 0.75) + 0.6;
      const base =
        Math.max(ground - 1, heightAt(relief, px, py) - radius) + 0.8;
      bead(px, py, radius, Math.min(base, ground + 5), 0.5 + (step % 3) * 0.07);
    }
  }
  bead(x, y, disc, ground + 2.5, 0.55);
}

/** Pink stone carved into slanting waves, with maroon brittle stars. */
function act3Kelp(): SeabedScene {
  const bend = createFractal(2, 4, 311, { gain: 0.45 });
  const layers = createFractal(5, 4, 317);
  const grit = createFractal(36, 2, 323);
  const relief = createRelief(
    createField((x, y) => {
      const slant = (x * 2 + y * 3) / TILE + bend(x, y) * 0.62;
      const t = slant - Math.floor(slant);
      // Each wave rises slowly and drops off steeply on its far side.
      const wave = smoothstep(0, 0.74, t) * (1 - smoothstep(0.78, 1, t));
      const ribs = Math.sin((slant * 6 + layers(x, y) * 0.35) * TAU);
      return wave * 13 + ribs * 0.75 + layers(x, y) * 4.2 + grit(x, y) * 0.45;
    }),
    createStoneTint(331, 0.16),
  );
  scatter(3, 110, 37).forEach(({ x, y }, i) => {
    addTentacles(relief, x, y, 42 + i * 5, 7 + i, 1, 340 + i);
  });
  return {
    relief,
    ramps: [
      ramp("#2a0420", "#7a1a56", "#c63a7e", "#ee62a0", "#ff9cc4", "#ffd0e2"),
      ramp("#14010c", "#3c0620", "#6c1436", "#963256", "#c8708e"),
    ],
    caustics: createCaustics(5, 351, 0.9, 0.05),
    tones: [0.16, 0.31, 0.54],
    grain: 0.14,
  };
}

/** A floor of tightly packed cobalt spheres. */
function act4Abyss(): SeabedScene {
  const relief = createRelief(createField(() => 0));
  const random = createRandom(401);
  const skin = createFractal(30, 3, 409);
  const sizes = [
    { count: 34, spacing: 34, radius: 15 },
    { count: 90, spacing: 20, radius: 10.5 },
    { count: 260, spacing: 11, radius: 7.5 },
  ];
  sizes.forEach(({ count, spacing, radius: mean }, layer) => {
    for (const { x, y } of scatter(count, spacing, 411 + layer)) {
      const radius = mean * (0.85 + random() * 0.35);
      const base = random() * 5 + 3;
      const material = Math.floor(random() * 3);
      const tint = 0.86 + random() * 0.28;
      stamp(relief, x, y, radius, material, (dx, dy) => {
        const q = Math.hypot(dx, dy) / radius;
        return q < 1
          ? {
              height:
                base +
                radius * Math.sqrt(1 - q * q) +
                skin(x + dx, y + dy) * 0.3,
              tint,
            }
          : null;
      });
    }
  });
  return {
    relief,
    ramps: [
      ramp("#010314", "#03135a", "#0636d2", "#1a62ff", "#4a9cff", "#a4d4ff"),
      ramp("#010314", "#040f5e", "#0a2cd8", "#225aff", "#5c96ff", "#b0ceff"),
      ramp("#010414", "#021a54", "#0244c0", "#0a74f4", "#34aeff", "#9ce0ff"),
    ],
    caustics: createField(() => 0),
    tones: [0.1, 0.22, 0.44],
    grain: 0.1,
  };
}

/** Low relief of a fish skeleton pressed into the stone. */
function addFishFossil(
  relief: Relief,
  cx: number,
  cy: number,
  length: number,
  angle: number,
  material: number,
): void {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const spine = (t: number): number => Math.sin(t * 3.1) * length * 0.05;
  const bone = (along: number, across: number, radius: number): void => {
    const x = cx + along * cos - across * sin;
    const y = cy + along * sin + across * cos;
    const base = heightAt(relief, x, y);
    stamp(relief, x, y, radius, material, (dx, dy) => {
      const q = Math.hypot(dx, dy) / radius;
      return q < 1
        ? {
            height: base + radius * 0.8 * Math.sqrt(1 - q * q),
            tint: 1.9,
          }
        : null;
    });
  };
  for (let t = -0.5; t <= 0.36; t += 0.03) {
    bone(t * length, spine(t), 1.2);
  }
  for (let rib = 0; rib < 8; rib += 1) {
    const t = -0.24 + rib * 0.07;
    const reach = length * 0.21 * Math.sin(((rib + 1.6) / 9.2) * Math.PI);
    for (let k = 0.15; k <= 1; k += 0.09) {
      const back = t * length - k * k * length * 0.07;
      bone(back, spine(t) + k * reach, 0.85);
      bone(back, spine(t) - k * reach, 0.85);
    }
  }
  for (let k = 0; k <= 1; k += 0.1) {
    const back = (-0.5 - k * 0.15) * length;
    bone(back, spine(-0.5) + k * length * 0.15, 1);
    bone(back, spine(-0.5) - k * length * 0.15, 1);
  }
  // A wedge of a skull with a round eye socket and an open jaw.
  const skull = length * 0.15;
  const hx = cx + 0.45 * length * cos - spine(0.42) * sin;
  const hy = cy + 0.45 * length * sin + spine(0.42) * cos;
  const ground = heightAt(relief, hx, hy);
  stamp(relief, hx, hy, skull, material, (dx, dy) => {
    const along = (dx * cos + dy * sin) / skull;
    const across = (dy * cos - dx * sin) / skull;
    const q = Math.hypot(along, across / (0.78 - along * 0.28));
    const mouth = along > 0.25 && Math.abs(across - 0.12) < along * 0.16;
    if (q >= 1 || mouth) return null;
    const eye = Math.hypot(along - 0.12, across + 0.26) < 0.17;
    return {
      height: ground + skull * 0.32 * Math.sqrt(1 - q * q) - (eye ? 1.2 : 0),
      tint: eye ? 0.35 : 1.6,
    };
  });
}

/** A sea urchin shell: a low dome with five double rows of beads. */
function addUrchinFossil(
  relief: Relief,
  x: number,
  y: number,
  radius: number,
  material: number,
): void {
  const base = heightAt(relief, x, y);
  stamp(relief, x, y, radius, material, (dx, dy) => {
    const q = Math.hypot(dx, dy) / radius;
    if (q >= 1) return null;
    const row = Math.abs(Math.sin(Math.atan2(dy, dx) * 5));
    const beads = 0.5 + 0.5 * Math.cos(q * radius * 2.1);
    return {
      height:
        base -
        1 +
        radius * 0.5 * Math.sqrt(1 - q * q) +
        smoothstep(0.25, 0.8, row) * beads * 0.9 * smoothstep(0.1, 0.3, q),
      tint: 0.9,
    };
  });
}

/** Sapphire rock with fossils and a few glowing cyan specks. */
function showcaseBiolum(): SeabedScene {
  const relief = createRelief(
    createRock(3, 511, { depth: 14, rough: 0.8 }),
    createStoneTint(519, 0.18),
  );
  const fish = [
    { x: 62, y: 58, length: 62, angle: 0.35 },
    { x: 186, y: 118, length: 56, angle: 2.75 },
    { x: 84, y: 190, length: 52, angle: -0.5 },
  ];
  for (const { x, y, length, angle } of fish) {
    addFishFossil(relief, x, y, length, angle, 1);
  }
  for (const [x, y, radius] of [
    [146, 40, 11],
    [226, 190, 12],
    [20, 124, 9],
    [160, 214, 8],
  ] as const) {
    addUrchinFossil(relief, x, y, radius, 1);
  }
  const random = createRandom(541);
  const glow = new Float32Array(SIZE * SIZE);
  const specks = createRelief(glow);
  for (const { x, y } of scatter(11, 52, 547)) {
    for (let k = 0; k < 5; k += 1) {
      const radius = 1 + random() * 0.9;
      const strength = 0.45 + random() * 0.4;
      const sx = x + (random() - 0.5) * 15;
      const sy = y + (random() - 0.5) * 15;
      stamp(specks, sx, sy, radius * 4, 0, (dx, dy) => {
        const d = Math.hypot(dx, dy) / radius;
        return {
          height: clamp01(
            strength * Math.exp(-(d ** 4)) + 0.2 * Math.exp(-d * 0.9),
          ),
        };
      });
    }
  }
  return {
    relief,
    ramps: [
      ramp("#02051a", "#071a4c", "#12398c", "#2560c2", "#5796e4", "#a4d0f6"),
      ramp("#030818", "#122a52", "#2a5288", "#5084b4", "#8cb8d4", "#c4e0ea"),
    ],
    caustics: createCaustics(5, 551, 1, 0.05),
    glow,
    glowColor: hex("#38F2D6"),
    tones: [0.03, 0.1, 0.24],
    grain: 0.16,
  };
}

/** Dark slate around sunken craters, under soft ultramarine light. */
function showcaseVolcanic(): SeabedScene {
  const rock = createRock(4, 611, { depth: 6, rough: 0.8 });
  const bend = createFractal(5, 4, 617);
  const craters = [
    { x: 92, y: 96, radius: 50 },
    { x: 208, y: 204, radius: 29 },
  ];
  const slopes = createField((x, y) =>
    craters.reduce((sum, crater) => {
      const distance = Math.hypot(
        wrapDelta(x - crater.x),
        wrapDelta(y - crater.y),
      );
      const q = distance / crater.radius + bend(x, y) * 0.2;
      const rim = Math.exp(-(((q - 1) / 0.2) ** 2));
      const outside = Math.exp(-((Math.max(0, q - 1) / 0.45) ** 2));
      const floor = 1 - smoothstep(0.4, 0.98, q);
      return (
        sum + crater.radius ** 0.5 * (1.5 * rim + 0.7 * outside - 1.1 * floor)
      );
    }, 0),
  );
  const relief = createRelief(
    rock.map((height, i) => height * 0.75 + (slopes[i] ?? 0)),
    createStoneTint(619, 0.18),
  );
  return {
    relief,
    ramps: [
      ramp("#02041a", "#0a1548", "#182c7c", "#3454ac", "#6c90d2", "#b4cdf0"),
    ],
    caustics: createCaustics(5, 631, 0.9, 0.055),
    tones: [0.03, 0.085, 0.2],
    grain: 0.16,
  };
}

/** Every theme this script draws, with its file and sheet name. */
export const SEABED_SCENES: readonly {
  readonly theme: LevelTheme;
  readonly name: string;
  readonly create: () => SeabedScene;
}[] = [
  { theme: "act1_shallows", name: "act1", create: act1Shallows },
  { theme: "act2_coral", name: "act2", create: act2Coral },
  { theme: "act3_kelp", name: "act3", create: act3Kelp },
  { theme: "act4_abyss", name: "act4", create: act4Abyss },
  { theme: "showcase_biolum", name: "biolum", create: showcaseBiolum },
  { theme: "showcase_volcanic", name: "volcanic", create: showcaseVolcanic },
];
