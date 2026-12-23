import type { SimEvent } from "../types.js";
import { emit, type TickContext } from "./context.js";

type DeathCause = Extract<SimEvent, { type: "pipDied" }>["cause"];

/** Blasts, Bubbles and slams kill Pip unless it has just respawned. */
export function canPipDie({ pip }: TickContext): boolean {
  return pip.alive && pip.invulnTicks === 0;
}

/** Enemies and Ink Traps pass by an invisible Pip. */
export function canPipBeCaught(ctx: TickContext): boolean {
  return canPipDie(ctx) && ctx.pip.invisTicks === 0;
}

export function killPip(ctx: TickContext, cause: DeathCause): void {
  const { pip } = ctx;
  if (pip.alive) {
    pip.alive = false;
    emit(ctx, { type: "pipDied", x: pip.x, y: pip.y, cause });
  }
}
