import { Color } from "three";

const linearColors = new Map<string, Readonly<Color>>();

/**
 * A palette colour in linear light, where colours can be added up. Each one is worked out only
 * once, because reading a colour out of a text is slow for something done in every frame.
 */
export function linearColor(hex: string): Readonly<Color> {
  let color = linearColors.get(hex);
  if (color === undefined) {
    color = new Color(hex);
    linearColors.set(hex, color);
  }
  return color;
}
