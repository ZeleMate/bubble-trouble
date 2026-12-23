import {
  EXTRA_LIFE_FIRST_SCORE,
  EXTRA_LIFE_SECOND_SCORE,
  EXTRA_LIFE_STEP_SCORE,
} from "../rules.js";
import { emit, type TickContext } from "./context.js";

export function gainLife(
  ctx: TickContext,
  reason: "score_threshold" | "pearl_completed",
): void {
  ctx.lives += 1;
  emit(ctx, { type: "extraLife", lives: ctx.lives, reason });
}

/** Add points and award any crossed 10k / 40k / +40k extra-life score milestones. */
export function addScore(ctx: TickContext, points: number): void {
  if (points <= 0) {
    return;
  }
  ctx.score += points;
  while (ctx.score >= ctx.nextExtraLifeScore) {
    gainLife(ctx, "score_threshold");
    ctx.nextExtraLifeScore =
      ctx.nextExtraLifeScore === EXTRA_LIFE_FIRST_SCORE
        ? EXTRA_LIFE_SECOND_SCORE
        : ctx.nextExtraLifeScore + EXTRA_LIFE_STEP_SCORE;
  }
}
