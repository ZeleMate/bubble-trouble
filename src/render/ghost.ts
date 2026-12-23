import type { CardinalDir } from "../sim/index.js";

/** The player's best Run of this Level, swimming along as a see-through Pip. */
export interface GhostPip {
  readonly x: number;
  readonly y: number;
  readonly facing: CardinalDir;
  readonly moving: boolean;
  /** 0 to 1. It makes room for Pip and leaves when its Run is over. */
  readonly opacity: number;
}
