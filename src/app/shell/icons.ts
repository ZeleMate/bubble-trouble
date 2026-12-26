import type { RendererKind } from "../../render/index.js";

const SVG_NS = "http://www.w3.org/2000/svg";

export type IconName = "pause" | "play" | "menu" | "close";

/** Drawn pixel by pixel, on the grid of the 640 × 480 picture. */
const RETRO_ICONS: Readonly<Record<IconName, readonly string[]>> = {
  pause: [
    ".####..####.",
    ".####..####.",
    ".####..####.",
    ".####..####.",
    ".####..####.",
    ".####..####.",
    ".####..####.",
    ".####..####.",
    ".####..####.",
    ".####..####.",
    ".####..####.",
    ".####..####.",
  ],
  play: [
    "..##........",
    "..####......",
    "..#####.....",
    "..#######...",
    "..########..",
    "..##########",
    "..##########",
    "..########..",
    "..#######...",
    "..#####.....",
    "..####......",
    "..##........",
  ],
  menu: [
    "............",
    "############",
    "############",
    "............",
    "............",
    "############",
    "############",
    "............",
    "............",
    "############",
    "############",
    "............",
  ],
  close: [
    ".##......##.",
    "####....####",
    ".####..####.",
    "..########..",
    "...######...",
    "....####....",
    "....####....",
    "...######...",
    "..########..",
    ".####..####.",
    "####....####",
    ".##......##.",
  ],
};

/** Fine lines with round ends. The filled shapes have a line too, which rounds their corners. */
const MODERN_ICONS: Readonly<
  Record<IconName | "fish", { readonly line: string; readonly fill?: string }>
> = {
  pause: { line: "M8.5 5.5v13M15.5 5.5v13" },
  play: { line: "M8 5.6 18.4 12 8 18.4Z", fill: "M8 5.6 18.4 12 8 18.4Z" },
  menu: { line: "M4 7h16M4 12h16M4 17h16" },
  close: { line: "M6.2 6.2 17.8 17.8M17.8 6.2 6.2 17.8" },
  fish: {
    line: "M7.4 12c1-3.6 3.8-5.8 7-5.8 3.9 0 7 2.6 7 5.8s-3.1 5.8-7 5.8c-3.2 0-6-2.2-7-5.8ZM7.4 12 2.6 7.8c.9 2.8.9 5.6 0 8.4ZM11.8 6.6c.7-1.7 2.2-2.8 4.2-3 .1 1 0 1.9-.4 2.7M12.4 11.2c1 .5 1 1.8 0 2.4",
    fill: "M17.4 9.4a1.15 1.15 0 1 0 0 2.3 1.15 1.15 0 0 0 0-2.3Z",
  },
};

function createSvg(doc: Document, name: string, size: number): SVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${String(size)} ${String(size)}`);
  svg.setAttribute("class", `icon icon--${name}`);
  svg.setAttribute("aria-hidden", "true");
  return svg;
}

function addPath(svg: SVGElement, outline: string, part: string): void {
  const path = svg.ownerDocument.createElementNS(SVG_NS, "path");
  path.setAttribute("d", outline);
  path.setAttribute("class", part);
  svg.append(path);
}

/** One rectangle for each run of pixels in a row. */
function outlinePixels(rows: readonly string[]): string {
  return rows
    .flatMap((row, y) =>
      [...row.matchAll(/#+/g)].map(
        ({ index, 0: run }) =>
          `M${String(index)} ${String(y)}h${String(run.length)}v1h-${String(run.length)}Z`,
      ),
    )
    .join("");
}

/** Draw an icon in the text colour. The text beside it says what it means. */
export function createIcon(
  doc: Document,
  kind: RendererKind,
  name: IconName,
): SVGElement {
  if (kind === "modern") {
    return createLineIcon(doc, name);
  }
  const rows = RETRO_ICONS[name];
  const svg = createSvg(doc, name, rows.length);
  svg.setAttribute("shape-rendering", "crispEdges");
  addPath(svg, outlinePixels(rows), "icon-fill");
  return svg;
}

export function createLineIcon(
  doc: Document,
  name: IconName | "fish",
): SVGElement {
  const { line, fill } = MODERN_ICONS[name];
  const svg = createSvg(doc, name, 24);
  if (fill !== undefined) {
    addPath(svg, fill, "icon-fill");
  }
  addPath(svg, line, "icon-line");
  return svg;
}
