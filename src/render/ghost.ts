import type { CardinalDir } from "../sim/index.js";

/** The best Run of this Level, by the player or the Agent, swimming along as a see-through Pip. */
export interface GhostPip {
  readonly x: number;
  readonly y: number;
  readonly facing: CardinalDir;
  readonly moving: boolean;
  /** 0 to 1. It makes room for Pip and leaves when its Run is over. */
  readonly opacity: number;
  /** Whose Run it is. The two have different colours. */
  readonly byAgent: boolean;
}
