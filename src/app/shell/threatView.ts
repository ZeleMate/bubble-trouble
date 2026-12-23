import {
  drawAstrolabeRadar,
  type EdgeFlareSide,
  type ReefRadarSnapshot,
} from "../reefRadar.js";
import type { ControlKit } from "./controlKit.js";
import { setAttr, setHidden } from "../dom.js";

const SIDES: readonly EdgeFlareSide[] = ["top", "bottom", "left", "right"];
const RADAR_SIZE_PX = 156;

/** Shows threats outside the picture: the Reef Radar and the flares at the screen edges. */
export class ThreatView {
  readonly radar: HTMLCanvasElement;
  readonly flares: HTMLElement;
  private readonly strips = new Map<EdgeFlareSide, HTMLElement>();

  constructor(kit: ControlKit) {
    this.flares = kit.tagged("div", "modern-edge-flares", "modern-edge-flares");
    for (const side of SIDES) {
      const strip = kit.el(
        "div",
        `modern-edge-flare modern-edge-flare--${side}`,
      );
      strip.setAttribute("data-edge", side);
      this.strips.set(side, strip);
      this.flares.append(strip);
    }
    this.radar = kit.tagged("canvas", "modern-reef-radar", "modern-reef-radar");
    this.radar.width = RADAR_SIZE_PX;
    this.radar.height = RADAR_SIZE_PX;
    this.radar.setAttribute("aria-label", "Reef Radar");
  }

  update(
    snapshot: ReefRadarSnapshot,
    visible: boolean,
    reducedMotion: boolean,
  ): void {
    setHidden(this.radar, !visible);
    if (visible) {
      drawAstrolabeRadar(this.radar, snapshot, reducedMotion);
    }
    for (const [side, strip] of this.strips) {
      const flare = snapshot.edgeFlares.findLast((f) => f.side === side);
      const opacity = String(flare?.intensity ?? 0);
      if (strip.style.opacity !== opacity) {
        strip.style.opacity = opacity;
      }
      if (flare === undefined) {
        strip.removeAttribute("data-color");
      } else {
        setAttr(strip, "data-color", flare.color);
      }
    }
  }
}
