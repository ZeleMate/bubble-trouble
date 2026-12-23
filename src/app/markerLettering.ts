/**
 * Hand-lettered capitals for the Title Screen menu, drawn as thick marker strokes. They
 * match the PEARL letters of the Retro HUD and need no font file.
 */

const SVG_NS = "http://www.w3.org/2000/svg";
/** Letters are drawn on a 60-unit line; strokes stay inside from 6 to 54. */
const LINE_HEIGHT = 60;
const SPACE_WIDTH = 18;
const LETTER_GAP = 11;

interface MarkerGlyph {
  readonly width: number;
  /** SVG path of the pen, slightly uneven like handwriting. */
  readonly path: string;
}

const GLYPHS: Readonly<Record<string, MarkerGlyph>> = {
  A: { width: 28, path: "M1 53Q8 30 15 7Q22 30 28 54M6 37Q15 34 25 36" },
  C: { width: 25, path: "M25 13Q10 1 3 21Q-3 46 11 52Q19 55 26 45" },
  D: { width: 27, path: "M3 7Q2 30 4 53M0 8Q26 6 27 28Q27 51 2 53" },
  E: {
    width: 23,
    path: "M22 7Q12 9 2 8Q3 30 2 53Q13 51 24 52M3 29Q12 27 19 29",
  },
  G: {
    width: 28,
    path: "M25 13Q12 0 4 20Q-3 45 11 52Q23 55 26 33Q21 32 15 33",
  },
  H: { width: 27, path: "M2 6Q4 30 2 54M26 7Q24 30 27 53M3 31Q14 28 25 30" },
  I: { width: 4, path: "M2 7Q3 30 1 53" },
  L: { width: 22, path: "M3 6Q2 30 2 52Q13 50 23 52" },
  N: { width: 27, path: "M2 54Q4 30 2 7Q15 30 25 52Q27 30 25 6" },
  O: { width: 28, path: "M15 7Q1 8 1 31Q2 54 15 53Q28 51 28 29Q27 6 13 7" },
  P: { width: 25, path: "M4 54Q3 30 3 8Q25 3 25 19Q24 34 4 34" },
  R: { width: 26, path: "M4 54Q3 30 3 8Q25 3 24 19Q23 32 5 33Q17 41 27 53" },
  S: { width: 24, path: "M23 12Q10 2 4 14Q1 26 13 29Q28 34 23 46Q14 58 1 48" },
  T: { width: 27, path: "M0 9Q14 6 28 8M14 8Q15 30 13 54" },
  U: { width: 26, path: "M2 6Q0 34 5 46Q13 58 22 47Q27 34 25 6" },
  V: { width: 27, path: "M1 7Q7 31 14 53Q21 31 27 6" },
  W: { width: 36, path: "M1 7Q4 32 9 53Q14 38 18 22Q23 38 28 53Q33 32 36 6" },
  Y: { width: 27, path: "M1 7Q7 21 14 30M27 6Q19 24 10 54" },
};

/** Whether every character of `text` can be drawn. */
export function canLetter(text: string): boolean {
  return Array.from(text).every((ch) => ch === " " || GLYPHS[ch] !== undefined);
}

/** Build the drawing of `text`. It is hidden from assistive technology. */
export function createMarkerLettering(doc: Document, text: string): SVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "marker-lettering");
  let x = 0;
  const strokes: string[] = [];
  Array.from(text).forEach((ch, i) => {
    const glyph = GLYPHS[ch];
    if (glyph === undefined) {
      x += SPACE_WIDTH;
      return;
    }
    // Every letter sits a little higher or lower than its neighbour.
    const lift = ((i * 5) % 3) - 1;
    strokes.push(
      `<path transform="translate(${String(x)} ${String(lift)})" d="${glyph.path}"/>`,
    );
    x += glyph.width + LETTER_GAP;
  });
  const width = Math.max(1, x - LETTER_GAP);
  svg.setAttribute(
    "viewBox",
    `-7 -4 ${String(width + 14)} ${String(LINE_HEIGHT + 8)}`,
  );
  for (const layer of ["outline", "ink"] as const) {
    const group = doc.createElementNS(SVG_NS, "g");
    group.setAttribute("class", `marker-lettering__${layer}`);
    group.innerHTML = strokes.join("");
    svg.append(group);
  }
  return svg;
}
