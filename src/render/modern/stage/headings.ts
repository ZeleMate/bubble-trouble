import { turnToward } from "../castPosePlanner.js";

/** Lets actors swing round to a new heading instead of snapping to it. */
export class Headings {
  private readonly facing = new Map<number, number>();

  /** Which way this actor faces right now, on its way to `yaw`. */
  ease(actor: number, yaw: number, dtSec: number, snap: boolean): number {
    const from = this.facing.get(actor);
    const next =
      from === undefined || snap ? yaw : turnToward(from, yaw, dtSec);
    this.facing.set(actor, next);
    return next;
  }

  /** Forget everybody else. Whoever comes back faces the right way at once. */
  keepOnly(isHere: (actor: number) => boolean): void {
    for (const actor of this.facing.keys()) {
      if (!isHere(actor)) this.facing.delete(actor);
    }
  }
}
